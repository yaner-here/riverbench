import type { SpotAction } from './gto-library-types.ts'
import { NL25_SB_COMPLETE_PROFILE } from './nl25-game-modes.ts'

export type StreetCloseReason = 'check_check' | 'call' | 'fold' | null

export interface StreetActionAnalysis {
  tokens: string[]
  normalized: string
  closed: boolean
  reason: StreetCloseReason
  hasAggression: boolean
}

export interface CurrentStreetStatus {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  boardCount: number
  actionsStr: string
  analysis: StreetActionAnalysis
  closed: boolean
  reason: StreetCloseReason
  needsNextStreetCard: boolean
  nextStreet: 'flop' | 'turn' | 'river' | null
  isHandComplete: boolean
}

export interface PreflopStepInfo {
  index: number
  pos: string
  code: string
  kind: SpotAction['kind']
  potBb: number
  stackBeforeBb: number
  committedAfter: number
  highestBetAfter: number
  prefix: string
}

export interface PreflopActionAnalysis {
  seats: string[]
  tokens: string[]
  normalized: string
  steps: PreflopStepInfo[]
  folded: Set<string>
  committed: Record<string, number>
  remainingBySeat: Record<string, number>
  lastActionBySeat: Record<string, string>
  potBb: number
  highestBet: number
  raisesCount: number
  lastAggressorPos: string | null
  actorPos: string | null
  villainPos: string
  activePositions: string[]
  closed: boolean
  closeReason: 'fold' | 'call' | null
  winnerPos: string | null
  readyForFlop: boolean
  invalidAction?: string
  disallowedOpeningLimp?: string
}

export interface PostflopStepInfo {
  index: number
  pos: string
  roleLabel: string
  code: string
  kind: SpotAction['kind']
  potBeforeBb: number
  potAfterBb: number
  stackBeforeBb: number
  stackAfterBb: number
  toCallBeforeBb: number
  committedAfterBb: number
  highestBetAfterBb: number
  prefix: string
}

export interface PostflopStreetSimulation {
  seats: string[]
  tokens: string[]
  normalized: string
  steps: PostflopStepInfo[]
  folded: Set<string>
  committed: Record<string, number>
  remainingBySeat: Record<string, number>
  lastActionBySeat: Record<string, string>
  startPotBb: number
  potBb: number
  highestBet: number
  potLimit: boolean
  lastFullRaise: number
  lastActed: Record<string, number | undefined>
  hasAggression: boolean
  lastAggressorPos: string | null
  actorPos: string | null
  activePositions: string[]
  closed: boolean
  reason: StreetCloseReason
  facingBetBb: number
  canRaise: boolean
  invalidAction?: string
}

export interface HandProgressionState {
  gametype: string
  board: string
  preflop: PreflopActionAnalysis
  isMultiwayPreflop: boolean
  flopStartSeats: string[]
  flopStartPotBb: number
  flopStartStacks: Record<string, number>
  flop: PostflopStreetSimulation
  turn: PostflopStreetSimulation
  river: PostflopStreetSimulation
  street: 'preflop' | 'flop' | 'turn' | 'river'
  currentPotBb: number
  currentActivePositions: string[]
  allFoldedPositions: Set<string>
  remainingBySeat: Record<string, number>
  currentStreetCommittedBySeat: Record<string, number>
  actorPos: string | null
  villainPos: string
  facingBetBb: number
  actorStreetStartStackBb: number
  actorStackBeforeBb: number
  currentEffectiveStackBb: number
  potType: string
}

export const RANKS_DESC = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const

export const SUITS = ['s', 'h', 'd', 'c'] as const

export function parseBoardCards(boardStr: string): Array<{ rank: string; suit: 's' | 'h' | 'd' | 'c'; code: string }> {
  const clean = String(boardStr ?? '')
    .replace(/\s+/g, '')
    .trim()
  const out: Array<{ rank: string; suit: 's' | 'h' | 'd' | 'c'; code: string }> = []
  for (let i = 0; i + 1 < clean.length && out.length < 5; i += 2) {
    const r = clean[i]!.toUpperCase()
    const s = clean[i + 1]!.toLowerCase()
    if ('AKQJT98765432'.includes(r) && (s === 's' || s === 'h' || s === 'd' || s === 'c')) {
      const code = r + s
      if (!out.some((x) => x.code === code)) out.push({ rank: r, suit: s, code })
    }
  }
  return out
}

