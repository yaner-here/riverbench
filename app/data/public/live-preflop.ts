import { handClass } from './poker.js'
import { Arena, nativeCardToJs, readLastWasmError, readWasmOutputString, type GtoWasmExports } from './wasm-solver.ts'

export type LiveRangeSource = 'uniform' | 'offline' | 'template' | 'mixed' | 'partial'
export type LivePreflopAlgorithm = 'sample' | 'mccfr'

export interface LivePreflopPlan {
  algorithm: LivePreflopAlgorithm
  model: string
  trace: string
  seatPositions: string[]
  livePositions: string[]
  rangeSources: Record<string, LiveRangeSource>
  eligibleHands: string[]
  variant: 'nlhe' | 'plo4' | 'plo5'
  evUnit: 'bb' | 'prize'
}

export interface LivePreflopEvidence {
  algorithm: LivePreflopAlgorithm
  livePositions: string[]
  rangeSources: Record<string, LiveRangeSource>
  seeds: readonly number[]
  terminalDecision: boolean
  trainingIterations: number
  evaluationIterations: number
  comparedMass: number
  stableMass: number
  frequencyDrift: number
  evDrift: number
  evUnit: LivePreflopPlan['evUnit']
}

interface SampledRow {
  key: string
  mass: number
  equity: number
  probs: number[]
  evs: number[]
}

interface SampledRun {
  algorithm: LivePreflopAlgorithm
  pot: number
  stack: number
  allInTo: number
  terminalDecision: boolean
  iterations: number
  evaluations: number
  call: number
  chipsPerBb: number
  liveSeats: number[]
  actions: string[]
  rows: SampledRow[]
}

export interface LivePreflopResult {
  potBb: number
  stackBb: number
  allInToBb: number
  callBb: number
  variant: LivePreflopPlan['variant']
  actions: string[]
  rows: (Omit<SampledRow, 'key'> & { hand: string })[]
  evidence: LivePreflopEvidence
}

export type LivePreflopOutcome =
  | { kind: 'ready'; result: LivePreflopResult }
  | { kind: 'insufficient' | 'unavailable' }

export type LivePreflopProgress =
  | { seed: number; phase: 'train'; completed: number; target: number }
  | { seed: number; phase: 'evaluate'; deals: number }

const SEEDS = [41, 97] as const
const ITERATIONS = 1200
const EVALUATIONS = 2400
const PROGRESS_BATCH = 120

// This is a reproducibility screen for the bounded model, not a Nash certificate.
const MIN_CLASS_DEALS = 5
const MIN_COMPARED_MASS = 0.95
const MIN_STABLE_MASS = 0.85
const MAX_HAND_DRIFT = 0.25
const MAX_AGGREGATE_DRIFT = 0.05

function evaluatedRows(run: SampledRun, eligible: Set<string>, variant: LivePreflopPlan['variant']) {
  const rows = new Map<string, SampledRow>()
  let mass = 0
  for (const row of run.rows) {
    let hand = row.key.slice(0, -1)
    if (variant === 'nlhe') {
      const match = /^C:(\d+),(\d+),\|$/.exec(row.key)
      if (!match) throw new Error('Invalid sampled hand key')
      const a = Number(match[1])
      const b = Number(match[2])
      if (a >= b || b >= 52) throw new Error('Invalid sampled cards')
      hand = handClass(nativeCardToJs(a), nativeCardToJs(b))
    } else if (!row.key.endsWith('|')) {
      throw new Error('Invalid sampled bucket key')
    }
    if (!eligible.has(hand) || rows.has(hand) || !(row.mass > 0 && row.mass <= 1) ||
      !(row.equity >= 0 && row.equity <= 1) || row.evs.length !== run.actions.length ||
      row.evs.some((ev) => !Number.isFinite(ev)) || row.probs.length !== run.actions.length ||
      row.probs.some((p) => !(p >= 0 && p <= 1)) || Math.abs(row.probs.reduce((a, b) => a + b, 0) - 1) > 1e-8) {
      throw new Error('Invalid sampled root strategy')
    }
    rows.set(hand, row)
    mass += row.mass
  }
  if (mass > 1 + 1e-8) throw new Error('Invalid sampled root reach')
  return rows
}

