import type { TrainerDecisionReview } from '../../../../data/public/trainer-review.ts'
import type { TrainerSettings } from './settings/model.ts'
import { SEAT_POSITIONS } from './settings/options.ts'
import type { SeatPos } from '../types.ts'
import { routes } from '../../../../routes.ts'

export interface TrainerUrlInit {
  patch: Partial<TrainerSettings>
  boardStr: string
  heroCardsStr: string
  drillId: string | null
  autoStart: boolean
  openSettingsModal: boolean
}

export function parseTrainerUrlParams(search: string): TrainerUrlInit {
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  const patch: Partial<TrainerSettings> = {}

  const gametype = q.get('gametype')
  if (gametype) patch.gametype = gametype

  const depth = q.get('depth')
  if (depth) patch.depth = depth

  const startSpot = q.get('fh_start_spot')
  if (startSpot === 'custom_spot') patch.startSpot = 'custom'
  else if (startSpot === 'preflop') patch.startSpot = 'preflop'
  else if (startSpot === 'flop') patch.startSpot = 'flop'

  const preflopActions = q.get('preflop_actions') ?? ''
  const flopActions = q.get('flop_actions') ?? ''
  const turnActions = q.get('turn_actions') ?? ''
  const riverActions = q.get('river_actions') ?? ''
  if (preflopActions) patch.customPreflopActions = preflopActions
  if (flopActions) patch.customFlopActions = flopActions
  if (turnActions) patch.customTurnActions = turnActions
  if (riverActions) patch.customRiverActions = riverActions

  const boardRaw = (q.get('board') ?? q.get('board_tmp') ?? '').replace(/\s+/g, '')
  const boardCards: [string, string, string, string, string] = ['', '', '', '', '']
  for (let i = 0; i < 5 && i * 2 + 1 < boardRaw.length; i++) {
    boardCards[i] = boardRaw.slice(i * 2, i * 2 + 2)
  }
  if (boardRaw.length >= 6) {
    patch.specificBoard = boardCards
    patch.street = boardRaw.length >= 10 ? 'river' : boardRaw.length >= 8 ? 'turn' : 'flop'
    if (!patch.startSpot) patch.startSpot = 'flop'
  } else if ((q.has('preflop_actions') || startSpot === 'preflop') && !boardRaw) {
    if (patch.startSpot !== 'custom') patch.startSpot = 'preflop'
  }

  const hasActionLine = ['preflop_actions', 'flop_actions', 'turn_actions', 'river_actions'].some((key) => q.has(key))
  if (boardRaw && (hasActionLine || q.has('history_spot'))) patch.startSpot = 'custom'
  if (hasActionLine || q.has('history_spot')) {
    const actionLine = boardRaw ? [flopActions, turnActions, riverActions].join('-') : preflopActions
    const history = Number(q.get('history_spot') ?? -1)
    patch.customHistorySpot = Number.isSafeInteger(history) && history >= 0
      ? history
      : actionLine.split('-').filter(Boolean).length
  }
  if (patch.startSpot === 'custom' && depth && Number(depth) > 0 && Number.isFinite(Number(depth))) {
    patch.customStackBb = Number(depth)
  }

  const tables = Number(q.get('fh_trainer_tables'))
  if (tables === 1 || tables === 2 || tables === 3 || tables === 4) patch.tablesCount = tables

  const mode = q.get('fh_trainer_mode')
  if (mode === 'stop_end_of_hand') patch.gameMode = 'full_hand'
  else if (mode === 'stop_end_of_street') patch.gameMode = 'street'
  else if (mode === 'single_spot') patch.gameMode = 'spot'

  const groups = q.get('fh_groups')
  const positions = groups?.match(/^([A-Z]+)_vs_([A-Z]+)$/)
  if (groups && !positions && q.get('fh_groups_selection') === 'manual') {
    patch.handsMode = 'manual'
    patch.manualHands = groups
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  }

  const potType = q.get('potType')
  if (potType === 'SRP' || potType === '3bet' || potType === '4bet' || potType === '5bet' || potType === 'iso' || potType === 'limp') {
    patch.preflopAction = potType
  } else if (preflopActions) {
    const rCount = (preflopActions.match(/R/g) ?? []).length
    if (rCount >= 4) patch.preflopAction = '5bet'
    else if (rCount === 3) patch.preflopAction = '4bet'
    else if (rCount === 2) patch.preflopAction = '3bet'
    else if (rCount === 1) patch.preflopAction = 'SRP'
    else if (preflopActions.includes('C')) patch.preflopAction = 'limp'
  }

  const heroPos = q.get('heroPos') ?? q.get('hero_pos') ?? q.get('fh_hero_tmp') ?? positions?.[1]
  if (heroPos && (SEAT_POSITIONS as readonly string[]).includes(heroPos)) {
    patch.heroPos = heroPos as SeatPos
  }
  const villainPos = q.get('villainPos') ?? q.get('villain_pos') ?? positions?.[2]
  if (villainPos && (SEAT_POSITIONS as readonly string[]).includes(villainPos)) {
    patch.villainPos = villainPos as SeatPos
  }

  const dialogs = q.get('dialogs') ?? ''
  const openSettingsModal = dialogs.includes('trainer-advanced-filter-dialog')
  const drillId = q.get('drillId')
  const heroCardsStr = (q.get('hand_tmp') ?? q.get('holeCards') ?? '').replace(/\s+/g, '')
  const autoStart = Boolean(
    gametype || boardRaw || drillId || startSpot === 'custom_spot' || startSpot === 'preflop' || q.has('preflop_actions'),
  )

  return { patch, boardStr: boardRaw, heroCardsStr, drillId, autoStart, openSettingsModal }
}

export function buildSolutionsUrl(params: {
  gametype: string
  depth: string
  board?: string
  preflopActions?: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  historySpot?: number
  review?: TrainerDecisionReview
}): string {
  const sp = new URLSearchParams()
  sp.set('gametype', params.gametype || 'Cash6mGeneral_6mNL50R50')
  sp.set('depth', params.depth || '100')
  if (params.review) sp.set('trainer_review', '1')
  else sp.set('solution_type', 'library')
  if (params.board) sp.set('board', params.board.replace(/\s+/g, ''))
  if (params.preflopActions !== undefined) sp.set('preflop_actions', params.preflopActions)
  if (params.flopActions) sp.set('flop_actions', params.flopActions)
  if (params.turnActions) sp.set('turn_actions', params.turnActions)
  if (params.riverActions) sp.set('river_actions', params.riverActions)
  sp.set('history_spot', String(params.historySpot ?? 0))
  sp.set('strategy_view', 'strategy')
  const fragment = params.review ? '#' + new URLSearchParams({ decision: JSON.stringify(params.review) }) : ''
  return `${routes.study.strategy.href()}?${sp}${fragment}`
}

export function recordedStudyHref(value?: string): string | undefined {
  if (!value?.startsWith('/study/')) return
  const origin = 'https://riverbench.invalid'
  const url = new URL(value, origin)
  if (url.origin === origin && url.pathname.startsWith('/study/')) return url.pathname + url.search + url.hash
}
