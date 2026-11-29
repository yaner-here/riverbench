import { deck, handClass, parseRange } from '../../data/public/poker.js'
import type { FullTreeAlgorithm, FullTreePlan } from '../../data/public/full-tree.ts'
import { DEFAULT_NASH_CONV_TARGET_BB } from '../../data/public/wasm-solver.ts'
import type { GtoSpotQuery } from '../../data/public/gto-library-types.ts'
import { derivePreflopRangeForSeat, estimateStudyPreflopRangeForSeat, parseBoardCards, RANKS_DESC, simulateHandProgression, SUITS } from '../../data/public/hand-progression.ts'
import { createInitialForcedSeats, emitProfileGtoModel, getProfileSpec } from '../../data/gto/profile-specs.ts'

const CHIPS_PER_BB = 100
const CHECKDOWN = { maxRaises: 0, bets: [], raises: [] }
const EARLY_STREET_RUNOUT_SAMPLES = 32
const MAX_VARIABLE_OPPONENTS = 5
const RANGE_SAMPLE_ATTEMPTS = 64

type Hand = { cards: string[]; weight: number }

function pickHand(hands: readonly Hand[], random: () => number): Hand {
  let draw = random() * hands.reduce((total, hand) => total + hand.weight, 0)
  return hands.find((hand) => (draw -= hand.weight) < 0) ?? hands.at(-1)!
}

function boundedHoldemHands(
  actor: number,
  ranges: Hand[][],
  activeOpponents: number[],
  random: () => number,
  board: readonly string[],
) {
  const available = new Set(deck.filter((card) => !board.includes(card)))
  const flop = board.length === 3
  const heroClasses = new Map<string, Hand[]>()
  for (const hand of ranges[actor]!) {
    if (hand.cards.some((card) => !available.has(card))) continue
    const label = handClass(deck.indexOf(hand.cards[0]!), deck.indexOf(hand.cards[1]!))
    const group = heroClasses.get(label)
    if (group) group.push(hand)
    else heroClasses.set(label, [hand])
  }
  let best: Hand[][] | undefined
  // Use disjoint candidate cards across seats so combinations between their
  // ranges stay legal. The solver then conditions on the actor's blockers.
  for (let attempt = 0; attempt < RANGE_SAMPLE_ATTEMPTS + Number(flop); attempt++) {
    const free = new Set(available)
    const reserveHero = attempt === RANGE_SAMPLE_ATTEMPTS
    const variableOpponents = reserveHero ? 0 : MAX_VARIABLE_OPPONENTS
    if (reserveHero) {
      // A flop always leaves an untouched suit. Reserve it for suited hands,
      // plus a second card where the rank can make a pair. These cards also
      // cover every legal offsuit class. Sample one hand per opponent from the rest.
      const suited = SUITS.find((suit) => !board.some((card) => card[1] === suit))!
      for (const rank of RANKS_DESC) {
        const sameSuit = rank + suited
        free.delete(sameSuit)
        const second = SUITS.map((suit) => rank + suit).find((card) => free.has(card))
        if (second) free.delete(second)
      }
    }
    const hands: Hand[][] = ranges.map(() => [])
    for (const [index, seat] of activeOpponents.entries()) {
      const count = index < variableOpponents ? 2 : 1
      for (let i = 0; i < count; i++) {
        const legal = ranges[seat]!.filter((hand) => hand.cards.every((card) => free.has(card)))
        if (!legal.length) break
        const hand = pickHand(legal, random)
        for (const card of hand.cards) free.delete(card)
        // The selection already samples by input weight. Each draw contributes
        // one equal share of the resulting empirical range.
        hands[seat]!.push({ cards: hand.cards, weight: 1 })
      }
      if (hands[seat]!.length !== count) break
    }
    if (activeOpponents.some((seat, index) => hands[seat]!.length !== (index < variableOpponents ? 2 : 1))) continue
    for (const group of heroClasses.values()) {
      const legal = group.flatMap((hand) => {
        const deals = activeOpponents.reduce((count, seat) => count * hands[seat]!
          .filter((opponent) => opponent.cards.every((card) => !hand.cards.includes(card))).length, 1)
        return deals ? [{ cards: hand.cards, weight: hand.weight * deals, deals }] : []
      })
      if (!legal.length) continue
      const representative = pickHand(legal, random)
      const deals = legal.find((hand) => hand.cards === representative.cards)!.deals
      // Preserve the class's total joint-deal mass after selecting one suit combo.
      const mass = legal.reduce((total, hand) => total + hand.weight, 0)
      hands[actor]!.push({ cards: representative.cards, weight: mass / deals })
    }
    if (!best || hands[actor]!.length > best[actor]!.length) best = hands
    if (hands[actor]!.length === heroClasses.size) break
  }
  if (flop && best?.[actor]?.length !== heroClasses.size) {
    throw new Error('无法为全部合法手牌类别构造兼容的翻牌代表底牌。')
  }
  if (!best?.[actor]?.length) throw new Error('无法构造兼容的翻前手牌范围。')
  return { hands: best, actorRangeClasses: heroClasses.size }
}

