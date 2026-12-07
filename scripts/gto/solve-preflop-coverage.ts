import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import type { GtoSampleEvidence } from '../../app/data/public/gto-library-types.ts'
import { normalizeSampleEvidence } from '../../app/data/public/gto-sample-evidence.ts'
import type { GtoSpotPayload } from '../../app/data/public/gto-library-types.ts'
import { sha256 } from './batch-validation.ts'
import { convertNativeSolveToSpotPayload, type NativeActionMapping } from './convert-native-output.ts'
import {
  coverageFeatures, coverageModelOptions, prepareCoverageGroup, replayDecision,
  type CoverageGroup, type CoverageSpot, type PublicReplay,
} from './preflop-coverage.ts'
import { emitCatalogGtoModel, PROFILE_SPECS_LIST } from '../../app/data/gto/profile-specs.ts'

const seed = 20261128
const continuation = 'Flop IP bet or check, then checkdown through river'
const finite = (value: number) => Number.isFinite(value)
const unit = (value: number) => finite(value) && value >= 0 && value <= 1

interface SampleRow {
  player: number
  information_set: string
  actions: string[]
  probabilities: number[]
  reach: number
  counterfactual_reach: number
}

interface SampleOutput extends Record<string, unknown> {
  strategy: SampleRow[]
  expected_utilities: number[]
  sampled_best_response_utilities: number[]
  sampled_nash_conv: number
  utility_units: 'chips' | 'prize_units'
}

function writeAtomic(path: string, text: string | Uint8Array) {
  writeFileSync(path + '.tmp', text)
  renameSync(path + '.tmp', path)
}

function writeJson(path: string, data: unknown) {
  writeAtomic(path, JSON.stringify(data, null, 2) + '\n')
}

function verifySample(raw: SampleOutput, group: CoverageGroup) {
  const seats = group.spec.seats.length
  const units = group.spec.defaultUtility === 'icm' || group.spec.defaultUtility === 'pko' ? 'prize_units' : 'chips'
  if (raw.schema !== 'river-gto-sampled/v1' || raw.profile !== group.spec.id || raw.variant !== group.spec.variant ||
      raw.depth_bb !== group.depth || raw.chips_per_bb !== group.bb || raw.seed !== String(seed) || raw.utility !== group.spec.defaultUtility ||
      raw.buckets !== group.buckets || raw.iterations !== group.iterations || raw.eval_iterations !== group.evalIterations ||
      raw.sampled_br_evaluation !== 'holdout' || raw.utility_units !== units || !finite(raw.sampled_nash_conv) ||
      !Array.isArray(raw.strategy) || raw.expected_utilities?.length !== seats || raw.sampled_best_response_utilities?.length !== seats ||
      ![...raw.expected_utilities, ...raw.sampled_best_response_utilities].every(finite)) {
    throw new Error(`Invalid holdout solver output for ${group.id}`)
  }
  const nashConv = raw.expected_utilities.reduce((sum, value, i) => sum + (raw.sampled_best_response_utilities[i]! - value), 0)
  if (Math.abs(nashConv - raw.sampled_nash_conv) > 1e-7 * Math.max(1, Math.abs(nashConv))) {
    throw new Error(`NashConv disagrees with the utility vectors in ${group.id}`)
  }
}

function indexPolicy(rows: SampleRow[]) {
  const byHistory = new Map<string, SampleRow[]>()
  const keys = new Set<string>()
  for (const row of rows) {
    const key = `${row.player}|${row.information_set}`
    const separator = row.information_set.indexOf('|')
    if (keys.has(key) || separator <= 0 || row.information_set.includes('/board,') ||
        row.actions.length !== row.probabilities.length || !row.probabilities.every(unit) ||
        Math.abs(row.probabilities.reduce((a, b) => a + b, 0) - 1) > 1e-9 ||
        !unit(row.reach) || !unit(row.counterfactual_reach)) throw new Error(`Invalid sampled strategy row ${key}`)
    keys.add(key)
    const history = `${row.player}|${row.information_set.slice(separator + 1)}`
    const selection = byHistory.get(history) ?? []
    selection.push(row)
    byHistory.set(history, selection)
  }
  return byHistory
}

