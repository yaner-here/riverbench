import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { projectRoot } from '../../support/project-root.ts'

const profile = 'CashHuGeneral_HuNL100R100'
const boards = ['AsKd7c', 'AdQh5s', 'AcTc4d', '8s8h3c', '4s4d2h', 'Ts9d5c', 'Ac7h5c', 'Jc3s3d', '5s5dKc', 'Jd8s5d', 'Tc4s3s', 'AsTd4h']
const toolsDir = join(projectRoot, 'scripts/gto')
const batch = join(toolsDir, 'batch.ts')
const fake = join(import.meta.dir, 'fixtures', 'fake-gto.ts')
const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')

let scratch: string
let fakeSolver: string
const fixtureRoots: string[] = []
const integrationTimeout = 30_000

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), 'river-gto-batch-test-'))
  fakeSolver = join(scratch, process.platform === 'win32' ? 'river-gto-test.exe' : 'river-gto-test')
  const compiled = Bun.spawnSync([process.execPath, 'build', '--compile', fake, '--outfile', fakeSolver])
  if (compiled.exitCode !== 0) throw new Error(compiled.stderr.toString())
}, 30_000)

function safeRm(dir: string) {
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      rmSync(dir, { recursive: true, force: true })
      return
    } catch {
      Bun.sleepSync(40)
    }
  }
}

afterEach(() => {
  for (const root of fixtureRoots.splice(0)) safeRm(root)
})

afterAll(() => {
  if (scratch) safeRm(scratch)
})

function reference(root: string, path: string, bytes: string) {
  const absolute = join(root, path)
  mkdirSync(dirname(absolute), { recursive: true })
  writeFileSync(absolute, bytes)
  return { path: relative(root, absolute).replaceAll('\\', '/'), sha256: sha256(bytes) }
}

function jsonReference(root: string, path: string, data: unknown) {
  return reference(root, path, `${JSON.stringify(data)}\n`)
}

function flopModel(board: string, actorSeat: number) {
  const cards = board.match(/../g)!.join(' ')
  return `river-gto-v2
mode ${profile} 100 2
variant nlhe
utility chip_ev
limits 50 2 100000 2000000000 32 100
algorithm cfr
state ${actorSeat} 0 0 2 0 2 0 1 1 0
straddle -1 0
rake 1 0 0 0
board 3 ${cards}
deck 0
seats 2
seat 195 5 0 0 0 -1 1
hand 1 Qs Qd
seat 195 5 0 0 0 -1 1
hand 1 Ks Kh
street_tree 0 max_raises -1 bets 1 0 oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0
street_tree 1 max_raises -1 bets 1 1 to 10 oop_bets 0 ip_bets 0 raises 1 1 to 10 oop_raises 0 ip_raises 0
street_tree 2 max_raises -1 bets 1 0 oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0
street_tree 3 max_raises -1 bets 1 0 oop_bets 0 ip_bets 0 raises 1 0 oop_raises 0 ip_raises 0
locks 0
`
}

type JobOptions = {
  behavior?: string
  modelBoard?: string
  modelActor?: number
  sourceKind?: 'self_generated' | 'authorized_external' | 'demo'
  sourceSpotKey?: string
  threshold?: number
}

