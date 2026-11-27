import { grid } from '../../../data/public/poker.js'
import type { BrowserSolveResult } from '../../../data/public/solver-client.ts'
import { routes } from '../../../routes.ts'

export type StudyTab =
  | 'strategy'
  | 'ranges'
  | 'breakdown'
  | 'reports'
  | 'custom'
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
  hasAggression: boolean
  lastAggressorPos: string | null
  actorPos: string | null
  activePositions: string[]
  closed: boolean
  reason: StreetCloseReason
  facingBetBb: number
}

export interface HandProgressionState {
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

export const POSTFLOP_SEAT_ORDER = ['SB', 'BB', 'UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN'] as const

export function orderPostflopPositions(positions: readonly string[]): string[] {
  return [...positions].sort((a, b) => {
    const ia = POSTFLOP_SEAT_ORDER.indexOf(a as (typeof POSTFLOP_SEAT_ORDER)[number])
    const ib = POSTFLOP_SEAT_ORDER.indexOf(b as (typeof POSTFLOP_SEAT_ORDER)[number])
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
}

export function formatPostflopSeatLabel(seatPos: string, activeList: readonly string[]): string {
  if (!seatPos || seatPos === 'OOP' || seatPos === 'IP') return seatPos || 'OOP'
  if (activeList.length >= 2) {
    if (seatPos === activeList[0]) return `${seatPos} OOP`
    if (seatPos === activeList[activeList.length - 1]) return `${seatPos} IP`
  }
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

export function simulatePostflopStreet(
  actionsStr: string,
  initialSeats?: readonly string[],
  initialPotBb = 10,
  initialStacksBySeat?: Readonly<Record<string, number>>,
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
  const startPotBb = Number(Math.max(0, initialPotBb || 0).toFixed(1))
  let potBb = Number(Math.max(0, initialPotBb || 0).toFixed(2))
  let highestBet = 0
  let hasAggression = false
  let lastAggressorPos: string | null = null

  if (n <= 1) {
    const remainingBySeat = Object.fromEntries(seats.map((p) => [p, Number(startStack(p).toFixed(1))]))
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
      potBb: Number(potBb.toFixed(1)),
      highestBet: 0,
      hasAggression: false,
      lastAggressorPos: null,
      actorPos: null,
      activePositions: [...seats],
      closed: true,
      reason: 'fold',
      facingBetBb: 0,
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
    const seatIdx = pending.shift()!
    const pos = seats[seatIdx]!
    const seatCap = startStack(pos)
    const raw = rawTokens[i]!
    const upper = raw.toUpperCase()
    const tok = upper === 'X' || upper === 'F' || upper === 'C' || upper === 'RAI' || upper === 'AI' ? upper : raw
    const kind = classifyPostflopActionKind(tok)
    const prefix = tokens.join('-')
    const potBeforeBb = Number(potBb.toFixed(1))
    const committedBefore = committed[pos] ?? 0
    const stackBeforeBb = Math.max(0, Number((seatCap - committedBefore).toFixed(1)))
    const toCallBeforeBb = Math.max(0, Number((Math.min(seatCap, highestBet) - committedBefore).toFixed(2)))
    const activeBefore = seats.filter((s) => !folded.has(s))
    const roleLabel = formatPostflopSeatLabel(pos, activeBefore)

    if (upper === 'F') {
      folded.add(pos)
      lastActionBySeat[pos] = 'Fold'
    } else if (upper === 'X') {
      lastActionBySeat[pos] = 'Check'
    } else if (upper === 'C') {
      const target = Math.min(seatCap, highestBet)
      const added = Math.max(0, target - committedBefore)
      committed[pos] = Number((committedBefore + added).toFixed(2))
      potBb = Number((potBb + added).toFixed(2))
      lastActionBySeat[pos] = 'Call'
    } else {
      hasAggression = true
      let target = highestBet
      if (upper === 'RAI' || upper === 'AI') {
        target = seatCap
      } else if (upper.startsWith('B')) {
        const pct = Number(tok.slice(1)) || 33
        const rawBet = Number(((potBb * pct) / 100).toFixed(1))
        target = Math.min(seatCap, Math.max(highestBet, Math.max(0.5, rawBet)))
      } else {
        const parsed = Number(tok.slice(1))
        const fallbackRaise =
          highestBet > 0 ? Number((highestBet * 2.5).toFixed(1)) : Number((potBb * 0.75).toFixed(1))
        target = Math.min(seatCap, Math.max(highestBet, parsed > 0 ? parsed : fallbackRaise))
      }
      const added = Math.max(0, target - committedBefore)
      committed[pos] = Number((committedBefore + added).toFixed(2))
      potBb = Number((potBb + added).toFixed(2))
      if (target > highestBet + 1e-6) {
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

    const committedAfterBb = committed[pos] ?? 0
    const stackAfterBb = Math.max(0, Number((seatCap - committedAfterBb).toFixed(1)))
    tokens.push(tok)
    steps.push({
      index: steps.length,
      pos,
      roleLabel,
      code: tok,
      kind,
      potBeforeBb,
      potAfterBb: Number(potBb.toFixed(1)),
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

  const activePositions = seats.filter((s) => !folded.has(s))
  const actorPos = closed ? null : seats[pending[0] ?? 0] ?? null
  const actorCommitted = actorPos ? (committed[actorPos] ?? 0) : 0
  const actorCap = actorPos ? startStack(actorPos) : 0
  const facingBetBb =
    actorPos && !closed ? Math.max(0, Number((Math.min(actorCap, highestBet) - actorCommitted).toFixed(1))) : 0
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
    potBb: Number(potBb.toFixed(1)),
    highestBet: Number(highestBet.toFixed(2)),
    hasAggression,
    lastAggressorPos,
    actorPos,
    activePositions,
    closed,
    reason,
    facingBetBb,
  }
}

export function analyzeStreetActions(
  actionsStr: string,
  playersOrSeats?: number | readonly string[],
): StreetActionAnalysis {
  const seats =
    typeof playersOrSeats === 'number'
      ? Array.from({ length: Math.max(2, Math.trunc(playersOrSeats)) }, (_, i) => `P${i}`)
      : playersOrSeats
  const sim = simulatePostflopStreet(actionsStr, seats)
  return {
    tokens: sim.tokens,
    normalized: sim.normalized,
    closed: sim.closed,
    reason: sim.reason,
    hasAggression: sim.hasAggression,
  }
}

export function normalizeClosedStreetActions(
  actionsStr: string,
  playersOrSeats?: number | readonly string[],
): string {
  return analyzeStreetActions(actionsStr, playersOrSeats).normalized
}

export function ensureClosedNonFoldStreet(
  rawActs: string,
  streetSeats: readonly string[],
  defaultBetCode?: string,
): string {
  const seats = streetSeats.length >= 2 ? orderPostflopPositions(streetSeats) : ['OOP', 'IP']
  const sim = simulatePostflopStreet(rawActs, seats)
  if (sim.closed && sim.reason !== 'fold') return sim.normalized
  if (sim.tokens.length === 0 || sim.reason === 'fold') {
    if (!defaultBetCode) return Array.from({ length: seats.length }, () => 'X').join('-')
    if (seats.length === 2) return `X-${defaultBetCode}-C`
    return [defaultBetCode, ...Array.from({ length: seats.length - 1 }, () => 'C')].join('-')
  }
  const tokens = [...sim.tokens]
  const fillCode = sim.hasAggression ? 'C' : 'X'
  for (let guard = 0; guard < seats.length + 2; guard++) {
    tokens.push(fillCode)
    const nextSim = simulatePostflopStreet(tokens.join('-'), seats)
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

  for (let i = 0; i < rawTokens.length; i++) {
    if (pending.length === 0) break
    const seatIdx = pending.shift()!
    const pos = seats[seatIdx]!
    const raw = rawTokens[i]!
    const upper = raw.toUpperCase()
    const tok = upper === 'X' || upper === 'F' || upper === 'C' || upper === 'RAI' || upper === 'AI' ? upper : raw
    const kind = classifyCodeKind(tok)
    const prefix = tokens.join('-')
    const stackBeforeBb = Math.max(0, Number((capForSeat(seatIdx) - (committed[pos] ?? 0)).toFixed(1)))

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
      const seatCap = capForSeat(seatIdx)
      const parsedSize =
        upper === 'RAI' || upper === 'AI'
          ? seatCap
          : Number(tok.slice(1)) || Number((highestBet * 2.5).toFixed(1))
      const target = Math.min(seatCap, Math.max(highestBet, parsedSize))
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
          if (!folded.has(candidate) && (committed[candidate] ?? 0) < capForSeat(j) - 1e-6) {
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

  const flop =
    boardCount >= 3
      ? simulatePostflopStreet(params.flopActions ?? '', flopStartSeats, flopStartPotBb, flopStartStacks)
      : simulatePostflopStreet('', flopStartSeats, flopStartPotBb, flopStartStacks)

  const turn =
    boardCount >= 4 && flop.reason !== 'fold'
      ? simulatePostflopStreet(params.turnActions ?? '', flop.activePositions, flop.potBb, flop.remainingBySeat)
      : simulatePostflopStreet('', flop.activePositions, flop.potBb, flop.remainingBySeat)

  const river =
    boardCount >= 5 && flop.reason !== 'fold' && turn.reason !== 'fold'
      ? simulatePostflopStreet(params.riverActions ?? '', turn.activePositions, turn.potBb, turn.remainingBySeat)
      : simulatePostflopStreet('', turn.activePositions, turn.potBb, turn.remainingBySeat)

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
        preflop.seats.map((s) => [s, Number((preflop.remainingBySeat[s] ?? depthVal).toFixed(1))]),
      ),
      currentStreetCommittedBySeat: preflop.committed,
      actorPos: actor,
      villainPos: preflop.villainPos,
      facingBetBb:
        actor && !preflop.closed
          ? Math.max(0, Number((preflop.highestBet - (preflop.committed[actor] ?? 0)).toFixed(2)))
          : 0,
      actorStreetStartStackBb: actorIdx >= 0 ? depthVal : depthVal,
      actorStackBeforeBb: Number(actorRemaining.toFixed(1)),
      currentEffectiveStackBb: Number(actorRemaining.toFixed(1)),
      potType: basePotType,
    }
  }

  const activeSim = street === 'flop' ? flop : street === 'turn' ? turn : river
  const streetStartStacks =
    street === 'flop' ? flopStartStacks : street === 'turn' ? flop.remainingBySeat : turn.remainingBySeat
  const remainingBySeat: Record<string, number> = {}
  for (const s of preflop.seats) {
    if (activeSim.remainingBySeat[s] !== undefined) {
      remainingBySeat[s] = Number(activeSim.remainingBySeat[s]!.toFixed(1))
    } else if (turn.remainingBySeat[s] !== undefined && boardCount >= 4) {
      remainingBySeat[s] = Number(turn.remainingBySeat[s]!.toFixed(1))
    } else if (flop.remainingBySeat[s] !== undefined) {
      remainingBySeat[s] = Number(flop.remainingBySeat[s]!.toFixed(1))
    } else {
      remainingBySeat[s] = Number((preflop.remainingBySeat[s] ?? depthVal).toFixed(1))
    }
  }
  for (const [k, v] of Object.entries(activeSim.remainingBySeat)) {
    if (remainingBySeat[k] === undefined) remainingBySeat[k] = Number(v.toFixed(1))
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
    actorStreetStartStackBb: Number(Math.max(0.5, effectiveStreetStart).toFixed(1)),
    actorStackBeforeBb: Number(Math.max(0, actorNowRemaining).toFixed(1)),
    currentEffectiveStackBb: Number(Math.max(0, actorNowRemaining).toFixed(1)),
    potType,
  }
}

export function derivePostflopRangesFromPreflop(
  pf: PreflopActionAnalysis,
  actorPos: string,
  villainPos: string,
): { oopRange: string; ipRange: string } {
  const rangeForSeat = (pos: string): string => {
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
      if (pos === 'BB') {
        return 'JJ,TT,99,88,77,66,55,44,33,22,AQs,AJs,ATs,A9s,A8s,A7s,A6s,A5s,A4s,A3s,A2s,KQs,KJs,KTs,K9s,K8s,QJs,QTs,Q9s,JTs,J9s,T9s,T8s,98s,87s,76s,65s,54s,AQo,AJo,ATo,KQo,KJo,QJo,JTo'
      }
      // Cold caller (CO/BTN/SB)
      return 'JJ,TT,99,88,77,66,55,44,33,22,AQs,AJs,ATs,A9s,A5s,A4s,KQs,KJs,KTs,QJs,QTs,JTs,T9s,98s,87s,76s,65s,AQo,AJo,KQo'
    }
    if (pf.raisesCount === 2) {
      return 'AA,KK,QQ,JJ,TT,99,88,77,AKs,AQs,AJs,ATs,A5s,A4s,KQs,KJs,QJs,JTs,T9s,98s,AKo,AQo'
    }
    return 'AA,KK,QQ,JJ,TT,AKs,AQs,A5s,AKo'
  }

  const ordered = orderPostflopPositions([actorPos, villainPos])
  const oopSeat = ordered[0] ?? actorPos
  const ipSeat = ordered[ordered.length - 1] ?? villainPos
  return {
    oopRange: rangeForSeat(oopSeat),
    ipRange: rangeForSeat(ipSeat),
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
  const pf = analyzePreflopActions(params.preflopActions, playersCount, depthVal, params.gametype)
  const actorPos = pf.actorPos ?? pf.winnerPos ?? pf.lastAggressorPos ?? pf.seats[0]!
  const villainPos = pf.villainPos
  const committedActor = pf.committed[actorPos] ?? 0
  const actorRemainingBeforeBb = Math.max(0, Number((depthVal - committedActor).toFixed(1)))
  const toCall = Math.max(0, Number((pf.highestBet - committedActor).toFixed(2)))
  const isBbOption = actorPos === 'BB' && toCall <= 0.01 && pf.raisesCount === 0
  const isPlo = /^PLO/i.test(params.gametype)
  const isNoColdCall = /Simple|NoLimp/i.test(params.gametype)
  const limpersCount = pf.steps.filter((s) => s.kind === 'call').length
  const hasLimpers = limpersCount > 0

  const defaultOpenAmt = /Straddle/i.test(params.gametype)
    ? 4
    : /9m/i.test(params.gametype)
      ? 2.25
      : /8m|Mtt/i.test(params.gametype)
        ? 2.1
        : /Spins|HuSng/i.test(params.gametype)
          ? 2
          : actorPos === 'SB'
            ? 3
            : 2.5

  const rawActions: SpotAction[] = []
  if (!pf.closed) {
    if (pf.raisesCount === 0) {
      if (isBbOption) {
        rawActions.push({ code: 'X', label: 'Check', sizeBb: null, kind: 'check', totalFreq: 0, combosCount: 0 })
        const isoAmt = Math.min(depthVal, Number((3 + limpersCount * 0.5).toFixed(1)))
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
        if (!isPlo) {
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
        const allowLimp =
          !isNoColdCall && (hasLimpers || actorPos === 'SB' || playersCount === 2 || isPlo || /General|Ante/i.test(params.gametype))
        if (allowLimp && toCall > 0) {
          rawActions.push({
            code: 'C',
            label: 'Call',
            sizeBb: toCall,
            kind: 'call',
            totalFreq: 0,
            combosCount: 0,
          })
        }
        const openOrIsoAmt = Math.min(
          depthVal,
          hasLimpers ? Number((2.5 + limpersCount * 1.0).toFixed(1)) : defaultOpenAmt,
        )
        if (openOrIsoAmt < depthVal) {
          rawActions.push({
            code: `R${openOrIsoAmt}`,
            label: hasLimpers ? `Iso ${openOrIsoAmt}` : `Raise ${openOrIsoAmt}`,
            sizeBb: openOrIsoAmt,
            kind: 'raise',
            totalFreq: 0,
            combosCount: 0,
          })
        }
        if (!isPlo) {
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
    } else {
      rawActions.push({ code: 'F', label: 'Fold', sizeBb: null, kind: 'fold', totalFreq: 0, combosCount: 0 })
      const allowColdCall = !isNoColdCall || actorPos === 'BB' || pf.raisesCount >= 2
      if (allowColdCall) {
        rawActions.push({ code: 'C', label: 'Call', sizeBb: toCall, kind: 'call', totalFreq: 0, combosCount: 0 })
      }
      if (pf.highestBet < depthVal * 0.85) {
        const coldCallersCount =
          pf.raisesCount === 1
            ? pf.steps.slice(pf.steps.findIndex((s) => s.kind === 'raise') + 1).filter((s) => s.kind === 'call').length
            : 0
        const mult =
          pf.raisesCount === 1
            ? (actorPos === 'SB' || actorPos === 'BB' ? 4 : 3) + coldCallersCount
            : 2.5
        const nextRaise = Number((pf.highestBet * mult).toFixed(1))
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
      if (!isPlo && pf.highestBet < depthVal) {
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
    potType: pf.closed && pf.activePositions.length >= 3 ? `${pf.activePositions.length}人底池 · ${potType}` : potType,
    potBb: pf.potBb,
    stackBb: actorRemainingBeforeBb || depthVal,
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
  const isPostflop = spot.street !== 'preflop' && parseBoardCards(spot.board).length >= 3
  const prog = simulateHandProgression({
    gametype: spot.gametype,
    depth: depthVal,
    playersCount,
    preflopActions: spot.preflopActions,
    flopActions: spot.flopActions,
    turnActions: spot.turnActions,
    riverActions: spot.riverActions,
    board: isPostflop ? spot.board : '',
    fallbackPotBb: spot.potBb,
    fallbackStackBb: spot.stackBb,
  })
  const pf = prog.preflop
  const activePF = prog.currentActivePositions

  let resolvedActorPos = spot.actorPos
  let resolvedVillainPos = spot.villainPos
  if (isPostflop) {
    if (prog.actorPos && prog.preflop.readyForFlop && prog.flopStartSeats.length >= 3) {
      resolvedActorPos = prog.actorPos
      resolvedVillainPos = prog.villainPos
    } else if ((spot.actorPos === 'OOP' || spot.actorPos === 'IP') && activePF.length >= 2) {
      const orderedActive = orderPostflopPositions(activePF)
      const oopPos = orderedActive[0]!
      const ipPos = orderedActive[orderedActive.length - 1]!
      resolvedActorPos = spot.actorPos === 'OOP' ? oopPos : ipPos
      resolvedVillainPos = spot.actorPos === 'OOP' ? ipPos : oopPos
    }
  }

  const activeStreetSim =
    spot.street === 'flop' ? prog.flop : spot.street === 'turn' ? prog.turn : spot.street === 'river' ? prog.river : null

  return pf.seats.map((pos) => {
    const isFolded = prog.allFoldedPositions.has(pos)
    const committedPreflop = pf.committed[pos] ?? 0
    const isHero = !isFolded && !closed && resolvedActorPos === pos
    const isVillain =
      !isHero &&
      !isFolded &&
      (resolvedVillainPos === pos ||
        (!pf.closed && pf.lastAggressorPos === pos) ||
        (activePF.length === 2 && activePF.includes(pos) && resolvedActorPos !== pos))
    const remainingBb =
      isPostflop && pf.readyForFlop
        ? (prog.remainingBySeat[pos] ?? spot.stackBb)
        : isPostflop
          ? spot.stackBb
          : Math.max(0, Number((depthVal - committedPreflop).toFixed(1)))
    const streetCommitted = isPostflop
      ? Number((activeStreetSim?.committed[pos] ?? 0).toFixed(1))
      : committedPreflop

    return {
      pos,
      isHero,
      isVillain,
      isFolded,
      isDealer: pos === 'BTN',
      committedBb: streetCommitted,
      remainingBb,
      lastAction:
        (isPostflop ? activeStreetSim?.lastActionBySeat[pos] : undefined) ?? pf.lastActionBySeat[pos],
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
    { x: 30, y: 21 },
    { x: 70, y: 21 },
    { x: 84, y: 50 },
    { x: 70, y: 79 },
    { x: 30, y: 79 },
    { x: 16, y: 50 },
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
  gametype?: string
}): CurrentStreetStatus {
  const boardCount = parseBoardCards(params.board).length
  const playersCount =
    params.playersCount ?? (params.gametype ? inferPlayersCountFromGametype(params.gametype) : 6)
  const depthVal = Number(params.depth) || 100
  const pf = analyzePreflopActions(params.preflopActions ?? '', playersCount, depthVal, params.gametype)

  if (boardCount < 3) {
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

  const flopSeats =
    pf.readyForFlop && pf.activePositions.length >= 2 ? orderPostflopPositions(pf.activePositions) : ['OOP', 'IP']
  const flopStacks = pf.readyForFlop ? pf.remainingBySeat : undefined
  const flopSim = simulatePostflopStreet(params.flopActions ?? '', flopSeats, pf.potBb, flopStacks)
  const flopAnalysis: StreetActionAnalysis = {
    tokens: flopSim.tokens,
    normalized: flopSim.normalized,
    closed: flopSim.closed,
    reason: flopSim.reason,
    hasAggression: flopSim.hasAggression,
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

  const turnSim = simulatePostflopStreet(
    params.turnActions ?? '',
    flopSim.activePositions,
    flopSim.potBb,
    pf.readyForFlop ? flopSim.remainingBySeat : undefined,
  )
  const turnAnalysis: StreetActionAnalysis = {
    tokens: turnSim.tokens,
    normalized: turnSim.normalized,
    closed: turnSim.closed,
    reason: turnSim.reason,
    hasAggression: turnSim.hasAggression,
  }

  if (boardCount === 4) {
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

  const riverSim = simulatePostflopStreet(
    params.riverActions ?? '',
    turnSim.activePositions,
    turnSim.potBb,
    pf.readyForFlop ? turnSim.remainingBySeat : undefined,
  )
  const riverAnalysis: StreetActionAnalysis = {
    tokens: riverSim.tokens,
    normalized: riverSim.normalized,
    closed: riverSim.closed,
    reason: riverSim.reason,
    hasAggression: riverSim.hasAggression,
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
  if (/Straddle/i.test(gametype)) return 'F-F-R4-F-C-F'
  if (/9m/i.test(gametype)) return 'F-F-F-F-F-F-R2.25-F-C'
  if (/8m/i.test(gametype)) return 'F-F-F-F-F-R2.1-F-C'
  if (/4m/i.test(gametype)) return 'F-R2.5-F-C'
  if (gametype === 'Spins3mGeneral_NoLimp') return 'R2-F-C'
  if (gametype === 'HuSngGeneral_Hu20') return 'R2-C'
  if (gametype === 'CashHuGeneral_HuNL100R100') return 'R2.5-C'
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
    gametype,
  )
  const preflopActions = boardCards.length === 0 ? pfAnalysis.normalized : rawPreflopActions

  const prog = simulateHandProgression({
    gametype,
    depth,
    preflopActions,
    flopActions: rawFlopActions,
    turnActions: rawTurnActions,
    riverActions: rawRiverActions,
    board,
  })

  const flopActions = boardCards.length >= 3 ? prog.flop.normalized : ''
  const turnActions = boardCards.length >= 4 && prog.flop.reason !== 'fold' ? prog.turn.normalized : ''
  const riverActions =
    boardCards.length >= 5 && prog.flop.reason !== 'fold' && prog.turn.reason !== 'fold'
      ? prog.river.normalized
      : ''

  const rawHistorySpot = Math.max(0, Math.trunc(Number(q.get('history_spot') ?? 0) || 0))
  const normalizedPostflopCount =
    (boardCards.length >= 3 ? prog.flop.tokens.length : 0) +
    (boardCards.length >= 4 && prog.flop.reason !== 'fold' ? prog.turn.tokens.length : 0) +
    (boardCards.length >= 5 && prog.flop.reason !== 'fold' && prog.turn.reason !== 'fold'
      ? prog.river.tokens.length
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
  const gametype = String(raw.gametype ?? 'Cash6mGeneral_6mNL25R25')
  const depth = String(raw.depth ?? '30')
  const preflopActions = String(raw.preflopActions ?? '')
  const board = String(raw.board ?? '')
  const prog = simulateHandProgression({
    gametype,
    depth,
    preflopActions,
    flopActions: String(raw.flopActions ?? ''),
    turnActions: String(raw.turnActions ?? ''),
    riverActions: String(raw.riverActions ?? ''),
    board,
  })
  return {
    spotKey: String(raw.spotKey ?? ''),
    gametype,
    depth,
    street: (raw.street ?? 'flop') as SpotSolutionModel['street'],
    board,
    preflopActions,
    flopActions: prog.flop.normalized,
    turnActions: prog.turn.normalized,
    riverActions: prog.river.normalized,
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
    playersCount?: number
  },
): SpotSolutionModel {
  const heroRangeCount = Math.round(
    Object.values(res.matrix).reduce((sum, c) => sum + (c.combos || 0), 0),
  )
  const prog = simulateHandProgression({
    gametype: meta.gametype,
    depth: meta.depth,
    playersCount: meta.playersCount,
    preflopActions: meta.preflopActions,
    flopActions: meta.flopActions,
    turnActions: meta.turnActions,
    riverActions: meta.riverActions,
    board: res.board,
    fallbackPotBb: res.potBb,
    fallbackStackBb: res.stackBb,
  })
  return {
    spotKey: res.spotKey,
    gametype: meta.gametype,
    depth: meta.depth,
    street: res.street,
    board: res.board,
    preflopActions: meta.preflopActions,
    flopActions: prog.flop.normalized,
    turnActions: prog.turn.normalized,
    riverActions: prog.river.normalized,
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
  flopPotBb: number
  turnPotBb: number
  riverPotBb: number
} {
  const depthVal = Number(spot.depth) || 100
  const boardCards = parseBoardCards(spot.board)
  const prog = simulateHandProgression({
    gametype: spot.gametype,
    depth: depthVal,
    playersCount,
    preflopActions: spot.preflopActions,
    flopActions: spot.flopActions,
    turnActions: spot.turnActions,
    riverActions: spot.riverActions,
    board: spot.board,
    fallbackPotBb: spot.potBb,
    fallbackStackBb: spot.stackBb,
  })
  const pf = prog.preflop
  const tokens = pf.tokens
  const preflopSteps: RailStep[] = []

  if (tokens.length === 0 && spot.street === 'preflop') {
    const rootPos = spot.actorPos || pf.actorPos || pf.seats[0] || 'UTG'
    const rootStack = Number((pf.remainingBySeat[rootPos] ?? depthVal).toFixed(1))
    preflopSteps.push({
      id: 'pf-0',
      street: 'preflop',
      pos: rootPos,
      stackBb: rootStack,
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
        stackBb: s.stackBeforeBb,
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
      const openPos = spot.actorPos || pf.actorPos || pf.seats[0]!
      const openStack = Number((pf.remainingBySeat[openPos] ?? depthVal).toFixed(1))
      preflopSteps.push({
        id: `pf-${tokens.length}`,
        street: 'preflop',
        pos: openPos,
        stackBb: openStack,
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

  const flopSteps: RailStep[] = []
  const turnSteps: RailStep[] = []
  const riverSteps: RailStep[] = []

  // When a 2-player spot specifies explicit non-generic seats on an incomplete preflop (e.g. Custom/mock), honor them
  const resolveTwoWayOverrideSeats = (baseSeats: string[]): string[] => {
    if (pf.readyForFlop && baseSeats.length >= 2) return baseSeats
    const a = spot.actorPos
    const v = spot.villainPos
    if (
      a &&
      v &&
      a !== 'OOP' &&
      a !== 'IP' &&
      v !== 'OOP' &&
      v !== 'IP' &&
      a !== v
    ) {
      return orderPostflopPositions([a, v])
    }
    return baseSeats
  }

  const buildStreetRail = (
    streetName: 'flop' | 'turn' | 'river',
    sim: PostflopStreetSimulation,
    targetList: RailStep[],
    streetBaseOffset: number,
  ) => {
    const isCurrentStreet = spot.street === streetName
    const streetSeats = resolveTwoWayOverrideSeats(sim.seats)
    const reSim =
      streetSeats !== sim.seats
        ? simulatePostflopStreet(
            streetName === 'flop' ? spot.flopActions : streetName === 'turn' ? spot.turnActions : spot.riverActions,
            streetSeats,
            sim.startPotBb,
            pf.readyForFlop ? undefined : Object.fromEntries(streetSeats.map((s) => [s, spot.stackBb])),
          )
        : sim
    const acts = reSim.tokens

    const resolveActiveStepLabel = (): { label: string; seat: string } => {
      const activeList = reSim.activePositions
      if (pf.readyForFlop && reSim.actorPos) {
        return { label: formatPostflopSeatLabel(reSim.actorPos, activeList), seat: reSim.actorPos }
      }
      if (spot.actorPos === 'OOP') {
        const s = activeList[0] ?? 'OOP'
        return { label: formatPostflopSeatLabel(s, activeList), seat: s }
      }
      if (spot.actorPos === 'IP') {
        const s = activeList[activeList.length - 1] ?? 'IP'
        return { label: formatPostflopSeatLabel(s, activeList), seat: s }
      }
      const fallbackSeat = reSim.actorPos || spot.actorPos || activeList[0] || 'OOP'
      return { label: formatPostflopSeatLabel(fallbackSeat, activeList), seat: fallbackSeat }
    }

    if (acts.length === 0) {
      if (!isCurrentStreet) return
      const { label, seat } = resolveActiveStepLabel()
      const stepStack = pf.readyForFlop
        ? Number((reSim.remainingBySeat[seat] ?? spot.stackBb).toFixed(1))
        : spot.stackBb
      targetList.push({
        id: `${streetName}-0`,
        street: streetName,
        pos: label,
        stackBb: stepStack,
        potBb: pf.readyForFlop ? reSim.potBb : spot.potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? '' : prog.flop.normalized,
        turnActions: streetName === 'turn' ? '' : prog.turn.normalized,
        riverActions: streetName === 'river' ? '' : prog.river.normalized,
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

    for (let i = 0; i < reSim.steps.length; i++) {
      const st = reSim.steps[i]!
      targetList.push({
        id: `${streetName}-${i}`,
        street: streetName,
        pos: st.roleLabel,
        stackBb: pf.readyForFlop ? st.stackBeforeBb : spot.stackBb,
        potBb: pf.readyForFlop ? st.potBeforeBb : spot.potBb,
        active: false,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? st.prefix : prog.flop.normalized,
        turnActions: streetName === 'turn' ? st.prefix : prog.turn.normalized,
        riverActions: streetName === 'river' ? st.prefix : prog.river.normalized,
        historySpot: streetBaseOffset + i,
        options: [
          {
            code: st.code,
            label: formatCodeLabel(st.code),
            kind: st.kind,
            picked: true,
            nextActions: st.prefix,
            nextHistorySpot: streetBaseOffset + i,
          },
        ],
      })
    }

    if (isCurrentStreet && !reSim.closed) {
      const { label, seat } = resolveActiveStepLabel()
      const stepStack = pf.readyForFlop
        ? Number((reSim.remainingBySeat[seat] ?? spot.stackBb).toFixed(1))
        : spot.stackBb
      targetList.push({
        id: `${streetName}-${acts.length}`,
        street: streetName,
        pos: label,
        stackBb: stepStack,
        potBb: pf.readyForFlop ? reSim.potBb : spot.potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? reSim.normalized : prog.flop.normalized,
        turnActions: streetName === 'turn' ? reSim.normalized : prog.turn.normalized,
        riverActions: streetName === 'river' ? reSim.normalized : prog.river.normalized,
        historySpot: streetBaseOffset + acts.length,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: a.totalFreq,
          picked: false,
          nextActions: `${reSim.normalized}-${a.code}`,
          nextHistorySpot: streetBaseOffset + acts.length + 1,
        })),
      })
    }
  }

  if (boardCards.length >= 3) {
    buildStreetRail('flop', prog.flop, flopSteps, 0)
  }
  if (boardCards.length >= 4 && prog.flop.reason !== 'fold') {
    buildStreetRail('turn', prog.turn, turnSteps, prog.flop.tokens.length)
  }
  if (boardCards.length >= 5 && prog.flop.reason !== 'fold' && prog.turn.reason !== 'fold') {
    buildStreetRail('river', prog.river, riverSteps, prog.flop.tokens.length + prog.turn.tokens.length)
  }

  return {
    preflopSteps,
    flopSteps,
    turnSteps,
    riverSteps,
    flopPotBb: pf.readyForFlop ? prog.flop.startPotBb : spot.potBb,
    turnPotBb: pf.readyForFlop ? prog.turn.startPotBb : spot.potBb,
    riverPotBb: pf.readyForFlop ? prog.river.startPotBb : spot.potBb,
  }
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
  actorPos: 'BB',
  villainPos: 'CO',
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