export function assessLivePreflop(plan: LivePreflopPlan, runs: readonly [SampledRun, SampledRun]): LivePreflopOutcome {
  const [first, second] = runs
  const expectedSeats = plan.livePositions.join(',')
  for (const run of runs) {
    if (run.algorithm !== plan.algorithm || !run.actions.length || new Set(run.actions).size !== run.actions.length ||
      run.actions.some((action) => !/^(?:fold|check|call|raise:[1-9]\d*)$/.test(action)) ||
      ![run.pot, run.stack, run.allInTo, run.call, run.chipsPerBb].every((v) => Number.isSafeInteger(v) && v >= 0) ||
      run.chipsPerBb === 0 || run.call > run.stack ||
      ![run.iterations, run.evaluations].every((n) => Number.isSafeInteger(n) && n > 0) ||
      run.terminalDecision !== first.terminalDecision || run.iterations !== first.iterations ||
      run.evaluations !== first.evaluations ||
      run.liveSeats.map((seat) => plan.seatPositions[seat]).join(',') !== expectedSeats ||
      run.pot !== first.pot || run.stack !== first.stack || run.allInTo !== first.allInTo ||
      run.call !== first.call || run.chipsPerBb !== first.chipsPerBb ||
      run.actions.join(',') !== first.actions.join(',')) {
      throw new Error('Sampled result does not match the replayed decision')
    }
  }
  const eligible = new Set(plan.eligibleHands)
  const left = evaluatedRows(first, eligible, plan.variant)
  const right = evaluatedRows(second, eligible, plan.variant)
  const rows: LivePreflopResult['rows'] = []
  const leftTotals = new Array<number>(first.actions.length).fill(0)
  const rightTotals = new Array<number>(first.actions.length).fill(0)
  let comparedMass = 0
  let stableMass = 0
  let evDrift = 0

  for (const [hand, a] of left) {
    const b = right.get(hand)
    if (!b || Math.round(Math.min(a.mass, b.mass) * first.evaluations) < MIN_CLASS_DEALS) continue
    const mass = (a.mass + b.mass) / 2
    const probs = a.probs.map((p, i) => (p + b.probs[i]!) / 2)
    comparedMass += mass
    const stable = a.probs.every((p, i) => Math.abs(p - b.probs[i]!) <= MAX_HAND_DRIFT)
    if (stable) {
      stableMass += mass
      rows.push({ hand, mass, probs, equity: (a.equity + b.equity) / 2,
        evs: a.evs.map((ev, i) => (ev + b.evs[i]!) / 2) })
    }
    for (const [i, probability] of probs.entries()) {
      leftTotals[i] = leftTotals[i]! + mass * a.probs[i]!
      rightTotals[i] = rightTotals[i]! + mass * b.probs[i]!
      evDrift += mass * probability * Math.abs(a.evs[i]! - b.evs[i]!)
    }
  }
  if (comparedMass < MIN_COMPARED_MASS || stableMass < MIN_STABLE_MASS) return { kind: 'insufficient' }
  const frequencyDrift = Math.max(...leftTotals.map((p, i) => Math.abs(p - rightTotals[i]!) / comparedMass))
  evDrift /= comparedMass
  const potBb = first.pot / first.chipsPerBb
  const maxEvDrift = plan.evUnit === 'prize' ? 0.5 : Math.max(0.5, potBb * 0.05)
  if (frequencyDrift > MAX_AGGREGATE_DRIFT || evDrift > maxEvDrift) {
    return { kind: 'insufficient' }
  }
  return {
    kind: 'ready',
    result: {
      potBb, variant: plan.variant, stackBb: first.stack / first.chipsPerBb, callBb: first.call / first.chipsPerBb,
      allInToBb: first.allInTo / first.chipsPerBb,
      actions: first.actions.map((action) => action.startsWith('raise:')
        ? `raise:${Number(action.slice(6)) / first.chipsPerBb}` : action),
      rows,
      evidence: { algorithm: plan.algorithm, livePositions: plan.livePositions, rangeSources: plan.rangeSources, seeds: SEEDS,
        terminalDecision: first.terminalDecision, trainingIterations: first.iterations,
        evaluationIterations: first.evaluations, comparedMass, stableMass, frequencyDrift, evDrift, evUnit: plan.evUnit },
    },
  }
}

export function sampleLivePreflop(plan: LivePreflopPlan, wasm: GtoWasmExports, progress: (percent: number) => void,
  onSamplingProgress?: (progress: LivePreflopProgress) => void): LivePreflopOutcome {
  if (typeof wasm.gto_sample_preflop_create !== 'function') return { kind: 'unavailable' }
  const arena = new Arena(wasm)
  const ids: number[] = []
  const check = (status: number) => {
    if (status !== 0) throw new Error(readLastWasmError(wasm))
  }
  try {
    const model = arena.allocString(plan.model)
    const trace = arena.allocString(plan.trace)
    for (const seed of SEEDS) {
      const id = wasm.gto_sample_preflop_create(model.ptr, model.len, trace.ptr, trace.len, seed)
      if (!id) throw new Error(readLastWasmError(wasm))
      ids.push(id)
    }
    arena.freeAll()
    progress(15)
    let completed = 0
    for (let target = ITERATIONS, evaluations = EVALUATIONS; ; target *= 2, evaluations *= 2) {
      const snapshot = (id: number, seed: number) => {
        // The caller can terminate the Worker during either WASM call.
        let trained = completed
        onSamplingProgress?.({ seed, phase: 'train', completed: trained, target })
        while (trained < target) {
          const batch = Math.min(target - trained, onSamplingProgress ? PROGRESS_BATCH : ITERATIONS)
          check(wasm.gto_sample_preflop_step(id, batch))
          trained += batch
          onSamplingProgress?.({ seed, phase: 'train', completed: trained, target })
        }
        onSamplingProgress?.({ seed, phase: 'evaluate', deals: evaluations })
        check(wasm.gto_sample_preflop_report(id, evaluations >>> 0, Math.floor(evaluations / 2 ** 32)))
        return JSON.parse(readWasmOutputString(wasm)) as SampledRun
      }
      const first = snapshot(ids[0]!, 1)
      if (!completed) progress(55)
      const second = snapshot(ids[1]!, 2)
      if (!completed) progress(95)
      const outcome = assessLivePreflop(plan, [first, second])
      if (outcome.kind !== 'insufficient' || !onSamplingProgress) return outcome
      completed = target
    }
  } finally {
    for (const id of ids) wasm.gto_sample_preflop_destroy(id)
    arena.freeAll()
  }
}
