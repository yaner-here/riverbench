import { expect, test } from 'bun:test'
import { projectStudyPostflopRanges } from '../app/actions/study/public/study-postflop-ranges.ts'
import { parseStudySolverSettings, postflopBrowserMethod, postflopRangesFitCompact } from '../app/actions/study/public/study-solver-settings.ts'
import { solveCustomSpotInBrowser, type BrowserSolveRequest, type BrowserSolveResult } from '../app/data/public/browser-cfr.ts'
import type { SpotAction } from '../app/data/public/gto-library-types.ts'
import { derivePostflopRangesFromPreflop, simulateHandProgression } from '../app/data/public/hand-progression.ts'
import { cards, cardText, parseRange } from '../app/data/public/poker.js'
import { analyzePreflopActions, holdemActorRole, simulatePostflopStreet } from '../app/data/public/hand-progression.ts'
import { buildActionRailNodes, getBrowserNodelockRequest } from '../app/actions/study/public/study-types.ts'
import { computePreflopFallbackSpot } from '../app/data/public/preflop-spot.ts'
import { DEFAULT_SOLVED_NLH_SPOT as DEFAULT_OFFLINE_SPOT } from '../app/actions/study/public/default-solved-spot.ts'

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
  expect(settings.preflop.algorithm).toBe('full-cfr-plus')
  expect(postflopBrowserMethod(settings.turn.algorithm, true)).toEqual({ precisionMode: 'exact', compactAlgorithm: 'dcfr' })
  expect(postflopBrowserMethod(settings.turn.algorithm, false)).toEqual({ precisionMode: 'fast' })
  expect(postflopBrowserMethod('fast', true)).toEqual({ precisionMode: 'fast' })
  expect(postflopRangesFitCompact('flop', { board: 'Ts7h3s', oopRange: 'AsAh', ipRange: 'KsKh,KdKc' })).toBe(true)
  expect(postflopRangesFitCompact('flop', { board: 'Ts7h3s', oopRange: 'AA', ipRange: 'KK' })).toBe(false)
  expect(postflopRangesFitCompact('turn', request)).toBe(true)
  const wide = { ...request, ...derivePostflopRangesFromPreflop(progression.preflop, 'BTN', 'BB') }
  expect(postflopRangesFitCompact('turn', wide)).toBe(false)
})

test('saved Compact Vanilla selections use DCFR and keep their per-street cache setting', () => {
  const settings = parseStudySolverSettings({
    preflop: { algorithm: 'mccfr' },
    flop: { algorithm: 'vanilla', cache: 'only' },
    turn: { algorithm: 'vanilla', cache: 'bypass' },
    river: { algorithm: 'full-vanilla' },
  })
  expect(settings.preflop.algorithm).toBe('full-cfr-plus')
  expect(settings.flop).toEqual({ algorithm: 'dcfr', cache: 'only' })
  expect(settings.turn).toEqual({ algorithm: 'dcfr', cache: 'bypass' })
  expect(postflopBrowserMethod(settings.turn.algorithm)).toEqual({ precisionMode: 'exact', compactAlgorithm: 'dcfr' })
  expect(settings.river.algorithm).toBe('full-vanilla')
})

test('river all-ins only allow a raise when the actor and another live player can add chips beyond the call', () => {
  for (const { actions, stacks, actorPos, canRaise } of [
    { actions: 'B50-RAI', stacks: { SB: 30, BB: 30 }, actorPos: 'SB', canRaise: false },
    { actions: 'RAI', stacks: { SB: 20, BB: 80, UTG: 70 }, actorPos: 'BB', canRaise: true },
    { actions: 'RAI-R40', stacks: { SB: 20, BB: 80, UTG: 70 }, actorPos: 'UTG', canRaise: true },
    { actions: 'RAI-F', stacks: { SB: 20, BB: 80, UTG: 70 }, actorPos: 'UTG', canRaise: false },
    { actions: 'RAI', stacks: { SB: 20, BB: 15, UTG: 70 }, actorPos: 'BB', canRaise: false },
  ]) {
    const river = simulatePostflopStreet(actions, Object.keys(stacks), 20, stacks)
    expect(river.actorPos).toBe(actorPos)
    const result = solveCustomSpotInBrowser({
      board: 'Qs7d2cJh9s', pot: river.potBb - river.facingBetBb,
      stack: river.remainingBySeat[actorPos]! + river.committed[actorPos]!, facingBetBb: river.facingBetBb,
      numOpponents: river.activePositions.length - 1, canRaise: river.canRaise,
      oopRange: 'AA,KK', ipRange: 'JJ,TT', iterations: 40,
    })
    const actionCodes = result.actions.map((action) => action.code)
    expect(actionCodes.slice(0, 2)).toEqual(['F', 'C'])
    expect(actionCodes.length > 2).toBe(canRaise)
    expect(river.canRaise).toBe(canRaise)
  }
})