export function formatBoardCompact(cardsList: readonly string[]): string {
  return cardsList.map((c) => c.trim()).filter(Boolean).join('')
}

export const POSTFLOP_SEAT_ORDER = ['SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN'] as const
export const DEFAULT_HOLDEM_BET_PCTS = [33, 75, 125] as const

export function orderPostflopPositions(positions: readonly string[]): string[] {
  return [...positions].sort((a, b) => {
    const ia = POSTFLOP_SEAT_ORDER.indexOf(a as (typeof POSTFLOP_SEAT_ORDER)[number])
    const ib = POSTFLOP_SEAT_ORDER.indexOf(b as (typeof POSTFLOP_SEAT_ORDER)[number])
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
}

export function holdemActorRole(actorPos: string, villainPos: string): 'OOP' | 'IP' {
  if (actorPos === 'OOP' || actorPos === 'IP') return actorPos
  if (villainPos === 'OOP') return 'IP'
  if (villainPos === 'IP') return 'OOP'
  return orderPostflopPositions([actorPos, villainPos])[1] === actorPos ? 'IP' : 'OOP'
}

export function formatPostflopSeatLabel(seatPos: string): string {
  if (seatPos === 'OOP') return '玩家 1'
  if (seatPos === 'IP') return '玩家 2'
  return seatPos
}

function classifyPostflopActionKind(code: string): SpotAction['kind'] {
  const upper = code.toUpperCase()
  if (upper === 'F') return 'fold'
  if (upper === 'C') return 'call'
  if (upper === 'X') return 'check'
  if (upper.startsWith('RAI') || upper === 'AI') return 'allin'
  if (upper.startsWith('B')) return 'bet'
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

const CHIP_EPSILON_BB = 1e-6

function canIncreasePrice(lastActed: number | undefined, price: number, minIncrement: number) {
  return lastActed === undefined || price - lastActed >= minIncrement - CHIP_EPSILON_BB
}

function canRaiseTo(target: number, cap: number, price: number, minIncrement: number, maxTarget: number) {
  return target > price + CHIP_EPSILON_BB && target <= maxTarget + CHIP_EPSILON_BB &&
    (target >= price + minIncrement - CHIP_EPSILON_BB || Math.abs(target - cap) < CHIP_EPSILON_BB)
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
    const kind = classifyPostflopActionKind(tok)
    const prefix = tokens.join('-')
    const potBeforeBb = Number(potBb.toFixed(2))
    const committedBefore = committed[pos] ?? 0
    const stackBeforeBb = Math.max(0, Number((seatCap - committedBefore).toFixed(2)))
    const toCallBeforeBb = Math.max(0, Number((Math.min(seatCap, highestBet) - committedBefore).toFixed(2)))
    const aggressive = kind === 'bet' || kind === 'raise' || kind === 'allin'
    const minimum = Math.max(1, lastFullRaise)
    const maxTarget = potLimit ? Math.min(seatCap, highestBet + potBb + toCallBeforeBb) : seatCap
    const target = kind === 'raise' ? Number(tok.slice(1)) :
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

export function getUnusedDeckCards(boardStr: string): string[] {
  const used = new Set(parseBoardCards(boardStr).map((c) => c.code))
  const out: string[] = []
  for (const r of RANKS_DESC) {
    for (const s of SUITS) {
      const code = `${r}${s}`
      if (!used.has(code)) out.push(code)
    }
  }
  return out
}

export function pickRandomNextBoardCard(boardStr: string, rng: () => number = Math.random): string | null {
  const pool = getUnusedDeckCards(boardStr)
  if (pool.length === 0) return null
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)))
  return pool[idx] ?? null
}

export function pickRandomFlopBoard(rng: () => number = Math.random): string {
  const pool = [...getUnusedDeckCards('')]
  const picked: string[] = []
  for (let i = 0; i < 3 && pool.length > 0; i++) {
    const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)))
    picked.push(pool[idx]!)
    pool.splice(idx, 1)
  }
  return picked.join('')
}

export function getTableSeatsForPlayers(playersCount = 6): string[] {
  if (playersCount === 2) return ['BTN', 'BB']
  if (playersCount === 3) return ['BTN', 'SB', 'BB']
  if (playersCount === 4) return ['CO', 'BTN', 'SB', 'BB']
  if (playersCount === 5) return ['HJ', 'CO', 'BTN', 'SB', 'BB']
  if (playersCount === 8) return ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']
  if (playersCount === 9) return ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']
  return ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']
}

