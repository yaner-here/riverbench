import { deck, parseRange } from '../../data/public/poker.js'
import type { FullTreeAlgorithm, FullTreeDeck, FullTreePlan } from '../../data/public/full-tree.ts'
import type { GtoSpotQuery } from '../../data/public/gto-library-types.ts'
import { derivePreflopRangeForSeat, parseBoardCards, simulateHandProgression } from '../../data/public/hand-progression.ts'
import { createInitialForcedSeats, emitProfileGtoModel, getProfileSpec } from '../../../scripts/gto/profile-specs.ts'

const CHIPS_PER_BB = 100
const CHECKDOWN = { maxRaises: 0, bets: [], raises: [] }

export function prepareFullTreePlan(query: GtoSpotQuery, algorithm: FullTreeAlgorithm, deckMode: FullTreeDeck): FullTreePlan {
  const profile = getProfileSpec(query.gametype)
  const depthBb = Number(query.depth)
  if (!profile.depthsBb.includes(depthBb)) throw new Error('该筹码深度不在当前牌桌的原生求解配置中。')

  const rawBoard = (query.board ?? '').replace(/\s+/g, '')
  const board = parseBoardCards(rawBoard).map((card) => card.code)
  if (![0, 3, 4, 5].includes(board.length) || rawBoard.length !== board.length * 2) {
    throw new Error('公共牌无效。')
  }
  const position = simulateHandProgression({ ...query, depth: depthBb, board: board.join(''), playersCount: profile.seats.length })
  const street = board.length === 0 ? 0 : board.length - 2
  const actor = position.actorPos === null ? -1 : profile.seats.indexOf(position.actorPos)
  if (actor < 0 || (street ? position.street === 'preflop' : position.preflop.closed)) {
    throw new Error('当前行动路径没有可验证的待决策节点。')
  }

  const forced = createInitialForcedSeats(profile, depthBb, CHIPS_PER_BB)
  const steps: string[] = []
  const addAction = (pos: string, kind: string, committedBb: number) => {
    const seat = profile.seats.indexOf(pos)
    const aggressive = kind === 'bet' || kind === 'raise' || kind === 'allin'
    steps.push(`act ${seat} ${aggressive ? `raise:${Math.round(committedBb * CHIPS_PER_BB)}` : kind}`)
  }
  for (const step of position.preflop.steps) addAction(step.pos, step.kind, step.committedAfter)
  const postflop = ['flop', 'turn', 'river'] as const
  for (const [index, name] of postflop.entries()) {
    if (index >= street) break
    const cards = index === 0 ? board.slice(0, 3) : board.slice(index + 2, index + 3)
    steps.push(`${name} ${cards.join(' ')}`)
    for (const step of position[name].steps) addAction(step.pos, step.kind, step.committedAfterBb)
  }

  // Stable across algorithms. Choose compatible representatives before restricting the runout deck.
  let seed = 2166136261
  for (const ch of `${query.gametype}|${query.depth}|${board.join('')}|${steps.join(' ')}`) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619)
  const random = () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296
  }
  const free = new Set(deck.filter((card) => !board.includes(card)))
  const holeCards = profile.variant === 'plo5' ? 5 : profile.variant === 'plo4' ? 4 : 2
  const survive = new Set(position.currentActivePositions)
  const seats = forced.seats.map((state) => ({ ...state, hands: [] as { cards: string[]; weight: number }[] }))
  const candidates = profile.seats.map((pos) => holeCards === 2
    ? parseRange(derivePreflopRangeForSeat(position.preflop, pos)).map(({ a, b, w }) => ({ cards: [deck[a]!, deck[b]!], weight: w }))
    : [])
  const addHand = (seat: number, allowAny: boolean) => {
    if (free.size < holeCards + (5 - board.length)) return false
    const legal = candidates[seat]!.filter(({ cards }) => cards.every((card) => free.has(card)))
    let hand: { cards: string[]; weight: number }
    if (legal.length) {
      let draw = random() * legal.reduce((total, candidate) => total + candidate.weight, 0)
      hand = legal.find((candidate) => (draw -= candidate.weight) < 0) ?? legal.at(-1)!
    } else {
      if (!allowAny && holeCards === 2) return false
      const pool = [...free]
      const cards = Array.from({ length: holeCards }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]!)
      hand = { cards, weight: 1 }
    }
    seats[seat]!.hands.push(hand)
    for (const card of hand.cards) free.delete(card)
    return true
  }
  const order = Array.from({ length: seats.length }, (_, i) => (actor + i) % seats.length)
  for (const seat of order) if (!addHand(seat, true)) throw new Error('全树求解超出模型预算：无法构造兼容的代表底牌。')
  const widePreflop = street === 0 && survive.size >= 5
  const representativeRounds = street >= 2 ? 4 : widePreflop ? 1 : 2
  for (let round = 1; round < representativeRounds; round++) {
    for (const seat of order) {
      if (street === 0 && survive.size >= 4 && seat !== actor) continue
      if (survive.has(profile.seats[seat]!)) addHand(seat, false)
    }
  }
  const runouts = [...free]
  const restricted = deckMode === 'bounded' && street <= 1
  const future = restricted ? Array.from({ length: 5 }, () => runouts.splice(Math.floor(random() * runouts.length), 1)[0]).filter((card): card is string => !!card) : []

  const model = emitProfileGtoModel({
    profileId: profile.id, depthBb, chipsPerBb: CHIPS_PER_BB, seats, algorithm, threads: 1,
    iterations: widePreflop ? 64 : 120, maxNodes: 175_000, maxWork: 90_000_000, maxDepth: 128, maxJointHands: 25_000,
    // Study uses bounded sizing menus. All branches of these menus are enumerated.
    streetOverrides: {
      0: { maxRaises: position.preflop.raisesCount + 1, raises: [
        position.preflop.raisesCount === 0 ? { kind: 'bb', bb: profile.openSizeBb } : { kind: 'pot', fraction: 0.75 },
      ] },
      1: street === 1 ? { maxRaises: 1, bets: [{ kind: 'pot', fraction: 0.5 }], raises: [{ kind: 'pot', fraction: 0.75 }] } : CHECKDOWN,
      2: street === 2 ? { maxRaises: 1, bets: [{ kind: 'pot', fraction: 0.66 }], raises: [{ kind: 'pot', fraction: 0.75 }] } : CHECKDOWN,
      3: street === 3 ? { maxRaises: 1, bets: [{ kind: 'pot', fraction: 0.66 }], raises: [{ kind: 'pot', fraction: 0.75 }] } : CHECKDOWN,
    },
  })
  const trace = [profile.buttonIndex, profile.smallBlindIndex, profile.bigBlindIndex,
    Math.round(profile.smallBlindBb * CHIPS_PER_BB), Math.round(profile.bigBlindBb * CHIPS_PER_BB),
    street, actor, steps.length, ...steps, future.length, ...future].join(' ')
  return {
    algorithm, variant: profile.variant, actorPos: profile.seats[actor]!, villainPos: position.villainPos,
    potType: position.potType, deck: future, combinationsBySeat: Object.fromEntries(profile.seats.map((pos, i) => [pos, seats[i]!.hands.length])),
    model, trace,
  }
}
