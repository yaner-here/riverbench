import { expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectRoot } from '../../support/project-root.ts'

const exporter = join(projectRoot, 'scripts/gto', 'export-catalog.ts')
const profile = 'CashHuGeneral_HuNL100R100'
const preflop = 'R2.5-C'
const flop = '5s5dKc' // This exact order is intentionally preserved by the reference corpus.

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'river-catalog-test-'))
  const input = join(dir, 'input.sqlite')
  const output = join(dir, 'catalog.json')
  const db = new Database(input)
  db.exec(`CREATE TABLE gto_nodes (
    spot_key TEXT PRIMARY KEY, gametype TEXT, depth TEXT,
    actor_pos TEXT, street TEXT, board TEXT, preflop_actions TEXT,
    flop_actions TEXT, turn_actions TEXT, river_actions TEXT, history_spot INTEGER
  )`)
  const insert = db.query('INSERT INTO gto_nodes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  insert.run(`${profile}|100|R2.5|1|`, profile, '100', 'BB', 'preflop', '', 'R2.5', '', '', '', 1)
  insert.run(`${profile}|100|${preflop}|0|${flop}|||`, profile, '100', 'BB', 'flop', flop, preflop, '', '', '', 0)
  insert.run(`${profile}|100|${preflop}|1|${flop}|X||`, profile, '100', 'SB', 'flop', flop, preflop, 'X', '', '', 1)
  insert.run(`${profile}|100|${preflop}|3|${flop}Ac|X-X||`, profile, '100', 'BB', 'turn', `${flop}Ac`, preflop, 'X-X', '', '', 3)
  insert.run(`${profile}|100|${preflop}|5|${flop}Ac7d|X-X|X-X|`, profile, '100', 'BB', 'river', `${flop}Ac7d`, preflop, 'X-X', 'X-X', '', 5)
  db.close()
  const run = (scope: string, destination = output) => Bun.spawnSync([
    process.execPath, exporter, '--db', input, '--output', destination, '--scope', scope,
  ])
  return { input, output, run, close: () => rmSync(dir, { recursive: true, force: true }) }
}

test('catalog exporter preserves full SQLite identity and exact root scope without touching the database', () => {
  const sample = fixture()
  try {
    const before = readFileSync(sample.input)
    const root = sample.run('flop-roots')
    expect(root.exitCode, root.stderr.toString()).toBe(0)
    expect(JSON.parse(readFileSync(sample.output, 'utf8'))).toEqual({
      schema: 'river-gto-catalog/v1', spots: [{
        spotKey: `${profile}|100|${preflop}|0|${flop}|||`, profile, depth: 100, actorPos: 'BB',
        street: 'flop', board: flop, preflopActions: preflop, flopActions: '', turnActions: '', riverActions: '', historySpot: 0,
      }],
    })
    const all = sample.run('all')
    expect(all.exitCode, all.stderr.toString()).toBe(0)
    const catalog = JSON.parse(readFileSync(sample.output, 'utf8'))
    expect(catalog.spots.map((spot: { spotKey: string }) => spot.spotKey).sort()).toEqual([
      `${profile}|100|R2.5|1|`,
      `${profile}|100|${preflop}|0|${flop}|||`,
      `${profile}|100|${preflop}|1|${flop}|X||`,
      `${profile}|100|${preflop}|3|${flop}Ac|X-X||`,
      `${profile}|100|${preflop}|5|${flop}Ac7d|X-X|X-X|`,
    ].sort())
    expect(sample.run('all', sample.input).exitCode).not.toBe(0)
    expect(readFileSync(sample.input).equals(before)).toBe(true)
  } finally {
    sample.close()
  }
})

test('catalog exporter refuses a key that disagrees with its persisted lookup fields', () => {
  const sample = fixture()
  try {
    const db = new Database(sample.input)
    db.query("UPDATE gto_nodes SET board = 'Kd5d5s' WHERE history_spot = 0").run()
    db.close()
    const result = sample.run('all')
    expect(result.exitCode).not.toBe(0)
    expect(result.stderr.toString()).toContain('key does not match')
    expect(() => readFileSync(sample.output)).toThrow()
  } finally {
    sample.close()
  }
})
