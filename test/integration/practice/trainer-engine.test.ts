import { expect, spyOn, test } from 'bun:test'
import { DEFAULT_TRAINER_SETTINGS } from '../../../app/features/practice/public/trainer/settings/model.ts'
import type { SpotSolutionPayload } from '../../../app/features/practice/public/types.ts'
import { solveCustomSpotInBrowser } from '../../../app/data/public/browser-cfr.ts'
import {
  classifyFlopBoard,
  dealHeroHand,
  dealPracticeBoard,
  evaluateShowdownWinner,
  fetchMatchingFlopReports,
  getTrainerInputRanges,
  gradeFrequencyInput,
  gradeTrainerDecision,
  lookupHandStrategy,
  pickSpotBlueprint,
  replayTrainerPostflopAction,
  replayTrainerPreflopAction,
  resolveRngTargetAction,
  resolveTrainerSpotSolution,
} from '../../../app/features/practice/public/trainer/engine.ts'

function publishedCheck(actorPos: string, villainPos: string) {
  return { exactPrecomputed: true, actorPos, villainPos, actions: [{ code: 'X', kind: 'check', label: 'Check' }],
    matrix: {}, combos: [{ combo: 'KsKh', probs: { X: 1 }, actionEvs: { X: 0 } }] }
}

test('the BB turn fallback gives the matrix the line-derived range independently of the deal filter', async () => {
  const request = {
    gametype: 'Cash6mGeneral_6mNL50R50', depth: '100',
    preflopActions: 'F-F-F-R2.5-F-C', flopActions: 'X-B33-C', historySpot: 3,
    board: 'JsTh4h6c', potBb: 9.1, stackBb: 95.7, potType: 'SRP',
    actorPos: 'BB', villainPos: 'BTN', heroRelPos: 'OOP',
  } as const
  const board = ['Js', 'Th', '4h', '6c']
  const ranges = getTrainerInputRanges(request)
  expect(ranges.heroRange).toContain('AA:0.05')
  expect(ranges.heroRange).toContain('76s')
  expect(ranges.villainRange).toContain('AA,KK')
  expect(getTrainerInputRanges({ ...request, heroRange: '7h7d:0.5', villainRange: 'AsAd' })).toEqual({
    heroRange: '7h7d:0.5', villainRange: 'AsAd',
  })

  const miss = Object.assign(async () => Response.json({ found: false }), { preconnect: fetch.preconnect })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(miss)
  try {
    const { spot } = await resolveTrainerSpotSolution(request)
    expect(spot.rangeCoverage?.heroSolved).toBe(80)
    expect(spot.rangeCoverage!.villainSolved).toBeGreaterThanOrEqual(50)
    expect(spot.rangeCoverage!.heroInput).toBeGreaterThan(spot.rangeCoverage!.heroSolved)
    expect(Object.values(spot.handCoverage ?? {}).filter((coverage) => coverage.solved > 0).length).toBeGreaterThanOrEqual(50)
    expect(spot.handCoverage?.['76s']?.solved).toBeGreaterThan(0)
    expect(spot.handCoverage?.['72o']).toBeUndefined()

    const actual77 = lookupHandStrategy(spot, ['7h', '7d'])
    expect(actual77).toMatchObject({ source: 'hand-class', handCls: '77' })
    expect(actual77.probs.B33).toBeCloseTo(spot.matrix['77']!.probs.B33, 3)
    const sampled77 = spot.combos.find((combo) => combo.hand === '77')!
    const sampledHole: [string, string] = [sampled77.combo.slice(0, 2), sampled77.combo.slice(2)]
    expect(lookupHandStrategy(spot, sampledHole)).toMatchObject({ source: 'combo', actionEvs: sampled77.actionEvs })

    const settings = { ...DEFAULT_TRAINER_SETTINGS, handsMode: 'manual' } as const
    expect(dealHeroHand({ ...settings, manualHands: ['77'] }, spot, board).map((card) => card[0])).toEqual(['7', '7'])
    expect(dealHeroHand.bind(null, { ...settings, manualHands: ['72o'] }, spot, board)).toThrow('没有符合筛选且有策略数据的手牌')
    expect(lookupHandStrategy(spot, ['2d', '7c'])).toMatchObject({ source: 'unavailable', probs: {} })
    expect(() => gradeTrainerDecision({ spot, heroHole: ['2d', '7c'], chosenCode: 'X', rngMode: 'off', rngRoll: 50 }))
      .toThrow('缺少策略数据，无法评分')
  } finally {
    fetchSpy.mockRestore()
  }
}, 15_000)

