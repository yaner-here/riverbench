import { Database } from 'bun:sqlite'
import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publishGtoLibrary } from '../../../scripts/gto/publish-library.ts'
import { publishNativeGtoOverlay } from '../../../scripts/overlay-native-gto.ts'
import { openGtoLibrarySqlite } from '../../../app/data/storage/drizzle/connection.ts'
import { DEFAULT_SOLVED_NLH_SPOT } from '../../../app/features/study/public/spot/default-solved-spot.ts'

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

test('standalone overlay publishes only when every batch validates', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'gto-overlay-publish-'))
  const dbPath = join(directory, 'library.sqlite')
  const batches = ['first', 'second'].map((name) => join(directory, name))
  const spot = { ...DEFAULT_SOLVED_NLH_SPOT, reachSource: 'reported', solverSource: 'native_cfr' }
  const data = JSON.stringify(spot) + '\n'
  const digest = createHash('sha256').update(data).digest('hex')
  const manifest = (checksum: string) => JSON.stringify({
    schema: 'river-gto-overlay-test/v1', solverBinarySha256: 'fixture', totalSpots: 1,
    scenarios: [{
      profileId: spot.gametype, counts: { totalSpots: 1, byStreet: { preflop: 0, flop: 1, turn: 0, river: 0 }, flopReports: 0 },
      spotsJsonlPath: 'spots.jsonl', spotsJsonlSha256: checksum,
    }],
  })
  try {
    openGtoLibrarySqlite(dbPath, { readonly: false }).sqlite.close(true)
    const original = readFileSync(dbPath)
    for (const [index, batch] of batches.entries()) {
      mkdirSync(batch)
      writeFileSync(join(batch, 'spots.jsonl'), data)
      writeFileSync(join(batch, 'manifest.json'), manifest(index === 0 ? digest : 'invalid'))
    }
    const options = { dbPath, resultsDirs: batches, vacuum: false, coverageReportPath: null }
    await expect(publishNativeGtoOverlay(options)).rejects.toThrow('SHA-256 mismatch')
    expect(readFileSync(dbPath).equals(original)).toBe(true)
    expect(readdirSync(directory).sort()).toEqual(['first', 'library.sqlite', 'second'])
    writeFileSync(join(batches[1]!, 'manifest.json'), manifest(digest))
    expect(await publishNativeGtoOverlay(options)).toMatchObject({ dbPath, totalNodes: 1 })
  } finally {
    for (const batch of batches) {
      rmSync(join(batch, 'spots.jsonl'), { force: true })
      rmSync(join(batch, 'manifest.json'), { force: true })
      rmdirSync(batch)
    }
    rmSync(dbPath, { force: true })
    rmdirSync(directory)
  }
})
