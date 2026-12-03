import type { HandHistoryRecord } from '../../../../data/public/hand-history-types.ts'

export type FormatGroup = 'all' | 'CASH' | 'TOURNAMENT' | 'RIVERBENCH'

export type FilterPopoverId =
  | 'streets'
  | 'details'
  | 'stats'
  | 'holeCards'
  | 'gameType'
  | 'other'

export type SortKey =
  | 'playedAt'
  | 'potBb'
  | 'winLossBb'
  | 'evLossBb'
  | 'evLossPct'
  | 'gtoScore'
  | 'freqDiffPct'
  | 'effStackBb'

export interface AnalyzeFilterState {
  batchId: string
  formatGroup: FormatGroup
  streets: string[]
  relPos: 'all' | 'IP' | 'OOP'
  vpipOnly: boolean
  potTypes: string[]
  heroPreflopActions: string[]
  heroPositions: string[]
  villainPositions: string[]
  aggression: string[]
  stackRangeMin: number
  stackRangeMax: number
  effStackBuckets: number[]
  gtoResults: string[]
  statuses: string[]
  onlySolved: boolean
  evLossMin: string
  evLossMax: string
  evLossPctMin: string
  evLossPctMax: string
  gtoScoreMin: string
  gtoScoreMax: string
  freqDiffMin: string
  freqDiffMax: string
  winLossMin: string
  winLossMax: string
  potMin: string
  potMax: string
  handClasses: string[]
  sites: string[]
  playersCounts: number[]
  formats: string[]
  nickname: string
  tagColors: string[]
  search: string
}

export function createDefaultFilterState(): AnalyzeFilterState {
  return {
    batchId: '',
    formatGroup: 'all',
    streets: [],
    relPos: 'all',
    vpipOnly: false,
    potTypes: [],
    heroPreflopActions: [],
    heroPositions: [],
    villainPositions: [],
    aggression: [],
    stackRangeMin: 0,
    stackRangeMax: 1000,
    effStackBuckets: [],
    gtoResults: [],
    statuses: [],
    onlySolved: false,
    evLossMin: '',
    evLossMax: '',
    evLossPctMin: '',
    evLossPctMax: '',
    gtoScoreMin: '',
    gtoScoreMax: '',
    freqDiffMin: '',
    freqDiffMax: '',
    winLossMin: '',
    winLossMax: '',
    potMin: '',
    potMax: '',
    handClasses: [],
    sites: [],
    playersCounts: [],
    formats: [],
    nickname: '',
    tagColors: [],
    search: '',
  }
}

export const TAG_COLORS: ReadonlyArray<{ id: string; label: string; hex: string }> = [
  { id: 'red', label: '红色', hex: '#ef4444' },
  { id: 'orange', label: '橙色', hex: '#f97316' },
  { id: 'amber', label: '浅橙色', hex: '#fb923c' },
  { id: 'yellow', label: '黄色', hex: '#eab308' },
  { id: 'lime', label: '石灰', hex: '#84cc16' },
  { id: 'green', label: '绿色', hex: '#22c55e' },
  { id: 'teal', label: '茶色', hex: '#14b8a6' },
  { id: 'cyan', label: '浅茶色', hex: '#2dd4bf' },
  { id: 'blue', label: '蓝色', hex: '#3b82f6' },
  { id: 'indigo', label: '靛蓝', hex: '#6366f1' },
  { id: 'purple', label: '紫色', hex: '#a855f7' },
  { id: 'pink', label: '粉红色', hex: '#ec4899' },
]

export function getTagColorInfo(id: string) {
  return TAG_COLORS.find((c) => c.id === id) ?? null
}

export const HERO_PREFLOP_OPTIONS: ReadonlyArray<{ key: string; label: string; aliases: string[] }> = [
  { key: 'made_rfi', label: '做了 RFI', aliases: ['made_rfi'] },
  {
    key: 'faced_rfi',
    label: '面对 RFI',
    aliases: ['faced_rfi', 'called_rfi', 'fold_to_rfi', 'raised_vs_rfi', '3bet', 'squeeze'],
  },
  { key: 'called_rfi', label: '跟注的 RFI', aliases: ['called_rfi'] },
  { key: 'fold_to_rfi', label: '弃牌给 RFI', aliases: ['fold_to_rfi'] },
  { key: 'raised_vs_rfi', label: '加注 vs RFI', aliases: ['raised_vs_rfi', '3bet', 'squeeze'] },
]

