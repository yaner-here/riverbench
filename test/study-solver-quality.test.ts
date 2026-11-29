import { expect, test } from 'bun:test'
import { estimateStudyPreflopRanges, projectStudyPostflopRanges } from '../app/actions/study/public/study-postflop-ranges.ts'
import { parseStudySolverSettings, postflopBrowserMethod, postflopRangesFitCompact } from '../app/actions/study/public/study-solver-settings.ts'
import { solveCustomSpotInBrowser, type BrowserSolveRequest, type BrowserSolveResult } from '../app/data/public/browser-cfr.ts'
import type { GtoSpotPayload, SpotAction } from '../app/data/public/gto-library-types.ts'
import { NL25_LIMP_PROFILE, NL25_SB_COMPLETE_PROFILE } from '../app/data/public/nl25-game-modes.ts'
import { derivePostflopRangesFromPreflop, simulateHandProgression } from '../app/data/public/hand-progression.ts'
import { cards, cardText, handClass, parseRange } from '../app/data/public/poker.js'
import { analyzePreflopActions, holdemActorRole, simulatePostflopStreet } from '../app/data/public/hand-progression.ts'
import { buildActionRailNodes, getBrowserNodelockRequest, normalizeSpotSolution } from '../app/actions/study/public/study-types.ts'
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

test('NL25 SB-only preset matches the observed opening menus and keeps the old limp replay', () => {
  const actionsAt = (preflopActions: string, gametype: string) => computePreflopFallbackSpot({
    gametype, depth: '30', preflopActions, historySpot: preflopActions ? preflopActions.split('-').length : 0, solve: false,
  }).actions.map(action => action.code)
  expect(actionsAt('', NL25_SB_COMPLETE_PROFILE)).toEqual(['F', 'R2.5', 'RAI'])
  expect(actionsAt('F', NL25_SB_COMPLETE_PROFILE)).toEqual(['F', 'R2.5', 'RAI'])
  expect(actionsAt('F-F-F-F', NL25_SB_COMPLETE_PROFILE)).toEqual(['F', 'C', 'R3', 'RAI'])
  expect(actionsAt('R2.5', NL25_SB_COMPLETE_PROFILE)).toContain('C')
  expect(actionsAt('', NL25_LIMP_PROFILE)).toContain('C')

  const line = 'F-C-C-R2.5-C-F-C-C'
  expect(analyzePreflopActions(line, 6, 30, NL25_SB_COMPLETE_PROFILE)).toMatchObject({
    normalized: 'F', actorPos: 'HJ', disallowedOpeningLimp: 'HJ', readyForFlop: false,
  })
  expect(analyzePreflopActions(line, 6, 30, NL25_LIMP_PROFILE)).toMatchObject({
    normalized: line, readyForFlop: true,
  })
})

test('uses a matching preflop action policy and retains board-legal hands missing from the policy', async () => {
  const gametype = 'Cash6mGeneral_6mNL25R25'
  const depth = '30'
  const prefix = 'F-F-F'
  const reachable = analyzePreflopActions(prefix, 6, 30, gametype)
  const matrix = Object.fromEntries(Object.entries({ AA: 1, A9o: .0398, Q3s: .0587, '32o': .0175, '72o': 0 })
    .map(([hand, probability]) => [hand, { ...DEFAULT_OFFLINE_SPOT.matrix[hand], hand, combos: 4,
      reach: 1, probs: { F: 1 - probability, 'R2.5': probability } }]))
  const source: GtoSpotPayload = {
    ...DEFAULT_OFFLINE_SPOT, exactPrecomputed: true, historyTrail: [],
    spotKey: `${gametype}|${depth}|${prefix}|3|`, street: 'preflop', board: '',
    preflopActions: prefix, historySpot: 3, actorPos: 'BTN', matrix,
    actions: [action('F', 'fold'), action('R2.5', 'raise', 2.5)],
    solverSource: 'sampled_mccfr',
    sampleEvidence: {
      modelSha256: 'a'.repeat(64), continuation: 'test', rangeSource: 'test',
      livePositions: reachable.activePositions, seeds: [1], trainingIterations: 10,
      evaluationIterations: 5, sampledNashConvBb100: 1,
    },
  }
  const seen: Array<[string, number | undefined]> = []
  const estimate = await estimateStudyPreflopRanges(progression.preflop, 'BTN', 'BB', { gametype, depth }, async (query) => {
    seen.push([query.preflopActions, query.historySpot])
    return query.preflopActions === prefix ? source : { ...source, actorPos: 'CO', solverSource: 'native_cfr',
      preflopActions: query.preflopActions, historySpot: query.historySpot ?? 0, actions: [action('C', 'call')] }
  })
  expect(seen).toEqual([['F-F-F-R2.5-F', 5], [prefix, 3]])
  expect(estimate.evidence).toEqual({ matched: 1, total: 2 })
  const classes = (range: string, board: string) => Object.fromEntries(parseRange(range, cards(board))
    .map(({ a, b, w }) => [handClass(a, b), w]))
  expect(classes(estimate.ranges.ipRange, 'Ts7h3s8h')).toMatchObject({ A9o: .0398, Q3s: .0587, '32o': .0175, '72o': .001 })
  expect(classes(estimate.ranges.oopRange, 'Jc5d4d')['32o']).toBe(.001)
  const native = await estimateStudyPreflopRanges(progression.preflop, 'BTN', 'BB', { gametype, depth }, async (query) =>
    query.preflopActions === prefix ? { ...source, solverSource: 'native_cfr', reachSource: 'reported' } : null)
  expect(classes(native.ranges.ipRange, 'Jc5d4d')['72o']).toBe(.001)
})

