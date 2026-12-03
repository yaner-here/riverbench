import { expect, test } from 'bun:test'
import { analyzeStreetActions, getUnusedDeckCards, pickRandomNextBoardCard, simulatePostflopStreet } from '../../../app/data/public/hand-progression.ts'

test('keeps the decision open when a player tries to check facing a postflop bet', () => {
  const line = simulatePostflopStreet('B50-X-C', ['BB', 'BTN'], 10)
  expect(line).toMatchObject({
    normalized: 'B50', closed: false, reason: null, actorPos: 'BTN', facingBetBb: 5,
    potBb: 15, committed: { BB: 5, BTN: 0 },
  })
  expect(simulatePostflopStreet('B50-C', ['BB', 'BTN'], 10)).toMatchObject({ closed: true, reason: 'call', potBb: 20 })
})

test.each([
  ['empty street', '', '', false, null],
  ['one check', 'X', 'X', false, null],
  ['two checks', 'X-X', 'X-X', false, 'check_check'],
  ['repeated checks after closure', 'X-X-X-X-X-X-X-X-X-X-X-X-X', 'X-X', false, 'check_check'],
  ['unanswered bet', 'X-B33', 'X-B33', true, null],
  ['bet and call', 'X-B33-C', 'X-B33-C', true, 'call'],
  ['actions after a call', 'X-B33-C-X-B75', 'X-B33-C', true, 'call'],
  ['raise and call', 'B75-R225-C', 'B75-R225-C', true, 'call'],
  ['all-in raise and call', 'RAI-C', 'RAI-C', true, 'call'],
  ['actions after an all-in call', 'X-AI-C-X', 'X-AI-C', true, 'call'],
  ['fold with nothing to call', 'F', '', false, null],
  ['fold facing a bet', 'B33-F', 'B33-F', true, 'fold'],
  ['actions after a fold', 'X-B33-F-C-X', 'X-B33-F', true, 'fold'],
] as const)('postflop closure handles %s', (_scenario, input, normalized, hasAggression, reason) => {
  expect(analyzeStreetActions(input)).toEqual({
    tokens: normalized ? normalized.split('-') : [],
    normalized,
    closed: reason !== null,
    reason,
    hasAggression,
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
