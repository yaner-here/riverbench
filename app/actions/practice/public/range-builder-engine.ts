import { grid } from '../../../data/public/poker.js'

export type RangeBrush = 'Raise' | 'Call' | 'Check' | 'Fold'
export type RangeDifficulty = 'easy' | 'medium' | 'hard'
export type RangeGridState = Record<string, Record<string, number>>

export interface RangeBuilderHistory {
  past: RangeGridState[]
  present: RangeGridState
  future: RangeGridState[]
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

  if (brushKind === 'Fold' || w <= 0) {
    delete next[hand]
    return next
  }

  const prev = { ...(next[hand] ?? {}) }
  delete prev.F
  prev[actionCode] = w

  // Normalize so sum <= 1 across non-fold actions
  let sum = 0
  for (const [k, v] of Object.entries(prev)) {
    if (k !== 'F') sum += Math.max(0, v)
  }
  if (sum > 1) {
    let remainingExcess = sum - 1
    for (const k of Object.keys(prev)) {
      if (k !== actionCode && k !== 'F') {
        if (remainingExcess <= 0) break
        const drop = Math.min(prev[k]!, remainingExcess)
        prev[k] = Number((prev[k]! - drop).toFixed(4))
        remainingExcess = Number((remainingExcess - drop).toFixed(4))
        if (prev[k]! <= 0.001) delete prev[k]
      }
    }
  }
  next[hand] = prev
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

  for (const hc of grid) {
    const cell = state[hc] ?? {}
    const probs: Record<string, number> = {}
    let nonFoldSum = 0

    for (const a of spotActions) {
      if (a.kind === 'fold') continue
      let val = cell[a.code]
      if (val === undefined) {
        if ((a.kind === 'raise' || a.kind === 'bet' || a.kind === 'allin') && a.code === raiseCode) {
          val = cell.Raise ?? Object.entries(cell).find(([k]) => /^(?:R|B|AI|RAI)/i.test(k))?.[1] ?? 0
        } else if (a.kind === 'call' && a.code === callCode) {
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
