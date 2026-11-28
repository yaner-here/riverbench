import type { HandGradingSource } from '../../../data/storage/interfaces.ts'
import { HAND_EXPORT_CHUNK_SIZE } from '../../../routes.ts'
import type { GradeKind } from '../../../ui/public/icons.tsx'

export type AnalyzeSection = 'hands' | 'reports' | 'uploads'
export type FormatGroup = 'all' | 'CASH' | 'TOURNAMENT' | 'RIVERBENCH'
export type FilterPopoverId =
  | 'streets'
  | 'details'
  | 'stats'
  | 'holeCards'
  | 'gameType'
  | 'other'

export interface HandHistoryRow {
  id: string
  userId: string
  batchId: string
  externalHandId?: string
  site: string
  format: string
  playersCount: number
  stakes: string
  rake: string
  heroNickname: string
  heroPos: string
  villainPos: string
  relPos: 'IP' | 'OOP' | ''
  holeCards: string
  handClass: string
  board: string
  streetReached: 'preflop' | 'flop' | 'turn' | 'river'
  potType: 'RFI' | 'SRP' | 'Limp' | 'Iso' | 'Squeeze' | '3-Bet' | '4-Bet' | '5-Bet' | 'Walk'
  heroPreflopAction: string
  aggression: 'Raiser' | 'Caller' | 'Blind' | 'None'
  effStackBb: number
  potBb: number
  winLossBb: number
  allInEvBb: number | null
  wonWithSdBb: number
  wonWithoutSdBb: number
  evLossBb: number
  evLossPct: number
  gtoResult: 'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder' | 'unsolved'
  gtoScore: number
  freqDiffPct: number
  status: 'solved' | 'unsupported_depth' | 'unsolved' | 'no_gto'
  actionsJson: string
  replayJson: string
  rawText: string
  tag: string
  tagColor: string
  note: string
  playedAt: number
  createdAt: number
}

export interface AnalysisBatchRow {
  id: string
  userId: string
  source: string
  filename: string
  handCount: number
  gradedCount: number
  avgGtoScore: number
  netWonBb: number
  allInEvBb: number | null
  status: 'processing' | 'completed' | 'failed'
  createdAt: number
}

export interface QuotaSummary {
  usedHands: number
  limitHands: number
  totalHands: number
  totalMoves: number
  correctMoves: number
  mistakeMoves: number
}

export interface HandResultsData {
  handsCount: number
  netWonBb: number
  allInEvBb: number | null
  wonWithSdBb: number
  wonWithoutSdBb: number
  avgEvLossBb?: number
  series: Array<{
    index: number
    handId: string
    cumWonBb: number
    cumEvBb: number | null
    cumSdBb: number
    cumNoSdBb: number
  }>
  matrix: Record<string, { hand: string; count: number; winLossBb: number; evBb: number | null }>
  byPosition?: Array<{ pos: string; hands: number; net: number; ev: number | null; gto: number | null }>
  recentHands: HandHistoryRow[]
}

export interface HandStatsBreakdownRow {
  key: string
  label: string
  totalMoves: number
  bestPct: number | null
  correctPct: number | null
  inaccuracyPct: number | null
  mistakePct: number | null
  blunderPct: number | null
  avgEvLossBb: number | null
  gtoScorePct: number | null
}

export interface HandStatsData {
  handsCount: number
  movesCount: number
  gtoScorePct: number | null
  avgEvLossPer100HandsBb: number | null
  avgEvLossPotPct: number | null
  evLossPer100MistakesBb: number | null
  freqDiffPct: number | null
  byStreet: HandStatsBreakdownRow[]
  byPreflopAction: HandStatsBreakdownRow[]
  byPosition: HandStatsBreakdownRow[]
  byAggression: HandStatsBreakdownRow[]
}

export interface GtoReportMetric {
  statKey: string
  label: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  heroPct: number
  gtoPct: number | null
  diffPct: number | null
  benchmarkLabel?: string
  sampleCount: number
  byPosition: Array<{ pos: string; heroPct: number; gtoPct: number | null; diffPct: number | null; sampleCount: number; benchmarkSource?: 'library' | 'reference' | null }>
  definition: string
  proTip: string
  articleTitle: string
  articleUrl: string
}

