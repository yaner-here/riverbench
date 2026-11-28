import { grid } from '../../app/data/public/poker.js'
import type { GtoHandClassCell, GtoSampleEvidence, GtoSpotPayload } from '../../app/data/public/gto-library-types.ts'

export const pilot = {
  gametype: 'Cash6mGeneral_6mNL50R50',
  depth: '100',
  preflopActions: 'R2.5-F-F-C-C',
  historySpot: 5,
  seatPositions: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  livePositions: ['UTG', 'BTN', 'SB', 'BB'],
  actorSeat: 5,
  actorPos: 'BB',
  villainPos: 'UTG',
  potBb: 8.5,
  callBb: 1.5,
  stackBb: 99,
  chipsPerBb: 100,
} as const

export const pilotSpotKey = `${pilot.gametype}|${pilot.depth}|${pilot.preflopActions}|${pilot.historySpot}|`
export const pilotActions = [
  { native: 'fold', code: 'F', label: 'Fold', sizeBb: null, kind: 'fold' },
  { native: 'call', code: 'C', label: 'Call', sizeBb: 1.5, kind: 'call' },
  { native: 'raise:1400', code: 'R14', label: 'Raise 14', sizeBb: 14, kind: 'raise' },
  { native: 'raise:10000', code: 'RAI', label: 'Allin 100', sizeBb: 100, kind: 'allin' },
] as const

interface RootCell {
  hand: string
  mass: number
  probabilities: number[]
  actionEvs: (number | null)[]
  equity: number | null
}

export const maxSampledNashConvBb100 = 50

export interface PilotRun {
  seed: number
  iterations: number
  evaluations: number
  work: number
  sampledNashConvBb100: number
  perSeatDeviationBb100: Record<string, number>
  cells: Map<string, RootCell>
  actionFrequencies: number[]
}

const chipsToBb100 = (chips: number) => (chips / pilot.chipsPerBb) * 100

// The input is the original stdout of a sample job already verified by batch.ts and audit.ts.
export function readPilotRun(raw: unknown): PilotRun {
  const result = raw as {
    schema?: string
    profile?: string
    depth_bb: number
    chips_per_bb: number
    seed: string
    iterations: number
    eval_iterations: number
    work: number
    sampled_nash_conv: number
    expected_utilities: number[]
    sampled_best_response_utilities: number[]
    strategy: Array<{
      player: number
      information_set: string
      actions: string[]
      probabilities: number[]
      reach: number
      action_evs: (number | null)[]
      equity: number | null
    }>
  }
  if (result.schema !== 'river-gto-sampled/v1' || result.profile !== pilot.gametype ||
    result.depth_bb !== Number(pilot.depth) || result.chips_per_bb !== pilot.chipsPerBb) {
    throw new Error('Sample output does not match the pilot identity')
  }
  const cells = new Map<string, RootCell>()
  for (const row of result.strategy) {
    if (row.player !== pilot.actorSeat || !row.information_set.endsWith('|')) continue
    const key = /^C:(\d+),(\d+),\|$/.exec(row.information_set)
    if (!key || row.actions.join(',') !== pilotActions.map((action) => action.native).join(',')) {
      throw new Error('BB root must use canonical hands and the replayed action set')
    }
    const [cardA, cardB] = key.slice(1).map(Number) as [number, number]
    if (cardA < 0 || cardA >= cardB || cardB >= 52) throw new Error('Invalid canonical private cards')
    const ranks = '23456789TJQKA'
    const high = ranks[Math.floor(cardB / 4)]!
    const low = ranks[Math.floor(cardA / 4)]!
    const hand = high === low ? high + low : high + low + (cardA % 4 === cardB % 4 ? 's' : 'o')
    if (cells.has(hand)) throw new Error(`Duplicate root strategy for ${hand}`)
    const foldEv = row.action_evs[0]
    cells.set(hand, {
      hand, mass: row.reach, probabilities: row.probabilities,
      actionEvs: row.action_evs.map((ev) => ev == null || foldEv == null ? null : (ev - foldEv) / pilot.chipsPerBb),
      equity: row.equity,
    })
  }
  const mass = [...cells.values()].reduce((total, cell) => total + cell.mass, 0)
  if (Math.abs(mass - 1) > 1e-8) throw new Error('BB root evaluation does not account for all dealt hands')
  return {
    seed: Number(result.seed),
    iterations: result.iterations,
    evaluations: result.eval_iterations,
    work: result.work,
    sampledNashConvBb100: chipsToBb100(result.sampled_nash_conv),
    perSeatDeviationBb100: Object.fromEntries(pilot.seatPositions.map((position, index) => [position,
      chipsToBb100(Math.max(0, result.sampled_best_response_utilities[index]! - result.expected_utilities[index]!)),
    ])),
    cells,
    actionFrequencies: pilotActions.map((_, index) =>
      [...cells.values()].reduce((total, cell) => total + cell.mass * cell.probabilities[index]!, 0)),
  }
}