export function buildApiFilterPayload(
  state: AnalyzeFilterState,
  extra?: { sortBy?: SortKey; sortDir?: 'asc' | 'desc'; limit?: number; offset?: number },
): Record<string, unknown> {
  const payload: Record<string, unknown> = {}
  if (state.batchId) payload.batchId = state.batchId
  if (state.formatGroup !== 'all') payload.formatGroup = state.formatGroup
  if (state.streets.length) payload.streets = state.streets
  if (state.relPos !== 'all') payload.relPos = state.relPos
  if (state.vpipOnly) payload.vpipOnly = true
  if (state.potTypes.length) payload.potTypes = state.potTypes
  if (state.heroPreflopActions.length) {
    const expanded = new Set<string>()
    for (const k of state.heroPreflopActions) {
      const opt = HERO_PREFLOP_OPTIONS.find((o) => o.key === k)
      if (opt) {
        for (const a of opt.aliases) expanded.add(a)
      } else {
        expanded.add(k)
      }
    }
    payload.heroPreflopActions = [...expanded]
  }
  if (state.heroPositions.length) payload.heroPositions = state.heroPositions
  if (state.villainPositions.length) payload.villainPositions = state.villainPositions
  if (state.aggression.length) payload.aggression = state.aggression

  const stackMin: number | undefined = state.stackRangeMin > 0 ? state.stackRangeMin : undefined
  const stackMax: number | undefined = state.stackRangeMax < 1000 ? state.stackRangeMax : undefined
  if (stackMin != null) payload.effStackMin = stackMin
  if (stackMax != null) payload.effStackMax = stackMax
  if (state.effStackBuckets.length) payload.effStackBuckets = state.effStackBuckets

  if (state.gtoResults.length) payload.gtoResults = state.gtoResults
  if (state.statuses.length) payload.statuses = state.statuses
  if (state.onlySolved) payload.onlySolved = true

  const num = (v: string) => (v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined)
  const evMin = num(state.evLossMin)
  const evMax = num(state.evLossMax)
  const evPctMin = num(state.evLossPctMin)
  const evPctMax = num(state.evLossPctMax)
  const scMin = num(state.gtoScoreMin)
  const scMax = num(state.gtoScoreMax)
  const fdMin = num(state.freqDiffMin)
  const fdMax = num(state.freqDiffMax)
  const wlMin = num(state.winLossMin)
  const wlMax = num(state.winLossMax)
  const ptMin = num(state.potMin)
  const ptMax = num(state.potMax)
  if (evMin != null) payload.evLossMin = evMin
  if (evMax != null) payload.evLossMax = evMax
  if (evPctMin != null) payload.evLossPctMin = evPctMin
  if (evPctMax != null) payload.evLossPctMax = evPctMax
  if (scMin != null) payload.gtoScoreMin = scMin
  if (scMax != null) payload.gtoScoreMax = scMax
  if (fdMin != null) payload.freqDiffMin = fdMin
  if (fdMax != null) payload.freqDiffMax = fdMax
  if (wlMin != null) payload.winLossMin = wlMin
  if (wlMax != null) payload.winLossMax = wlMax
  if (ptMin != null) payload.potMin = ptMin
  if (ptMax != null) payload.potMax = ptMax

  if (state.handClasses.length) payload.handClasses = state.handClasses
  if (state.sites.length) payload.sites = state.sites
  if (state.playersCounts.length) payload.playersCounts = state.playersCounts
  if (state.formats.length) payload.formats = state.formats
  if (state.nickname.trim()) payload.nickname = state.nickname.trim()
  if (state.tagColors.length) payload.tagColors = state.tagColors
  if (state.search.trim()) payload.search = state.search.trim()
  if (extra?.sortBy) payload.sortBy = extra.sortBy
  if (extra?.sortDir) payload.sortDir = extra.sortDir
  if (extra?.limit != null) payload.limit = extra.limit
  if (extra?.offset != null) payload.offset = extra.offset
  return payload
}

export function applyClientRangeRefinements(rows: HandHistoryRecord[], state: AnalyzeFilterState): HandHistoryRecord[] {
  const num = (v: string) => (v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
  const evPctMin = num(state.evLossPctMin)
  const evPctMax = num(state.evLossPctMax)
  const fdMin = num(state.freqDiffMin)
  const fdMax = num(state.freqDiffMax)
  const buckets = state.effStackBuckets
  if (evPctMin === null && evPctMax === null && fdMin === null && fdMax === null && buckets.length === 0) {
    return rows
  }
  return rows.filter((r) => {
    if (evPctMin !== null && r.evLossPct < evPctMin) return false
    if (evPctMax !== null && r.evLossPct > evPctMax) return false
    if (fdMin !== null && r.freqDiffPct < fdMin) return false
    if (fdMax !== null && r.freqDiffPct > fdMax) return false
    if (buckets.length > 0) {
      const matched = buckets.some((b) =>
        b >= 25 ? r.effStackBb >= 25 : r.effStackBb >= b && r.effStackBb < b + 1,
      )
      if (!matched) return false
    }
    return true
  })
}

export function countActiveFilterBadges(state: AnalyzeFilterState): Record<FilterPopoverId, number> {
  const streets =
    (state.streets.length ? 1 : 0) +
    (state.relPos !== 'all' ? 1 : 0) +
    (state.vpipOnly ? 1 : 0) +
    state.potTypes.length +
    state.heroPreflopActions.length
  const details =
    (state.stackRangeMin > 0 || state.stackRangeMax < 1000 ? 1 : 0) +
    state.heroPositions.length +
    state.villainPositions.length +
    state.effStackBuckets.length +
    state.aggression.length
  const stats =
    state.gtoResults.length +
    state.statuses.length +
    (state.onlySolved ? 1 : 0) +
    [
      state.evLossMin,
      state.evLossMax,
      state.evLossPctMin,
      state.evLossPctMax,
      state.gtoScoreMin,
      state.gtoScoreMax,
      state.freqDiffMin,
      state.freqDiffMax,
      state.winLossMin,
      state.winLossMax,
      state.potMin,
      state.potMax,
    ].filter((v) => v.trim() !== '').length
  const holeCards = state.handClasses.length
  const gameType = state.sites.length + state.playersCounts.length + state.formats.length
  const other = (state.nickname.trim() ? 1 : 0) + state.tagColors.length + (state.search.trim() ? 1 : 0)
  return { streets, details, stats, holeCards, gameType, other }
}
