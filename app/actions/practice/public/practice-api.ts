import { routes, spotSolutionSearchParams } from '../../../routes.ts'
import type {
  GtoGameModeItem,
  PracticeDrillItem,
  PracticeHandItem,
  PracticeSessionItem,
  PracticeStatsOverview,
  SpotSolutionPayload,
} from './practice-types.ts'
import type { GtoFlopReportRow, GtoSpotQuery } from '../../../data/public/gto-library-types.ts'
import type { PracticeHandWrite, PracticeHandWriteResult, RangeBuilderAttemptRecord } from '../../../data/public/practice-records.ts'

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  })
  return readJsonResponse<T>(res)
}

async function readJsonResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(data?.error || `请求失败 (${res.status})`)
  }
  return res.json() as Promise<T>
}

async function fetchRecord<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  const res = await fetch(url, { credentials: 'same-origin', signal })
  return res.status === 404 ? null : readJsonResponse<T>(res)
}

export async function apiGetPracticeTotals(format = 'any'): Promise<PracticeStatsOverview> {
  const sp = new URLSearchParams()
  if (format && format !== 'any') sp.set('format', format)
  const qs = sp.toString()
  return fetchJson<PracticeStatsOverview>(routes.workbenchApi.practiceHandsTotals.href() + (qs ? `?${qs}` : ''))
}

export async function apiListDrills(opts?: {
  id?: string
  type?: 'my' | 'public' | 'all'
  format?: string
  starred?: boolean
  tag?: string
  withTotals?: boolean
}): Promise<{ results: PracticeDrillItem[]; totals?: PracticeStatsOverview }> {
  const sp = new URLSearchParams()
  if (opts?.id) sp.set('id', opts.id)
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
  writeKey?: string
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

export function apiGetPracticeSession(id: string, signal?: AbortSignal): Promise<PracticeSessionItem | null> {
  return fetchRecord(routes.workbenchApi.practiceSessionsGet.href({ id }), signal)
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
}, signal?: AbortSignal): Promise<{ rows: PracticeHandItem[]; total: number }> {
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
  return fetchJson(routes.workbenchApi.practiceHandsList.href() + (qs ? `?${qs}` : ''), { signal })
}

export function apiGetPracticeHand(id: string | number, signal?: AbortSignal): Promise<PracticeHandItem | null> {
  return fetchRecord(routes.workbenchApi.practiceHandsGet.href({ id: String(id) }), signal)
}

export async function apiRecordPracticeHand(input: PracticeHandWrite): Promise<PracticeHandWriteResult> {
  return fetchJson(routes.workbenchApi.practiceHandsCreate.href(), {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function apiTogglePracticeHandStar(id: string | number, starred: boolean): Promise<{ ok: boolean }> {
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

export async function apiGetSpotSolution(query: GtoSpotQuery, options?: { cacheOnly?: boolean; signal?: AbortSignal }): Promise<{
  found: boolean
  precomputed: boolean
  fallbackToClientSolver: boolean
  spot: SpotSolutionPayload | null
}> {
  const sp = spotSolutionSearchParams({
    ...query,
    flopActions: query.flopActions || undefined,
    turnActions: query.turnActions || undefined,
    riverActions: query.riverActions || undefined,
    board: query.board ? query.board.replace(/\s+/g, '') : undefined,
  })
  if (options?.cacheOnly) sp.set('cache_policy', 'only')
  return fetchJson(routes.workbenchApi.spotSolution.href() + `?${sp.toString()}`, { signal: options?.signal })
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
