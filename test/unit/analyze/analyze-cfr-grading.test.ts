import { expect, test } from 'bun:test'
import type { HandHistoryRecord } from '../../../app/data/public/hand-history-types.ts'
import { buildHandBrowserCfrSpot, gradeHandWithBrowserCfr } from '../../../app/features/analyze/public/replay/cfr-grading.ts'
import { makeSampleHand } from '../../fixtures/analyze-hand.ts'

test('Browser CFR never peeks at Villain showdown cards and rejects off-tree actions honestly', async () => {
  const showdownHand = makeSampleHand({
    villainPos: 'UTG',
    board: 'Ah9d4c2s7h',
    heroPreflopAction: 'called_rfi',
    aggression: 'Caller',
    potBb: 30,
    gtoResult: 'unsolved',
    gtoScore: 0,
    status: 'unsolved',
    actionsJson: '[]',
    replayJson: JSON.stringify({
      hole: ['As', 'Ks'],
      board: ['Ah', '9d', '4c', '2s', '7h'],
      heroPos: 'BTN',
      villainPos: 'UTG',
      potBb: 30,
      steps: [
        { street: 'preflop', player: 'SB', type: 'small-blind', amount: 0.5 },
        { street: 'preflop', player: 'BB', type: 'big-blind', amount: 1.0 },
        { street: 'preflop', player: 'Villain', type: 'raise', amount: 2.5, to: 2.5 },
        { street: 'preflop', player: 'Hero', type: 'call', amount: 2.5 },
        { street: 'flop', player: 'Villain', type: 'bet', amount: 3.0 },
        { street: 'flop', player: 'Hero', type: 'call', amount: 3.0 },
        { street: 'turn', player: 'Villain', type: 'bet', amount: 8.0 },
        { street: 'turn', player: 'Hero', type: 'call', amount: 8.0 },
        { street: 'river', player: 'Villain', type: 'bet', amount: 12.0 },
        { street: 'river', player: 'Hero', type: 'call', amount: 12.0 },
        { street: 'showdown', player: 'Villain', type: 'show', shownCards: ['7c', '2d'] },
      ],
    }),
    rawText: '',
  })

  const spot = buildHandBrowserCfrSpot(showdownHand, 40)
  expect(spot).not.toBeNull()
  // Villain's revealed 7c2d must NEVER be injected into UTG's range
  expect(spot!.request.oopRange).not.toContain('7c2d')
  expect(spot!.request.oopRange).not.toContain('72o')
  // Start-of-river pot is 0.5+1.0+2.5+2.5+3+3+8+8 = 28.5bb (before Villain's 12bb river bet)
  expect(spot!.request.pot).toBe(28.5)
  expect(spot!.request.facingBetBb).toBe(12)
  expect(spot!.request.displayPotBb).toBe(40.5)
  // Prior committed by Hero/Villain before river = 2.5 + 3.0 + 8.0 = 13.5bb -> remaining stack = 86.5bb
  expect(spot!.request.stack).toBe(86.5)

  // Off-tree action (open fold when facingBetBb === 0) must return null instead of fake 100% bestEntry
  const offTreeHand: HandHistoryRecord = {
    ...showdownHand,
    id: 'h-off-tree',
    replayJson: JSON.stringify({
      hole: ['As', 'Ks'],
      board: ['Ah', '9d', '4c', '2s', '7h'],
      heroPos: 'BTN',
      villainPos: 'UTG',
      potBb: 10,
      steps: [
        { street: 'preflop', player: 'Villain', type: 'raise', amount: 2.5, to: 2.5 },
        { street: 'preflop', player: 'Hero', type: 'call', amount: 2.5 },
        { street: 'river', player: 'Villain', type: 'check' },
        { street: 'river', player: 'Hero', type: 'fold' },
      ],
    }),
  }
  const offTreeGrade = await gradeHandWithBrowserCfr(offTreeHand, { iterations: 30 })
  expect(offTreeGrade).toBeNull()

})
