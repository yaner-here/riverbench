import { and, asc, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm'

import type {
  AnalysisBatchRecord,
  GtoReportMetricRow,
  GtoReportOptions,
  HandHistoryFilter,
  HandHistoryRecord,
  HandResultsSummary,
  HandStatsSummary,
  SavedFilterRecord,
} from '../../public/hand-history-types.ts'
import type {
  HandHistoryDraft,
  HandHistoryImport,
  HandImportKey,
  HandImportPlan,
  IGtoLibraryRepository,
  ProfileHand,
  IHandAnalysisRepository,
} from '../interfaces.ts'
import { createGtoReportBuilder, extractHeroStreetMoves, summarizeHandResults, summarizeHandStats } from '../../analysis-reports.ts'
import { addKnownEv, markAllInEvUnavailable, readStoredAllInEv, roundKnownEv } from '../../hand-all-in-ev.ts'
import type { WorkbenchDb } from './connection.ts'
import { numericId, recordId, requireUserId, resolveUserId } from './integer-id.ts'
import { analysisBatches, handHistories, quotaUsageLogs, savedFilters, users } from './schema.ts'

function currentMonthKey(ts = Date.now()): string {
  const d = new Date(ts)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

function mapBatch(r: typeof analysisBatches.$inferSelect): AnalysisBatchRecord {
  return {
    id: String(r.id),
    userId: String(r.userId),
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

function mapHand(
  r: typeof handHistories.$inferSelect,
  allInEvBb = readStoredAllInEv(r.allInEvBb, r.replayJson, r.heroNickname, r.rawText),
): HandHistoryRecord {
  return {
    id: String(r.id),
    userId: String(r.userId),
    batchId: String(r.batchId),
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
    allInEvBb,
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

function buildHandConditions(db: WorkbenchDb, userId: string, f?: HandHistoryFilter) {
  const ownerId = resolveUserId(db, userId)
  if (ownerId === undefined) return [sql`0`]
  const conds = [eq(handHistories.userId, ownerId)]
  if (!f) return conds

  if (f.batchId) {
    const batch = db.select({ id: analysisBatches.id }).from(analysisBatches)
      .where(and(eq(analysisBatches.userId, ownerId), recordId(analysisBatches.id, analysisBatches.legacyId, f.batchId)))
    conds.push(inArray(handHistories.batchId, batch))
  }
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

export class DrizzleHandAnalysisRepository implements IHandAnalysisRepository {
  private readonly buildGtoReports: ReturnType<typeof createGtoReportBuilder>

  constructor(
    private readonly db: WorkbenchDb,
    gtoRepo?: IGtoLibraryRepository,
  ) {
    this.buildGtoReports = createGtoReportBuilder(gtoRepo)
  }

  createBatch(
    userId: string,
    input: Omit<AnalysisBatchRecord, 'id' | 'userId' | 'createdAt'>,
  ): AnalysisBatchRecord {
    const row = this.db
      .insert(analysisBatches)
      .values({
        userId: requireUserId(this.db, userId),
        source: input.source,
        filename: input.filename,
        handCount: input.handCount,
        gradedCount: input.gradedCount,
        avgGtoScore: input.avgGtoScore,
        netWonBb: input.netWonBb,
        allInEvBb: input.allInEvBb,
        status: input.status,
        createdAt: Date.now(),
      })
      .returning().get()!
    return mapBatch(row)
  }

  listBatches(userId: string, opts?: { limit?: number; offset?: number }): AnalysisBatchRecord[] {
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined) return []
    const batches = this.db
      .select()
      .from(analysisBatches)
      .where(eq(analysisBatches.userId, ownerId))
      .orderBy(desc(analysisBatches.createdAt))
      .limit(opts?.limit ?? 100)
      .offset(opts?.offset ?? 0)
      .all()
    const evBatchIds = batches.filter((batch) => batch.allInEvBb !== null).map((batch) => batch.id)
    if (!evBatchIds.length) return batches.map(mapBatch)

    // Older replays can lack the availability flag used by the SQL migration.
    const h = handHistories
    const legacyHands = this.db
      .select({ batchId: h.batchId, allInEvBb: h.allInEvBb, replayJson: h.replayJson, hero: h.heroNickname, raw: h.rawText })
      .from(h)
      .where(and(eq(h.userId, ownerId), inArray(h.batchId, evBatchIds),
        sql`${h.replayJson} like '%"allIn"%' and ${h.replayJson} not like '%"allInEvUnavailable"%'`))
      .all()
    const unknownIds = new Set(legacyHands
      .filter((hand) => readStoredAllInEv(hand.allInEvBb, hand.replayJson, hand.hero, hand.raw) === null)
      .map((hand) => hand.batchId))
    return batches.map((batch) => mapBatch(unknownIds.has(batch.id) ? { ...batch, allInEvBb: null } : batch))
  }

  deleteBatch(userId: string, batchId: string): boolean {
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined) return false
    return Boolean(this.db
      .delete(analysisBatches)
      .where(and(recordId(analysisBatches.id, analysisBatches.legacyId, batchId), eq(analysisBatches.userId, ownerId)))
      .returning({ id: analysisBatches.id })
      .get())
  }

  private findExistingExternalHandKeys(
    userId: string,
    keys: HandImportKey[],
  ): Set<string> {
    const ids = [...new Set(keys.flatMap(({ externalHandId }) => externalHandId ? [externalHandId] : []))]
    const existing = new Set<string>()
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined || ids.length === 0) return existing
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200)
      const rows = this.db
        .select({ site: handHistories.site, externalHandId: handHistories.externalHandId })
        .from(handHistories)
        .where(and(eq(handHistories.userId, ownerId), inArray(handHistories.externalHandId, chunk)))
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
    if (!hands.length) return []
    return this.db.transaction((tx) => {
      const ownerId = requireUserId(tx, userId)
      const batch = tx.select({ id: analysisBatches.id }).from(analysisBatches)
        .where(and(eq(analysisBatches.userId, ownerId), recordId(analysisBatches.id, analysisBatches.legacyId, batchId)))
        .get()
      if (!batch) throw new Error('未找到导入批次。')

      const rowsToInsert = hands.map((h): typeof handHistories.$inferInsert => ({
        userId: ownerId,
        batchId: batch.id,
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

      const inserted: HandHistoryRecord[] = []
      // Chunk inserts for SQLite parameter limits. Generated IDs preserve input order.
      for (let i = 0; i < rowsToInsert.length; i += 20) {
        const rows = tx.insert(handHistories).values(rowsToInsert.slice(i, i + 20)).returning().all()
        rows.sort((a, b) => a.id - b.id)
        inserted.push(...rows.map((row, index) => mapHand(row, hands[i + index]!.allInEvBb)))
      }
      // The quota entry survives deletion of the batch and its hands.
      tx.insert(quotaUsageLogs).values({
        userId: ownerId,
        monthKey: currentMonthKey(now),
        handsCount: rowsToInsert.length,
        batchId: batch.id,
        createdAt: now,
      }).run()
      return inserted
    }, { behavior: 'immediate' })
  }

  listProfileIdentities(userId: string, scope: HandHistoryFilter) {
    const { site, heroNickname, replayJson } = handHistories
    const count = sql<number>`count(*)`
    return this.db.select({ site, nickname: heroNickname, count })
      .from(handHistories)
      .where(and(...buildHandConditions(this.db, userId, scope), sql`${heroNickname} <> '' AND ${replayJson} <> '{}'`))
      .groupBy(site, heroNickname)
      .orderBy(desc(count), asc(site), asc(heroNickname))
      .all()
  }

  listProfileHands(userId: string, scope: HandHistoryFilter, site: string, nickname: string, limit: number) {
    const h = handHistories
    const where = and(...buildHandConditions(this.db, userId, scope), eq(h.site, site), eq(h.heroNickname, nickname))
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
      rawText: h.rawText,
      externalHandId: h.externalHandId,
      potType: h.potType,
      winLossBb: h.winLossBb,
    }).from(h).where(where).orderBy(desc(h.playedAt), desc(h.id)).limit(limit).all()
      .map((row) => ({ ...row, id: String(row.id) }))
    return { rows, matched }
  }

  private queryMatchingHands(userId: string, filter?: HandHistoryFilter): HandHistoryRecord[] {
    const rows = this.db
      .select()
      .from(handHistories)
      .where(and(...buildHandConditions(this.db, userId, filter)))
      .orderBy(...handOrder(filter))
      .all()
    const matchesText = handTextFilter(filter)
    return (matchesText ? rows.filter(matchesText) : rows).map((row) => mapHand(row))
  }

  listHands(
    userId: string,
    filter?: HandHistoryFilter,
  ): { rows: HandHistoryRecord[]; total: number; summary: { avgEvLossBb: number; netWonBb: number } } {
    return this.db.transaction((tx) => {
      const h = handHistories
      const limit = filter?.limit ?? 100
      const offset = filter?.offset ?? 0
      const where = and(...buildHandConditions(tx, userId, filter))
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
        pageWhere = and(where, inArray(h.id, pageIds))
        pageOffset = 0
      } else {
        totals = tx.select({
          total: sql<number>`count(*)`,
          avgEvLossBb: sql<number>`coalesce(avg(case when ${h.status} = 'solved' then ${h.evLossBb} end), 0)`,
          netWonBb: sql<number>`coalesce(sum(${h.winLossBb}), 0)`,
        }).from(h).where(where).get()!
      }
      return {
        rows: tx.select().from(h).where(pageWhere).orderBy(...order).limit(limit).offset(pageOffset).all()
          .map((row) => mapHand(row)),
        total: totals.total,
        summary: { avgEvLossBb: Number(totals.avgEvLossBb.toFixed(2)), netWonBb: Number(totals.netWonBb.toFixed(2)) },
      }
    })
  }

  listHandExportIds(userId: string, filter: HandHistoryFilter): string[] {
    const h = handHistories
    const where = and(...buildHandConditions(this.db, userId, filter))
    const order = handOrder(filter)
    const matchesText = handTextFilter(filter)
    if (matchesText) {
      return this.db.select({ id: h.id, ...handTextColumns }).from(h)
        .where(where).orderBy(...order).all().filter(matchesText).map(({ id }) => String(id))
    }
    return this.db.select({ id: h.id }).from(h).where(where).orderBy(...order).all().map(({ id }) => String(id))
  }

  listHandsById(userId: string, ids: string[]): HandHistoryRecord[] {
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined || !ids.length) return []
    const h = handHistories
    const handIds = ids.map(numericId).filter((id) => id !== undefined)
    const owner = eq(h.userId, ownerId)
    const rows = this.db.select().from(h).where(and(owner, inArray(h.id, handIds))).all()
    const byId = new Map(rows.map((row) => [String(row.id), row]))
    const aliases = ids.filter((value) => !byId.has(value))
    if (aliases.length) {
      const legacyRows = this.db.select().from(h).where(and(owner, inArray(h.legacyId, aliases))).all()
      for (const row of legacyRows) byId.set(String(row.id), row)
    }
    return Array.from(byId.values(), (row) => mapHand(row))
  }

  getHand(userId: string, handId: string): HandHistoryRecord | null {
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined) return null
    const row = this.db
      .select()
      .from(handHistories)
      .where(and(eq(handHistories.userId, ownerId), recordId(handHistories.id, handHistories.legacyId, handId)))
      .get()
    return row ? mapHand(row) : null
  }

  updateHandNoteTag(
    userId: string,
    handId: string,
    patch: { note?: string; tag?: string; tagColor?: string },
  ): HandHistoryRecord | null {
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined) return null
    const updateFields: Partial<typeof handHistories.$inferInsert> = {}
    if (patch.note !== undefined) updateFields.note = patch.note
    if (patch.tag !== undefined) updateFields.tag = patch.tag
    if (patch.tagColor !== undefined) updateFields.tagColor = patch.tagColor
    if (Object.keys(updateFields).length === 0) return this.getHand(userId, handId)
    const row = this.db
      .update(handHistories)
      .set(updateFields)
      .where(and(recordId(handHistories.id, handHistories.legacyId, handId), eq(handHistories.userId, ownerId)))
      .returning().get()
    return row ? mapHand(row) : null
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
      const ownerId = resolveUserId(tx, userId)
      if (ownerId === undefined) return null
      const h = handHistories
      const handScope = and(recordId(h.id, h.legacyId, handId), eq(h.userId, ownerId))
      const current = tx.select({ replayJson: h.replayJson, batchId: h.batchId }).from(h).where(handScope).get()
      if (!current) return null
      const nextReplayJson = patch.grading
        ? JSON.stringify({ ...JSON.parse(current.replayJson), grading: patch.grading })
        : current.replayJson
      const updated = tx.update(h).set({
        gtoScore: patch.gtoScore, evLossBb: patch.evLossBb, evLossPct: patch.evLossPct,
        freqDiffPct: patch.freqDiffPct, gtoResult: patch.gtoResult, status: patch.status, replayJson: nextReplayJson,
      }).where(handScope).returning().get()
      if (!updated) return null

      const totals = tx.select({
        gradedCount: sql<number>`count(*)`,
        avgGtoScore: sql<number>`coalesce(avg(${h.gtoScore}), 0)`,
      }).from(h).where(and(eq(h.userId, ownerId), eq(h.batchId, current.batchId), eq(h.status, 'solved'))).get()!
      tx.update(analysisBatches)
        .set({ gradedCount: totals.gradedCount, avgGtoScore: Number(totals.avgGtoScore.toFixed(1)) })
        .where(and(eq(analysisBatches.id, current.batchId), eq(analysisBatches.userId, ownerId)))
        .run()

      return mapHand(updated)
    }, { behavior: 'immediate' })
  }

  getHandsResults(userId: string, filter?: HandHistoryFilter): HandResultsSummary {
    return summarizeHandResults(this.queryMatchingHands(userId, { ...filter, sortBy: 'playedAt', sortDir: 'asc' }))
  }

  getHandsStats(userId: string, filter?: HandHistoryFilter): HandStatsSummary {
    return summarizeHandStats(this.queryMatchingHands(userId, filter))
  }

  getGtoReports(userId: string, opts?: GtoReportOptions): GtoReportMetricRow[] {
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
    return this.buildGtoReports(this.queryMatchingHands(userId, filter), filter, opts)
  }

  private getMonthlyQuota(userId: string, now: number) {
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined) return { usedHands: 0, limitHands: 100000 }
    const user = this.db.select({ limit: users.monthlyHandLimit }).from(users).where(eq(users.id, ownerId)).get()
    const monthLog = this.db
      .select({ total: sql<number>`coalesce(sum(${quotaUsageLogs.handsCount}), 0)` })
      .from(quotaUsageLogs)
      .where(and(eq(quotaUsageLogs.userId, ownerId), eq(quotaUsageLogs.monthKey, currentMonthKey(now))))
      .get()
    return { usedHands: monthLog?.total ?? 0, limitHands: user?.limit ?? 100000 }
  }

  getQuotaSummary(userId: string, now = Date.now()) {
    const h = handHistories
    const ownerId = resolveUserId(this.db, userId)
    const counts = this.db.select({
      totalHands: sql<number>`count(*)`,
      correctMoves: sql<number>`count(case when ${h.gtoResult} in ('best', 'correct') then 1 end)`,
      mistakeMoves: sql<number>`count(case when ${h.gtoResult} in ('mistake', 'blunder') then 1 end)`,
    }).from(h).where(ownerId === undefined ? sql`0` : eq(h.userId, ownerId)).get()!
    return { ...this.getMonthlyQuota(userId, now), ...counts }
  }

  getQuotaUsage(userId: string, now = Date.now()) {
    const h = handHistories
    const ownerId = resolveUserId(this.db, userId)
    const rows = this.db.select({
      heroNickname: h.heroNickname, replayJson: h.replayJson, streetReached: h.streetReached,
    }).from(h).where(ownerId === undefined ? sql`0` : eq(h.userId, ownerId)).all()
    let totalMoves = 0
    for (const row of rows) {
      const moves = extractHeroStreetMoves(row)
      totalMoves += moves.preflop + moves.flop + moves.turn + moves.river
    }
    return { ...this.getQuotaSummary(userId, now), totalMoves }
  }

  listSavedFilters(userId: string, scope: 'analyze' | 'practice'): SavedFilterRecord[] {
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined) return []
    return this.db
      .select()
      .from(savedFilters)
      .where(and(eq(savedFilters.userId, ownerId), eq(savedFilters.scope, scope)))
      .orderBy(desc(savedFilters.createdAt))
      .all()
      .map((r) => ({
        id: String(r.id),
        userId: String(r.userId),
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
    const ownerId = requireUserId(this.db, userId)
    const createdAt = Date.now()
    const { id } = this.db
      .insert(savedFilters)
      .values({ userId: ownerId, scope, name, filterJson, createdAt })
      .returning({ id: savedFilters.id })
      .get()!
    return { id: String(id), userId: String(ownerId), scope, name, filterJson, createdAt }
  }

  deleteSavedFilter(userId: string, id: string): boolean {
    const ownerId = resolveUserId(this.db, userId)
    if (ownerId === undefined) return false
    return Boolean(this.db
      .delete(savedFilters)
      .where(and(recordId(savedFilters.id, savedFilters.legacyId, id), eq(savedFilters.userId, ownerId)))
      .returning({ id: savedFilters.id })
      .get())
  }
}
