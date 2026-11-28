import {
  PROFILE_ACTIONS, PROFILE_STREETS, type ProfileStreet,
} from '../actions/analyze/public/decision-profile-types.ts'
import { cards, score } from './public/poker.js'
import type { ProfileHand } from './storage/interfaces.ts'

interface Step {
  street: string
  type: string
  player: string
  amount?: number | null
  to?: number | null
  allIn?: boolean
}

const POSITIONS = ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']
const FORMATS = ['Cash', 'MTT', 'Spin & Go', 'Hu SnG']
const CHIP_ACTIONS = ['small-blind', 'big-blind', 'post', 'dead-blind', 'ante', 'call', 'bet', 'raise']
const EPSILON = 1e-6
const CATEGORY_DIVISOR = 15 ** 5

export const PUBLIC_FEATURES = [
  ...PROFILE_STREETS.map((key) => 'street_' + key),
  ...POSITIONS.map((key) => 'position_' + key),
  ...FORMATS.map((key) => 'format_' + key),
  'table_size', 'remaining_players', 'pot_log', 'call_to_pot', 'facing', 'can_raise',
  'street_aggressions', 'street_checks', 'street_calls', 'hero_actions_this_street',
  ...PROFILE_STREETS.flatMap((street) => ['none', ...PROFILE_ACTIONS].map((action) => street + '_last_hero_' + action)),
  'board_high', 'board_paired', 'board_suit_count', 'board_connected', 'board_category',
]

export const PRIVATE_FEATURES = [
  'hole_high', 'hole_low', 'hole_pair', 'hole_suited', 'hole_gap', 'made_category', 'made_primary_rank',
  'flush_suit_count', 'ranks_in_straight_window', 'strong_structure',
]

export interface DecisionSample {
  handId: string
  street: ProfileStreet
  action: number
  allowed: number[]
  publicFeatures: number[]
  privateFeatures: number[]
  facing: boolean
  size: number | null
  format: string
  tableSize: number
  position: string
  line: string
  pressure: string
  texture: string
  opponents: number
  strong: boolean
}

const rank = (card: number) => 14 - (card >> 2)

function suitCount(ids: number[]): number {
  const counts = [0, 0, 0, 0]
  for (const id of ids) counts[id % 4]++
  return Math.max(...counts)
}

function straightWindow(ids: number[]): number {
  const ranks = new Set(ids.map(rank))
  if (ranks.has(14)) ranks.add(1)
  let best = 0
  for (let low = 1; low <= 10; low++) {
    let count = 0
    for (let value = low; value < low + 5; value++) if (ranks.has(value)) count++
    best = Math.max(best, count)
  }
  return best
}

function sizeBucket(paid: number, pot: number, allIn?: boolean): number | null {
  if (allIn) return 4
  if (pot <= EPSILON || paid <= EPSILON) return null
  const ratio = paid / pot
  if (ratio < 1 / 3) return 0
  if (ratio < 0.75) return 1
  return ratio < 1 ? 2 : 3
}

