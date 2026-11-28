import { describe, expect, test } from 'bun:test'

import { router } from '../app/router.ts'
import { routes } from '../app/routes.ts'
import {
  analyzePreflopActions,
  analyzeStreetActions,
  derivePostflopRangesFromPreflop,
  ensureClosedNonFoldStreet,
  getCurrentStreetStatus,
  holdemActorRole,
  getTableSeatsForPlayers,
  getUnusedDeckCards,
  normalizeClosedStreetActions,
  pickRandomFlopBoard,
  pickRandomNextBoardCard,
  simulateHandProgression,
  simulatePostflopStreet,
} from '../app/data/public/hand-progression.ts'
import { buildActionRailNodes, buildTableSeatsState, getBrowserNodelockRequest, parseStudySearchParams } from '../app/actions/study/public/study-types.ts'
import { computePreflopFallbackSpot } from '../app/data/public/preflop-spot.ts'
import type { SpotSolutionModel } from '../app/data/public/spot-solution.ts'
import { DEFAULT_SOLVED_NLH_SPOT as DEFAULT_OFFLINE_SPOT } from '../app/actions/study/public/default-solved-spot.ts'
import { solveCustomSpotInBrowser } from '../app/data/public/browser-cfr.ts'

function makeSpot(overrides: Partial<SpotSolutionModel>): SpotSolutionModel {
  return {
    ...DEFAULT_OFFLINE_SPOT,
    ...overrides,
  }
}