export interface HandGradingInfo {
  source: HandGradingSource
  street: 'preflop' | 'flop' | 'turn' | 'river' | null
  label: string
  provenance: string
  spotKey?: string
  exploitabilityBb100?: number
  iterations?: number
  elapsedMs?: number
  heroAction?: string
  heroFreqPct?: number
  bestAction?: string
  bestFreqPct?: number
}

export function parseHandGrading(replayJson: string): HandGradingInfo | null {
  if (!replayJson || replayJson === '{}') return null
  try {
    const parsed = JSON.parse(replayJson) as { grading?: HandGradingInfo }
    if (parsed.grading && typeof parsed.grading.source === 'string') {
      return parsed.grading
    }
  } catch {}
  return null
}

export interface SavedFilterRow {
  id: string
  userId: string
  scope: 'analyze' | 'practice'
  name: string
  filterJson: string
  createdAt: number
}

export interface HandColumnDef {
  key: string
  label: string
  sortable: boolean
  defaultVisible: boolean
}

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

export const DEFAULT_COLUMNS: HandColumnDef[] = [
  { key: 'playedAt', label: '日期', sortable: true, defaultVisible: true },
  { key: 'format', label: '格式', sortable: false, defaultVisible: true },
  { key: 'site', label: 'Site', sortable: false, defaultVisible: true },
  { key: 'heroPos', label: '位置', sortable: false, defaultVisible: true },
  { key: 'holeCards', label: '手牌', sortable: false, defaultVisible: true },
  { key: 'board', label: '牌面', sortable: false, defaultVisible: true },
  { key: 'potType', label: '底池类型', sortable: false, defaultVisible: true },
  { key: 'preflop', label: '翻前', sortable: false, defaultVisible: true },
  { key: 'flop', label: '翻牌', sortable: false, defaultVisible: true },
  { key: 'turn', label: '转牌', sortable: false, defaultVisible: true },
  { key: 'river', label: '河牌', sortable: false, defaultVisible: true },
  { key: 'potBb', label: '底池 (bb)', sortable: true, defaultVisible: true },
  { key: 'winLossBb', label: '盈亏 (bb)', sortable: true, defaultVisible: true },
  { key: 'evLossBb', label: 'EV损失 (bb)', sortable: true, defaultVisible: true },
  { key: 'evLossPct', label: 'EV损失%', sortable: true, defaultVisible: true },
  { key: 'gtoResult', label: 'GTO 结果', sortable: false, defaultVisible: true },
  { key: 'gtoScore', label: 'GTO 分数%', sortable: true, defaultVisible: true },
  { key: 'freqDiffPct', label: '频率 差异%', sortable: true, defaultVisible: false },
  { key: 'stakes', label: 'Stakes', sortable: false, defaultVisible: true },
  { key: 'rake', label: 'Rake', sortable: false, defaultVisible: false },
  { key: 'heroNickname', label: '昵称', sortable: false, defaultVisible: false },
  { key: 'effStackBb', label: '有效筹码量(bb)', sortable: true, defaultVisible: true },
  { key: 'playersCount', label: '玩家', sortable: false, defaultVisible: false },
  { key: 'tag', label: '标签', sortable: false, defaultVisible: true },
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

export function applyClientRangeRefinements(rows: HandHistoryRow[], state: AnalyzeFilterState): HandHistoryRow[] {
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

export function parseCardPairs(raw: string): Array<[string, 's' | 'h' | 'd' | 'c']> {
  const cleaned = String(raw ?? '').replace(/\s+/g, '').trim()
  if (!cleaned) return []
  const matches = [...cleaned.matchAll(/([2-9TJQKA]|10)([shdc])/gi)]
  return matches.map(([, r, s]) => [
    r.toUpperCase() === '10' ? 'T' : r.toUpperCase(),
    s.toLowerCase() as 's' | 'h' | 'd' | 'c',
  ])
}

export interface ParsedStreetActionGroup {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  actions: Array<{ player: string; type: string; amountBb: number | null }>
}

export function parseActionsByStreet(actionsJson: string): Record<'preflop' | 'flop' | 'turn' | 'river', string> {
  const out = { preflop: '—', flop: '—', turn: '—', river: '—' }
  try {
    const parsed = JSON.parse(actionsJson) as ParsedStreetActionGroup[]
    if (!Array.isArray(parsed)) return out
    const abbr = (t: string, amt: number | null) => {
      const code =
        t === 'fold' ? 'F' : t === 'check' ? 'X' : t === 'call' ? 'C' : t === 'bet' ? 'B' : t === 'raise' ? 'R' : t
      return amt != null && (t === 'bet' || t === 'raise') ? `${code}${amt}` : code
    }
    for (const grp of parsed) {
      if (grp && grp.street in out && Array.isArray(grp.actions) && grp.actions.length > 0) {
        out[grp.street] = grp.actions.map((a) => abbr(a.type, a.amountBb)).join(' · ')
      }
    }
  } catch {}
  return out
}

export interface ReplayStepItem {
  street: string
  player: string
  type: string
  amount?: number | null
  to?: number | null
  allIn?: boolean
  shownCards?: string[]
  potEstimateBb: number
  callOdds?: { potBb: number; callBb: number } | null
  boardVisibleCount: number
}

export interface ParsedReplay {
  hole: string[]
  board: string[]
  heroPos: string
  villainPos: string
  potBb: number
  steps: ReplayStepItem[]
}

export const REPLAY_BOARD_SIZES: ReadonlyMap<string, number> = new Map([['flop', 3], ['turn', 4], ['river', 5]])

export function parseHandReplay(hand: HandHistoryRow): ParsedReplay {
  const fallbackHole = parseCardPairs(hand.holeCards).map(([r, s]) => r + s)
  const fallbackBoard = parseCardPairs(hand.board).map(([r, s]) => r + s)
  try {
    const raw = JSON.parse(hand.replayJson) as {
      hole?: string[]
      board?: string[]
      heroPos?: string
      villainPos?: string
      potBb?: number
      steps?: Array<{
        street: string
        player: string
        type: string
        amount?: number | null
        to?: number | null
        allIn?: boolean
        shownCards?: string[]
      }>
    }
    const hole = Array.isArray(raw.hole) && raw.hole.length ? raw.hole : fallbackHole
    const board = Array.isArray(raw.board) && raw.board.length ? raw.board : fallbackBoard
    const rawSteps = Array.isArray(raw.steps) ? raw.steps : []
    const bbMatch = hand.stakes.match(/\/([\d.]+)/)
    const bb = bbMatch && Number(bbMatch[1]) > 0 ? Number(bbMatch[1]) : 1
    let runningPot = 0
    let currentStreet = ''
    let streetBet = 0
    const streetContrib = new Map<string, number>()
    const steps: ReplayStepItem[] = rawSteps.map((s) => {
      if (s.street !== currentStreet) {
        currentStreet = s.street
        streetBet = 0
        streetContrib.clear()
      }
      const paid = streetContrib.get(s.player) ?? 0
      const callBb = streetBet - paid
      const isHeroDecision = s.player === hand.heroNickname && ['call', 'fold', 'raise'].includes(s.type)
      let callOdds: ReplayStepItem['callOdds']
      if (isHeroDecision && Number.isFinite(runningPot) && callBb > 1e-8) {
        const shortCall = s.type === 'call' && s.allIn && Number(s.amount) / bb < callBb - 1e-8
        callOdds = shortCall ? null : { potBb: runningPot, callBb }
      }
      if (s.type === 'ante') {
        runningPot += Math.max(0, Number(s.amount ?? 0)) / bb
      } else if (s.type === 'dead-blind') {
        const amt = Math.max(0, Number(s.amount ?? 0)) / bb
        runningPot += amt
        streetContrib.set(s.player, (streetContrib.get(s.player) ?? 0) + Math.min(amt, 1))
      } else if (s.type === 'small-blind' || s.type === 'big-blind' || s.type === 'post') {
        const amt = Math.max(0, Number(s.amount ?? 0)) / bb
        streetContrib.set(s.player, (streetContrib.get(s.player) ?? 0) + amt)
        runningPot += amt
      } else if (s.type === 'call' || s.type === 'bet' || s.type === 'raise') {
        if (s.to != null && Number.isFinite(Number(s.to))) {
          const toBb = Math.max(0, Number(s.to)) / bb
          const prev = streetContrib.get(s.player) ?? 0
          const delta = Math.max(0, toBb - prev)
          streetContrib.set(s.player, Math.max(prev, toBb))
          runningPot += delta
        } else {
          const amt = Math.max(0, Number(s.amount ?? 0)) / bb
          streetContrib.set(s.player, (streetContrib.get(s.player) ?? 0) + amt)
          runningPot += amt
        }
      } else if (s.type === 'refund') {
        const refBb = Math.max(0, Number(s.amount ?? 0)) / bb
        runningPot = Math.max(0, runningPot - refBb)
        streetContrib.set(s.player, Math.max(0, (streetContrib.get(s.player) ?? 0) - refBb))
      }
      streetBet = s.type === 'refund'
        ? Math.max(0, ...streetContrib.values())
        : Math.max(streetBet, streetContrib.get(s.player) ?? 0)
      const streetBoardSize = REPLAY_BOARD_SIZES.get(s.street)
      const boardVisibleCount = s.street === 'showdown' || s.street === 'summary'
        ? board.length
        : Math.min(streetBoardSize ?? 0, board.length)
      return {
        ...s,
        potEstimateBb: Number(runningPot.toFixed(2)),
        callOdds,
        boardVisibleCount,
      }
    })

    // All-in runouts record the board even when no one acts on a later street.
    for (const [street, boardVisibleCount] of REPLAY_BOARD_SIZES) {
      if (board.length < boardVisibleCount || steps.some((step) => step.street === street)) continue
      const next = steps.findIndex((step) => step.boardVisibleCount >= boardVisibleCount)
      const index = next < 0 ? steps.length : next
      const potEstimateBb = steps[index - 1]?.potEstimateBb ?? 0
      steps.splice(index, 0, { street, type: 'deal', player: '', potEstimateBb, boardVisibleCount })
    }

    return {
      hole,
      board,
      heroPos: raw.heroPos || hand.heroPos,
      villainPos: raw.villainPos || hand.villainPos,
      potBb: Number(raw.potBb ?? hand.potBb),
      steps,
    }
  } catch {
    return {
      hole: fallbackHole,
      board: fallbackBoard,
      heroPos: hand.heroPos,
      villainPos: hand.villainPos,
      potBb: hand.potBb,
      steps: [],
    }
  }
}

export function gradeLabel(grade: HandHistoryRow['gtoResult']): string {
  switch (grade) {
    case 'best':
      return '最佳行动'
    case 'correct':
      return '正确行动'
    case 'inaccuracy':
      return '存疑超低频行动'
    case 'mistake':
      return '错误行动'
    case 'blunder':
      return '巨大错误'
    default:
      return '未解算'
  }
}

export function toGradeBadgeKind(grade: HandHistoryRow['gtoResult']): GradeKind {
  return grade === 'unsolved' ? 'inaccuracy' : grade
}

export function formatHandDate(ts: number): string {
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}/${m}/${day}`
}

function formatBbCode(val: number): string {
  const rounded = Math.round(val * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

function encodeRecordedStreetActions(
  hand: HandHistoryRow,
  street: 'preflop' | 'flop' | 'turn' | 'river',
): string {
  const bbMatch = hand.stakes.match(/\/([\d.]+)/)
  const bb = bbMatch && Number(bbMatch[1]) > 0 ? Number(bbMatch[1]) : 1
  const replay = parseHandReplay(hand)
  const actions = replay.steps.flatMap((s, index) => {
    if (s.street !== street || !['fold', 'check', 'call', 'bet', 'raise'].includes(s.type)) return []
    if (s.type === 'fold') return 'F'
    if (s.type === 'check') return 'X'
    if (s.type === 'call') return 'C'
    if (s.allIn) return 'RAI'
    const raw = s.type === 'raise' ? (s.to ?? s.amount) : s.amount
    if (raw != null && Number.isFinite(Number(raw)) && Number(raw) > 0) {
      const amountBb = Number(raw) / bb
      const potBeforeBb = replay.steps[index - 1]?.potEstimateBb ?? 0
      if (s.type === 'bet' && street !== 'preflop' && potBeforeBb > 0) {
        return `B${Number(((100 * amountBb) / potBeforeBb).toFixed(4))}`
      }
      return `R${formatBbCode(amountBb)}`
    }
    return s.type === 'bet' ? 'B' : 'R'
  })
  if (actions.length) return actions.join('-')
  try {
    const groups = JSON.parse(hand.actionsJson) as ParsedStreetActionGroup[]
    const grp = Array.isArray(groups) ? groups.find((g) => g.street === street) : undefined
    if (grp?.actions?.length) {
      return grp.actions
        .map((a) => {
          if (a.type === 'fold') return 'F'
          if (a.type === 'check') return 'X'
          if (a.type === 'call') return 'C'
          const prefix = a.type === 'bet' ? 'B' : 'R'
          // Legacy action groups have no pre-action pot. R encodes an absolute BB target.
          return a.amountBb != null ? `R${formatBbCode(a.amountBb)}` : prefix
        })
        .join('-')
    }
  } catch {}
  return ''
}

function resolveHandGametype(hand: HandHistoryRow): string | null {
  const holeCount = parseCardPairs(hand.holeCards).length
  if (holeCount === 4 || holeCount === 5) {
    return hand.format === 'Cash' && hand.playersCount === 6 ? `PLO${holeCount}Cash6m500zSimpleAI` : null
  }
  if (hand.format === 'MTT') return 'Mtt8mClassic_Ante40'
  if (hand.format === 'Spin & Go') return 'Spins3mGeneral_NoLimp'
  if (hand.format === 'Hu SnG' || hand.playersCount === 2) {
    return hand.effStackBb <= 35 ? 'HuSngGeneral_Hu20' : 'CashHuGeneral_HuNL100R100'
  }
  if (hand.playersCount >= 8) return 'Cash9mAnte_9mNL100R100'
  return 'Cash6mGeneral_6mNL50R50'
}

function fallbackPreflopActions(hand: HandHistoryRow): string {
  return hand.potType === '3-Bet' || hand.potType === 'Squeeze'
    ? 'F-F-R2.5-R7.5-F-F-C'
    : hand.potType === '4-Bet' || hand.potType === '5-Bet'
      ? 'F-F-R2.5-R7.5-R21-C'
      : hand.potType === 'Limp'
        ? 'F-F-F-F-C-X'
        : 'F-F-F-R2.5-F-C'
}

export function buildStudyDeepLink(hand: HandHistoryRow): string | null {
  const gametype = resolveHandGametype(hand)
  if (!gametype) return null
  const preflopActions = encodeRecordedStreetActions(hand, 'preflop') || fallbackPreflopActions(hand)
  const flopActions = encodeRecordedStreetActions(hand, 'flop')
  const turnActions = encodeRecordedStreetActions(hand, 'turn')
  const riverActions = encodeRecordedStreetActions(hand, 'river')
  const params = new URLSearchParams()
  if (hand.board) params.set('board', hand.board)
  params.set('preflop_actions', preflopActions)
  if (flopActions) params.set('flop_actions', flopActions)
  if (turnActions) params.set('turn_actions', turnActions)
  if (riverActions) params.set('river_actions', riverActions)
  params.set('gametype', gametype)
  params.set('depth', String(Math.round(hand.effStackBb) || 100))
  return `/solutions?${params.toString()}`
}

export function buildPracticeDeepLink(hand: HandHistoryRow): string | null {
  const gametype = resolveHandGametype(hand)
  if (!gametype || /^PLO[45]/i.test(gametype)) return null
  const preflopActions = encodeRecordedStreetActions(hand, 'preflop') || fallbackPreflopActions(hand)
  const params = new URLSearchParams()
  params.set('gametype', gametype)
  if (hand.board) params.set('board', hand.board)
  else params.set('fh_start_spot', 'preflop')
  params.set('preflop_actions', preflopActions)
  if (hand.heroPos) params.set('heroPos', hand.heroPos)
  if (hand.effStackBb) params.set('depth', String(Math.round(hand.effStackBb) || 100))
  return `/practice/trainer?${params.toString()}`
}

export function buildHandsCsv(rows: HandHistoryRow[], includeHeader = true): string {
  const esc = (v: unknown) => {
    const raw = String(v ?? '')
    const isSignedNumber = /^[+-]?\d+(?:\.\d+)?$/.test(raw.trim())
    const safe = !isSignedNumber && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
    return `"${safe.replaceAll('"', '""')}"`
  }
  const headers = [
    'id',
    'played_at',
    'site',
    'format',
    'stakes',
    'hero_pos',
    'villain_pos',
    'rel_pos',
    'hole_cards',
    'board',
    'pot_type',
    'eff_stack_bb',
    'pot_bb',
    'win_loss_bb',
    'all_in_ev_bb',
    'ev_loss_bb',
    'ev_loss_pct',
    'gto_result',
    'gto_score',
    'freq_diff_pct',
    'tag',
    'note',
  ]
  const lines = includeHeader ? [headers.join(',')] : []
  for (const r of rows) {
    lines.push(
      [
        r.id,
        formatHandDate(r.playedAt),
        r.site,
        r.format,
        r.stakes,
        r.heroPos,
        r.villainPos,
        r.relPos,
        r.holeCards,
        r.board,
        r.potType,
        r.effStackBb,
        r.potBb,
        r.winLossBb,
        r.allInEvBb,
        r.evLossBb,
        r.evLossPct,
        r.gtoResult,
        r.gtoScore,
        r.freqDiffPct,
        r.tag,
        r.note,
      ]
        .map(esc)
        .join(','),
    )
  }
  return lines.join('\r\n') + '\r\n'
}

