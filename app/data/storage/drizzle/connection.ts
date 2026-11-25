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

export function openGtoLibrarySqlite(
  dbPath: string,
  options: { readonly?: boolean } = {},
): { sqlite: Database; db: GtoDb } {
  const readonly = options.readonly ?? true
  if (readonly && dbPath !== ':memory:' && !fs.existsSync(dbPath)) {
    const sqlite = new Database(':memory:')
    const db = drizzle(sqlite, { schema })
    migrate(db, { migrationsFolder: GTO_MIGRATIONS })
    return { sqlite, db }
  }
  if (!readonly) {
    ensureParentDir(dbPath)
    const sqlite = new Database(dbPath, { create: true, readwrite: true })
    sqlite.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;')
    const db = drizzle(sqlite, { schema })
    migrate(db, { migrationsFolder: GTO_MIGRATIONS })
    return { sqlite, db }
  }
  const sqlite = dbPath === ':memory:' ? new Database(':memory:') : new Database(dbPath, { readonly: true })
  const db = drizzle(sqlite, { schema })
  if (dbPath === ':memory:') {
    migrate(db, { migrationsFolder: GTO_MIGRATIONS })
  }
  return { sqlite, db }
}