test('explicit weighted ranges take precedence over a precomputed trainer policy for the same node', async () => {
  const hit = Object.assign(async () => Response.json({ found: true, spot: publishedCheck('BB', 'BTN') }), {
    preconnect: fetch.preconnect,
  })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(hit)
  try {
    const request = {
      gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflopActions: 'F-F-F-R2.5-F-C',
      board: 'As7s2d', potBb: 5.5, stackBb: 97.5, potType: 'SRP',
      actorPos: 'BB', villainPos: 'BTN', heroRelPos: 'OOP', difficulty: 'standard',
    } as const
    expect((await resolveTrainerSpotSolution(request)).sourceMode).toBe('precomputed')

    const heroRange = 'AsAd:0.5,KhKc:0.75'
    const villainRange = 'QhQd:0.5'
    const { spot, sourceMode } = await resolveTrainerSpotSolution({ ...request, heroRange, villainRange })
    expect(sourceMode).toBe('browser-cfr')
    expect(spot.heroInputRange).toBe(heroRange)
    expect(spot.rangeCoverage).toEqual({ heroInput: 1, heroSolved: 1, villainInput: 1, villainSolved: 1 })
    expect(spot.combos.map(({ combo }) => combo)).toEqual(['KhKc'])
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    await expect(resolveTrainerSpotSolution({ ...request, heroRange: 'AsAd', villainRange }))
      .rejects.toThrow('没有权重大于零且未被公共牌阻挡的组合')
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  } finally {
    fetchSpy.mockRestore()
  }
}, 15_000)

test('trainer adds only chips not already committed on blinds, reraises and calls', () => {
  const table = { street: 'preflop', gametype: 'Cash6mGeneral_6mNL50R50', depth: '100' } as const
  const line = 'F-F-F-R2.5-F'
  const raise = replayTrainerPreflopAction({ ...table, preflopActions: line }, 'BB', 'R7.5')
  expect(raise).toMatchObject({ addedBb: 6.5, closed: false, highestBet: 7.5, committed: { BB: 7.5, BTN: 2.5 } })
  const reraise = replayTrainerPreflopAction({ ...table, preflopActions: line + '-R7.5' }, 'BTN', 'R20')
  expect(reraise).toMatchObject({ addedBb: 17.5, committed: { BB: 7.5, BTN: 20 } })
  expect(replayTrainerPreflopAction({ ...table, preflopActions: line + '-R7.5-R20' }, 'BB', 'C'))
    .toMatchObject({ addedBb: 12.5, closed: true, committed: { BB: 20, BTN: 20 } })
})

test('trainer postflop reraises and calls add only chips still owed', () => {
  const raise = replayTrainerPostflopAction({ potBb: 30, streetCommitted: { BB: 5, BTN: 15 } }, 'BB', 95,
    { code: 'R35', kind: 'raise', sizeBb: 35 })
  expect(raise).toEqual({ addedBb: 30, highestBet: 35, committed: { BB: 35, BTN: 15 }, code: 'R35' })
  expect(replayTrainerPostflopAction({ potBb: 60, streetCommitted: raise.committed }, 'BTN', 85,
    { code: 'C', kind: 'call', sizeBb: null })).toMatchObject({ addedBb: 20, committed: { BB: 35, BTN: 35 } })
  expect(replayTrainerPostflopAction({ potBb: 60, streetCommitted: raise.committed }, 'BTN', 12,
    { code: 'C', kind: 'call', sizeBb: null }).addedBb).toBe(12)
})

