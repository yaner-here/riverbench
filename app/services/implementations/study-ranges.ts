import type { StudySeatRanges } from '../../data/public/full-tree.ts'
import { cards, cardText, deck, parseRange, score } from '../../data/public/poker.js'
import type { HandProgressionState } from '../../data/public/hand-progression.ts'
import type { ProfileSpec } from '../../data/gto/profile-specs.ts'
import { StudySeatRangeError } from '../solutions.ts'

type Hand = { cards: string[]; weight: number }
type Observation = {
  kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'
  pressure: number
  facedAggression: boolean
  position: number
  board: number[]
}

function chanceOfAction(observation: Observation, strength: number) {
  const { kind, pressure, position, facedAggression } = observation
  const threshold = observation.board.length
    ? Math.min(.9, .35 + pressure * .35)
    : Math.min(.95, .73 - position * .19 + (facedAggression ? .12 : 0) + pressure * .035)
  const strong = 1 / (1 + Math.exp(-10 * (strength - threshold)))
  switch (kind) {
    case 'fold': return .07 + .86 * (1 - strong)
    case 'check': return .32 + .55 * (1 - strong)
    case 'call': return .10 + .83 * strong * (1 - .38 * Math.max(0, 2 * strength - 1))
    default: return .04 + .84 * strong * (observation.board.length ? Math.min(1, strength + .35) : 1)
  }
}

function preflopStrength(hole: number[]) {
  const ranks = hole.map((id) => 12 - (id >> 2)).sort((a, b) => b - a)
  let best = 0
  for (const [i, a] of ranks.entries()) {
    for (const [j, b] of ranks.entries()) {
      if (j <= i) continue
      const suited = hole.some((x) => (x >> 2) === 12 - a &&
        hole.some((y) => y !== x && (y >> 2) === 12 - b && (x & 3) === (y & 3)))
      const strength = a === b ? .7 + a / 40 : .15 + (a * 2 + b) / 46 + (a - b <= 2 ? .05 : 0) + (suited ? .09 : 0)
      best = Math.max(best, strength)
    }
  }
  return Math.min(1, best)
}

function madeStrength(hole: number[], board: number[]) {
  if (hole.length === 2) return score([...hole, ...board])
  let best = 0
  for (let a = 0; a < hole.length; a++) for (let b = a + 1; b < hole.length; b++) {
    for (let x = 0; x < board.length; x++) for (let y = x + 1; y < board.length; y++) {
      for (let z = y + 1; z < board.length; z++) best = Math.max(best, score([hole[a]!, hole[b]!, board[x]!, board[y]!, board[z]!]))
    }
  }
  return best
}

const SUIT_PERMUTATIONS = [0, 1, 2, 3].flatMap((a, _, suits) =>
  suits.filter((b) => b !== a).flatMap((b) => {
    const [c, d] = suits.filter((suit) => suit !== a && suit !== b)
    return [[a, b, c!, d!], [a, b, d!, c!]]
  }))
const FACTORIAL = [1, 1, 2, 6, 24]

function parseOmahaStudyRange(terms: readonly string[], holeCount: number, blocked: readonly number[]) {
  const holdings = new Map<string, { cards: number[]; weight: number }>()
  for (const term of terms) {
    const [token, rawWeight, ...extra] = term.split(':')
    const weight = rawWeight === undefined ? 1 : Number(rawWeight)
    if (extra.length || rawWeight === '' || !Number.isFinite(weight) || weight < 0 || weight > 1) {
      throw new StudySeatRangeError('范围权重须介于 0 和 1。', 'Weights must be between 0 and 1.')
    }
    const hole = (cards(token) as number[]).sort((a, b) => a - b)
    if (hole.length !== holeCount) {
      throw new StudySeatRangeError(`每个范围项须提供 ${holeCount} 张不同的底牌。`,
        `Each range entry needs ${holeCount} distinct hole cards.`)
    }
    if (hole.some((card) => blocked.includes(card))) continue
    const key = hole.join(',')
    if (weight > 0) holdings.set(key, { cards: hole, weight })
    else holdings.delete(key)
  }
  return [...holdings.values()]
}

