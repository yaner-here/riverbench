import { expect, test } from 'bun:test'
import { studyFoldSettlement } from '../../../app/features/study/public/spot/fold-settlement.ts'
import { simulateHandProgression } from '../../../app/data/public/hand-progression.ts'

const query = { gametype: 'Cash6mGeneral_6mNL100R100', depth: 100, board: 'Tc9cJc7s4h',
  preflopActions: 'C-C-C-R2.5-C-F-C-C-F', flopActions: 'B33-F-R19-C-F', turnActions: 'X-B33-C' }

test('a river fold returns the unmatched shove and awards the pot after capped rake', () => {
  const state = simulateHandProgression({ ...query, riverActions: 'X-B33-RAI-F' })
  const payout = studyFoldSettlement(state)!
  expect(payout).toEqual({ winner: 'HJ', returnedBb: 31.1, contestedBb: 148.8, rakeBb: 2, awardBb: 146.8, winnerStackBb: 177.9 })
  expect(state.remainingBySeat.HJ).toBe(0)
  const otherStacks = Object.entries(state.remainingBySeat).reduce((sum, [seat, bb]) => sum + (seat === payout.winner ? 0 : bb), 0)
  expect(otherStacks + payout.winnerStackBb + payout.rakeBb).toBeCloseTo(600, 8)
  for (const riverActions of ['X-B33-RAI', 'X-B33-RAI-C', 'X-X']) {
    expect(studyFoldSettlement(simulateHandProgression({ ...query, riverActions }))).toBeUndefined()
  }
})

test('a preflop walk returns the unmatched blind and charges no rake', () => {
  const state = simulateHandProgression({ gametype: query.gametype, depth: 100, preflopActions: 'F-F-F-F-F' })
  expect(studyFoldSettlement(state)).toEqual({ winner: 'BB', returnedBb: 0.5, contestedBb: 1,
    rakeBb: 0, awardBb: 1, winnerStackBb: 100.5 })
})