test('a preflop library miss offers actions legal for the replayed betting state', async () => {
  const miss = Object.assign(async () => Response.json({ found: false }), { preconnect: fetch.preconnect })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(miss)
  try {
    const settings = { ...DEFAULT_TRAINER_SETTINGS, startSpot: 'preflop', difficulty: 'simple' } as const
    const facing = pickSpotBlueprint({ ...settings, preflopAction: '3bet', heroPos: 'SB' }, [], () => 0)
    expect(facing.preflopActions).toBe('F-F-F-R2.5')
    const facingResult = await resolveTrainerSpotSolution({ ...facing, stackBb: 100, difficulty: 'simple' })
    expect(facingResult.sourceMode).toBe('browser-cfr')
    expect(facingResult.spot.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'fold' }),
      expect.objectContaining({ kind: 'call', sizeBb: 2 }),
      expect.objectContaining({ kind: 'raise' }),
    ]))
    expect(facingResult.spot.actions.some((action) => action.kind === 'check' || action.kind === 'bet')).toBe(false)

    const option = pickSpotBlueprint({ ...settings, preflopAction: 'limp' }, [], () => 0)
    const optionResult = await resolveTrainerSpotSolution({ ...option, stackBb: 100, difficulty: 'simple' })
    expect(optionResult.spot.actions.map((action) => action.kind)).toContain('check')
    expect(optionResult.spot.actions.map((action) => action.kind)).toContain('raise')
    expect(optionResult.spot.actions.map((action) => action.kind)).not.toContain('call')
  } finally {
    fetchSpy.mockRestore()
  }
}, 15_000)

test('a precomputed policy that lacks conditional EV cannot enter EV scoring', async () => {
  const hit = Object.assign(async () => Response.json({
    found: true, spot: { sampleEvidence: { conditionalStatsAvailable: false } },
  }), { preconnect: fetch.preconnect })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(hit)
  try {
    const settings = { ...DEFAULT_TRAINER_SETTINGS, startSpot: 'preflop', preflopAction: '3bet', heroPos: 'SB' } as const
    const blueprint = pickSpotBlueprint(settings, [], () => 0)
    await expect(resolveTrainerSpotSolution({ ...blueprint, stackBb: 65, difficulty: 'simple' }))
      .rejects.toThrow('EV 评分暂不可用')
  } finally {
    fetchSpy.mockRestore()
  }
})

test('trainer rejects an Omaha deep link before fetching a two-card strategy', async () => {
  const blueprint = pickSpotBlueprint({ ...DEFAULT_TRAINER_SETTINGS, gametype: 'PLO5Cash6m500zSimpleAI' }, [], () => 0)
  const fetchSpy = spyOn(globalThis, 'fetch')
  try {
    await expect(resolveTrainerSpotSolution({ ...blueprint, board: 'AsKdQc', stackBb: 100 })).rejects.toThrow('德州扑克')
    expect(fetchSpy).not.toHaveBeenCalled()
  } finally {
    fetchSpy.mockRestore()
  }
})

test('cached sampled policies keep their precomputed source', async () => {
  const hit = Object.assign(async () => Response.json({
    found: true, spot: { exactPrecomputed: false, sampleEvidence: { conditionalStatsAvailable: true } },
  }), { preconnect: fetch.preconnect })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(hit)
  try {
    const settings = { ...DEFAULT_TRAINER_SETTINGS, startSpot: 'preflop', preflopAction: '3bet', heroPos: 'SB' } as const
    const blueprint = pickSpotBlueprint(settings, [], () => 0)
    const request = { ...blueprint, stackBb: 66, difficulty: 'simple' as const }
    expect((await resolveTrainerSpotSolution(request)).sourceMode).toBe('precomputed')
    expect((await resolveTrainerSpotSolution(request)).sourceMode).toBe('precomputed')
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  } finally {
    fetchSpy.mockRestore()
  }
})

test('trainer solution and report caches evict the oldest results after 64 entries', async () => {
  const settings = { ...DEFAULT_TRAINER_SETTINGS, gametype: 'Cash6mGeneral_CacheTest' }
  const blueprint = pickSpotBlueprint(settings, [], () => 0)
  const hit = Object.assign(async () => Response.json({ found: true, spot: publishedCheck(blueprint.actorPos, blueprint.villainPos), rows: [] }), { preconnect: fetch.preconnect })
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(hit)
  try {
    const load = async (index: number) => {
      const spot = { ...blueprint, depth: String(index + 1000) }
      await resolveTrainerSpotSolution({ ...spot, board: 'AsKd7c', stackBb: 100 })
      await fetchMatchingFlopReports(spot, settings)
    }
    for (let index = 0; index <= 64; index++) await load(index)
    expect(fetchSpy).toHaveBeenCalledTimes(130)
    fetchSpy.mockClear()
    await load(64)
    expect(fetchSpy).not.toHaveBeenCalled()
    await load(0)
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  } finally {
    fetchSpy.mockRestore()
  }
})