export function prepareFullTreePlan(
  query: GtoSpotQuery, algorithm: FullTreeAlgorithm, iterations?: number, nashConvTarget?: number | null,
): FullTreePlan {
  const profile = getProfileSpec(query.gametype)
  const usesBb = profile.defaultUtility === 'chip_ev' || profile.defaultUtility === 'chip_ev_pko'
  const defaultTarget = usesBb ? DEFAULT_NASH_CONV_TARGET_BB : undefined
  const target = nashConvTarget === undefined ? defaultTarget : nashConvTarget ?? undefined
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

  // Keep representative private hands stable across algorithms.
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
  const seats = forced.seats.map((state) => ({ ...state, hands: [] as Hand[] }))
  const broadPreflop = street === 0 && holeCards === 2
  const ranges = profile.seats.map((pos) => holeCards === 2
    ? parseRange(broadPreflop && !position.preflop.steps.some((step) => step.pos === pos)
      ? '*' : street > 0 ? estimateStudyPreflopRangeForSeat(position.preflop, pos)
        : derivePreflopRangeForSeat(position.preflop, pos))
    : [])
  const candidates = ranges.map((range) => range.map(({ a, b, w }) => ({ cards: [deck[a]!, deck[b]!], weight: w })))
  const addHand = (seat: number, allowAny: boolean) => {
    if (free.size < holeCards + (5 - board.length)) return false
    const legal = candidates[seat]!.filter(({ cards }) => cards.every((card) => free.has(card)))
    let hand: Hand
    if (legal.length) {
      hand = pickHand(legal, random)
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
  const widePreflop = street === 0 && survive.size >= 5
  let actorRangeClasses: number | undefined
  const checkdownSamples = street <= 1 ? EARLY_STREET_RUNOUT_SAMPLES : 0
  if (broadPreflop || (street === 1 && holeCards === 2)) {
    const activeOpponents = profile.seats.flatMap((pos, index) => index !== actor && survive.has(pos) ? [index] : [])
    const aggressor = profile.seats.indexOf(position.preflop.lastAggressorPos ?? '')
    activeOpponents.sort((a, b) => Number(b === aggressor) - Number(a === aggressor))
    const coverage = boundedHoldemHands(actor, candidates, activeOpponents, random, board)
    for (const [seat, hands] of coverage.hands.entries()) seats[seat]!.hands = hands
    actorRangeClasses = coverage.actorRangeClasses
  } else {
    if (street > 0 && holeCards === 2) {
      actorRangeClasses = new Set(ranges[actor]!.filter(({ a, b }) => free.has(deck[a]!) && free.has(deck[b]!))
        .map(({ a, b }) => handClass(a, b))).size
    }
    const order = Array.from({ length: seats.length }, (_, i) => (actor + i) % seats.length)
    for (const seat of order) if (!addHand(seat, true)) throw new Error('全树求解超出模型预算：无法构造兼容的代表底牌。')
    const representativeRounds = street >= 2 ? 4 : widePreflop ? 1 : 2
    for (let round = 1; round < representativeRounds; round++) {
      for (const seat of order) {
        if (street === 0 && survive.size >= 4 && seat !== actor) continue
        if (survive.has(profile.seats[seat]!)) addHand(seat, false)
      }
    }
  }

  const model = emitProfileGtoModel({
    profileId: profile.id, depthBb, chipsPerBb: CHIPS_PER_BB, seats, algorithm, threads: 1,
    iterations: iterations ?? (widePreflop ? 64 : 120), maxNodes: 175_000, maxDepth: 128, maxJointHands: 25_000,
    maxWork: 0, // Zero disables the WASM work-count limit.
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
  // A zero deck count leaves every eligible card available for the unknown public cards.
  const trace = [profile.buttonIndex, profile.smallBlindIndex, profile.bigBlindIndex,
    Math.round(profile.smallBlindBb * CHIPS_PER_BB), Math.round(profile.bigBlindBb * CHIPS_PER_BB),
    street, actor, steps.length, ...steps, 0,
    ...(checkdownSamples ? ['checkdown_samples', checkdownSamples] : []),
    ...(target === undefined ? [] : ['target_nash_conv', target]),
  ].join(' ')
  return {
    algorithm, variant: profile.variant, actorPos: profile.seats[actor]!, villainPos: position.villainPos,
    potType: position.potType, combinationsBySeat: Object.fromEntries(profile.seats.map((pos, i) => [pos, seats[i]!.hands.length])),
    model, trace, actorRangeClasses, nashConvTarget: target,
  }
}
