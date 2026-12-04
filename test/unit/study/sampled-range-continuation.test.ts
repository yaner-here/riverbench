import { expect, test } from 'bun:test'
import { findStudyContinuation, followSampledStudyAction, sampledStudyEdge, type AppliedStudyRanges } from '../../../app/data/public/study-continuation.ts'
import { gtoModelId, prepareTableSolve } from '../../../app/data/public/gto-solver.ts'
import { simulateHandProgression } from '../../../app/data/public/hand-progression.ts'
import { prepareFullTreePlan } from '../../../app/services/implementations/full-tree-plan.ts'
import { createStudySpotPreview } from '../../../app/data/public/spot-preview.ts'
import type { SpotSolutionModel } from '../../../app/data/public/spot-solution.ts'

const location = { gametype: 'Cash6mGeneral_6mNL25R25', depth: '30', board: 'AsKdTc',
  preflopActions: 'F-F-F-R2.5-F-C', flopActions: '', turnActions: '', riverActions: '', historySpot: 0 }
const action = { code: 'B33', label: 'Bet 1.8', kind: 'bet', sizeBb: 1.8, combosCount: 3, totalFreq: .5 } as const
const parent: SpotSolutionModel = {
  ...createStudySpotPreview(location, simulateHandProgression(location)),
  actions: [action],
  fullTreeEvidence: {
    algorithm: 'mccfr', stopReason: 'iteration_limit', nodes: 20, nashConv: null,
    evUnit: 'BB', combinationsBySeat: {}, checkdownSamples: 0, jointHands: 0,
    sampledStudy: { updateRule: 'cfr_plus', trainingDealsPerSeed: 16, evaluationDealsPerSeed: 8,
      maxFrequencyDrift: 0, unstableClasses: 0, lastStrategyStreet: 1 },
  },
  solverProvenance: { source: 'wasm', solutionId: 'parent', match: 'root' },
  combos: Object.entries({ '3s9s': .25, '3h9h': 1, '3d9d': 0 }).map(([combo, bet]) => ({
    combo, hand: '93s', probs: { B33: bet }, weight: 1, ev: 0, eq: 0, eqr: 0, actionEvs: {},
    blockerEvDelta: 0, blockerFoldDelta: 0, handCategory: '', drawCategory: '',
  })),
}

test('weights original suits by prior times likelihood and keeps measured zeros', () => {
  const prior = { BB: '9s3s,9h3h:0.5,9d3d', BTN: '54s' }
  expect(followSampledStudyAction(parent, prior, action)).toEqual({
    kind: 'parent-action', parentId: 'parent', ranges: { BB: '9s3s:0.5,9h3h:1', BTN: '54s' },
  })
  expect(() => followSampledStudyAction(parent, { BB: '9d3d' }, action)).toThrow('正概率')
})

test('accepts a direct action or street transition, rejects unrelated histories and boards', () => {
  const child = { ...location, flopActions: 'B33' }
  expect(sampledStudyEdge(parent, child, simulateHandProgression(child))).toBe(action)
  for (const mismatch of [{ ...child, board: 'AsKdTs' }, { ...child, flopActions: 'X-B33' },
    { ...child, preflopActions: 'F-F-F-R3-F-C' }]) {
    expect(sampledStudyEdge(parent, mismatch, simulateHandProgression(mismatch))).toBeUndefined()
  }
  const call = { ...action, code: 'C', kind: 'call' } as const
  const turn = { ...child, board: 'AsKdTc2d', flopActions: 'B33-C' }
  const caller = { ...parent, flopActions: 'B33', actorPos: 'BTN', actions: [call] }
  expect(sampledStudyEdge(caller, turn, simulateHandProgression(turn))).toBe(call)
})

test('a folded seat retains its conditioned blocking cards only on inherited solves', () => {
  const child = { ...location, preflopActions: 'F-F-F-R2.5-C-C', flopActions: 'B33-F' }
  const ranges = { SB: '9s3s', BB: '9h3h', BTN: '54s' }
  const request = prepareTableSolve(child, { policy: 'bypass', seatRanges: ranges, parentId: 'fold' })
  expect(request.fullTree!.ranges).toEqual(ranges)
  expect(() => prepareFullTreePlan(child, 'cfr_plus', 1, null, ranges)).toThrow('BB')
  const plan = prepareFullTreePlan(child, 'cfr_plus', 1, null, ranges, undefined, 'parent-action')
  expect(plan.combinationsBySeat.BB).toBe(1)
  expect(plan.actorPos).toBe('BTN')
})

test('rewinding an inherited line recovers its input and custom edits invalidate it', () => {
  const solved = new WeakMap<SpotSolutionModel, AppliedStudyRanges>()
  const next = { ...parent, flopActions: 'B33', actorPos: 'BTN' }
  const later = { ...parent, flopActions: 'B33-R4' }
  const prior = { BB: '93s', BTN: '54s' }
  const input = followSampledStudyAction(parent, prior, action)
  solved.set(parent, { input: { kind: 'independent', ranges: prior }, customInputs: '{}' })
  solved.set(next, { input, customInputs: '{}', parent })
  solved.set(later, { input, customInputs: '{}', parent: next })
  const state = simulateHandProgression(next)
  expect(findStudyContinuation(solved, later, next, state, {})?.rangeInput()).toBe(input)
  expect(findStudyContinuation(solved, later, next, state, { BTN: 'AA' })).toBeUndefined()
})

test('independent and inherited inputs have distinct cache entries', async () => {
  const options = { policy: 'prefer', seatRanges: { BB: '93s', BTN: '54s' } } as const
  const child = { ...location, flopActions: 'B33' }
  const inherited = prepareTableSolve(child, { ...options, parentId: 'parent' })
  expect(inherited.acceptPublishedProfile).toBe(false)
  expect(await gtoModelId(inherited)).not.toBe(await gtoModelId(prepareTableSolve(child, options)))
})