test('board dealing preserves sparse pins in their exact flop, turn and river slots', () => {
  const settings = { ...DEFAULT_TRAINER_SETTINGS, street: 'river' as const }
  const board = dealPracticeBoard({ ...settings, specificBoard: ['', 'Kd', '', 'As', '7c'] }, [], () => 0.5)
  expect(board).toEqual([expect.any(String), 'Kd', expect.any(String), 'As', '7c'])
  expect(new Set(board).size).toBe(5)
  const turn = dealPracticeBoard({ ...settings, street: 'turn', specificBoard: ['', '', '', 'As', ''] }, [], () => 0.5)
  expect(turn[3]).toBe('As')
  expect(turn.slice(0, 3)).not.toContain('As')
})

test('Board dealing respects texture filters & hero hand dealing respects manual/frequency filters', () => {
  const monotoneSettings = {
    ...DEFAULT_TRAINER_SETTINGS,
    street: 'flop' as const,
    suitClass: 'monotone' as const,
  }
  const monoBoard = dealPracticeBoard(monotoneSettings, [])
  expect(monoBoard).toHaveLength(3)
  expect(classifyFlopBoard(monoBoard).suitClass).toBe('monotone')

  const pairedSettings = {
    ...DEFAULT_TRAINER_SETTINGS,
    street: 'turn' as const,
    pairClass: 'paired' as const,
  }
  const pairedBoard = dealPracticeBoard(pairedSettings, [])
  expect(pairedBoard).toHaveLength(4)
  expect(classifyFlopBoard(pairedBoard.slice(0, 3)).pairClass).toBe('paired')

  const solved = solveCustomSpotInBrowser({
    board: 'AsKd7c',
    pot: 5.5,
    stack: 97,
    oopRange: 'AA,KK,QQ,AKs,AQs',
    ipRange: 'AA,KK,QQ,JJ,AKs',
    betSizes: [33, 75],
    iterations: 60,
    actor: 'OOP',
  })
  const spot: SpotSolutionPayload = {
    spotKey: 'test',
    gametype: 'Cash6mGeneral_6mNL50R50',
    depth: '100',
    street: 'flop',
    board: 'AsKd7c',
    preflopActions: '',
    flopActions: '',
    turnActions: '',
    riverActions: '',
    historySpot: 0,
    actorPos: 'BB',
    villainPos: 'BTN',
    potType: 'SRP',
    potBb: 5.5,
    stackBb: 97,
    exactPrecomputed: false,
    actions: solved.actions,
    heroRangeCount: 50,
    villainRangeCount: 50,
    avgEv: solved.avgEv,
    avgEq: solved.avgEq,
    avgEqr: solved.avgEqr,
    matrix: solved.matrix,
    combos: solved.combos,
    breakdown: solved.breakdown,
    blockers: solved.blockers,
  }

  const manualHero = dealHeroHand(
    { ...DEFAULT_TRAINER_SETTINGS, handsMode: 'manual', manualHands: ['QQ'] },
    spot,
    ['As', 'Kd', '7c'],
  )
  expect(manualHero[0][0]).toBe('Q')
  expect(manualHero[1][0]).toBe('Q')
  expect(new Set([...manualHero, 'As', 'Kd', '7c']).size).toBe(5)
})