test('automatic postflop projection downweights sampled zeros, keeps unsampled suits, and never adds an excluded combo', async () => {
  const result = await projectStudyPostflopRanges(progression, {
    ...request, oopRange: 'AsAh,AdAc,2s2h,8s8h:0', preserveHeroClasses: true,
  }, async () => ({
    actions: [action('B2', 'bet', 1.8)], actionLikelihoods: { AsAh: { B2: 0 }, '2s2h': { B2: .5 } },
  }), new AbortController().signal)
  expect(weights(result.ranges.oopRange)).toEqual({ AsAh: .002, AdAc: .5, '2s2h': 1 })
  expect(result.evidence).toEqual({ applied: 1, total: 3 })
})

test('fast Study retains all acting classes without losing a dominant opponent class in the sample', () => {
  const result = solveCustomSpotInBrowser({
    board: 'Jc5d4d', pot: 5.5, stack: 27.5, actor: 'IP', betSizes: [75], iterations: 40,
    oopRange: '*:0.001,99', ipRange: '*:0.001,QQ', preserveHeroClasses: true,
  })
  expect(result.rangeCoverage?.heroSolved).toBe(169)
  expect(result.matrix.QQ!.eq).toBeGreaterThan(.8)
  expect(result.matrix['32o']!.combos).toBeGreaterThan(0)
  expect(result.handCoverage?.['32o']).toEqual({ input: 12, solved: 1 })
})

test('reports opponent-sample blocker collisions and restores compatible opponents for automatic Study', () => {
  const input: BrowserSolveRequest = {
    board: 'Jc5d4d', pot: 5.5, stack: 27.5, actor: 'IP', betSizes: [75], iterations: 40,
    oopRange: 'AsKs,AsQs,AsJs,AsTs,As9s,As8s,As7s,As6s,KdKc', ipRange: 'AsAh,2s2h,32o:0',
  }
  const limited = solveCustomSpotInBrowser({ ...input, preserveHeroClasses: false })
  expect(limited.handCoverage?.AA).toEqual({ input: 1, solved: 0 })
  const covered = solveCustomSpotInBrowser({ ...input, preserveHeroClasses: true })
  expect(covered.handCoverage?.AA).toEqual({ input: 1, solved: 1 })
  expect(covered.handCoverage?.['32o']).toBeUndefined()
  const compactRequest = { ...input, ipRange: input.oopRange, precisionMode: 'exact', compactAlgorithm: 'dcfr' } as const
  const compact = solveCustomSpotInBrowser(compactRequest)
  expect(compact.solverBackend).toBe('wasm_compact_dcfr')
  expect(compact.rangeCoverage?.villainSolved).toBeGreaterThan(0)
  expect(compact.rangeCoverage?.villainSolved).toBeLessThanOrEqual(4)
})

test('rank-stratified fast flop runouts retain a 32o straight draw on J54', () => {
  const result = solveCustomSpotInBrowser({
    board: 'Jc5d4d', pot: 5.5, stack: 27.5, actor: 'IP', betSizes: [75], iterations: 8,
    oopRange: '9s9h', ipRange: '32o',
  })
  expect(result.handCoverage?.['32o']).toEqual({ input: 12, solved: 12 })
  expect(result.matrix['32o']!.eq).toBeGreaterThan(0.2)
})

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

