import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectRoot } from '../../support/project-root.ts'
import {
  createSolveCache as rawCreateSolveCache,
  parseCacheBudget,
  readSolveCacheFileSizes,
  readSolveCacheStats,
  trimSolveCache,
} from '../../../app/data/solve-cache.ts'

const key = (cfg) => new Bun.CryptoHasher('sha256').update(JSON.stringify(['fixture', cfg])).digest('hex')
const value = '你好'
const payload = Bun.zstdCompressSync(Buffer.from(JSON.stringify(value)))
const len = payload.byteLength
const fail = () => {
  throw Error('cache miss')
}

function localDb(run) {
  const dir = mkdtempSync(join(tmpdir(), 'rw-cache-budget-'))
  const openCaches = []
  const createSolveCache = (path, options) => {
    const instance = rawCreateSolveCache(path, options)
    openCaches.push(instance)
    return instance
  }
  try {
    return run(join(dir, 'cache.sqlite'), createSolveCache)
  } finally {
    for (const instance of openCaches) instance.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

function seed(path, configs) {
  const db = new Database(path)
  try {
    db.exec('CREATE TABLE solves (id INTEGER PRIMARY KEY AUTOINCREMENT, k TEXT NOT NULL UNIQUE, result BLOB NOT NULL, at INTEGER NOT NULL);')
    db.exec("CREATE TABLE training (x TEXT); INSERT INTO training VALUES ('fixture');")
    for (const cfg of configs) {
      db.query('INSERT INTO solves (k,result,at) VALUES (?,?,?)').run(key(cfg), payload, Date.now() + 1e9)
    }
    db.exec('UPDATE solves SET at=2000000000000')
  } finally {
    db.close()
  }
}

test('cached blob bytes and deterministic tied LRU survive restarts; touch outranks same-time entries', () =>
  localDb((path, createSolveCache) => {
    const [lowest, middle, highest] = ['a', 'b', 'c'].sort((a, b) => key(a).localeCompare(key(b)))
    seed(path, [lowest, middle, highest])
    const cache = createSolveCache(path, { maxBytes: 3 * len })
    expect(readSolveCacheStats(path)).toEqual({
      rows: 3,
      payloadBytes: 3 * len,
    })
    expect(cache('fixture', lowest, fail)).toEqual({ result: value, cacheHit: true })
    expect(cache('fixture', 'new', () => value)).toEqual({ result: value, cacheHit: false })
    cache.close()
    const openAgain = createSolveCache(path, { maxBytes: 3 * len })
    for (const cfg of [lowest, highest, 'new']) {
      expect(openAgain('fixture', cfg, fail).cacheHit).toBe(true)
    }
    expect(() => openAgain('fixture', middle, fail)).toThrow('cache miss')
    expect(readSolveCacheStats(path).payloadBytes).toBe(3 * len)
    const db = new Database(path, { readonly: true })
    try {
      expect(db.query('SELECT x FROM training').get()).toEqual({ x: 'fixture' })
    } finally {
      db.close()
    }
  }))

test('the solve cache preserves incrementing IDs, keys and payloads across restarts', () =>
  localDb((path, createSolveCache) => {
    seed(path, ['seed-entry'])
    const readRows = () => {
      const db = new Database(path, { readonly: true })
      try {
        expect(db.query(`SELECT sql FROM sqlite_master WHERE name = 'solves'`).get()?.sql).toMatch(/\bAUTOINCREMENT\b/i)
        expect(db.query('PRAGMA foreign_key_check').all()).toEqual([])
        return db.query('SELECT id, k, result FROM solves ORDER BY id').all()
      } finally {
        db.close()
      }
    }
    const cache = createSolveCache(path, { maxBytes: 2 * len })
    expect(cache('fixture', 'seed-entry', fail)).toEqual({ result: value, cacheHit: true })
    cache.close()
    const first = readRows()
    expect(first).toHaveLength(1)
    expect(Number.isSafeInteger(first[0].id)).toBe(true)
    expect(first[0].k).toBe(key('seed-entry'))
    expect(Buffer.from(first[0].result)).toEqual(Buffer.from(payload))

    const reopened = createSolveCache(path, { maxBytes: 2 * len })
    expect(reopened('fixture', 'seed-entry', fail).cacheHit).toBe(true)
    reopened.close()
    expect(readRows()).toEqual(first)

    expect(trimSolveCache(path, 0, { apply: true }).removeRows).toBe(1)
    const afterTrim = createSolveCache(path, { maxBytes: 2 * len })
    expect(afterTrim('fixture', 'seed-entry', () => value).cacheHit).toBe(false)
    afterTrim.close()
    const recreated = readRows()
    expect(recreated).toHaveLength(1)
    expect(recreated[0].k).toBe(key('seed-entry'))
    expect(recreated[0].id).toBeGreaterThan(first[0].id)
  }))

test('oversized solve remains available without evicting; cap counts compressed payload', () =>
  localDb((path, createSolveCache) => {
    const compressible = 'x'.repeat(1600)
    const blobBytes = Bun.zstdCompressSync(Buffer.from(JSON.stringify(compressible))).byteLength
    seed(path, ['seed-entry'])
    const budget = blobBytes + len
    const cache = createSolveCache(path, { maxBytes: budget })
    expect(cache('fixture', 'large', () => compressible)).toEqual({
      result: compressible,
      cacheHit: false,
    })
    expect(cache('fixture', 'large', fail)).toEqual({ result: compressible, cacheHit: true })
    const excessive = Array.from({ length: 200 }, (_, i) => key(i)).join('')
    expect(cache('fixture', 'too-big', () => excessive)).toEqual({
      result: excessive,
      cacheHit: false,
    })
    expect(() => cache('fixture', 'too-big', fail)).toThrow('cache miss')
    expect(cache('fixture', 'seed-entry', fail).cacheHit).toBe(true)
    expect(readSolveCacheStats(path)).toEqual({
      rows: 2,
      payloadBytes: budget,
    })
    const stats = Bun.spawnSync([process.execPath, 'scripts/cache-stats.ts'], {
      cwd: projectRoot,
      env: { ...process.env, GTO_DB: path, GTO_CACHE_MAX_BYTES: String(budget) },
    })
    expect(stats.exitCode).toBe(0)
    expect(JSON.parse(stats.stdout.toString())).toEqual({
      ...readSolveCacheStats(path),
      maxBytes: budget,
      files: readSolveCacheFileSizes(path),
    })
  }))

test('byte cap is explicit and replaces the row limit; zero creates no new cached entries', () =>
  localDb((path, createSolveCache) => {
    const configs = Array.from({ length: 132 }, (_, i) => i)
    seed(path, configs)
    const uncached = createSolveCache(path, { maxBytes: 0 })
    expect(uncached('fixture', 0, fail).cacheHit).toBe(true)
    expect(uncached('fixture', 500, () => value).cacheHit).toBe(false)
    expect(readSolveCacheStats(path).rows).toBe(132)
    uncached.close()
    const capped = createSolveCache(path, { maxBytes: 200 * len })
    expect(capped('fixture', 501, () => value).cacheHit).toBe(false)
    expect(readSolveCacheStats(path).rows).toBe(133)
    expect(parseCacheBudget(undefined)).toBeUndefined()
    expect(parseCacheBudget('5368709120')).toBe(5368709120)
    for (const invalid of ['-1', '1.5', '', '5 GiB', '9007199254740992']) {
      expect(() => parseCacheBudget(invalid)).toThrow('GTO_CACHE_MAX_BYTES')
    }
  }))

test('physical lengths cover SQLite sidecars, disappearance, and private memory', () =>
  localDb((path) => {
    seed(path, ['seed-entry'])
    const mainBytes = statSync(path).size
    expect(readSolveCacheFileSizes(path)).toEqual({
      mainBytes,
      journalBytes: 0,
      walBytes: 0,
      shmBytes: 0,
      totalBytes: mainBytes,
    })
    writeFileSync(path + '-journal', Buffer.alloc(11))
    writeFileSync(path + '-wal', Buffer.alloc(22))
    writeFileSync(path + '-shm', Buffer.alloc(33))
    expect(readSolveCacheFileSizes(path)).toEqual({
      mainBytes,
      journalBytes: 11,
      walBytes: 22,
      shmBytes: 33,
      totalBytes: mainBytes + 66,
    })
    rmSync(path + '-wal')
    rmSync(path)
    expect(readSolveCacheFileSizes(path)).toEqual({
      mainBytes: null,
      journalBytes: 11,
      walBytes: 0,
      shmBytes: 33,
      totalBytes: null,
    })
    expect(readSolveCacheFileSizes(':memory:')).toBeNull()
    expect(readSolveCacheStats(':memory:')).toBeNull()
    const stats = Bun.spawnSync([process.execPath, 'scripts/cache-stats.ts'], {
      cwd: projectRoot,
      env: { ...process.env, GTO_DB: ':memory:' },
    })
    expect(stats.exitCode).toBe(0)
    expect(JSON.parse(stats.stdout.toString())).toMatchObject({
      rows: null,
      payloadBytes: null,
      files: null,
    })
  }))

test('manual dry run is read-only; apply preserves the newest prefix, training, and physical pages', () =>
  localDb((path, createSolveCache) => {
    const [lowest, middle, highest] = ['a', 'b', 'c'].sort((a, b) => key(a).localeCompare(key(b)))
    seed(path, [lowest, middle, highest])
    const baseline = readFileSync(path)
    const plan = {
      applied: false,
      maxBytes: 2 * len,
      rows: 3,
      payloadBytes: 3 * len,
      removeRows: 1,
      removeBytes: len,
      retainedRows: 2,
      retainedBytes: 2 * len,
    }
    expect(trimSolveCache(path, 2 * len)).toEqual(plan)
    expect(readFileSync(path)).toEqual(baseline)
    expect(trimSolveCache(path, 2 * len, { apply: true })).toEqual({ ...plan, applied: true })
    const cache = createSolveCache(path, { maxBytes: 0 })
    for (const cfg of [middle, highest]) expect(cache('fixture', cfg, fail).cacheHit).toBe(true)
    expect(() => cache('fixture', lowest, fail)).toThrow('cache miss')
    cache.close()
    const migratedBytes = statSync(path).size
    expect(trimSolveCache(path, 2 * len, { apply: true }).removeRows).toBe(0)
    expect(trimSolveCache(path, 0, { apply: true })).toMatchObject({
      removeRows: 2,
      retainedRows: 0,
      retainedBytes: 0,
    })
    expect(readSolveCacheStats(path).rows).toBe(0)
    expect(statSync(path).size).toBe(migratedBytes)
    const closed = new Database(path, { readonly: true })
    try {
      expect(closed.query('SELECT x FROM training').get()).toEqual({ x: 'fixture' })
    } finally {
      closed.close()
    }
  }))

test('manual trim CLI requires explicit path and budget and defaults to planning', () =>
  localDb((path) => {
    const cli = (...args) =>
      Bun.spawnSync([process.execPath, 'scripts/cache-trim.ts', ...args], {
        cwd: projectRoot,
        env: { ...process.env, GTO_DB: path, GTO_CACHE_MAX_BYTES: '0' },
      })
    expect(cli('--apply').exitCode).toBe(1)
    expect(cli('--db', path, '--max-bytes', '0', '--apply').exitCode).toBe(1)
    expect(existsSync(path)).toBe(false)
    seed(path, ['seed-entry'])
    expect(cli('--db', path, '--max-bytes', '1e2', '--apply').exitCode).toBe(1)
    const dry = cli('--db', path, '--max-bytes', '0')
    expect(dry.exitCode).toBe(0)
    expect(JSON.parse(dry.stdout.toString())).toMatchObject({ applied: false, removeRows: 1 })
    expect(readSolveCacheStats(path).rows).toBe(1)
    const apply = cli('--db', path, '--max-bytes', '0', '--apply')
    expect(apply.exitCode).toBe(0)
    expect(JSON.parse(apply.stdout.toString())).toMatchObject({ applied: true, removeRows: 1 })
    expect(readSolveCacheStats(path).rows).toBe(0)
  }))

test('manual trim refuses deletes with trigger or inbound foreign key effects', () =>
  localDb((path) => {
    seed(path, ['seed-entry'])
    const db = new Database(path)
    try {
      db.exec(
        'CREATE TRIGGER erase_training AFTER DELETE ON solves BEGIN DELETE FROM training; END;',
      )
      expect(() => trimSolveCache(path, 0, { apply: true })).toThrow(
        'triggers or inbound foreign keys',
      )
      db.exec(
        'DROP TRIGGER erase_training; CREATE TABLE referencing (k REFERENCES solves(k) ON DELETE CASCADE);',
      )
      expect(() => trimSolveCache(path, 0, { apply: true })).toThrow(
        'triggers or inbound foreign keys',
      )
      expect(db.query('SELECT x FROM training').get()).toEqual({ x: 'fixture' })
      expect(readSolveCacheStats(path).rows).toBe(1)
    } finally {
      db.close()
    }
  }))

test('manual trim counts compressed bytes and does not skip a newer oversized row to keep stale rows', () =>
  localDb((path, createSolveCache) => {
    seed(path, ['seed-entry'])
    const compressed = 'abcd'.repeat(900)
    const cache = createSolveCache(path, { maxBytes: 10000 })
    cache('fixture', 'compressed', () => compressed)
    const usage = readSolveCacheStats(path)
    expect(usage.rows).toBe(2)
    expect(usage.payloadBytes).toBeGreaterThan(2 * len)
    const newerBytes = usage.payloadBytes - len
    expect(trimSolveCache(path, newerBytes)).toMatchObject({
      retainedRows: 1,
      retainedBytes: newerBytes,
      removeBytes: len,
    })
    expect(trimSolveCache(path, len)).toMatchObject({ retainedRows: 0, removeRows: 2 })
  }))

test('unexpected row count rolls back the entire trim transaction', () =>
  localDb((path) => {
    const db = new Database(path)
    try {
      // A malformed external table with a NULL key must not be partially trimmed.
      db.exec('CREATE TABLE solves (k TEXT, result BLOB, at INTEGER)')
      const insert = db.query('INSERT INTO solves VALUES (?,?,?)')
      insert.run(key('seed-entry'), payload, 9)
      insert.run(null, payload, 10)
      expect(trimSolveCache(path, 0).removeRows).toBe(2)
      expect(() => trimSolveCache(path, 0, { apply: true })).toThrow('trim was rolled back')
      expect(readSolveCacheStats(path).rows).toBe(2)
      expect(db.query('SELECT COUNT(*) AS n FROM solves WHERE k IS NOT NULL').get()).toEqual({
        n: 1,
      })
    } finally {
      db.close()
    }
  }))