test('RNG dice (0-100) maps cumulative GTO frequencies so best move depends on dice bucket', () => {
  const actions: SpotSolutionPayload['actions'] = [
    { code: 'X', label: 'Check', kind: 'check', totalFreq: 0.3, combosCount: 10 },
    { code: 'B33', label: 'Bet 1.8', sizeBb: 1.8, kind: 'bet', totalFreq: 0.5, combosCount: 20 },
    { code: 'B75', label: 'Bet 4.1', sizeBb: 4.1, kind: 'bet', totalFreq: 0.2, combosCount: 8 },
  ]
  const probs = { X: 0.3, B33: 0.5, B75: 0.2 }
  const actionEvs = { X: 2.1, B33: 2.2, B75: 2.05 }

  expect(resolveRngTargetAction(actions, probs, 10, 'large')?.code).toBe('X')
  expect(resolveRngTargetAction(actions, probs, 45, 'large')?.code).toBe('B33')
  expect(resolveRngTargetAction(actions, probs, 90, 'large')?.code).toBe('B75')

  const spot: SpotSolutionPayload = {
    spotKey: 'rng-test',
    gametype: 'Cash6mGeneral_6mNL50R50',
    depth: '100',
    street: 'flop',
    board: 'Ts7h3s',
    preflopActions: '',
    flopActions: '',
    turnActions: '',
    riverActions: '',
    historySpot: 0,
    actorPos: 'BB',
    villainPos: 'BTN',
    potType: 'SRP',
    potBb: 5.5,
    stackBb: 97,
    exactPrecomputed: true,
    actions,
    heroRangeCount: 38,
    villainRangeCount: 38,
    avgEv: 2.1,
    avgEq: 0.52,
    avgEqr: 1.0,
    matrix: {
      AKs: { hand: 'AKs', combos: 4, reach: 1, ev: 2.2, eq: 0.56, eqr: 1.05, probs, actionEvs },
    },
    combos: [
      {
        combo: 'AsKs',
        hand: 'AKs',
        weight: 1,
        ev: 2.2,
        eq: 0.56,
        eqr: 1.05,
        probs,
        actionEvs,
        handCategory: '高牌',
        drawCategory: '同花听牌',
      },
    ],
    breakdown: [],
    blockers: [],
  }

  // With dice = 10 -> X is best; B75 is non-best
  const g1 = gradeTrainerDecision({
    spot,
    heroHole: ['As', 'Ks'],
    chosenCode: 'X',
    rngMode: 'large',
    rngRoll: 10,
  })
  expect(g1.grade).toBe('best')
  expect(g1.rngTargetCode).toBe('X')

  const g2 = gradeTrainerDecision({
    spot,
    heroHole: ['As', 'Ks'],
    chosenCode: 'B75',
    rngMode: 'large',
    rngRoll: 10,
  })
  expect(g2.grade).not.toBe('best')

  // With dice = 90 -> B75 becomes the mandated best move!
  const g3 = gradeTrainerDecision({
    spot,
    heroHole: ['As', 'Ks'],
    chosenCode: 'B75',
    rngMode: 'large',
    rngRoll: 90,
  })
  expect(g3.grade).toBe('best')
  expect(g3.rngTargetCode).toBe('B75')

  // Frequency input mode grading computes exact EV loss from actionEvs (0 EV loss when mixing equal-EV actions)
  const freqGrade = gradeFrequencyInput({
    spot,
    heroHole: ['As', 'Ks'],
    userFreqs: { X: 30, B33: 50, B75: 20 },
  })
  expect(freqGrade.grade).toBe('best')
  expect(freqGrade.gtoScore).toBe(100)

  const equalEvSpot: SpotSolutionPayload = {
    ...spot,
    matrix: {
      AKs: {
        ...spot.matrix.AKs!,
        actionEvs: { X: 2.2, B33: 2.2, B75: 2.2 },
      },
    },
    combos: [
      {
        ...spot.combos[0]!,
        actionEvs: { X: 2.2, B33: 2.2, B75: 2.2 },
      },
    ],
  }
  const equalEvFreqGrade = gradeFrequencyInput({
    spot: equalEvSpot,
    heroHole: ['As', 'Ks'],
    userFreqs: { X: 100, B33: 0, B75: 0 },
  })
  expect(equalEvFreqGrade.evLossBb).toBe(0)
})

test('showdown identifies the winner on a flop or turn', () => {
  expect(evaluateShowdownWinner(['Ts', '7h', '3s'], ['As', 'Ad'], ['Ks', 'Kd'])).toBe('hero')
  expect(evaluateShowdownWinner(['Ts', '7h', '3s', '2c'], ['Ks', 'Kd'], ['As', 'Ad'])).toBe('villain')
})

test('flop dealing honors all three rank filters', () => {
  const pinnedBoard = dealPracticeBoard(
    { ...DEFAULT_TRAINER_SETTINGS, street: 'flop', highCard: 'A', midCard: 'T', lowCard: '4' },
    [],
  )
  expect(pinnedBoard).toHaveLength(3)
  expect(classifyFlopBoard(pinnedBoard)).toMatchObject({ highCard: 'A', midCard: 'T', lowCard: '4' })
})
