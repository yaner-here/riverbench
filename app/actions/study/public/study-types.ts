import type { SpotAction, MatrixCell, SpotSolutionModel } from '../../../data/public/spot-solution.ts'
import {
  analyzePreflopActions,
  formatPostflopSeatLabel,
  inferPlayersCountFromGametype,
  orderPostflopPositions,
  parseBoardCards,
  simulateHandProgression,
  simulatePostflopStreet,
  type PostflopStreetSimulation,
} from '../../../data/public/hand-progression.ts'
import { grid } from '../../../data/public/poker.js'
import { normalizeSampleEvidence } from '../../../data/public/gto-sample-evidence.ts'
import type { BrowserSolveRequest, BrowserSolveResult } from '../../../data/public/solver-client.ts'
import type { GtoSpotPayload } from '../../../data/storage/interfaces.ts'
import { routes } from '../../../routes.ts'

export type StudyMatrixView = 'strategy' | 'ranges'
export type StudyTab = StudyMatrixView | 'custom' | 'plo'
export type StudyDataTab = 'overview' | 'breakdown' | 'reports'

export interface StudyTabs {
  tab: StudyTab
  matrixView: StudyMatrixView
  dataTab: StudyDataTab
}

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
  preflopDepths?: number[]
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

export interface StudyUrlParams extends StudyTabs {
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

function raiseSize(action: SpotAction): number {
  if (action.sizeBb != null && Number.isFinite(action.sizeBb)) return action.sizeBb
  // Older packed actions may only encode their size in the action code.
  const encoded = /^R(\d+(?:\.\d+)?)$/.exec(action.code)
  return encoded ? Number(encoded[1]) : NaN
}

export function actionColorMap(actions: readonly SpotAction[]): Record<string, string> {
  const raiseSizes = [...new Set(actions.filter((action) => action.kind === 'raise').map(raiseSize).filter(Number.isFinite))]
    .sort((a, b) => a - b)
  const raiseColors = new Map(raiseSizes.map((size, index) => {
    const tint = raiseSizes.length > 1 ? 32 * (1 - index / (raiseSizes.length - 1)) : 0
    return [size, tint > 0 ? `color-mix(in srgb, var(--clr-R1), white ${tint.toFixed(2)}%)` : 'var(--clr-R1)']
  }))

  const map: Record<string, string> = {}
  let aggIdx = 0
  for (const action of actions) {
    map[action.code] = action.kind === 'raise'
      ? raiseColors.get(raiseSize(action)) ?? getActionColor(action.kind)
      : getActionColor(action.kind, aggIdx)
    if (action.kind === 'bet' || action.kind === 'raise') aggIdx++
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

export function getBrowserNodelockRequest(spot: SpotSolutionModel, locks: NodelockEntry[]): BrowserSolveRequest | undefined {
  return spot.browserSolveRequest && { ...spot.browserSolveRequest, locks }
}

export function createClosedSpotState(
  base: SpotSolutionModel,
  overrides: Partial<SpotSolutionModel>,
): SpotSolutionModel {
  const emptyMatrix: Record<string, MatrixCell> = {}
  for (const hc of grid) {
    emptyMatrix[hc] = {
      hand: hc,
      combos: 0,
      reach: 0,
      ev: 0,
      eq: 0,
      eqr: 0,
      probs: {},
      actionEvs: {},
    }
  }
  return {
    ...base,
    ...overrides,
    exactPrecomputed: false,
    gtoLibrarySource: undefined,
    sampleEvidence: undefined,
    livePreflopEvidence: undefined,
    fullTreeEvidence: undefined,
    preflopActionPreview: undefined,
    solvedInBrowser: false,
    solverBackend: undefined,
    browserSolveRequest: undefined,
    exploitabilityBb100: undefined,
    elapsedMs: undefined,
    iterations: undefined,
    actions: [],
    avgEv: 0,
    avgEq: 0.5,
    avgEqr: 0,
    matrix: emptyMatrix,
    ploBuckets: undefined,
    combos: [],
    breakdown: [],
    blockers: [],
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

export function getDefaultPreflopLineForMode(gametype: string): string {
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

export function parseStudyTabs(q: URLSearchParams, subpage?: string): StudyTabs {
  const strategy_view = q.get('strategy_view')
  const openCreateDialog = q.get('dialogs')?.includes('create-custom-solution')

  const matrixView = subpage === 'ranges' || strategy_view === 'ranges' ? 'ranges' : 'strategy'
  let tab: StudyTab = matrixView
  if (subpage === 'plo') tab = 'plo'
  else if (subpage === 'custom' || q.get('solution_type') === 'custom' || openCreateDialog) tab = 'custom'

  const dataTab = q.get('data_tab')
  if (dataTab === 'reports' || dataTab === 'breakdown' || dataTab === 'overview') return { tab, matrixView, dataTab }
  if (subpage === 'reports' || strategy_view === 'reports') return { tab, matrixView, dataTab: 'reports' }
  if (subpage === 'breakdown' || strategy_view === 'breakdown') return { tab, matrixView, dataTab: 'breakdown' }
  return { tab, matrixView, dataTab: 'overview' }
}

export function parseStudySearchParams(search: string, subpage?: string): StudyUrlParams {
  const q = new URLSearchParams(search)
  const tabs = parseStudyTabs(q, subpage)
  const { tab } = tabs
  const openCreateDialog = (q.get('dialogs') ?? '').includes('create-custom-solution')

  const gametypeParam = q.get('gametype')
  const ploCards = gametypeParam?.match(/^PLO([45])/i)?.[1]
  const variantParam = q.get('variant') ?? (ploCards ? 'plo' + ploCards : undefined)
  const variant: GameVariant =
    variantParam === 'plo5'
      ? 'plo5'
      : variantParam === 'plo4' || subpage === 'plo'
        ? 'plo4'
        : 'nlholdem'

  const gametype =
    gametypeParam ||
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
    ...tabs,
    solutionType: tab === 'custom' || q.get('solution_type') === 'custom' ? 'custom' : 'library',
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
  customMatrixView?: StudyMatrixView
  dataTab?: StudyDataTab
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
    q.set('strategy_view', params.customMatrixView ?? 'strategy')
    q.set('solution_type', 'custom')
  } else if (params.tab !== 'plo') {
    q.set('strategy_view', params.tab)
  }
  if (params.dataTab && params.dataTab !== 'overview') q.set('data_tab', params.dataTab)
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
  const sampleEvidence = raw.solverSource === 'sampled_mccfr' ? normalizeSampleEvidence(raw.sampleEvidence) : undefined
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
    gtoLibrarySource: sampleEvidence ? 'sampled_mccfr' :
      raw.solverSource === 'native_cfr' || raw.solverSource === 'baseline_fallback' ? raw.solverSource : 'unspecified',
    sampleEvidence,
    solvedInBrowser: Boolean(raw.solvedInBrowser),
    actions: Array.isArray(raw.actions) ? raw.actions : [],
    heroRangeCount: Number(raw.heroRangeCount ?? 0),
    villainRangeCount: Number(raw.villainRangeCount ?? 0),
    avgEv: Number(raw.avgEv ?? 0),
    avgEq: Number(raw.avgEq ?? 0.5),
    avgEqr: Number(raw.avgEqr ?? 1),
    matrix: raw.matrix ?? {},
    ...(raw.ploBuckets ? { ploBuckets: raw.ploBuckets } : {}),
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
    solverBackend: res.solverBackend,
    exploitabilityBb100: res.exploitabilityBb100,
    elapsedMs: res.elapsedMs,
    iterations: res.iterations,
    actions: res.actions,
    heroRangeCount: res.heroRangeCount || heroRangeCount,
    villainRangeCount: res.villainRangeCount || heroRangeCount,
    avgEv: res.avgEv,
    avgEq: res.avgEq,
    avgEqr: res.avgEqr,
    matrix: res.matrix,
    ...(res.ploBuckets ? { ploBuckets: res.ploBuckets } : {}),
    combos: res.combos,
    breakdown: res.breakdown,
    blockers: res.blockers,
  }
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
        freq: spot.heroRangeCount > 0 ? a.totalFreq : undefined,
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
          freq: spot.heroRangeCount > 0 ? a.totalFreq : undefined,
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
        return { label: formatPostflopSeatLabel(reSim.actorPos), seat: reSim.actorPos }
      }
      if (spot.actorPos === 'OOP') {
        const s = activeList[0] ?? 'OOP'
        return { label: formatPostflopSeatLabel(s), seat: s }
      }
      if (spot.actorPos === 'IP') {
        const s = activeList[activeList.length - 1] ?? 'IP'
        return { label: formatPostflopSeatLabel(s), seat: s }
      }
      const fallbackSeat = reSim.actorPos || spot.actorPos || activeList[0] || 'OOP'
      return { label: formatPostflopSeatLabel(fallbackSeat), seat: fallbackSeat }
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
