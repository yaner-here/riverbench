import type { HandProgressionState } from './hand-progression.ts'
import { cards, cardText, parseRange, score } from './poker.js'

export type Observation = {
  kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'
  pressure: number
  facedAggression: boolean
  position: number
  board: number[]
}

export function chanceOfAction(observation: Observation, strength: number) {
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

export function strengthPercentiles(hands: number[][], known: number[], rank: (hand: number[], board: number[]) => number) {
  const values = hands.filter((hand) => hand.every((card) => !known.includes(card)))
    .map((hand) => ({ hand, rank: rank(hand, known) })).sort((a, b) => a.rank - b.rank)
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

const boardPercentiles = new Map<string, Map<number, number>>()

function holdemPercentiles(board: number[]) {
  const key = board.join(',')
  let values = boardPercentiles.get(key)
  if (!values) {
    const holes = parseRange('*', board).map(({ a, b }) => [a, b])
    const percentiles = strengthPercentiles(holes, board, (hand, known) => score([...hand, ...known]))
    values = new Map([...percentiles].map(([hand, value]) => [hand[0]! * 52 + hand[1]!, value]))
    if (boardPercentiles.size >= 12) boardPercentiles.delete(boardPercentiles.keys().next().value!)
    boardPercentiles.set(key, values)
  }
  return values
}

export function conditionStudyHoldemRange(prior: string, state: HandProgressionState, street: HandProgressionState['street'], seat: string) {
  if (street === 'preflop') return prior
  const board = cards(state.board) as number[]
  const streets = ['flop', 'turn', 'river'] as const
  const known = board.slice(0, streets.indexOf(street) + 3)
  const actions = streets.slice(0, streets.indexOf(street) + 1).flatMap((round, i) =>
    state[round].steps.filter(step => step.pos === seat).map(step => {
      const prefix = known.slice(0, i + 3)
      return { observation: postflopObservation(step, prefix), ranks: holdemPercentiles(prefix) }
    }))
  if (!actions.length) return prior
  return parseRange(prior, known).map(({ a, b, w }) => {
    const weight = actions.reduce((mass, { observation, ranks }) =>
      mass * chanceOfAction(observation, ranks.get(a * 52 + b)!), w)
    return `${cardText(a)}${cardText(b)}:${weight}`
  }).join(',')
}

export function postflopObservation(step: HandProgressionState['flop']['steps'][number], board: number[]): Observation {
  const pressure = Math.max(step.toCallBeforeBb, step.potAfterBb - step.potBeforeBb) / Math.max(1, step.potBeforeBb)
  return { kind: step.kind, facedAggression: step.toCallBeforeBb > 0, position: 0, pressure, board }
}
