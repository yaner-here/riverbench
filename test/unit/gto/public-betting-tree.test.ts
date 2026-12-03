import { expect, test } from 'bun:test'
import { legalPostflopLegacyLabel } from '../../../scripts/gto/legacy-actions.ts'
import { buildPublicBettingTree, getProfileSpec } from '../../../app/data/gto/profile-specs.ts'

test('buildPublicBettingTree distinguishes OOP vs IP bets, bet vs raise sizes, maxRaises, and Pot-Limit caps', () => {
  // 1. Simple Cash flop: OOP has oopBets=[] (must check), IP has 33% & 75% c-bets, maxRaises=2
  const simpleSpec = getProfileSpec('Cash6mSimple_6mNL50R50')
  const flopSeats = simpleSpec.seats.map((_, idx) => ({
    stack: idx === 3 || idx === 5 ? 9750 : 10000,
    committed: idx === 3 || idx === 5 ? 250 : idx === 4 ? 50 : 0,
    streetCommitted: 0,
    deadCommitted: 0,
    folded: idx !== 3 && idx !== 5,
    lastActedBet: null,
  }))
  const simpleFlop = buildPublicBettingTree({
    profileId: 'Cash6mSimple_6mNL50R50',
    depthBb: 100,
    startingStreet: 1,
    singleStreetOnly: true,
    initialSeats: flopSeats,
    firstToAct: 5, // BB (OOP)
  })
  const root = simpleFlop[0]!
  expect(root.actorPos).toBe('BB')
  expect(root.isInPosition).toBe(false)
  expect(root.actions.map((a) => a.label)).toEqual(['check']) // No OOP donk bet!

  const ipNode = simpleFlop[root.actions[0]!.childId]!
  expect(ipNode.actorPos).toBe('BTN')
  expect(ipNode.isInPosition).toBe(true)
  expect(ipNode.actions.map((a) => a.kind)).toEqual(['check', 'bet', 'bet'])

  const oopVsBet = simpleFlop[ipNode.actions[1]!.childId]!
  expect(oopVsBet.actions.map((a) => a.kind)).toEqual(['fold', 'call', 'raise', 'raise'])

  // Verify maxRaises=2 stops 4-betting on the flop (Bet -> Raise #1 -> Re-raise #2 -> Fold/Call only)
  const ipVsXr = simpleFlop[oopVsBet.actions[2]!.childId]!
  expect(ipVsXr.usedRaises).toBe(1)
  const oopVs3Bet = simpleFlop[ipVsXr.actions[2]!.childId]!
  expect(oopVs3Bet.usedRaises).toBe(2)
  expect(oopVs3Bet.actions.map((a) => a.kind)).toEqual(['fold', 'call'])

  // 2. PLO4 SingleSize flop: max bet is 75% pot (<= 100% Pot-Limit), raise is 100% pot
  const ploFlop = buildPublicBettingTree({
    profileId: 'PLO4Cash6m500zSimpleAI',
    depthBb: 100,
    startingStreet: 1,
    singleStreetOnly: true,
    initialSeats: flopSeats,
    firstToAct: 5,
  })
  expect(ploFlop[0]!.actions.every((a) => a.targetChips <= ploFlop[0]!.potChips)).toBe(true)
})

test('legacy B33 labels allow a rounded 33 percent contribution', () => {
  expect(legalPostflopLegacyLabel('raise:181', 'B33', 550, 0, 9750, 100)).toBe(true)
})
