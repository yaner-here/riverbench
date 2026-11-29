import {
  PROFILE_ACTIONS, PROFILE_STREETS, type ProfileAction, type ProfileLineAction, type ProfileLineMove, type ProfileStreet,
} from './public/decision-profile-types.ts'
import type { StoredReplayStep } from './public/hand-history-types.ts'
import { cards, score } from './public/poker.js'
import { restoreStraddles } from './public/straddles.ts'
import type { ProfileHand } from './storage/interfaces.ts'
import { createReviewTrace, type ReviewTrace } from './decision-profile-review-trace.ts'

const POSITIONS = ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']
const FORMATS = ['Cash', 'MTT', 'Spin & Go', 'Hu SnG']
const CHIP_ACTIONS = ['small-blind', 'big-blind', 'post', 'dead-blind', 'ante', 'straddle', 'call', 'bet', 'raise']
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
  lineActions: ProfileLineAction[]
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

function classifyLineMove(
  move: ProfileAction,
  street: number,
  aggressions: number,
  calls: number,
  callsSinceAggression: number,
  heroChecked: boolean,
  checkedTo: boolean,
  priorInitiative: 'hero' | 'opponent' | null,
): ProfileLineMove {
  if (street === 0) {
    if (move === 'call') {
      if (aggressions === 0) return calls ? 'overlimp' : 'limp'
      return aggressions === 1 ? 'call-open' : 'call-reraise'
    }
    if (move === 'raise' || move === 'bet') {
      if (aggressions === 0) return calls ? 'iso-raise' : 'open-raise'
      if (aggressions === 1) return callsSinceAggression ? 'squeeze' : '3-bet'
      return aggressions === 2 ? '4-bet' : '5-bet-plus'
    }
  } else {
    if (move === 'raise' && heroChecked) return 'check-raise'
    if (move === 'bet' && aggressions === 0) {
      if (priorInitiative === 'hero') return 'c-bet'
      if (priorInitiative === 'opponent') return 'donk'
      if (checkedTo) return 'bet-after-check'
    }
  }
  return move
}

export function extractDecisionSamples(hand: ProfileHand): DecisionSample[] {
  return readDecisionSamples(hand)
}

export function extractProfileHand(hand: ProfileHand) {
  let review: ReviewTrace | undefined
  const samples = readDecisionSamples(hand, (trace) => { review = trace })
  return { samples, review }
}

