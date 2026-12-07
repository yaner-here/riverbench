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
  try {
    if (sqlite.query("SELECT 1 FROM sqlite_schema WHERE name='users' AND NOT EXISTS (SELECT 1 FROM pragma_table_info('practice_drills') WHERE name='preset_key')").get()) {
      throw new Error('Unsupported Workbench database schema. Use a new database path.')
    }
    sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;')
    const db = drizzle(sqlite, { schema })
    migrate(db, { migrationsFolder: WORKBENCH_MIGRATIONS })
    return { sqlite, db }
  } catch (error) {
    sqlite.close()
    throw error
  }
}

function validateGtoSchema(sqlite: Database) {
  sqlite.query('SELECT mode_key FROM gto_game_modes LIMIT 0').all()
  sqlite.query('SELECT model_id FROM gto_model_solutions LIMIT 0').all()
}

function openWritableGtoLibrary(dbPath: string): { sqlite: Database; db: GtoDb } {
  ensureParentDir(dbPath)
  const sqlite = new Database(dbPath, { create: true, readwrite: true })
  try {
    sqlite.exec(GTO_BUSY_TIMEOUT)
    if (sqlite.query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
      validateGtoSchema(sqlite)
    }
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

export function openGtoLibrarySqlite(
  dbPath: string,
  options: { readonly?: boolean } = {},
): { sqlite: Database; db: GtoDb } {
  if (options.readonly === false) return openWritableGtoLibrary(dbPath)
  if (dbPath === ':memory:' || !fs.existsSync(dbPath)) return openWritableGtoLibrary(':memory:')

  const sqlite = new Database(dbPath, { readonly: true })
  try {
    sqlite.exec(GTO_BUSY_TIMEOUT)
    validateGtoSchema(sqlite)
    return { sqlite, db: drizzle(sqlite, { schema }) }
  } catch (error) {
    sqlite.close()
    throw error
  }
}
