import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openGtoLibrarySqlite, openWorkbenchSqlite } from '../../../app/data/storage/drizzle/connection.ts'

test('obsolete database layouts are rejected without rewriting their tables', () => {
  const dir = mkdtempSync(join(tmpdir(), 'riverbench-schema-'))
  try {
    for (const [table, open] of [['users', openWorkbenchSqlite], ['gto_game_modes', openGtoLibrarySqlite]] as const) {
      const path = join(dir, table + '.sqlite')
      const old = new Database(path)
      old.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY); INSERT INTO ${table} VALUES ('original')`)
      old.close()
      expect(() => open(path)).toThrow()
      const check = new Database(path, { readonly: true })
      try {
        expect(check.query(`SELECT id FROM ${table}`).all()).toEqual([{ id: 'original' }])
      } finally {
        check.close()
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
