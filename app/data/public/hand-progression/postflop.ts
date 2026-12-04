import type { SpotAction } from '../gto-library-types.ts'
import type { PostflopStreetSimulation, PostflopStepInfo, StreetCloseReason, StreetActionAnalysis } from './types.ts'
import { orderPostflopPositions, formatPostflopSeatLabel } from './positions.ts'
import { CHIP_EPSILON_BB, canIncreasePrice, canRaiseTo } from './raise-rules.ts'

export const DEFAULT_HOLDEM_BET_PCTS = [33, 75, 125] as const

function classifyPostflopActionKind(code: string, highestBet: number): SpotAction['kind'] {
  const upper = code.toUpperCase()
  if (upper === 'F') return 'fold'
  if (upper === 'C') return 'call'
  if (upper === 'X') return 'check'
  if (upper.startsWith('RAI') || upper === 'AI') return 'allin'
  if (upper.startsWith('B') || (highestBet === 0 && upper.startsWith('R'))) return 'bet'
  return 'raise'
}

export function postflopCommitmentTarget(
  code: string, seatCap: number, highestBet: number, potBb: number, sizeBb?: number | null,
): number {
  const upper = code.toUpperCase()
  if (upper === 'C') return Math.min(seatCap, highestBet)
  if (upper === 'RAI' || upper === 'AI') return Math.min(seatCap, sizeBb ?? seatCap)
  const parsed = Number(code.slice(1))
  const target = sizeBb ?? (upper.startsWith('B')
    ? Math.max(1, Number(((potBb * (parsed || 33)) / 100).toFixed(1)))
    : parsed > 0 ? parsed : Number((highestBet > 0 ? highestBet * 2.5 : potBb * 0.75).toFixed(1)))
  return Math.min(seatCap, Math.max(highestBet, target))
}

/** B codes replay a percentage. R codes commit the exact BB target, including an opening bet. */
export function postflopBetCode(sizeBb: number, potBb: number, preferredCode?: string) {
  if (preferredCode && /^B\d+(?:\.\d+)?$/i.test(preferredCode) && Number(preferredCode.slice(1)) > 0 &&
    postflopCommitmentTarget(preferredCode, Infinity, 0, potBb) === sizeBb) return preferredCode
  return `R${sizeBb}`
}

export function postflopHistoryCode(action: Pick<SpotAction, 'kind' | 'code' | 'sizeBb'>, potBb: number) {
  if (action.sizeBb != null) {
    if (action.kind === 'bet') return postflopBetCode(action.sizeBb, potBb, action.code)
    if (action.kind === 'raise') return `R${action.sizeBb}`
  }
  return action.code
}

