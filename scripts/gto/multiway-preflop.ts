import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { derivePostflopRangesFromPreflop, analyzePreflopActions } from '../../app/data/public/hand-progression.ts'
import { deck, parseRange } from '../../app/data/public/poker.js'
import { openGtoLibrarySqlite, type GtoDb } from '../../app/data/storage/drizzle/connection.ts'
import { gtoNodes } from '../../app/data/storage/drizzle/gto-schema.ts'
import { atomicJSON, hashFile } from './batch.ts'
import { assessPilotRuns, createPilotPayload, pilot, pilotActions, pilotSpotKey, readPilotRun } from './multiway-preflop-strategy.ts'
import { rebasePreflopSizes } from '../../app/data/gto/preflop-sizes.ts'
import { emitCatalogGtoModel, emitProfileReplayTrace, getProfileSpec, type EmitModelOptions, type StreetTreeSpec } from '../../app/data/gto/profile-specs.ts'

const spot = { spotKey: pilotSpotKey, profile: pilot.gametype, depth: Number(pilot.depth), actorPos: pilot.actorPos }
const checkStreet: StreetTreeSpec = { maxRaises: 0, bets: [], raises: [] }
const preflop: StreetTreeSpec = { maxRaises: 3, raises: [{ kind: 'bb', bb: 2.5 }, { kind: 'bb', bb: 14 }, { kind: 'allin' }] }
const halfPotFlop: StreetTreeSpec = { maxRaises: 1, bets: [{ kind: 'pot', fraction: 0.5 }], raises: [] }
const reference = 'RiverBench NL50 four-way BB research pilot, R2.5-F-F-C-C'
const rake = getProfileSpec(spot.profile).rake

type Positions = typeof pilot.seatPositions[number]
const bbReplayActions = [
  { seatPos: 'UTG', action: 'raise:250' }, { seatPos: 'HJ', action: 'fold' }, { seatPos: 'CO', action: 'fold' },
  { seatPos: 'BTN', action: 'call' }, { seatPos: 'SB', action: 'call' },
] as const
const utgReplayActions = [...bbReplayActions, { seatPos: 'BB', action: 'raise:1400' }] as const
const actionHistory = (actions: ReadonlyArray<{ seatPos: Positions; action: string }>) =>
  actions.map(({ seatPos, action }) => `/${pilot.seatPositions.indexOf(seatPos)}=${action}`).join('')
const bbHistory = actionHistory(bbReplayActions)
const utgHistory = actionHistory(utgReplayActions)
const preflopSizes: NonNullable<EmitModelOptions['preflopSizes']> = [
  { publicHistory: utgHistory, sizes: [{ kind: 'bb', bb: 29.5 }, { kind: 'allin' }] },
]

type RangeSource = { reference: string; ranges: Record<Positions, string> }
type ReplaySeat = { position: Positions; stack: number; committed: number; street_committed: number; dead_committed: number;
  folded: boolean; last_acted_bet: number | null }
type Replay = { actor_seat: number; actor_pos: string; current_bet: number; last_full_raise: number; initial_street_raises: number;
  pot: number; action_history: string; actions: string[]; seats: ReplaySeat[] }

function templateRanges(): RangeSource {
  const replay = analyzePreflopActions(pilot.preflopActions, 6, spot.depth, pilot.gametype)
  return {
    reference: 'RiverBench preflop range templates with uniform HJ and CO folded priors',
    ranges: {
      UTG: derivePostflopRangesFromPreflop(replay, 'BB', 'UTG').ipRange,
      HJ: '*', CO: '*',
      BTN: derivePostflopRangesFromPreflop(replay, 'BTN', 'UTG').ipRange,
      SB: derivePostflopRangesFromPreflop(replay, 'SB', 'UTG').oopRange,
      BB: '*',
    },
  }
}

function seatRange(source: RangeSource, position: Positions) {
  const range = source.ranges?.[position]
  if (typeof range !== 'string' || !range || (position === 'BB' && range !== '*')) {
    throw new Error(`Missing range for ${position} or BB range is not "*"`)
  }
  const hands = parseRange(range)
  const groups = new Map<string, { count: number; weight: number; expected: number }>()
  for (const { a, b, w } of hands) {
    const rankA = Math.floor(a / 4)
    const rankB = Math.floor(b / 4)
    const suited = a % 4 === b % 4
    const key = `${Math.min(rankA, rankB)},${Math.max(rankA, rankB)},${suited}`
    const group = groups.get(key) ?? { count: 0, weight: w, expected: rankA === rankB ? 6 : suited ? 4 : 12 }
    if (!(w > 0 && Number.isFinite(w)) || group.weight !== w) throw new Error(`Invalid or suit-asymmetric range for ${position}`)
    group.count++
    groups.set(key, group)
  }
  if (!groups.size || [...groups.values()].some(({ count, expected }) => count !== expected)) {
    throw new Error(`Expected a nonempty, suit-symmetric range for ${position}`)
  }
  return hands.map(({ a, b, w }) => ({ cards: [deck[a]!, deck[b]!], weight: w }))
}

