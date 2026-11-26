import { describe, expect, test } from 'bun:test'

import { router } from '../app/router.ts'
import {
  DEFAULT_OFFLINE_SPOT,
  analyzePreflopActions,
  analyzeStreetActions,
  buildActionRailNodes,
  buildTableSeatsState,
  computePreflopFallbackSpot,
  getCurrentStreetStatus,
  getTableSeatsForPlayers,
  getUnusedDeckCards,
  normalizeClosedStreetActions,
  parseStudySearchParams,
  pickRandomFlopBoard,
  pickRandomNextBoardCard,
  type SpotSolutionModel,
} from '../app/actions/study/public/study-types.ts'

function makeSpot(overrides: Partial<SpotSolutionModel>): SpotSolutionModel {
  return {
    ...DEFAULT_OFFLINE_SPOT,
    ...overrides,
  }
}

describe('Study Action Rail & Street Closure Progression', () => {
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

  test('study-view.tsx wires Deal Turn / Deal River Runout Bar and preserves X-X without stale historySpot overrides', async () => {
    const src = await Bun.file(new URL('../app/actions/study/public/study-view.tsx', import.meta.url)).text()
    expect(src).toContain('data-tst="btn-deal-random-turn"')
    expect(src).toContain('data-tst="btn-pick-turn-card"')
    expect(src).toContain('data-tst="btn-deal-random-river"')
    expect(src).toContain('data-tst="btn-pick-river-card"')
    expect(src).toContain('data-tst="btn-deal-random-flop"')
    expect(src).toContain('data-tst="btn-pick-flop-cards"')
    expect(src).toContain('class="rw-rail-street rw-rail-runout shrink-0"')
    expect(src).toContain('data-tst="board-picker-active-slot-label"')
    // Verify 1-column 3-row order & button tones in Deal River runout bar: pick (green primary) before random (dark outline)
    const riverRunout = src.slice(src.indexOf('data-tst="deal-river-runout-bar"'), src.indexOf('data-tst="hand-complete-rail-bar"'))
    expect(riverRunout.indexOf('data-tst="btn-pick-river-card"')).toBeLessThan(riverRunout.indexOf('data-tst="btn-deal-random-river"'))
    expect(riverRunout).toMatch(/data-tst="btn-pick-river-card"[\s\S]*?rw-btn-primary[\s\S]*?openBoardPicker\(4\)/)
    expect(riverRunout).toMatch(/data-tst="btn-deal-random-river"[\s\S]*?rw-btn-outline/)
    expect(src).toContain('等待发出转牌 · 选择上方/下方转牌')
    expect(src).toContain('等待发出河牌 · 选择上方/下方河牌')
    expect(src).toContain('等待发出翻牌 · 选择上方/下方翻牌')
    expect(src).toContain('本手已在翻牌圈弃牌结束')
    expect(src).not.toContain('过牌至下一街')
    expect(src).not.toContain('跟注进入翻牌')
    expect(src).not.toContain('跟注进入转牌')
    expect(src).not.toContain('跟注进入河牌')
    expect(src).toContain('data-tst="board-picker-deck-grid"')
    expect(src).toContain('board-picker-card-${code}')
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
    expect(bareStrategy.preflopActions).toBe('F-F-R2.5-F-F-R7-C')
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

    // Custom AI spots resolve real seat positions when >=2 active, or fall back to 'OOP'/'IP' without duplicating 'OOP OOP'/'IP IP'
    const customResolvedRail = buildActionRailNodes({
      ...spotCo,
      street: 'flop',
      board: 'TsJdTd',
      preflopActions: '',
      flopActions: 'X-B125-C',
      actorPos: 'OOP',
      villainPos: 'IP',
    })
    expect(customResolvedRail.flopSteps.map((s) => s.pos)).toEqual(['SB OOP', 'BTN IP', 'SB OOP'])

    const customFallbackRail = buildActionRailNodes({
      ...spotCo,
      street: 'flop',
      board: 'TsJdTd',
      preflopActions: 'F-F-F-F-F',
      flopActions: 'X-B125-C',
      actorPos: 'OOP',
      villainPos: 'IP',
    })
    expect(customFallbackRail.flopSteps.map((s) => s.pos)).toEqual(['OOP', 'IP', 'OOP'])

    // SSR /solutions renders StudyPokerTable with all 6-max seats + turn beacon + directional turn rail SVG
    const res = await router.fetch(new Request('http://127.0.0.1/solutions?strategy_view=strategy'))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('data-tst="study-poker-table"')
    expect(html).toContain('data-tst="table-turn-beacon"')
    expect(html).toContain('data-tst="table-turn-rail"')
    for (const pos of ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']) {
      expect(html).toContain(`data-tst="table-seat-${pos}"`)
      expect(html).toContain(`data-tst="seat-avatar-${pos}"`)
    }
    const pagesCss = await Bun.file(new URL('../app/ui/public/styles/pages.css', import.meta.url)).text()
    expect(pagesCss).not.toContain('.rw-felt-ring::before')
    expect(pagesCss).toContain('.rw-seat-avatar[data-folded=\'true\']')

    const { getTableRailPerimeterU } = await import('../app/actions/study/public/study-poker-table.tsx')
    const { getTableSeatLayoutCoords } = await import('../app/actions/study/public/study-types.ts')
    const sixCoords = getTableSeatLayoutCoords(6)
    const us = sixCoords.map((c) => getTableRailPerimeterU(c.x, c.y))
    for (let i = 1; i < us.length; i++) {
      expect(us[i]).toBeGreaterThan(us[i - 1]!)
    }
  })

  test('H15/H16/M17: Study Plan preflop links stay preflop, Turn/River rails emit cumulative historySpot, and SB vs BB OOP/IP order is accurate', async () => {
    const { STUDY_PLANS, WEEKLY_PRACTICE_ARCHIVE } = await import('../app/actions/study/public/study-gmf.ts')
    for (const plan of STUDY_PLANS) {
      for (const lesson of plan.lessons) {
        if (!lesson.studyQuery) continue
        const parsed = parseStudySearchParams(`?${lesson.studyQuery}`)
        if (lesson.studyQuery.includes('board=')) {
          const hasBoardCards = /board=[2-9TJQKA]/i.test(lesson.studyQuery)
          expect(parsed.board.length > 0).toBe(hasBoardCards)
        } else {
          expect(parsed.board).toBe('')
        }
      }
    }
    const weeklyPracticePreflop = parseStudySearchParams(`?${WEEKLY_PRACTICE_ARCHIVE[0]!.studyQuery}`)
    expect(weeklyPracticePreflop.board).toBe('')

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

    // SB vs BB when BB is actorPos must still put SB as OOP and BB as IP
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
    expect(sbVsBbRail.flopSteps[0]?.pos).toBe('SB OOP')
    expect(sbVsBbRail.flopSteps[1]?.pos).toBe('BB IP')
  })

  test('H17/H18/H20/M16/M17: study-view.tsx guards reportsSeq, Nodelocking facingBetBb, empty combo filter state, and PLO background CFR', async () => {
    const src = await Bun.file(new URL('../app/actions/study/public/study-view.tsx', import.meta.url)).text()
    expect(src).toContain('reportsSeq')
    expect(src).toContain('lastReportsKey')
    expect(src).toContain('deriveFacingBetFromSpot')
    expect(src).toContain('没有符合筛选条件的组合')
    expect(src).toContain("sub !== 'plo'")
  })
})
