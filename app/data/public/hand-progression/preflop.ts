import type { PreflopActionAnalysis, PreflopStepInfo } from './types.ts'
import { getTableSeatsForPlayers } from './positions.ts'
import { NL25_SB_COMPLETE_PROFILE } from '../nl25-game-modes.ts'
import type { SpotAction } from '../gto-library-types.ts'
import { CHIP_EPSILON_BB, canIncreasePrice, canRaiseTo } from './raise-rules.ts'

function classifyCodeKind(code: string): SpotAction['kind'] {
  if (code === 'F') return 'fold'
  if (code === 'C') return 'call'
  if (code === 'X') return 'check'
  if (code.startsWith('RAI') || code === 'AI') return 'allin'
  return 'raise'
}

/** Live chips for this betting round, including posted blinds and excluding dead antes. */
export function preflopStackCapBb(round: PreflopActionAnalysis, pos: string) {
  return Number((round.remainingBySeat[pos]! + round.committed[pos]!).toFixed(2))
}

export function analyzePreflopActions(
  preflopActions: string,
  playersCount = 6,
  depthBb = 100,
  gametype?: string,
): PreflopActionAnalysis {
  const seats = getTableSeatsForPlayers(playersCount)
  const n = seats.length
  const gt = String(gametype ?? '')
  const isStraddle = /straddle/i.test(gt)
  const anteTotalBb = isStraddle ? 0.5 : /ante|pko/i.test(gt) ? 1.0 : 0.0
  const stackCap = Math.max(1, Number(depthBb) || 100)
  const sbIdx = n === 2 ? 0 : n - 2
  const bbIdx = n === 2 ? 1 : n - 1
  const capForSeat = (idx: number) => Math.max(0.5, idx === bbIdx ? stackCap - anteTotalBb : stackCap)
  const committed: Record<string, number> = Object.fromEntries(seats.map((s) => [s, 0]))
  const lastActionBySeat: Record<string, string> = {}

  committed[seats[sbIdx]!] = Math.min(capForSeat(sbIdx), 0.5)
  committed[seats[bbIdx]!] = Math.min(capForSeat(bbIdx), 1.0)
  if (isStraddle && n >= 3) {
    committed[seats[0]!] = Math.min(capForSeat(0), 2.0)
  }

  let potBb = Number(
    (
      anteTotalBb +
      Object.values(committed).reduce((acc, v) => acc + v, 0)
    ).toFixed(2),
  )
  let highestBet = Math.min(stackCap, isStraddle && n >= 3 ? 2.0 : 1.0)
  let raisesCount = 0
  let lastFullRaise = isStraddle ? 2 : 1
  const lastActed: Record<string, number | undefined> = {}
  const potLimit = /^PLO/i.test(gt)
  const allowColdCall = gt !== 'Cash6mSimple_6mNL50R50'
  const allowLimp = gt !== 'Spins3mGeneral_NoLimp' && gt !== NL25_SB_COMPLETE_PROFILE
  let invalidAction: string | undefined
  let lastAggressorPos: string | null = isStraddle && n >= 3 ? seats[0]! : null
  const folded = new Set<string>()
  let pending: number[] =
    isStraddle && n >= 3
      ? Array.from({ length: n }, (_, k) => (1 + k) % n)
      : seats.map((_, idx) => idx)

  const rawTokens = String(preflopActions ?? '')
    .split('-')
    .map((t) => t.trim())
    .filter(Boolean)

  const steps: PreflopStepInfo[] = []
  const tokens: string[] = []
  let closed = false
  let closeReason: 'fold' | 'call' | null = null
  let winnerPos: string | null = null
  let disallowedOpeningLimp: string | undefined

  for (let i = 0; i < rawTokens.length; i++) {
    if (pending.length === 0) break
    if (!allowLimp && raisesCount === 0 && rawTokens[i]!.toUpperCase() === 'C' &&
      (gt !== NL25_SB_COMPLETE_PROFILE || pending[0] !== sbIdx)) {
      disallowedOpeningLimp = seats[pending[0]!]
      break
    }
    const seatIdx = pending[0]!
    const pos = seats[seatIdx]!
    const raw = rawTokens[i]!
    const upper = raw.toUpperCase()
    const tok = upper === 'X' || upper === 'F' || upper === 'C' || upper === 'RAI' || upper === 'AI' ? upper : raw
    const kind = classifyCodeKind(tok)
    const prefix = tokens.join('-')
    const stackBeforeBb = Math.max(0, Number((capForSeat(seatIdx) - (committed[pos] ?? 0)).toFixed(2)))

    const seatCap = capForSeat(seatIdx)
    const already = committed[pos] ?? 0
    const toCall = Math.max(0, Math.min(seatCap, highestBet) - already)
    const aggressive = kind === 'raise' || kind === 'allin'
    const target = kind === 'allin' ? seatCap : Number(tok.slice(1))
    const maxTarget = potLimit ? Math.min(seatCap, highestBet + potBb + toCall) : seatCap
    const opponentCanAct = seats.some((other, idx) => idx !== seatIdx && !folded.has(other) &&
      capForSeat(idx) > (committed[other] ?? 0) + CHIP_EPSILON_BB)
    const valid = aggressive
      ? (kind === 'allin' || /^R\d+(?:\.\d{1,2})?$/i.test(tok)) && opponentCanAct &&
        canIncreasePrice(lastActed[pos], highestBet, lastFullRaise) &&
        canRaiseTo(target, seatCap, highestBet, lastFullRaise, maxTarget)
      : upper === 'X' ? toCall <= CHIP_EPSILON_BB
        : (upper === 'F' || upper === 'C') && toCall > CHIP_EPSILON_BB && (kind !== 'call' || allowColdCall || raisesCount === 0 || already > 0 || lastActed[pos] !== undefined)
    if (!valid) {
      invalidAction = tok
      break
    }
    pending.shift()

    if (upper === 'F') {
      folded.add(pos)
      lastActionBySeat[pos] = 'Fold'
    } else if (upper === 'X') {
      lastActionBySeat[pos] = 'Check'
    } else if (upper === 'C') {
      const target = Math.min(capForSeat(seatIdx), highestBet)
      const added = Math.max(0, target - (committed[pos] ?? 0))
      committed[pos] = Number(((committed[pos] ?? 0) + added).toFixed(2))
      potBb = Number((potBb + added).toFixed(2))
      lastActionBySeat[pos] = 'Call'
    } else {
      const added = Math.max(0, target - (committed[pos] ?? 0))
      committed[pos] = Number(((committed[pos] ?? 0) + added).toFixed(2))
      potBb = Number((potBb + added).toFixed(2))
      if (target > highestBet + 1e-6) {
        const increment = target - highestBet
        if (increment >= lastFullRaise - CHIP_EPSILON_BB) lastFullRaise = increment
        highestBet = target
        raisesCount++
        lastAggressorPos = pos
        const nextPending: number[] = []
        for (let offset = 1; offset < n; offset++) {
          const j = (seatIdx + offset) % n
          const candidate = seats[j]!
          if (!folded.has(candidate) && (committed[candidate] ?? 0) < capForSeat(j) - 1e-6) {
            nextPending.push(j)
          }
        }
        pending = nextPending
      }
      lastActionBySeat[pos] = upper === 'RAI' || upper === 'AI' ? 'Allin' : tok
    }

    if (kind !== 'fold') lastActed[pos] = highestBet
    tokens.push(tok)
    steps.push({
      index: steps.length,
      pos,
      code: tok,
      kind,
      potBb: Number(potBb.toFixed(2)),
      stackBeforeBb,
      committedAfter: committed[pos] ?? 0,
      highestBetAfter: highestBet,
      prefix,
    })

    const remaining = seats.filter((s) => !folded.has(s))
    if (remaining.length <= 1) {
      closed = true
      closeReason = 'fold'
      winnerPos = remaining[0] ?? null
      pending = []
      break
    }

    const activeUnmatched = remaining.some(
      (s) => (committed[s] ?? 0) < highestBet - 1e-6 && (committed[s] ?? 0) < capForSeat(seats.indexOf(s)) - 1e-6,
    )
    if (pending.length === 0 && !activeUnmatched) {
      closed = true
      closeReason = 'call'
      break
    }
  }

  if (!disallowedOpeningLimp) invalidAction ??= rawTokens[tokens.length]
  const activePositions = seats.filter((s) => !folded.has(s))
  const actorPos = closed ? null : seats[pending[0] ?? 0] ?? null
  const villainPos =
    lastAggressorPos && lastAggressorPos !== actorPos
      ? lastAggressorPos
      : actorPos !== 'BB'
        ? 'BB'
        : (activePositions.find((p) => p !== actorPos) ?? 'SB')
  const remainingBySeat: Record<string, number> = Object.fromEntries(
    seats.map((s, idx) => [s, Math.max(0, Number((capForSeat(idx) - (committed[s] ?? 0)).toFixed(2)))]),
  )

  const unmatchedBb = actorPos ? Number((highestBet - committed[actorPos]!).toFixed(2)) : 0

  return {
    seats,
    tokens,
    normalized: tokens.join('-'),
    steps,
    folded,
    committed,
    remainingBySeat,
    lastActionBySeat,
    potBb: Number(potBb.toFixed(2)),
    highestBet: Number(highestBet.toFixed(2)),
    facingBetBb: actorPos ? Math.min(remainingBySeat[actorPos]!, Math.max(0, unmatchedBb)) : 0,
    raisesCount,
    lastAggressorPos,
    actorPos,
    villainPos,
    activePositions,
    closed,
    closeReason,
    winnerPos,
    readyForFlop: closed && closeReason === 'call',
    ...(invalidAction ? { invalidAction } : {}),
    ...(disallowedOpeningLimp ? { disallowedOpeningLimp } : {}),
  }
}
