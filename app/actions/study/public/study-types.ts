import { grid } from '../../../data/public/poker.js'
import type { BrowserSolveResult } from '../../../data/public/solver-client.ts'
import { routes } from '../../../routes.ts'

export type StudyTab =
  | 'strategy'
  | 'ranges'
  | 'breakdown'
  | 'reports'
  | 'custom'
  | 'plans'
  | 'coaching'
  | 'spot'
  | 'plo'

export type GameVariant = 'nlholdem' | 'plo4' | 'plo5'

export interface GameModeItem {
  id: string
  variant: GameVariant | 'plo'
  format: 'Cash' | 'Mtt' | 'Spins' | 'HuSng'
  gameType: string
  players: number
  stackBb: number
  treeStyle: 'SingleSize' | 'Simple' | 'General' | 'Research' | 'Basic'
  stakes: string
  openSize: string
  cashDrop: string
  name: string
  isDefault: boolean
  nodeCount: number
  spotCount: number
}

export interface SpotAction {
  code: string
  label: string
  sizeBb?: number | null
  kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'
  totalFreq: number
  combosCount: number
}

export interface MatrixCell {
  hand: string
  combos: number
  reach: number
  ev: number
  eq: number
  eqr: number
  locked?: boolean
  probs: Record<string, number>
  actionEvs: Record<string, number>
}

export interface ComboItem {
  combo: string
  hand: string
  weight: number
  ev: number
  eq: number
  eqr: number
  blockerEvDelta: number
  blockerFoldDelta: number
  probs: Record<string, number>
  actionEvs: Record<string, number>
  handCategory: string
  drawCategory: string
  locked?: boolean
}

export interface BreakdownItem {
  category: string
  group: 'made' | 'draw'
  combos: number
  pct: number
  ev: number
  eq: number
  probs: Record<string, number>
}

export interface BlockerItem {
  card: string
  rank: string
  suit: string
  heroFoldDeltaPct: number
  villainContinueDeltaPct: number
  evShiftBb: number
}

export interface SpotSolutionModel {
  spotKey: string
  gametype: string
  depth: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  board: string
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  actorPos: string
  villainPos: string
  potType: string
  potBb: number
  stackBb: number
  exactPrecomputed: boolean
  solvedInBrowser: boolean
  exploitabilityBb100?: number
  elapsedMs?: number
  iterations?: number
  actions: SpotAction[]
  heroRangeCount: number
  villainRangeCount: number
  avgEv: number
  avgEq: number
  avgEqr: number
  matrix: Record<string, MatrixCell>
  combos: ComboItem[]
  breakdown: BreakdownItem[]
  blockers: BlockerItem[]
}

export interface FlopReportItem {
  id: number
  gametype: string
  depth: string
  preflopActions: string
  flop: string
  suitClass: 'rainbow' | 'flush_draw' | 'monotone'
  pairClass: 'unpaired' | 'paired' | 'trips'
  connClass: 'disconnected' | 'oesd' | 'connected'
  highCard: string
  midCard: string
  lowCard: string
  subset25: boolean
  subset49: boolean
  subset85: boolean
  oopEq: number
  ipEq: number
  oopEv: number
  ipEv: number
  potBb: number
  actionFreqs: Record<string, number>
}

export interface SavedSpotItem {
  id: string
  name: string
  gametype: string
  depth: string
  urlQuery: string
  configJson: string
  starred: boolean
  createdAt: number
}

export interface NodelockEntry {
  hand: string
  probs: Record<string, number>
}

export interface CustomSolveDraft {
  board: string
  pot: number
  stack: number
  actor: 'OOP' | 'IP'
  facingBetBb: number
  oopRange: string
  ipRange: string
  betSizes: number[]
  iterations: number
  locks: NodelockEntry[]
}

export interface GmfFilters {
  format: 'all' | 'Cash' | 'Mtt' | 'Spins' | 'HuSng'
  gameType: string
  players: number | 'all'
  postflop: 'all' | 'SingleSize' | 'MultiSize'
  stackBb: number | 'all'
  preflopStyle: string
  stakes: string
  openSize: string
  cashDrop: string
}

export interface StudyUrlParams {
  tab: StudyTab
  solutionType: 'library' | 'custom'
  gametype: string
  depth: string
  board: string
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  variant: GameVariant
  openCreateDialog: boolean
}

export interface RailStepOption {
  code: string
  label: string
  kind: SpotAction['kind']
  freq?: number
  picked: boolean
  nextActions: string
  nextHistorySpot: number
}

export interface RailStep {
  id: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  pos: string
  stackBb: number
  potBb: number
  active: boolean
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  options: RailStepOption[]
}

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
}

export interface TableSeatInfo {
  pos: string
  isHero: boolean
  isVillain: boolean
  isFolded: boolean
  isDealer: boolean
  committedBb: number
  remainingBb: number
  lastAction?: string
}

export const RANKS_DESC = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const
export const SUITS = ['s', 'h', 'd', 'c'] as const

export function defaultGmfFilters(): GmfFilters {
  return {
    format: 'all',
    gameType: 'all',
    players: 'all',
    postflop: 'all',
    stackBb: 'all',
    preflopStyle: 'all',
    stakes: 'all',
    openSize: 'all',
    cashDrop: 'all',
  }
}

export function getActionColor(kind: SpotAction['kind'], aggIndex = 0): string {
  if (kind === 'fold') return 'var(--clr-F)'
  if (kind === 'call') return 'var(--clr-C)'
  if (kind === 'check') return 'var(--clr-X)'
  if (kind === 'allin') return 'var(--clr-R4)'
  const raiseVars = ['var(--clr-R1)', 'var(--clr-R2)', 'var(--clr-R3)', 'var(--clr-R4)']
  return raiseVars[Math.min(aggIndex, raiseVars.length - 1)]!
}

export function actionColorMap(actions: readonly SpotAction[]): Record<string, string> {
  const map: Record<string, string> = {}
  let aggIdx = 0
  for (const a of actions) {
    if (a.kind === 'bet' || a.kind === 'raise') {
      map[a.code] = getActionColor(a.kind, aggIdx)
      aggIdx++
    } else {
      map[a.code] = getActionColor(a.kind, aggIdx)
    }
  }
  return map
}