export function simulatePostflopStreet(
  actionsStr: string,
  initialSeats?: readonly string[],
  initialPotBb = 10,
  initialStacksBySeat?: Readonly<Record<string, number>>,
  potLimit = false,
): PostflopStreetSimulation {
  const seats =
    initialSeats && initialSeats.length >= 2
      ? orderPostflopPositions(initialSeats)
      : initialSeats && initialSeats.length === 1
        ? [initialSeats[0]!]
        : ['OOP', 'IP']
  const n = seats.length
  const startStack = (pos: string) => {
    const raw = initialStacksBySeat?.[pos]
    return raw === undefined ? 10000 : Math.max(0, Number(raw.toFixed(2)))
  }

  const committed: Record<string, number> = Object.fromEntries(seats.map((p) => [p, 0]))
  const lastActionBySeat: Record<string, string> = {}
  const folded = new Set<string>()
  const startPotBb = Number(Math.max(0, initialPotBb || 0).toFixed(2))
  let potBb = Number(Math.max(0, initialPotBb || 0).toFixed(2))
  let highestBet = 0
  let lastFullRaise = 1
  let invalidAction: string | undefined
  const lastActed: Record<string, number | undefined> = {}
  let hasAggression = false
  let lastAggressorPos: string | null = null

  if (n <= 1) {
    const remainingBySeat = Object.fromEntries(seats.map((p) => [p, Number(startStack(p).toFixed(2))]))
    return {
      seats,
      tokens: [],
      normalized: '',
      steps: [],
      folded,
      committed,
      remainingBySeat,
      lastActionBySeat,
      startPotBb,
      potBb: Number(potBb.toFixed(2)),
      highestBet: 0,
      lastActed, lastFullRaise, potLimit,
      hasAggression: false,
      lastAggressorPos: null,
      actorPos: null,
      activePositions: [...seats],
      closed: true,
      invalidAction: actionsStr.split('-').find(token => token.trim()),
      reason: 'fold',
      facingBetBb: 0,
      canRaise: false,
    }
  }

  const actionableStart = seats
    .map((p, idx) => ({ p, idx }))
    .filter(({ p }) => startStack(p) > 1e-6)
    .map(({ idx }) => idx)

  let pending: number[] = actionableStart.length >= 2 ? actionableStart : []
  const rawTokens = String(actionsStr ?? '')
    .split('-')
    .map((t) => t.trim())
    .filter(Boolean)

  const tokens: string[] = []
  const steps: PostflopStepInfo[] = []
  let closed = pending.length === 0
  let reason: StreetCloseReason = closed ? 'check_check' : null

  for (let i = 0; i < rawTokens.length; i++) {
    if (pending.length === 0) break
    const seatIdx = pending[0]!
    const pos = seats[seatIdx]!
    const seatCap = startStack(pos)
    const raw = rawTokens[i]!
    const upper = raw.toUpperCase()
    const tok = upper === 'X' || upper === 'F' || upper === 'C' || upper === 'RAI' || upper === 'AI' ? upper : raw
    const kind = classifyPostflopActionKind(tok, highestBet)
    const prefix = tokens.join('-')
    const potBeforeBb = Number(potBb.toFixed(2))
    const committedBefore = committed[pos] ?? 0
    const stackBeforeBb = Math.max(0, Number((seatCap - committedBefore).toFixed(2)))
    const toCallBeforeBb = Math.max(0, Number((Math.min(seatCap, highestBet) - committedBefore).toFixed(2)))
    const aggressive = kind === 'bet' || kind === 'raise' || kind === 'allin'
    const minimum = Math.max(1, lastFullRaise)
    const maxTarget = potLimit ? Math.min(seatCap, highestBet + potBb + toCallBeforeBb) : seatCap
    const target = /^R\d/i.test(tok) ? Number(tok.slice(1)) :
      aggressive ? postflopCommitmentTarget(tok, seatCap, highestBet, potBb) : 0
    const opponentCanAct = seats.some((other) => other !== pos && !folded.has(other) &&
      startStack(other) > (committed[other] ?? 0) + CHIP_EPSILON_BB)
    const valid = aggressive
      ? (kind !== 'bet' || (highestBet === 0 && Number(tok.slice(1)) > 0)) && /^(?:B\d+(?:\.\d+)?|R\d+(?:\.\d{1,2})?|RAI|AI)$/i.test(tok) && opponentCanAct &&
        canIncreasePrice(lastActed[pos], highestBet, minimum) &&
        canRaiseTo(target, seatCap, highestBet, minimum, maxTarget)
      : upper === 'X' ? toCallBeforeBb <= CHIP_EPSILON_BB : (upper === 'C' || upper === 'F') && toCallBeforeBb > CHIP_EPSILON_BB
    if (!valid) {
      invalidAction = tok
      break
    }
    pending.shift()
    const roleLabel = formatPostflopSeatLabel(pos)

    if (upper === 'F') {
      folded.add(pos)
      lastActionBySeat[pos] = 'Fold'
    } else if (upper === 'X') {
      lastActionBySeat[pos] = 'Check'
    } else if (upper === 'C') {
      const target = postflopCommitmentTarget(tok, seatCap, highestBet, potBb)
      const added = Math.max(0, target - committedBefore)
      committed[pos] = Number((committedBefore + added).toFixed(2))
      potBb = Number((potBb + added).toFixed(2))
      lastActionBySeat[pos] = 'Call'
    } else {
      hasAggression = true
      const added = Math.max(0, target - committedBefore)
      committed[pos] = Number((committedBefore + added).toFixed(2))
      potBb = Number((potBb + added).toFixed(2))
      if (target > highestBet + 1e-6) {
        const increment = target - highestBet
        if (increment >= lastFullRaise - CHIP_EPSILON_BB) lastFullRaise = increment
        highestBet = target
        lastAggressorPos = pos
        const nextPending: number[] = []
        for (let offset = 1; offset < n; offset++) {
          const j = (seatIdx + offset) % n
          const candidate = seats[j]!
          if (!folded.has(candidate) && (committed[candidate] ?? 0) < startStack(candidate) - 1e-6) {
            nextPending.push(j)
          }
        }
        pending = nextPending
      }
      lastActionBySeat[pos] = upper === 'RAI' || upper === 'AI' ? 'Allin' : tok
    }

    if (kind !== 'fold') lastActed[pos] = highestBet
    const committedAfterBb = committed[pos] ?? 0
    const stackAfterBb = Math.max(0, Number((seatCap - committedAfterBb).toFixed(2)))
    tokens.push(tok)
    steps.push({
      index: steps.length,
      pos,
      roleLabel,
      code: tok,
      kind,
      potBeforeBb,
      potAfterBb: Number(potBb.toFixed(2)),
      stackBeforeBb,
      stackAfterBb,
      toCallBeforeBb,
      committedAfterBb,
      highestBetAfterBb: Number(highestBet.toFixed(2)),
      prefix,
    })

    const remaining = seats.filter((s) => !folded.has(s))
    if (remaining.length <= 1) {
      closed = true
      reason = 'fold'
      pending = []
      break
    }
    if (pending.length === 0) {
      closed = true
      reason = hasAggression ? 'call' : 'check_check'
      break
    }
  }

  invalidAction ??= rawTokens[tokens.length]
  const activePositions = seats.filter((s) => !folded.has(s))
  const actorPos = closed ? null : seats[pending[0] ?? 0] ?? null
  const actorCommitted = actorPos ? (committed[actorPos] ?? 0) : 0
  const actorCap = actorPos ? startStack(actorPos) : 0
  const facingBetBb =
    actorPos && !closed ? Math.max(0, Number((Math.min(actorCap, highestBet) - actorCommitted).toFixed(2))) : 0
  const canRaise = actorPos !== null && facingBetBb > 0 && actorCap > highestBet + CHIP_EPSILON_BB &&
    canIncreasePrice(lastActed[actorPos], highestBet, lastFullRaise) &&
    activePositions.some((pos) => pos !== actorPos && startStack(pos) > (committed[pos] ?? 0) + CHIP_EPSILON_BB)
  const remainingBySeat = Object.fromEntries(
    seats.map((p) => [p, Math.max(0, Number((startStack(p) - (committed[p] ?? 0)).toFixed(2)))]),
  )

  return {
    seats,
    tokens,
    normalized: tokens.join('-'),
    steps,
    folded,
    committed,
    remainingBySeat,
    lastActionBySeat,
    startPotBb,
    potBb: Number(potBb.toFixed(2)),
    highestBet: Number(highestBet.toFixed(2)),
    lastActed, lastFullRaise, potLimit,
    hasAggression,
    lastAggressorPos,
    actorPos,
    activePositions,
    closed,
    reason,
    facingBetBb,
    canRaise,
    ...(invalidAction ? { invalidAction } : {}),
  }
}

