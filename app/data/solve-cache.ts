import { Database } from 'bun:sqlite'
import { statSync } from 'node:fs'

const decoder = new TextDecoder('utf-8', { fatal: true })
const encoder = new TextEncoder()
// Count storage bytes without decompressing every cached payload.
const bytes = 'octet_length(result)'

export function parseCacheBudget(value: string | undefined) {
  if (value === undefined) return undefined
  const limit = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(limit)) {
    throw Error('GTO_CACHE_MAX_BYTES must be a nonnegative safe integer.')
  }
  return limit
}

const emptyUsage = {
  rows: 0,
  payloadBytes: 0,
}

function fileBytes(path: string) {
  try {
    return statSync(path).size
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** Apparent file lengths; these separate stats are not an atomic filesystem snapshot. */
export function readSolveCacheFileSizes(path: string) {
  if (path === ':memory:') return null
  const mainBytes = fileBytes(path)
  const journalBytes = fileBytes(path + '-journal') ?? 0
  const walBytes = fileBytes(path + '-wal') ?? 0
  const shmBytes = fileBytes(path + '-shm') ?? 0
  return {
    mainBytes,
    journalBytes,
    walBytes,
    shmBytes,
    totalBytes: mainBytes === null ? null : mainBytes + journalBytes + walBytes + shmBytes,
  }
}

/** Read payloads only; indexes, free pages, WAL, and other tables are not counted. */
export function readSolveCacheStats(path: string) {
  // Another process cannot observe the server's private :memory: connection.
  if (path === ':memory:') return null
  const db = new Database(path, { readonly: true })
  try {
    if (!db.query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='solves'").get()) {
      return { ...emptyUsage }
    }
    return db
      .query<typeof emptyUsage, []>(
        'SELECT COUNT(*) AS rows, COALESCE(SUM(' + bytes + '),0) AS payloadBytes FROM solves',
      )
      .get()!
  } finally {
    db.close()
  }
}

// Keep the same deterministic newest prefix as the online budget policy.
const overflow =
  'SELECT k, ' +
  bytes +
  ' AS size, SUM(' +
  bytes +
  ') OVER (ORDER BY at DESC,k DESC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS retained FROM solves'

function validateByteBudget(maxBytes: number) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw Error('Invalid solver cache byte budget.')
  }
}

function solveTableHasDependents(db: Database): boolean {
  return Boolean(db.query(
    "SELECT 1 FROM sqlite_schema WHERE (type='trigger' AND tbl_name='solves' COLLATE NOCASE) " +
      "OR (type='table' AND EXISTS (SELECT 1 FROM pragma_foreign_key_list(sqlite_schema.name) WHERE [table]='solves' COLLATE NOCASE)) LIMIT 1",
  ).get())
}

/**
 * Manually trim existing rows, even if the service is configured not to write
 * any new ones. Dry run is read-only; apply computes the plan and deletes under
 * the same writer lock. Freed SQLite pages remain available for reuse.
 */
export function trimSolveCache(
  path: string,
  maxBytes: number,
  { apply = false }: { apply?: boolean } = {},
) {
  validateByteBudget(maxBytes)
  if (!path || path === ':memory:') throw Error('An existing on-disk solver database is required.')
  const db = new Database(path, apply ? { readwrite: true, create: false } : { readonly: true })
  try {
    const plan = () => {
      const schema = db
        .query<{ sql: string | null }, []>(
          "SELECT sql FROM sqlite_schema WHERE type='table' AND name='solves'",
        )
        .get()
      if (!schema?.sql || /^CREATE VIRTUAL TABLE/i.test(schema.sql)) {
        throw Error('Expected an ordinary solves table.')
      }
      if (apply && solveTableHasDependents(db)) {
        throw Error('Refusing to trim a solves table with triggers or inbound foreign keys.')
      }
      const result = db
        .query<
          { rows: number; payloadBytes: number; removeRows: number; removeBytes: number },
          [number]
        >(
          'SELECT COUNT(*) AS rows, COALESCE(SUM(size),0) AS payloadBytes, ' +
            'COUNT(CASE WHEN ?1=0 OR retained>?1 THEN 1 END) AS removeRows, ' +
            'COALESCE(SUM(CASE WHEN ?1=0 OR retained>?1 THEN size END),0) AS removeBytes FROM (' +
            overflow +
            ')',
        )
        .get(maxBytes)!
      if (apply && result.removeRows > 0) {
        const { changes } = db
          .query('DELETE FROM solves WHERE k IN (SELECT k FROM (' + overflow + ') WHERE ?1=0 OR retained>?1)')
          .run(maxBytes)
        if (changes !== result.removeRows) {
          throw Error('Unexpected number of changed rows; trim was rolled back.')
        }
      }
      return {
        applied: apply,
        maxBytes,
        ...result,
        retainedRows: result.rows - result.removeRows,
        retainedBytes: result.payloadBytes - result.removeBytes,
      }
    }
    return apply ? db.transaction(plan).immediate() : plan()
  } finally {
    db.close()
  }
}

export interface SolveCache {
  <C, R>(id: string, cfg: C, solve: (cfg: C) => R): { result: R; cacheHit: boolean }
  close(): void
}

