import { cashStudyRake } from '../../../../data/public/cash-study-rake.ts'
import type { HandProgressionState } from '../../../../data/public/hand-progression.ts'

/** Derive the terminal payout without changing the betting state used for replay. */
export function studyFoldSettlement(hand: HandProgressionState) {
  const reason = hand.street === 'preflop' ? hand.preflop.closeReason : hand[hand.street].reason
  if (reason !== 'fold' || hand.currentActivePositions.length !== 1) return
  const winner = hand.currentActivePositions[0]!
  const bets = hand.currentStreetCommittedBySeat
  const toChips = (bb: number) => Math.round(bb * 100)
  // Folded seats still match bets up to the amount they put in this street.
  const matched = Math.max(0, ...Object.entries(bets).filter(([seat]) => seat !== winner)
    .map(([, bb]) => toChips(bb)))
  const returned = Math.max(0, toChips(bets[winner] ?? 0) - matched)
  const contested = toChips(hand.currentPotBb) - returned
  const schedule = cashStudyRake(hand.gametype)
  const rake = schedule && (!schedule.noFlopNoDrop || hand.street !== 'preflop')
    ? Math.min(toChips(schedule.capBb), Math.floor(contested * Math.round(schedule.fraction * 1e9) / 1e9)) : 0
  const award = contested - rake
  return {
    winner, returnedBb: returned / 100, contestedBb: contested / 100, rakeBb: rake / 100,
    awardBb: award / 100, winnerStackBb: (toChips(hand.remainingBySeat[winner]!) + award + returned) / 100,
  }
}
