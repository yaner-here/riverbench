import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectRoot } from '../../support/project-root.ts'

import { solveTree } from '../../../app/data/reference/river.js'

const cli = join(projectRoot, 'scripts/solve-offline-river.ts')
const job = {
  schemaVersion: 1,
  source: 'Synthetic unit test; never publish',
  maxNashConvBb: 0.01,
  model: {
    board: '2c 7d Jc 3c Qd', oop: 'AsAh:0.35 3s3h', ip: 'KsKh QsQh:0.65',
    pot: 10, stack: 25, betSizes: [4, 8], raiseSizes: [12, 25], maxRaises: 1, iterations: 350,
  },
}

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const run = (input: string, output: string) => Bun.spawnSync([process.execPath, cli, input, output])

function withJob(check: (dir: string, input: string, output: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'river-offline-'))
  const input = join(dir, 'job.json')
  const output = join(dir, 'run')
  try {
    check(dir, input, output)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('a passing run keeps byte-identical inputs, raw weighted solver data and engine hashes', () => withJob((_dir, input, output) => {
  const original = `${JSON.stringify({ ...job, model: { ...job.model, betSizes: [], raiseSizes: [] } }, null, 2)}\n`
  writeFileSync(input, original)
  const runResult = run(input, output)
  expect(runResult.exitCode).toBe(0)
  expect(readFileSync(join(output, 'input.json'), 'utf8')).toBe(original)
  const report = JSON.parse(readFileSync(join(output, 'report.json'), 'utf8'))
  const rawBytes = readFileSync(join(output, 'raw-solve.json'))
  const raw = JSON.parse(rawBytes.toString())
  expect(report).toMatchObject({
    passed: true, nashConvBb: 0, decisionNodes: 2, legalMatchups: 4, iterations: 350,
    inputSha256: digest(Buffer.from(original)), rawSha256: digest(rawBytes), rawBytes: rawBytes.length,
  })
  expect(raw.cfg.oop).toBe(job.model.oop)
  expect(raw.nodes[0].hands[0].frequencies).toEqual([1])
  const engineFiles = [
    'reference/river.js', 'reference/river-model.js', 'reference/omaha-range.js',
    'public/poker.js', 'public/wasm-solver.ts', 'public/river-gto.wasm',
  ]
  expect(Object.keys(report.solverFiles).sort()).toEqual(engineFiles.sort())
  for (const file of engineFiles) {
    const archived = readFileSync(join(output, 'engine', file))
    expect(archived).toEqual(readFileSync(join(projectRoot, 'app/data', file)))
    expect(report.solverFiles[file]).toBe(digest(archived))
  }
  expect(run(input, output).exitCode).toBe(1)
  expect(readFileSync(input, 'utf8')).toBe(original)
  expect(readFileSync(join(output, 'raw-solve.json'))).toEqual(rawBytes)
}))

test('a nonconverged run retains raw data but writes a failed report and exits 2', () => withJob((_dir, input, output) => {
  writeFileSync(input, JSON.stringify({ ...job, maxNashConvBb: 1e-14, model: { ...job.model, iterations: 20 } }))
  expect(run(input, output).exitCode).toBe(2)
  const report = JSON.parse(readFileSync(join(output, 'report.json'), 'utf8'))
  expect(report.passed).toBe(false)
  expect(report.nashConvBb).toBeGreaterThan(report.maxNashConvBb)
  expect(report.rawSha256).toBe(digest(readFileSync(join(output, 'raw-solve.json'))))
}))

test('missing thresholds, implicit tree parameters and locked or raked games cannot pass', () => withJob((dir, input, output) => {
  const invalidJobs = [
    { ...job, maxNashConvBb: undefined },
    { ...job, maxNashConvBb: 0 },
    { ...job, model: { ...job.model, betSizes: undefined } },
    { ...job, model: { ...job.model, locks: [] } },
    { ...job, model: { ...job.model, rake: 0.05 } },
    { ...job, model: { ...job.model, pot: '10' } },
  ]
  for (const invalid of invalidJobs) {
    writeFileSync(input, JSON.stringify(invalid))
    expect(run(input, output).exitCode).toBe(1)
    expect(readdirSync(dir)).toEqual(['job.json'])
  }
}))

test('impossible card deals keep the original input and emit no numerical report', () => withJob((_dir, input, output) => {
  const original = JSON.stringify({ ...job, model: { ...job.model, oop: 'AsAh', ip: 'AsKs' } })
  writeFileSync(input, original)
  expect(run(input, output).exitCode).toBe(1)
  expect(readFileSync(join(output, 'input.json'), 'utf8')).toBe(original)
  expect(readdirSync(output).sort()).toEqual(['engine', 'input.json'])
}))

test('the offline CLI can exceed the interactive limit without altering that default', () => withJob((_dir, input, output) => {
  const model = {
    board: 'As Kd 7c 4h 2s',
    oop: 'TT 99 88 77 AQs AJs ATs KQs KJs QJs JTs T9s 98s 87s AQo',
    ip: 'QQ JJ TT 99 AKs AQs AJs ATs KQs KJs KTs QJs JTs T9s 98s KQo',
    pot: 12, stack: 88, betSizes: [6, 12], raiseSizes: [36], maxRaises: 1, iterations: 800,
  }
  expect(() => solveTree(model)).toThrow('8000')
  expect(() => solveTree(model, { workLimit: Infinity })).toThrow()
  writeFileSync(input, JSON.stringify({ ...job, model }))
  const result = run(input, output)
  expect([0, 2]).toContain(result.exitCode)
  const report = JSON.parse(readFileSync(join(output, 'report.json'), 'utf8'))
  expect(report.work).toBe(91_852_800)
  expect(report.legalMatchups).toBe(3845)
}))

test('the CLI preserves the Omaha variant, Pot-Limit settings and engine source', () => withJob((_dir, input, output) => {
  writeFileSync(input, JSON.stringify({ ...job, variant: 'plo5', model: {
    ...job.model, board: 'As Kd Qh 7c 2d', oop: 'JcTc9s8s6d', ip: 'JdTd5s4s3d',
    betSizes: [], raiseSizes: [], maxRaises: 0, minBet: 1,
  } }))
  expect(run(input, output).exitCode).toBe(0)
  const report = JSON.parse(readFileSync(join(output, 'report.json'), 'utf8'))
  expect(report).toMatchObject({ game: 'heads-up-pot-limit-plo5-river-zero-rake', solver: 'omaha-river-tree-wasm-1', passed: true })
  expect(report.solverFiles['reference/omaha-range.js']).toBe(digest(readFileSync(join(output, 'engine/reference/omaha-range.js'))))
  const raw = JSON.parse(readFileSync(join(output, 'raw-solve.json'), 'utf8'))
  expect(raw).toMatchObject({ variant: 'plo5', cfg: { minBet: 1 }, nashConv: 0 })
}))
