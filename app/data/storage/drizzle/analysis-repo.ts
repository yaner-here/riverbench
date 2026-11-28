import { and, asc, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm'

import type {
  AnalysisBatchRecord,
  GtoReportMetricRow,
  HandHistoryFilter,
  HandHistoryRecord,
  HandResultsSummary,
  HandStatsBreakdownRow,
  HandStatsSummary,
  SavedFilterRecord,
} from '../../public/hand-history-types.ts'
import type { GtoSpotPayload, PokerVariant } from '../../public/gto-library-types.ts'
import type {
  HandHistoryDraft,
  HandHistoryImport,
  HandImportKey,
  HandImportPlan,
  IGtoLibraryRepository,
  ProfileHand,
  IHandAnalysisRepository,
} from '../interfaces.ts'
import { markAllInEvUnavailable, readStoredAllInEv } from '../../hand-all-in-ev.ts'
import { cards } from '../../public/poker.js'
import type { WorkbenchDb } from './connection.ts'
import { analysisBatches, handHistories, quotaUsageLogs, savedFilters, users } from './schema.ts'

const NON_VPIP_PREFLOP_ACTIONS = new Set(['fold_unopened', 'fold_to_rfi', 'checked_bb', 'walk'])
const VOLUNTARY_TYPES = new Set(['fold', 'check', 'call', 'bet', 'raise'])
const BASE_6MAX_POSITIONS = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'] as const
const ALL_CANONICAL_POSITIONS = ['UTG', 'UTG+1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'] as const

function addKnownEv(sum: number | null, value: number | null) {
  return sum === null || value === null ? null : sum + value
}

function roundKnownEv(value: number | null) {
  return value === null ? null : Number(value.toFixed(2))
}

function currentMonthKey(ts = Date.now()): string {
  const d = new Date(ts)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

function mapBatch(r: typeof analysisBatches.$inferSelect): AnalysisBatchRecord {
  return {
    id: r.id,
    userId: r.userId,
    source: r.source,
    filename: r.filename,
    handCount: r.handCount,
    gradedCount: r.gradedCount,
    avgGtoScore: r.avgGtoScore,
    netWonBb: r.netWonBb,
    allInEvBb: r.allInEvBb,
    status: r.status as AnalysisBatchRecord['status'],
    createdAt: r.createdAt,
  }
}

function mapHand(r: typeof handHistories.$inferSelect): HandHistoryRecord {
  return {
    id: r.id,
    userId: r.userId,
    batchId: r.batchId,
    externalHandId: r.externalHandId,
    site: r.site,
    format: r.format,
    playersCount: r.playersCount,
    stakes: r.stakes,
    rake: r.rake,
    heroNickname: r.heroNickname,
    heroPos: r.heroPos,
    villainPos: r.villainPos,
    relPos: r.relPos as HandHistoryRecord['relPos'],
    holeCards: r.holeCards,
    handClass: r.handClass,
    board: r.board,
    streetReached: r.streetReached as HandHistoryRecord['streetReached'],
    potType: r.potType as HandHistoryRecord['potType'],
    heroPreflopAction: r.heroPreflopAction,
    aggression: r.aggression as HandHistoryRecord['aggression'],
    effStackBb: r.effStackBb,
    potBb: r.potBb,
    winLossBb: r.winLossBb,
    allInEvBb: readStoredAllInEv(r.allInEvBb, r.replayJson, r.heroNickname, r.rawText),
    wonWithSdBb: r.wonWithSdBb,
    wonWithoutSdBb: r.wonWithoutSdBb,
    evLossBb: r.evLossBb,
    evLossPct: r.evLossPct,
    gtoResult: r.gtoResult as HandHistoryRecord['gtoResult'],
    gtoScore: r.gtoScore,
    freqDiffPct: r.freqDiffPct,
    status: r.status as HandHistoryRecord['status'],
    actionsJson: r.actionsJson,
    replayJson: r.replayJson,
    rawText: r.rawText,
    tag: r.tag,
    tagColor: r.tagColor,
    note: r.note,
    playedAt: r.playedAt,
    createdAt: r.createdAt,
  }
}

interface ParsedReplayStep {
  street: string
  player: string
  type: string
  amount?: number | null
  to?: number | null
  allIn?: boolean
}

function parseReplaySteps(r: Pick<HandHistoryRecord, 'replayJson'>): ParsedReplayStep[] {
  if (!r.replayJson || r.replayJson === '{}') return []
  try {
    const parsed = JSON.parse(r.replayJson) as { steps?: ParsedReplayStep[] }
    return Array.isArray(parsed.steps) ? parsed.steps : []
  } catch {
    return []
  }
}

function extractHeroStreetMoves(
  r: Pick<HandHistoryRecord, 'replayJson' | 'heroNickname'> & { streetReached: string },
): Record<'preflop' | 'flop' | 'turn' | 'river', number> {
  const counts = { preflop: 0, flop: 0, turn: 0, river: 0 }
  const steps = parseReplaySteps(r)
  if (steps.length > 0) {
    for (const s of steps) {
      if (
        s.player === r.heroNickname &&
        VOLUNTARY_TYPES.has(s.type) &&
        (s.street === 'preflop' || s.street === 'flop' || s.street === 'turn' || s.street === 'river')
      ) {
        counts[s.street]++
      }
    }
    return counts
  }
  // Fallback for synthetic records with empty replayJson
  if (Object.hasOwn(counts, r.streetReached)) {
    counts[r.streetReached as keyof typeof counts] = 1
  }
  return counts
}

const handTextColumns = {
  heroNickname: handHistories.heroNickname,
  holeCards: handHistories.holeCards,
  handClass: handHistories.handClass,
  board: handHistories.board,
  tag: handHistories.tag,
  note: handHistories.note,
  externalHandId: handHistories.externalHandId,
}

function handTextFilter(filter?: HandHistoryFilter) {
  const nickname = filter?.nickname?.trim().toLowerCase()
  const query = filter?.search?.trim().toLowerCase()
  if (!nickname && !query) return

  // Keep Unicode case matching for imported player names and notes.
  return (hand: Pick<HandHistoryRecord, keyof typeof handTextColumns>) =>
    (!nickname || hand.heroNickname.toLowerCase().includes(nickname)) &&
    (!query || [hand.holeCards, hand.handClass, hand.board, hand.tag, hand.note, hand.externalHandId ?? '']
      .some((value) => value.toLowerCase().includes(query)))
}

function handOrder(filter?: HandHistoryFilter) {
  const direction = filter?.sortDir === 'asc' ? asc : desc
  const sortColumn = handHistories[filter?.sortBy ?? 'playedAt']
  return [direction(sortColumn), desc(handHistories.createdAt), asc(handHistories.id)]
}

function buildHandConditions(userId: string, f?: HandHistoryFilter) {
  const conds = [eq(handHistories.userId, userId)]
  if (!f) return conds

  if (f.batchId) conds.push(eq(handHistories.batchId, f.batchId))
  if (f.formatGroup === 'CASH') conds.push(eq(handHistories.format, 'Cash'))
  else if (f.formatGroup === 'TOURNAMENT') conds.push(inArray(handHistories.format, ['MTT', 'Hu SnG', 'Spin & Go']))
  else if (f.formatGroup === 'RIVERBENCH') conds.push(eq(handHistories.site, 'RiverBench'))

  if (f.streets?.length) conds.push(inArray(handHistories.streetReached, f.streets))
  if (f.relPos && f.relPos !== 'all') conds.push(eq(handHistories.relPos, f.relPos))
  if (f.potTypes?.length) conds.push(inArray(handHistories.potType, f.potTypes))
  if (f.heroPreflopActions?.length) conds.push(inArray(handHistories.heroPreflopAction, f.heroPreflopActions))
  if (f.heroPositions?.length) conds.push(inArray(handHistories.heroPos, f.heroPositions))
  if (f.villainPositions?.length) conds.push(inArray(handHistories.villainPos, f.villainPositions))
  if (f.aggression?.length) conds.push(inArray(handHistories.aggression, f.aggression))
  if (f.effStackMin != null) conds.push(gte(handHistories.effStackBb, f.effStackMin))
  if (f.effStackMax != null) conds.push(lte(handHistories.effStackBb, f.effStackMax))
  if (f.effStackBuckets?.length) {
    const bucketConds = f.effStackBuckets.map((b) =>
      b >= 25
        ? gte(handHistories.effStackBb, 25)
        : and(gte(handHistories.effStackBb, b), sql`${handHistories.effStackBb} < ${b + 1}`),
    )
    const combined = or(...bucketConds)
    if (combined) conds.push(combined)
  }
  if (f.gtoResults?.length) conds.push(inArray(handHistories.gtoResult, f.gtoResults))
  if (f.statuses?.length) conds.push(inArray(handHistories.status, f.statuses))
  if (f.onlySolved) conds.push(eq(handHistories.status, 'solved'))
  if (f.evLossMin != null) conds.push(gte(handHistories.evLossBb, f.evLossMin))
  if (f.evLossMax != null) conds.push(lte(handHistories.evLossBb, f.evLossMax))
  if (f.evLossPctMin != null) conds.push(gte(handHistories.evLossPct, f.evLossPctMin))
  if (f.evLossPctMax != null) conds.push(lte(handHistories.evLossPct, f.evLossPctMax))
  if (f.gtoScoreMin != null) conds.push(gte(handHistories.gtoScore, f.gtoScoreMin))
  if (f.gtoScoreMax != null) conds.push(lte(handHistories.gtoScore, f.gtoScoreMax))
  if (f.freqDiffMin != null) conds.push(gte(handHistories.freqDiffPct, f.freqDiffMin))
  if (f.freqDiffMax != null) conds.push(lte(handHistories.freqDiffPct, f.freqDiffMax))
  if (f.winLossMin != null) conds.push(gte(handHistories.winLossBb, f.winLossMin))
  if (f.winLossMax != null) conds.push(lte(handHistories.winLossBb, f.winLossMax))
  if (f.potMin != null) conds.push(gte(handHistories.potBb, f.potMin))
  if (f.potMax != null) conds.push(lte(handHistories.potBb, f.potMax))
  if (f.handClasses?.length) conds.push(inArray(handHistories.handClass, f.handClasses))
  if (f.sites?.length) conds.push(inArray(handHistories.site, f.sites))
  if (f.formats?.length) conds.push(inArray(handHistories.format, f.formats))
  if (f.playersCounts?.length) conds.push(inArray(handHistories.playersCount, f.playersCounts))
  if (f.tagColors?.length) conds.push(inArray(handHistories.tagColor, f.tagColors))
  if (f.vpipOnly) {
    conds.push(
      sql`${handHistories.heroPreflopAction} NOT IN ('fold_unopened', 'fold_to_rfi', 'checked_bb', 'walk') AND ${handHistories.potType} != 'Walk'`,
    )
  }
  return conds
}

function summarizeGroup(
  key: string,
  label: string,
  rows: HandHistoryRecord[],
  moveCountOverride?: number,
): HandStatsBreakdownRow {
  const solved = rows.filter((r) => r.status === 'solved')
  const denom = solved.length
  let best = 0
  let correct = 0
  let inaccuracy = 0
  let mistake = 0
  let blunder = 0
  let evLossSum = 0
  let scoreSum = 0
  for (const r of solved) {
    if (r.gtoResult === 'best') best++
    else if (r.gtoResult === 'correct') correct++
    else if (r.gtoResult === 'inaccuracy') inaccuracy++
    else if (r.gtoResult === 'mistake') mistake++
    else if (r.gtoResult === 'blunder') blunder++
    evLossSum += r.evLossBb
    scoreSum += r.gtoScore
  }
  return {
    key,
    label,
    totalMoves: moveCountOverride ?? rows.length,
    bestPct: denom > 0 ? (best / denom) * 100 : null,
    correctPct: denom > 0 ? (correct / denom) * 100 : null,
    inaccuracyPct: denom > 0 ? (inaccuracy / denom) * 100 : null,
    mistakePct: denom > 0 ? (mistake / denom) * 100 : null,
    blunderPct: denom > 0 ? (blunder / denom) * 100 : null,
    avgEvLossBb: denom > 0 ? evLossSum / denom : null,
    gtoScorePct: denom > 0 ? scoreSum / denom : null,
  }
}

function resolvePositionKeys(rows: HandHistoryRecord[]): string[] {
  const present = new Set(rows.map((r) => r.heroPos).filter(Boolean))
  const out: string[] = []
  for (const p of ALL_CANONICAL_POSITIONS) {
    if ((BASE_6MAX_POSITIONS as readonly string[]).includes(p) || present.has(p)) {
      out.push(p)
    }
  }
  for (const p of present) {
    if (!out.includes(p)) out.push(p)
  }
  return out
}

type BenchmarkCohort = 'cash_6max' | 'mtt_8max' | 'hu_2max' | 'spins_3max'

interface CohortBenchmarkSpec {
  gtoPct: number
  byPosGto: Record<string, number>
  libraryPositions?: ReadonlySet<string>
  libraryOverall?: boolean
}

const BENCHMARK_COHORT_LABELS: Record<BenchmarkCohort, string> = {
  cash_6max: '6-Max Cash GTO 参考基准',
  mtt_8max: '8-Max MTT (含前注) GTO 参考基准',
  hu_2max: '2-Max Heads-Up (单挑) GTO 参考基准',
  spins_3max: '3-Max Spin & Go GTO 参考基准',
}

const COHORT_OVERRIDES: Record<BenchmarkCohort, Record<string, CohortBenchmarkSpec>> = {
  cash_6max: {
    VPIP: { gtoPct: 34.0, byPosGto: { UTG: 19.3, HJ: 22.8, CO: 27.6, BTN: 43.2, SB: 38.4, BB: 52.6 } },
    PFR: { gtoPct: 24.5, byPosGto: { UTG: 19.1, HJ: 22.4, CO: 26.8, BTN: 41.5, SB: 32.1, BB: 11.4 } },
    VPIP_TO_PFR: { gtoPct: 72.0, byPosGto: { UTG: 98.9, HJ: 98.2, CO: 97.1, BTN: 96.0, SB: 83.6, BB: 21.7 } },
    RFI: { gtoPct: 29.8, byPosGto: { UTG: 18.2, HJ: 21.5, CO: 28.4, BTN: 46.5, SB: 41.2, BB: 0 } },
    LIMP: { gtoPct: 6.2, byPosGto: { UTG: 0, HJ: 0, CO: 0, BTN: 0, SB: 14.5, BB: 0 } },
    SQUEEZE: { gtoPct: 9.4, byPosGto: { UTG: 0, HJ: 5.2, CO: 8.1, BTN: 10.6, SB: 12.8, BB: 14.2 } },
    THREE_BET: { gtoPct: 9.8, byPosGto: { UTG: 4.2, HJ: 5.8, CO: 8.4, BTN: 11.2, SB: 11.6, BB: 12.1 } },
    FOUR_BET: { gtoPct: 14.6, byPosGto: { UTG: 18.2, HJ: 16.5, CO: 15.1, BTN: 14.2, SB: 13.0, BB: 11.5 } },
    FIVE_BET: { gtoPct: 24.0, byPosGto: { UTG: 28.0, HJ: 26.5, CO: 24.5, BTN: 23.0, SB: 22.0, BB: 20.0 } },
    FLOP_CBET: { gtoPct: 54.8, byPosGto: { UTG: 58.0, HJ: 56.2, CO: 54.5, BTN: 57.1, SB: 49.0, BB: 41.2 } },
    TURN_CBET: { gtoPct: 48.2, byPosGto: { UTG: 49.0, HJ: 48.5, CO: 47.9, BTN: 50.1, SB: 46.2, BB: 42.8 } },
    RIVER_CBET: { gtoPct: 39.4, byPosGto: { UTG: 40.5, HJ: 39.8, CO: 39.0, BTN: 41.4, SB: 38.2, BB: 36.1 } },
  },
  mtt_8max: {
    VPIP: { gtoPct: 36.5, byPosGto: { UTG: 16.5, 'UTG+1': 18.5, MP: 20.8, LJ: 24.0, HJ: 28.5, CO: 35.0, BTN: 51.0, SB: 48.0, BB: 64.5 } },
    PFR: { gtoPct: 24.0, byPosGto: { UTG: 16.2, 'UTG+1': 18.2, MP: 20.4, LJ: 23.5, HJ: 27.6, CO: 33.4, BTN: 47.2, SB: 31.5, BB: 12.8 } },
    VPIP_TO_PFR: { gtoPct: 65.8, byPosGto: { UTG: 98.2, 'UTG+1': 98.4, MP: 98.1, LJ: 97.9, HJ: 96.8, CO: 95.4, BTN: 92.5, SB: 65.6, BB: 19.8 } },
    RFI: { gtoPct: 31.5, byPosGto: { UTG: 16.2, 'UTG+1': 18.4, MP: 21.0, LJ: 24.5, HJ: 29.2, CO: 36.8, BTN: 53.5, SB: 38.0, BB: 0 } },
    LIMP: { gtoPct: 9.5, byPosGto: { UTG: 0, 'UTG+1': 0, MP: 0, LJ: 0, HJ: 0.5, CO: 1.0, BTN: 3.5, SB: 28.0, BB: 0 } },
    SQUEEZE: { gtoPct: 10.8, byPosGto: { UTG: 0, 'UTG+1': 0, MP: 4.5, LJ: 6.2, HJ: 7.8, CO: 9.6, BTN: 12.2, SB: 14.5, BB: 16.0 } },
    THREE_BET: { gtoPct: 10.6, byPosGto: { UTG: 4.0, 'UTG+1': 4.8, MP: 5.8, LJ: 7.2, HJ: 8.5, CO: 10.2, BTN: 12.8, SB: 13.5, BB: 14.2 } },
    FOUR_BET: { gtoPct: 16.2, byPosGto: { UTG: 19.5, 'UTG+1': 18.8, MP: 18.0, LJ: 17.2, HJ: 16.8, CO: 15.8, BTN: 15.0, SB: 14.0, BB: 12.5 } },
    FIVE_BET: { gtoPct: 26.5, byPosGto: { UTG: 30.0, 'UTG+1': 29.0, MP: 28.0, LJ: 27.0, HJ: 26.5, CO: 25.5, BTN: 24.5, SB: 23.0, BB: 21.0 } },
    FLOP_CBET: { gtoPct: 58.2, byPosGto: { UTG: 61.0, 'UTG+1': 60.2, MP: 59.5, LJ: 59.0, HJ: 58.5, CO: 57.5, BTN: 60.0, SB: 52.0, BB: 44.0 } },
    TURN_CBET: { gtoPct: 49.5, byPosGto: { UTG: 50.5, 'UTG+1': 50.0, MP: 49.8, LJ: 49.5, HJ: 49.2, CO: 48.8, BTN: 51.0, SB: 47.0, BB: 43.5 } },
    RIVER_CBET: { gtoPct: 40.8, byPosGto: { UTG: 42.0, 'UTG+1': 41.5, MP: 41.2, LJ: 41.0, HJ: 40.8, CO: 40.2, BTN: 42.5, SB: 39.0, BB: 37.0 } },
  },
  hu_2max: {
    VPIP: { gtoPct: 72.5, byPosGto: { BTN: 82.0, BB: 63.0 } },
    PFR: { gtoPct: 42.0, byPosGto: { BTN: 64.0, BB: 20.0 } },
    VPIP_TO_PFR: { gtoPct: 57.9, byPosGto: { BTN: 78.0, BB: 31.7 } },
    RFI: { gtoPct: 64.0, byPosGto: { BTN: 64.0, BB: 0 } },
    LIMP: { gtoPct: 18.0, byPosGto: { BTN: 18.0, BB: 0 } },
    SQUEEZE: { gtoPct: 0, byPosGto: { BTN: 0, BB: 0 } },
    THREE_BET: { gtoPct: 18.5, byPosGto: { BTN: 0, BB: 18.5 } },
    FOUR_BET: { gtoPct: 22.0, byPosGto: { BTN: 22.0, BB: 0 } },
    FIVE_BET: { gtoPct: 30.0, byPosGto: { BTN: 0, BB: 30.0 } },
    FLOP_CBET: { gtoPct: 62.0, byPosGto: { BTN: 66.0, BB: 54.0 } },
    TURN_CBET: { gtoPct: 52.0, byPosGto: { BTN: 54.0, BB: 48.0 } },
    RIVER_CBET: { gtoPct: 43.0, byPosGto: { BTN: 45.0, BB: 40.0 } },
  },
  spins_3max: {
    VPIP: { gtoPct: 54.0, byPosGto: { BTN: 47.0, SB: 62.0, BB: 53.0 } },
    PFR: { gtoPct: 32.5, byPosGto: { BTN: 45.0, SB: 35.0, BB: 17.5 } },
    VPIP_TO_PFR: { gtoPct: 60.2, byPosGto: { BTN: 95.7, SB: 56.5, BB: 33.0 } },
    RFI: { gtoPct: 44.0, byPosGto: { BTN: 45.0, SB: 43.0, BB: 0 } },
    LIMP: { gtoPct: 19.0, byPosGto: { BTN: 2.0, SB: 36.0, BB: 0 } },
    SQUEEZE: { gtoPct: 12.0, byPosGto: { BTN: 0, SB: 11.0, BB: 13.0 } },
    THREE_BET: { gtoPct: 15.0, byPosGto: { BTN: 0, SB: 14.5, BB: 15.5 } },
    FOUR_BET: { gtoPct: 20.0, byPosGto: { BTN: 21.0, SB: 19.0, BB: 18.0 } },
    FIVE_BET: { gtoPct: 28.0, byPosGto: { BTN: 29.0, SB: 27.0, BB: 26.0 } },
    FLOP_CBET: { gtoPct: 59.0, byPosGto: { BTN: 62.0, SB: 57.0, BB: 51.0 } },
    TURN_CBET: { gtoPct: 50.0, byPosGto: { BTN: 52.0, SB: 49.0, BB: 46.0 } },
    RIVER_CBET: { gtoPct: 41.0, byPosGto: { BTN: 43.0, SB: 40.0, BB: 38.0 } },
  },
}

function getHandVariant(hand: HandHistoryRecord): PokerVariant | null {
  try {
    const holeCount = cards(hand.holeCards).length
    if (holeCount === 4) return 'plo4'
    if (holeCount === 5) return 'plo5'
    return holeCount === 2 ? 'nlholdem' : null
  } catch {
    return null
  }
}

function benchmarkCohortFor(format: string, players: number): BenchmarkCohort | null {
  if (format === 'Cash' && players === 6) return 'cash_6max'
  if ((format === 'Cash' || format === 'Hu SnG') && players === 2) return 'hu_2max'
  if (format === 'MTT' && players === 8) return 'mtt_8max'
  if (format === 'Spin & Go' && players === 3) return 'spins_3max'
  return null
}

function resolveBenchmarkCohort(
  rows: { row: HandHistoryRecord; variant: PokerVariant | null }[],
  filter: HandHistoryFilter,
  variant?: string,
): BenchmarkCohort | null {
  const first = rows[0]
  if (first) {
    const { format, playersCount } = first.row
    return rows.every((item) =>
      item.variant === 'nlholdem' && item.row.format === format && item.row.playersCount === playersCount,
    ) ? benchmarkCohortFor(format, playersCount) : null
  }
  // With no matching hands, only an explicitly identified cohort has a reference.
  if (variant && variant !== 'nlholdem') return null
  const format = filter.formats?.length === 1 ? filter.formats[0] : undefined
  const players = filter.playersCounts?.length === 1 ? filter.playersCounts[0] : undefined
  return format && players !== undefined ? benchmarkCohortFor(format, players) : null
}

function parseGradingStreet(r: HandHistoryRecord): 'preflop' | 'flop' | 'turn' | 'river' | null {
  if (!r.replayJson || r.replayJson === '{}') return null
  try {
    const parsed = JSON.parse(r.replayJson) as { grading?: { street?: string | null } }
    const st = parsed.grading?.street
    if (st === 'preflop' || st === 'flop' || st === 'turn' || st === 'river') return st
  } catch {}
  return null
}

const GTO_STAT_DEFS = [
  {
    statKey: 'VPIP',
    label: 'VPIP',
    street: 'preflop' as const,
    definition: '在线扑克中 "Voluntarily Put In Pot（自愿投入彩池）"的缩写，是衡量玩家在翻牌前自愿将钱投入彩池的频率的统计数据（不含大盲免费过牌与 Walk）。',
    proTip: '如果VPIP过高，尝试找出你在翻牌前应该弃掉的牌；如果VPIP过低，则留意你应该继续游戏的牌。学习并练习每个位置的翻牌前范围。',
    articleTitle: 'Preflop Range Morphology',
    articleUrl: '/analyze/guide',
  },
  {
    statKey: 'PFR',
    label: 'PFR',
    street: 'preflop' as const,
    definition: 'Pre-Flop Raise（翻牌前加注）衡量玩家在翻牌前主动加注（含 Open、ISO、3-Bet、4-Bet）进入底池的频率。',
    proTip: '缩小 VPIP 与 PFR 之间的差距通常意味着减少了翻前被动平跟，只在 BTN 或多路有利赔率时合理使用平跟或溜入策略。',
    articleTitle: 'Mastering Preflop Ranges',
    articleUrl: '/analyze/guide',
  },
  {
    statKey: 'VPIP_TO_PFR',
    label: 'VPIP/PFR',
    street: 'preflop' as const,
    definition: 'PFR 占 VPIP 的比例，用于识别你在入池时是倾向于主动加注还是被动跟注。',
    proTip: '前位与中间位应当保持接近 95%+ 的主动比；大盲由于已投入 1BB 拥有出色赔率，较低的 VPIP/PFR 是正常的。',
    articleTitle: 'Why Limping Works Sometimes',
    articleUrl: '/analyze/guide',
  },
  {
    statKey: 'RFI',
    label: 'RFI',
    street: 'preflop' as const,
    definition: 'Raise First In（首先开池加注）指面对无人入池机会时 Hero 选择主动 Open 的频率。',
    proTip: '对照不同筹码深度与抽水结构的开池矩阵，BTN 与 CO 应保持高频偷盲压迫盲注位。',
    articleTitle: 'First-In Opening Charts Explained',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'LIMP',
    label: 'LIMP',
    street: 'preflop' as const,
    definition: '面对无人加注时仅补齐 1 个大盲（平跟大盲）而未加注的频率，主要出现于浅筹码 SB 或单挑。',
    proTip: '6-Max Cash 在 BTN 之前通常不含 Limp；只有在 SB 对抗 BB 尤其是 20-40bb 时才系统性地构建 Limp 范围。',
    articleTitle: 'SB Limp Strategy',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'SQUEEZE',
    label: '挤压',
    street: 'preflop' as const,
    definition: '在前方已有开池者与至少一名平跟者时进行翻牌前再加注（Squeeze）的条件频率。',
    proTip: '利用好阻塞牌（如 Axs / Kxs / Broadway）惩罚前方较宽的跟注范围，尺寸应随前方跟注人数适当放大。',
    articleTitle: 'Art of Squeezing Preflop',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'THREE_BET',
    label: '3-BET',
    street: 'preflop' as const,
    definition: '面对前方单个开池加注者选择 3-Bet 再加注的条件频率。',
    proTip: '区分线性 3-Bet（SB 对抗位置）与极化 3-Bet（BB 对抗 CO/BTN）的构成差异。',
    articleTitle: '3-Betting Linear vs Polar',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'FOUR_BET',
    label: '4-BET',
    street: 'preflop' as const,
    definition: '遭遇对手 3-Bet 后选择 4-Bet 反击的条件频率。',
    proTip: '关注高牌阻塞手牌（如 A5s, AQo, KQs）在不同 4-Bet 尺寸下作为诈唬组合的混合频率。',
    articleTitle: '4-Bet Strategy in Cash Games',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'FIVE_BET',
    label: '5-BET',
    street: 'preflop' as const,
    definition: '面对对手 4-Bet 时推入 5-Bet 再加注/全下的条件频率。',
    proTip: '在 100bb 筹码深度下，QQ+/AK 构成核心价值区间，并搭配少量 A5s/A4s 平衡全下范围。',
    articleTitle: '5-Bet Shoving Ranges',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'FLOP_CBET',
    label: 'Flop C-Bet',
    street: 'flop' as const,
    definition: '翻前最后加注方在翻牌圈面对无人下注机会时实际持续下注（Continuation Bet）的条件频率。',
    proTip: '根据牌面高张分布与公共牌连接性调整下注尺寸：干牌面多用 33% 底池高频下注，湿牌面更倾向极化大注。',
    articleTitle: 'Flop C-Betting Theory',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'TURN_CBET',
    label: 'Turn Barrel',
    street: 'turn' as const,
    definition: '翻牌持续下注后在转牌面对无人下注机会时继续开火（Double Barrel）的条件频率。',
    proTip: '转牌发出高张（Overs）或完成花顺听牌改变双方坚果优势时，过牌保护与极化超池需要重新分配。',
    articleTitle: 'Turn C-Betting & Overbets',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'RIVER_CBET',
    label: 'River Aggression',
    street: 'river' as const,
    definition: '进入河牌圈并获得行动机会时，通过下注或加注施加压力的总体频率。',
    proTip: '河牌诈唬应优先选择带有关键阻断牌（Blocking Value Calling Range）且自身无摊牌价值的组合。',
    articleTitle: 'River Bluff Selection',
    articleUrl: '/study/guide',
  },
] as const

interface StatOutcome {
  opp: boolean
  hit: boolean
}

function evaluateHandReportMetrics(r: HandHistoryRecord): Record<string, StatOutcome> {
  const res: Record<string, StatOutcome> = {
    VPIP: { opp: false, hit: false },
    PFR: { opp: false, hit: false },
    RFI: { opp: false, hit: false },
    LIMP: { opp: false, hit: false },
    SQUEEZE: { opp: false, hit: false },
    THREE_BET: { opp: false, hit: false },
    FOUR_BET: { opp: false, hit: false },
    FIVE_BET: { opp: false, hit: false },
    FLOP_CBET: { opp: false, hit: false },
    TURN_CBET: { opp: false, hit: false },
    RIVER_CBET: { opp: false, hit: false },
  }

  const steps = parseReplaySteps(r)
  if (steps.length > 0) {
    const hero = r.heroNickname
    const preVol = steps.filter((s) => s.street === 'preflop' && VOLUNTARY_TYPES.has(s.type))
    const isWalk =
      r.potType === 'Walk' ||
      (preVol.every((s) => s.type === 'fold') && !preVol.some((s) => s.player === hero))

    let raiseCount = 0
    let callsBeforeFirstRaise = 0
    let callsAfterFirstRaise = 0
    let lastPreflopRaiser = ''
    let heroSawPreflopVol = false
    let heroVpip = false
    let heroPfr = false

    for (const s of preVol) {
      const isRaise = s.type === 'raise' || s.type === 'bet'
      const isCall = s.type === 'call'
      if (s.player === hero) {
        if (!heroSawPreflopVol) {
          heroSawPreflopVol = true
          // RFI opportunity: unopened pot (0 raises, 0 limpers) and not BB checking
          if (raiseCount === 0 && callsBeforeFirstRaise === 0 && r.heroPos !== 'BB') {
            res.RFI.opp = true
            if (isRaise) res.RFI.hit = true
          }
          // The BB already matches the blind and has nothing to limp.
          if (raiseCount === 0 && r.heroPos !== 'BB' && s.type !== 'check') {
            res.LIMP.opp = true
            if (isCall) res.LIMP.hit = true
          }
        }
        // A limper can face the first raise when action returns to them.
        if (raiseCount === 1 && lastPreflopRaiser !== hero) {
          const metric = callsAfterFirstRaise > 0 ? res.SQUEEZE : res.THREE_BET
          metric.opp = true
          if (isRaise) metric.hit = true
        }
        // Facing a 3-bet (raiseCount === 2) when hero is acting
        if (raiseCount === 2 && lastPreflopRaiser !== hero) {
          res.FOUR_BET.opp = true
          if (isRaise) res.FOUR_BET.hit = true
        }
        // Facing a 4-bet (raiseCount === 3) when hero is acting
        if (raiseCount === 3 && lastPreflopRaiser !== hero) {
          res.FIVE_BET.opp = true
          if (isRaise) res.FIVE_BET.hit = true
        }
        if (isRaise) {
          heroPfr = true
          heroVpip = true
        } else if (isCall) {
          heroVpip = true
        }
      }

      if (isRaise) {
        raiseCount++
        lastPreflopRaiser = s.player
        if (raiseCount > 1) callsAfterFirstRaise = 0
      } else if (isCall) {
        if (raiseCount === 0) callsBeforeFirstRaise++
        else if (raiseCount === 1) callsAfterFirstRaise++
      }
    }

    if (!isWalk) {
      res.VPIP = { opp: true, hit: heroVpip }
      res.PFR = { opp: true, hit: heroPfr }
    }

    // Flop C-Bet: hero was last preflop raiser and faced no prior bet on flop before acting
    const flopVol = steps.filter((s) => s.street === 'flop' && VOLUNTARY_TYPES.has(s.type))
    let heroFlopCbet = false
    if (lastPreflopRaiser === hero && flopVol.length > 0) {
      let betSeen = false
      for (const s of flopVol) {
        if (s.player === hero) {
          if (!betSeen) {
            res.FLOP_CBET.opp = true
            if (s.type === 'bet') {
              res.FLOP_CBET.hit = true
              heroFlopCbet = true
            }
          }
          break
        }
        if (s.type === 'bet' || s.type === 'raise') betSeen = true
      }
    }

    // Turn Barrel: hero c-bet flop and faced no prior bet on turn before acting
    const turnVol = steps.filter((s) => s.street === 'turn' && VOLUNTARY_TYPES.has(s.type))
    if (heroFlopCbet && turnVol.length > 0) {
      let betSeen = false
      for (const s of turnVol) {
        if (s.player === hero) {
          if (!betSeen) {
            res.TURN_CBET.opp = true
            if (s.type === 'bet') res.TURN_CBET.hit = true
          }
          break
        }
        if (s.type === 'bet' || s.type === 'raise') betSeen = true
      }
    }

    // River Aggression: hero reached river and had at least one voluntary river decision
    const riverHeroVol = steps.filter((s) => s.street === 'river' && s.player === hero && VOLUNTARY_TYPES.has(s.type))
    if (riverHeroVol.length > 0) {
      res.RIVER_CBET.opp = true
      if (riverHeroVol.some((s) => s.type === 'bet' || s.type === 'raise')) {
        res.RIVER_CBET.hit = true
      }
    }

    return res
  }

  // Fallback for synthetic records with empty replayJson (keeps PFR <= VPIP strictly)
  const isWalk = r.potType === 'Walk' || r.heroPreflopAction === 'walk'
  const isVpip = !isWalk && !NON_VPIP_PREFLOP_ACTIONS.has(r.heroPreflopAction)
  const isPfr =
    isVpip &&
    (r.aggression === 'Raiser' ||
      ['made_rfi', 'iso', 'squeeze', '3bet', 'raised_vs_rfi'].includes(r.heroPreflopAction))

  if (!isWalk) {
    res.VPIP = { opp: true, hit: isVpip }
    res.PFR = { opp: true, hit: isPfr }
  }
  if (r.heroPos !== 'BB' && (r.heroPreflopAction === 'made_rfi' || r.heroPreflopAction === 'fold_unopened')) {
    res.RFI = { opp: true, hit: r.heroPreflopAction === 'made_rfi' }
  }
  if (r.heroPos !== 'BB' && (r.heroPreflopAction === 'limp' || r.potType === 'Limp')) {
    res.LIMP = { opp: true, hit: r.heroPreflopAction === 'limp' }
  }
  if (r.heroPreflopAction === '3bet' || r.heroPreflopAction === 'raised_vs_rfi' || r.heroPreflopAction === 'called_rfi' || r.heroPreflopAction === 'fold_to_rfi') {
    res.THREE_BET = { opp: true, hit: r.heroPreflopAction === '3bet' || r.heroPreflopAction === 'raised_vs_rfi' }
  }
  if (r.heroPreflopAction === 'squeeze') {
    res.SQUEEZE = { opp: true, hit: true }
  }
  return res
}

function deriveSolvedCohortBenchmarks(
  gto: IGtoLibraryRepository | undefined,
  cohort: BenchmarkCohort,
): Record<string, CohortBenchmarkSpec> {
  const base = COHORT_OVERRIDES[cohort]
  if (!gto || !gto.hasData()) return base

  const out: Record<string, CohortBenchmarkSpec> = Object.fromEntries(
    Object.entries(base).map(([stat, spec]) => [stat, { gtoPct: spec.gtoPct, byPosGto: { ...spec.byPosGto } }]),
  )
  const setLibraryPositions = (stat: string, values: Map<string, number>, coversReference = false) => {
    if (values.size === 0) return
    const spec = out[stat]!
    for (const [pos, value] of values) spec.byPosGto[pos] = value
    spec.libraryPositions = new Set(values.keys())
    if (coversReference) {
      spec.gtoPct = Number(([...values.values()].reduce((sum, value) => sum + value, 0) / values.size).toFixed(1))
      spec.libraryOverall = true
    }
  }

  const sumActionPct = (spot: GtoSpotPayload, pred: (kind: string) => boolean): number => {
    const freq = spot.actions.filter((a) => pred(a.kind)).reduce((s, a) => s + a.totalFreq, 0)
    return Number(Math.max(0, Math.min(100, freq * 100)).toFixed(1))
  }
  const isAggressive = (kind: string) => kind === 'raise' || kind === 'bet' || kind === 'allin'

  const cfg: {
    gametype: string
    depth: string
    srpLine: string
    firstIn: Array<{ pos: string; pf: string }>
    vsOpen: Array<{ pos: string; pf: string }>
    vs3Bet: Array<{ pos: string; pf: string }>
  } =
    cohort === 'hu_2max'
      ? {
          gametype: 'CashHuGeneral_HuNL100R100',
          depth: '100',
          srpLine: 'R2.5-C',
          firstIn: [{ pos: 'BTN', pf: '' }],
          vsOpen: [{ pos: 'BB', pf: 'R2.5' }],
          vs3Bet: [{ pos: 'BTN', pf: 'R2.5-R10.5' }],
        }
      : cohort === 'spins_3max'
        ? {
            gametype: 'Spins3mGeneral_NoLimp',
            depth: '20',
            srpLine: 'R2-F-C',
            firstIn: [{ pos: 'BTN', pf: '' }],
            vsOpen: [
              { pos: 'SB', pf: 'R2' },
              { pos: 'BB', pf: 'R2-F' },
            ],
            vs3Bet: [{ pos: 'BTN', pf: 'R2-F-R3' }],
          }
        : cohort === 'mtt_8max'
          ? {
              gametype: 'Mtt8mClassic_Ante40',
              depth: '40',
              srpLine: 'F-F-F-F-F-R2.1-F-C',
              firstIn: [
                { pos: 'UTG', pf: '' },
                { pos: 'MP', pf: 'F' },
                { pos: 'LJ', pf: 'F-F' },
                { pos: 'HJ', pf: 'F-F-F' },
                { pos: 'CO', pf: 'F-F-F-F' },
                { pos: 'BTN', pf: 'F-F-F-F-F' },
              ],
              vsOpen: [
                { pos: 'SB', pf: 'F-F-F-F-F-R2.1' },
                { pos: 'BB', pf: 'F-F-F-F-F-R2.1-F' },
              ],
              vs3Bet: [{ pos: 'BTN', pf: 'F-F-F-F-F-R2.1-F-R8.5' }],
            }
          : {
              gametype: 'Cash6mGeneral_6mNL50R50',
              depth: '100',
              srpLine: 'F-F-F-R2.5-F-C',
              firstIn: [
                { pos: 'UTG', pf: '' },
                { pos: 'HJ', pf: 'F' },
                { pos: 'CO', pf: 'F-F' },
                { pos: 'BTN', pf: 'F-F-F' },
              ],
              vsOpen: [
                { pos: 'SB', pf: 'F-F-F-R2.5' },
                { pos: 'BB', pf: 'F-F-F-R2.5-F' },
              ],
              vs3Bet: [{ pos: 'BTN', pf: 'F-F-F-R2.5-F-R10.5' }],
            }

  const getPreflop = (pf: string) =>
    gto.getSpotSolution({
      gametype: cfg.gametype,
      depth: cfg.depth,
      preflopActions: pf,
      historySpot: pf ? pf.split('-').length : 0,
    })

  const rfi = new Map<string, number>()
  const limp = new Map<string, number>()
  for (const item of cfg.firstIn) {
    const spot = getPreflop(item.pf)
    if (!spot?.actions.length) continue
    rfi.set(item.pos, sumActionPct(spot, isAggressive))
    limp.set(item.pos, sumActionPct(spot, (kind) => kind === 'call'))
  }
  const firstInPositions = Object.keys(base.RFI!.byPosGto).filter((pos) => pos !== 'BB')
  setLibraryPositions('RFI', rfi, firstInPositions.every((pos) => rfi.has(pos)))
  // First-in limp spots can provide position references, but not the cohort-wide
  // frequency of limping behind other limpers.
  setLibraryPositions('LIMP', limp)

  for (const [stat, scenarios] of [['THREE_BET', cfg.vsOpen], ['FOUR_BET', cfg.vs3Bet]] as const) {
    const values = new Map<string, number>()
    for (const { pos, pf } of scenarios) {
      const spot = getPreflop(pf)
      if (spot?.actions.length) values.set(pos, sumActionPct(spot, isAggressive))
    }
    setLibraryPositions(stat, values)
  }

  // Each configured line is a BTN open and BB call. The first flop action
  // belongs to the caller, so only the solution after BB checks is a BTN c-bet.
  const boards = gto.listBoardUsage(cfg.gametype, cfg.depth, cfg.srpLine)
  const cbetValues: number[] = []
  for (const { flop } of boards) {
    const spot = gto.getSpotSolution({
      gametype: cfg.gametype,
      depth: cfg.depth,
      preflopActions: cfg.srpLine,
      flopActions: 'X',
      board: flop,
      historySpot: 1,
    })
    if (spot?.actions.length) cbetValues.push(sumActionPct(spot, isAggressive))
  }
  if (cbetValues.length) {
    const total = cbetValues.reduce((sum, value) => sum + value, 0)
    setLibraryPositions('FLOP_CBET', new Map([['BTN', Number((total / cbetValues.length).toFixed(1))]]))
  }
  return out
}

export class DrizzleHandAnalysisRepository implements IHandAnalysisRepository {
  private readonly solvedCohortCache = new Map<BenchmarkCohort, Record<string, CohortBenchmarkSpec>>()

  constructor(
    private readonly db: WorkbenchDb,
    private readonly gtoRepo?: IGtoLibraryRepository,
  ) {}

  createBatch(
    userId: string,
    input: Omit<AnalysisBatchRecord, 'id' | 'userId' | 'createdAt'>,
  ): AnalysisBatchRecord {
    const id = crypto.randomUUID()
    const createdAt = Date.now()
    this.db
      .insert(analysisBatches)
      .values({
        id,
        userId,
        source: input.source,
        filename: input.filename,
        handCount: input.handCount,
        gradedCount: input.gradedCount,
        avgGtoScore: input.avgGtoScore,
        netWonBb: input.netWonBb,
        allInEvBb: input.allInEvBb,
        status: input.status,
        createdAt,
      })
      .run()
    return { ...input, id, userId, createdAt }
  }

  listBatches(userId: string, opts?: { limit?: number; offset?: number }): AnalysisBatchRecord[] {
    const batches = this.db
      .select()
      .from(analysisBatches)
      .where(eq(analysisBatches.userId, userId))
      .orderBy(desc(analysisBatches.createdAt))
      .limit(opts?.limit ?? 100)
      .offset(opts?.offset ?? 0)
      .all()
      .map(mapBatch)
    const numericIds = batches.filter((batch) => batch.allInEvBb !== null).map((batch) => batch.id)
    if (!numericIds.length) return batches

    // Older replays can lack the availability flag used by the SQL migration.
    const h = handHistories
    const legacyHands = this.db
      .select({ batchId: h.batchId, allInEvBb: h.allInEvBb, replayJson: h.replayJson, hero: h.heroNickname, raw: h.rawText })
      .from(h)
      .where(and(eq(h.userId, userId), inArray(h.batchId, numericIds),
        sql`${h.replayJson} like '%"allIn"%' and ${h.replayJson} not like '%"allInEvUnavailable"%'`))
      .all()
    const unknownIds = new Set(legacyHands
      .filter((hand) => readStoredAllInEv(hand.allInEvBb, hand.replayJson, hand.hero, hand.raw) === null)
      .map((hand) => hand.batchId))
    return batches.map((batch) => unknownIds.has(batch.id) ? { ...batch, allInEvBb: null } : batch)
  }

  deleteBatch(userId: string, batchId: string): boolean {
    const deleted = this.db
      .delete(analysisBatches)
      .where(and(eq(analysisBatches.id, batchId), eq(analysisBatches.userId, userId)))
      .returning({ id: analysisBatches.id })
      .all()
    return deleted.length > 0
  }

  private findExistingExternalHandKeys(
    userId: string,
    keys: HandImportKey[],
  ): Set<string> {
    const ids = [...new Set(keys.flatMap(({ externalHandId }) => externalHandId ? [externalHandId] : []))]
    const existing = new Set<string>()
    if (ids.length === 0) return existing
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200)
      const rows = this.db
        .select({ site: handHistories.site, externalHandId: handHistories.externalHandId })
        .from(handHistories)
        .where(and(eq(handHistories.userId, userId), inArray(handHistories.externalHandId, chunk)))
        .all()
      for (const r of rows) {
        if (r.externalHandId) existing.add(`${r.site}::${r.externalHandId}`)
      }
    }
    return existing
  }

  planHandImport<T extends HandImportKey>(userId: string, hands: T[], now = Date.now()): HandImportPlan<T> {
    const seen = this.findExistingExternalHandKeys(userId, hands)
    const uniqueHands = hands.filter((hand) => {
      if (!hand.externalHandId) return true
      const key = `${hand.site}::${hand.externalHandId}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    const duplicateCount = hands.length - uniqueHands.length
    if (!uniqueHands.length) return { status: 'duplicate', duplicateCount }

    const quota = this.getMonthlyQuota(userId, now)
    if (quota.usedHands + uniqueHands.length > quota.limitHands) {
      return { status: 'over_quota', quota: this.getQuotaUsage(userId, now), handCount: uniqueHands.length }
    }
    return { status: 'ready', hands: uniqueHands, duplicateCount }
  }

  importHands(userId: string, source: string, filename: string, hands: HandHistoryDraft[]): HandHistoryImport {
    return this.db.transaction(() => {
      const now = Date.now()
      const plan = this.planHandImport(userId, hands, now)
      if (plan.status !== 'ready') return plan
      const { hands: uniqueHands, duplicateCount } = plan

      const solvedHands = uniqueHands.filter((hand) => hand.status === 'solved')
      const gradedCount = solvedHands.length
      const avgGtoScore = gradedCount
        ? Number((solvedHands.reduce((sum, hand) => sum + hand.gtoScore, 0) / gradedCount).toFixed(1))
        : 0
      const netWonBb = Number(uniqueHands.reduce((sum, hand) => sum + hand.winLossBb, 0).toFixed(2))
      const allInEvBb = roundKnownEv(uniqueHands.reduce<number | null>(
        (sum, hand) => addKnownEv(sum, hand.allInEvBb), 0,
      ))
      const batch = this.createBatch(userId, {
        source, filename, handCount: uniqueHands.length, gradedCount, avgGtoScore, netWonBb, allInEvBb,
        status: 'completed',
      })
      return { status: 'imported', batch, hands: this.insertHands(userId, batch.id, uniqueHands, now), duplicateCount }
    }, { behavior: 'immediate' })
  }

  insertHands(
    userId: string,
    batchId: string,
    hands: HandHistoryDraft[],
    now = Date.now(),
  ): HandHistoryRecord[] {
    const rowsToInsert: Array<typeof handHistories.$inferInsert> = hands.map((h) => ({
      id: crypto.randomUUID(),
      userId,
      batchId,
      externalHandId: h.externalHandId ?? '',
      site: h.site,
      format: h.format,
      playersCount: h.playersCount,
      stakes: h.stakes,
      rake: h.rake,
      heroNickname: h.heroNickname,
      heroPos: h.heroPos,
      villainPos: h.villainPos,
      relPos: h.relPos,
      holeCards: h.holeCards,
      handClass: h.handClass,
      board: h.board,
      streetReached: h.streetReached,
      potType: h.potType,
      heroPreflopAction: h.heroPreflopAction,
      aggression: h.aggression,
      effStackBb: h.effStackBb,
      potBb: h.potBb,
      winLossBb: h.winLossBb,
      // The legacy SQLite column is required. Replay metadata preserves the unavailable value.
      allInEvBb: h.allInEvBb ?? h.winLossBb,
      wonWithSdBb: h.wonWithSdBb,
      wonWithoutSdBb: h.wonWithoutSdBb,
      evLossBb: h.evLossBb,
      evLossPct: h.evLossPct,
      gtoResult: h.gtoResult,
      gtoScore: h.gtoScore,
      freqDiffPct: h.freqDiffPct,
      status: h.status,
      actionsJson: h.actionsJson,
      replayJson: h.allInEvBb === null ? markAllInEvUnavailable(h.replayJson) : h.replayJson,
      rawText: h.rawText,
      tag: h.tag,
      tagColor: h.tagColor,
      note: h.note,
      playedAt: h.playedAt,
      createdAt: now,
    }))

    if (rowsToInsert.length) {
      // Chunk inserts for SQLite parameter limits
      for (let i = 0; i < rowsToInsert.length; i += 20) {
        this.db.insert(handHistories).values(rowsToInsert.slice(i, i + 20)).run()
      }
      // Persist monthly quota ledger entry (independent of batch deletion)
      this.db
        .insert(quotaUsageLogs)
        .values({
          id: crypto.randomUUID(),
          userId,
          monthKey: currentMonthKey(now),
          handsCount: rowsToInsert.length,
          batchId,
          createdAt: now,
        })
        .run()
    }

    return rowsToInsert.map((r, index) => ({
      id: r.id,
      userId: r.userId,
      batchId: r.batchId,
      externalHandId: r.externalHandId ?? '',
      site: r.site,
      format: r.format,
      playersCount: r.playersCount,
      stakes: r.stakes,
      rake: r.rake,
      heroNickname: r.heroNickname,
      heroPos: r.heroPos,
      villainPos: r.villainPos,
      relPos: r.relPos as HandHistoryRecord['relPos'],
      holeCards: r.holeCards,
      handClass: r.handClass,
      board: r.board,
      streetReached: r.streetReached as HandHistoryRecord['streetReached'],
      potType: r.potType as HandHistoryRecord['potType'],
      heroPreflopAction: r.heroPreflopAction,
      aggression: r.aggression as HandHistoryRecord['aggression'],
      effStackBb: r.effStackBb,
      potBb: r.potBb,
      winLossBb: r.winLossBb,
      allInEvBb: hands[index]!.allInEvBb,
      wonWithSdBb: r.wonWithSdBb,
      wonWithoutSdBb: r.wonWithoutSdBb,
      evLossBb: r.evLossBb,
      evLossPct: r.evLossPct,
      gtoResult: r.gtoResult as HandHistoryRecord['gtoResult'],
      gtoScore: r.gtoScore,
      freqDiffPct: r.freqDiffPct,
      status: r.status as HandHistoryRecord['status'],
      actionsJson: r.actionsJson,
      replayJson: r.replayJson,
      rawText: r.rawText,
      tag: r.tag ?? '',
      tagColor: r.tagColor ?? '',
      note: r.note ?? '',
      playedAt: r.playedAt,
      createdAt: r.createdAt,
    }))
  }

  listProfileIdentities(userId: string, scope: HandHistoryFilter) {
    const { site, heroNickname, replayJson } = handHistories
    const count = sql<number>`count(*)`
    return this.db.select({ site, nickname: heroNickname, count })
      .from(handHistories)
      .where(and(...buildHandConditions(userId, scope), sql`${heroNickname} <> '' AND ${replayJson} <> '{}'`))
      .groupBy(site, heroNickname)
      .orderBy(desc(count), asc(site), asc(heroNickname))
      .all()
  }

  listProfileHands(userId: string, scope: HandHistoryFilter, site: string, nickname: string, limit: number) {
    const h = handHistories
    const where = and(...buildHandConditions(userId, scope), eq(h.site, site), eq(h.heroNickname, nickname))
    const matched = this.db.select({ count: sql<number>`count(*)` }).from(h).where(where).get()?.count ?? 0
    const rows: ProfileHand[] = this.db.select({
      id: h.id,
      playedAt: h.playedAt,
      site: h.site,
      format: h.format,
      heroNickname: h.heroNickname,
      heroPos: h.heroPos,
      playersCount: h.playersCount,
      stakes: h.stakes,
      holeCards: h.holeCards,
      board: h.board,
      replayJson: h.replayJson,
    }).from(h).where(where).orderBy(desc(h.playedAt), desc(h.id)).limit(limit).all()
    return { rows, matched }
  }

  private queryMatchingHands(userId: string, filter?: HandHistoryFilter): HandHistoryRecord[] {
    const rows = this.db
      .select()
      .from(handHistories)
      .where(and(...buildHandConditions(userId, filter)))
      .orderBy(...handOrder(filter))
      .all()
    const matchesText = handTextFilter(filter)
    return (matchesText ? rows.filter(matchesText) : rows).map(mapHand)
  }

  listHands(
    userId: string,
    filter?: HandHistoryFilter,
  ): { rows: HandHistoryRecord[]; total: number; summary: { avgEvLossBb: number; netWonBb: number } } {
    return this.db.transaction((tx) => {
      const h = handHistories
      const limit = filter?.limit ?? 100
      const offset = filter?.offset ?? 0
      const where = and(...buildHandConditions(userId, filter))
      const order = handOrder(filter)
      const matchesText = handTextFilter(filter)

      let pageWhere = where
      let pageOffset = offset
      let totals: { total: number; avgEvLossBb: number; netWonBb: number }
      if (matchesText) {
        const matched = tx.select({
          ...handTextColumns, id: h.id, status: h.status, evLossBb: h.evLossBb, winLossBb: h.winLossBb,
        }).from(h).where(where).orderBy(...order).all().filter(matchesText)
        const solved = matched.filter((hand) => hand.status === 'solved')
        totals = {
          total: matched.length,
          avgEvLossBb: solved.length ? solved.reduce((sum, hand) => sum + hand.evLossBb, 0) / solved.length : 0,
          netWonBb: matched.reduce((sum, hand) => sum + hand.winLossBb, 0),
        }
        const pageIds = matched.slice(offset, offset + limit).map((hand) => hand.id)
        pageWhere = and(eq(h.userId, userId), inArray(h.id, pageIds))
        pageOffset = 0
      } else {
        totals = tx.select({
          total: sql<number>`count(*)`,
          avgEvLossBb: sql<number>`coalesce(avg(case when ${h.status} = 'solved' then ${h.evLossBb} end), 0)`,
          netWonBb: sql<number>`coalesce(sum(${h.winLossBb}), 0)`,
        }).from(h).where(where).get()!
      }
      return {
        rows: tx.select().from(h).where(pageWhere).orderBy(...order).limit(limit).offset(pageOffset).all().map(mapHand),
        total: totals.total,
        summary: { avgEvLossBb: Number(totals.avgEvLossBb.toFixed(2)), netWonBb: Number(totals.netWonBb.toFixed(2)) },
      }
    })
  }

  listHandExportIds(userId: string, filter: HandHistoryFilter): string[] {
    const h = handHistories
    const where = and(...buildHandConditions(userId, filter))
    const order = handOrder(filter)
    const matchesText = handTextFilter(filter)
    if (matchesText) {
      return this.db.select({ id: h.id, ...handTextColumns }).from(h)
        .where(where).orderBy(...order).all().filter(matchesText).map(({ id }) => id)
    }
    return this.db.select({ id: h.id }).from(h).where(where).orderBy(...order).all().map(({ id }) => id)
  }

  listHandsById(userId: string, ids: string[]): HandHistoryRecord[] {
    return this.db.select().from(handHistories)
      .where(and(eq(handHistories.userId, userId), inArray(handHistories.id, ids))).all().map(mapHand)
  }

  getHand(userId: string, handId: string): HandHistoryRecord | null {
    const row = this.db
      .select()
      .from(handHistories)
      .where(and(eq(handHistories.userId, userId), eq(handHistories.id, handId)))
      .get()
    return row ? mapHand(row) : null
  }

  updateHandNoteTag(
    userId: string,
    handId: string,
    patch: { note?: string; tag?: string; tagColor?: string },
  ): HandHistoryRecord | null {
    const current = this.getHand(userId, handId)
    if (!current) return null
    const updateFields: Partial<typeof handHistories.$inferInsert> = {}
    if (patch.note !== undefined) updateFields.note = patch.note
    if (patch.tag !== undefined) updateFields.tag = patch.tag
    if (patch.tagColor !== undefined) updateFields.tagColor = patch.tagColor
    if (Object.keys(updateFields).length === 0) return current
    this.db
      .update(handHistories)
      .set(updateFields)
      .where(and(eq(handHistories.id, handId), eq(handHistories.userId, userId)))
      .run()
    return this.getHand(userId, handId)
  }

  updateHandGrade(
    userId: string,
    handId: string,
    patch: {
      gtoScore: number
      evLossBb: number
      evLossPct: number
      freqDiffPct: number
      gtoResult: HandHistoryRecord['gtoResult']
      status: HandHistoryRecord['status']
      grading?: Record<string, unknown>
    },
  ): HandHistoryRecord | null {
    return this.db.transaction((tx) => {
      const h = handHistories
      const handScope = and(eq(h.id, handId), eq(h.userId, userId))
      const current = tx.select({ replayJson: h.replayJson, batchId: h.batchId }).from(h).where(handScope).get()
      if (!current) return null
      let nextReplayJson = current.replayJson
      if (patch.grading) {
        try {
          const parsed = JSON.parse(current.replayJson)
          nextReplayJson = JSON.stringify({ ...parsed, grading: patch.grading })
        } catch {
          nextReplayJson = JSON.stringify({ grading: patch.grading })
        }
      }
      const updated = tx.update(h).set({
        gtoScore: patch.gtoScore, evLossBb: patch.evLossBb, evLossPct: patch.evLossPct,
        freqDiffPct: patch.freqDiffPct, gtoResult: patch.gtoResult, status: patch.status, replayJson: nextReplayJson,
      }).where(handScope).returning().get()
      if (!updated) return null

      const totals = tx.select({
        gradedCount: sql<number>`count(*)`,
        avgGtoScore: sql<number>`coalesce(avg(${h.gtoScore}), 0)`,
      }).from(h).where(and(eq(h.userId, userId), eq(h.batchId, current.batchId), eq(h.status, 'solved'))).get()!
      tx.update(analysisBatches)
        .set({ gradedCount: totals.gradedCount, avgGtoScore: Number(totals.avgGtoScore.toFixed(1)) })
        .where(and(eq(analysisBatches.id, current.batchId), eq(analysisBatches.userId, userId)))
        .run()

      return mapHand(updated)
    }, { behavior: 'immediate' })
  }

  getHandsResults(userId: string, filter?: HandHistoryFilter): HandResultsSummary {
    const rows = this.queryMatchingHands(userId, { ...filter, sortBy: 'playedAt', sortDir: 'asc' })
    let netWonBb = 0
    let allInEvBb: number | null = 0
    let wonWithSdBb = 0
    let wonWithoutSdBb = 0
    const series: HandResultsSummary['series'] = []
    const matrix: HandResultsSummary['matrix'] = {}

    rows.forEach((r, i) => {
      netWonBb += r.winLossBb
      allInEvBb = addKnownEv(allInEvBb, r.allInEvBb)
      wonWithSdBb += r.wonWithSdBb
      wonWithoutSdBb += r.wonWithoutSdBb
      series.push({
        index: i + 1,
        handId: r.id,
        cumWonBb: Number(netWonBb.toFixed(2)),
        cumEvBb: roundKnownEv(allInEvBb),
        cumSdBb: Number(wonWithSdBb.toFixed(2)),
        cumNoSdBb: Number(wonWithoutSdBb.toFixed(2)),
      })
      if (r.handClass) {
        const existing = matrix[r.handClass] ?? { hand: r.handClass, count: 0, winLossBb: 0, evBb: 0 }
        existing.count += 1
        existing.winLossBb = Number((existing.winLossBb + r.winLossBb).toFixed(2))
        existing.evBb = roundKnownEv(addKnownEv(existing.evBb, r.allInEvBb))
        matrix[r.handClass] = existing
      }
    })

    const posKeys = resolvePositionKeys(rows)
    const byPosition = posKeys.map((pos) => {
      const subset = rows.filter((r) => r.heroPos === pos)
      const solvedSubset = subset.filter((r) => r.status === 'solved')
      const net = Number(subset.reduce((s, r) => s + r.winLossBb, 0).toFixed(2))
      const ev = roundKnownEv(subset.reduce<number | null>((sum, r) => addKnownEv(sum, r.allInEvBb), 0))
      const gto = solvedSubset.length
        ? Number((solvedSubset.reduce((s, r) => s + r.gtoScore, 0) / solvedSubset.length).toFixed(1))
        : null
      return { pos, hands: subset.length, net, ev, gto }
    })

    const solvedRows = rows.filter((r) => r.status === 'solved')
    const avgEvLossBb = solvedRows.length
      ? Number((solvedRows.reduce((s, r) => s + r.evLossBb, 0) / solvedRows.length).toFixed(2))
      : 0

    return {
      handsCount: rows.length,
      netWonBb: Number(netWonBb.toFixed(2)),
      allInEvBb: roundKnownEv(allInEvBb),
      wonWithSdBb: Number(wonWithSdBb.toFixed(2)),
      wonWithoutSdBb: Number(wonWithoutSdBb.toFixed(2)),
      avgEvLossBb,
      series,
      matrix,
      recentHands: rows.toReversed().slice(0, 100),
      byPosition,
    }
  }

  getHandsStats(userId: string, filter?: HandHistoryFilter): HandStatsSummary {
    const rows = this.queryMatchingHands(userId, filter)
    const count = rows.length
    const solved = rows.filter((r) => r.status === 'solved')
    const solvedCount = solved.length

    let totalMoves = 0
    const streetBuckets: Record<'preflop' | 'flop' | 'turn' | 'river', { rows: HandHistoryRecord[]; moves: number }> = {
      preflop: { rows: [], moves: 0 },
      flop: { rows: [], moves: 0 },
      turn: { rows: [], moves: 0 },
      river: { rows: [], moves: 0 },
    }
    for (const r of rows) {
      const perStreet = extractHeroStreetMoves(r)
      const gradedStreet = parseGradingStreet(r)
      for (const st of ['preflop', 'flop', 'turn', 'river'] as const) {
        if (perStreet[st] > 0) {
          streetBuckets[st].moves += perStreet[st]
          totalMoves += perStreet[st]
          // Attribute hand GTO grade only to the street that was actually graded (or all acted streets when unknown)
          if (!gradedStreet || gradedStreet === st) {
            streetBuckets[st].rows.push(r)
          }
        }
      }
    }

    const totalEvLoss = solved.reduce((s, r) => s + r.evLossBb, 0)
    const totalEvLossPct = solved.reduce((s, r) => s + r.evLossPct, 0)
    const totalScore = solved.reduce((s, r) => s + r.gtoScore, 0)
    const totalFreqDiff = solved.reduce((s, r) => s + r.freqDiffPct, 0)
    const mistakes = solved.filter((r) => r.gtoResult === 'mistake' || r.gtoResult === 'blunder')

    const groupBy = (keys: string[], getter: (r: HandHistoryRecord) => string): HandStatsBreakdownRow[] =>
      keys.map((k) => summarizeGroup(k, k, rows.filter((r) => getter(r) === k)))

    const posKeys = resolvePositionKeys(rows)
    const potKeys = ['RFI', 'SRP', '3-Bet', '4-Bet', '5-Bet', 'Limp', 'Iso', 'Squeeze']
    if (rows.some((r) => r.potType === 'Walk')) potKeys.push('Walk')
    const aggKeys = ['Raiser', 'Caller', 'Blind']
    if (rows.some((r) => r.aggression === 'None')) aggKeys.push('None')

    return {
      handsCount: count,
      movesCount: totalMoves,
      gtoScorePct: solvedCount ? Number((totalScore / solvedCount).toFixed(1)) : null,
      avgEvLossPer100HandsBb: solvedCount ? Number(((totalEvLoss / solvedCount) * 100).toFixed(2)) : null,
      avgEvLossPotPct: solvedCount ? Number((totalEvLossPct / solvedCount).toFixed(2)) : null,
      evLossPer100MistakesBb: mistakes.length
        ? Number(((mistakes.reduce((s, r) => s + r.evLossBb, 0) / mistakes.length) * 100).toFixed(2))
        : null,
      freqDiffPct: solvedCount ? Number((totalFreqDiff / solvedCount).toFixed(2)) : null,
      byStreet: (['preflop', 'flop', 'turn', 'river'] as const).map((st) =>
        summarizeGroup(st, st, streetBuckets[st].rows, streetBuckets[st].moves),
      ),
      byPreflopAction: groupBy(potKeys, (r) => r.potType),
      byPosition: groupBy(posKeys, (r) => r.heroPos),
      byAggression: groupBy(aggKeys, (r) => r.aggression),
    }
  }

  getGtoReports(
    userId: string,
    opts?: {
      variant?: string
      format?: string
      players?: number
      street?: string
      diff?: string
      filter?: HandHistoryFilter
    },
  ): GtoReportMetricRow[] {
    const filter: HandHistoryFilter = { ...(opts?.filter ?? {}) }
    if (opts?.format) {
      filter.formats = [opts.format]
      // Explicit format dropdown overrides broad formatGroup if conflicting
      if (filter.formatGroup === 'CASH' || filter.formatGroup === 'TOURNAMENT') {
        delete filter.formatGroup
      }
    }
    if (opts?.players != null && Number.isFinite(opts.players) && opts.players > 0) {
      filter.playersCounts = [opts.players]
    }
    const matching = this.queryMatchingHands(userId, filter)
      .map((row) => ({ row, variant: getHandVariant(row) }))
      .filter(({ variant }) => !opts?.variant || variant === opts.variant ||
        (opts.variant === 'plo' && (variant === 'plo4' || variant === 'plo5')))
    const evaluated = matching.map(({ row }) => ({ row, flags: evaluateHandReportMetrics(row) }))
    const cohort = resolveBenchmarkCohort(matching, filter, opts?.variant)
    const rawBenchmarkLabel = cohort
      ? BENCHMARK_COHORT_LABELS[cohort]
      : '当前玩法、赛制或人数没有可比的 GTO 基准'
    let cohortTable: Record<string, CohortBenchmarkSpec> | null = null
    if (cohort) {
      let cached = this.solvedCohortCache.get(cohort)
      if (!cached) {
        cached = deriveSolvedCohortBenchmarks(this.gtoRepo, cohort)
        this.solvedCohortCache.set(cohort, cached)
      }
      cohortTable = cached
    }
    const positions =
      cohort === 'hu_2max'
        ? ['BTN', 'BB']
        : cohort === 'spins_3max'
          ? ['BTN', 'SB', 'BB']
          : resolvePositionKeys(matching.map(({ row }) => row))

    const byHeroPosition = Map.groupBy(evaluated, ({ row }) => row.heroPos)
    let metrics: GtoReportMetricRow[] = GTO_STAT_DEFS.map((m) => {
      const spec = cohortTable?.[m.statKey] ?? null
      const computeAggregate = (subset: typeof evaluated): { heroPct: number; sampleCount: number } => {
        if (m.statKey === 'VPIP_TO_PFR') {
          let vpipHits = 0
          let pfrHits = 0
          for (const item of subset) {
            if (item.flags.VPIP?.hit) vpipHits++
            if (item.flags.PFR?.hit) pfrHits++
          }
          const clampedPfr = Math.min(pfrHits, vpipHits)
          return {
            heroPct: vpipHits > 0 ? Number(((clampedPfr / vpipHits) * 100).toFixed(1)) : 0,
            sampleCount: vpipHits,
          }
        }
        let opp = 0
        let hit = 0
        for (const item of subset) {
          const outcome = item.flags[m.statKey]
          if (outcome?.opp) {
            opp++
            if (outcome.hit) hit++
          }
        }
        return {
          heroPct: opp > 0 ? Number(((hit / opp) * 100).toFixed(1)) : 0,
          sampleCount: opp,
        }
      }

      const overall = computeAggregate(evaluated)
      const byPosition = positions.map((pos) => {
        const posSubset = byHeroPosition.get(pos) ?? []
        const posGto = spec && pos in spec.byPosGto ? spec.byPosGto[pos]! : null
        const agg = computeAggregate(posSubset)
        return {
          pos,
          heroPct: agg.heroPct,
          gtoPct: posGto,
          benchmarkSource: posGto === null ? null : spec?.libraryPositions?.has(pos) ? 'library' as const : 'reference' as const,
          diffPct: agg.sampleCount > 0 && posGto !== null ? Number((agg.heroPct - posGto).toFixed(1)) : null,
          sampleCount: agg.sampleCount,
        }
      })

      const comparable = byPosition.filter((position) => position.sampleCount > 0 && position.gtoPct !== null)
      const covered = comparable.reduce((sum, position) => sum + position.sampleCount, 0)
      const gtoPct = overall.sampleCount === 0
        ? spec?.gtoPct ?? null
        : covered === overall.sampleCount
          ? Number((comparable.reduce((sum, position) => sum + position.gtoPct! * position.sampleCount, 0) / covered).toFixed(1))
          : null
      const libraryCount = comparable.filter((position) => position.benchmarkSource === 'library').length
      const sourceLabel = overall.sampleCount === 0
        ? (spec?.libraryOverall ? '预计算 GTO 库实算' : '理论参考基准')
        : libraryCount === 0 ? '理论参考基准'
          : libraryCount === comparable.length ? '预计算 GTO 库实算'
            : '预计算 GTO 库与理论参考混合'
      const benchmarkLabel = gtoPct !== null
        ? `${rawBenchmarkLabel}（${sourceLabel}）`
        : cohort ? `${rawBenchmarkLabel}（当前机会缺少可比基准）` : rawBenchmarkLabel
      return {
        statKey: m.statKey,
        label: m.label,
        street: m.street,
        heroPct: overall.heroPct,
        gtoPct,
        diffPct: overall.sampleCount > 0 && gtoPct !== null ? Number((overall.heroPct - gtoPct).toFixed(1)) : null,
        benchmarkLabel,
        sampleCount: overall.sampleCount,
        byPosition,
        definition: m.definition,
        proTip: m.proTip,
        articleTitle: m.articleTitle,
        articleUrl: m.articleUrl,
      }
    })

    if (opts?.street && opts.street !== 'all') {
      metrics = metrics.filter((m) => m.street === opts.street)
    }
    if (opts?.diff === 'higher') metrics = metrics.filter((m) => m.sampleCount > 0 && m.diffPct !== null && m.diffPct > 0)
    else if (opts?.diff === 'lower') metrics = metrics.filter((m) => m.sampleCount > 0 && m.diffPct !== null && m.diffPct < 0)
    return metrics
  }

  private getMonthlyQuota(userId: string, now: number) {
    const user = this.db.select({ limit: users.monthlyHandLimit }).from(users).where(eq(users.id, userId)).get()
    const monthLog = this.db
      .select({ total: sql<number>`coalesce(sum(${quotaUsageLogs.handsCount}), 0)` })
      .from(quotaUsageLogs)
      .where(and(eq(quotaUsageLogs.userId, userId), eq(quotaUsageLogs.monthKey, currentMonthKey(now))))
      .get()
    return { usedHands: monthLog?.total ?? 0, limitHands: user?.limit ?? 100000 }
  }

  getQuotaSummary(userId: string, now = Date.now()) {
    const h = handHistories
    const counts = this.db.select({
      totalHands: sql<number>`count(*)`,
      correctMoves: sql<number>`count(case when ${h.gtoResult} in ('best', 'correct') then 1 end)`,
      mistakeMoves: sql<number>`count(case when ${h.gtoResult} in ('mistake', 'blunder') then 1 end)`,
    }).from(h).where(eq(h.userId, userId)).get()!
    return { ...this.getMonthlyQuota(userId, now), ...counts }
  }

  getQuotaUsage(userId: string, now = Date.now()) {
    const h = handHistories
    const rows = this.db.select({
      heroNickname: h.heroNickname, replayJson: h.replayJson, streetReached: h.streetReached,
    }).from(h).where(eq(h.userId, userId)).all()
    let totalMoves = 0
    for (const row of rows) {
      const moves = extractHeroStreetMoves(row)
      totalMoves += moves.preflop + moves.flop + moves.turn + moves.river
    }
    return { ...this.getQuotaSummary(userId, now), totalMoves }
  }

  listSavedFilters(userId: string, scope: 'analyze' | 'practice'): SavedFilterRecord[] {
    return this.db
      .select()
      .from(savedFilters)
      .where(and(eq(savedFilters.userId, userId), eq(savedFilters.scope, scope)))
      .orderBy(desc(savedFilters.createdAt))
      .all()
      .map((r) => ({
        id: r.id,
        userId: r.userId,
        scope: r.scope as SavedFilterRecord['scope'],
        name: r.name,
        filterJson: r.filterJson,
        createdAt: r.createdAt,
      }))
  }

  createSavedFilter(
    userId: string,
    scope: 'analyze' | 'practice',
    name: string,
    filterJson: string,
  ): SavedFilterRecord {
    const id = crypto.randomUUID()
    const createdAt = Date.now()
    this.db
      .insert(savedFilters)
      .values({ id, userId, scope, name, filterJson, createdAt })
      .run()
    return { id, userId, scope, name, filterJson, createdAt }
  }

  deleteSavedFilter(userId: string, id: string): boolean {
    const deleted = this.db
      .delete(savedFilters)
      .where(and(eq(savedFilters.id, id), eq(savedFilters.userId, userId)))
      .returning({ id: savedFilters.id })
      .all()
    return deleted.length > 0
  }
}
