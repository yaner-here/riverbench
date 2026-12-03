import { showdownEquity } from '../../../../data/public/poker.js'
import { BIG_BLIND, sparringOptions, sparringPot, type SparringAction, type SparringHand } from './sparring-hand.ts'

export const OPPONENT_STYLES = {
  balanced: { label: '均衡', fold: 0.42, aggression: 0.52, sizing: 0.55 },
  tight: { label: '偏紧', fold: 0.70, aggression: 0.35, sizing: 0.50 },
  aggressive: { label: '激进', fold: 0.28, aggression: 0.92, sizing: 0.75 },
} as const

export type OpponentStyle = keyof typeof OPPONENT_STYLES

export function chooseSparringAction(hand: SparringHand, style: OpponentStyle, random = Math.random): SparringAction | null {
  const options = sparringOptions(hand)
  if (!options || hand.actor === null) return null

  const player = hand.seats[hand.actor]
  const opponents = hand.seats.filter((seat) => seat !== player && !seat.folded)
  const pot = sparringPot(hand)
  // Estimate equity against unseen hands using only information available to this seat.
  const { equity } = showdownEquity({
    hero: player.hole.join(''),
    board: hand.board.join(''),
    opponents: opponents.map(() => null),
    samples: 160,
  })
  const profile = OPPONENT_STYLES[style]
  const strength = equity * (opponents.length + 1)
  const price = options.call / (pot + options.call)
  const pressure = Math.min(1, options.call / player.stack)
  const fold = options.call
    ? Math.max(0.01, profile.fold + 2 * (price - equity) + (1 - strength) * 0.5 + pressure * 0.45)
    : 0
  const passive = options.call
    ? Math.max(0.10, 0.38 + 0.45 * strength - 0.85 * price)
    : 0.86
  const aggression = options.wager
    ? profile.aggression * Math.max(0.08, 0.12 + 0.78 * (strength - 0.65) - price - pressure * 0.28) /
      (1 + (opponents.length - 1) * 0.18)
    : 0
  const choice = random() * (fold + passive + aggression)
  if (choice < fold) return { kind: 'fold' }
  if (choice < fold + passive || !options.wager) return { kind: options.call ? 'call' : 'check' }

  const { min, max } = options.wager
  const amount = hand.street === 'preflop'
    ? Math.max(BIG_BLIND * 2.5, hand.bet * 2.4)
    : hand.bet + (pot + options.call) * profile.sizing
  return { kind: 'wager', to: Math.min(max, Math.max(min, Math.round(amount / 10) * 10)) }
}
