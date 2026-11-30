import { cards, deck, handClass, parseRange, score } from '../../data/public/poker.js'
import type { FullTreeAlgorithm, FullTreePlan } from '../../data/public/full-tree.ts'
import { DEFAULT_NASH_CONV_TARGET_BB } from '../../data/public/wasm-solver.ts'
import type { GtoSpotQuery } from '../../data/public/gto-library-types.ts'
import { DEFAULT_HOLDEM_BET_PCTS, estimateStudyPreflopRangeForSeat, parseBoardCards, postflopCommitmentTarget, RANKS_DESC, simulateHandProgression, SUITS } from '../../data/public/hand-progression.ts'
import { createInitialForcedSeats, emitProfileGtoModel, getProfileSpec, nl25OpeningSizeOverrides, type SizeSpec } from '../../data/gto/profile-specs.ts'
import { NL25_LIMP_PROFILE, NL25_SB_COMPLETE_PROFILE } from '../../data/public/nl25-game-modes.ts'

const CHIPS_PER_BB = 100
const CHECKDOWN = { maxRaises: 0, bets: [], raises: [] }
const EARLY_STREET_RUNOUT_SAMPLES = 32
const RAISED_PREFLOP_RUNOUT_SAMPLES = 128
const MAX_LIVE_SEATS_FOR_RAISED_PREFLOP_MODEL = 5
const MAX_VARIABLE_OPPONENTS = 5
const RANGE_SAMPLE_ATTEMPTS = 64
const CANONICAL_BOARD_SUITS = ['s', 'c', 'h', 'd'] as const

type Hand = { cards: string[]; weight: number }

