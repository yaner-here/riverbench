import { expect, test } from 'bun:test'
import { projectStudyPostflopRanges } from '../app/actions/study/public/study-postflop-ranges.ts'
import { parseStudySolverSettings, postflopBrowserMethod, postflopRangesFitCompact } from '../app/actions/study/public/study-solver-settings.ts'
import { solveCustomSpotInBrowser, type BrowserSolveRequest, type BrowserSolveResult } from '../app/data/public/browser-cfr.ts'
import type { SpotAction } from '../app/data/public/gto-library-types.ts'
import { derivePostflopRangesFromPreflop, simulateHandProgression } from '../app/data/public/hand-progression.ts'
import { cards, cardText, parseRange } from '../app/data/public/poker.js'

const board = 'Ts7h3sJd'
const progression = simulateHandProgression({ gametype: 'Cash6mGeneral_6mNL25R25', depth: 30, board,
  preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'B33-C', turnActions: 'B33' })
const request: BrowserSolveRequest = { board, pot: 9.1, stack: 25.7, actor: 'IP', facingBetBb: 3,
  oopRange: 'AsAh:0.2,AdAc:0.8,KsKh,QsQh', ipRange: '9s9h,8s8h,JdJs' }
const action = (code: string, kind: SpotAction['kind'], sizeBb?: number): SpotAction =>
  ({ code, kind, sizeBb, label: code, totalFreq: 0, combosCount: 0 })
const weights = (range: string) => Object.fromEntries(parseRange(range, cards(board))
  .map(({ a, b, w }) => [cardText(a) + cardText(b), w]))

test('projects BB bet, BTN call, and BB turn bet on the screenshot path in order', async () => {
  const calls: BrowserSolveRequest[] = []
  const signal = new AbortController().signal
  const output = await projectStudyPostflopRanges(progression, request, async (prefix): Promise<Pick<BrowserSolveResult, 'actions' | 'actionLikelihoods'>> => {
    calls.push(prefix)
    if (calls.length === 1) return { actions: [action('B2', 'bet', 1.8)],
      actionLikelihoods: { AsAh: { B2: .5 }, KsKh: { B2: .25 } } }
    if (calls.length === 2) return { actions: [action('C', 'call')],
      actionLikelihoods: { '9s9h': { C: .5 }, '8s8h': { C: 0 }, JsJd: { C: 1 } } }
    return { actions: [action('B3', 'bet', 3)],
      actionLikelihoods: { AsAh: { B3: .2 }, KsKh: { B3: 0 } } }
  }, signal)

  expect(calls.map(({ board, actorPos, pot, facingBetBb }) => [board, actorPos, pot, facingBetBb])).toEqual([
    ['Ts7h3s', 'BB', 5.5, 0], ['Ts7h3s', 'BTN', 5.5, 1.8], ['Ts7h3sJd', 'BB', 9.1, 0],
  ])
  expect(weights(calls[1]!.oopRange)).toEqual({ AsAh: .1, AdAc: .4, KsKh: .25, QsQh: 1 })
  expect(weights(calls[2]!.ipRange)).toEqual({ '9s9h': .5 })
  const oop = weights(output.ranges.oopRange)
  expect(oop.AsAh).toBeCloseTo(.02, 10)
  expect(oop.AdAc).toBeCloseTo(.08, 10)
  expect(oop.QsQh).toBe(1)
  expect(oop.KsKh).toBeUndefined()
  expect(output.evidence).toEqual({ applied: 3, total: 3 })
})

test('reports unavailable action likelihoods and keeps the prior range when the modeled action has no positive support', async () => {
  const result = await projectStudyPostflopRanges(progression, request, async () => ({
    actions: [action('B2', 'bet', 1.8)], actionLikelihoods: { AsAh: { B2: 0 } },
  }), new AbortController().signal)
  expect(result.evidence).toEqual({ applied: 0, total: 3 })
  expect(result.ranges).toEqual({ oopRange: request.oopRange, ipRange: request.ipRange })
})

test('compact reports real combination coverage and preserves sub-micro input weights', () => {
  const result = solveCustomSpotInBrowser({ board: '8s7h6d2c3s', pot: 10, stack: 25, iterations: 40,
    oopRange: 'AsAh,QsQh', ipRange: 'AsKd,KsKh:1e-8,5c4c:2e-8', betSizes: [50], precisionMode: 'exact',
    includeActionLikelihoods: true })
  expect(result.rangeCoverage).toEqual({ heroInput: 2, heroSolved: 2, villainInput: 3, villainSolved: 3 })
  expect(result.matrix.AA.eq).toBe(.333)
  expect(result.actionLikelihoods?.AsAh).toBeDefined()
})

test('automatic heads-up uses Compact DCFR and quick or unsupported automatic spots use single-street CFR+', () => {
  const settings = parseStudySolverSettings({})
  expect(settings.preflop.algorithm).toBe('sample')
  expect(postflopBrowserMethod(settings.turn.algorithm, true)).toEqual({ precisionMode: 'exact', compactAlgorithm: 'dcfr' })
  expect(postflopBrowserMethod(settings.turn.algorithm, false)).toEqual({ precisionMode: 'fast' })
  expect(postflopBrowserMethod('fast', true)).toEqual({ precisionMode: 'fast' })
  expect(postflopRangesFitCompact('flop', { board: 'Ts7h3s', oopRange: 'AsAh', ipRange: 'KsKh,KdKc' })).toBe(true)
  expect(postflopRangesFitCompact('flop', { board: 'Ts7h3s', oopRange: 'AA', ipRange: 'KK' })).toBe(false)
  expect(postflopRangesFitCompact('turn', request)).toBe(true)
  const wide = { ...request, ...derivePostflopRangesFromPreflop(progression.preflop, 'BTN', 'BB') }
  expect(postflopRangesFitCompact('turn', wide)).toBe(false)
})
