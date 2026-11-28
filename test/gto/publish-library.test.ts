import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, rmdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publishGtoLibrary } from '../../scripts/gto/publish-library.ts'

test('keeps the published GTO database if staging fails and replaces it after validation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'gto-publish-'))
  const file = 'library.sqlite'
  const outPath = join(directory, file)
  const write = (path: string, version: number) => {
    const db = new Database(path)
    try {
      db.exec('CREATE TABLE version (n INTEGER);')
      db.query('INSERT INTO version VALUES (?)').run(version)
    } finally {
      db.close()
    }
  }
  const read = () => {
    const db = new Database(outPath, { readonly: true })
    try {
      return db.query('SELECT n FROM version').get()
    } finally {
      db.close()
    }
  }
  try {
    write(outPath, 1)
    await expect(publishGtoLibrary(outPath, async (stagedPath) => {
      write(stagedPath, 2)
      expect(read()).toEqual({ n: 1 })
      throw new Error('overlay checksum rejected')
    })).rejects.toThrow('overlay checksum rejected')
    expect(read()).toEqual({ n: 1 })
    expect(readdirSync(directory)).toEqual([file])
    await publishGtoLibrary(outPath, async (stagedPath) => write(stagedPath, 3))
    expect(read()).toEqual({ n: 3 })
    expect(readdirSync(directory)).toEqual([file])
  } finally {
    rmSync(outPath, { force: true })
    rmdirSync(directory)
  }
})
