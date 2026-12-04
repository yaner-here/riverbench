import { expect, test } from 'bun:test'
import { prepareLivePreflop } from '../../../app/services/implementations/live-preflop.ts'
import { livePreflopSpot } from '../../../app/features/study/public/solver/live-preflop.ts'
import { PLO_SOLVED_SPOT_PRESETS } from '../../../app/features/study/public/game-modes/catalog.ts'
import { analyzePreflopActions } from '../../../app/data/public/hand-progression.ts'
import { computePreflopFallbackSpot } from '../../../app/data/public/preflop-spot.ts'
import { assessLivePreflop, sampleLivePreflop } from '../../../app/data/public/live-preflop.ts'
import { Arena, getGtoWasmSync, readLastWasmError, readWasmOutputString } from '../../../app/data/public/wasm-solver.ts'
import { cashPreflop, liveFourWay, livePreflopAncestors, liveThreeWay } from '../../fixtures/live-preflop.ts'
import { PROFILE_SPECS_LIST } from '../../../app/data/gto/profile-specs.ts'

test('replays and solves three- and four-player cash decisions in WASM using per-seat offline likelihoods', () => {
  const ancestors = livePreflopAncestors()
  for (const [query, positions, potBb, algorithm] of [
    [liveThreeWay, ['CO', 'BTN', 'BB'], 103, 'sample'],
    [liveFourWay, ['CO', 'BTN', 'SB', 'BB'], 152.5, 'sample'],
    [liveThreeWay, ['CO', 'BTN', 'BB'], 103, 'mccfr'],
  ] as const) {
    const replay = analyzePreflopActions(query.preflopActions, 4, 50, query.gametype)
    const plan = prepareLivePreflop(query, replay, (ancestor) =>
      ancestors.find((spot) => spot.preflopActions === ancestor.preflopActions && spot.historySpot === ancestor.historySpot) ?? null,
      algorithm)
    expect(plan).toMatchObject({ livePositions: positions, eligibleHands: ['AA'],
      rangeSources: { CO: 'offline', BTN: 'offline', BB: 'offline' } })
    if (!plan) throw new Error('Missing WASM plan')
    const progress: number[] = []
    const outcome = sampleLivePreflop(plan, getGtoWasmSync(), (value) => progress.push(value))
    expect(progress).toEqual([15, 55, 95])
    expect(outcome.kind).toBe('ready')
    if (outcome.kind !== 'ready') throw new Error('Did not solve fixture')
    expect(outcome.result).toMatchObject({ potBb, callBb: 47.5, actions: ['fold', 'call'],
      evidence: { algorithm, livePositions: positions, terminalDecision: true } })
    expect(outcome.result.rows).toHaveLength(1)
    const preview = computePreflopFallbackSpot({ ...query, playersCount: 4, solve: false })
    const spot = livePreflopSpot(preview, outcome.result)
    expect(spot).toMatchObject({ actorPos: 'CO', preflopActionPreview: false, solvedInBrowser: true,
      matrix: { AA: { combos: 6, probs: { F: 0, C: 1 } }, KK: { combos: 0 } },
      actions: [{ code: 'F', totalFreq: 0 }, { code: 'C', sizeBb: 47.5, totalFreq: 1 }] })
  }
}, 20_000)

test('offers plans for off-tree legal sizes and rejects unknown profiles, depths and seats', () => {
  const query = { ...cashPreflop, preflopActions: 'R2.37-RAI-C-C', historySpot: 4 }
  const plan = prepareLivePreflop(query, analyzePreflopActions(query.preflopActions, 4, 50, query.gametype), () => null)
  expect(plan?.trace).toContain('0 raise:237')
  expect(plan?.model).toContain('preflop_size - 1 to 237')
  for (const [gametype, players] of [
    ['Unknown6m', 6], ['PLO4Cash6m500zSimpleAI', 4], ['Mtt8mClassic_Ante40', 8],
  ] as const) {
    const other = { ...query, gametype, preflopActions: '' }
    expect(prepareLivePreflop(other, analyzePreflopActions('', players, 50, gametype), () => null)).toBeUndefined()
  }
})

test('accepts the first decision at every configured profile and depth in WASM', () => {
  const wasm = getGtoWasmSync()
  for (const profile of PROFILE_SPECS_LIST) {
    for (const depth of profile.depthsBb) {
      const query = { ...cashPreflop, gametype: profile.id, depth: String(depth), preflopActions: '', historySpot: 0 }
      const preflop = analyzePreflopActions('', profile.seats.length, depth, profile.id)
      const plan = prepareLivePreflop(query, preflop, () => null)
      if (!plan) throw new Error(`No live plan for ${profile.id}@${depth}`)
      const arena = new Arena(wasm)
      try {
        const model = arena.allocString(plan.model)
        const trace = arena.allocString(plan.trace)
        const status = wasm.gto_sample_preflop(model.ptr, model.len, trace.ptr, trace.len, 41, 1, 1)
        if (status !== 0) throw new Error(`${profile.id}@${depth}: ${readLastWasmError(wasm)}`)
        const root = JSON.parse(readWasmOutputString(wasm))
        expect(root.liveSeats).toHaveLength(profile.seats.length)
        expect(root.actions).toContain('fold')
      } finally {
        arena.freeAll()
      }
    }
  }
}, 30_000)

