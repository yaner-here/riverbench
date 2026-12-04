import type { GtoGameMode, GtoSpotQuery } from '../../../data/public/gto-library-types.ts'
import { analyzePreflopActions, inferPlayersCountFromGametype, parseBoardCards, simulateHandProgression } from '../../../data/public/hand-progression.ts'
import { NL25_LIMP_PROFILE, NL25_SB_COMPLETE_PROFILE } from '../../../data/public/nl25-game-modes.ts'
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
  trainerReview?: boolean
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
  rangeStart?: number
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

type StudyGameModeLocation = Pick<StudyUrlParams, 'gametype' | 'depth' | 'variant' | 'board' |
  'preflopActions' | 'flopActions' | 'turnActions' | 'riverActions' | 'historySpot'>

export function getStudyGameModeDestination(current: StudyGameModeLocation, mode: GtoGameMode, resetHistory: boolean): StudyGameModeLocation {
  const variant = mode.variant === 'plo4' || mode.variant === 'plo5' ? mode.variant : 'nlholdem'
  const replayLocation: StudyGameModeLocation = { ...current, gametype: mode.id, depth: String(mode.stackBb), variant }
  if (!resetHistory && variant === current.variant) {
    const previous = simulateHandProgression(current)
    const next = simulateHandProgression({ ...replayLocation, playersCount: mode.players })
    const sameSeats = next.preflop.seats.join(',') === previous.preflop.seats.join(',')
    const line = [current.preflopActions, current.flopActions, current.turnActions, current.riverActions]
    const streets = ['preflop', 'flop', 'turn', 'river'] as const
    const sameLine = streets.every((street, index) =>
      next[street].normalized === line[index] &&
      next[street].steps.every((step, i) => step.pos === previous[street].steps[i]?.pos))
    // Replaying a numeric raise must place the named wager, even at a shallower stack.
    const keepsRaiseSizes = next.preflop.steps.every((step) =>
      step.kind !== 'raise' || step.committedAfter === Number(step.code.slice(1))) &&
      (['flop', 'turn', 'river'] as const).every((street) => next[street].steps.every((step, i) =>
        (step.kind !== 'raise' || step.committedAfterBb === Number(step.code.slice(1))) &&
        (step.kind !== 'bet' || (step.stackAfterBb > 0) === ((previous[street].steps[i]?.stackAfterBb ?? 0) > 0))))
    // The public replay permits calls from an arbitrary action line. Respect the
    // alternate profiles whose betting trees restrict limps or cold calls.
    const noLimp = /NoLimp/i.test(mode.id)
    const permitsCalls = !(mode.treeStyle === 'Simple' || noLimp) || next.preflop.steps.every((step) => {
      if (step.kind !== 'call') return true
      const replay = analyzePreflopActions(step.prefix, mode.players, mode.stackBb, mode.id)
      if (replay.activePositions.filter((seat) => replay.remainingBySeat[seat]! > 0).length === 1) return true
      if (noLimp) return replay.raisesCount > 0
      return replay.raisesCount === 0 || (replay.committed[step.pos] ?? 0) >= 1 ||
        replay.steps.some((earlier) => earlier.pos === step.pos)
    })
    if (sameSeats && sameLine && keepsRaiseSizes && permitsCalls &&
      next.street === previous.street && next.actorPos === previous.actorPos &&
      next.preflop.closeReason === previous.preflop.closeReason && next[next.street].closed === previous[previous.street].closed) {
      return replayLocation
    }
  }
  return {
    ...replayLocation,
    preflopActions: current.board ? getDefaultPreflopLineForMode(mode.id) : '',
    flopActions: '', turnActions: '', riverActions: '', historySpot: 0,
  }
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

  const isNl25 = gametype === NL25_LIMP_PROFILE || gametype === NL25_SB_COMPLETE_PROFILE
  const depth = q.get('depth') || (isNl25 ? '30' : '100')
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
        : isNl25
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
  const preflopActions = boardCards.length === 0 && !pfAnalysis.invalidAction && !pfAnalysis.disallowedOpeningLimp ? pfAnalysis.normalized : rawPreflopActions

  const prog = simulateHandProgression({
    gametype,
    depth,
    preflopActions,
    flopActions: rawFlopActions,
    turnActions: rawTurnActions,
    riverActions: rawRiverActions,
    board,
  })

  const flopActions = prog.flop.invalidAction ? rawFlopActions : prog.flop.normalized
  const turnActions = prog.turn.invalidAction ? rawTurnActions : prog.turn.normalized
  const riverActions = prog.river.invalidAction ? rawRiverActions : prog.river.normalized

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

  const rawRangeStart = q.get('preflop_range_start')
  const rangeStart = rawRangeStart && /^\d+$/.test(rawRangeStart) ? Number(rawRangeStart) : undefined
  return {
    ...tabs,
    ...(q.get('trainer_review') === '1' && { trainerReview: true }),
    ...(rangeStart !== undefined && rangeStart < pfAnalysis.tokens.length ? { rangeStart } : {}),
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
  rangeStart?: number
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
  if (params.rangeStart !== undefined) q.set('preflop_range_start', String(params.rangeStart))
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