function replayStreet(actions: string, source: readonly string[] | PostflopStreetSimulation) {
  if (!('startPotBb' in source)) return simulatePostflopStreet(actions, source)
  const stacks = Object.fromEntries(source.seats.map(pos => [pos, source.remainingBySeat[pos]! + source.committed[pos]!]))
  return simulatePostflopStreet(actions, source.seats, source.startPotBb, stacks, source.potLimit)
}

export function analyzeStreetActions(
  actionsStr: string,
  playersOrSeats?: number | readonly string[] | PostflopStreetSimulation,
): StreetActionAnalysis {
  const seats =
    typeof playersOrSeats === 'number'
      ? Array.from({ length: Math.max(2, Math.trunc(playersOrSeats)) }, (_, i) => `P${i}`)
      : playersOrSeats
  const sim = replayStreet(actionsStr, seats ?? ['OOP', 'IP'])
  return {
    tokens: sim.tokens,
    normalized: sim.normalized,
    closed: sim.closed,
    reason: sim.reason,
    hasAggression: sim.hasAggression,
  }
}

export function ensureClosedNonFoldStreet(
  rawActs: string,
  streetSeats: readonly string[] | PostflopStreetSimulation,
  defaultBetCode?: string,
): string {
  const sim = replayStreet(rawActs, streetSeats)
  const seats = sim.seats
  if (sim.closed && sim.reason !== 'fold') return sim.normalized
  if (sim.tokens.length === 0 || sim.reason === 'fold') {
    const fallback = !defaultBetCode ? seats.map(() => 'X')
      : seats.length === 2 ? ['X', defaultBetCode, 'C'] : [defaultBetCode, ...seats.slice(1).map(() => 'C')]
    return replayStreet(fallback.join('-'), streetSeats).normalized
  }
  const tokens = [...sim.tokens]
  const fillCode = sim.hasAggression ? 'C' : 'X'
  for (let guard = 0; guard < seats.length + 2; guard++) {
    tokens.push(fillCode)
    const nextSim = replayStreet(tokens.join('-'), streetSeats)
    if (nextSim.closed) return nextSim.normalized
  }
  return Array.from({ length: seats.length }, () => 'X').join('-')
}