function initializeSolveCacheTable(db: Database, createLru: boolean): void {
  const columnsSql = '(id INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT NOT NULL UNIQUE, result BLOB NOT NULL, at INTEGER NOT NULL)'
  db.transaction(() => {
    const columns = db.query<{ name: string; type: string; pk: number }, []>('PRAGMA main.table_info(solves)').all()
    const primaryKey = columns.find(({ pk }) => pk === 1)
    let needsLru = createLru
    if (columns.length === 0) {
      db.exec('CREATE TABLE solves ' + columnsSql)
    } else if (columns.length === 3 && primaryKey?.name === 'k' && primaryKey.type.toUpperCase() === 'TEXT') {
      if (solveTableHasDependents(db)) {
        throw Error('Refusing to migrate a solves table with triggers or inbound foreign keys.')
      }
      const indexes = db.query<{ name: string }, []>(
        "SELECT name FROM sqlite_schema WHERE type='index' AND tbl_name='solves' AND sql IS NOT NULL",
      ).all()
      if (indexes.some(({ name }) => name !== 'solves_lru')) {
        throw Error('Refusing to migrate a solves table with custom indexes.')
      }
      needsLru ||= indexes.length > 0
      db.exec('CREATE TABLE __new_solves ' + columnsSql)
      db.exec(`
        INSERT INTO __new_solves (k, result, at) SELECT k, result, at FROM solves ORDER BY at, k;
        DROP TABLE solves;
        ALTER TABLE __new_solves RENAME TO solves;
      `)
    } else if (primaryKey?.name !== 'id' || primaryKey.type !== 'INTEGER') {
      throw Error('Expected a solver cache table with a supported primary key.')
    }
    if (needsLru) db.exec('CREATE INDEX IF NOT EXISTS solves_lru ON solves(at,k);')
  }).immediate()
}

export function createSolveCache(
  path: string,
  { maxBytes = parseCacheBudget(process.env.GTO_CACHE_MAX_BYTES) }: { maxBytes?: number } = {},
): SolveCache {
  if (maxBytes !== undefined) validateByteBudget(maxBytes)
  const db = new Database(path)
  try {
    db.exec('PRAGMA busy_timeout = 10000;')
    initializeSolveCacheTable(db, maxBytes !== undefined && maxBytes > 0)
  } catch (error) {
    db.close()
    throw error
  }
  const total = db.query<{ bytes: number }, []>('SELECT COALESCE(SUM(' + bytes + '),0) AS bytes FROM solves')
  const get = db.query<{ result: Uint8Array }, [string]>('SELECT result FROM solves WHERE k=?1')
  const put = db.query<unknown, [string, Uint8Array, number]>(
    'INSERT INTO solves (k,result,at) VALUES (?1,?2,?3) ON CONFLICT(k) DO UPDATE SET result=excluded.result, at=excluded.at;',
  )
  const trimRows = db.query(
    'DELETE FROM solves WHERE k IN (SELECT k FROM solves ORDER BY at DESC,k DESC LIMIT -1 OFFSET 128);',
  )
  const touch = db.query<unknown, [string, number]>(
    'UPDATE solves SET at = MAX(?2, (SELECT COALESCE(MAX(at),0)+1 FROM solves)) WHERE k=?1',
  )
  const trimBytes = db.query<unknown, [number]>(
    'DELETE FROM solves WHERE k IN (SELECT k FROM (' + overflow + ') WHERE retained>?1)',
  )
  const nextAt = db.query<{ at: number }, [number]>(
    'SELECT MAX(?1, COALESCE(MAX(at),0)+1) AS at FROM solves',
  )
  const write = db.transaction((key: string, value: Uint8Array) => {
    const now = Date.now()
    if (maxBytes === undefined) {
      put.run(key, value, now)
      trimRows.run()
    } else {
      put.run(key, value, nextAt.get(now)!.at)
      if (total.get()!.bytes > maxBytes) trimBytes.run(maxBytes)
    }
  })

  let closed = false
  function cached<C, R>(id: string, cfg: C, solve: (cfg: C) => R) {
    const key = new Bun.CryptoHasher('sha256').update(JSON.stringify([id, cfg])).digest('hex')
    const row = get.get(key)
    if (row) {
      const result = JSON.parse(decoder.decode(Bun.zstdDecompressSync(row.result))) as R
      if (maxBytes !== undefined && maxBytes > 0) touch.run(key, Date.now())
      return { result, cacheHit: true }
    }
    const result = solve(cfg)
    if (maxBytes === 0) return { result, cacheHit: false }
    const compressed = Bun.zstdCompressSync(encoder.encode(JSON.stringify(result)))
    if (maxBytes === undefined || compressed.byteLength <= maxBytes) {
      write.immediate(key, compressed)
    }
    return { result, cacheHit: false }
  }

  return Object.assign(cached, {
    close() {
      if (closed) return
      closed = true
      db.close()
    },
  })
}

export function createLazySolveCache(dbPath?: string): SolveCache {
  let inner: SolveCache | undefined
  function ensure() {
    if (!inner) {
      const explicitDb = dbPath ?? process.env.GTO_DB
      // Requirement A2: Do NOT cache dynamic solves to disk unless GTO_DB is explicitly provided for legacy tests.
      inner = explicitDb
        ? createSolveCache(explicitDb)
        : createSolveCache(':memory:', { maxBytes: 0 })
    }
    return inner
  }
  const wrapper = <C, R>(id: string, cfg: C, run: (cfg: C) => R) => ensure()(id, cfg, run)
  return Object.assign(wrapper, {
    close() {
      inner?.close()
      inner = undefined
    },
  })
}