function setup(jobOptions: Array<JobOptions | null>) {
  const root = mkdtempSync(join(scratch, 'case-'))
  fixtureRoots.push(root)
  const trace = join(root, 'solver-invocations.txt')
  const output = join(root, 'store')
  const spots = jobOptions.map((_, index) => ({
    spotKey: `${profile}|100|R2.5-C|0|${boards[index]}|||`,
    profile,
    depth: 100,
    actorSeat: 0,
    actorPos: 'BB',
  }))
  const catalog = {
    ...jsonReference(root, 'catalog.json', { schema: 'river-gto-catalog/v1', spots }),
    reference: 'separately enumerated test root catalog',
  }
  const behaviors: Record<string, string> = {}
  const jobs = jobOptions.flatMap((options, index) => {
    if (!options) return []
    const spot = spots[index]!
    const model = reference(
      root,
      `models/${index}/${options.behavior ?? 'valid'}.gto`,
      flopModel(options.modelBoard ?? boards[index]!, options.modelActor ?? spot.actorSeat),
    )
    behaviors[model.sha256] = options.behavior ?? 'valid'
    const description = `deterministic test scenario ${index}`
    const source = jsonReference(root, `sources/${index}.json`, {
      schema: 'river-gto-source/v1',
      kind: options.sourceKind ?? 'self_generated',
      reference: description,
      ...spot,
      spotKey: options.sourceSpotKey ?? spot.spotKey,
      modelSha256: model.sha256,
    })
    return [{ ...spot, model, source: { ...source, reference: description }, threshold: {
      nashConv: options.threshold ?? .01,
      units: 'chips',
    } }]
  })
  const manifest = { schema: 'river-gto-batch/v1', catalog, jobs }
  const run = (extra: string[] = []) => {
    const file = jsonReference(root, 'batch.json', manifest)
    const processResult = Bun.spawnSync([
      process.execPath, batch, '--manifest', join(root, file.path), '--solver', fakeSolver,
      '--output', output, '--jobs', '2', ...extra,
    ], { env: { ...process.env, FAKE_GTO_TRACE: trace, FAKE_GTO_CASES: JSON.stringify(behaviors) } })
    return { exitCode: processResult.exitCode, stdout: processResult.stdout.toString(),
      stderr: processResult.stderr.toString(), manifestSha: file.sha256 }
  }
  const files = (dir: string) => {
    try {
      return readdirSync(join(output, dir), { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => join(entry.parentPath, entry.name))
        .sort()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return []
    }
  }
  const invocations = () => {
    try {
      return readFileSync(trace, 'utf8').trim().split('\n')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return []
    }
  }
  return { root, output, jobs, spots, manifest, run, files, invocations }
}

function expectSuccess(result: ReturnType<ReturnType<typeof setup>['run']>) {
  expect(result.exitCode, `${result.stdout}\n${result.stderr}`).toBe(0)
}

function archivedBytes(output: string, digest: string) {
  expect(digest).toMatch(/^[a-f0-9]{64}$/)
  const path = join(output, 'evidence', 'sha256', digest.slice(0, 2), digest)
  const bytes = readFileSync(path)
  expect(sha256(bytes)).toBe(digest)
  return { path, bytes }
}

describe('native offline batch publication', () => {
  test('accepts exact coverage and retains checked evidence at the threshold', () => {
    const fixture = setup([{}, {}])
    const result = fixture.run(['--require-complete'])
    expectSuccess(result)
    expect(fixture.invocations()).toHaveLength(2)
    expect(fixture.files('results')).toHaveLength(2)
    const summary = JSON.parse(result.stdout)
    expect(summary.counts).toEqual({ catalog: 2, planned: 2, accepted: 2, reused: 0, failed: 0, uncovered: 0 })
    for (const [index, { spotKey }] of fixture.spots.entries()) {
      const receipts = fixture.files(`results/${sha256(spotKey)}`)
      expect(receipts).toHaveLength(1)
      const receipt = JSON.parse(readFileSync(receipts[0]!, 'utf8'))
      expect(receipt.status).toBe('accepted')
      expect(receipt.assertions.identity.spotKey).toBe(spotKey)
      expect(receipt.metrics).toMatchObject({ nashConv: .01, rootRows: 1, strategyRows: 1 })
      expect(JSON.parse(archivedBytes(fixture.output, receipt.stdoutSha256).bytes.toString()).nash_conv).toBe(.01)
      for (const file of [fixture.jobs[index]!.model, fixture.jobs[index]!.source, fixture.manifest.catalog]) {
        expect(archivedBytes(fixture.output, file.sha256).bytes.equals(readFileSync(join(fixture.root, file.path)))).toBe(true)
      }
    }
    expect(fixture.files('runs').map(file => relative(fixture.output, file).replaceAll('\\', '/')))
      .toContain(`runs/${result.manifestSha}.json`)
  }, integrationTimeout)

  test('partial work is reusable but cannot pass the complete publication gate', () => {
    const fixture = setup([{}, null])
    expectSuccess(fixture.run())
    expect(fixture.files('results')).toHaveLength(1)
    const resumed = fixture.run(['--require-complete'])
    expect(resumed.exitCode).toBe(1)
    expect(JSON.parse(resumed.stdout).counts).toEqual({ catalog: 2, planned: 1, accepted: 1, reused: 1, failed: 0, uncovered: 1 })
    expect(fixture.invocations()).toHaveLength(1)
    expect(fixture.files('results')).toHaveLength(1)
    expect(fixture.files(`results/${sha256(fixture.spots[1]!.spotKey)}`)).toHaveLength(0)
  }, integrationTimeout)

  test('tampered cached solver evidence is quarantined and never counted as reused', () => {
    const fixture = setup([{}])
    expectSuccess(fixture.run())
    const receipt = JSON.parse(readFileSync(fixture.files('results')[0]!, 'utf8'))
    const saved = archivedBytes(fixture.output, receipt.stdoutSha256)
    writeFileSync(saved.path, '{"invalid":"tampered"}')
    const retried = fixture.run(['--require-complete'])
    expectSuccess(retried)
    expect(JSON.parse(retried.stdout).counts).toEqual({ catalog: 1, planned: 1, accepted: 1, reused: 0, failed: 0, uncovered: 0 })
    expect(fixture.invocations()).toHaveLength(2)
    expect(fixture.files('invalid-receipts')).toHaveLength(1)
    expect(archivedBytes(fixture.output, receipt.stdoutSha256).bytes.equals(saved.bytes)).toBe(true)
  }, integrationTimeout)

  test('quality failure stays uncovered while a separate accepted job is retained', () => {
    const fixture = setup([{}, { behavior: 'above-threshold' }])
    const result = fixture.run(['--require-complete'])
    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout).results.map((row: { status: string }) => row.status)).toEqual(['accepted', 'threshold_failed'])
    expect(fixture.invocations()).toHaveLength(2)
    expect(fixture.files(`results/${sha256(fixture.spots[0]!.spotKey)}`)).toHaveLength(1)
    expect(fixture.files(`results/${sha256(fixture.spots[1]!.spotKey)}`)).toHaveLength(0)
    expect(fixture.files(`attempts/${sha256(fixture.spots[1]!.spotKey)}`)).toHaveLength(1)
  }, integrationTimeout)

  test('rejects every false native output without creating accepted receipts', () => {
    const behaviors = [
      'exit-error', 'invalid-json', 'wrong-profile', 'wrong-units', 'invalid-probabilities',
      'inconsistent-nashconv', 'duplicate-row', 'wrong-actor', 'nonroot',
      'invalid-zero-reach', 'invalid-counterfactual-reach', 'invalid-action-ev',
    ]
    const fixture = setup(behaviors.map(behavior => ({ behavior })))
    const result = fixture.run()
    expect(result.exitCode).toBe(1)
    expect(fixture.invocations(), `${result.stdout}\n${result.stderr}`).toHaveLength(behaviors.length)
    const summary = JSON.parse(result.stdout)
    expect(summary.counts.accepted).toBe(0)
    expect(summary.counts.uncovered).toBe(behaviors.length)
    for (const [index, behavior] of behaviors.entries()) {
      expect(summary.results[index].spotKey).toBe(fixture.spots[index]!.spotKey)
      expect(summary.results[index].status, behavior).toBe(behavior === 'exit-error' ? 'solver_failed' : 'invalid')
    }
    expect(fixture.files('results')).toHaveLength(0)
    expect(fixture.files('attempts')).toHaveLength(behaviors.length)
  }, integrationTimeout)

  test('rejects sampled solver output even with otherwise valid exact metrics', () => {
    const fixture = setup([{ behavior: 'sampled-output' }])
    const result = fixture.run(['--require-complete'])
    expect(result.exitCode).toBe(1)
    expect(fixture.invocations()).toHaveLength(1)
    expect(JSON.parse(result.stdout).counts).toMatchObject({ accepted: 0, failed: 1, uncovered: 1 })
    expect(fixture.files('results')).toHaveLength(0)
    const attempts = fixture.files('attempts')
    expect(attempts).toHaveLength(1)
    const attempt = JSON.parse(readFileSync(attempts[0]!, 'utf8'))
    expect(attempt.status).toBe('invalid')
    expect(attempt.detail).toContain('Unsupported solver output certification format')
    const raw = JSON.parse(archivedBytes(fixture.output, attempt.stdoutSha256).bytes.toString())
    expect(raw).toMatchObject({ schema: 'river-gto-sampled/v1', nash_conv: .01 })
  }, integrationTimeout)

  test('rejects sealed evidence that describes a different or demo model', () => {
    const fixture = setup([
      { modelBoard: 'AdQh5s' }, { modelActor: 1 }, { sourceKind: 'demo' },
      { sourceSpotKey: `${profile}|100|R2.5-C|0|AdQh5s|||` }, { sourceKind: 'authorized_external' },
    ])
    const result = fixture.run()
    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.stdout).counts.failed).toBe(5)
    expect(fixture.invocations()).toHaveLength(0)
    expect(fixture.files('results')).toHaveLength(0)
  }, integrationTimeout)

  test.each(['catalog', 'model', 'source'] as const)('rejects tampered %s bytes before solving', (kind) => {
    const fixture = setup([{}])
    const artifact = kind === 'catalog' ? fixture.manifest.catalog : fixture.jobs[0]![kind]
    const path = join(fixture.root, artifact.path)
    writeFileSync(path, `${readFileSync(path, 'utf8')}\n`)
    expect(fixture.run().exitCode).not.toBe(0)
    expect(fixture.invocations()).toHaveLength(0)
    expect(fixture.files('results')).toHaveLength(0)
  }, integrationTimeout)

  test('audit requires an explicit pin for competing valid receipts and rechecks archived bytes', () => {
    const fixture = setup([{}])
    expectSuccess(fixture.run())
    const first = JSON.parse(readFileSync(fixture.files('results')[0]!, 'utf8'))
    fixture.jobs[0]!.threshold.nashConv = .02
    expectSuccess(fixture.run())
    expect(fixture.files('results')).toHaveLength(2)

    const report = join(fixture.root, 'audit.json')
    const audit = (extra: string[] = []) => {
      const run = Bun.spawnSync([
        process.execPath, join(toolsDir, 'audit.ts'), '--catalog', join(fixture.root, fixture.manifest.catalog.path),
        '--output', report, '--evidence', fixture.output, '--require-complete', ...extra,
      ])
      if (run.exitCode === 2) throw new Error(run.stderr.toString())
      return { code: run.exitCode, report: JSON.parse(readFileSync(report, 'utf8')) }
    }
    const ambiguous = audit()
    expect(ambiguous.code).toBe(1)
    expect(ambiguous.report.counts).toMatchObject({ covered: 0, uncovered: 1, ambiguous: 1, invalidReceipts: 0 })
    expect(ambiguous.report.results[0]).toMatchObject({ spotKey: fixture.spots[0]!.spotKey, status: 'ambiguous' })
    expect(ambiguous.report.results[0].candidates).toHaveLength(2)

    const pin = jsonReference(fixture.root, 'pins.json', {
      schema: 'river-gto-audit-pins/v1', pins: [{ spotKey: fixture.spots[0]!.spotKey, resultId: first.resultId }],
    })
    const pinArgs = ['--pins', join(fixture.root, pin.path)]
    const pinned = audit(pinArgs)
    expect(pinned.code).toBe(0)
    expect(pinned.report.results[0]).toMatchObject({ status: 'covered', selected: { resultId: first.resultId } })
    expect(pinned.report.counts).toMatchObject({ covered: 1, uncovered: 0, invalidReceipts: 0 })

    // The two thresholds seal different receipt IDs but attest to the same raw strategy.
    // Damaging that blob removes both candidates, including the pinned one.
    const raw = archivedBytes(fixture.output, first.stdoutSha256)
    writeFileSync(raw.path, 'corrupt native result')
    const corrupted = audit(pinArgs)
    expect(corrupted.code).toBe(1)
    expect(corrupted.report.results[0]).toMatchObject({ status: 'invalid_pin', candidates: [] })
    expect(corrupted.report.counts).toMatchObject({ covered: 0, uncovered: 1, invalidPins: 1, invalidReceipts: 2 })
    expect(corrupted.report.invalidReceipts.every((item: { detail: string }) => item.detail.includes('SHA-256'))).toBe(true)
  }, integrationTimeout)

  test('an empty reference cannot claim complete publication', () => {
    const empty = setup([])
    expect(empty.run(['--require-complete']).exitCode).not.toBe(0)
    expect(empty.invocations()).toHaveLength(0)
    expect(empty.files('results')).toHaveLength(0)
  }, integrationTimeout)

  test('rejects duplicate jobs for one key and unknown target keys', () => {
    const duplicate = setup([{}])
    duplicate.jobs.push(duplicate.jobs[0]!)
    expect(duplicate.run().exitCode).not.toBe(0)
    expect(duplicate.invocations()).toHaveLength(0)

    const unknown = setup([{}])
    unknown.jobs[0]!.spotKey = `${profile}|100|R4-C|0|AsKd7c|||`
    expect(unknown.run().exitCode).not.toBe(0)
    expect(unknown.invocations()).toHaveLength(0)
    expect(unknown.files('results')).toHaveLength(0)
  }, integrationTimeout)
})