async function command(args: string[], timeout?: number) {
  const child = Bun.spawn(args, { stdout: 'pipe', stderr: 'pipe', ...(timeout && { signal: AbortSignal.timeout(timeout) }) })
  const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { stdout, stderr, exitCode }
}

function positive(value: string, label: string, limit: number) {
  const number = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1 || number > limit) {
    throw new Error(`${label} must be an integer from 1 to ${limit}`)
  }
  return number
}

async function jsonFile<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T
}

export function stagePilotPayload(db: GtoDb, payload: ReturnType<typeof createPilotPayload>) {
  const { spotKey, gametype, depth, preflopActions, flopActions, turnActions, riverActions, board, historySpot,
    street, actorPos, villainPos, potType, potBb, stackBb } = payload
  db.insert(gtoNodes).values({ spotKey, gametype, depth, preflopActions, flopActions, turnActions, riverActions, board,
    historySpot, street, actorPos, villainPos, potType, potBb, stackBb,
    payloadZstd: Buffer.from(Bun.zstdCompressSync(new TextEncoder().encode(JSON.stringify(payload)))),
  }).run()
}

async function main() {
  const { values } = parseArgs({ options: {
    solver: { type: 'string' }, output: { type: 'string' }, ranges: { type: 'string' }, stage: { type: 'boolean' },
    seeds: { type: 'string', default: '41,97,173' }, iterations: { type: 'string', default: '2000' },
    evaluations: { type: 'string', default: '2000' }, buckets: { type: 'string', default: '16' },
    threads: { type: 'string', default: '4' },
    'max-work': { type: 'string', default: '500000000' }, 'timeout-ms': { type: 'string', default: '900000' },
    checkdown: { type: 'boolean' },
  } })
  if (!values.solver || !values.output) throw new Error('Provide --solver FILE and --output NEW_DIRECTORY')
  const solver = resolve(values.solver)
  const output = resolve(values.output)
  const iterations = positive(values.iterations, 'Training iterations', 10_000_000)
  const evaluations = positive(values.evaluations, 'Evaluation deals', 10_000_000)
  const buckets = positive(values.buckets, 'Postflop buckets', 4096)
  if (buckets < 2) throw new Error('Postflop buckets must be at least 2')
  const maxWork = positive(values['max-work'], 'Work limit', Number.MAX_SAFE_INTEGER)
  const threads = positive(values.threads, 'Threads', 16)
  const timeout = positive(values['timeout-ms'], 'Timeout', 86_400_000)
  const seeds = values.seeds.split(',').map((seed) => positive(seed, 'Seed', Number.MAX_SAFE_INTEGER))
  if (new Set(seeds).size !== seeds.length) throw new Error('Seeds must be distinct')
  const rangeSource = values.ranges ? await jsonFile<RangeSource>(resolve(values.ranges)) : templateRanges()
  if (typeof rangeSource.reference !== 'string' || !rangeSource.reference.trim()) throw new Error('A range source reference is required')
  const hands = Object.fromEntries(pilot.seatPositions.map((position) => [position, seatRange(rangeSource, position)]))
  const solverSha256 = await hashFile(solver)
  await mkdir(dirname(output), { recursive: true })
  await mkdir(output)
  const options: EmitModelOptions = {
    profileId: spot.profile, depthBb: spot.depth, chipsPerBb: pilot.chipsPerBb, iterations,
    threads, maxWork, algorithm: 'cfr_plus', rakeOverride: rake, preflopSizes,
    streetOverrides: { 0: preflop, 1: values.checkdown ? checkStreet : halfPotFlop, 2: checkStreet, 3: checkStreet },
  }
  const preflopContinuation = 'preflop-bb-14bb-or-jam/utg-29.5bb-or-jam-after-14bb'
  const continuation = values.checkdown ? `${preflopContinuation}/checkdown` :
    `${preflopContinuation}/half-pot-flop/check-turn-river/${buckets}-postflop-buckets`
  const startPath = join(output, 'start.gto')
  const tracePath = join(output, 'root.trace')
  const utgTracePath = join(output, 'utg-after-bb-14.trace')
  const catalogPath = join(output, 'catalog.json')
  const rangePath = join(output, 'ranges.json')
  const traceFor = (actions: typeof bbReplayActions | typeof utgReplayActions, expectedActorPos: Positions) =>
    emitProfileReplayTrace({ profileId: spot.profile, chipsPerBb: pilot.chipsPerBb, steps: actions.map(action => ({ kind: 'act', ...action })),
      stop: { street: 'preflop', expectedActorPos } })
  await Promise.all([
    Bun.write(startPath, emitCatalogGtoModel(options)),
    Bun.write(tracePath, traceFor(bbReplayActions, pilot.actorPos)),
    Bun.write(utgTracePath, traceFor(utgReplayActions, 'UTG')),
    atomicJSON(catalogPath, { schema: 'river-gto-catalog/v1', spots: [{ ...spot, livePositions: pilot.livePositions,
      seatPositions: pilot.seatPositions, startingStacksBb: pilot.seatPositions.map(() => spot.depth), publicPotBb: pilot.potBb }] }),
    atomicJSON(rangePath, { ...rangeSource, continuation, rake }),
  ])
  const runReplay = async (path: string, position: Positions) => {
    const result = await command([solver, 'replay', startPath, path], timeout)
    if (result.exitCode !== 0) throw new Error(`Native ${position} replay failed: ${result.stderr.trim()}`)
    return { report: JSON.parse(result.stdout) as Replay, raw: result.stdout }
  }
  const [bbReplay, utgReplay] = await Promise.all([runReplay(tracePath, pilot.actorPos), runReplay(utgTracePath, 'UTG')])
  const replay = bbReplay.report
  const bb = replay.seats[replay.actor_seat]
  if (replay.actor_seat !== pilot.actorSeat || replay.actor_pos !== pilot.actorPos || replay.pot !== pilot.potBb * pilot.chipsPerBb ||
    replay.initial_street_raises !== 1 || replay.action_history !== bbHistory ||
    !bb || bb.stack !== pilot.stackBb * pilot.chipsPerBb || replay.current_bet - bb.street_committed !== pilot.callBb * pilot.chipsPerBb ||
    replay.seats.filter((seat) => !seat.folded).map((seat) => seat.position).join(',') !== pilot.livePositions.join(',') ||
    replay.actions.join(',') !== pilotActions.map((action) => action.native).join(',')) throw new Error('Native replay does not match the target BB decision')
  const utg = utgReplay.report
  if (utg.actor_seat !== pilot.seatPositions.indexOf('UTG') || utg.actor_pos !== 'UTG' || utg.action_history !== utgHistory ||
    utg.pot !== 2150 || utg.current_bet !== 1400 || utg.last_full_raise !== 1150 || utg.initial_street_raises !== 2 ||
    utg.actions.join(',') !== 'fold,call,raise:2950,raise:10000') {
    throw new Error('Native replay does not match the target UTG decision after the 14 bb squeeze')
  }
  await Promise.all([
    Bun.write(join(output, 'replay.json'), bbReplay.raw),
    Bun.write(join(output, 'utg-after-bb-14.replay.json'), utgReplay.raw),
  ])
  const bbPreflopSizes = rebasePreflopSizes(preflopSizes, replay.action_history)

  const resource = async (path: string) => ({ path, sha256: await hashFile(path), reference })
  const [catalog, startModel, trace, rangeAttachment] = await Promise.all([catalogPath, startPath, tracePath, rangePath].map(resource))
  const runs = []
  const results = []
  const errors: string[] = []
  for (const [index, seed] of seeds.entries()) {
    const trainingIterations = seeds.length > 1 && index === seeds.length - 1 ? iterations * 2 : iterations
    const directory = join(output, `seed-${seed}`)
    await mkdir(directory)
    const modelPath = join(directory, 'bb.gto')
    await Bun.write(modelPath, emitCatalogGtoModel({ ...options, iterations: trainingIterations, preflopSizes: bbPreflopSizes,
      firstToAct: replay.actor_seat, currentBet: replay.current_bet, lastFullRaise: replay.last_full_raise,
      initialStreetRaises: replay.initial_street_raises, seats: replay.seats.map((seat) => ({
        stack: seat.stack, committed: seat.committed - seat.dead_committed, streetCommitted: seat.street_committed, deadCommitted: seat.dead_committed,
        folded: seat.folded, lastActedBet: seat.last_acted_bet, hands: hands[seat.position],
      })),
    }))
    const model = await resource(modelPath)
    const sourcePath = join(directory, 'source.json')
    const identity = { ...spot, actorSeat: pilot.actorSeat }
    await atomicJSON(sourcePath, { schema: 'river-gto-source/v1', ...identity, modelSha256: model.sha256, reference,
      kind: 'self_generated', attachments: [rangeAttachment], replay: { startModel, trace } })
    const manifestPath = join(directory, 'manifest.json')
    // Batch receipts verify custody and model consistency. Release thresholds are applied across seeds below.
    await atomicJSON(manifestPath, { schema: 'river-gto-batch/v1', catalog, solverSha256, jobs: [{
      ...identity, model, source: await resource(sourcePath), threshold: { nashConv: 120000, units: 'chips' }, backend: 'sample',
      sample: { seed, evalIterations: evaluations, algorithm: 'cfr_plus', initialStreetOnly: true, abstraction: 'canonical_preflop', buckets },
    }] })
    const evidence = join(directory, 'batch')
    const auditPath = join(directory, 'audit.json')
    const start = performance.now()
    try {
      const batch = await command([process.execPath, join(import.meta.dir, 'batch.ts'), '--manifest', manifestPath,
        '--solver', solver, '--output', evidence, '--timeout-ms', String(timeout), '--require-preflop-replay', '--require-complete'])
      if (batch.exitCode !== 0) throw new Error(batch.stderr.trim() || batch.stdout.trim() || `Batch exited ${batch.exitCode}`)
      const audit = await command([process.execPath, join(import.meta.dir, 'audit.ts'), '--catalog', catalogPath,
        '--evidence', evidence, '--output', auditPath, '--solver-sha256', solverSha256, '--require-preflop-replay', '--require-complete'])
      if (audit.exitCode !== 0) throw new Error(audit.stderr.trim() || audit.stdout.trim() || `Audit exited ${audit.exitCode}`)
      const audited = await jsonFile<{ results: { spotKey: string; status: string; selected?: { receipt: string; stdoutSha256: string } }[] }>(auditPath)
      const record = audited.results.find((record) => record.spotKey === pilotSpotKey && record.status === 'covered')?.selected
      if (!record) throw new Error('Audit did not select the requested spot')
      const receipt = await jsonFile<{ assertions: { identity: { modelSha256: string } } }>(record.receipt)
      if (receipt.assertions.identity.modelSha256 !== model.sha256) throw new Error('Audit did not select the requested model')
      const digest = record.stdoutSha256
      const run = readPilotRun(await jsonFile(join(evidence, 'evidence', 'sha256', digest.slice(0, 2), digest)))
      if (run.seed !== seed || run.iterations !== trainingIterations || run.evaluations !== evaluations) throw new Error('Sample budgets differ from the verified job')
      const result = { seed, trainingIterations, evaluations, modelSha256: model.sha256, audit: auditPath,
        seconds: (performance.now() - start) / 1000, work: run.work, sampledNashConvBb100: run.sampledNashConvBb100,
        perSeatDeviationBb100: run.perSeatDeviationBb100, rootClasses: run.cells.size,
        minHandDeals: Math.min(...[...run.cells.values()].map((cell) => Math.round(cell.mass * evaluations))),
        actionFrequencies: run.actionFrequencies, t9s: run.cells.get('T9s') }
      runs.push(run)
      results.push(result)
      console.log(JSON.stringify(result))
    } catch (error) {
      const detail = `Seed ${seed}: ${error instanceof Error ? error.message : String(error)}`
      errors.push(detail)
      console.error(detail)
    }
  }
  const quality = assessPilotRuns(runs)
  const reasons = [...errors, ...quality.reasons]
  if (!values.ranges) reasons.push('Template ranges are for research only. A documented conditional range source is required.')
  if (values.checkdown) reasons.push('The checkdown control cannot be staged.')
  const passed = reasons.length === 0
  const report = { schema: 'river-gto-multiway-pilot/v1', spotKey: pilotSpotKey, continuation, rangeSource: rangeSource.reference,
    solverSha256, rake, results, quality: { ...quality, passed, reasons } }
  await atomicJSON(join(output, 'report.json'), report)
  console.log(JSON.stringify({ output, ...report.quality }))
  if (values.stage && !passed) process.exitCode = 1
  else if (values.stage) {
    const best = results.reduce((best, result) => result.trainingIterations > best.trainingIterations ? result : best)
    const payload = createPilotPayload(runs, { continuation, modelSha256: best.modelSha256, rangeSource: rangeSource.reference }, hands.UTG!.length)
    const path = join(output, 'staging.sqlite')
    const { sqlite, db } = openGtoLibrarySqlite(path, { readonly: false })
    try {
      stagePilotPayload(db, payload)
    } finally {
      sqlite.close()
    }
    console.log(JSON.stringify({ stagingDatabase: path }))
  }
}

if (import.meta.main) main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 2
})