function reserveHoldemClasses(free: Set<string>) {
  const suitsByRank = RANKS_DESC.map((rank) => ({
    rank, suits: SUITS.filter((suit) => free.has(rank + suit)),
  }))
  // A five-card board can leave at most two ranks with only one or two suits.
  // Pick two suits that intersect every rank still on the deck.
  const commonSuits = SUITS.flatMap((first, i) => SUITS.slice(i + 1).map((second) => [first, second]))
    .find((pair) => suitsByRank.every(({ suits }) => !suits.length || pair.some((suit) => suits.includes(suit))))!
  for (const { rank, suits } of suitsByRank) {
    // Keep every available suit on board ranks to preserve their mutual suited
    // classes. Two common suits suffice for the untouched ranks.
    for (const suit of suits.length === SUITS.length ? commonSuits : suits) free.delete(rank + suit)
  }
}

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
  samplesPerOpponent: number,
) {
  const available = new Set(deck.filter((card) => !board.includes(card)))
  const heroClasses = new Map<string, Hand[]>()
  for (const hand of ranges[actor]!) {
    if (hand.cards.some((card) => !available.has(card))) continue
    const label = handClass(deck.indexOf(hand.cards[0]!), deck.indexOf(hand.cards[1]!))
    const group = heroClasses.get(label)
    if (group) group.push(hand)
    else heroClasses.set(label, [hand])
  }
  // Use disjoint candidate cards across seats so combinations between their
  // ranges stay legal. The solver then conditions on the actor's blockers.
  const lastAttempt = samplesPerOpponent > 2 ? 2 * RANGE_SAMPLE_ATTEMPTS : RANGE_SAMPLE_ATTEMPTS
  for (let attempt = 0; attempt <= lastAttempt; attempt++) {
    const free = new Set(available)
    const reserveHero = attempt === lastAttempt
    const samples = attempt < RANGE_SAMPLE_ATTEMPTS ? samplesPerOpponent : 2
    const counts = activeOpponents.map((_, index) => reserveHero || index >= MAX_VARIABLE_OPPONENTS ? 1 : samples)
    if (reserveHero) reserveHoldemClasses(free)
    const hands: Hand[][] = ranges.map(() => [])
    for (const [index, seat] of activeOpponents.entries()) {
      const count = counts[index]!
      for (let i = 0; i < count; i++) {
        const legal = ranges[seat]!.filter((hand) => hand.cards.every((card) => free.has(card)))
        if (!legal.length) break
        const hand = pickHand(legal, count > 2 ? () => (i + random()) / count : random)
        for (const card of hand.cards) free.delete(card)
        // The selection already samples by input weight. Each draw contributes
        // one equal share of the resulting empirical range.
        hands[seat]!.push({ cards: hand.cards, weight: 1 })
      }
      if (hands[seat]!.length !== count) break
    }
    if (activeOpponents.some((seat, index) => hands[seat]!.length !== counts[index])) continue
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
    if (heroClasses.size && hands[actor]!.length === heroClasses.size) {
      return { hands, actorRangeClasses: heroClasses.size }
    }
  }
  throw new Error('无法为全部合法手牌类别构造兼容的代表底牌。')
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
  const parsedBoard = parseBoardCards(rawBoard)
  if (![0, 3, 4, 5].includes(parsedBoard.length) || rawBoard.length !== parsedBoard.length * 2) {
    throw new Error('公共牌无效。')
  }
  let board = parsedBoard.map((card) => card.code)
  let canonicalSuitToOriginal: number[] | undefined
  if (profile.variant === 'nlhe' && parsedBoard.length) {
    // Normalize before sampling private hands and runouts so equivalent boards
    // solve the same model. Keep the inverse mapping for the returned combos.
    const suitsByAppearance = [...new Set([...parsedBoard.map(({ suit }) => suit), ...SUITS])]
    board = parsedBoard.map(({ rank, suit }) => rank + CANONICAL_BOARD_SUITS[suitsByAppearance.indexOf(suit)]!)
    const suitMap = SUITS.map((suit) => SUITS.indexOf(suitsByAppearance[CANONICAL_BOARD_SUITS.indexOf(suit)]!))
    if (suitMap.some((suit, index) => suit !== index)) canonicalSuitToOriginal = suitMap
  }
  const position = simulateHandProgression({ ...query, depth: depthBb, board: board.join(''), playersCount: profile.seats.length })
  if (position.preflop.disallowedOpeningLimp) {
    throw new Error(`${position.preflop.disallowedOpeningLimp} 在此牌桌不能首入跟注。可用允许首入跟注的 NL25 牌桌回放这条线路。`)
  }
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

  if (profile.id === NL25_LIMP_PROFILE && depthBb === 30 && street === 0 && !steps.length && algorithm === 'cfr_plus') {
    const openings = [{ kind: 'bb', bb: profile.openSizeBb }] as const
    const preflopSizes: { publicHistory: string; sizes: readonly SizeSpec[] }[] = []
    const addOpeningSizes = (seat: number, publicHistory: string) => {
      preflopSizes.push({ publicHistory, sizes: openings })
      if (seat === profile.bigBlindIndex) return
      addOpeningSizes(seat + 1, `${publicHistory}/${seat}=fold`)
      addOpeningSizes(seat + 1, `${publicHistory}/${seat}=call`)
    }
    addOpeningSizes(actor, '')
    const model = emitProfileGtoModel({
      profileId: profile.id, depthBb, chipsPerBb: CHIPS_PER_BB, algorithm, threads: 1,
      seats: forced.seats.map((seat) => ({ ...seat, hands: [] })),
      iterations: iterations ?? 64, maxNodes: 175_000, maxDepth: 128, maxWork: 0, maxJointHands: 25_000,
      rakeOverride: { fraction: 0.05, capBb: 4, noFlopNoDrop: true }, preflopSizes,
      streetOverrides: {
        0: { maxRaises: 3, bets: [], raises: [{ kind: 'bb', bb: 8 }, { kind: 'allin' }] },
        1: CHECKDOWN, 2: CHECKDOWN, 3: CHECKDOWN,
      },
    })
    const trace = [profile.buttonIndex, profile.smallBlindIndex, profile.bigBlindIndex,
      Math.round(profile.smallBlindBb * CHIPS_PER_BB), Math.round(profile.bigBlindBb * CHIPS_PER_BB),
      street, actor, 0, 0, 'sampled_preflop'].join(' ')
    return {
      algorithm, variant: profile.variant, actorPos: profile.seats[actor]!, villainPos: position.villainPos,
      potType: position.potType, combinationsBySeat: Object.fromEntries(profile.seats.map((pos) => [pos, 1326])),
      actorRangeClasses: 169, sampledOpening: true, model, trace,
    }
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
  const holeCards = profile.variant === 'plo5' ? 5 : profile.variant === 'plo4' ? 4 : 2
  const survive = new Set(position.currentActivePositions)
  const multiwayHoldem = holeCards === 2 && survive.size > 2
  const seats = forced.seats.map((state) => ({ ...state, hands: [] as Hand[] }))
  const widePreflop = street === 0 && survive.size >= 5
  // A reraise response adds many showdown branches. Keep the denser tree and
  // runout sampling within the live-seat limit for the browser's WASM budget.
  const raisedHoldemPreflop = holeCards === 2 && street === 0 && position.preflop.raisesCount > 0 &&
    survive.size <= MAX_LIVE_SEATS_FOR_RAISED_PREFLOP_MODEL
  const sbCompletePreset = profile.id === NL25_SB_COMPLETE_PROFILE
  const preflopRaises = raisedHoldemPreflop || sbCompletePreset ? 2 : 1
  let actorRangeClasses: number | undefined
  // On the turn the shared tree enumerates every legal river, and on a
  // complete board it evaluates the one known showdown.
  const allRunouts = street === 2 ? deck.length : 1
  const checkdownSamples = raisedHoldemPreflop ? RAISED_PREFLOP_RUNOUT_SAMPLES
    : street <= 1 ? EARLY_STREET_RUNOUT_SAMPLES : holeCards === 2 ? allRunouts : 0
  if (holeCards === 2) {
    const activeOpponents = profile.seats.flatMap((pos, index) => index !== actor && survive.has(pos) ? [index] : [])
    const aggressor = profile.seats.indexOf(position.preflop.lastAggressorPos ?? '')
    activeOpponents.sort((a, b) => Number(b === aggressor) - Number(a === aggressor))
    // Joint-deal counts grow with the product of the per-seat sample sizes.
    const samplesPerOpponent = !street || !multiwayHoldem ? 2
      : activeOpponents.length === 2 ? 4 : activeOpponents.length === 3 ? 3 : 2
    const boardIds = samplesPerOpponent > 2 ? cards(board.join('')) as number[] : []
    const candidates = profile.seats.map((pos) => {
      if (!survive.has(pos)) return []
      const range = estimateStudyPreflopRangeForSeat(position.preflop, pos)
      const hands = parseRange(range, boardIds).map(({ a, b, w }) => ({
        cards: [deck[a]!, deck[b]!], weight: w, strength: boardIds.length ? score([...boardIds, a, b]) : 0,
      }))
      // Expanded ranges draw from different parts of the weighted made-hand distribution.
      return boardIds.length ? hands.sort((a, b) => a.strength - b.strength) : hands
    })
    const coverage = boundedHoldemHands(actor, candidates, activeOpponents, random, board, samplesPerOpponent)
    for (const [seat, hands] of coverage.hands.entries()) seats[seat]!.hands = hands
    actorRangeClasses = coverage.actorRangeClasses
  } else {
    const free = new Set(deck.filter((card) => !board.includes(card)))
    const addHand = (seat: number) => {
      if (free.size < holeCards + (5 - board.length)) return false
      const pool = [...free]
      const cards = Array.from({ length: holeCards }, () => pool.splice(Math.floor(random() * pool.length), 1)[0]!)
      seats[seat]!.hands.push({ cards, weight: 1 })
      for (const card of cards) free.delete(card)
      return true
    }
    const order = Array.from({ length: seats.length }, (_, i) => (actor + i) % seats.length)
    for (const seat of order) if (!addHand(seat)) throw new Error('全树求解超出模型预算：无法构造兼容的代表底牌。')
    const representativeRounds = street >= 2 ? 4 : widePreflop ? 1 : 2
    for (let round = 1; round < representativeRounds; round++) {
      for (const seat of order) {
        if (street === 0 && survive.size >= 4 && seat !== actor) continue
        if (survive.has(profile.seats[seat]!)) addHand(seat)
      }
    }
  }

  const currentMenu: { maxRaises: number; bets: SizeSpec[]; raises: SizeSpec[] } = {
    maxRaises: 1,
    bets: [{ kind: 'pot', fraction: street === 1 ? 0.5 : 0.66 }],
    raises: [{ kind: 'pot', fraction: 0.75 }],
  }
  if (multiwayHoldem && position.street !== 'preflop') {
    const current = position[position.street]
    const bets = DEFAULT_HOLDEM_BET_PCTS.map((pct) => ({
      kind: 'bb' as const, bb: postflopCommitmentTarget(`B${pct}`, Infinity, 0, current.startPotBb),
    }))
    const largestBet = bets.at(-1)!.bb
    currentMenu.bets = bets
    if (street === 3 || current.seats.some((pos) => survive.has(pos) && position.remainingBySeat[pos]! <= largestBet)) {
      currentMenu.bets.push({ kind: 'allin' })
    }
    const raisesSoFar = current.steps.filter((step) => step.kind === 'bet' || step.kind === 'raise' || step.kind === 'allin').length
    if (current.canRaise && raisesSoFar > 0) {
      currentMenu.maxRaises += raisesSoFar
      if (street === 3) currentMenu.raises.push({ kind: 'allin' })
    }
  }

  const model = emitProfileGtoModel({
    profileId: profile.id, depthBb, chipsPerBb: CHIPS_PER_BB, seats, algorithm, threads: 1,
    iterations: iterations ?? (widePreflop ? 64 : 120), maxNodes: 175_000, maxDepth: 128, maxJointHands: 25_000,
    maxWork: 0, // Zero disables the WASM work-count limit.
    ...(sbCompletePreset ? { preflopSizes: street === 0 && position.preflop.raisesCount === 0
      ? nl25OpeningSizeOverrides(profile, actor) : [] } : {}),
    // Study uses bounded sizing menus. All branches of these menus are enumerated.
    streetOverrides: {
      0: { maxRaises: position.preflop.raisesCount + preflopRaises, raises: [
        position.preflop.raisesCount === 0 && !sbCompletePreset
          ? { kind: 'bb', bb: profile.openSizeBb } : { kind: 'pot', fraction: 0.75 },
        ...(sbCompletePreset ? [{ kind: 'allin' } as const] : []),
      ] },
      1: street === 1 ? currentMenu : CHECKDOWN,
      2: street === 2 ? currentMenu : CHECKDOWN,
      3: street === 3 ? currentMenu : CHECKDOWN,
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
    model, trace, actorRangeClasses, nashConvTarget: target, canonicalSuitToOriginal,
  }
}