function readDecisionSamples(hand: ProfileHand, onReview?: (trace: ReviewTrace) => void): DecisionSample[] {
  const bb = Number(hand.stakes.split('/')[1])
  if (!hand.heroNickname || !Number.isFinite(bb) || bb <= 0) return []

  try {
    const replay = JSON.parse(hand.replayJson) as { hole?: string[]; board?: string[]; steps?: StoredReplayStep[] } | null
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
    let callsSinceAggression = 0
    let lastAggressor: string | null = null
    let previousAggressor: string | null = null
    let sawStraddle = false
    let heroStraddled = false
    const actedOnStreet = new Set<string>()
    let checks = 0
    let heroActions = 0
    let heroActedAt = -Infinity
    const lastHero = PROFILE_STREETS.map(() => -1)
    const contributions = new Map<string, number>()
    const folded = new Set<string>()
    const allIn = new Set<string>()
    const samples: DecisionSample[] = []
    const steps = restoreStraddles(replay.steps, hand.rawText)
    const review = onReview ? createReviewTrace(hand, steps, hole, board, bb) : null

    for (const step of steps) {
      if (!step || typeof step.player !== 'string') return []
      const street = PROFILE_STREETS.indexOf(step.street as ProfileStreet)
      if (street < 0) continue
      if (street < currentStreet) return []
      if (street !== currentStreet) {
        review?.nextStreet(currentStreet, street, folded, allIn, actedOnStreet, contributions, streetBet)
        const nextStreetInOrder = street === currentStreet + 1
        currentStreet = street
        streetBet = 0
        lastRaise = 1
        aggressions = 0
        calls = 0
        callsSinceAggression = 0
        previousAggressor = nextStreetInOrder ? lastAggressor : null
        lastAggressor = null
        actedOnStreet.clear()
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
      if (street === 0 && step.type === 'straddle') {
        sawStraddle = true
        heroStraddled ||= step.player === hand.heroNickname
        lastRaise = Math.max(lastRaise, target)
      }
      if (street === 0 && (step.type === 'big-blind' || step.type === 'straddle')) review?.recordOpeningBlind(step.player)
      const action = PROFILE_ACTIONS.indexOf(step.type as typeof PROFILE_ACTIONS[number])
      const reviewMove = review && action >= 0 && review.move({
        street: PROFILE_STREETS[street], player: step.player, action: PROFILE_ACTIONS[action],
        paidBb: action >= 2 ? added : null, raiseToBb: action === 4 && step.to != null ? target : null,
        potBb: pot, allIn: step.allIn || undefined,
      }, street, committed, target, streetBet, folded, allIn, actedOnStreet, contributions)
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
          const opponentCanBeLedInto = previousAggressor && !actedOnStreet.has(previousAggressor) &&
            !folded.has(previousAggressor) && !allIn.has(previousAggressor)
          const priorInitiative = previousAggressor === hand.heroNickname ? 'hero' : opponentCanBeLedInto ? 'opponent' : null
          const move = classifyLineMove(
            PROFILE_ACTIONS[action], street, aggressions, calls, callsSinceAggression,
            lastHero[street] === 1, checks > 0, priorInitiative,
          )
          const bluffProxy = street === 3 && action >= 3 && category === 0 && pot > EPSILON && added / pot >= 1 / 3
          const lineActions: ProfileLineAction[] = [bluffProxy ? `${move}:bluff` : move]
          if (street === 0 && samples.length === 0 && sawStraddle) {
            lineActions.unshift(heroStraddled ? 'straddle' : 'straddled-pot')
          }
          const size = action >= 3 ? sizeBucket(added, pot, step.allIn) : null
          const pressure = !facing ? '无需跟注' : callRatio < 0.34 ? '< ⅓ 池' : callRatio < 0.67 ? '⅓–⅔ 池' : '≥ ⅔ 池'
          const texture = paired ? '有公对' : suits >= 3 ? '三张同花以上' : '无公对 / 至多两张同花'
          if (reviewMove && street > 0) {
            review.decision(street, folded, allowed, size, Math.max(0, streetBet - committed), texture)
          }
          samples.push({
            handId: hand.id,
            street: PROFILE_STREETS[street],
            action, lineActions, allowed, facing, strong,
            size,
            format: hand.format,
            tableSize: hand.playersCount,
            position: hand.heroPos,
            line,
            pressure: !facing ? '无需跟注' : callRatio < 0.34 ? '< ⅓ 池' : callRatio < 0.67 ? '⅓–⅔ 池' : '≥ ⅔ 池',
            texture,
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
      if (action >= 0) actedOnStreet.add(step.player)
      if (action === 2) {
        calls++
        callsSinceAggression++
      }
      if (action >= 3) {
        aggressions++
        callsSinceAggression = 0
        lastAggressor = step.player
      }

      if (step.type === 'refund') {
        review?.pay(step.player, -amount)
        pot = Math.max(0, pot - amount)
        contributions.set(step.player, Math.max(0, committed - amount))
        streetBet = Math.max(0, ...contributions.values())
      } else if (CHIP_ACTIONS.includes(step.type)) {
        const paid = step.type === 'ante' || step.type === 'dead-blind' ? amount : added
        pot += paid
        review?.pay(step.player, paid)
        if (step.type === 'ante') continue
        const nextContribution = step.type === 'dead-blind' ? committed + Math.min(amount, 1) : Math.max(committed, target)
        contributions.set(step.player, nextContribution)
        if (action >= 3 && nextContribution > streetBet) lastRaise = Math.max(lastRaise, nextContribution - streetBet)
        streetBet = Math.max(streetBet, nextContribution)
      }
    }
    if (review) onReview?.(review)
    return samples
  } catch {
    return []
  }
}
