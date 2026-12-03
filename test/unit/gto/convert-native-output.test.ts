import { expect, test } from 'bun:test'

import {
  convertNativeSolveToSpotPayload,
  type ConvertNativeSolveOptions,
} from '../../../scripts/gto/convert-native-output.ts'
import { bucketedInformationSetKey, canonicalInformationSetKey } from '../../../scripts/gto/posterior.ts'
import { normalizeSolvedScenarioSpots } from '../../../scripts/overlay-native-gto.ts'

const history = '/raise:250/raise:850'
const baseOptions = {
  spotKey: 'CashHuGeneral_HuNL100R100|100|R2.5-R8.5|2|',
  actorSeat: 0,
  actorPos: 'BTN',
  villainPos: 'BB',
  potType: '3BP',
  potBb: 11,
  stackBb: 97.5,
  priorCommittedChips: 250,
  publicHistory: history,
} satisfies Omit<ConvertNativeSolveOptions, 'nativeOutput'>

function row(informationSet: string, call: number, reach?: number, counterfactual?: number) {
  return {
    player: 0,
    information_set: informationSet,
    actions: ['fold', 'call'],
    probabilities: [1 - call, call],
    reach,
    counterfactual_reach: counterfactual,
    action_evs: [0, 100],
  }
}

test('native conversion weights a repeat actor by actual reach', () => {
  const spot = convertNativeSolveToSpotPayload({
    ...baseOptions,
    nativeOutput: { strategy: [row(`44,48,|${history}`, 1, 0.09, 0.1), row(`45,49,|${history}`, 0, 0.01, 0.1)] },
  })

  const call = spot.actions.find((action) => action.code === 'C')!
  expect(call.totalFreq).toBeCloseTo(0.9, 12)
  expect(call.combosCount).toBeCloseTo(1.8, 12)
  expect(spot.matrix.AKs).toMatchObject({ probs: { F: 0.1, C: 0.9 } })
  expect(spot.avgEv).toBeCloseTo(0.9, 12)
  expect(spot.reachSource).toBe('reported')
})

test('native conversion allocates mass once across each canonical class', () => {
  const reach = 0.001
  const spot = convertNativeSolveToSpotPayload({
    ...baseOptions,
    nativeOutput: {
      strategy: [
        row(canonicalInformationSetKey([44, 48], [], [], history), 1, reach, reach),
        row(canonicalInformationSetKey([48, 49], [], [], history), 0, reach, reach),
      ],
    },
  })

  expect(spot.actions.find((action) => action.code === 'C')!.totalFreq).toBeCloseTo(0.5, 12)
  const suited = spot.combos.filter((combo) => combo.hand === 'AKs')
  const pairs = spot.combos.filter((combo) => combo.hand === 'AA')
  expect(suited).toHaveLength(4)
  expect(pairs).toHaveLength(6)
  expect(spot.combos.every((combo) => combo.weightSource === 'allocated')).toBe(true)
  expect(suited.reduce((sum, combo) => sum + combo.weight, 0)).toBeCloseTo(reach, 12)
  expect(pairs.reduce((sum, combo) => sum + combo.weight, 0)).toBeCloseTo(reach, 12)
})

test('native conversion leaves a zero-reach policy available without adding mass', () => {
  const rows = [
    row(`44,48,|${history}`, 1, 0, 0.1),
    row(`49,50,|${history}`, 0, 1e-8, 0.1),
    row(`48,51,|${history}`, 1, 0, 0.1),
  ]
  const spot = convertNativeSolveToSpotPayload({ ...baseOptions, nativeOutput: { strategy: rows } })

  expect(spot.actions.find((action) => action.code === 'C')!.totalFreq).toBe(0)
  expect(spot.matrix.AKs).toMatchObject({ combos: 0, reach: 0 })
  expect(spot.matrix.AA).toMatchObject({ combos: 1, reach: 1 })
  expect(spot.effectiveRangeCombos).toBe(1)
  expect(spot.combos.find((combo) => combo.hand === 'AKs')).toMatchObject({
    weight: 0,
    weightSource: 'reported',
    probs: { F: 0, C: 1 },
  })
  expect(spot.combos.find((combo) => combo.hand === 'AA')?.weight).toBe(1e-8)

  const unreachable = convertNativeSolveToSpotPayload({ ...baseOptions, nativeOutput: { strategy: rows.slice(0, 1) } })
  expect(unreachable.actions.map((action) => [action.totalFreq, action.combosCount])).toEqual([[0, 0], [0, 0]])
  expect(unreachable.breakdown).toEqual([])
  expect(unreachable.blockers).toEqual([])
})