async function sample(bin: string, solverSha: string, group: CoverageGroup, modelPath: string, threads: number) {
  const modelSha256 = sha256(readFileSync(modelPath))
  const args = ['sample', modelPath, String(seed), '--uniform-private', '--buckets', String(group.buckets),
    '--cfr-plus', '--initial-street-only', '--threads', String(threads), '--eval', String(group.evalIterations)]
  const identity = sha256(JSON.stringify({ solverSha, modelSha256, args }))
  const rawPath = modelPath + '.raw.json.gz'
  const receiptPath = modelPath + '.receipt.json'
  let text: string | undefined
  if (existsSync(rawPath) && existsSync(receiptPath)) {
    const receipt = JSON.parse(readFileSync(receiptPath, 'utf8')) as { identity: string; rawSha256: string }
    if (receipt.identity === identity) {
      text = new TextDecoder().decode(Bun.gunzipSync(readFileSync(rawPath)))
      if (sha256(text) !== receipt.rawSha256) throw new Error(`Raw solver checksum mismatch for ${modelPath}`)
    }
  }
  const reused = text !== undefined
  if (text === undefined) {
    const proc = Bun.spawn([bin, ...args], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
    const [stdout, stderr, exit] = await Promise.all([
      new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
    ])
    if (exit !== 0) throw new Error(`Sample failed for ${modelPath} (exit ${exit}): ${stderr.trim()}`)
    text = stdout
  }
  const raw = JSON.parse(text) as SampleOutput
  verifySample(raw, group)
  const policy = indexPolicy(raw.strategy)
  if (!reused) {
    writeAtomic(rawPath, Bun.gzipSync(Buffer.from(text)))
    writeJson(receiptPath, { identity, solverSha, modelSha256, args, rawSha256: sha256(text) })
  }
  return { raw, policy, modelSha256 }
}

async function solveSnapshot(bin: string, solverSha: string, group: CoverageGroup, target: CoverageSpot, state: PublicReplay, work: string) {
  const dir = join(work, sha256(target.spotKey))
  mkdirSync(dir, { recursive: true })
  const modelPath = join(dir, 'solver.gto')
  const preflopSizes = group.spots.filter(spot => spot.history === target.history || spot.history.startsWith(target.history + '/'))
    .map(spot => ({
      publicHistory: spot.history.slice(target.history.length),
      sizes: spot.actions.filter(action => action.startsWith('raise:'))
        .map(action => ({ kind: 'to' as const, chips: Number(action.slice(6)) })),
    }))
  const model = emitCatalogGtoModel({
    ...coverageModelOptions(group.spec, group.depth, group.iterations, 1), preflopSizes,
    firstToAct: state.actor_seat, currentBet: state.current_bet, lastFullRaise: state.last_full_raise,
    initialStreetRaises: state.initial_street_raises, externalDeadPot: state.external_dead_pot,
    seats: state.seats.map(seat => ({
      stack: seat.stack, committed: seat.committed - seat.dead_committed, streetCommitted: seat.street_committed, deadCommitted: seat.dead_committed,
      folded: seat.folded, lastActedBet: seat.last_acted_bet, hands: [],
    })),
  })
  writeAtomic(modelPath, model)
  writeJson(join(dir, 'replay-state.json'), { spotKey: target.spotKey, state })
  return sample(bin, solverSha, group, modelPath, 1)
}

function formatAction(action: string, code: string, bb: number): NativeActionMapping {
  if (code === 'F') return { nativeAction: action, code, kind: 'fold', label: 'Fold', sizeBb: null }
  if (code === 'X') return { nativeAction: action, code, kind: 'check', label: 'Check', sizeBb: null }
  if (code === 'C') return { nativeAction: action, code, kind: 'call', label: 'Call', sizeBb: null }
  const sizeBb = Number(action.slice(6)) / bb
  return code === 'RAI' ? { nativeAction: action, code, kind: 'allin', label: `Allin ${sizeBb}`, sizeBb } :
    { nativeAction: action, code, kind: 'raise', label: `Raise ${sizeBb}`, sizeBb }
}

function makePayload(
  group: CoverageGroup, spot: CoverageSpot, state: PublicReplay, source: Awaited<ReturnType<typeof sample>>, snapshot: boolean,
) {
  const history = snapshot ? '' : spot.history
  const nativeRows = source.policy.get(`${spot.actorSeat}|${history}`) ?? []
  if (!nativeRows.length || nativeRows.some(row => !Bun.deepEquals(row.actions, spot.actions))) {
    throw new Error(`Missing policy or mismatched action menu for ${spot.spotKey}`)
  }
  const onPolicy = nativeRows.some(row => row.reach > 0)
  const counterfactual = !onPolicy && nativeRows.some(row => row.counterfactual_reach > 0)
  const priorOnly = !onPolicy && !counterfactual
  const strategy = priorOnly ? nativeRows.map(row => ({ ...row, reach: undefined })) :
    counterfactual ? nativeRows.map(row => ({ ...row, reach: row.counterfactual_reach })) : nativeRows
  const rangeSource = snapshot ? 'Uniform private deals at the verified public snapshot; no action-likelihood range conditioning' :
    priorOnly ? 'Uniform private priors over trained buckets; no evaluation samples reached this node' :
      counterfactual ? 'Uniform starting private deals weighted by counterfactual reach' : 'Uniform starting private deals weighted by sampled on-policy reach'
  const evidence: GtoSampleEvidence = {
    modelSha256: source.modelSha256, continuation, rangeSource, livePositions: spot.livePositions, seeds: [seed],
    trainingIterations: group.iterations, evaluationIterations: group.evalIterations, sampledBrEvaluation: 'holdout',
    sampledNashConv: source.raw.sampled_nash_conv, utilityUnits: source.raw.utility_units,
    ...(priorOnly ? { conditionalStatsAvailable: false } : {}),
  }
  if (!normalizeSampleEvidence(evidence)) throw new Error(`Invalid sample evidence for ${spot.spotKey}`)

  const raises = spot.steps.filter(step => step.action.startsWith('raise:'))
  const lastAggressor = raises.at(-1)?.seatPos
  const opponents = spot.livePositions.filter(position => position !== spot.actorPos)
  const villainPos = lastAggressor && opponents.includes(lastAggressor) ? lastAggressor : opponents.includes('BB') ? 'BB' : opponents[0]!
  const potType = raises.length >= 3 ? '4bet+' : spot.features.includes('squeeze') ? 'Squeeze' :
    raises.length === 2 ? '3bet' : raises.length === 1 ? 'SRP' : spot.tokens.includes('C') ? 'Limped' : 'Unopened'
  const actor = state.seats[spot.actorSeat]!
  const tournament = group.spec.tournament
  const pool = tournament?.prizes.reduce((sum, prize) => sum + prize, 0) ?? 0
  const stackSum = group.spec.seats.length * group.depth + (tournament?.offTableStacksBb.reduce((sum, stack) => sum + stack, 0) ?? 0)
  const payload = convertNativeSolveToSpotPayload({
    spotKey: spot.spotKey, actorSeat: spot.actorSeat, actorPos: spot.actorPos, villainPos, potType,
    potBb: spot.publicPotBb, stackBb: (actor.stack + actor.street_committed) / group.bb,
    priorCommittedChips: actor.committed, publicHistory: history, initialBoard: [],
    nativeOutput: { ...source.raw, strategy }, marginalPrizePerBb: pool > 0 ? pool / stackSum : 1,
    actionMappings: spot.actions.map((action, i) => formatAction(action, spot.legacyActions[i]!, group.bb)),
    maxExpandedHands: group.spec.variant === 'nlhe' ? 1326 : 900,
  })
  if (payload.street !== 'preflop' || payload.spotKey !== spot.spotKey || !payload.heroRangeCount || !Object.keys(payload.matrix).length ||
      payload.actions.some(action => !unit(action.totalFreq)) || Math.abs(payload.actions.reduce((sum, action) => sum + action.totalFreq, 0) - 1) > 1e-7) {
    throw new Error(`Invalid converted strategy for ${spot.spotKey}`)
  }
  for (const cell of [...Object.values(payload.matrix), ...Object.values(payload.ploBuckets ?? {})]) {
    const probabilities = Object.values(cell.probs)
    if (!probabilities.every(unit) || (cell.combos > 0 && Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) > 0.002)) {
      throw new Error(`Invalid converted frequencies for ${spot.spotKey}`)
    }
  }
  return { payload, evidence }
}

