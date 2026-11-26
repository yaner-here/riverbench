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
  nextStreet: 'turn' | 'river' | null
  isHandComplete: boolean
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

export function getCurrentStreetStatus(params: {
  board: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
}): CurrentStreetStatus {
  const boardCount = parseBoardCards(params.board).length
  const flopAnalysis = analyzeStreetActions(params.flopActions ?? '')
  const turnAnalysis = analyzeStreetActions(params.turnActions ?? '')
  const riverAnalysis = analyzeStreetActions(params.riverActions ?? '')

  if (boardCount < 3) {
    const empty = analyzeStreetActions('')
    return {
      street: 'preflop',
      boardCount,
      actionsStr: '',
      analysis: empty,
      closed: false,
      reason: null,
      needsNextStreetCard: false,
      nextStreet: null,
      isHandComplete: false,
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
  const board = hasExplicitBoard
    ? (q.get('board') ?? '').replace(/\s+/g, '')
    : tab === 'custom'
      ? 'Ts7h3s'
      : gametype === 'Cash6mGeneral_6mNL25R25'
        ? 'Ts7h3s'
        : 'AsKd7c'

  const preflopActions = hasExplicitPreflop
    ? (q.get('preflop_actions') ?? '')
    : board
      ? getDefaultPreflopLineForMode(gametype)
      : ''

  const boardCards = parseBoardCards(board)
  const rawFlopActions = q.get('flop_actions') ?? ''
  const rawTurnActions = q.get('turn_actions') ?? ''
  const rawRiverActions = q.get('river_actions') ?? ''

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
  const hasPostflopActions = Boolean(rawFlopActions) || Boolean(rawTurnActions) || Boolean(rawRiverActions)
  const normalizedPostflopCount =
    (boardCards.length >= 3 ? flopAnalysis.tokens.length : 0) +
    (boardCards.length >= 4 && flopAnalysis.reason !== 'fold' ? turnAnalysis.tokens.length : 0) +
    (boardCards.length >= 5 && flopAnalysis.reason !== 'fold' && turnAnalysis.reason !== 'fold'
      ? riverAnalysis.tokens.length
      : 0)

  let historySpot = rawHistorySpot
  if (boardCards.length === 0) {
    const preflopCount = preflopActions ? preflopActions.split('-').filter(Boolean).length : 0
    historySpot = Math.min(rawHistorySpot, preflopCount)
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

export function buildActionRailNodes(spot: SpotSolutionModel): {
  preflopSteps: RailStep[]
  flopSteps: RailStep[]
  turnSteps: RailStep[]
  riverSteps: RailStep[]
} {
  const depthVal = Number(spot.depth) || 100
  const seats = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB']
  const tokens = spot.preflopActions ? spot.preflopActions.split('-').filter(Boolean) : []
  const preflopSteps: RailStep[] = []

  if (tokens.length === 0 && spot.street === 'preflop') {
    preflopSteps.push({
      id: 'pf-0',
      street: 'preflop',
      pos: spot.actorPos || 'UTG',
      stackBb: depthVal,
      potBb: spot.potBb || 1.5,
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
    const folded = new Set<number>()
    let cursor = 0
    let runningPot = 1.5
    for (let i = 0; i < tokens.length; i++) {
      while (folded.has(cursor % seats.length) && folded.size < seats.length) cursor++
      const seatIdx = cursor % seats.length
      const pos = seats[seatIdx]!
      const tok = tokens[i]!
      const kind = classifyCodeKind(tok)
      const prefix = tokens.slice(0, i).join('-')
      const isCurrentPreflop = spot.street === 'preflop' && i === tokens.length - 1 && spot.historySpot === i
      if (kind === 'fold') folded.add(seatIdx)
      if (tok.startsWith('R')) {
        const amt = Number(tok.slice(1))
        if (Number.isFinite(amt)) runningPot += amt
      } else if (kind === 'call') {
        runningPot += 2.5
      }
      preflopSteps.push({
        id: `pf-${i}`,
        street: 'preflop',
        pos,
        stackBb: depthVal,
        potBb: Number(runningPot.toFixed(1)),
        active: isCurrentPreflop,
        preflopActions: prefix,
        flopActions: '',
        turnActions: '',
        riverActions: '',
        historySpot: i,
        options: [
          {
            code: tok,
            label: formatCodeLabel(tok),
            kind,
            picked: true,
            nextActions: tokens.slice(0, i + 1).join('-'),
            nextHistorySpot: i + 1,
          },
        ],
      })
      cursor++
    }
    if (spot.street === 'preflop' && tokens.length > 0) {
      preflopSteps.push({
        id: `pf-${tokens.length}`,
        street: 'preflop',
        pos: spot.actorPos,
        stackBb: depthVal,
        potBb: spot.potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: '',
        turnActions: '',
        riverActions: '',
        historySpot: spot.historySpot,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: a.totalFreq,
          picked: false,
          nextActions: `${spot.preflopActions}-${a.code}`,
          nextHistorySpot: spot.historySpot + 1,
        })),
      })
    }
  }

  const boardCards = parseBoardCards(spot.board)
  const flopSteps: RailStep[] = []
  const turnSteps: RailStep[] = []
  const riverSteps: RailStep[] = []

  const buildStreetRail = (
    streetName: 'flop' | 'turn' | 'river',
    actionsStr: string,
    targetList: RailStep[],
  ) => {
    const analysis = analyzeStreetActions(actionsStr)
    const acts = analysis.tokens
    const oopPos = spot.actorPos === 'BB' || spot.actorPos === 'SB' || spot.actorPos === 'OOP' ? spot.actorPos : spot.villainPos
    const ipPos = oopPos === spot.actorPos ? spot.villainPos : spot.actorPos
    const isCurrentStreet = spot.street === streetName

    // Root decision of this street
    if (acts.length === 0) {
      if (!isCurrentStreet) return
      targetList.push({
        id: `${streetName}-0`,
        street: streetName,
        pos: `${spot.actorPos} ${spot.actorPos === oopPos ? 'OOP' : 'IP'}`,
        stackBb: spot.stackBb,
        potBb: spot.potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? '' : spot.flopActions,
        turnActions: streetName === 'turn' ? '' : spot.turnActions,
        riverActions: streetName === 'river' ? '' : spot.riverActions,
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
      return
    }

    for (let i = 0; i < acts.length; i++) {
      const prefix = acts.slice(0, i).join('-')
      const tok = acts[i]!
      const pos = i % 2 === 0 ? `${oopPos} OOP` : `${ipPos} IP`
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
        historySpot: i,
        options: [
          {
            code: tok,
            label: formatCodeLabel(tok),
            kind: classifyCodeKind(tok),
            picked: true,
            nextActions: prefix,
            nextHistorySpot: i,
          },
        ],
      })
    }

    if (isCurrentStreet && !analysis.closed) {
      targetList.push({
        id: `${streetName}-${acts.length}`,
        street: streetName,
        pos: `${spot.actorPos}`,
        stackBb: spot.stackBb,
        potBb: spot.potBb,
        active: true,
        preflopActions: spot.preflopActions,
        flopActions: streetName === 'flop' ? analysis.normalized : spot.flopActions,
        turnActions: streetName === 'turn' ? analysis.normalized : spot.turnActions,
        riverActions: streetName === 'river' ? analysis.normalized : spot.riverActions,
        historySpot: spot.historySpot,
        options: spot.actions.map((a) => ({
          code: a.code,
          label: a.label,
          kind: a.kind,
          freq: a.totalFreq,
          picked: false,
          nextActions: `${analysis.normalized}-${a.code}`,
          nextHistorySpot: acts.length + 1,
        })),
      })
    }
  }

  const flopAnalysis = analyzeStreetActions(spot.flopActions)
  const turnAnalysis = analyzeStreetActions(spot.turnActions)

  if (boardCards.length >= 3) {
    buildStreetRail('flop', spot.flopActions, flopSteps)
  }
  if (boardCards.length >= 4 && flopAnalysis.reason !== 'fold') {
    buildStreetRail('turn', spot.turnActions, turnSteps)
  }
  if (boardCards.length >= 5 && flopAnalysis.reason !== 'fold' && turnAnalysis.reason !== 'fold') {
    buildStreetRail('river', spot.riverActions, riverSteps)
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
