import { Database } from 'bun:sqlite'
import { drizzle, type BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'
import * as fs from 'node:fs'
import * as path from 'node:path'

import * as schema from './schema.ts'

export type WorkbenchDb = BunSQLiteDatabase<typeof schema>
export type GtoDb = BunSQLiteDatabase<typeof schema>

const WORKBENCH_MIGRATIONS = path.resolve(import.meta.dirname, '../../../../drizzle/workbench')
const GTO_MIGRATIONS = path.resolve(import.meta.dirname, '../../../../drizzle/gto')
const GTO_BUSY_TIMEOUT = 'PRAGMA busy_timeout = 10000;'

function ensureParentDir(dbPath: string) {
  if (!dbPath || dbPath === ':memory:') return
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
}

export function openWorkbenchSqlite(dbPath: string): { sqlite: Database; db: WorkbenchDb } {
  ensureParentDir(dbPath)
  const sqlite = new Database(dbPath, { create: true })
  sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;')
  const db = drizzle(sqlite, { schema })
  migrate(db, { migrationsFolder: WORKBENCH_MIGRATIONS })
  return { sqlite, db }
}

function openWritableGtoLibrary(dbPath: string): { sqlite: Database; db: GtoDb } {
  ensureParentDir(dbPath)
  const sqlite = new Database(dbPath, { create: true, readwrite: true })
  try {
    sqlite.exec(GTO_BUSY_TIMEOUT)
    sqlite.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;')
    // Drizzle reads the migration journal before its transaction starts.
    sqlite.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;')
    const db = drizzle(sqlite, { schema })
    migrate(db, { migrationsFolder: GTO_MIGRATIONS })
    sqlite.exec('PRAGMA locking_mode = NORMAL; SELECT 1 FROM sqlite_schema LIMIT 1;')
    return { sqlite, db }
  } catch (error) {
    sqlite.close()
    throw error
  }
}

function canWriteGtoLibrary(dbPath: string): boolean {
  try {
    fs.accessSync(dbPath, fs.constants.W_OK)
    fs.accessSync(path.dirname(dbPath), fs.constants.W_OK)
    return true
  } catch {
    return false
  }
}

export function openGtoLibrarySqlite(
  dbPath: string,
  options: { readonly?: boolean; migrateLegacy?: boolean } = {},
): { sqlite: Database; db: GtoDb } {
  if (options.readonly === false) return openWritableGtoLibrary(dbPath)
  if (dbPath === ':memory:' || !fs.existsSync(dbPath)) return openWritableGtoLibrary(':memory:')

  const sqlite = new Database(dbPath, { readonly: true })
  try {
    sqlite.exec(GTO_BUSY_TIMEOUT)
    const legacy = sqlite.query(
      "SELECT 1 FROM pragma_table_info('gto_game_modes', 'main') WHERE name='id' AND upper(type)='TEXT' AND pk=1",
    ).get()
    const migrateLegacy = legacy && options.migrateLegacy && canWriteGtoLibrary(dbPath) &&
      sqlite.query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='__drizzle_migrations'").get()
    if (!migrateLegacy) {
      // Older read-only catalogs contain published profiles only.
      if (!sqlite.query("SELECT 1 FROM sqlite_schema WHERE name='gto_model_solutions'").get()) {
        sqlite.exec('CREATE TEMP VIEW gto_model_solutions AS SELECT NULL AS id, NULL AS model_id, NULL AS payload_zstd WHERE 0')
      }
      if (legacy) {
        // Project legacy catalogs into the current read schema without writing the source file.
        sqlite.exec(`
          CREATE TEMP VIEW gto_game_modes AS
          SELECT rowid AS id, id AS mode_key, variant, format, game_type, players, stack_bb, tree_style,
            stakes, open_size, cash_drop, name, is_default, node_count, spot_count
          FROM main.gto_game_modes;
          CREATE TEMP VIEW gto_nodes AS SELECT rowid AS id, gto_nodes.* FROM main.gto_nodes;
        `)
      }
      return { sqlite, db: drizzle(sqlite, { schema }) }
    }
  } catch (error) {
    sqlite.close()
    throw error
  }

  sqlite.close()
  openWritableGtoLibrary(dbPath).sqlite.close()
  return openGtoLibrarySqlite(dbPath)
}