function snapshotQueue(limit: number) {
  const pending: (() => Promise<void>)[] = []
  let running = 0
  function drain() {
    while (running < limit && pending.length) {
      running++
      void pending.shift()!().finally(() => { running--; drain() })
    }
  }
  return function enqueue<T>(task: () => Promise<T>) {
    return new Promise<PromiseSettledResult<T>>(resolve => {
      pending.push(async () => {
        try { resolve({ status: 'fulfilled', value: await task() }) }
        catch (reason) { resolve({ status: 'rejected', reason }) }
      })
      drain()
    })
  }
}

async function runGroupJobs<T, U>(groups: T[], jobs: number, run: (group: T) => Promise<U>) {
  const results = new Array<U>(groups.length)
  const failures: unknown[] = []
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(jobs, groups.length) }, async () => {
    while (cursor < groups.length && !failures.length) {
      const index = cursor++
      try { results[index] = await run(groups[index]!) }
      catch (error) { failures.push(error) }
    }
  }))
  if (failures.length) throw new Error(failures.map(error => String(error)).join('\n'))
  return results
}

export async function generatePreflopCoverage(options: {
  bin: string; out: string; work: string; jobs: number; threads: number; profile?: string; depth?: number; dryRun: boolean
}) {
  const { bin, out, work, jobs, threads, profile, depth, dryRun } = options
  const selected = PROFILE_SPECS_LIST.filter(spec => !profile || profile === spec.id)
  const targets = selected.flatMap(spec => spec.depthsBb.filter(value => depth === undefined || value === depth).map(value => ({ spec, depth: value })))
  if (!targets.length) throw new Error('No profile/depth groups matched')
  const solverSha = sha256(readFileSync(bin))
  mkdirSync(out, { recursive: true })
  writeJson(join(out, 'profile-rules.json'), selected)
  const groups = await runGroupJobs(targets, jobs, async target => {
    const id = `${target.spec.id}__d${target.depth}`
    const dir = join(work, id)
    let group: CoverageGroup
    if (jobs === 1 || targets.length === 1) {
      group = prepareCoverageGroup(bin, dir, target.spec, target.depth, threads)
    } else {
      const proc = Bun.spawn([process.execPath, join(import.meta.dir, 'preflop-coverage.ts'), bin, dir,
        target.spec.id, String(target.depth), String(threads)], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
      const [stdout, stderr, exit] = await Promise.all([
        new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
      ])
      if (exit !== 0) throw new Error(`Plan failed for ${id}: ${stderr.trim()}`)
      group = JSON.parse(stdout) as CoverageGroup
    }
    writeJson(join(dir, 'config.json'), group)
    console.log(`[PLAN] ${id}: ${group.spots.length} decisions (${group.baseCount} base paths)`)
    return group
  })
  const catalog = groups.flatMap(group => group.spots.map(spot => ({
    ...spot, profile: group.spec.id, depth: group.depth, seatPositions: group.spec.seats,
    startingStacksBb: group.spec.seats.map(() => group.depth),
  })))
  const catalogText = JSON.stringify({ schema: 'river-gto-catalog/v1', scope: 'preflop_only', spots: catalog }) + '\n'
  writeAtomic(join(out, 'preflop-catalog.json'), catalogText)
  writeAtomic(join(out, 'coverage.csv'), [
    ['profile', 'depth', 'baseDecisions', 'totalDecisions', ...coverageFeatures].join(','),
    ...groups.map(group => [group.spec.id, group.depth, group.baseCount, group.spots.length,
      ...coverageFeatures.map(feature => group.spots.filter(spot => spot.features.includes(feature)).length)].join(',')),
  ].join('\n') + '\n')
  console.log(`[PLAN] ${catalog.length} preflop decisions in ${groups.length} groups`)
  if (dryRun) return

  const enqueue = snapshotQueue(Math.max(1, Math.min(20, availableParallelism())))
  const evidenceIndex: Record<string, GtoSampleEvidence> = {}
  async function solveGroup(group: CoverageGroup) {
    if (sha256(readFileSync(group.modelPath)) !== group.modelSha256) throw new Error(`Generated model changed for ${group.id}`)
    const source = await sample(bin, solverSha, group, group.modelPath, threads)
    const workDir = join(work, group.id)
    const prepared = group.spots.map(spot => {
      const state = replayDecision(bin, group.modelPath, join(workDir, 'checked.trace'), group.spec, spot.steps, spot.actorPos)
      if (!state || state.actor_seat !== spot.actorSeat || state.pot / group.bb !== spot.publicPotBb ||
          state.action_history !== spot.history || !Bun.deepEquals(state.actions, spot.actions) ||
          !Bun.deepEquals(state.seats.filter(seat => !seat.folded).map(seat => seat.position), spot.livePositions)) {
        throw new Error(`Generated model fails replay for ${spot.spotKey}`)
      }
      return { spot, state }
    })
    const snapshots = await Promise.all(prepared.map(({ spot, state }) =>
      source.policy.has(`${spot.actorSeat}|${spot.history}`) ? undefined :
        enqueue(() => solveSnapshot(bin, solverSha, group, spot, state, join(workDir, 'snapshots'))),
    ))
    const rows: GtoSpotPayload[] = []
    let priorWeightedSpots = 0
    let snapshotSpots = 0
    for (const [i, { spot, state }] of prepared.entries()) {
      const result = snapshots[i]
      if (result?.status === 'rejected') throw result.reason
      const { payload, evidence } = makePayload(group, spot, state, result?.value ?? source, !!result)
      if (result) snapshotSpots++
      if (evidence.conditionalStatsAvailable === false) priorWeightedSpots++
      if (Object.hasOwn(evidenceIndex, spot.spotKey)) throw new Error(`Duplicate coverage key ${spot.spotKey}`)
      evidenceIndex[spot.spotKey] = evidence
      rows.push(payload)
    }
    const text = rows.map(row => JSON.stringify(row)).join('\n') + '\n'
    const spotsJsonlSha256 = sha256(text)
    const spotsJsonlPath = `${group.id}/${spotsJsonlSha256}/spots.jsonl`
    mkdirSync(join(out, group.id, spotsJsonlSha256), { recursive: true })
    writeAtomic(join(out, spotsJsonlPath), text)
    console.log(`[DONE] ${group.id}: ${rows.length} preflop decisions`)
    return {
      groupId: group.id, profileId: group.spec.id, depthBb: group.depth, modelSha256: group.modelSha256,
      counts: { totalSpots: rows.length, byStreet: { preflop: rows.length, flop: 0, turn: 0, river: 0 }, flopReports: 0 },
      spotsJsonlPath, spotsJsonlSha256, priorWeightedSpots, snapshotSpots, sampledNashConv: source.raw.sampled_nash_conv,
      utilityUnits: source.raw.utility_units,
    }
  }
  const scenarios = await runGroupJobs(groups, jobs, solveGroup)
  const keys = Object.keys(evidenceIndex).sort()
  if (keys.length !== catalog.length) throw new Error('Preflop coverage is incomplete')
  const sampleEvidence = JSON.stringify(Object.fromEntries(keys.map(key => [key, evidenceIndex[key]]))) + '\n'
  writeAtomic(join(out, 'sampling-evidence.json'), sampleEvidence)
  writeJson(join(out, 'manifest.json'), {
    schema: 'river-gto-preflop-coverage-manifest/v1', solverBinarySha256: solverSha, catalogSha256: sha256(catalogText),
    groupsSolved: scenarios.length, totalSpots: keys.length, totalFlopReports: 0,
    samplingEvidenceSha256: sha256(sampleEvidence), scenarios,
  })
}