export async function buildFilteredHandsCsv(
  ids: string[],
  loadRows: (ids: string[]) => Promise<HandHistoryRow[]>,
): Promise<string[]> {
  const chunks: string[] = []
  for (let offset = 0; offset < ids.length; offset += HAND_EXPORT_CHUNK_SIZE) {
    const pageIds = ids.slice(offset, offset + HAND_EXPORT_CHUNK_SIZE)
    const byId = new Map((await loadRows(pageIds)).map((row) => [row.id, row]))
    const rows = pageIds.map((id) => {
      const row = byId.get(id)
      if (!row) throw new Error('导出期间手牌列表已变化，请重试。')
      return row
    })
    chunks.push(buildHandsCsv(rows, offset === 0))
  }
  return chunks
}

export const DEMO_BATCHES: ReadonlyArray<{ filename: string; source: string; text: string }> = [
  {
    filename: 'pokerstars-6max-nl100-session.txt',
    source: 'PokerStars',
    text: `PokerStars Hand #9101001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/19 14:10:00 ET
Table 'Pegasus 6-Max' 6-max Seat #6 is the button
Seat 1: PlayerSB ($100 in chips)
Seat 2: PlayerBB ($100 in chips)
Seat 3: PlayerUTG ($100 in chips)
Seat 4: PlayerHJ ($100 in chips)
Seat 5: PlayerCO ($100 in chips)
Seat 6: Hero ($100 in chips)
PlayerSB: posts small blind $0.50
PlayerBB: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [As Ks]
PlayerUTG: folds
PlayerHJ: folds
PlayerCO: folds
Hero: raises $1.50 to $2.50
PlayerSB: folds
PlayerBB: calls $1.50
*** FLOP *** [Ah 7d 2c]
PlayerBB: checks
Hero: bets $1.80
PlayerBB: calls $1.80
*** TURN *** [Ah 7d 2c] [9s]
PlayerBB: checks
Hero: bets $6.00
PlayerBB: calls $6.00
*** RIVER *** [Ah 7d 2c 9s] [4h]
PlayerBB: checks
Hero: bets $14.00
PlayerBB: calls $14.00
*** SHOW DOWN ***
Hero: shows [As Ks] (a pair of Aces)
PlayerBB: shows [Ac Jd] (a pair of Aces)
Hero collected $47.60 from pot
*** SUMMARY ***
Total pot $49.10 | Rake $1.50
Board [Ah 7d 2c 9s 4h]

PokerStars Hand #9101002: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/19 14:18:00 ET
Table 'Pegasus 6-Max' 6-max Seat #6 is the button
Seat 1: PlayerSB ($100 in chips)
Seat 2: Hero ($100 in chips)
Seat 3: PlayerUTG ($100 in chips)
Seat 4: PlayerHJ ($100 in chips)
Seat 5: PlayerCO ($100 in chips)
Seat 6: Villain ($100 in chips)
PlayerSB: posts small blind $0.50
Hero: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Qh Js]
PlayerUTG: folds
PlayerHJ: folds
PlayerCO: folds
Villain: raises $1.50 to $2.50
PlayerSB: folds
Hero: raises $7.50 to $10.00
Villain: calls $7.50
*** FLOP *** [Kc 8d 3s]
Hero: bets $6.50
Villain: raises $13.50 to $20.00
Hero: folds
Uncalled bet ($13.50) returned to Villain
Villain collected $32.00 from pot
*** SUMMARY ***
Total pot $33.50 | Rake $1.50
Board [Kc 8d 3s]

PokerStars Hand #9101003: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/19 14:25:00 ET
Table 'Pegasus 6-Max' 6-max Seat #6 is the button
Seat 1: PlayerSB ($100 in chips)
Seat 2: PlayerBB ($100 in chips)
Seat 3: PlayerUTG ($100 in chips)
Seat 4: PlayerHJ ($100 in chips)
Seat 5: Hero ($100 in chips)
Seat 6: Villain ($100 in chips)
PlayerSB: posts small blind $0.50
PlayerBB: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Td Tc]
PlayerUTG: folds
PlayerHJ: folds
Hero: raises $1.50 to $2.50
Villain: raises $6.00 to $8.50
PlayerSB: folds
PlayerBB: folds
Hero: calls $6.00
*** FLOP *** [Ts 6h 2d]
Hero: checks
Villain: bets $5.50
Hero: calls $5.50
*** TURN *** [Ts 6h 2d] [Jc]
Hero: checks
Villain: bets $16.00
Hero: calls $16.00
*** RIVER *** [Ts 6h 2d Jc] [5c]
Hero: checks
Villain: checks
*** SHOW DOWN ***
Villain: shows [Kd Kh] (a pair of Kings)
Hero: shows [Td Tc] (three of a kind, Tens)
Hero collected $60.00 from pot
*** SUMMARY ***
Total pot $61.50 | Rake $1.50
Board [Ts 6h 2d Jc 5c]

PokerStars Hand #9101004: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/19 14:32:00 ET
Table 'Pegasus 6-Max' 6-max Seat #6 is the button
Seat 1: PlayerSB ($100 in chips)
Seat 2: PlayerBB ($100 in chips)
Seat 3: Hero ($100 in chips)
Seat 4: PlayerHJ ($100 in chips)
Seat 5: PlayerCO ($100 in chips)
Seat 6: Villain ($100 in chips)
PlayerSB: posts small blind $0.50
PlayerBB: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Ad Qd]
Hero: raises $1.50 to $2.50
PlayerHJ: folds
PlayerCO: folds
Villain: raises $5.50 to $8.00
PlayerSB: folds
PlayerBB: folds
Hero: raises $14.00 to $22.00
Villain: calls $14.00
*** FLOP *** [Qs 9c 4d]
Hero: bets $14.00
Villain: folds
Uncalled bet ($14.00) returned to Hero
Hero collected $44.00 from pot
*** SUMMARY ***
Total pot $45.50 | Rake $1.50
Board [Qs 9c 4d]`,
  },
  {
    filename: 'ggpoker-rush-cash-and-mtt.txt',
    source: 'GGPoker',
    text: `Poker Hand #TM9202001: Tournament #5501, Hold'em No Limit (100/200) - 2026/11/19 15:10:00
Table 'Daily Main 6-Max' 6-max Seat #6 is the button
Seat 1: PlayerSB (8000 in chips)
Seat 2: PlayerBB (8000 in chips)
Seat 3: PlayerUTG (8000 in chips)
Seat 4: Hero (8000 in chips)
Seat 5: PlayerCO (8000 in chips)
Seat 6: Villain (8000 in chips)
PlayerSB: posts small blind 100
PlayerBB: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [9s 8s]
PlayerUTG: folds
Hero: raises 250 to 450
PlayerCO: folds
Villain: calls 450
PlayerSB: folds
PlayerBB: folds
*** FLOP *** [7s 6s 2h]
Hero: bets 400
Villain: calls 400
*** TURN *** [7s 6s 2h] [Kc]
Hero: checks
Villain: bets 1100
Hero: calls 1100
*** RIVER *** [7s 6s 2h Kc] [5d]
Hero: bets 2600
Villain: calls 2600
*** SHOW DOWN ***
Hero: shows [9s 8s] (a straight, Nine high)
Villain: shows [Kd Qd] (a pair of Kings)
Hero collected 9400 from pot
*** SUMMARY ***
Total pot 9400 | Rake 0
Board [7s 6s 2h Kc 5d]

Poker Hand #TM9202002: Tournament #5501, Hold'em No Limit (100/200) - 2026/11/19 15:22:00
Table 'Daily Main 6-Max' 6-max Seat #6 is the button
Seat 1: Hero (7000 in chips)
Seat 2: Villain (7000 in chips)
Seat 3: PlayerUTG (7000 in chips)
Seat 4: PlayerHJ (7000 in chips)
Seat 5: PlayerCO (7000 in chips)
Seat 6: PlayerBTN (7000 in chips)
Hero: posts small blind 100
Villain: posts big blind 200
*** HOLE CARDS ***
Dealt to Hero [Ac 5c]
PlayerUTG: folds
PlayerHJ: folds
PlayerCO: folds
PlayerBTN: folds
Hero: raises 400 to 600
Villain: calls 400
*** FLOP *** [Jd 7c 2d]
Hero: bets 400
Villain: calls 400
*** TURN *** [Jd 7c 2d] [3h]
Hero: checks
Villain: bets 1200
Hero: folds
Uncalled bet (1200) returned to Villain
Villain collected 2000 from pot
*** SUMMARY ***
Total pot 2000 | Rake 0
Board [Jd 7c 2d 3h]`,
  },
  {
    filename: 'riverbench-hu-sng.txt',
    source: 'RiverBench',
    text: `RiverBench Hand #9303001: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/19 16:02:00 ET
Table 'Arena HU #12' 2-max Seat #1 is the button
Seat 1: Hero ($25 in chips)
Seat 2: Villain ($25 in chips)
Hero: posts small blind $0.50
Villain: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Qd 4s]
Hero: calls $0.50
Villain: checks
*** FLOP *** [Js 6h 2d]
Villain: checks
Hero: checks
*** TURN *** [Js 6h 2d] [4c]
Villain: bets $1.00
Hero: calls $1.00
*** RIVER *** [Js 6h 2d 4c] [4h]
Villain: bets $2.00
Hero: calls $2.00
*** SHOW DOWN ***
Villain: shows [Jc 9d] (two pair, Jacks and Fours)
Hero: shows [Qd 4s] (three of a kind, Fours)
Hero collected $8.00 from pot
*** SUMMARY ***
Total pot $8.00 | Rake $0
Board [Js 6h 2d 4c 4h]

RiverBench Hand #9303002: Hold'em No Limit ($0.50/$1.00 USD) - 2026/11/19 16:08:00 ET
Table 'Arena HU #12' 2-max Seat #1 is the button
Seat 1: Villain ($25 in chips)
Seat 2: Hero ($25 in chips)
Villain: posts small blind $0.50
Hero: posts big blind $1.00
*** HOLE CARDS ***
Dealt to Hero [Kh 7d]
Villain: raises $1.50 to $2.50
Hero: calls $1.50
*** FLOP *** [Qh Td 6s]
Hero: checks
Villain: bets $2.00
Hero: folds
Uncalled bet ($2.00) returned to Villain
Villain collected $5.00 from pot
*** SUMMARY ***
Total pot $5.00 | Rake $0
Board [Qh Td 6s]`,
  },
]