describe('Study Action Rail & Street Closure Progression', () => {
  test('full-tree requests reject raw duplicate, invalid and excess cards', async () => {
    const query = new URLSearchParams({
      cache_policy: 'bypass', full_tree_algorithm: 'cfr_plus',
      gametype: 'Cash6mGeneral_6mNL50R50', depth: '100', preflop_actions: 'F-F-F-R2.5-F-C',
      flop_actions: 'X-X', turn_actions: 'X-X',
    })
    const request = () => router.fetch(new Request('http://127.0.0.1' + routes.workbenchApi.spotSolution.href() + '?' + query))
    for (const board of ['AsKd7c4h2sAs', 'AsKd7c4h2s3d', 'AsKd7c4h2s??', 'AsKd7cAs']) {
      query.set('board', board)
      const response = await request()
      expect(response.status).toBe(422)
      expect(await response.json()).toEqual({ error: '公共牌无效。' })
    }
    query.set('board', 'as Kd 7c 4h 2s')
    expect((await request()).status).toBe(200)
  })
  test('keeps the decision open when a player tries to check facing a postflop bet', () => {
    const line = simulatePostflopStreet('B50-X-C', ['BB', 'BTN'], 10)
    expect(line).toMatchObject({
      normalized: 'B50', closed: false, reason: null, actorPos: 'BTN', facingBetBb: 5,
      potBb: 15, committed: { BB: 5, BTN: 0 },
    })
    expect(simulatePostflopStreet('B50-C', ['BB', 'BTN'], 10)).toMatchObject({ closed: true, reason: 'call', potBb: 20 })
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
    expect(getBrowserNodelockRequest(makeSpot({ browserSolveRequest }), locks)).toEqual({ ...browserSolveRequest, locks })
    expect(getBrowserNodelockRequest(makeSpot({}), locks)).toBeUndefined()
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

  test('analyzeStreetActions & normalizeClosedStreetActions enforce NLHE heads-up postflop street closure', () => {
    expect(analyzeStreetActions('')).toEqual({
      tokens: [],
      normalized: '',
      closed: false,
      reason: null,
      hasAggression: false,
    })

    expect(analyzeStreetActions('X')).toEqual({
      tokens: ['X'],
      normalized: 'X',
      closed: false,
      reason: null,
      hasAggression: false,
    })

    expect(analyzeStreetActions('X-X')).toEqual({
      tokens: ['X', 'X'],
      normalized: 'X-X',
      closed: true,
      reason: 'check_check',
      hasAggression: false,
    })

    // Exact infinite-check bug sequence must truncate cleanly to X-X
    const infiniteChecks = analyzeStreetActions('X-X-X-X-X-X-X-X-X-X-X-X-X')
    expect(infiniteChecks).toEqual({
      tokens: ['X', 'X'],
      normalized: 'X-X',
      closed: true,
      reason: 'check_check',
      hasAggression: false,
    })
    expect(normalizeClosedStreetActions('X-X-X-X-X-X-X-X-X-X-X-X-X')).toBe('X-X')

    // Bet then facing decision remains open; call closes street
    expect(analyzeStreetActions('X-B33')).toEqual({
      tokens: ['X', 'B33'],
      normalized: 'X-B33',
      closed: false,
      reason: null,
      hasAggression: true,
    })
    expect(analyzeStreetActions('X-B33-C')).toEqual({
      tokens: ['X', 'B33', 'C'],
      normalized: 'X-B33-C',
      closed: true,
      reason: 'call',
      hasAggression: true,
    })
    expect(normalizeClosedStreetActions('X-B33-C-X-B75')).toBe('X-B33-C')

    // Bet -> Raise -> Call closes street
    expect(analyzeStreetActions('B75-R225-C')).toEqual({
      tokens: ['B75', 'R225', 'C'],
      normalized: 'B75-R225-C',
      closed: true,
      reason: 'call',
      hasAggression: true,
    })
    expect(analyzeStreetActions('RAI-C')).toEqual({
      tokens: ['RAI', 'C'],
      normalized: 'RAI-C',
      closed: true,
      reason: 'call',
      hasAggression: true,
    })
    expect(analyzeStreetActions('X-AI-C-X')).toEqual({
      tokens: ['X', 'AI', 'C'],
      normalized: 'X-AI-C',
      closed: true,
      reason: 'call',
      hasAggression: true,
    })

    // Fold closes immediately and truncates anything trailing
    expect(analyzeStreetActions('F')).toEqual({
      tokens: ['F'],
      normalized: 'F',
      closed: true,
      reason: 'fold',
      hasAggression: false,
    })
    expect(analyzeStreetActions('X-B33-F-C-X')).toEqual({
      tokens: ['X', 'B33', 'F'],
      normalized: 'X-B33-F',
      closed: true,
      reason: 'fold',
      hasAggression: true,
    })
  })

  test('exact reported bug URL normalizes flopActions to X-X, clamps historySpot, and emits NO active loop node on Flop', () => {
    const parsed = parseStudySearchParams(
      '?strategy_view=strategy&gametype=Cash6mGeneral_6mNL25R25&depth=30&board=Ts7h3s&preflop_actions=F-F-R2.5-F-F-R7-C&flop_actions=X-X-X-X-X-X-X-X-X-X-X-X-X&history_spot=13',
      'strategy',
    )

    expect(parsed.gametype).toBe('Cash6mGeneral_6mNL25R25')
    expect(parsed.depth).toBe('30')
    expect(parsed.board).toBe('Ts7h3s')
    expect(parsed.preflopActions).toBe('F-F-R2.5-F-F-R7-C')
    expect(parsed.flopActions).toBe('X-X')
    expect(parsed.historySpot).toBe(2)

    const status = getCurrentStreetStatus({
      board: parsed.board,
      flopActions: parsed.flopActions,
      turnActions: parsed.turnActions,
      riverActions: parsed.riverActions,
    })
    expect(status.street).toBe('flop')
    expect(status.closed).toBe(true)
    expect(status.reason).toBe('check_check')
    expect(status.needsNextStreetCard).toBe(true)
    expect(status.nextStreet).toBe('turn')

    const railFromParsed = buildActionRailNodes(
      makeSpot({
        street: 'flop',
        board: parsed.board,
        preflopActions: parsed.preflopActions,
        flopActions: parsed.flopActions,
        historySpot: parsed.historySpot,
      }),
    )
    expect(railFromParsed.flopSteps).toHaveLength(2)
    expect(railFromParsed.flopSteps.every((s) => s.active === false)).toBe(true)
    expect(railFromParsed.flopSteps.flatMap((s) => s.options).every((o) => o.picked === true)).toBe(true)

    // Even if raw un-normalized flopActions is passed directly to buildActionRailNodes, it must NOT loop
    const railFromRaw = buildActionRailNodes(
      makeSpot({
        street: 'flop',
        board: 'Ts7h3s',
        flopActions: 'X-X-X-X-X-X-X-X-X-X-X-X-X',
        historySpot: 13,
      }),
    )
    expect(railFromRaw.flopSteps).toHaveLength(2)
    expect(railFromRaw.flopSteps.some((s) => s.active)).toBe(false)
    expect(railFromRaw.flopSteps.map((s) => s.options[0]?.code)).toEqual(['X', 'X'])
  })

  test('open Flop lines keep active node while X-B33-C, B75-R225-C, and F close cleanly', () => {
    const openRail = buildActionRailNodes(
      makeSpot({
        street: 'flop',
        board: 'Ts7h3s',
        flopActions: 'X-B33',
        historySpot: 2,
        actions: [
          { code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0.25, combosCount: 50 },
          { code: 'C', label: 'Call', sizeBb: null, kind: 'call', totalFreq: 0.65, combosCount: 130 },
          { code: 'R14.4', label: 'Raise 14.4', sizeBb: 14.4, kind: 'raise', totalFreq: 0.1, combosCount: 20 },
        ],
      }),
    )
    expect(openRail.flopSteps).toHaveLength(3)
    expect(openRail.flopSteps[2]?.active).toBe(true)
    expect(openRail.flopSteps[2]?.options.map((o) => o.code)).toEqual(['F', 'C', 'R14.4'])

    const callClosedRail = buildActionRailNodes(
      makeSpot({
        street: 'flop',
        board: 'Ts7h3s',
        flopActions: 'X-B33-C',
        historySpot: 3,
      }),
    )
    expect(callClosedRail.flopSteps).toHaveLength(3)
    expect(callClosedRail.flopSteps.some((s) => s.active)).toBe(false)

    const raiseCallRail = buildActionRailNodes(
      makeSpot({
        street: 'flop',
        board: 'Ts7h3s',
        flopActions: 'B75-R225-C',
        historySpot: 3,
      }),
    )
    expect(raiseCallRail.flopSteps).toHaveLength(3)
    expect(raiseCallRail.flopSteps.some((s) => s.active)).toBe(false)

    const foldClosedRail = buildActionRailNodes(
      makeSpot({
        street: 'flop',
        board: 'Ts7h3s',
        flopActions: 'F',
        historySpot: 1,
      }),
    )
    expect(foldClosedRail.flopSteps).toHaveLength(1)
    expect(foldClosedRail.flopSteps.some((s) => s.active)).toBe(false)
    expect(getCurrentStreetStatus({ board: 'Ts7h3s', flopActions: 'F' })).toMatchObject({
      street: 'flop',
      closed: true,
      reason: 'fold',
      needsNextStreetCard: false,
      isHandComplete: true,
    })
  })

  test('Turn X-X and River X-X normalize and close identically without looping', () => {
    const turnParsed = parseStudySearchParams(
      '?strategy_view=strategy&gametype=Cash6mGeneral_6mNL25R25&depth=30&board=Ts7h3sJc&preflop_actions=F-F-R2.5-F-F-R7-C&flop_actions=X-X&turn_actions=X-X-X-X-X&history_spot=7',
    )
    expect(turnParsed.flopActions).toBe('X-X')
    expect(turnParsed.turnActions).toBe('X-X')
    expect(turnParsed.historySpot).toBe(4)

    const turnStatus = getCurrentStreetStatus({
      board: turnParsed.board,
      flopActions: turnParsed.flopActions,
      turnActions: turnParsed.turnActions,
    })
    expect(turnStatus.street).toBe('turn')
    expect(turnStatus.closed).toBe(true)
    expect(turnStatus.reason).toBe('check_check')
    expect(turnStatus.needsNextStreetCard).toBe(true)
    expect(turnStatus.nextStreet).toBe('river')

    const turnRail = buildActionRailNodes(
      makeSpot({
        street: 'turn',
        board: 'Ts7h3sJc',
        flopActions: 'X-X',
        turnActions: 'X-X-X-X',
        historySpot: 4,
      }),
    )
    expect(turnRail.flopSteps).toHaveLength(2)
    expect(turnRail.flopSteps.some((s) => s.active)).toBe(false)
    expect(turnRail.turnSteps).toHaveLength(2)
    expect(turnRail.turnSteps.some((s) => s.active)).toBe(false)

    // Open Turn root still offers active Turn decisions
    const turnRootRail = buildActionRailNodes(
      makeSpot({
        street: 'turn',
        board: 'Ts7h3sJc',
        flopActions: 'X-X',
        turnActions: '',
        historySpot: 0,
      }),
    )
    expect(turnRootRail.flopSteps.some((s) => s.active)).toBe(false)
    expect(turnRootRail.turnSteps).toHaveLength(1)
    expect(turnRootRail.turnSteps[0]?.active).toBe(true)

    // River X-X closes hand cleanly (Showdown)
    const riverParsed = parseStudySearchParams(
      '?strategy_view=strategy&gametype=Cash6mGeneral_6mNL25R25&depth=30&board=Ts7h3sJc5d&preflop_actions=F-F-R2.5-F-F-R7-C&flop_actions=X-X&turn_actions=X-B75-C&river_actions=X-X-X-X&history_spot=9',
    )
    expect(riverParsed.riverActions).toBe('X-X')
    expect(riverParsed.historySpot).toBe(7)

    const riverStatus = getCurrentStreetStatus({
      board: riverParsed.board,
      flopActions: riverParsed.flopActions,
      turnActions: riverParsed.turnActions,
      riverActions: riverParsed.riverActions,
    })
    expect(riverStatus.street).toBe('river')
    expect(riverStatus.closed).toBe(true)
    expect(riverStatus.reason).toBe('check_check')
    expect(riverStatus.needsNextStreetCard).toBe(false)
    expect(riverStatus.nextStreet).toBeNull()
    expect(riverStatus.isHandComplete).toBe(true)

    const riverRail = buildActionRailNodes(
      makeSpot({
        street: 'river',
        board: 'Ts7h3sJc5d',
        flopActions: 'X-X',
        turnActions: 'X-B75-C',
        riverActions: 'X-X-X-X',
        historySpot: 7,
      }),
    )
    expect(riverRail.riverSteps).toHaveLength(2)
    expect(riverRail.riverSteps.some((s) => s.active)).toBe(false)
  })

  test('getUnusedDeckCards and pickRandomNextBoardCard avoid board collisions', () => {
    const flopUnused = getUnusedDeckCards('Ts7h3s')
    expect(flopUnused).toHaveLength(49)
    expect(flopUnused).not.toContain('Ts')
    expect(flopUnused).not.toContain('7h')
    expect(flopUnused).not.toContain('3s')

    const pickedTurn = pickRandomNextBoardCard('Ts7h3s', () => 0)
    expect(pickedTurn).toBe('As')
    expect(['Ts', '7h', '3s']).not.toContain(pickedTurn!)

    const turnUnused = getUnusedDeckCards('Ts7h3sJc')
    expect(turnUnused).toHaveLength(48)
    expect(turnUnused).not.toContain('Jc')
    const pickedRiver = pickRandomNextBoardCard('Ts7h3sJc', () => 0.9999)
    expect(pickedRiver).toBe('2c')
  })

  test('Study wires Deal Turn / Deal River Runout Bar and preserves X-X without stale historySpot overrides', async () => {
    const src = await Bun.file(new URL('../app/actions/study/public/study-view.tsx', import.meta.url)).text()
    const rail = await Bun.file(new URL('../app/actions/study/public/study-action-rail.tsx', import.meta.url)).text()
    const dialogs = await Bun.file(new URL('../app/actions/study/public/study-dialogs.tsx', import.meta.url)).text()
    expect(rail).toContain('data-tst="btn-deal-random-turn"')
    expect(rail).toContain('data-tst="btn-pick-turn-card"')
    expect(rail).toContain('data-tst="btn-deal-random-river"')
    expect(rail).toContain('data-tst="btn-pick-river-card"')
    expect(rail).toContain('data-tst="btn-deal-random-flop"')
    expect(rail).toContain('data-tst="btn-pick-flop-cards"')
    expect(rail).toContain('class="rw-rail-street rw-rail-runout shrink-0"')
    expect(dialogs).toContain('data-tst="board-picker-active-slot-label"')
    // Verify 1-column 3-row order & button tones in Deal River runout bar: pick (green primary) before random (dark outline)
    const riverRunout = rail.slice(rail.indexOf('data-tst="deal-river-runout-bar"'), rail.indexOf('data-tst="hand-complete-rail-bar"'))
    expect(riverRunout.indexOf('data-tst="btn-pick-river-card"')).toBeLessThan(riverRunout.indexOf('data-tst="btn-deal-random-river"'))
    expect(riverRunout).toMatch(/data-tst="btn-pick-river-card"[\s\S]*?rw-btn-primary[\s\S]*?openBoardPicker\(4\)/)
    expect(riverRunout).toMatch(/data-tst="btn-deal-random-river"[\s\S]*?rw-btn-outline/)
    const matrix = await Bun.file(new URL('../app/actions/study/public/study-strategy-matrix.tsx', import.meta.url)).text()
    expect(matrix).toContain('等待发出转牌 · 请在上方行动轨发牌')
    expect(matrix).toContain('等待发出河牌 · 请在上方行动轨发牌')
    expect(matrix).toContain('等待发出翻牌 · 请在上方行动轨发牌')
    expect(matrix).toContain('本手已在翻牌圈弃牌结束')
    expect(src).not.toContain('过牌至下一街')
    expect(src).not.toContain('跟注进入翻牌')
    expect(src).not.toContain('跟注进入转牌')
    expect(src).not.toContain('跟注进入河牌')
    expect(dialogs).toMatch(/<BoardCardPicker[\s\S]*?testIdPrefix="board-picker"/)
    expect(src).not.toMatch(/historySpot\s*=\s*3\b/)
    expect(src).not.toMatch(/historySpot\s*=\s*6\b/)
    const loadSpotSlice = src.slice(src.indexOf('const loadSpotSolution'), src.indexOf('const loadAggregatedReports'))
    expect(loadSpotSlice).toContain('computePreflopFallbackSpot')
    expect(loadSpotSlice).not.toContain('Ts7h3s')
  })

  test('parseStudySearchParams opens history_spot=0 without board in Preflop while bare /solutions stays on Flop', () => {
    const preflopRoot = parseStudySearchParams(
      '?strategy_view=strategy&gametype=Cash6mGeneral_6mNL50R50&depth=100&history_spot=0',
      'strategy',
    )
    expect(preflopRoot.board).toBe('')
    expect(preflopRoot.preflopActions).toBe('')
    expect(preflopRoot.historySpot).toBe(0)

    const preflopBranch = parseStudySearchParams(
      '?strategy_view=strategy&gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-R2.5&history_spot=2',
      'strategy',
    )
    expect(preflopBranch.board).toBe('')
    expect(preflopBranch.preflopActions).toBe('F-R2.5')
    expect(preflopBranch.historySpot).toBe(2)

    const bareStrategy = parseStudySearchParams('?strategy_view=strategy', 'strategy')
    expect(bareStrategy.board).toBe('Ts7h3s')
    expect(bareStrategy.preflopActions).toBe('F-F-F-R2.5-F-C')
  })

  test('UTG Fold -> HJ Raise 2.5 -> CO -> BTN -> SB -> BB Call stays in Preflop and closes ready for Flop', () => {
    // UTG Fold -> HJ acts
    const afterUtgFold = computePreflopFallbackSpot({
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      preflopActions: 'F',
      historySpot: 1,
      playersCount: 6,
    })
    expect(afterUtgFold.street).toBe('preflop')
    expect(afterUtgFold.board).toBe('')
    expect(afterUtgFold.actorPos).toBe('HJ')
    expect(afterUtgFold.potBb).toBe(1.5)

    // HJ Raise 2.5 -> CO acts in preflop (never jumps to Ts7h3s flop!)
    const afterHjRaise = computePreflopFallbackSpot({
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      preflopActions: 'F-R2.5',
      historySpot: 2,
      playersCount: 6,
    })
    expect(afterHjRaise.street).toBe('preflop')
    expect(afterHjRaise.board).toBe('')
    expect(afterHjRaise.actorPos).toBe('CO')
    expect(afterHjRaise.villainPos).toBe('HJ')
    expect(afterHjRaise.potBb).toBe(4)
    expect(afterHjRaise.actions.map((a) => a.code)).toContain('F')
    expect(afterHjRaise.actions.map((a) => a.code)).toContain('C')
    expect(afterHjRaise.actions.some((a) => a.kind === 'raise')).toBe(true)
    expect(Object.keys(afterHjRaise.matrix)).toHaveLength(169)

    const coRail = buildActionRailNodes(afterHjRaise, 6)
    expect(coRail.preflopSteps.map((s) => s.pos)).toEqual(['UTG', 'HJ', 'CO'])
    expect(coRail.preflopSteps[2]?.active).toBe(true)
    expect(coRail.flopSteps).toHaveLength(0)

    // CO Fold -> BTN acts
    expect(analyzePreflopActions('F-R2.5-F', 6, 100).actorPos).toBe('BTN')
    // BTN Fold -> SB acts
    expect(analyzePreflopActions('F-R2.5-F-F', 6, 100).actorPos).toBe('SB')
    // SB Fold -> BB acts
    expect(analyzePreflopActions('F-R2.5-F-F-F', 6, 100).actorPos).toBe('BB')

    // BB Call -> closes Preflop ready for Flop
    const pfClosed = analyzePreflopActions('F-R2.5-F-F-F-C', 6, 100)
    expect(pfClosed.closed).toBe(true)
    expect(pfClosed.closeReason).toBe('call')
    expect(pfClosed.readyForFlop).toBe(true)
    expect(pfClosed.potBb).toBe(5.5)

    const closedStatus = getCurrentStreetStatus({
      board: '',
      preflopActions: 'F-R2.5-F-F-F-C',
      playersCount: 6,
      depth: 100,
    })
    expect(closedStatus.street).toBe('preflop')
    expect(closedStatus.closed).toBe(true)
    expect(closedStatus.needsNextStreetCard).toBe(true)
    expect(closedStatus.nextStreet).toBe('flop')

    const closedSpot = computePreflopFallbackSpot({
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      preflopActions: 'F-R2.5-F-F-F-C',
      historySpot: 6,
      playersCount: 6,
    })
    const closedRail = buildActionRailNodes(closedSpot, 6)
    expect(closedRail.preflopSteps).toHaveLength(6)
    expect(closedRail.preflopSteps.some((s) => s.active)).toBe(false)

    // Random flop draws 3 distinct valid cards
    const rndFlop = pickRandomFlopBoard(() => 0)
    expect(rndFlop).toHaveLength(6)
    expect(rndFlop).toBe('AsAhAd')
  })

  test('Table seats render all 2/3/6/8/9-max seats with live folded/Hero/Villain state', async () => {
    expect(getTableSeatsForPlayers(2)).toEqual(['BTN', 'BB'])
    expect(getTableSeatsForPlayers(3)).toEqual(['BTN', 'SB', 'BB'])
    expect(getTableSeatsForPlayers(4)).toEqual(['CO', 'BTN', 'SB', 'BB'])
    expect(getTableSeatsForPlayers(6)).toEqual(['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'])
    expect(getTableSeatsForPlayers(8)).toEqual(['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'])
    expect(getTableSeatsForPlayers(9)).toEqual(['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'])

    const spotCo = computePreflopFallbackSpot({
      gametype: 'Cash6mGeneral_6mNL50R50',
      depth: '100',
      preflopActions: 'F-R2.5',
      historySpot: 2,
      playersCount: 6,
    })
    const seats6 = buildTableSeatsState({ spot: spotCo, playersCount: 6 })
    expect(seats6.map((s) => s.pos)).toEqual(['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'])
    expect(seats6.find((s) => s.pos === 'UTG')).toMatchObject({ isFolded: true, isHero: false })
    expect(seats6.find((s) => s.pos === 'HJ')).toMatchObject({ isFolded: false, isVillain: true, committedBb: 2.5 })
    expect(seats6.find((s) => s.pos === 'CO')).toMatchObject({ isFolded: false, isHero: true })

    // Custom Web Worker CFR OOP/IP maps cleanly to active table seats (never double Villain)
    const customOopSeats = buildTableSeatsState({
      spot: {
        ...spotCo,
        street: 'flop',
        board: 'Jd6c2c',
        preflopActions: 'F-F-R2.5-F-C-F',
        actorPos: 'OOP',
        villainPos: 'IP',
      },
      playersCount: 6,
    })
    expect(customOopSeats.filter((s) => s.isHero).map((s) => s.pos)).toEqual(['SB'])
    expect(customOopSeats.filter((s) => s.isVillain).map((s) => s.pos)).toEqual(['CO'])

    // Custom spots display actual seats when available and numbered players otherwise.
    const customResolvedRail = buildActionRailNodes({
      ...spotCo,
      street: 'flop',
      board: 'TsJdTd',
      preflopActions: '',
      flopActions: 'X-B125-C',
      actorPos: 'OOP',
      villainPos: 'IP',
    })
    expect(customResolvedRail.flopSteps.map((s) => s.pos)).toEqual(['SB', 'BTN', 'SB'])

    const customFallbackRail = buildActionRailNodes({
      ...spotCo,
      street: 'flop',
      board: 'TsJdTd',
      preflopActions: 'F-F-F-F-F',
      flopActions: 'X-B125-C',
      actorPos: 'OOP',
      villainPos: 'IP',
    })
    expect(customFallbackRail.flopSteps.map((s) => s.pos)).toEqual(['玩家 1', '玩家 2', '玩家 1'])

    // SSR /solutions renders StudyPokerTable with all 6-max seats + turn beacon + directional turn rail SVG
    const res = await router.fetch(new Request('http://127.0.0.1/solutions?strategy_view=strategy'))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('data-tst="study-poker-table"')
    expect(html).toContain('data-tst="table-turn-beacon"')
    expect(html).toContain('data-tst="table-turn-rail"')
    for (const pos of ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']) {
      expect(html).toContain(`data-tst="table-seat-${pos}"`)
    }
    expect(html).not.toContain('data-tst="seat-avatar-')
    const pagesCss = await Bun.file(new URL('../app/ui/public/styles/pages.css', import.meta.url)).text()
    expect(pagesCss).not.toContain('.rw-felt-ring::before')

    const { getTableRailPerimeterU, getTableSeatLayoutCoords } = await import('../app/ui/public/poker-table.tsx')
    const sixCoords = getTableSeatLayoutCoords(6)
    const us = sixCoords.map((c) => getTableRailPerimeterU(c.x, c.y))
    for (let i = 1; i < us.length; i++) {
      expect(us[i]).toBeGreaterThan(us[i - 1]!)
    }
  })

  test('H15/H16/M17: Preflop links stay preflop, Turn/River rails emit cumulative historySpot, and SB acts before BB', async () => {
    const pfRoot = parseStudySearchParams('?gametype=Cash6mGeneral_6mNL50R50&depth=100&history_spot=0&strategy_view=strategy')
    expect(pfRoot.board).toBe('')
    const pfLimp = parseStudySearchParams(
      '?gametype=Cash6mGeneral_6mNL50R50&depth=100&preflop_actions=F-F-F-F-C&history_spot=5&board=&strategy_view=strategy',
    )
    expect(pfLimp.board).toBe('')

    // Turn & River rail nodes carry cumulative historySpot offsets matching DB
    const riverRail = buildActionRailNodes(
      makeSpot({
        street: 'river',
        board: 'AsKd7c4h2s',
        preflopActions: 'F-F-F-R2.5-F-C',
        flopActions: 'X-B33-C',
        turnActions: 'X-B75-C',
        riverActions: '',
        historySpot: 6,
        actorPos: 'BB',
        villainPos: 'BTN',
      }),
    )
    expect(riverRail.turnSteps.map((s) => s.historySpot)).toEqual([3, 4, 5])
    expect(riverRail.riverSteps).toHaveLength(1)
    expect(riverRail.riverSteps[0]?.historySpot).toBe(6)
    expect(riverRail.riverSteps[0]?.options[0]?.nextHistorySpot).toBe(7)

    // SB acts before BB even when BB is the current actor.
    const sbVsBbRail = buildActionRailNodes(
      makeSpot({
        gametype: 'Cash6mGeneral_6mNL50R50',
        street: 'flop',
        board: 'AsKd7c',
        preflopActions: 'F-F-F-F-C-X',
        flopActions: 'X',
        historySpot: 1,
        actorPos: 'BB',
        villainPos: 'SB',
      }),
    )
    expect(sbVsBbRail.flopSteps[0]?.pos).toBe('SB')
    expect(sbVsBbRail.flopSteps[1]?.pos).toBe('BB')
  })

  test('H17/H18/H20/M16/M17: study-view.tsx guards reportsSeq, Nodelocking facingBetBb, empty combo filter state, and PLO background CFR', async () => {
    const src = await Bun.file(new URL('../app/actions/study/public/study-view.tsx', import.meta.url)).text()
    expect(src).toContain('reportsSeq')
    expect(src).toContain('lastReportsKey')
    expect(src).toContain('deriveFacingBetFromSpot')
    const inspector = await Bun.file(new URL('../app/actions/study/public/study-inspector-panels.tsx', import.meta.url)).text()
    expect(inspector).toContain('没有符合筛选条件的组合')
    expect(src).toContain("sub !== 'plo'")
  })

  test('Multi-way postflop rotation (4Max C-C-C-X screenshot bug): rotates SB -> BB -> CO -> BTN, deducts stacks (99bb), updates pot, and eliminates folded seats across streets', () => {
    // 1. Exact reported 4Max limped pot: CO Call -> BTN Call -> SB Call -> BB Check on Ac7d5h
    const flopRootProg = simulateHandProgression({
      gametype: 'Cash4mGeneral_4mNL50R50',
      depth: 100,
      preflopActions: 'C-C-C-X',
      flopActions: '',
      board: 'Ac7d5h',
    })
    expect(flopRootProg.flopStartSeats).toEqual(['SB', 'BB', 'CO', 'BTN'])
    expect(flopRootProg.currentPotBb).toBe(4)
    expect(flopRootProg.actorPos).toBe('SB')
    expect(flopRootProg.actorStackBeforeBb).toBe(99)
    expect(flopRootProg.remainingBySeat).toEqual({ CO: 99, BTN: 99, SB: 99, BB: 99 })

    // 2. SB bets 33% (1.3bb) -> BB is next to act (NOT BTN, and street is NOT closed after 1 call!)
    const afterSbBet = simulateHandProgression({
      gametype: 'Cash4mGeneral_4mNL50R50',
      depth: 100,
      preflopActions: 'C-C-C-X',
      flopActions: 'B33',
      board: 'Ac7d5h',
    })
    expect(afterSbBet.flop.closed).toBe(false)
    expect(afterSbBet.actorPos).toBe('BB')
    expect(afterSbBet.villainPos).toBe('SB')
    expect(afterSbBet.currentPotBb).toBe(5.3)
    expect(afterSbBet.facingBetBb).toBe(1.3)
    expect(afterSbBet.remainingBySeat.SB).toBe(97.7)
    expect(afterSbBet.remainingBySeat.BB).toBe(99)

    // 3. B33-C (SB bet, BB call) MUST stay OPEN in 4-way pot for CO and BTN to act!
    const statusAfterBbCall = getCurrentStreetStatus({
      gametype: 'Cash4mGeneral_4mNL50R50',
      depth: 100,
      preflopActions: 'C-C-C-X',
      board: 'Ac7d5h',
      flopActions: 'B33-C',
    })
    expect(statusAfterBbCall.closed).toBe(false)
    expect(statusAfterBbCall.needsNextStreetCard).toBe(false)

    const progAfterBbCall = simulateHandProgression({
      gametype: 'Cash4mGeneral_4mNL50R50',
      depth: 100,
      preflopActions: 'C-C-C-X',
      flopActions: 'B33-C',
      board: 'Ac7d5h',
    })
    expect(progAfterBbCall.actorPos).toBe('CO')
    expect(progAfterBbCall.currentPotBb).toBe(6.6)

    // Build the action rail after B33-C for SB, BB, and active CO.
    const railOpen4Way = buildActionRailNodes(
      makeSpot({
        gametype: 'Cash4mGeneral_4mNL50R50',
        depth: '100',
        street: 'flop',
        board: 'Ac7d5h',
        preflopActions: 'C-C-C-X',
        flopActions: 'B33-C',
        actorPos: 'CO',
        villainPos: 'SB',
        potBb: 6.6,
        stackBb: 99,
      }),
      4,
    )
    expect(railOpen4Way.flopPotBb).toBe(4)
    expect(railOpen4Way.flopSteps.map((s) => s.pos)).toEqual(['SB', 'BB', 'CO'])
    expect(railOpen4Way.flopSteps.map((s) => s.stackBb)).toEqual([99, 99, 99])
    expect(railOpen4Way.flopSteps[2]?.active).toBe(true)

    // Table seats highlight CO as Hero, SB as Villain (aggressor), and keep all 4 seats non-folded
    const seatsOpen4Way = buildTableSeatsState({
      spot: makeSpot({
        gametype: 'Cash4mGeneral_4mNL50R50',
        depth: '100',
        street: 'flop',
        board: 'Ac7d5h',
        preflopActions: 'C-C-C-X',
        flopActions: 'B33-C',
        actorPos: 'CO',
        villainPos: 'SB',
        potBb: 6.6,
        stackBb: 99,
      }),
      playersCount: 4,
    })
    expect(seatsOpen4Way.find((s) => s.pos === 'CO')).toMatchObject({ isHero: true, isFolded: false, remainingBb: 99 })
    expect(seatsOpen4Way.find((s) => s.pos === 'SB')).toMatchObject({
      isVillain: true,
      isFolded: false,
      remainingBb: 97.7,
      committedBb: 1.3,
    })
    expect(seatsOpen4Way.find((s) => s.pos === 'BB')).toMatchObject({
      isFolded: false,
      remainingBb: 97.7,
      committedBb: 1.3,
    })
    expect(seatsOpen4Way.find((s) => s.pos === 'BTN')).toMatchObject({ isFolded: false, remainingBb: 99 })

    // 4. CO folds, BTN calls (B33-C-F-C) -> closes Flop into a 3-way Turn (SB, BB, BTN) with 7.9bb pot and 97.7bb stacks
    const turnProg = simulateHandProgression({
      gametype: 'Cash4mGeneral_4mNL50R50',
      depth: 100,
      preflopActions: 'C-C-C-X',
      flopActions: 'B33-C-F-C',
      turnActions: '',
      board: 'Ac7d5hJc',
    })
    expect(turnProg.flop.closed).toBe(true)
    expect(turnProg.flop.reason).toBe('call')
    expect(turnProg.currentActivePositions).toEqual(['SB', 'BB', 'BTN'])
    expect(turnProg.allFoldedPositions.has('CO')).toBe(true)
    expect(turnProg.currentPotBb).toBe(7.9)
    expect(turnProg.actorPos).toBe('SB')
    expect(turnProg.actorStackBeforeBb).toBe(97.7)

    // On 3-way Turn, X-X stays OPEN (BTN still has to act); X-X-X closes Turn!
    expect(
      getCurrentStreetStatus({
        gametype: 'Cash4mGeneral_4mNL50R50',
        depth: 100,
        preflopActions: 'C-C-C-X',
        board: 'Ac7d5hJc',
        flopActions: 'B33-C-F-C',
        turnActions: 'X-X',
      }).closed,
    ).toBe(false)
    expect(
      getCurrentStreetStatus({
        gametype: 'Cash4mGeneral_4mNL50R50',
        depth: 100,
        preflopActions: 'C-C-C-X',
        board: 'Ac7d5hJc',
        flopActions: 'B33-C-F-C',
        turnActions: 'X-X-X',
      }),
    ).toMatchObject({
      street: 'turn',
      closed: true,
      reason: 'check_check',
      needsNextStreetCard: true,
      nextStreet: 'river',
    })

    // 5. Check-raise wraparound in 4-way pot: SB X -> BB X -> CO B50 (2bb) -> BTN C -> SB R6 -> BB F -> CO C -> BTN F
    const wrapSim = simulatePostflopStreet('X-X-B50-C-R6-F-C-F', ['SB', 'BB', 'CO', 'BTN'], 4, {
      SB: 99,
      BB: 99,
      CO: 99,
      BTN: 99,
    })
    expect(wrapSim.closed).toBe(true)
    expect(wrapSim.reason).toBe('call')
    expect(wrapSim.activePositions).toEqual(['SB', 'CO'])
    expect(wrapSim.potBb).toBe(18) // 4 + 6(SB) + 6(CO) + 2(BTN folded after calling 2)

    // 6. Everyone folding to a bet (B33-F-F-F) closes hand immediately as 'fold'
    const allFoldStatus = getCurrentStreetStatus({
      gametype: 'Cash4mGeneral_4mNL50R50',
      depth: 100,
      preflopActions: 'C-C-C-X',
      board: 'Ac7d5h',
      flopActions: 'B33-F-F-F',
    })
    expect(allFoldStatus).toMatchObject({
      street: 'flop',
      closed: true,
      reason: 'fold',
      needsNextStreetCard: false,
      isHandComplete: true,
    })

    // 7. URL parser preserves multi-way postflop sequences without truncating at 2 actions
    const parsedMulti = parseStudySearchParams(
      '?strategy_view=strategy&gametype=Cash4mGeneral_4mNL50R50&depth=100&board=Ac7d5h&preflop_actions=C-C-C-X&flop_actions=X-X-X&history_spot=3',
      'strategy',
    )
    expect(parsedMulti.flopActions).toBe('X-X-X')
    expect(parsedMulti.historySpot).toBe(3)
    expect(ensureClosedNonFoldStreet('X-X', ['SB', 'BB', 'CO', 'BTN'])).toBe('X-X-X-X')

    // 8. Browser CFR scales multi-way equity & betting frequencies vs multiple opponents
    const huCfr = solveCustomSpotInBrowser({
      board: 'Ac7d5h',
      pot: 4,
      stack: 99,
      oopRange: 'AA,77,55,AKs,A7s,87s,65s,KQo,QJo',
      ipRange: 'AA,77,55,AKs,A7s,87s,65s,KQo,QJo',
      actor: 'OOP',
      numOpponents: 1,
      iterations: 80,
    })
    const mwCfr = solveCustomSpotInBrowser({
      board: 'Ac7d5h',
      pot: 4,
      stack: 99,
      oopRange: 'AA,77,55,AKs,A7s,87s,65s,KQo,QJo',
      ipRange: 'AA,77,55,AKs,A7s,87s,65s,KQo,QJo',
      actor: 'OOP',
      actorPos: 'SB',
      villainPos: 'BTN',
      numOpponents: 3,
      displayPotBb: 4,
      displayStackBb: 99,
      iterations: 80,
    })
    expect(mwCfr.actorPos).toBe('SB')
    expect(mwCfr.avgEq).toBeLessThan(huCfr.avgEq)
    expect(mwCfr.actions.find((a) => a.code === 'X')!.totalFreq).toBeGreaterThan(
      huCfr.actions.find((a) => a.code === 'X')!.totalFreq,
    )
  })
})