export function manualStudyHands(
  profile: ProfileSpec,
  state: HandProgressionState,
  input: StudySeatRanges,
  originalBoard: string,
  canonicalSuitToOriginal?: readonly number[],
): ReadonlyMap<string, Hand[]> {
  const blocked = cards(originalBoard) as number[]
  const holeCount = profile.variant === 'plo5' ? 5 : profile.variant === 'plo4' ? 4 : 2
  const result = new Map<string, Hand[]>()
  const toCanonical = (card: number) => cardText(canonicalSuitToOriginal
    ? (card & ~3) + canonicalSuitToOriginal.indexOf(card % 4)
    : card)
  for (const [pos, inputRange] of Object.entries(input)) {
    const range = inputRange.trim()
    if (!range) continue
    if (!state.currentActivePositions.includes(pos)) {
      throw new StudySeatRangeError(`当前节点没有仍在局内的 ${pos} 座位。`, `${pos} is not active at this node.`)
    }
    try {
      if (range === '*') {
        // An empty native range draws uniformly from the remaining cards.
        result.set(pos, [])
        continue
      }
      const terms = range.split(/[\s,;]+/).filter(Boolean)
      if (holeCount === 2 && terms.length > 2048) {
        throw new StudySeatRangeError('德州范围最多可填写 2,048 项。', 'A Hold’em range can contain up to 2,048 entries.')
      }
      const holdings = holeCount === 2
        ? parseRange(range, blocked).map(({ a, b, w }) => ({ cards: [a, b], weight: w }))
        : parseOmahaStudyRange(terms, holeCount, blocked)
      if (!holdings.length) {
        throw new StudySeatRangeError('没有权重大于零且未被公共牌阻挡的组合。',
          'No combinations have positive weight and avoid the board cards.')
      }
      result.set(pos, holdings.map((holding) => ({ cards: holding.cards.map(toCanonical), weight: holding.weight })))
    } catch (error) {
      const zh = error instanceof Error ? error.message : '范围格式无效。'
      const en = error instanceof StudySeatRangeError ? error.en : holeCount === 2
        ? 'Enter valid classes or exact two-card combinations with weights between 0 and 1.'
        : `Enter exact combinations of ${holeCount} distinct cards.`
      throw new StudySeatRangeError(`${pos} 范围：${zh}`, `${pos} range. ${en}`)
    }
  }
  return result
}

function sampledOmahaHoles(holeCount: number, seed: number) {
  function next(bound: number) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) % bound
  }
  const ids = deck.map((_, i) => i)
  const drawn = new Map<string, number[]>()
  for (let i = 0; i < 2048; i++) {
    const remaining = ids.slice()
    const hole: number[] = []
    const columns = [0, 0, 0, 0]
    for (let j = 0; j < holeCount; j++) {
      const card = remaining.splice(next(remaining.length), 1)[0]!
      hole.push(card)
      columns[card & 3] = columns[card & 3]! | (1 << (card >> 2))
    }
    const equalColumns = new Map<number, number>()
    for (const column of columns) equalColumns.set(column, (equalColumns.get(column) ?? 0) + 1)
    const orbitSize = 24 / [...equalColumns.values()].reduce((size, count) => size * FACTORIAL[count]!, 1)
    // A full suit orbit survives board suit relabeling. Correct for the number
    // of ways a proposal can select that same orbit before expanding it.
    if (next(orbitSize) !== 0) continue
    for (const suits of SUIT_PERMUTATIONS) {
      const mapped = hole.map((card) => (card & ~3) | suits[card & 3]!).sort((a, b) => a - b)
      drawn.set(mapped.join(','), mapped)
    }
  }
  return [...drawn.values()]
}

/**
 * Multiply explicit action likelihoods in replay order and keep a positive
 * modelled tail. The strength model is an estimate of prior strategy, carried
 * separately from the native continuation solve and its sampling evidence.
 */