test('multiway preflop previews the replay without calling the heads-up solver', async () => {
  for (const [preflopActions, historySpot, actorPos] of [['C-C', 2, 'CO'], ['F-F-F-RAI', 4, 'SB']] as const) {
    const spot = await computePreflopFallbackSpot({
      gametype: 'Cash6mGeneral_6mNL25R25',
      depth: '30',
      preflopActions,
      historySpot,
      playersCount: 6,
    }, async () => { throw new Error('Multiway decision must never call the HU solver') })

    expect(spot).toMatchObject({ actorPos, preflopActionPreview: true, solvedInBrowser: false, heroRangeCount: 0 })
    expect(spot.iterations).toBeUndefined()
    expect(spot.combos).toEqual([])
    expect(Object.values(spot.matrix).some((cell) => cell.combos > 0)).toBe(false)
    const activeNode = buildActionRailNodes(spot, 6).preflopSteps.find((step) => step.active)
    expect(activeNode?.options.map((option) => option.code)).toContain('F')
    expect(activeNode?.options.every((option) => option.freq === undefined)).toBe(true)
  }
})

test('preflop fallback keeps premium hands when a limper first faces a raise', () => {
  const spot = computePreflopFallbackSpot({
    gametype: 'Cash6mGeneral_6mNL25R25',
    depth: '30',
    preflopActions: 'F-F-F-F-C-R5.5',
    historySpot: 6,
  })

  expect(spot.actorPos).toBe('SB')
  expect(spot.villainPos).toBe('BB')
  expect(spot.heroRangeCount).toBe(1326)
  for (const [hand, combos] of [['AA', 6], ['KK', 6], ['QQ', 6], ['AKs', 4]] as const) {
    const cell = spot.matrix[hand]!
    expect(cell.combos).toBe(combos)
    expect(Object.values(cell.probs).reduce((sum, probability) => sum + probability, 0)).toBeCloseTo(1, 3)
  }
})

test('flop fallback assigns a strategy to the legal AA combo after CO limp-calls BTN', () => {
  const gametype = 'Cash6mGeneral_6mNL25R25'
  const board = '9cAsAc'
  const progression = simulateHandProgression({ gametype, depth: 30, preflopActions: 'F-F-C-R3.5-F-F-C', board })
  expect(progression).toMatchObject({ actorPos: 'CO', villainPos: 'BTN', currentPotBb: 8.5 })
  const ranges = derivePostflopRangesFromPreflop(progression.preflop, 'CO', 'BTN')
  expect(ranges.oopRange.split(',')).toContain('AA:0.1')

  const coldCall = analyzePreflopActions('F-F-R3.5-C-F-F', 6, 30, gametype)
  const coldCallRanges = derivePostflopRangesFromPreflop(coldCall, 'CO', 'BTN')
  expect(coldCallRanges.ipRange).not.toMatch(/(?:^|,)AA(?=:|,|$)/)

  const result = solveCustomSpotInBrowser({
    board, pot: progression.currentPotBb, stack: progression.actorStreetStartStackBb,
    actor: 'OOP', ...ranges, iterations: 48,
  })
  expect(result.combos.filter((combo) => combo.hand === 'AA')).toMatchObject([{ combo: 'AhAd', weight: 0.1 }])
  expect(result.matrix.AA!.reach).toBeGreaterThan(0.005)
  expect(Object.values(result.matrix.AA!.probs).reduce((sum, probability) => sum + probability, 0)).toBeCloseTo(1, 3)
})

test('nodelocking a browser strategy reuses the original ranges and acting side', () => {
  const locks = [{ hand: 'AA', probs: { X: 1 } }]
  const browserSolveRequest = {
    board: '9cAsAc', pot: 8.5, stack: 26.5,
    actor: holdemActorRole('CO', 'BTN'), actorPos: 'CO', villainPos: 'BTN',
    oopRange: 'AhAd:0.0001,QQ', ipRange: 'KK', iterations: 48,
  }
  expect(browserSolveRequest.actor).toBe('OOP')
  expect(holdemActorRole('CO', 'HJ')).toBe('IP')
  expect(holdemActorRole('IP', 'OOP')).toBe('IP')
  expect(getBrowserNodelockRequest({ ...DEFAULT_OFFLINE_SPOT, browserSolveRequest }, locks)).toEqual({ ...browserSolveRequest, locks })
  expect(getBrowserNodelockRequest(DEFAULT_OFFLINE_SPOT, locks)).toBeUndefined()
  expect(browserSolveRequest).not.toHaveProperty('locks')
})

test('preflop fallback samples enough runouts for the reported BB QJs decision', () => {
  const spot = computePreflopFallbackSpot({
    gametype: 'Cash6mGeneral_6mNL25R25',
    depth: '30',
    preflopActions: 'F-F-F-R5.5-F',
    historySpot: 5,
  })

  expect(spot.actorPos).toBe('BB')
  expect(spot.villainPos).toBe('BTN')
  expect(spot.iterations).toBe(240)
  const qjs = spot.matrix.QJs!
  // An independent deal simulation against the same sampled BTN range gives about 43% equity.
  expect(qjs.eq).toBeCloseTo(0.43, 1)
  expect(qjs.actionEvs.C!).toBeGreaterThan(qjs.actionEvs.RAI!)
  expect(qjs.probs.C!).toBeGreaterThan(qjs.probs.RAI!)
})