test('native conversion splits bucket mass by matching priors and keeps neighbors weightless', () => {
  const buckets = 64
  const bucketKey = (cards: number[]) => bucketedInformationSetKey('nlhe', cards, [], [], history, buckets)
  const spot = convertNativeSolveToSpotPayload({
    ...baseOptions,
    candidateHands: [
      { cards: ['Kc', 'Ac'], weight: 1 },
      { cards: ['Kd', 'Ad'], weight: 3 },
      { cards: ['2c', '3d'], weight: 10 },
      { cards: ['Ac', 'Ad'] },
    ],
    nativeOutput: {
      buckets,
      strategy: [row(bucketKey([44, 48]), 1, 0.2, 0.2), row(bucketKey([48, 49]), 0, 0.2, 0.2)],
    },
  })

  expect(spot.actions.find((action) => action.code === 'C')!.totalFreq).toBeCloseTo(0.5, 12)
  expect(spot.combos.find((combo) => combo.combo === 'AcKc')?.weight).toBeCloseTo(0.05, 12)
  expect(spot.combos.find((combo) => combo.combo === 'AdKd')?.weight).toBeCloseTo(0.15, 12)
  expect(spot.combos.find((combo) => combo.combo === '3d2c')).toMatchObject({ weight: 0, weightSource: 'unavailable' })
})

test('native conversion labels inferred weights for a policy-only export', () => {
  const spot = convertNativeSolveToSpotPayload({
    ...baseOptions,
    nativeOutput: { strategy: [row(`44,48,|${history}`, 1), row(`48,49,|${history}`, 0)] },
  })

  expect(spot.reachSource).toBe('inferred')
  expect(spot.actions.find((action) => action.code === 'C')!.totalFreq).toBeCloseTo(0.5, 12)
  expect(spot.combos.map((combo) => [combo.weight, combo.weightSource])).toEqual([[1, 'inferred'], [1, 'inferred']])
})

test('native conversion does not mix inferred weights with reported reach', () => {
  const spot = convertNativeSolveToSpotPayload({
    ...baseOptions,
    nativeOutput: { strategy: [row(`44,48,|${history}`, 1, 0.01, 0.1), row(`48,49,|${history}`, 0)] },
  })

  expect(spot.actions.find((action) => action.code === 'C')!.totalFreq).toBe(1)
  expect(spot.combos.find((combo) => combo.hand === 'AA')).toMatchObject({ weight: 0, weightSource: 'unavailable' })
})

test('scenario import preserves computed range weights and fractional counts', () => {
  const strategy = [
    row(`44,48,|${history}`, 0.5, 0.09, 0.1),
    row(`48,49,|${history}`, 1, 0.01, 0.1),
    row(`40,41,|${history}`, 1, 0, 0.1),
  ]
  const preflop = convertNativeSolveToSpotPayload({ ...baseOptions, nativeOutput: { strategy } })
  const flop = convertNativeSolveToSpotPayload({
    ...baseOptions,
    spotKey: 'CashHuGeneral_HuNL100R100|100|R2.5-C|0|2c3d7h|||',
    nativeOutput: { strategy },
  })
  const { reachSource: _reachSource, effectiveRangeCombos: _effectiveRangeCombos, ...legacy } = preflop
  const [importedPreflop, importedFlop, importedLegacy] = normalizeSolvedScenarioSpots([preflop, flop, legacy])

  expect(importedPreflop).toEqual({ ...preflop, solverSource: 'native_cfr' })
  expect(importedFlop).toEqual({ ...flop, solverSource: 'native_cfr' })
  expect(importedLegacy?.actions.every((action) => Number.isInteger(action.combosCount))).toBe(true)
  expect(importedPreflop?.effectiveRangeCombos).toBeCloseTo(10 / 9, 12)
  expect(importedPreflop?.actions.find((action) => action.code === 'C')?.combosCount).toBeCloseTo(11 / 18, 12)
})
