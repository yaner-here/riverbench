import { grid, ranks } from '../../../../data/public/poker.js'
import { rangeCellBoundaries, rangeStrategyActionKind, type RangeStrategyGrid } from '../../../../data/public/range-strategies.ts'
import { rangeCellColorTokens } from '../../../../ui/public/ranges/range-strategy-card.tsx'

export type RangeBrush = 'Raise' | 'Call' | 'Check' | 'Fold'
export type RangeDifficulty = 'easy' | 'medium' | 'hard'
export type RangeGridState = RangeStrategyGrid

const highRanks = 'AKQJT'
const isConnector = (hand: string) => Math.abs(ranks.indexOf(hand[0]!) - ranks.indexOf(hand[1]!)) === 1

export const rangePaintGroups = {
  connectors: grid.filter(isConnector),
  pairs: grid.filter((hand) => hand.length === 2),
  suited: grid.filter((hand) => hand.endsWith('s')),
  highCard: grid.filter((hand) => highRanks.includes(hand[0]!) || highRanks.includes(hand[1]!)),
  twoHighCards: grid.filter((hand) => highRanks.includes(hand[0]!) && highRanks.includes(hand[1]!)),
  suitedAces: grid.filter((hand) => hand.startsWith('A') && hand.endsWith('s')),
  suitedConnectors: grid.filter((hand) => hand.endsWith('s') && isConnector(hand)),
}

export type RangePaintGroup = keyof typeof rangePaintGroups

const rangeCellColors = rangeCellColorTokens.map((token) => `var(${token})`)

export const rangeBrushColors: Record<RangeBrush, string> = {
  Raise: rangeCellColors[0]!,
  Call: rangeCellColors[1]!,
  Check: rangeCellColors[2]!,
  Fold: 'var(--clr-F)',
}

export interface RangeBuilderHistory {
  past: RangeGridState[]
  present: RangeGridState
  future: RangeGridState[]
}

export function rangeCellAppearance(cell: Record<string, number> | undefined) {
  const boundaries = rangeCellBoundaries(cell)
  const unmarkedColor = rangeCellColors[3]!
  const markedPct = boundaries[2] * 100
  if (markedPct === 0) return { background: unmarkedColor, markedPct }

  const stops: string[] = []
  let startPct = 0
  for (const [index, boundary] of boundaries.entries()) {
    const endPct = boundary * 100
    if (endPct <= startPct) continue
    stops.push(`${rangeCellColors[index]} ${startPct.toFixed(4)}% ${endPct.toFixed(4)}%`)
    startPct = endPct
  }

  stops.push(`${unmarkedColor} ${markedPct.toFixed(4)}% 100%`)
  return { background: `linear-gradient(90deg, ${stops.join(', ')})`, markedPct }
}

export function cloneGridState(state: RangeGridState): RangeGridState {
  const out: RangeGridState = {}
  for (const [hand, probs] of Object.entries(state)) {
    out[hand] = { ...probs }
  }
  return out
}

export function createRangeHistory(initial: RangeGridState = {}): RangeBuilderHistory {
  return {
    past: [],
    present: cloneGridState(initial),
    future: [],
  }
}

export function pushRangeSnapshot(history: RangeBuilderHistory, next: RangeGridState): RangeBuilderHistory {
  return {
    past: [...history.past.slice(-49), cloneGridState(history.present)],
    present: cloneGridState(next),
    future: [],
  }
}

export function undoRangeHistory(history: RangeBuilderHistory): RangeBuilderHistory {
  if (history.past.length === 0) return history
  const previous = history.past[history.past.length - 1]!
  return {
    past: history.past.slice(0, -1),
    present: cloneGridState(previous),
    future: [cloneGridState(history.present), ...history.future],
  }
}

export function redoRangeHistory(history: RangeBuilderHistory): RangeBuilderHistory {
  if (history.future.length === 0) return history
  const [next, ...rest] = history.future
  return {
    past: [...history.past, cloneGridState(history.present)],
    present: cloneGridState(next!),
    future: rest,
  }
}

export function paintRangeCell(
  state: RangeGridState,
  hand: string,
  actionCode: string,
  brushKind: RangeBrush,
  weightPct: number,
): RangeGridState {
  const next = cloneGridState(state)
  const w = Math.max(0, Math.min(1, weightPct / 100))

  if (brushKind === 'Fold') {
    delete next[hand]
    return next
  }

  const prev = { ...(next[hand] ?? {}) }
  for (const code of Object.keys(prev)) {
    if (rangeStrategyActionKind(code) === 'fold') delete prev[code]
  }
  if (w > 0) prev[actionCode] = w
  else delete prev[actionCode]

  // Normalize so sum <= 1 across non-fold actions
  let remainingExcess = Object.values(prev).reduce((total, weight) => total + weight, 0) - 1
  for (const [code, weight] of Object.entries(prev)) {
    if (remainingExcess <= 0) break
    if (code === actionCode) continue
    const drop = Math.min(weight, remainingExcess)
    if (drop === weight) delete prev[code]
    else prev[code] = weight - drop
    remainingExcess -= drop
  }
  if (Object.keys(prev).length) next[hand] = prev
  else delete next[hand]
  return next
}

export function mapUserGridToSpotActions(
  state: RangeGridState,
  spotActions: Array<{ code: string; kind: string }>,
): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {}
  const foldCode = spotActions.find((a) => a.kind === 'fold')?.code ?? 'F'
  const checkCode = spotActions.find((a) => a.kind === 'check')?.code
  const callCode = spotActions.find((a) => a.kind === 'call')?.code
  const raiseCode = spotActions.find((a) => a.kind === 'raise' || a.kind === 'bet' || a.kind === 'allin')?.code
  const referenceCodes = new Set(spotActions.map(({ code }) => code))

  for (const hc of grid) {
    const cell = state[hc] ?? {}
    const probs: Record<string, number> = {}
    let nonFoldSum = 0
    const unmatchedRaiseWeight = Object.entries(cell).reduce((sum, [code, weight]) =>
      !referenceCodes.has(code) && rangeStrategyActionKind(code) === 'raise' ? sum + weight : sum, 0)

    for (const a of spotActions) {
      if (a.kind === 'fold') continue
      let val = cell[a.code]
      if (a.code === raiseCode) val = (val ?? 0) + unmatchedRaiseWeight
      if (val === undefined) {
        if (a.kind === 'call' && a.code === callCode) {
          val = cell.Call ?? cell.C ?? 0
        } else if (a.kind === 'check' && a.code === checkCode) {
          val = cell.Check ?? cell.X ?? 0
        } else {
          val = 0
        }
      }
      const clamped = Math.max(0, Math.min(1, Number(val) || 0))
      probs[a.code] = clamped
      nonFoldSum += clamped
    }

    if (nonFoldSum > 1) {
      for (const k of Object.keys(probs)) probs[k] = Number((probs[k] / nonFoldSum).toFixed(4))
      nonFoldSum = 1
    }
    if (spotActions.some((a) => a.code === foldCode)) {
      probs[foldCode] = Number(Math.max(0, 1 - nonFoldSum).toFixed(4))
    } else if (checkCode && nonFoldSum < 1) {
      probs[checkCode] = Number((1 - (nonFoldSum - (probs[checkCode] ?? 0))).toFixed(4))
    }

    out[hc] = probs
  }

  return out
}
