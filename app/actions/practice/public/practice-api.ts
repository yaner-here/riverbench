import { routes } from '../../../routes.ts'
import type {
  GtoGameModeItem,
  PracticeDrillItem,
  PracticeHandItem,
  PracticeSessionItem,
  PracticeStatsOverview,
  SpotSolutionPayload,
} from './practice-types.ts'
import type { GtoFlopReportRow } from '../../../data/public/gto-library-types.ts'
import type { RangeBuilderAttemptRecord } from '../../../data/public/practice-records.ts'

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  })
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(data?.error || `请求失败 (${res.status})`)
  }
  return res.json() as Promise<T>
}

export async function apiGetPracticeTotals(format = 'any'): Promise<PracticeStatsOverview> {
  const sp = new URLSearchParams()
  if (format && format !== 'any') sp.set('format', format)
  const qs = sp.toString()
  return fetchJson<PracticeStatsOverview>(routes.workbenchApi.practiceHandsTotals.href() + (qs ? `?${qs}` : ''))
}

export async function apiListDrills(opts?: {
  type?: 'my' | 'public' | 'all'
  format?: string
  starred?: boolean
  tag?: string
  withTotals?: boolean
}): Promise<{ results: PracticeDrillItem[]; totals?: PracticeStatsOverview }> {
  const sp = new URLSearchParams()
  if (opts?.type) sp.set('type', opts.type)
  if (opts?.format && opts.format !== 'any') sp.set('format', opts.format)
  if (opts?.starred) sp.set('starred', 'true')
  if (opts?.tag) sp.set('tag', opts.tag)
  if (opts?.withTotals) sp.set('with_totals', 'true')
  const qs = sp.toString()
  return fetchJson(routes.workbenchApi.practiceDrillsList.href() + (qs ? `?${qs}` : ''))
}