test('replays all preflop presets for both Pot-Limit Omaha variants', () => {
  const wasm = getGtoWasmSync()
  for (const gametype of ['PLO4Cash6m500zSimpleAI', 'PLO5Cash6m500zSimpleAI']) {
    for (const preset of PLO_SOLVED_SPOT_PRESETS.filter((p) => p.street === 'preflop')) {
      const query = { ...preset, gametype, depth: '100' }
      const preflop = analyzePreflopActions(preset.preflopActions, 6, 100, gametype)
      const plan = prepareLivePreflop(query, preflop, () => null)
      if (!plan) throw new Error(`No live plan for ${gametype}/${preset.id}`)
      const arena = new Arena(wasm)
      try {
        const model = arena.allocString(plan.model)
        const trace = arena.allocString(plan.trace)
        const status = wasm.gto_sample_preflop(model.ptr, model.len, trace.ptr, trace.len, 41, 10, 50)
        if (status !== 0) throw new Error(`${gametype}/${preset.id}: ${readLastWasmError(wasm)}`)
        const root = JSON.parse(readWasmOutputString(wasm))
        expect(root.liveSeats).toHaveLength(preflop.activePositions.length)
        expect(root.rows.length).toBeGreaterThan(0)
        expect(root.rows.every((row: { key: string }) => /^B:\d+\|$/.test(row.key))).toBe(true)
      } finally {
        arena.freeAll()
      }
    }
  }
}, 30_000)

test('resumes the deeper four-player limp-raise-call tree after a quality checkpoint', () => {
  const query = { ...cashPreflop, depth: '100', preflopActions: 'C-R3.5-C', historySpot: 3 }
  const replay = analyzePreflopActions(query.preflopActions, 4, 100, query.gametype)
  const plan = prepareLivePreflop(query, replay, () => null)
  if (!plan) throw new Error('Missing four-player solve plan')
  const wasm = getGtoWasmSync()
  const arena = new Arena(wasm)
  let id = 0
  try {
    const model = arena.allocString(plan.model)
    const trace = arena.allocString(plan.trace)
    id = wasm.gto_sample_preflop_create(model.ptr, model.len, trace.ptr, trace.len, 41)
    if (!id) throw new Error(readLastWasmError(wasm))
    for (const iterations of [600, 1200]) {
      const status = wasm.gto_sample_preflop_step(id, 600) || wasm.gto_sample_preflop_report(id, 2400, 0)
      if (status !== 0) throw new Error(readLastWasmError(wasm))
      const result = JSON.parse(readWasmOutputString(wasm))
      expect(result).toMatchObject({ liveSeats: [0, 1, 2, 3], terminalDecision: false, iterations, evaluations: 2400 })
      expect(result.actions.slice(0, 2)).toEqual(['fold', 'call'])
      expect(result.rows.length).toBeGreaterThan(150)
    }
  } finally {
    if (id) wasm.gto_sample_preflop_destroy(id)
    arena.freeAll()
  }
}, 25_000)

test('resumable legacy WASM sampling keeps DCFR distinct and preserves its clock between steps', () => {
  const query = { ...cashPreflop, depth: '100', preflopActions: 'C-R3.5-C', historySpot: 3 }
  const plan = prepareLivePreflop(query, analyzePreflopActions(query.preflopActions, 4, 100, query.gametype), () => null)!
  const wasm = getGtoWasmSync()
  const run = (rule: string, chunks: number[]) => {
    const arena = new Arena(wasm)
    const input = arena.allocString(plan.model.replace('algorithm cfr_plus', 'algorithm ' + rule))
    const trace = arena.allocString(plan.trace)
    const id = wasm.gto_sample_preflop_create(input.ptr, input.len, trace.ptr, trace.len, 146)
    try {
      if (!id) throw new Error(readLastWasmError(wasm))
      for (const chunk of chunks) {
        if (wasm.gto_sample_preflop_step(id, chunk)) throw new Error(readLastWasmError(wasm))
        if (wasm.gto_sample_preflop_report(id, 256, 0)) throw new Error(readLastWasmError(wasm))
      }
      return JSON.parse(readWasmOutputString(wasm))
    } finally {
      if (id) wasm.gto_sample_preflop_destroy(id)
      arena.freeAll()
    }
  }
  const dcfr = run('dcfr', [32])
  expect(dcfr.algorithm).toBe('dcfr')
  expect(run('dcfr', [5, 11, 16])).toEqual(dcfr)
  const plus = run('cfr_plus', [32])
  expect(plus.algorithm).toBe('sample')
  expect(dcfr.rows.map((row: { probs: number[] }) => row.probs))
    .not.toEqual(plus.rows.map((row: { probs: number[] }) => row.probs))
}, 25_000)

test('withholds unobserved hands, unstable strategy and inconsistent action EV', () => {
  const plan = prepareLivePreflop(liveFourWay,
    analyzePreflopActions(liveFourWay.preflopActions, 4, 50, liveFourWay.gametype), () => null)!
  const run = {
    algorithm: 'sample' as const,
    pot: 15250, stack: 4750, allInTo: 5000, call: 4750, chipsPerBb: 100,
    terminalDecision: true, iterations: 4096, evaluations: 30000,
    liveSeats: [0, 1, 2, 3], actions: ['fold', 'call'],
    rows: [{ key: 'C:48,49,|', mass: 1, equity: 0.75, probs: [0, 1], evs: [0, 100] }],
  }
  expect(assessLivePreflop(plan, [run, run]).kind).toBe('ready')
  for (const candidate of [
    { ...run, rows: [] },
    { ...run, rows: [{ ...run.rows[0]!, probs: [1, 0] }] },
    { ...run, rows: [{ ...run.rows[0]!, evs: [0, 20] }] },
  ]) expect(assessLivePreflop(plan, [run, candidate]).kind).toBe('insufficient')
})
