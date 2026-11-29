import type { GtoSpotQuery } from '../../../data/public/gto-library-types.ts'
import { analyzePreflopActions, inferPlayersCountFromGametype, parseBoardCards, simulateHandProgression } from '../../../data/public/hand-progression.ts'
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

export function normalizeStudyCustomBoard(raw: string): string | undefined {
  const compact = raw.replace(/\s+/g, '')
  const parsed = parseBoardCards(compact)
  if (parsed.length < 3 || parsed.length * 2 !== compact.length) return
  return parsed.map(({ code }) => code).join('')
}

function parseStudyTabs(q: URLSearchParams, subpage?: string): StudyTabs {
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

function setStudySpotFields(q: URLSearchParams, params: GtoSpotQuery) {
  q.set('gametype', params.gametype)
  q.set('depth', params.depth)
  if (params.board) q.set('board', params.board)
  if (params.preflopActions) q.set('preflop_actions', params.preflopActions)
  if (params.flopActions) q.set('flop_actions', params.flopActions)
  if (params.turnActions) q.set('turn_actions', params.turnActions)
  if (params.riverActions) q.set('river_actions', params.riverActions)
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
  setStudySpotFields(q, params)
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
  setStudySpotFields(q, params)
  q.set('history_spot', String(params.historySpot ?? 0))
  return `${routes.practice.section.href({ section: 'trainer' })}?${q.toString()}`
}