test('a failed prefix solve keeps its prior and still permits later range projection', async () => {
  let calls = 0
  const result = await projectStudyPostflopRanges(progression, request, async () => {
    if (++calls === 1) throw new Error('representative solve exceeded its budget')
    return { actions: [action('C', 'call')], actionLikelihoods: { '9s9h': { C: 1 } } }
  }, new AbortController().signal)
  expect(result.evidence).toEqual({ applied: 1, total: 3 })
  expect(result.ranges.oopRange).toBe(request.oopRange)
})

test('classifies private-card straight draws and removes the draw after it completes', () => {
  for (const [board, hand, made, draw] of [
    ['Jc5d4d', '32o', '高牌', '双头顺听牌'],
    ['Jc5d4d6h', '32o', '顺子', '无听牌'],
    ['Jc8d3h', 'Q3s', '底对', '无听牌'],
    ['Ts9h8d7c', '32o', '高牌', '无听牌'],
    ['4s5h6d7c', 'K2o', '高牌', '无听牌'],
    ['4s5h6d7c', 'K9o', '高牌', '卡顺+高牌'],
    ['As5d3h', '62o', '高牌', '卡顺听牌'],
    ['9c7d3h', '65o', '高牌', '双卡顺听牌'],
  ]) {
    const result = solveCustomSpotInBrowser({ board: board!, pot: 6, stack: 25, oopRange: hand!, ipRange: 'KcKh',
      iterations: 40, precisionMode: 'fast' })
    expect(result.combos.length).toBeGreaterThan(0)
    expect(new Set(result.combos.map((combo) => combo.handCategory))).toEqual(new Set([made]))
    expect(new Set(result.combos.map((combo) => combo.drawCategory))).toEqual(new Set([draw]))
  }
})

test('keeps stored strategy and classifies straight draws in offline Hold’em combinations', () => {
  const combo = { combo: '3s2h', hand: '32o', handCategory: '高牌', drawCategory: '无听牌', weight: .05,
    ev: 3, eq: .4, eqr: 1, blockerEvDelta: 0, blockerFoldDelta: 0, actionEvs: { X: 3 }, probs: { X: .6 } }
  const spot = normalizeSpotSolution({ ...DEFAULT_OFFLINE_SPOT, board: 'Jc5d4d', combos: [combo] })
  expect(spot.combos[0]).toEqual({ ...combo, drawCategory: '双头顺听牌' })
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
  expect(settings.flop).toMatchObject({ algorithm: 'dcfr', cache: 'only' })
  expect(settings.turn).toMatchObject({ algorithm: 'dcfr', cache: 'bypass' })
  expect(postflopBrowserMethod(settings.turn.algorithm)).toEqual({ precisionMode: 'exact', compactAlgorithm: 'dcfr' })
  expect(settings.river.algorithm).toBe('full-vanilla')
})

test('a broad fast flop respects the configured iteration limit and ignores saved work multipliers', () => {
  const settings = parseStudySolverSettings({
    preflop: { wasmBudget: { iterations: 0, fastWorkMultiplier: 4 } },
    flop: { wasmBudget: { iterations: '5', fastWorkMultiplier: '4' } },
    turn: { wasmBudget: { iterations: 1.5, fastWorkMultiplier: 33 } },
    river: { wasmBudget: { iterations: 1200 } },
  })
  const input: BrowserSolveRequest = {
    board: 'Jc5d4d', pot: 5.5, stack: 27.5, actor: 'IP', betSizes: [33, 75, 125],
    oopRange: '*:0.001,99', ipRange: '*:0.001,QQ', preserveHeroClasses: true,
    iterations: 240, iterationBudget: settings.flop.wasmBudget.iterations,
  }
  const { iterations, convergence } = solveCustomSpotInBrowser({ ...input, nashConvTarget: 100 })
  expect(iterations).toBe(5)
  expect(convergence).toMatchObject({ stopReason: 'iteration_limit', nashConvTarget: 100 })
  expect(settings.preflop.wasmBudget).toEqual({ iterations: undefined })
  expect(settings.flop.wasmBudget).toEqual({ iterations: 5 })
  expect(settings.turn.wasmBudget).toEqual({ iterations: undefined })
  expect(settings.river.wasmBudget.iterations).toBe(1200)
}, 30_000)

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