export function buildMatrixGradient(probs: Record<string, number>, actions: readonly SpotAction[]): string {
  const colorByCode = actionColorMap(actions)
  // Order left-to-right: aggressive largest-to-smallest -> call -> check -> fold
  const orderWeight = (a: SpotAction, idx: number) => {
    if (a.kind === 'allin') return 0
    if (a.kind === 'raise' || a.kind === 'bet') return 100 - idx
    if (a.kind === 'call') return 200
    if (a.kind === 'check') return 300
    return 400
  }
  const ordered = [...actions]
    .map((a, idx) => ({ a, idx, p: Math.max(0, probs[a.code] ?? 0) }))
    .filter((item) => item.p > 0.0005)
    .sort((u, v) => orderWeight(u.a, u.idx) - orderWeight(v.a, v.idx))

  const total = ordered.reduce((acc, x) => acc + x.p, 0)
  if (total <= 0) return 'var(--palette-paper-elevation4)'

  let cursor = 0
  const stops: string[] = []
  for (const item of ordered) {
    const start = cursor
    const pct = (item.p / total) * 100
    cursor = Math.min(100, start + pct)
    const clr = colorByCode[item.a.code] ?? 'var(--clr-R1)'
    stops.push(`${clr} ${start.toFixed(2)}%`, `${clr} ${cursor.toFixed(2)}%`)
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`
}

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

function isAggressivePostflopAction(tok: string): boolean {
  const upper = tok.toUpperCase()
  return upper.startsWith('B') || upper.startsWith('R') || upper === 'RAI' || upper === 'AI'
}

export function analyzeStreetActions(actionsStr: string): StreetActionAnalysis {
  const rawTokens = String(actionsStr ?? '')
    .split('-')
    .map((t) => t.trim())
    .filter(Boolean)

  const tokens: string[] = []
  let closed = false
  let reason: StreetCloseReason = null
  let hasAggression = false

  for (let i = 0; i < rawTokens.length; i++) {
    const raw = rawTokens[i]!
    const upper = raw.toUpperCase()
    const tok = upper === 'X' || upper === 'F' || upper === 'C' || upper === 'RAI' || upper === 'AI' ? upper : raw

    if (upper === 'F') {
      tokens.push(tok)
      closed = true
      reason = 'fold'
      break
    }

    if (tokens.length === 1 && tokens[0]!.toUpperCase() === 'X' && upper === 'X') {
      tokens.push(tok)
      closed = true
      reason = 'check_check'
      break
    }

    if (hasAggression && upper === 'C') {
      tokens.push(tok)
      closed = true
      reason = 'call'
      break
    }

    if (isAggressivePostflopAction(tok)) {
      hasAggression = true
    }

    tokens.push(tok)
  }

  return {
    tokens,
    normalized: tokens.join('-'),
    closed,
    reason,
    hasAggression,
  }
}

export function normalizeClosedStreetActions(actionsStr: string): string {
  return analyzeStreetActions(actionsStr).normalized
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
): PreflopActionAnalysis {
  const seats = getTableSeatsForPlayers(playersCount)
  const n = seats.length
  const stackCap = Math.max(1, Number(depthBb) || 100)
  const committed: Record<string, number> = Object.fromEntries(seats.map((s) => [s, 0]))
  const lastActionBySeat: Record<string, string> = {}

  if (n === 2) {
    committed[seats[0]!] = Math.min(stackCap, 0.5)
    committed[seats[1]!] = Math.min(stackCap, 1.0)
  } else {
    committed[seats[n - 2]!] = Math.min(stackCap, 0.5)
    committed[seats[n - 1]!] = Math.min(stackCap, 1.0)
  }

  let potBb = Number(
    Object.values(committed)
      .reduce((acc, v) => acc + v, 0)
      .toFixed(2),
  )
  let highestBet = Math.min(stackCap, 1.0)
  let raisesCount = 0
  let lastAggressorPos: string | null = null
  const folded = new Set<string>()
  let pending: number[] = seats.map((_, idx) => idx)

  const rawTokens = String(preflopActions ?? '')
    .split('-')
    .map((t) => t.trim())
    .filter(Boolean)

  const steps: PreflopStepInfo[] = []
  const tokens: string[] = []
  let closed = false
  let closeReason: 'fold' | 'call' | null = null
  let winnerPos: string | null = null

  for (let i = 0; i < rawTokens.length; i++) {
    if (pending.length === 0) break
    const seatIdx = pending.shift()!
    const pos = seats[seatIdx]!
    const raw = rawTokens[i]!
    const upper = raw.toUpperCase()
    const tok = upper === 'X' || upper === 'F' || upper === 'C' || upper === 'RAI' || upper === 'AI' ? upper : raw
    const kind = classifyCodeKind(tok)
    const prefix = tokens.join('-')

    if (upper === 'F') {
      folded.add(pos)
      lastActionBySeat[pos] = 'Fold'
    } else if (upper === 'X') {
      lastActionBySeat[pos] = 'Check'
    } else if (upper === 'C') {
      const target = Math.min(stackCap, highestBet)
      const added = Math.max(0, target - (committed[pos] ?? 0))
      committed[pos] = Number(((committed[pos] ?? 0) + added).toFixed(2))
      potBb = Number((potBb + added).toFixed(2))
      lastActionBySeat[pos] = 'Call'
    } else {
      const parsedSize =
        upper === 'RAI' || upper === 'AI'
          ? stackCap
          : Number(tok.slice(1)) || Number((highestBet * 2.5).toFixed(1))
      const target = Math.min(stackCap, Math.max(highestBet, parsedSize))
      const added = Math.max(0, target - (committed[pos] ?? 0))
      committed[pos] = Number(((committed[pos] ?? 0) + added).toFixed(2))
      potBb = Number((potBb + added).toFixed(2))
      if (target > highestBet + 1e-6) {
        highestBet = target
        raisesCount++
        lastAggressorPos = pos
        const nextPending: number[] = []
        for (let offset = 1; offset < n; offset++) {
          const j = (seatIdx + offset) % n
          const candidate = seats[j]!
          if (!folded.has(candidate) && (committed[candidate] ?? 0) < stackCap - 1e-6) {
            nextPending.push(j)
          }
        }
        pending = nextPending
      }
      lastActionBySeat[pos] = upper === 'RAI' || upper === 'AI' ? 'Allin' : tok
    }

    tokens.push(tok)
    steps.push({
      index: steps.length,
      pos,
      code: tok,
      kind,
      potBb: Number(potBb.toFixed(1)),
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
      (s) => (committed[s] ?? 0) < highestBet - 1e-6 && (committed[s] ?? 0) < stackCap - 1e-6,
    )
    if (pending.length === 0 && !activeUnmatched) {
      closed = true
      closeReason = 'call'
      break
    }
  }

  const activePositions = seats.filter((s) => !folded.has(s))
  const actorPos = closed ? null : seats[pending[0] ?? 0] ?? null
  const villainPos =
    lastAggressorPos && lastAggressorPos !== actorPos
      ? lastAggressorPos
      : actorPos !== 'BB'
        ? 'BB'
        : (activePositions.find((p) => p !== actorPos) ?? 'SB')

  return {
    seats,
    tokens,
    normalized: tokens.join('-'),
    steps,
    folded,
    committed,
    lastActionBySeat,
    potBb: Number(potBb.toFixed(1)),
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
  }
}

function preflopHandRankScore(hand: string): number {
  const rankIdx = (ch: string) => {
    const i = RANKS_DESC.indexOf(ch as (typeof RANKS_DESC)[number])
    return i < 0 ? 12 : i
  }
  const r1 = rankIdx(hand[0] ?? '2')
  const r2 = rankIdx(hand[1] ?? '2')
  const hi = Math.min(r1, r2)
  const lo = Math.max(r1, r2)
  const isPair = hand.length === 2
  const isSuited = hand.endsWith('s')
  if (isPair) return Number((0.46 + ((12 - hi) / 12) * 0.54).toFixed(4))
  const highScore = ((12 - hi) / 12) * 0.44
  const lowScore = ((12 - lo) / 12) * 0.24
  const suitedBonus = isSuited ? 0.11 : 0
  const gap = lo - hi
  const connBonus = gap === 1 ? 0.06 : gap === 2 ? 0.035 : gap === 3 ? 0.015 : 0
  const broadwayBonus = hi <= 4 && lo <= 4 ? 0.08 : 0
  return Math.min(0.95, Number((highScore + lowScore + suitedBonus + connBonus + broadwayBonus).toFixed(4)))
}

export function computePreflopFallbackSpot(params: {
  gametype: string
  depth: string
  preflopActions: string
  historySpot: number
  playersCount?: number
}): SpotSolutionModel {
  const depthVal = Math.max(5, Number(params.depth) || 100)
  const playersCount = params.playersCount ?? inferPlayersCountFromGametype(params.gametype)
  const pf = analyzePreflopActions(params.preflopActions, playersCount, depthVal)
  const actorPos = pf.actorPos ?? pf.winnerPos ?? pf.lastAggressorPos ?? pf.seats[0]!
  const villainPos = pf.villainPos
  const committedActor = pf.committed[actorPos] ?? 0
  const toCall = Math.max(0, Number((pf.highestBet - committedActor).toFixed(2)))
  const isBbOption = actorPos === 'BB' && toCall <= 0.01 && pf.raisesCount === 0

  const rawActions: SpotAction[] = []
  if (!pf.closed) {
    if (pf.raisesCount === 0 && toCall <= 0.01) {
      if (isBbOption) {
        rawActions.push({ code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0, combosCount: 0 })
        const isoAmt = Math.min(depthVal, 3.5)
        if (isoAmt < depthVal) {
          rawActions.push({
            code: `R${isoAmt}`,
            label: `Iso ${isoAmt}`,
            sizeBb: isoAmt,
            kind: 'raise',
            totalFreq: 0,
            combosCount: 0,
          })
        }
        rawActions.push({
          code: 'RAI',
          label: `Allin ${depthVal}`,
          sizeBb: depthVal,
          kind: 'allin',
          totalFreq: 0,
          combosCount: 0,
        })
      } else {
        rawActions.push({ code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 })
        const openAmt = Math.min(depthVal, actorPos === 'SB' ? 3 : 2.5)
        if (openAmt < depthVal) {
          rawActions.push({
            code: `R${openAmt}`,
            label: `Raise ${openAmt}`,
            sizeBb: openAmt,
            kind: 'raise',
            totalFreq: 0,
            combosCount: 0,
          })
        }
        rawActions.push({
          code: 'RAI',
          label: `Allin ${depthVal}`,
          sizeBb: depthVal,
          kind: 'allin',
          totalFreq: 0,
          combosCount: 0,
        })
      }
    } else {
      rawActions.push({ code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 })
      rawActions.push({ code: 'C', label: 'Call', sizeBb: toCall, kind: 'call', totalFreq: 0, combosCount: 0 })
      if (pf.highestBet < depthVal * 0.85) {
        const mult = pf.raisesCount === 0 ? 3.5 : pf.raisesCount === 1 ? (actorPos === 'SB' || actorPos === 'BB' ? 4 : 3) : 2.5
        const nextRaise = pf.raisesCount === 0 ? 3.5 : Number((pf.highestBet * mult).toFixed(1))
        if (nextRaise > pf.highestBet && nextRaise < depthVal * 0.85) {
          rawActions.push({
            code: `R${nextRaise}`,
            label: `Raise ${nextRaise}`,
            sizeBb: nextRaise,
            kind: 'raise',
            totalFreq: 0,
            combosCount: 0,
          })
        }
      }
      if (pf.highestBet < depthVal) {
        rawActions.push({
          code: 'RAI',
          label: `Allin ${depthVal}`,
          sizeBb: depthVal,
          kind: 'allin',
          totalFreq: 0,
          combosCount: 0,
        })
      }
    }
  }

  const posLoosenessMap: Record<string, number> = {
    UTG: 0.16,
    'UTG+1': 0.19,
    MP: 0.22,
    LJ: 0.25,
    HJ: 0.28,
    CO: 0.35,
    BTN: 0.49,
    SB: 0.44,
    BB: 0.56,
  }
  const baseVpip = posLoosenessMap[actorPos] ?? 0.3
  const pressureScale = pf.raisesCount === 0 ? 1 : pf.raisesCount === 1 ? 0.64 : pf.raisesCount === 2 ? 0.46 : 0.34
  const continueThresh = Math.max(0.08, Math.min(0.84, 1 - baseVpip * pressureScale))

  const foldAct = rawActions.find((a) => a.kind === 'fold')
  const checkAct = rawActions.find((a) => a.kind === 'check')
  const callAct = rawActions.find((a) => a.kind === 'call')
  const raiseAct = rawActions.find((a) => a.kind === 'raise')
  const allinAct = rawActions.find((a) => a.kind === 'allin')

  const matrix: Record<string, MatrixCell> = {}
  const combos: ComboItem[] = []
  const totals: Record<string, number> = Object.fromEntries(rawActions.map((a) => [a.code, 0]))
  let totalCombosWeight = 0
  let evSum = 0
  let eqSum = 0

  const buckets = new Map<string, { combos: number; evSum: number; eqSum: number; probsSum: Record<string, number> }>()
  const addBucket = (cat: string, w: number, ev: number, eq: number, probs: Record<string, number>) => {
    const b = buckets.get(cat) ?? {
      combos: 0,
      evSum: 0,
      eqSum: 0,
      probsSum: Object.fromEntries(rawActions.map((a) => [a.code, 0])),
    }
    b.combos += w
    b.evSum += ev * w
    b.eqSum += eq * w
    for (const a of rawActions) b.probsSum[a.code] = (b.probsSum[a.code] ?? 0) + (probs[a.code] ?? 0) * w
    buckets.set(cat, b)
  }

  for (const hand of grid) {
    const count = hand.length === 2 ? 6 : hand.endsWith('s') ? 4 : 12
    const score = preflopHandRankScore(hand)
    const probs: Record<string, number> = Object.fromEntries(rawActions.map((a) => [a.code, 0]))

    if (rawActions.length > 0) {
      if (isBbOption && checkAct) {
        const isoFrac = score > 0.72 ? Math.min(0.85, (score - 0.65) * 2.2) : score < 0.34 ? 0.08 : 0.14
        const raiFrac = depthVal <= 25 && score > 0.78 ? 0.12 : 0
        const chkFrac = Math.max(0, 1 - isoFrac - raiFrac)
        probs[checkAct.code] = Number(chkFrac.toFixed(4))
        if (raiseAct) probs[raiseAct.code] = Number(isoFrac.toFixed(4))
        if (allinAct) probs[allinAct.code] = Number(raiFrac.toFixed(4))
      } else if (!callAct && foldAct) {
        // Unopened open-raise vs fold
        const margin = (score - continueThresh) * 5.2
        const playFrac = Math.max(0, Math.min(1, 0.5 + margin * 0.5))
        const raiFrac = depthVal <= 20 && score > 0.76 ? playFrac * 0.25 : 0
        const raiseFrac = raiseAct ? Math.max(0, playFrac - raiFrac) : 0
        const foldFrac = Math.max(0, 1 - raiseFrac - raiFrac)
        probs[foldAct.code] = Number(foldFrac.toFixed(4))
        if (raiseAct) probs[raiseAct.code] = Number(raiseFrac.toFixed(4))
        if (allinAct) probs[allinAct.code] = Number(raiFrac.toFixed(4))
      } else if (foldAct && callAct) {
        // Facing open / 3-bet / 4-bet with smooth mixed defense frequencies
        const margin = (score - continueThresh) * 2.6
        const contFrac = Math.max(0, Math.min(1, 0.5 + margin * 0.5))
        const raiFrac = allinAct && score > 0.85 && (pf.raisesCount >= 2 || depthVal <= 35) ? contFrac * 0.38 : 0
        const aggFrac = raiseAct ? Math.max(0, Math.min(contFrac - raiFrac, (score - 0.55) * 1.35)) : 0
        const callFrac = Math.max(0, contFrac - raiFrac - aggFrac)
        const foldFrac = Math.max(0, 1 - callFrac - aggFrac - raiFrac)
        probs[foldAct.code] = Number(foldFrac.toFixed(4))
        probs[callAct.code] = Number(callFrac.toFixed(4))
        if (raiseAct) probs[raiseAct.code] = Number(aggFrac.toFixed(4))
        if (allinAct) probs[allinAct.code] = Number(raiFrac.toFixed(4))
      }
    }

    const closedThreshold = pf.raisesCount === 0 ? 0.4 : pf.raisesCount === 1 ? 0.56 : 0.72
    const reach = pf.closed
      ? Math.max(0.04, Math.min(1, 0.5 + (score - closedThreshold) * 2.4))
      : pf.raisesCount === 0
        ? 1
        : Math.max(0.05, Math.min(1, score * 1.1))
    const eq = Number((0.32 + score * 0.38).toFixed(3))
    const ev = Number(((score - 0.48) * (pf.potBb * 1.45)).toFixed(2))
    const actionEvs: Record<string, number> = {}
    for (const a of rawActions) {
      actionEvs[a.code] = a.kind === 'fold' ? 0 : Number((ev + (a.kind === 'raise' ? 0.08 : 0)).toFixed(2))
    }

    matrix[hand] = {
      hand,
      combos: count,
      reach: Number(reach.toFixed(3)),
      ev,
      eq,
      eqr: 1,
      probs,
      actionEvs,
    }

    for (const a of rawActions) {
      totals[a.code] = (totals[a.code] ?? 0) + (probs[a.code] ?? 0) * count
    }
    totalCombosWeight += count
    evSum += ev * count
    eqSum += eq * count

    const cat =
      hand.length === 2
        ? '口袋对子'
        : hand.endsWith('s') && 'AKQJT'.includes(hand[0]!) && 'AKQJT'.includes(hand[1]!)
          ? '同花大牌'
          : hand.endsWith('s')
            ? '同花起手'
            : 'AKQJT'.includes(hand[0]!) && 'AKQJT'.includes(hand[1]!)
              ? '非同花大牌'
              : '其他起手牌'
    addBucket(cat, count, ev, eq, probs)

    if (hand === 'AKs' || hand === 'AA' || hand === 'QQ' || hand === 'JTs' || hand === 'A5s') {
      const suitsPair =
        hand.length === 2
          ? [`${hand[0]}s${hand[1]}h`, `${hand[0]}d${hand[1]}c`]
          : hand.endsWith('s')
            ? [`${hand[0]}s${hand[1]}s`, `${hand[0]}h${hand[1]}h`]
            : [`${hand[0]}s${hand[1]}h`]
      for (const comboStr of suitsPair) {
        combos.push({
          combo: comboStr,
          hand,
          weight: reach,
          ev,
          eq,
          eqr: 1,
          blockerEvDelta: 0.05,
          blockerFoldDelta: 1.2,
          probs,
          actionEvs,
          handCategory: cat,
          drawCategory: '翻前起手',
        })
      }
    }
  }

  for (const a of rawActions) {
    const w = totals[a.code] ?? 0
    a.totalFreq = totalCombosWeight > 0 ? Number((w / totalCombosWeight).toFixed(4)) : 0
    a.combosCount = Math.round(w)
  }

  const breakdown: BreakdownItem[] = [...buckets.entries()]
    .sort((a, b) => b[1].combos - a[1].combos)
    .map(([category, b]) => ({
      category,
      group: 'made',
      combos: Number(b.combos.toFixed(1)),
      pct: totalCombosWeight > 0 ? Number(((b.combos / totalCombosWeight) * 100).toFixed(1)) : 0,
      ev: b.combos > 0 ? Number((b.evSum / b.combos).toFixed(2)) : 0,
      eq: b.combos > 0 ? Number((b.eqSum / b.combos).toFixed(3)) : 0.5,
      probs: Object.fromEntries(
        rawActions.map((a) => [a.code, b.combos > 0 ? Number(((b.probsSum[a.code] ?? 0) / b.combos).toFixed(4)) : 0]),
      ),
    }))

  const potType =
    pf.raisesCount === 0
      ? pf.steps.some((s) => s.kind === 'call')
        ? 'Limped'
        : 'Unopened'
      : pf.raisesCount === 1
        ? 'SRP'
        : pf.raisesCount === 2
          ? '3bet'
          : '4bet+'

  return {
    spotKey: `${params.gametype}|${params.depth}|${pf.normalized}|${params.historySpot}||||`,
    gametype: params.gametype,
    depth: params.depth,
    street: 'preflop',
    board: '',
    preflopActions: pf.normalized,
    flopActions: '',
    turnActions: '',
    riverActions: '',
    historySpot: params.historySpot,
    actorPos,
    villainPos,
    potType,
    potBb: pf.potBb,
    stackBb: depthVal,
    exactPrecomputed: false,
    solvedInBrowser: true,
    exploitabilityBb100: 0.45,
    actions: rawActions,
    heroRangeCount: Math.round(totalCombosWeight * (pf.raisesCount === 0 ? 1 : 0.38)),
    villainRangeCount: Math.round(totalCombosWeight * 0.42),
    avgEv: totalCombosWeight > 0 ? Number((evSum / totalCombosWeight).toFixed(2)) : 0,
    avgEq: totalCombosWeight > 0 ? Number((eqSum / totalCombosWeight).toFixed(3)) : 0.5,
    avgEqr: 1,
    matrix,
    combos,
    breakdown,
    blockers: [
      { card: 'As', rank: 'A', suit: 's', heroFoldDeltaPct: -1.8, villainContinueDeltaPct: -2.4, evShiftBb: 0.12 },
      { card: 'Ks', rank: 'K', suit: 's', heroFoldDeltaPct: -1.4, villainContinueDeltaPct: -1.9, evShiftBb: 0.09 },
      { card: 'Qs', rank: 'Q', suit: 's', heroFoldDeltaPct: -1.1, villainContinueDeltaPct: -1.5, evShiftBb: 0.07 },
    ],
  }
}

export function buildTableSeatsState(params: {
  spot: SpotSolutionModel
  playersCount?: number
  closed?: boolean
}): TableSeatInfo[] {
  const { spot, closed = false } = params
  const playersCount = params.playersCount ?? inferPlayersCountFromGametype(spot.gametype)
  const depthVal = Number(spot.depth) || 100
  const pf = analyzePreflopActions(spot.preflopActions, playersCount, depthVal)

  const postflopFoldedPos = (() => {
    const flopAn = analyzeStreetActions(spot.flopActions)
    const turnAn = analyzeStreetActions(spot.turnActions)
    const riverAn = analyzeStreetActions(spot.riverActions)
    const activePF = pf.activePositions
    if (flopAn.reason === 'fold' && activePF.length >= 2) {
      const idx = (flopAn.tokens.length - 1) % 2
      return activePF[idx] ?? null
    }
    if (turnAn.reason === 'fold' && activePF.length >= 2) {
      const idx = (turnAn.tokens.length - 1) % 2
      return activePF[idx] ?? null
    }
    if (riverAn.reason === 'fold' && activePF.length >= 2) {
      const idx = (riverAn.tokens.length - 1) % 2
      return activePF[idx] ?? null
    }
    return null
  })()

  const postflopOrder = ['SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN']
  let resolvedActorPos = spot.actorPos
  let resolvedVillainPos = spot.villainPos
  if ((spot.actorPos === 'OOP' || spot.actorPos === 'IP') && pf.activePositions.length >= 2) {
    const orderedActive = pf.activePositions.toSorted(
      (a, b) => postflopOrder.indexOf(a) - postflopOrder.indexOf(b),
    )
    const oopPos = orderedActive[0]!
    const ipPos = orderedActive[orderedActive.length - 1]!
    resolvedActorPos = spot.actorPos === 'OOP' ? oopPos : ipPos
    resolvedVillainPos = spot.actorPos === 'OOP' ? ipPos : oopPos
  }

  return pf.seats.map((pos) => {
    const isFolded = pf.folded.has(pos) || postflopFoldedPos === pos
    const committedPreflop = pf.committed[pos] ?? 0
    const isPostflop = spot.street !== 'preflop' && parseBoardCards(spot.board).length >= 3
    const isHero = !isFolded && !closed && resolvedActorPos === pos
    const isVillain =
      !isHero &&
      !isFolded &&
      (resolvedVillainPos === pos ||
        (!pf.closed && pf.lastAggressorPos === pos) ||
        (pf.activePositions.length === 2 && pf.activePositions.includes(pos) && resolvedActorPos !== pos))
    const remainingBb = isPostflop
      ? spot.stackBb
      : Math.max(0, Number((depthVal - committedPreflop).toFixed(1)))

    return {
      pos,
      isHero,
      isVillain,
      isFolded,
      isDealer: pos === 'BTN',
      committedBb: spot.street === 'preflop' ? committedPreflop : 0,
      remainingBb,
      lastAction: pf.lastActionBySeat[pos],
    }
  })
}

export function getTableSeatLayoutCoords(playersCount: number): Array<{ x: number; y: number }> {
  if (playersCount === 2) {
    return [
      { x: 50, y: 84 },
      { x: 50, y: 16 },
    ]
  }
  if (playersCount === 3) {
    return [
      { x: 50, y: 84 },
      { x: 18, y: 24 },
      { x: 82, y: 24 },
    ]
  }
  if (playersCount === 4) {
    return [
      { x: 24, y: 18 },
      { x: 76, y: 18 },
      { x: 76, y: 82 },
      { x: 24, y: 82 },
    ]
  }
  if (playersCount === 5) {
    return [
      { x: 50, y: 14 },
      { x: 86, y: 38 },
      { x: 72, y: 83 },
      { x: 28, y: 83 },
      { x: 14, y: 38 },
    ]
  }
  if (playersCount === 8) {
    return [
      { x: 34, y: 14 },
      { x: 66, y: 14 },
      { x: 89, y: 34 },
      { x: 89, y: 66 },
      { x: 66, y: 86 },
      { x: 34, y: 86 },
      { x: 11, y: 66 },
      { x: 11, y: 34 },
    ]
  }
  if (playersCount === 9) {
    return [
      { x: 26, y: 14 },
      { x: 50, y: 11 },
      { x: 74, y: 14 },
      { x: 89, y: 37 },
      { x: 88, y: 68 },
      { x: 66, y: 87 },
      { x: 34, y: 87 },
      { x: 12, y: 68 },
      { x: 11, y: 37 },
    ]
  }
  // 6-max default clockwise around oval
  return [
    { x: 30, y: 16 },
    { x: 70, y: 16 },
    { x: 90, y: 50 },
    { x: 70, y: 84 },
    { x: 30, y: 84 },
    { x: 10, y: 50 },
  ]
}

export function getCurrentStreetStatus(params: {
  board: string
  preflopActions?: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  playersCount?: number
  depth?: string | number
}): CurrentStreetStatus {
  const boardCount = parseBoardCards(params.board).length
  const flopAnalysis = analyzeStreetActions(params.flopActions ?? '')
  const turnAnalysis = analyzeStreetActions(params.turnActions ?? '')
  const riverAnalysis = analyzeStreetActions(params.riverActions ?? '')

  if (boardCount < 3) {
    const pf = analyzePreflopActions(
      params.preflopActions ?? '',
      params.playersCount ?? 6,
      Number(params.depth) || 100,
    )
    const pfAsStreet: StreetActionAnalysis = {
      tokens: pf.tokens,
      normalized: pf.normalized,
      closed: pf.closed,
      reason: pf.closeReason,
      hasAggression: pf.raisesCount > 0,
    }
    return {
      street: 'preflop',
      boardCount,
      actionsStr: pf.normalized,
      analysis: pfAsStreet,
      closed: pf.closed,
      reason: pf.closeReason,
      needsNextStreetCard: pf.readyForFlop,
      nextStreet: pf.readyForFlop ? 'flop' : null,
      isHandComplete: pf.closed && pf.closeReason === 'fold',
    }
  }

  if (boardCount === 3) {
    const closed = flopAnalysis.closed
    const reason = flopAnalysis.reason
    const needsNextStreetCard = closed && (reason === 'check_check' || reason === 'call')
    return {
      street: 'flop',
      boardCount,
      actionsStr: flopAnalysis.normalized,
      analysis: flopAnalysis,
      closed,
      reason,
      needsNextStreetCard,
      nextStreet: needsNextStreetCard ? 'turn' : null,
      isHandComplete: closed && reason === 'fold',
    }
  }

  if (boardCount === 4) {
    if (flopAnalysis.reason === 'fold') {
      return {
        street: 'flop',
        boardCount,
        actionsStr: flopAnalysis.normalized,
        analysis: flopAnalysis,
        closed: true,
        reason: 'fold',
        needsNextStreetCard: false,
        nextStreet: null,
        isHandComplete: true,
      }
    }
    const closed = turnAnalysis.closed
    const reason = turnAnalysis.reason
    const needsNextStreetCard = closed && (reason === 'check_check' || reason === 'call')
    return {
      street: 'turn',
      boardCount,
      actionsStr: turnAnalysis.normalized,
      analysis: turnAnalysis,
      closed,
      reason,
      needsNextStreetCard,
      nextStreet: needsNextStreetCard ? 'river' : null,
      isHandComplete: closed && reason === 'fold',
    }
  }

  if (flopAnalysis.reason === 'fold') {
    return {
      street: 'flop',
      boardCount,
      actionsStr: flopAnalysis.normalized,
      analysis: flopAnalysis,
      closed: true,
      reason: 'fold',
      needsNextStreetCard: false,
      nextStreet: null,
      isHandComplete: true,
    }
  }
  if (turnAnalysis.reason === 'fold') {
    return {
      street: 'turn',
      boardCount,
      actionsStr: turnAnalysis.normalized,
      analysis: turnAnalysis,
      closed: true,
      reason: 'fold',
      needsNextStreetCard: false,
      nextStreet: null,
      isHandComplete: true,
    }
  }

  const closed = riverAnalysis.closed
  const reason = riverAnalysis.reason
  return {
    street: 'river',
    boardCount,
    actionsStr: riverAnalysis.normalized,
    analysis: riverAnalysis,
    closed,
    reason,
    needsNextStreetCard: false,
    nextStreet: null,
    isHandComplete: closed,
  }
}

export function getDefaultPreflopLineForMode(gametype: string): string {
  if (gametype === 'Cash6mGeneral_6mNL25R25') return 'F-F-R2.5-F-F-R7-C'
  if (/4m/i.test(gametype)) return 'F-R2.5-F-C'
  if (gametype === 'Mtt8mClassic_Ante40') return 'F-F-F-R2.1-F-C'
  if (gametype === 'Spins3mGeneral_NoLimp') return 'R2-F-C'
  return 'F-F-F-R2.5-F-C'
}

/** Expand Broadway+ shorthand like AQs+ or ATo+ into explicit classes supported by poker.js parseRange */
export function normalizeRangeTextForCfr(input: string): string {
  const rankOrder = 'AKQJT98765432'
  return String(input ?? '')
    .split(/[\s,;]+/)
    .filter(Boolean)
    .flatMap((token) => {
      const m = /^([2-9tjqka])([2-9tjqka])([so])\+(?::([0-9.]+))?$/i.exec(token)
      if (!m) return [token]
      const hi = m[1]!.toUpperCase()
      const lo = m[2]!.toUpperCase()
      const kind = m[3]!.toLowerCase()
      const weight = m[4] ? `:${m[4]}` : ''
      const hiIdx = rankOrder.indexOf(hi)
      const loIdx = rankOrder.indexOf(lo)
      if (hiIdx < 0 || loIdx <= hiIdx) return [token]
      const expanded: string[] = []
      for (let i = loIdx; i > hiIdx; i--) {
        expanded.push(`${hi}${rankOrder[i]}${kind}${weight}`)
      }
      return expanded
    })
    .join(',')
}

export function parseStudySearchParams(search: string, subpage?: string): StudyUrlParams {
  const q = new URLSearchParams(search)
  const strategy_view = q.get('strategy_view')
  const solType = q.get('solution_type') === 'custom' ? 'custom' : 'library'
  const dialogs = q.get('dialogs') ?? ''
  const openCreateDialog = dialogs.includes('create-custom-solution')

  let tab: StudyTab = 'strategy'
  if (subpage === 'plo') tab = 'plo'
  else if (subpage === 'plans' || subpage?.startsWith('plan:')) tab = 'plans'
  else if (subpage === 'coaching') tab = 'coaching'
  else if (subpage === 'spot') tab = 'spot'
  else if (subpage === 'custom' || solType === 'custom' || openCreateDialog) tab = 'custom'
  else if (subpage === 'reports' || strategy_view === 'reports') tab = 'reports'
  else if (subpage === 'ranges' || strategy_view === 'ranges') tab = 'ranges'
  else if (subpage === 'breakdown' || strategy_view === 'breakdown') tab = 'breakdown'
  else if (subpage === 'strategy' || subpage === 'study' || strategy_view === 'strategy') tab = 'strategy'

  const variantParam = q.get('variant')
  const variant: GameVariant =
    variantParam === 'plo4' || subpage === 'plo'
      ? 'plo4'
      : variantParam === 'plo5'
        ? 'plo5'
        : 'nlholdem'

  const gametype =
    q.get('gametype') ||
    (variant === 'plo4'
      ? 'PLO4Cash6m500zSimpleAI'
      : variant === 'plo5'
        ? 'PLO5Cash6m500zSimpleAI'
        : 'Cash6mGeneral_6mNL25R25')

  const depth = q.get('depth') || (gametype === 'Cash6mGeneral_6mNL25R25' ? '30' : '100')
  const hasExplicitBoard = q.has('board')
  const hasExplicitPreflop = q.has('preflop_actions')
  const hasExplicitHistory = q.has('history_spot')
  const rawFlopActions = q.get('flop_actions') ?? ''
  const rawTurnActions = q.get('turn_actions') ?? ''
  const rawRiverActions = q.get('river_actions') ?? ''
  const hasPostflopActions = Boolean(rawFlopActions) || Boolean(rawTurnActions) || Boolean(rawRiverActions)

  const openInPreflop = !hasExplicitBoard && (hasExplicitHistory || hasExplicitPreflop) && !hasPostflopActions
  const board = hasExplicitBoard
    ? (q.get('board') ?? '').replace(/\s+/g, '')
    : openInPreflop
      ? ''
      : tab === 'custom'
        ? 'Ts7h3s'
        : gametype === 'Cash6mGeneral_6mNL25R25'
          ? 'Ts7h3s'
          : 'AsKd7c'

  const rawPreflopActions = hasExplicitPreflop
    ? (q.get('preflop_actions') ?? '')
    : board
      ? getDefaultPreflopLineForMode(gametype)
      : ''

  const boardCards = parseBoardCards(board)
  const pfAnalysis = analyzePreflopActions(
    rawPreflopActions,
    inferPlayersCountFromGametype(gametype),
    Number(depth) || 100,
  )
  const preflopActions = boardCards.length === 0 ? pfAnalysis.normalized : rawPreflopActions

  const flopAnalysis = analyzeStreetActions(rawFlopActions)
  const turnAnalysis = analyzeStreetActions(rawTurnActions)
  const riverAnalysis = analyzeStreetActions(rawRiverActions)

  const flopActions = boardCards.length >= 3 ? flopAnalysis.normalized : ''
  const turnActions = boardCards.length >= 4 && flopAnalysis.reason !== 'fold' ? turnAnalysis.normalized : ''
  const riverActions =
    boardCards.length >= 5 && flopAnalysis.reason !== 'fold' && turnAnalysis.reason !== 'fold'
      ? riverAnalysis.normalized
      : ''

  const rawHistorySpot = Math.max(0, Math.trunc(Number(q.get('history_spot') ?? 0) || 0))
  const normalizedPostflopCount =
    (boardCards.length >= 3 ? flopAnalysis.tokens.length : 0) +
    (boardCards.length >= 4 && flopAnalysis.reason !== 'fold' ? turnAnalysis.tokens.length : 0) +
    (boardCards.length >= 5 && flopAnalysis.reason !== 'fold' && turnAnalysis.reason !== 'fold'
      ? riverAnalysis.tokens.length
      : 0)

  let historySpot = rawHistorySpot
  if (boardCards.length === 0) {
    historySpot = Math.min(rawHistorySpot, pfAnalysis.tokens.length)
  } else if (hasPostflopActions) {
    historySpot = Math.min(rawHistorySpot, normalizedPostflopCount)
  }

  return {
    tab,
    solutionType: tab === 'custom' ? 'custom' : solType,
    gametype,
    depth,
    board,
    preflopActions,
    flopActions,
    turnActions,
    riverActions,
    historySpot,
    variant,
    openCreateDialog,
  }
}

export function buildStudyQueryString(params: {
  tab: StudyTab
  gametype: string
  depth: string
  board: string
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
}): string {
  const q = new URLSearchParams()
  if (params.tab === 'custom') {
    q.set('strategy_view', 'strategy')
    q.set('solution_type', 'custom')
  } else if (params.tab === 'reports' || params.tab === 'ranges' || params.tab === 'breakdown' || params.tab === 'strategy') {
    q.set('strategy_view', params.tab)
  }
  q.set('gametype', params.gametype)
  q.set('depth', params.depth)
  if (params.board) q.set('board', params.board)
  if (params.preflopActions) q.set('preflop_actions', params.preflopActions)
  if (params.flopActions) q.set('flop_actions', params.flopActions)
  if (params.turnActions) q.set('turn_actions', params.turnActions)
  if (params.riverActions) q.set('river_actions', params.riverActions)
  q.set('history_spot', String(params.historySpot))
  return q.toString()
}

export function buildPracticeTrainerHref(params: {
  gametype: string
  depth: string
  board: string
  preflopActions: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  historySpot?: number
  actorPos?: string
  villainPos?: string
}): string {
  const q = new URLSearchParams()
  q.set('fh_start_spot', 'custom_spot')
  q.set('fh_groups_selection', 'manual')
  if (params.actorPos && params.villainPos) {
    q.set('fh_groups', `${params.actorPos}_vs_${params.villainPos}`)
  }
  q.set('gametype', params.gametype)
  q.set('depth', params.depth)
  if (params.board) q.set('board', params.board)
  if (params.preflopActions) q.set('preflop_actions', params.preflopActions)
  if (params.flopActions) q.set('flop_actions', params.flopActions)
  if (params.turnActions) q.set('turn_actions', params.turnActions)
  if (params.riverActions) q.set('river_actions', params.riverActions)
  q.set('history_spot', String(params.historySpot ?? 0))
  return `${routes.practice.section.href({ section: 'trainer' })}?${q.toString()}`
}

export function normalizeSpotSolution(raw: any): SpotSolutionModel {
  return {
    spotKey: String(raw.spotKey ?? ''),
    gametype: String(raw.gametype ?? 'Cash6mGeneral_6mNL25R25'),
    depth: String(raw.depth ?? '30'),
    street: (raw.street ?? 'flop') as SpotSolutionModel['street'],
    board: String(raw.board ?? ''),
    preflopActions: String(raw.preflopActions ?? ''),
    flopActions: normalizeClosedStreetActions(String(raw.flopActions ?? '')),
    turnActions: normalizeClosedStreetActions(String(raw.turnActions ?? '')),
    riverActions: normalizeClosedStreetActions(String(raw.riverActions ?? '')),
    historySpot: Number(raw.historySpot ?? 0),
    actorPos: String(raw.actorPos ?? 'BB'),
    villainPos: String(raw.villainPos ?? 'CO'),
    potType: String(raw.potType ?? 'SRP'),
    potBb: Number(raw.potBb ?? 5.5),
    stackBb: Number(raw.stackBb ?? 30),
    exactPrecomputed: Boolean(raw.exactPrecomputed),
    solvedInBrowser: Boolean(raw.solvedInBrowser),
    actions: Array.isArray(raw.actions) ? raw.actions : [],
    heroRangeCount: Number(raw.heroRangeCount ?? 0),
    villainRangeCount: Number(raw.villainRangeCount ?? 0),
    avgEv: Number(raw.avgEv ?? 0),
    avgEq: Number(raw.avgEq ?? 0.5),
    avgEqr: Number(raw.avgEqr ?? 1),
    matrix: raw.matrix ?? {},
    combos: Array.isArray(raw.combos) ? raw.combos : [],
    breakdown: Array.isArray(raw.breakdown) ? raw.breakdown : [],
    blockers: Array.isArray(raw.blockers) ? raw.blockers : [],
  }
}

export function normalizeBrowserSolve(
  res: BrowserSolveResult,
  meta: {
    gametype: string
    depth: string
    preflopActions: string
    flopActions: string
    turnActions: string
    riverActions: string
    historySpot: number
    potType?: string
  },
): SpotSolutionModel {
  const heroRangeCount = Math.round(
    Object.values(res.matrix).reduce((sum, c) => sum + (c.combos || 0), 0),
  )
  return {
    spotKey: res.spotKey,
    gametype: meta.gametype,
    depth: meta.depth,
    street: res.street,
    board: res.board,
    preflopActions: meta.preflopActions,
    flopActions: normalizeClosedStreetActions(meta.flopActions),
    turnActions: normalizeClosedStreetActions(meta.turnActions),
    riverActions: normalizeClosedStreetActions(meta.riverActions),
    historySpot: meta.historySpot,
    actorPos: res.actorPos,
    villainPos: res.villainPos,
    potType: meta.potType ?? 'Custom CFR',
    potBb: res.potBb,
    stackBb: res.stackBb,
    exactPrecomputed: false,
    solvedInBrowser: true,
    exploitabilityBb100: res.exploitabilityBb100,
    elapsedMs: res.elapsedMs,
    iterations: res.iterations,
    actions: res.actions,
    heroRangeCount,
    villainRangeCount: Math.round(heroRangeCount * 0.9),
    avgEv: res.avgEv,
    avgEq: res.avgEq,
    avgEqr: res.avgEqr,
    matrix: res.matrix,
    combos: res.combos,
    breakdown: res.breakdown,
    blockers: res.blockers,
  }
}

function classifyCodeKind(code: string): SpotAction['kind'] {
  if (code === 'F') return 'fold'
  if (code === 'C') return 'call'
  if (code === 'X') return 'check'
  if (code.startsWith('RAI') || code === 'AI') return 'allin'
  return 'raise'
}

function formatCodeLabel(code: string): string {
  if (code === 'F') return 'Fold 100%'
  if (code === 'C') return 'Call'
  if (code === 'X') return 'Check'
  if (code.startsWith('RAI')) return 'Allin'
  if (code.startsWith('R')) return `Raise ${code.slice(1)}`
  if (code.startsWith('B')) return `Bet ${code.slice(1)}%`
  return code
}

export function buildActionRailNodes(
  spot: SpotSolutionModel,
  playersCount = inferPlayersCountFromGametype(spot.gametype),
): {
  preflopSteps: RailStep[]
  flopSteps: RailStep[]
  turnSteps: RailStep[]
  riverSteps: RailStep[]
} {
  const depthVal = Number(spot.depth) || 100
  const pf = analyzePreflopActions(spot.preflopActions, playersCount, depthVal)
  const tokens = pf.tokens
  const preflopSteps: RailStep[] = []

  if (tokens.length === 0 && spot.street === 'preflop') {
    preflopSteps.push({
      id: 'pf-0',
      street: 'preflop',
      pos: spot.actorPos || pf.actorPos || pf.seats[0] || 'UTG',
      stackBb: depthVal,
      potBb: spot.potBb || pf.potBb || 1.5,
      active: true,
      preflopActions: '',
      flopActions: '',
      turnActions: '',
      riverActions: '',
      historySpot: 0,
      options: spot.actions.map((a) => ({
        code: a.code,
        label: a.label,
        kind: a.kind,
        freq: a.totalFreq,
        picked: false,
        nextActions: a.code,
        nextHistorySpot: 1,
      })),
    })
  } else {
    for (const s of pf.steps) {
      const isCurrentPreflop = spot.street === 'preflop' && s.index === tokens.length - 1 && spot.historySpot === s.index
      preflopSteps.push({
        id: `pf-${s.index}`,
        street: 'preflop',
        pos: s.pos,
        stackBb: depthVal,
        potBb: s.potBb,
        active: isCurrentPreflop,
        preflopActions: s.prefix,
        flopActions: '',
        turnActions: '',
        riverActions: '',
        historySpot: s.index,
        options: [
          {
            code: s.code,
            label: formatCodeLabel(s.code),
            kind: s.kind,
            picked: true,
            nextActions: tokens.slice(0, s.index + 1).join('-'),
            nextHistorySpot: s.index + 1,
          },
        ],
      })
    }
    if (spot.street === 'preflop' && tokens.length > 0 && !pf.closed) {
      preflopSteps.push({
        id: `pf-${tokens.length}`,
        street: 'preflop',
        pos: spot.actorPos || pf.actorPos || pf.seats[0]!,
        stackBb: depthVal,
        potBb: spot.potBb || pf.potBb,
        active: true,
        preflopActions: pf.normalized,
        flopActions: '',
        turnActions: '',
        riverActions: '',
        historySpot: tokens.length,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: a.totalFreq,
          picked: false,
          nextActions: `${pf.normalized}-${a.code}`,
          nextHistorySpot: tokens.length + 1,
        })),
      })
    }
  }

  const boardCards = parseBoardCards(spot.board)
  const flopSteps: RailStep[] = []
  const turnSteps: RailStep[] = []
  const riverSteps: RailStep[] = []

  const postflopOrder = ['SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN']
  const resolvePostflopPositions = (actor: string, villain: string): { oopPos: string; ipPos: string } => {
    if (actor === 'OOP' || villain === 'OOP' || actor === 'IP' || villain === 'IP') {
      if (pf.activePositions.length >= 2) {
        const ordered = pf.activePositions.toSorted((a, b) => {
          const ia = postflopOrder.indexOf(a)
          const ib = postflopOrder.indexOf(b)
          return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
        })
        return { oopPos: ordered[0]!, ipPos: ordered[ordered.length - 1]! }
      }
      return { oopPos: 'OOP', ipPos: 'IP' }
    }
    const idxA = postflopOrder.indexOf(actor)
    const idxB = postflopOrder.indexOf(villain)
    if (idxA >= 0 && idxB >= 0 && idxA !== idxB) {
      return idxA < idxB ? { oopPos: actor, ipPos: villain } : { oopPos: villain, ipPos: actor }
    }
    if (pf.activePositions.length >= 2) {
      const ordered = pf.activePositions.toSorted((a, b) => {
        const ia = postflopOrder.indexOf(a)
        const ib = postflopOrder.indexOf(b)
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
      })
      return { oopPos: ordered[0]!, ipPos: ordered[ordered.length - 1]! }
    }
    return { oopPos: actor || 'OOP', ipPos: villain || 'IP' }
  }

  const flopAnalysis = analyzeStreetActions(spot.flopActions)
  const turnAnalysis = analyzeStreetActions(spot.turnActions)

  const formatStreetPos = (seatPos: string, role: 'OOP' | 'IP') =>
    !seatPos || seatPos === role ? role : `${seatPos} ${role}`

  const buildStreetRail = (
    streetName: 'flop' | 'turn' | 'river',
    actionsStr: string,
    targetList: RailStep[],
    streetBaseOffset: number,
  ) => {
    const analysis = analyzeStreetActions(actionsStr)
    const acts = analysis.tokens
    const { oopPos, ipPos } = resolvePostflopPositions(spot.actorPos, spot.villainPos)
    const isCurrentStreet = spot.street === streetName

    // Root decision of this street
    if (acts.length === 0) {
      if (!isCurrentStreet) return
      const resolvedRootPos =
        spot.actorPos === 'OOP' ? oopPos : spot.actorPos === 'IP' ? ipPos : spot.actorPos
      targetList.push({
        id: `${streetName}-0`,
        street: streetName,
        pos: formatStreetPos(resolvedRootPos, resolvedRootPos === oopPos ? 'OOP' : 'IP'),
        stackBb: spot.stackBb,
        potBb: spot.potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? '' : spot.flopActions,
        turnActions: streetName === 'turn' ? '' : spot.turnActions,
        riverActions: streetName === 'river' ? '' : spot.riverActions,
        historySpot: streetBaseOffset,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: a.totalFreq,
          picked: false,
          nextActions: a.code,
          nextHistorySpot: streetBaseOffset + 1,
        })),
      })
      return
    }

    for (let i = 0; i < acts.length; i++) {
      const prefix = acts.slice(0, i).join('-')
      const tok = acts[i]!
      const pos = i % 2 === 0 ? formatStreetPos(oopPos, 'OOP') : formatStreetPos(ipPos, 'IP')
      targetList.push({
        id: `${streetName}-${i}`,
        street: streetName,
        pos,
        stackBb: spot.stackBb,
        potBb: spot.potBb,
        active: false,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? prefix : spot.flopActions,
        turnActions: streetName === 'turn' ? prefix : spot.turnActions,
        riverActions: streetName === 'river' ? prefix : spot.riverActions,
        historySpot: streetBaseOffset + i,
        options: [
          {
            code: tok,
            label: formatCodeLabel(tok),
            kind: classifyCodeKind(tok),
            picked: true,
            nextActions: prefix,
            nextHistorySpot: streetBaseOffset + i,
          },
        ],
      })
    }

    if (isCurrentStreet && !analysis.closed) {
      const activeIdx = acts.length
      const activePosLabel =
        spot.actorPos === 'OOP'
          ? formatStreetPos(oopPos, 'OOP')
          : spot.actorPos === 'IP'
            ? formatStreetPos(ipPos, 'IP')
            : formatStreetPos(
                spot.actorPos,
                spot.actorPos === oopPos ? 'OOP' : spot.actorPos === ipPos ? 'IP' : activeIdx % 2 === 0 ? 'OOP' : 'IP',
              )
      targetList.push({
        id: `${streetName}-${acts.length}`,
        street: streetName,
        pos: activePosLabel,
        stackBb: spot.stackBb,
        potBb: spot.potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? analysis.normalized : spot.flopActions,
        turnActions: streetName === 'turn' ? analysis.normalized : spot.turnActions,
        riverActions: streetName === 'river' ? analysis.normalized : spot.riverActions,
        historySpot: streetBaseOffset + acts.length,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: a.totalFreq,
          picked: false,
          nextActions: `${analysis.normalized}-${a.code}`,
          nextHistorySpot: streetBaseOffset + acts.length + 1,
        })),
      })
    }
  }

  if (boardCards.length >= 3) {
    buildStreetRail('flop', spot.flopActions, flopSteps, 0)
  }
  if (boardCards.length >= 4 && flopAnalysis.reason !== 'fold') {
    buildStreetRail('turn', spot.turnActions, turnSteps, flopAnalysis.tokens.length)
  }
  if (boardCards.length >= 5 && flopAnalysis.reason !== 'fold' && turnAnalysis.reason !== 'fold') {
    buildStreetRail('river', spot.riverActions, riverSteps, flopAnalysis.tokens.length + turnAnalysis.tokens.length)
  }

  return { preflopSteps, flopSteps, turnSteps, riverSteps }
}

export function filterGameModes(
  modes: readonly GameModeItem[],
  filters: GmfFilters,
  search: string,
  starredIds: ReadonlySet<string>,
  onlyStarred: boolean,
): GameModeItem[] {
  const q = search.trim().toLowerCase()
  return modes.filter((m) => {
    if (onlyStarred && !starredIds.has(m.id)) return false
    if (filters.format !== 'all' && m.format !== filters.format) return false
    if (filters.gameType !== 'all' && m.gameType !== filters.gameType) return false
    if (filters.players !== 'all' && m.players !== filters.players) return false
    if (filters.postflop === 'SingleSize' && m.treeStyle !== 'SingleSize') return false
    if (filters.postflop === 'MultiSize' && m.treeStyle === 'SingleSize') return false
    if (filters.stackBb !== 'all' && m.stackBb !== filters.stackBb) return false
    if (filters.preflopStyle !== 'all' && m.treeStyle !== filters.preflopStyle) return false
    if (filters.stakes !== 'all' && m.stakes !== filters.stakes) return false
    if (filters.openSize !== 'all' && m.openSize !== filters.openSize) return false
    if (filters.cashDrop !== 'all' && m.cashDrop !== filters.cashDrop) return false
    if (q) {
      const hay = `${m.id} ${m.name} ${m.format} ${m.stakes} ${m.treeStyle} ${m.stackBb}bb`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

function buildDefaultMatrix(): Record<string, MatrixCell> {
  const actions = [
    { code: 'X', kind: 'check' },
    { code: 'B33', kind: 'bet' },
    { code: 'B75', kind: 'bet' },
    { code: 'B125', kind: 'bet' },
  ] as const
  const matrix: Record<string, MatrixCell> = {}
  for (const hand of grid) {
    let h = 0
    for (let i = 0; i < hand.length; i++) h = (h * 33 + hand.charCodeAt(i)) % 1009
    const isStrong = hand.includes('A') || hand.includes('K') || (hand.length === 2 && 'AKQJT9'.includes(hand[0]!))
    const isSuited = hand.endsWith('s')
    const b33 = isStrong ? 0.34 + (h % 25) / 100 : 0.14 + (h % 15) / 100
    const b75 = isStrong ? 0.18 + (h % 18) / 100 : isSuited ? 0.12 : 0.04
    const b125 = isStrong && h % 3 === 0 ? 0.12 : 0.02
    const x = Math.max(0, Number((1 - b33 - b75 - b125).toFixed(4)))
    const ev = isStrong ? Number((2.4 + (h % 45) / 10).toFixed(2)) : Number(((h % 24) / 10 - 0.5).toFixed(2))
    const eq = isStrong ? Number((0.54 + (h % 22) / 100).toFixed(3)) : Number((0.28 + (h % 22) / 100).toFixed(3))
    matrix[hand] = {
      hand,
      combos: hand.length === 2 ? 6 : isSuited ? 4 : 12,
      reach: isStrong ? 0.92 : isSuited ? 0.68 : 0.35,
      ev,
      eq,
      eqr: 0.96,
      probs: {
        X: x,
        B33: Number(b33.toFixed(4)),
        B75: Number(b75.toFixed(4)),
        B125: Number(b125.toFixed(4)),
      },
      actionEvs: {
        [actions[0].code]: Number((ev * 0.96).toFixed(2)),
        [actions[1].code]: ev,
        [actions[2].code]: Number((ev + (isStrong ? 0.14 : -0.35)).toFixed(2)),
        [actions[3].code]: Number((ev + (isStrong ? 0.22 : -0.68)).toFixed(2)),
      },
    }
  }
  return matrix
}

export const DEFAULT_OFFLINE_SPOT: SpotSolutionModel = {
  spotKey: 'Cash6mGeneral_6mNL25R25|30|F-F-R2.5-F-F-R7-C|0|Ts7h3s|||',
  gametype: 'Cash6mGeneral_6mNL25R25',
  depth: '30',
  street: 'flop',
  board: 'Ts7h3s',
  preflopActions: 'F-F-R2.5-F-F-R7-C',
  flopActions: '',
  turnActions: '',
  riverActions: '',
  historySpot: 0,
  actorPos: 'CO',
  villainPos: 'BB',
  potType: '3bet',
  potBb: 14.5,
  stackBb: 23,
  exactPrecomputed: true,
  solvedInBrowser: false,
  actions: [
    { code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0.642, combosCount: 184 },
    { code: 'B33', label: 'Bet 4.8', sizeBb: 4.8, kind: 'bet', totalFreq: 0.245, combosCount: 70 },
    { code: 'B75', label: 'Bet 10.9', sizeBb: 10.9, kind: 'bet', totalFreq: 0.088, combosCount: 25 },
    { code: 'B125', label: 'Bet 18.1', sizeBb: 18.1, kind: 'bet', totalFreq: 0.025, combosCount: 7 },
  ],
  heroRangeCount: 286,
  villainRangeCount: 263,
  avgEv: 6.95,
  avgEq: 0.486,
  avgEqr: 0.96,
  matrix: buildDefaultMatrix(),
  combos: [
    {
      combo: 'AsKs',
      hand: 'AKs',
      weight: 0.95,
      ev: 9.84,
      eq: 0.614,
      eqr: 1.04,
      blockerEvDelta: 0.19,
      blockerFoldDelta: 3.1,
      probs: { X: 0.32, B33: 0.44, B75: 0.18, B125: 0.06 },
      actionEvs: { X: 9.41, B33: 9.84, B75: 9.72, B125: 9.35 },
      handCategory: '高牌',
      drawCategory: '同花听牌',
    },
    {
      combo: 'AhKh',
      hand: 'AKs',
      weight: 0.95,
      ev: 7.12,
      eq: 0.462,
      eqr: 0.95,
      blockerEvDelta: 0.11,
      blockerFoldDelta: 2.2,
      probs: { X: 0.56, B33: 0.34, B75: 0.08, B125: 0.02 },
      actionEvs: { X: 7.12, B33: 7.04, B75: 6.72, B125: 6.21 },
      handCategory: '高牌',
      drawCategory: '两张高牌',
    },
    {
      combo: 'AdKd',
      hand: 'AKs',
      weight: 0.95,
      ev: 7.05,
      eq: 0.458,
      eqr: 0.95,
      blockerEvDelta: 0.09,
      blockerFoldDelta: 2.0,
      probs: { X: 0.58, B33: 0.33, B75: 0.07, B125: 0.02 },
      actionEvs: { X: 7.05, B33: 6.99, B75: 6.65, B125: 6.18 },
      handCategory: '高牌',
      drawCategory: '两张高牌',
    },
    {
      combo: 'AcKc',
      hand: 'AKs',
      weight: 0.95,
      ev: 7.08,
      eq: 0.46,
      eqr: 0.95,
      blockerEvDelta: 0.1,
      blockerFoldDelta: 2.1,
      probs: { X: 0.57, B33: 0.34, B75: 0.07, B125: 0.02 },
      actionEvs: { X: 7.08, B33: 7.01, B75: 6.68, B125: 6.19 },
      handCategory: '高牌',
      drawCategory: '两张高牌',
    },
    {
      combo: 'QsQd',
      hand: 'QQ',
      weight: 1.0,
      ev: 11.42,
      eq: 0.784,
      eqr: 1.08,
      blockerEvDelta: 0.15,
      blockerFoldDelta: 2.8,
      probs: { X: 0.24, B33: 0.42, B75: 0.28, B125: 0.06 },
      actionEvs: { X: 10.91, B33: 11.42, B75: 11.35, B125: 10.88 },
      handCategory: '超对',
      drawCategory: '无听牌',
    },
  ],
  breakdown: [
    { category: '顶对', group: 'made', combos: 42.4, pct: 14.8, ev: 9.21, eq: 0.682, probs: { X: 0.382, B33: 0.44, B75: 0.148, B125: 0.03 } },
    { category: '超对', group: 'made', combos: 18.0, pct: 6.3, ev: 11.45, eq: 0.788, probs: { X: 0.215, B33: 0.41, B75: 0.295, B125: 0.08 } },
    { category: '同花听牌', group: 'draw', combos: 31.2, pct: 10.9, ev: 8.64, eq: 0.562, probs: { X: 0.48, B33: 0.32, B75: 0.15, B125: 0.05 } },
    { category: '双头顺听牌', group: 'draw', combos: 19.5, pct: 6.8, ev: 7.82, eq: 0.514, probs: { X: 0.412, B33: 0.368, B75: 0.17, B125: 0.05 } },
    { category: '高牌', group: 'made', combos: 68.8, pct: 24.1, ev: 3.12, eq: 0.312, probs: { X: 0.794, B33: 0.161, B75: 0.035, B125: 0.01 } },
  ],
  blockers: [
    { card: 'As', rank: 'A', suit: 's', heroFoldDeltaPct: -2.8, villainContinueDeltaPct: -3.6, evShiftBb: 0.18 },
    { card: 'Ks', rank: 'K', suit: 's', heroFoldDeltaPct: -2.3, villainContinueDeltaPct: -3.0, evShiftBb: 0.15 },
    { card: 'Qs', rank: 'Q', suit: 's', heroFoldDeltaPct: -1.9, villainContinueDeltaPct: -2.5, evShiftBb: 0.12 },
    { card: 'Js', rank: 'J', suit: 's', heroFoldDeltaPct: -1.4, villainContinueDeltaPct: -1.9, evShiftBb: 0.09 },
    { card: 'Th', rank: 'T', suit: 'h', heroFoldDeltaPct: -1.0, villainContinueDeltaPct: -1.4, evShiftBb: 0.06 },
  ],
}