export function assessPilotRuns(runs: PilotRun[]) {
  const reasons: string[] = []
  const seeds = new Set(runs.map((run) => run.seed))
  const training = runs.map((run) => run.iterations)
  if (seeds.size < 3 || Math.max(...training) < 2 * Math.min(...training)) {
    reasons.push('Requires three independent seeds and one run with at least twice the base training budget')
  }
  for (const run of runs) {
    const label = `Seed ${run.seed}, ${run.iterations} iterations`
    if (!Number.isFinite(run.sampledNashConvBb100) || run.sampledNashConvBb100 < 0 || run.sampledNashConvBb100 > maxSampledNashConvBb100) {
      reasons.push(`${label}: sampled NashConv must be between 0 and ${maxSampledNashConvBb100} bb/100`)
    }
    const incomplete = grid.filter((hand) => {
      const cell = run.cells.get(hand)
      return !cell || cell.equity == null || cell.actionEvs.some((ev) => ev == null) ||
        Math.round(cell.mass * run.evaluations) < 100
    })
    if (incomplete.length) reasons.push(`${label}: ${incomplete.length} hands have incomplete metrics or fewer than 100 evaluation deals`)
  }
  const drift = (values: number[]) => Math.max(...values) - Math.min(...values)
  const probabilityDrift = Math.max(0, ...pilotActions.map((_, index) => drift(runs.map((run) => run.actionFrequencies[index]!))))
  if (probabilityDrift > 0.02) reasons.push('Overall frequencies differ by more than 2 percentage points')

  let t9sEvDriftBb: number | null = null
  const t9s = runs.map((run) => run.cells.get('T9s'))
  if (runs.length && t9s.every((cell) => cell?.actionEvs.every((value) => value != null))) {
    // Compare the decisions visible in the reference screenshot, with common fold-relative units.
    t9sEvDriftBb = Math.max(...[1, 2].map((action) => drift(t9s.map((cell) => cell!.actionEvs[action]!))))
    const t9sFrequencyDrift = Math.max(...pilotActions.map((_, action) => drift(t9s.map((cell) => cell!.probabilities[action]!))))
    if (t9sEvDriftBb > 0.1) reasons.push('T9s call or raise EV differs by more than 0.10 bb')
    if (t9sFrequencyDrift > 0.1) reasons.push('T9s action frequency differs by more than 10 percentage points')
  } else {
    reasons.push('T9s needs measured EV for every action in every run')
  }
  return { passed: reasons.length === 0, reasons, probabilityDrift, t9sEvDriftBb }
}

export function createPilotPayload(
  runs: PilotRun[],
  evidence: Pick<GtoSampleEvidence, 'modelSha256' | 'continuation' | 'rangeSource'>,
  primaryOpponentCombos: number,
): GtoSpotPayload {
  const quality = assessPilotRuns(runs)
  if (!quality.passed) throw new Error(`Cannot stage unvalidated strategy: ${quality.reasons.join('; ')}`)
  const run = runs.reduce((best, candidate) => candidate.iterations > best.iterations ? candidate : best)
  const matrix: Record<string, GtoHandClassCell> = {}
  let avgEq = 0
  let avgEv = 0
  for (const [hand, cell] of run.cells) {
    const ev = cell.probabilities.reduce((total, probability, index) => total + probability * cell.actionEvs[index]!, 0)
    const eq = cell.equity!
    avgEq += cell.mass * eq
    avgEv += cell.mass * ev
    matrix[hand] = {
      hand, combos: hand.length === 2 ? 6 : hand.endsWith('s') ? 4 : 12, reach: 1, ev, eq, eqr: 0,
      probs: Object.fromEntries(pilotActions.map((action, index) => [action.code, cell.probabilities[index]!])),
      actionEvs: Object.fromEntries(pilotActions.map((action, index) => [action.code, cell.actionEvs[index]!])),
    }
  }
  return {
    spotKey: pilotSpotKey, gametype: pilot.gametype, depth: pilot.depth, street: 'preflop',
    preflopActions: pilot.preflopActions, historySpot: pilot.historySpot,
    board: '', flopActions: '', turnActions: '', riverActions: '',
    actorPos: pilot.actorPos, villainPos: pilot.villainPos, potType: '4人底池 · SRP',
    potBb: pilot.potBb, stackBb: pilot.stackBb, exactPrecomputed: false, solverSource: 'sampled_mccfr',
    sampleEvidence: {
      ...evidence, livePositions: [...pilot.livePositions], seeds: [...new Set(runs.map((value) => value.seed))],
      trainingIterations: run.iterations, evaluationIterations: run.evaluations, sampledNashConvBb100: run.sampledNashConvBb100,
    },
    actions: pilotActions.map(({ native: _, ...action }, index) => ({
      ...action, totalFreq: run.actionFrequencies[index]!, combosCount: run.actionFrequencies[index]! * 1326,
    })),
    heroRangeCount: 1326, villainRangeCount: primaryOpponentCombos, avgEv, avgEq, avgEqr: 0,
    matrix, combos: [], breakdown: [], blockers: [], historyTrail: [],
  }
}