export function extractDecisionSamples(hand: ProfileHand): DecisionSample[] {
  const bb = Number(hand.stakes.split('/')[1])
  if (!hand.heroNickname || !Number.isFinite(bb) || bb <= 0) return []

  try {
    const replay = JSON.parse(hand.replayJson) as { hole?: string[]; board?: string[]; steps?: Step[] } | null
    if (!Array.isArray(replay?.steps)) return []
    const hole = cards(replay.hole?.length ? replay.hole.join(' ') : hand.holeCards)
    const board = cards(replay.board?.length ? replay.board.join(' ') : hand.board)
    if (hole.length !== 2 || !hole.every((id) => id !== undefined) || !board.every((id) => id !== undefined) ||
        new Set([...hole, ...board]).size !== hole.length + board.length) return []
    const high = Math.max(...hole.map(rank))
    const low = Math.min(...hole.map(rank))
    const holeFeatures = [high / 14, low / 14, Number(high === low), Number(hole[0] % 4 === hole[1] % 4), (high - low) / 12]
    const positionFeatures = POSITIONS.map((position) => Number(hand.heroPos === position))
    const formatFeatures = FORMATS.map((format) => Number(hand.format === format))

    let pot = 0
    let currentStreet = -1
    let streetBet = 0
    let lastRaise = 1
    let aggressions = 0
    let calls = 0
    let checks = 0
    let heroActions = 0
    let heroActedAt = -Infinity
    const lastHero = PROFILE_STREETS.map(() => -1)
    const contributions = new Map<string, number>()
    const folded = new Set<string>()
    const allIn = new Set<string>()
    const samples: DecisionSample[] = []

    for (const step of replay.steps) {
      if (!step || typeof step.player !== 'string') return []
      const street = PROFILE_STREETS.indexOf(step.street as ProfileStreet)
      if (street < 0) continue
      if (street < currentStreet) return []
      if (street !== currentStreet) {
        currentStreet = street
        streetBet = 0
        lastRaise = 1
        aggressions = 0
        calls = 0
        checks = 0
        heroActions = 0
        heroActedAt = -Infinity
        contributions.clear()
      }

      const committed = contributions.get(step.player) ?? 0
      const amount = Number(step.amount ?? 0) / bb
      const target = step.to == null ? committed + amount : Number(step.to) / bb
      if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(target)) return []
      const added = Math.max(0, target - committed)
      const action = PROFILE_ACTIONS.indexOf(step.type as typeof PROFILE_ACTIONS[number])
      if (action >= 0 && step.player === hand.heroNickname && !folded.has(step.player) && !allIn.has(step.player)) {
        const visible = street === 0 ? [] : board.slice(0, street + 2)
        const complete = street === 0 || visible.length === street + 2
        const facing = streetBet - committed > EPSILON
        const remaining = Math.max(2, hand.playersCount - folded.size)
        const canRaise = remaining - allIn.size > 1 && streetBet - heroActedAt >= lastRaise - EPSILON
        const allowed = [
          Number(facing), Number(!facing), Number(facing),
          Number(!facing && streetBet <= EPSILON && canRaise), Number(streetBet > EPSILON && canRaise),
        ]
        if (complete && allowed[action]) {
          const boardHigh = Math.max(0, ...visible.map(rank))
          const paired = new Set(visible.map(rank)).size < visible.length
          const suits = suitCount(visible)
          const boardCategory = Math.floor(score(visible) / CATEGORY_DIVISOR)
          const known = [...hole, ...visible]
          const made = street === 0 ? 0 : score(known)
          const category = Math.floor(made / CATEGORY_DIVISOR)
          const primary = Math.floor(made / 15 ** 4) % 15
          const strong = category > boardCategory && (category >= 2 || (category === 1 && primary >= boardHigh))
          const callRatio = pot > EPSILON ? Math.max(0, streetBet - committed) / pot : 0
          const line = lastHero.slice(0, street + 1).map((key) => key < 0 ? '—' : ['F', 'X', 'C', 'B', 'R'][key]).join(' / ')
          samples.push({
            handId: hand.id,
            street: PROFILE_STREETS[street],
            action, allowed, facing, strong,
            size: action >= 3 ? sizeBucket(added, pot, step.allIn) : null,
            format: hand.format,
            tableSize: hand.playersCount,
            position: hand.heroPos,
            line,
            pressure: !facing ? '无需跟注' : callRatio < 0.34 ? '< ⅓ 池' : callRatio < 0.67 ? '⅓–⅔ 池' : '≥ ⅔ 池',
            texture: paired ? '有公对' : suits >= 3 ? '三张同花以上' : '无公对 / 至多两张同花',
            opponents: remaining - 1,
            publicFeatures: [
              ...PROFILE_STREETS.map((_, index) => Number(index === street)),
              ...positionFeatures, ...formatFeatures,
              Math.min(1, hand.playersCount / 10), Math.min(1, remaining / 10),
              Math.min(1, Math.log1p(pot) / 8), Math.min(2, callRatio), Number(facing), Number(canRaise),
              ...[aggressions, checks, calls, heroActions].map((count) => Math.min(1, count / 5)),
              ...lastHero.flatMap((key) => Array.from({ length: 6 }, (_, index) => Number(index === key + 1))),
              boardHigh / 14, Number(paired), suits / 5, straightWindow(visible) / 5, boardCategory / 8,
            ],
            privateFeatures: [
              ...holeFeatures, category / 8, primary / 14, suitCount(known) / 5, straightWindow(known) / 5, Number(strong),
            ],
          })
        }
        heroActions++
        lastHero[street] = action
        heroActedAt = action >= 3 ? target : streetBet
      }

      if (step.type === 'fold') folded.add(step.player)
      if (step.allIn) allIn.add(step.player)
      if (action === 1) checks++
      if (action === 2) calls++
      if (action >= 3) aggressions++

      if (step.type === 'refund') {
        pot = Math.max(0, pot - amount)
        contributions.set(step.player, Math.max(0, committed - amount))
        streetBet = Math.max(0, ...contributions.values())
      } else if (CHIP_ACTIONS.includes(step.type)) {
        pot += step.type === 'ante' || step.type === 'dead-blind' ? amount : added
        if (step.type === 'ante') continue
        const nextContribution = step.type === 'dead-blind' ? committed + Math.min(amount, 1) : Math.max(committed, target)
        contributions.set(step.player, nextContribution)
        if (action >= 3 && nextContribution > streetBet) lastRaise = Math.max(lastRaise, nextContribution - streetBet)
        streetBet = Math.max(streetBet, nextContribution)
      }
    }
    return samples
  } catch {
    return []
  }
}
