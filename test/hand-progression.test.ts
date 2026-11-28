import { expect, test } from 'bun:test'
import { analyzeStreetActions, getUnusedDeckCards, pickRandomNextBoardCard, simulatePostflopStreet } from '../app/data/public/hand-progression.ts'

test('keeps the decision open when a player tries to check facing a postflop bet', () => {
  const line = simulatePostflopStreet('B50-X-C', ['BB', 'BTN'], 10)
  expect(line).toMatchObject({
    normalized: 'B50', closed: false, reason: null, actorPos: 'BTN', facingBetBb: 5,
    potBb: 15, committed: { BB: 5, BTN: 0 },
  })
  expect(simulatePostflopStreet('B50-C', ['BB', 'BTN'], 10)).toMatchObject({ closed: true, reason: 'call', potBb: 20 })
})

test('analyzeStreetActions enforces NLHE heads-up postflop street closure', () => {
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
  expect(analyzeStreetActions('X-X-X-X-X-X-X-X-X-X-X-X-X').normalized).toBe('X-X')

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
  expect(analyzeStreetActions('X-B33-C-X-B75').normalized).toBe('X-B33-C')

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
