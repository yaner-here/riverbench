import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_OFFLINE_SPOT,
  analyzeStreetActions,
  buildActionRailNodes,
  getCurrentStreetStatus,
  getUnusedDeckCards,
  normalizeClosedStreetActions,
  parseStudySearchParams,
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
    expect(src).toContain('等待发出转牌 · 选择上方/下方转牌')
    expect(src).toContain('等待发出河牌 · 选择上方/下方河牌')
    expect(src).toContain('本手已在翻牌圈弃牌结束')
    expect(src).toContain('过牌至下一街')
    expect(src).toContain('跟注进入转牌')
    expect(src).not.toMatch(/historySpot\s*=\s*3\b/)
    expect(src).not.toMatch(/historySpot\s*=\s*6\b/)
  })
})
