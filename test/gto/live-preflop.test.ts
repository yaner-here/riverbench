import { expect, test } from 'bun:test'
import { prepareLivePreflop } from '../../app/actions/workbench-api/live-preflop.ts'
import { livePreflopSpot } from '../../app/actions/study/public/study-live-preflop.ts'
import { analyzePreflopActions, computePreflopFallbackSpot } from '../../app/actions/study/public/study-types.ts'
import { assessLivePreflop, sampleLivePreflop } from '../../app/data/public/live-preflop.ts'
import { getGtoWasmSync } from '../../app/data/public/wasm-solver.ts'
import { cashPreflop, liveFourWay, livePreflopAncestors, liveThreeWay } from '../fixtures/live-preflop.ts'

test('replays and solves three- and four-player cash decisions in WASM using per-seat offline likelihoods', () => {
  const ancestors = livePreflopAncestors()
  for (const [query, positions, potBb] of [
    [liveThreeWay, ['CO', 'BTN', 'BB'], 103],
    [liveFourWay, ['CO', 'BTN', 'SB', 'BB'], 152.5],
  ] as const) {
    const replay = analyzePreflopActions(query.preflopActions, 4, 50, query.gametype)
    const plan = prepareLivePreflop(query, replay, (ancestor) =>
      ancestors.find((spot) => spot.preflopActions === ancestor.preflopActions && spot.historySpot === ancestor.historySpot) ?? null)
    expect(plan).toMatchObject({ livePositions: positions, eligibleHands: ['AA'],
      rangeSources: { CO: 'offline', BTN: 'offline', BB: 'offline' } })
    if (!plan) throw new Error('Missing WASM plan')
    const progress: number[] = []
    const outcome = sampleLivePreflop(plan, getGtoWasmSync(), (value) => progress.push(value))
    expect(progress).toEqual([15, 55, 95])
    expect(outcome.kind).toBe('ready')
    if (outcome.kind !== 'ready') throw new Error('Did not solve fixture')
    expect(outcome.result).toMatchObject({ potBb, callBb: 47.5, actions: ['fold', 'call'],
      evidence: { livePositions: positions, terminalDecision: true } })
    expect(outcome.result.rows).toHaveLength(1)
    const preview = computePreflopFallbackSpot({ ...query, playersCount: 4, solve: false })
    const spot = livePreflopSpot(preview, outcome.result)
    expect(spot).toMatchObject({ actorPos: 'CO', preflopActionPreview: false, solvedInBrowser: true,
      matrix: { AA: { combos: 6, probs: { F: 0, C: 1 } }, KK: { combos: 0 } },
      actions: [{ code: 'F', totalFreq: 0 }, { code: 'C', sizeBb: 47.5, totalFreq: 1 }] })
  }
}, 20_000)

test('offers plans for off-tree legal sizes and excludes unsupported variants and player counts', () => {
  const query = { ...cashPreflop, preflopActions: 'R2.37-RAI-C-C', historySpot: 4 }
  const plan = prepareLivePreflop(query, analyzePreflopActions(query.preflopActions, 4, 50, query.gametype), () => null)
  expect(plan?.trace).toContain('0 raise:237')
  expect(plan?.model).toContain('preflop_size - 1 to 237')
  for (const [gametype, players] of [
    ['Cash6mGeneral_6mNL50R50', 6], ['PLO4Cash6m500zSimpleAI', 4], ['Mtt8mClassic_Ante40', 4],
  ] as const) {
    const other = { ...query, gametype, preflopActions: '' }
    expect(prepareLivePreflop(other, analyzePreflopActions('', players, 50, gametype), () => null)).toBeUndefined()
  }
})

test('withholds unobserved hands, unstable strategy and inconsistent action EV', () => {
  const plan = prepareLivePreflop(liveFourWay,
    analyzePreflopActions(liveFourWay.preflopActions, 4, 50, liveFourWay.gametype), () => null)!
  const run = {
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