export function studyRanges(profile: ProfileSpec, state: HandProgressionState, publicBoard: readonly string[],
  overrides: ReadonlyMap<string, Hand[]> = new Map(),
) {
  const board = cards(publicBoard.join('')) as number[]
  const forcedCardsBySeat = [...overrides].map(([pos, hands]) => [pos, hands[0]?.cards.filter((card) =>
    hands.every((hand) => hand.cards.includes(card))) ?? []] as const)
  const observations = new Map(profile.seats.map((pos) => [pos, [] as Observation[]]))
  for (const step of state.preflop.steps) {
    const pos = profile.seats.indexOf(step.pos)
    const facedAggression = step.index > 0 && state.preflop.steps.slice(0, step.index)
      .some(({ kind }) => kind === 'raise' || kind === 'allin')
    observations.get(step.pos)?.push({ kind: step.kind, facedAggression, position: pos / (profile.seats.length - 1),
      pressure: Math.max(0, step.highestBetAfter - profile.bigBlindBb) / 10, board: [] })
  }
  for (const [index, street] of (['flop', 'turn', 'river'] as const).entries()) {
    for (const step of state[street].steps) {
      const pressure = Math.max(step.toCallBeforeBb, step.potAfterBb - step.potBeforeBb) / Math.max(1, step.potBeforeBb)
      observations.get(step.pos)?.push({ kind: step.kind, facedAggression: step.toCallBeforeBb > 0,
        position: 0, pressure, board: board.slice(0, index + 3) })
    }
  }
  const holeCount = profile.variant === 'plo5' ? 5 : profile.variant === 'plo4' ? 4 : 2
  const holdem = holeCount === 2 ? parseRange('*', []).map(({ a, b }) => [a, b]) : undefined
  const strengthCache = new Map<string, Map<number[], number>>()
  function calculate(hands: number[][], known: number[]) {
    const values = hands.filter((hand) => hand.every((card) => !known.includes(card)))
      .map((hand) => ({ hand, rank: madeStrength(hand, known) })).sort((a, b) => a.rank - b.rank)
    const out = new Map<number[], number>()
    for (let start = 0; start < values.length;) {
      let end = start + 1
      while (end < values.length && values[end]!.rank === values[start]!.rank) end++
      const percentile = (start + end) / (2 * values.length)
      for (let i = start; i < end; i++) out.set(values[i]!.hand, percentile)
      start = end
    }
    return out
  }
  const hands = profile.seats.map((pos, seat): Hand[] => {
    // A card present in every holding of a manual range can never appear at
    // another seat, including a folded seat with an estimated range.
    const dealtElsewhere = new Set(forcedCardsBySeat.flatMap(([other, forced]) => other === pos ? [] : forced))
    const override = overrides.get(pos)
    if (override) {
      if (!override.length || !dealtElsewhere.size) return override
      const compatible = override.filter((hand) => hand.cards.every((card) => !dealtElsewhere.has(card)))
      if (!compatible.length) {
        throw new StudySeatRangeError(`${pos} 范围与其他座位的指定底牌冲突。`,
          `The ${pos} range conflicts with cards required by another seat.`)
      }
      return compatible
    }
    const actions = observations.get(pos)!
    if (!actions.length) return []
    const candidates = holdem ?? sampledOmahaHoles(holeCount, 0x9E3779B9 ^ (seat * 149 + 1))
    const cache = holdem ? strengthCache : new Map<string, Map<number[], number>>()
    const estimates = actions.map(({ board: known }) => {
      if (!known.length) return undefined
      const key = known.join(',')
      const cached = cache.get(key)
      if (cached) return cached
      const values = calculate(candidates, known)
      cache.set(key, values)
      return values
    })
    const compatible = candidates.filter((hole) => hole.every((card) => !board.includes(card) && !dealtElsewhere.has(deck[card]!)))
    if (dealtElsewhere.size && !compatible.length) {
      throw new StudySeatRangeError(`无法为 ${pos} 估算与其他座位兼容的范围。`,
        `Unable to estimate a compatible range for ${pos}.`)
    }
    return compatible.map((hole) => ({
      cards: hole.map((id) => deck[id]!),
      weight: actions.reduce((weight, action, i) =>
        weight * chanceOfAction(action, estimates[i]?.get(hole) ?? preflopStrength(hole)), 1),
    }))
  })
  return {
    hands,
    conditionedActions: [...observations].reduce((sum, [pos, actions]) => sum + (overrides.has(pos) ? 0 : actions.length), 0),
  }
}