export async function apiCreateDrill(input: {
  name: string
  format: PracticeDrillItem['format']
  tags: string[]
  starred?: boolean
  sortOrder?: number
  config: Record<string, unknown>
}): Promise<PracticeDrillItem> {
  return fetchJson<PracticeDrillItem>(routes.workbenchApi.practiceDrillsCreate.href(), {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function apiUpdateDrill(
  id: string,
  patch: Partial<{
    name: string
    format: PracticeDrillItem['format']
    tags: string[]
    starred: boolean
    sortOrder: number
    config: Record<string, unknown>
  }>,
): Promise<PracticeDrillItem> {
  return fetchJson<PracticeDrillItem>(routes.workbenchApi.practiceDrillsUpdate.href({ id }), {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export async function apiDeleteDrill(id: string): Promise<{ ok: boolean }> {
  return fetchJson(routes.workbenchApi.practiceDrillsDelete.href({ id }), { method: 'DELETE' })
}

export async function apiListPracticeTags(): Promise<{ tags: string[] }> {
  return fetchJson(routes.workbenchApi.practiceTags.href())
}

export async function apiListSessions(opts?: {
  format?: string
  starred?: boolean
  limit?: number
}): Promise<{ results: PracticeSessionItem[] }> {
  const sp = new URLSearchParams()
  if (opts?.format && opts.format !== 'any') sp.set('format', opts.format)
  if (opts?.starred) sp.set('starred', 'true')
  if (opts?.limit) sp.set('limit', String(opts.limit))
  const qs = sp.toString()
  return fetchJson(routes.workbenchApi.practiceSessionsList.href() + (qs ? `?${qs}` : ''))
}

export async function apiCreateSession(input: {
  id?: string
  drillId?: string | null
  name: string
  format: string
  handsCount: number
  movesCount: number
  mistakesCount: number
  gtoScoreAvg: number
  evLossTotal: number
  evLossAvg: number
  freqDiffAvg: number
  starred?: boolean
  gradingCounts: Record<'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder', number>
}): Promise<PracticeSessionItem> {
  return fetchJson(routes.workbenchApi.practiceSessionsCreate.href(), {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function apiPatchSession(
  id: string,
  patch: { starred?: boolean; name?: string },
): Promise<{ ok: boolean; session?: PracticeSessionItem }> {
  return fetchJson(routes.workbenchApi.practiceSessionsPatch.href(), {
    method: 'PATCH',
    body: JSON.stringify({ id, ...patch }),
  })
}

export async function apiToggleSessionStar(id: string, starred: boolean): Promise<{ ok: boolean; session?: PracticeSessionItem }> {
  return apiPatchSession(id, { starred })
}

export async function apiListPracticeHands(opts?: {
  sessionId?: string
  format?: string
  potType?: string
  heroPos?: string
  grade?: string
  starred?: boolean
  hand?: string
  limit?: number
  offset?: number
}): Promise<{ rows: PracticeHandItem[]; total: number }> {
  const sp = new URLSearchParams()
  if (opts?.sessionId) sp.set('sessionId', opts.sessionId)
  if (opts?.format && opts.format !== 'any') sp.set('format', opts.format)
  if (opts?.potType && opts.potType !== 'any') sp.set('ffph_shortcut_type', opts.potType)
  if (opts?.heroPos && opts.heroPos !== 'any') sp.set('heroPos', opts.heroPos)
  if (opts?.grade && opts.grade !== 'any') sp.set('grade', opts.grade)
  if (opts?.starred) sp.set('starred', 'true')
  if (opts?.hand) sp.set('hand', opts.hand)
  if (opts?.limit) sp.set('limit', String(opts.limit))
  if (opts?.offset) sp.set('offset', String(opts.offset))
  const qs = sp.toString()
  return fetchJson(routes.workbenchApi.practiceHandsList.href() + (qs ? `?${qs}` : ''))
}

export async function apiRecordPracticeHand(input: {
  id?: string
  sessionId: string
  handId?: string
  format: string
  potType: string
  heroPos: string
  holeCards: string
  board: string
  grade: PracticeHandItem['grade']
  gtoScore: number
  evLossBb: number
  evLossPotPct: number
  freqDiffPct: number
  actions: unknown[]
  spotUrl: string
  starred?: boolean
}): Promise<PracticeHandItem> {
  return fetchJson(routes.workbenchApi.practiceHandsCreate.href(), {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function apiTogglePracticeHandStar(id: string, starred: boolean): Promise<{ ok: boolean }> {
  return fetchJson(routes.workbenchApi.practiceHandsPatch.href(), {
    method: 'PATCH',
    body: JSON.stringify({ id, starred }),
  })
}

export async function apiListRangeBuilderAttempts(): Promise<{ attempts: RangeBuilderAttemptRecord[] }> {
  return fetchJson(routes.workbenchApi.rangeBuilderGet.href())
}

export async function apiSaveRangeBuilderAttempt(input: {
  gametype: string
  depth: string
  spotKey: string
  difficulty: 'easy' | 'medium' | 'hard'
  accuracyPct: number
  userGrid: Record<string, Record<string, number>>
}): Promise<RangeBuilderAttemptRecord> {
  return fetchJson(routes.workbenchApi.rangeBuilderPost.href(), {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function apiListGameModes(opts?: { variant?: string; format?: string }): Promise<{ results: GtoGameModeItem[] }> {
  const sp = new URLSearchParams()
  if (opts?.variant) sp.set('variant', opts.variant)
  if (opts?.format) sp.set('format', opts.format)
  const qs = sp.toString()
  return fetchJson(routes.workbenchApi.gameModes.href() + (qs ? `?${qs}` : ''))
}

export async function apiGetSpotSolution(query: {
  gametype: string
  depth: string
  preflopActions: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  board?: string
  historySpot?: number
}): Promise<{ found: boolean; precomputed: boolean; fallbackToClientSolver: boolean; spot: SpotSolutionPayload | null }> {
  const sp = new URLSearchParams()
  sp.set('gametype', query.gametype)
  sp.set('depth', query.depth)
  sp.set('preflop_actions', query.preflopActions)
  if (query.flopActions) sp.set('flop_actions', query.flopActions)
  if (query.turnActions) sp.set('turn_actions', query.turnActions)
  if (query.riverActions) sp.set('river_actions', query.riverActions)
  if (query.board) sp.set('board', query.board.replace(/\s+/g, ''))
  sp.set('history_spot', String(query.historySpot ?? 0))
  return fetchJson(routes.workbenchApi.spotSolution.href() + `?${sp.toString()}`)
}

export async function apiListAggregatedReports(query: {
  gametype: string
  depth: string
  preflopActions?: string
  suitClass?: string
  pairClass?: string
  connClass?: string
  subset?: string
  highCard?: string
  limit?: number
}): Promise<{ rows: GtoFlopReportRow[]; total: number }> {
  const sp = new URLSearchParams()
  sp.set('gametype', query.gametype)
  sp.set('depth', query.depth)
  if (query.preflopActions) sp.set('preflop_actions', query.preflopActions)
  if (query.suitClass && query.suitClass !== 'all') sp.set('suitClass', query.suitClass)
  if (query.pairClass && query.pairClass !== 'all') sp.set('pairClass', query.pairClass)
  if (query.connClass && query.connClass !== 'all') sp.set('connClass', query.connClass)
  if (query.subset && query.subset !== 'all') sp.set('subset', query.subset)
  if (query.highCard && query.highCard !== 'all') sp.set('highCard', query.highCard)
  sp.set('limit', String(query.limit ?? 85))
  return fetchJson(routes.workbenchApi.aggregatedReports.href() + `?${sp.toString()}`)
}