export function inferPlayersCountFromGametype(gametype: string): number {
  const id = String(gametype ?? '')
  if (/Hu|2m/i.test(id)) return 2
  if (/3m|Spins/i.test(id)) return 3
  if (/4m/i.test(id)) return 4
  if (/8m/i.test(id)) return 8
  if (/9m/i.test(id)) return 9
  return 6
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

export function simulateHandProgression(params: {
  gametype: string
  depth: string | number
  playersCount?: number
  preflopActions?: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  board?: string
  fallbackPotBb?: number
  fallbackStackBb?: number
}): HandProgressionState {
  const depthVal = Math.max(1, Number(params.depth) || 100)
  const playersCount = params.playersCount ?? inferPlayersCountFromGametype(params.gametype)
  const preflop = analyzePreflopActions(params.preflopActions ?? '', playersCount, depthVal, params.gametype)
  const boardCount = parseBoardCards(params.board ?? '').length

  let flopStartSeats: string[]
  let flopStartPotBb: number
  let flopStartStacks: Record<string, number>

  if (preflop.readyForFlop && preflop.activePositions.length >= 2) {
    flopStartSeats = orderPostflopPositions(preflop.activePositions)
    flopStartPotBb = preflop.potBb
    flopStartStacks = { ...preflop.remainingBySeat }
  } else {
    if (preflop.activePositions.length >= 2) {
      const ordered = orderPostflopPositions(preflop.activePositions)
      flopStartSeats = [ordered[0]!, ordered[ordered.length - 1]!]
    } else {
      flopStartSeats = ['OOP', 'IP']
    }
    flopStartPotBb =
      params.fallbackPotBb ?? (preflop.tokens.length > 0 ? preflop.potBb : 6)
    const customStack = params.fallbackStackBb ?? depthVal
    flopStartStacks = Object.fromEntries(flopStartSeats.map((s) => [s, customStack]))
  }

  const isMultiwayPreflop = preflop.readyForFlop && flopStartSeats.length >= 3
  const basePotType =
    preflop.raisesCount === 0
      ? preflop.steps.some((s) => s.kind === 'call')
        ? 'Limped'
        : 'Unopened'
      : preflop.raisesCount === 1
        ? 'SRP'
        : preflop.raisesCount === 2
          ? '3bet'
          : '4bet+'

  const potLimit = /^PLO/i.test(params.gametype)
  const flop =
    boardCount >= 3
      ? simulatePostflopStreet(params.flopActions ?? '', flopStartSeats, flopStartPotBb, flopStartStacks, potLimit)
      : simulatePostflopStreet('', flopStartSeats, flopStartPotBb, flopStartStacks, potLimit)

  const turn =
    boardCount >= 4 && flop.reason !== 'fold'
      ? simulatePostflopStreet(params.turnActions ?? '', flop.activePositions, flop.potBb, flop.remainingBySeat, potLimit)
      : simulatePostflopStreet('', flop.activePositions, flop.potBb, flop.remainingBySeat, potLimit)

  const river =
    boardCount >= 5 && flop.reason !== 'fold' && turn.reason !== 'fold'
      ? simulatePostflopStreet(params.riverActions ?? '', turn.activePositions, turn.potBb, turn.remainingBySeat, potLimit)
      : simulatePostflopStreet('', turn.activePositions, turn.potBb, turn.remainingBySeat, potLimit)

  for (const [round, action, dealt] of [
    [flop, params.flopActions, boardCount >= 3],
    [turn, params.turnActions, boardCount >= 4 && flop.closed && flop.reason !== 'fold'],
    [river, params.riverActions, boardCount >= 5 && turn.closed && turn.reason !== 'fold' && flop.reason !== 'fold'],
  ] as const) {
    if (!dealt && action?.trim()) round.invalidAction ??= action.split('-')[0]
  }
  const street: HandProgressionState['street'] =
    boardCount < 3
      ? 'preflop'
      : boardCount === 3 || flop.reason === 'fold'
        ? 'flop'
        : boardCount === 4 || turn.reason === 'fold'
          ? 'turn'
          : 'river'

  const allFoldedPositions = new Set<string>(preflop.folded)
  if (boardCount >= 3) {
    for (const p of flop.folded) allFoldedPositions.add(p)
  }
  if (boardCount >= 4 && flop.reason !== 'fold') {
    for (const p of turn.folded) allFoldedPositions.add(p)
  }
  if (boardCount >= 5 && flop.reason !== 'fold' && turn.reason !== 'fold') {
    for (const p of river.folded) allFoldedPositions.add(p)
  }

  if (street === 'preflop') {
    const actor = preflop.actorPos
    const actorIdx = actor ? preflop.seats.indexOf(actor) : -1
    const actorRemaining = actor ? (preflop.remainingBySeat[actor] ?? depthVal) : depthVal
    return {
      gametype: params.gametype, board: params.board ?? '',
      preflop,
      isMultiwayPreflop,
      flopStartSeats,
      flopStartPotBb,
      flopStartStacks,
      flop,
      turn,
      river,
      street: 'preflop',
      currentPotBb: preflop.potBb,
      currentActivePositions: preflop.activePositions,
      allFoldedPositions,
      remainingBySeat: Object.fromEntries(
        preflop.seats.map((s) => [s, Number((preflop.remainingBySeat[s] ?? depthVal).toFixed(2))]),
      ),
      currentStreetCommittedBySeat: preflop.committed,
      actorPos: actor,
      villainPos: preflop.villainPos,
      facingBetBb:
        actor && !preflop.closed
          ? Math.max(0, Number((preflop.highestBet - (preflop.committed[actor] ?? 0)).toFixed(2)))
          : 0,
      actorStreetStartStackBb: actorIdx >= 0 ? depthVal : depthVal,
      actorStackBeforeBb: Number(actorRemaining.toFixed(2)),
      currentEffectiveStackBb: Number(actorRemaining.toFixed(2)),
      potType: basePotType,
    }
  }

  const activeSim = street === 'flop' ? flop : street === 'turn' ? turn : river
  const streetStartStacks =
    street === 'flop' ? flopStartStacks : street === 'turn' ? flop.remainingBySeat : turn.remainingBySeat
  const remainingBySeat: Record<string, number> = {}
  for (const s of preflop.seats) {
    if (activeSim.remainingBySeat[s] !== undefined) {
      remainingBySeat[s] = Number(activeSim.remainingBySeat[s]!.toFixed(2))
    } else if (turn.remainingBySeat[s] !== undefined && boardCount >= 4) {
      remainingBySeat[s] = Number(turn.remainingBySeat[s]!.toFixed(2))
    } else if (flop.remainingBySeat[s] !== undefined) {
      remainingBySeat[s] = Number(flop.remainingBySeat[s]!.toFixed(2))
    } else {
      remainingBySeat[s] = Number((preflop.remainingBySeat[s] ?? depthVal).toFixed(2))
    }
  }
  for (const [k, v] of Object.entries(activeSim.remainingBySeat)) {
    if (remainingBySeat[k] === undefined) remainingBySeat[k] = Number(v.toFixed(2))
  }

  const activeList = activeSim.activePositions
  const actorPos = activeSim.actorPos
  const primaryVillain =
    activeSim.lastAggressorPos && activeSim.lastAggressorPos !== actorPos && activeList.includes(activeSim.lastAggressorPos)
      ? activeSim.lastAggressorPos
      : preflop.lastAggressorPos &&
          preflop.lastAggressorPos !== actorPos &&
          activeList.includes(preflop.lastAggressorPos)
        ? preflop.lastAggressorPos
        : actorPos === activeList[activeList.length - 1]
          ? (activeList[0] ?? 'OOP')
          : (activeList[activeList.length - 1] ?? 'IP')

  const actorStreetStart = actorPos
    ? (streetStartStacks[actorPos] ?? depthVal)
    : (activeList[0] ? (streetStartStacks[activeList[0]] ?? depthVal) : depthVal)
  const otherMaxStreetStart = activeList
    .filter((p) => p !== actorPos)
    .reduce((mx, p) => Math.max(mx, streetStartStacks[p] ?? 0), 0)
  const effectiveStreetStart =
    otherMaxStreetStart > 0 ? Math.min(actorStreetStart, otherMaxStreetStart) : actorStreetStart
  const actorNowRemaining = actorPos
    ? (activeSim.remainingBySeat[actorPos] ?? effectiveStreetStart)
    : Math.max(
        0,
        ...activeList.map((p) => activeSim.remainingBySeat[p] ?? 0),
      )

  const potType =
    activeList.length >= 3 ? `${activeList.length}人底池 · ${basePotType}` : basePotType

  return {
    gametype: params.gametype, board: params.board ?? '',
    preflop,
    isMultiwayPreflop,
    flopStartSeats,
    flopStartPotBb,
    flopStartStacks,
    flop,
    turn,
    river,
    street,
    currentPotBb: activeSim.potBb,
    currentActivePositions: activeList,
    allFoldedPositions,
    remainingBySeat,
    currentStreetCommittedBySeat: activeSim.committed,
    actorPos,
    villainPos: primaryVillain,
    facingBetBb: activeSim.facingBetBb,
    actorStreetStartStackBb: Number(Math.max(0, effectiveStreetStart).toFixed(2)),
    actorStackBeforeBb: Number(Math.max(0, actorNowRemaining).toFixed(2)),
    currentEffectiveStackBb: Number(Math.max(0, actorNowRemaining).toFixed(2)),
    potType,
  }
}

export function derivePreflopRangeForSeat(pf: PreflopActionAnalysis, pos: string): string {
  if (pf.raisesCount === 0) {
    // Limped / multi-way limped pot
    if (pos === 'BB') {
      return '99,88,77,66,55,44,33,22,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,K8s,QJs,QTs,Q9s,JTs,J9s,T9s,T8s,98s,97s,87s,86s,76s,75s,65s,64s,54s,AJo,ATo,A9o,KQo,KJo,KTo,QJo,QTo,JTo,T9o,98o'
    }
    return 'TT,99,88,77,66,55,44,33,22,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,98s,87s,76s,65s,54s,AQo,AJo,ATo,KQo,KJo,QJo,JTo'
  }
  if (pf.raisesCount === 1) {
    if (pos === pf.lastAggressorPos) {
      if (pos === 'UTG' || pos === 'UTG+1' || pos === 'MP') {
        return 'AA,KK,QQ,JJ,TT,99,88,77,66,AKs,AQs,AJs,ATs,A5s,A4s,KQs,KJs,KTs,QJs,QTs,JTs,T9s,98s,AKo,AQo,AJo,KQo'
      }
      return 'AA,KK,QQ,JJ,TT,99,88,77,66,55,44,33,22,AKs,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,QJs,QTs,Q9s,JTs,J9s,T9s,98s,87s,76s,65s,54s,AKo,AQo,AJo,ATo,KQo,KJo,QJo'
    }
    const raiseIndex = pf.steps.findIndex((step) => step.kind === 'raise' || step.kind === 'allin')
    const calls = pf.steps.filter((step) => step.pos === pos && step.kind === 'call')
    const calledRaise = raiseIndex >= 0 && calls.some((step) => step.index > raiseIndex)
    const limpCalled = calledRaise && calls.some((step) => step.index < raiseIndex)
    // Heuristic weights for premium hands retained in limp-calls and blind flats.
    const premiumWeight = limpCalled ? 0.1 : calledRaise && (pos === 'SB' || pos === 'BB') ? 0.05 : 0
    const premiums = premiumWeight > 0
      ? ['AA', 'KK', 'QQ', 'AKs', 'AKo'].map((hand) => `${hand}:${premiumWeight},`).join('')
      : ''
    const callerRange = pos === 'BB'
      ? 'JJ,TT,99,88,77,66,55,44,33,22,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,K8s,QJs,QTs,Q9s,JTs,J9s,T9s,T8s,98s,87s,76s,65s,54s,AQo,AJo,ATo,KQo,KJo,QJo,JTo'
      : 'JJ,TT,99,88,77,66,55,44,33,22,AQs,AJs,ATs,A9s,A5s,A4s,KQs,KJs,KTs,QJs,QTs,JTs,T9s,98s,87s,76s,65s,AQo,AJo,KQo'
    return premiums + callerRange
  }
  if (pf.raisesCount === 2) {
    return 'AA,KK,QQ,JJ,TT,99,88,77,AKs,AQs,AJs,ATs,A5s,A4s,KQs,KJs,QJs,JTs,T9s,98s,AKo,AQo'
  }
  return 'AA,KK,QQ,JJ,TT,AKs,AQs,A5s,AKo'
}

export const UNMODELED_HOLDEM_COMBO_WEIGHT = 0.001

export function estimateStudyPreflopRangeForSeat(pf: PreflopActionAnalysis, pos: string): string {
  if (!pf.steps.some((step) => step.pos === pos)) return '*'
  return `*:${UNMODELED_HOLDEM_COMBO_WEIGHT},${derivePreflopRangeForSeat(pf, pos)}`
}

export function derivePostflopRangesFromPreflop(
  pf: PreflopActionAnalysis,
  actorPos: string,
  villainPos: string,
): { oopRange: string; ipRange: string } {
  const ordered = orderPostflopPositions([actorPos, villainPos])
  const oopSeat = ordered[0] ?? actorPos
  const ipSeat = ordered[ordered.length - 1] ?? villainPos
  return {
    oopRange: derivePreflopRangeForSeat(pf, oopSeat),
    ipRange: derivePreflopRangeForSeat(pf, ipSeat),
  }
}

export function streetStatusFromProgression(boardCount: number, hand: HandProgressionState): CurrentStreetStatus {
  const street = hand.street
  if (street === 'preflop') {
    const pf = hand.preflop
    const analysis: StreetActionAnalysis = {
      tokens: pf.tokens,
      normalized: pf.normalized,
      closed: pf.closed,
      reason: pf.closeReason,
      hasAggression: pf.raisesCount > 0,
    }
    return {
      street, boardCount, analysis,
      actionsStr: pf.normalized, closed: pf.closed, reason: pf.closeReason,
      needsNextStreetCard: pf.readyForFlop,
      nextStreet: pf.readyForFlop ? 'flop' : null,
      isHandComplete: pf.closed && pf.closeReason === 'fold',
    }
  }
  const sim = hand[street]
  const analysis: StreetActionAnalysis = {
    tokens: sim.tokens,
    normalized: sim.normalized,
    closed: sim.closed,
    reason: sim.reason,
    hasAggression: sim.hasAggression,
  }
  const endsStreet = sim.closed && (sim.reason === 'check_check' || sim.reason === 'call')
  const nextStreet = !endsStreet ? null : street === 'flop' ? 'turn' : street === 'turn' ? 'river' : null
  return {
    street, boardCount, analysis, nextStreet,
    actionsStr: sim.normalized, closed: sim.closed, reason: sim.reason,
    needsNextStreetCard: nextStreet !== null,
    isHandComplete: sim.closed && (street === 'river' || sim.reason === 'fold'),
  }
}

export function getCurrentStreetStatus(params: {
  board: string
  preflopActions?: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  playersCount?: number
  depth?: string | number
  gametype?: string
}): CurrentStreetStatus {
  const hand = simulateHandProgression({ ...params, gametype: params.gametype ?? '', depth: params.depth ?? 100 })
  return streetStatusFromProgression(parseBoardCards(params.board).length, hand)
}

function classifyCodeKind(code: string): SpotAction['kind'] {
  if (code === 'F') return 'fold'
  if (code === 'C') return 'call'
  if (code === 'X') return 'check'
  if (code.startsWith('RAI') || code === 'AI') return 'allin'
  return 'raise'
}

// Native compact games use milli-BB. Reconstruct the two remaining seats and
// keep the contributions of players who folded in the external dead pot.
export function headsUpBettingNode(state: HandProgressionState) {
  if (state.street === 'preflop' || !state.preflop.readyForFlop || state.currentActivePositions.length !== 2 || !state.actorPos) return
  const round = state[state.street]
  const chips = (bb: number) => Math.round(1000 * bb)
  const ante = chips(state.preflop.potBb) - Object.values(state.preflop.committed).reduce((sum, bb) => sum + chips(bb), 0)
  const seats = state.currentActivePositions.map(pos => {
    const dead = pos === 'BB' ? ante : 0
    const street = chips(round.committed[pos]!)
    let committed = dead + chips(state.preflop.committed[pos]!)
    for (const name of ['flop', 'turn', 'river'] as const) {
      committed += chips(state[name].committed[pos] ?? 0)
      if (name === state.street) break
    }
    const last = round.lastActed[pos]
    return { behind: chips(round.remainingBySeat[pos]!), committed, street, dead, lastActed: last === undefined ? -1 : chips(last) }
  })
  return { seats, price: chips(round.highestBet), increment: chips(round.lastFullRaise),
    raises: round.steps.filter(step => ['bet', 'raise', 'allin'].includes(step.kind)).length,
    deadPot: chips(round.potBb) - seats.reduce((sum, seat) => sum + seat.committed, 0) }
}
