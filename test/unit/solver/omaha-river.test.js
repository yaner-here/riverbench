import { expect, test } from 'bun:test'

import { scoreOmahaRiver } from '../../support/score-omaha.js'
import { cards, score } from '../../../app/data/public/poker.js'
import { solveOmahaRiver } from '../../../app/data/reference/river.js'

const model = {
  board: 'As Ks Qs Js Ts', oop: '2c3d4h5c', ip: 'AhAdKhKd',
  pot: 12, stack: 80, minBet: 1, betSizes: [], raiseSizes: [], maxRaises: 0, iterations: 20,
}

const rankOnBoard = (hole, board) => scoreOmahaRiver(cards(hole), cards(board))

test('a board royal flush cannot play and one suited hole card cannot make a flush', () => {
  expect(rankOnBoard('2c3d4h5c', model.board)).toBe(score(cards('5c4hAsKsQs')))
  expect(rankOnBoard('AhAdKhKd', model.board)).toBe(score(cards('AhKhQsJsTs')))
  const board = 'As Ks 8s 6d 2c'
  expect(rankOnBoard('QsJd5h4c', board)).toBeLessThan(rankOnBoard('Ts9s7h3c', board))
  expect(rankOnBoard('QsJd5h4c', board)).toBe(score(cards('QsJdAsKs8s')))
})

test('the fifth hole card participates in the optimal two-card selection', () => {
  const board = 'As Ks 8s 6d 2c'
  expect(rankOnBoard('Qs7h5d4cJs', board)).toBe(score(cards('QsJsAsKs8s')))
  expect(rankOnBoard('Qs7h5d4cJs', board)).toBeGreaterThan(rankOnBoard('Qs7h5d4c', board))
  const oop = 'Qs7h5d4cJs', ip = 'Ts9s7c3c2d'
  expect(rankOnBoard('Qs7h5d4c', board)).toBeLessThan(rankOnBoard(ip, board))
  const solved = solveOmahaRiver({ ...model, board, oop, ip }, 'plo5')
  expect(solved.oopValue).toBe(6)
  expect(solved.nodes[0].hands[0]).toMatchObject({ equity: 1, ev: [6] })
})

test('PLO4 exact checkdown EV and NashConv exclude every overlapping private deal', () => {
  const result = solveOmahaRiver({
    ...model,
    // The first OOP hand beats the first IP hand; IP's second hand makes a flush.
    // OOP's second hand overlaps both IP hands. The last has a board card.
    oop: 'AhAdKhKd:0.5 2c9s7d6d As3c4c5d',
    ip: '2c3d4h5c 9s8s7h6h:0.5',
  }, 'plo4')
  expect(result.matchups).toBe(2)
  // The winning and losing pairings have a 2:1 relative weight.
  expect(result.oopValue).toBeCloseTo(2, 12)
  expect(result.nashConv).toBeCloseTo(0, 12)
  expect(result.nodes[0].hands.map(h => h.combo)).toEqual(['AhAdKhKd'])
  expect(result.nodes[0].hands[0].equity).toBeCloseTo(2 / 3, 12)
})

test('PLO5 distinguishes a five-card range, tracks locks and reports a tied showdown', () => {
  const tie = solveOmahaRiver({
    ...model, board: 'As Kd Qh 7c 2d',
    oop: 'JcTc9s8s6d', ip: 'JdTd5s4s3d', iterations: 20_000,
    locks: [{ node: 'r', combo: '6d8s9sTcJc', frequencies: [1] }],
  }, 'plo5')
  expect(tie.variant).toBe('plo5')
  expect(tie.matchups).toBe(1)
  expect(tie.oopValue).toBe(0)
  expect(tie.nashConv).toBe(0)
  expect(tie.nodes[0].hands[0]).toMatchObject({ equity: 0.5, ev: [0], locked: true })
  expect(() => solveOmahaRiver(model, 'plo5')).toThrow('5 张底牌')
  expect(() => solveOmahaRiver({ ...model, oop: '2c3d4h5c 5c4h3d2c' }, 'plo4')).toThrow('重复')
  expect(() => solveOmahaRiver({ ...model, oop: '2c3d4h5c:0' }, 'plo4')).toThrow('权重')
  expect(() => solveOmahaRiver({ ...model, oop: '2cAh4h5c' }, 'plo4')).toThrow('可同时发出')
})

test('Pot-Limit filters illegal opening bets, undersized raises and raises above the pot after calling', () => {
  const result = solveOmahaRiver({
    ...model, betSizes: [0.5, 6, 12, 15], raiseSizes: [11, 12, 30, 31, 80], maxRaises: 1,
  }, 'plo4')
  const root = result.nodes.find(node => node.id === result.root)
  expect(root.actions.map(a => a.key)).toEqual(['check', 'bet:6', 'bet:12'])
  const facingSix = result.nodes.find(node => node.id === root.actions[1].child)
  expect(facingSix.actions.map(a => a.key)).toEqual(['fold', 'call', 'raise:12', 'raise:30'])
  expect(facingSix.actions.find(a => a.key === 'raise:30').amount).toBe(30)
  const facingFullPot = result.nodes.find(node => node.id === root.actions[2].child)
  expect(facingFullPot.actions.map(a => a.key)).toEqual(['fold', 'call', 'raise:30', 'raise:31'])
  expect(Number.isFinite(result.nashConv)).toBe(true)
})

test('a short effective-stack all-in can be legal below the minimum raise', () => {
  const result = solveOmahaRiver({ ...model, stack: 9, betSizes: [6], raiseSizes: [9], maxRaises: 1 }, 'plo4')
  const afterBet = result.nodes.find(node => node.id === 'r.1')
  expect(afterBet.actions.map(a => a.key)).toEqual(['fold', 'call', 'raise:9'])
  const afterRaise = result.nodes.find(node => node.id === afterBet.actions[2].child)
  expect(afterRaise.actions.map(a => a.key)).toEqual(['fold', 'call'])
})

test('re-raising the pot accounts for both previous commitments', () => {
  const result = solveOmahaRiver({
    ...model, stack: 120, betSizes: [6], raiseSizes: [30, 102, 103], maxRaises: 2,
  }, 'plo4')
  const afterRaise = result.nodes.find(node => node.id === 'r.1.2')
  expect(afterRaise.invested).toEqual([6, 30])
  // 24 to call makes the pot 12 + 6 + 30 + 24 = 72. The total target is 30 + 72.
  expect(afterRaise.actions.map(a => [a.key, a.amount])).toEqual([
    ['fold', 0], ['call', 24], ['raise:102', 96],
  ])
})
