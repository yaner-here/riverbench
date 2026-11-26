import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm'

import type {
  AnalysisBatchRecord,
  GtoReportMetricRow,
  HandHistoryFilter,
  HandHistoryRecord,
  HandResultsSummary,
  HandStatsBreakdownRow,
  HandStatsSummary,
  IHandAnalysisRepository,
  SavedFilterRecord,
} from '../interfaces.ts'
import type { WorkbenchDb } from './connection.ts'
import { analysisBatches, handHistories, savedFilters, users } from './schema.ts'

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
    allInEvBb: r.allInEvBb,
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
  if (f.gtoResults?.length) conds.push(inArray(handHistories.gtoResult, f.gtoResults))
  if (f.statuses?.length) conds.push(inArray(handHistories.status, f.statuses))
  if (f.onlySolved) conds.push(eq(handHistories.status, 'solved'))
  if (f.evLossMin != null) conds.push(gte(handHistories.evLossBb, f.evLossMin))
  if (f.evLossMax != null) conds.push(lte(handHistories.evLossBb, f.evLossMax))
  if (f.gtoScoreMin != null) conds.push(gte(handHistories.gtoScore, f.gtoScoreMin))
  if (f.gtoScoreMax != null) conds.push(lte(handHistories.gtoScore, f.gtoScoreMax))
  if (f.winLossMin != null) conds.push(gte(handHistories.winLossBb, f.winLossMin))
  if (f.winLossMax != null) conds.push(lte(handHistories.winLossBb, f.winLossMax))
  if (f.potMin != null) conds.push(gte(handHistories.potBb, f.potMin))
  if (f.potMax != null) conds.push(lte(handHistories.potBb, f.potMax))
  if (f.handClasses?.length) conds.push(inArray(handHistories.handClass, f.handClasses))
  if (f.sites?.length) conds.push(inArray(handHistories.site, f.sites))
  if (f.formats?.length) conds.push(inArray(handHistories.format, f.formats))
  if (f.playersCounts?.length) conds.push(inArray(handHistories.playersCount, f.playersCounts))
  if (f.tagColors?.length) conds.push(inArray(handHistories.tagColor, f.tagColors))
  if (f.nickname) conds.push(eq(handHistories.heroNickname, f.nickname))
  if (f.vpipOnly) {
    conds.push(
      sql`${handHistories.heroPreflopAction} != 'fold_unopened' AND ${handHistories.potType} != 'Walk'`,
    )
  }
  return conds
}

function summarizeGroup(key: string, label: string, rows: HandHistoryRecord[]): HandStatsBreakdownRow {
  const n = rows.length || 1
  let best = 0
  let correct = 0
  let inaccuracy = 0
  let mistake = 0
  let blunder = 0
  let evLossSum = 0
  let scoreSum = 0
  for (const r of rows) {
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
    totalMoves: rows.length,
    bestPct: (best / n) * 100,
    correctPct: (correct / n) * 100,
    inaccuracyPct: (inaccuracy / n) * 100,
    mistakePct: (mistake / n) * 100,
    blunderPct: (blunder / n) * 100,
    avgEvLossBb: evLossSum / n,
    gtoScorePct: scoreSum / n,
  }
}

const GTO_BENCHMARKS = [
  {
    statKey: 'VPIP',
    label: 'VPIP',
    street: 'preflop' as const,
    gtoPct: 70.1,
    byPosGto: { UTG: 19.3, HJ: 22.8, CO: 27.6, BTN: 43.2, SB: 38.4, BB: 52.6 },
    definition: '在线扑克中 "Voluntarily Put In Pot（自愿投入彩池）"的缩写，是衡量玩家在翻牌前自愿将钱投入彩池的频率的统计数据。',
    proTip: '如果VPIP过高，尝试找出你在翻牌前应该弃掉的牌；如果VPIP过低，则留意你应该继续游戏的牌。学习并练习每个位置的翻牌前范围。',
    articleTitle: 'Preflop Range Morphology',
    articleUrl: '/analyze/guide',
  },
  {
    statKey: 'PFR',
    label: 'PFR',
    street: 'preflop' as const,
    gtoPct: 24.5,
    byPosGto: { UTG: 19.1, HJ: 22.4, CO: 26.8, BTN: 41.5, SB: 32.1, BB: 11.4 },
    definition: 'Pre-Flop Raise（翻牌前加注）衡量玩家在翻牌前主动加注（含 Open、ISO、3-Bet、4-Bet）进入底池的频率。',
    proTip: '缩小 VPIP 与 PFR 之间的差距通常意味着减少了翻前被动平跟，只在 BTN 或多路有利赔率时合理使用平跟或溜入策略。',
    articleTitle: 'Mastering Preflop Ranges',
    articleUrl: '/analyze/guide',
  },
  {
    statKey: 'VPIP_TO_PFR',
    label: 'VPIP/PFR',
    street: 'preflop' as const,
    gtoPct: 68.4,
    byPosGto: { UTG: 98.9, HJ: 98.2, CO: 97.1, BTN: 96.0, SB: 83.6, BB: 21.7 },
    definition: 'PFR 占 VPIP 的比例，用于识别你在入池时是倾向于主动加注还是被动跟注。',
    proTip: '前位与中间位应当保持接近 95%+ 的主动比；大盲由于已投入 1BB 拥有出色赔率，较低的 VPIP/PFR 是正常的。',
    articleTitle: 'Why Limping Works Sometimes',
    articleUrl: '/analyze/guide',
  },
  {
    statKey: 'RFI',
    label: 'RFI',
    street: 'preflop' as const,
    gtoPct: 29.8,
    byPosGto: { UTG: 18.2, HJ: 21.5, CO: 28.4, BTN: 46.5, SB: 41.2, BB: 0 },
    definition: 'Raise First In（首先开池加注）指无人入池时 Hero 选择主动 Open 的频率。',
    proTip: '对照不同筹码深度与抽水结构的开池矩阵，BTN 与 CO 应保持高频偷盲压迫盲注位。',
    articleTitle: 'First-In Opening Charts Explained',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'LIMP',
    label: 'LIMP',
    street: 'preflop' as const,
    gtoPct: 6.2,
    byPosGto: { UTG: 0, HJ: 0, CO: 0, BTN: 0, SB: 14.5, BB: 0 },
    definition: '翻牌前仅补齐 1 个大盲（平跟大盲）而未加注的频率，主要出现于浅筹码 SB 或单挑。',
    proTip: '6-Max Cash 在 BTN 之前通常不含 Limp；只有在 SB 对抗 BB 尤其是 20-40bb 时才系统性地构建 Limp 范围。',
    articleTitle: 'SB Limp Strategy',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'SQUEEZE',
    label: '挤压',
    street: 'preflop' as const,
    gtoPct: 9.4,
    byPosGto: { UTG: 0, HJ: 5.2, CO: 8.1, BTN: 10.6, SB: 12.8, BB: 14.2 },
    definition: '在前方已有开池者与至少一名平跟者时进行翻牌前再加注（Squeeze）的频率。',
    proTip: '利用好阻塞牌（如 Axs / Kxs / Broadway）惩罚前方较宽的跟注范围，尺寸应随前方跟注人数适当放大。',
    articleTitle: 'Art of Squeezing Preflop',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'THREE_BET',
    label: '3-BET',
    street: 'preflop' as const,
    gtoPct: 9.8,
    byPosGto: { UTG: 4.2, HJ: 5.8, CO: 8.4, BTN: 11.2, SB: 11.6, BB: 12.1 },
    definition: '面对前方单个开池加注者选择 3-Bet 再加注的频率。',
    proTip: '区分线性 3-Bet（SB 对抗位置）与极化 3-Bet（BB 对抗 CO/BTN）的构成差异。',
    articleTitle: '3-Betting Linear vs Polar',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'FOUR_BET',
    label: '4-BET',
    street: 'preflop' as const,
    gtoPct: 14.6,
    byPosGto: { UTG: 18.2, HJ: 16.5, CO: 15.1, BTN: 14.2, SB: 13.0, BB: 11.5 },
    definition: '遭遇对手 3-Bet 后选择 4-Bet 反击的频率。',
    proTip: '关注高牌阻塞手牌（如 A5s, AQo, KQs）在不同 4-Bet 尺寸下作为诈唬组合的混合频率。',
    articleTitle: '4-Bet Strategy in Cash Games',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'FIVE_BET',
    label: '5-BET',
    street: 'preflop' as const,
    gtoPct: 24.0,
    byPosGto: { UTG: 28.0, HJ: 26.5, CO: 24.5, BTN: 23.0, SB: 22.0, BB: 20.0 },
    definition: '面对对手 4-Bet 时推入 5-Bet 全下的频率。',
    proTip: '在 100bb 筹码深度下，QQ+/AK 构成核心价值区间，并搭配少量 A5s/A4s 平衡全下范围。',
    articleTitle: '5-Bet Shoving Ranges',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'FLOP_CBET',
    label: 'Flop C-Bet',
    street: 'flop' as const,
    gtoPct: 54.8,
    byPosGto: { UTG: 58.0, HJ: 56.2, CO: 54.5, BTN: 57.1, SB: 49.0, BB: 41.2 },
    definition: '翻前进攻方在翻牌圈持续下注（Continuation Bet）的总频率。',
    proTip: '根据牌面高张分布与公共牌连接性调整下注尺寸：干牌面多用 33% 底池高频下注，湿牌面更倾向极化大注。',
    articleTitle: 'Flop C-Betting Theory',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'TURN_CBET',
    label: 'Turn Barrel',
    street: 'turn' as const,
    gtoPct: 48.2,
    byPosGto: { UTG: 49.0, HJ: 48.5, CO: 47.9, BTN: 50.1, SB: 46.2, BB: 42.8 },
    definition: '翻牌持续下注后在转牌继续开火（Double Barrel）的频率。',
    proTip: '转牌发出高张（Overs）或完成花顺听牌改变双方坚果优势时，过牌保护与极化超池需要重新分配。',
    articleTitle: 'Turn C-Betting & Overbets',
    articleUrl: '/study/guide',
  },
  {
    statKey: 'RIVER_CBET',
    label: 'River Aggression',
    street: 'river' as const,
    gtoPct: 39.4,
    byPosGto: { UTG: 40.5, HJ: 39.8, CO: 39.0, BTN: 41.4, SB: 38.2, BB: 36.1 },
    definition: '河牌圈在有利或不利位置通过下注或加注施加压力的总体频率。',
    proTip: '河牌诈唬应优先选择带有关键阻断牌（Blocking Value Calling Range）且自身无摊牌价值的组合。',
    articleTitle: 'River Bluff Selection',
    articleUrl: '/study/guide',
  },
]

export class DrizzleHandAnalysisRepository implements IHandAnalysisRepository {
  constructor(private readonly db: WorkbenchDb) {}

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
    return this.db
      .select()
      .from(analysisBatches)
      .where(eq(analysisBatches.userId, userId))
      .orderBy(desc(analysisBatches.createdAt))
      .limit(opts?.limit ?? 100)
      .offset(opts?.offset ?? 0)
      .all()
      .map(mapBatch)
  }

  deleteBatch(userId: string, batchId: string): boolean {
    const deleted = this.db
      .delete(analysisBatches)
      .where(and(eq(analysisBatches.id, batchId), eq(analysisBatches.userId, userId)))
      .returning({ id: analysisBatches.id })
      .all()
    return deleted.length > 0
  }

  insertHands(
    userId: string,
    batchId: string,
    hands: Array<Omit<HandHistoryRecord, 'id' | 'userId' | 'batchId' | 'createdAt'>>,
  ): HandHistoryRecord[] {
    const now = Date.now()
    const rowsToInsert: Array<typeof handHistories.$inferInsert> = hands.map((h) => ({
      id: crypto.randomUUID(),
      userId,
      batchId,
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
      allInEvBb: h.allInEvBb,
      wonWithSdBb: h.wonWithSdBb,
      wonWithoutSdBb: h.wonWithoutSdBb,
      evLossBb: h.evLossBb,
      evLossPct: h.evLossPct,
      gtoResult: h.gtoResult,
      gtoScore: h.gtoScore,
      freqDiffPct: h.freqDiffPct,
      status: h.status,
      actionsJson: h.actionsJson,
      replayJson: h.replayJson,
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
    }

    return rowsToInsert.map((r) => ({
      id: r.id,
      userId: r.userId,
      batchId: r.batchId,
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
      allInEvBb: r.allInEvBb,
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

  private queryMatchingHands(userId: string, filter?: HandHistoryFilter): HandHistoryRecord[] {
    const conds = buildHandConditions(userId, filter)
    const dir = filter?.sortDir === 'asc' ? asc : desc
    const sortCol =
      filter?.sortBy === 'potBb'
        ? handHistories.potBb
        : filter?.sortBy === 'winLossBb'
          ? handHistories.winLossBb
          : filter?.sortBy === 'evLossBb'
            ? handHistories.evLossBb
            : filter?.sortBy === 'evLossPct'
              ? handHistories.evLossPct
              : filter?.sortBy === 'gtoScore'
                ? handHistories.gtoScore
                : filter?.sortBy === 'freqDiffPct'
                  ? handHistories.freqDiffPct
                  : filter?.sortBy === 'effStackBb'
                    ? handHistories.effStackBb
                    : handHistories.playedAt

    let rows = this.db
      .select()
      .from(handHistories)
      .where(and(...conds))
      .orderBy(dir(sortCol), desc(handHistories.createdAt))
      .all()
      .map(mapHand)

    if (filter?.search?.trim()) {
      const q = filter.search.trim().toLowerCase()
      rows = rows.filter(
        (r) =>
          r.holeCards.toLowerCase().includes(q) ||
          r.handClass.toLowerCase().includes(q) ||
          r.board.toLowerCase().includes(q) ||
          r.tag.toLowerCase().includes(q) ||
          r.note.toLowerCase().includes(q),
      )
    }
    return rows
  }

  listHands(userId: string, filter?: HandHistoryFilter): { rows: HandHistoryRecord[]; total: number } {
    const matched = this.queryMatchingHands(userId, filter)
    const total = matched.length
    const offset = filter?.offset ?? 0
    const limit = filter?.limit ?? 100
    return { rows: matched.slice(offset, offset + limit), total }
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

  getHandsResults(userId: string, filter?: HandHistoryFilter): HandResultsSummary {
    const rows = this.queryMatchingHands(userId, { ...filter, sortBy: 'playedAt', sortDir: 'asc' })
    let netWonBb = 0
    let allInEvBb = 0
    let wonWithSdBb = 0
    let wonWithoutSdBb = 0
    const series: HandResultsSummary['series'] = []
    const matrix: HandResultsSummary['matrix'] = {}

    rows.forEach((r, i) => {
      netWonBb += r.winLossBb
      allInEvBb += r.allInEvBb
      wonWithSdBb += r.wonWithSdBb
      wonWithoutSdBb += r.wonWithoutSdBb
      series.push({
        index: i + 1,
        handId: r.id,
        cumWonBb: Number(netWonBb.toFixed(2)),
        cumEvBb: Number(allInEvBb.toFixed(2)),
        cumSdBb: Number(wonWithSdBb.toFixed(2)),
        cumNoSdBb: Number(wonWithoutSdBb.toFixed(2)),
      })
      const existing = matrix[r.handClass] ?? { hand: r.handClass, count: 0, winLossBb: 0, evBb: 0 }
      existing.count += 1
      existing.winLossBb = Number((existing.winLossBb + r.winLossBb).toFixed(2))
      existing.evBb = Number((existing.evBb + r.allInEvBb).toFixed(2))
      matrix[r.handClass] = existing
    })

    const posKeys = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'] as const
    const byPosition = posKeys.map((pos) => {
      const subset = rows.filter((r) => r.heroPos === pos)
      const net = Number(subset.reduce((s, r) => s + r.winLossBb, 0).toFixed(2))
      const ev = Number(subset.reduce((s, r) => s + r.allInEvBb, 0).toFixed(2))
      const gto = subset.length ? Number((subset.reduce((s, r) => s + r.gtoScore, 0) / subset.length).toFixed(1)) : 0
      return { pos, hands: subset.length, net, ev, gto }
    })

    const summary: HandResultsSummary & {
      byPosition: Array<{ pos: string; hands: number; net: number; ev: number; gto: number }>
    } = {
      handsCount: rows.length,
      netWonBb: Number(netWonBb.toFixed(2)),
      allInEvBb: Number(allInEvBb.toFixed(2)),
      wonWithSdBb: Number(wonWithSdBb.toFixed(2)),
      wonWithoutSdBb: Number(wonWithoutSdBb.toFixed(2)),
      series,
      matrix,
      recentHands: [...rows].reverse().slice(0, 100),
      byPosition,
    }
    return summary
  }

  getHandsStats(userId: string, filter?: HandHistoryFilter): HandStatsSummary {
    const rows = this.queryMatchingHands(userId, filter)
    const count = rows.length
    const solved = rows.filter((r) => r.status === 'solved')
    const scoreCount = solved.length || count || 1

    const totalEvLoss = rows.reduce((s, r) => s + r.evLossBb, 0)
    const totalEvLossPct = rows.reduce((s, r) => s + r.evLossPct, 0)
    const totalScore = (solved.length ? solved : rows).reduce((s, r) => s + r.gtoScore, 0)
    const totalFreqDiff = rows.reduce((s, r) => s + r.freqDiffPct, 0)
    const mistakes = rows.filter((r) => r.gtoResult === 'mistake' || r.gtoResult === 'blunder')

    const groupBy = (keys: string[], getter: (r: HandHistoryRecord) => string): HandStatsBreakdownRow[] =>
      keys.map((k) => summarizeGroup(k, k, rows.filter((r) => getter(r) === k)))

    return {
      handsCount: count,
      movesCount: count * 2,
      gtoScorePct: Number((totalScore / scoreCount).toFixed(1)),
      avgEvLossPer100HandsBb: count ? Number(((totalEvLoss / count) * 100).toFixed(2)) : 0,
      avgEvLossPotPct: count ? Number((totalEvLossPct / count).toFixed(2)) : 0,
      evLossPer100MistakesBb: mistakes.length
        ? Number(((mistakes.reduce((s, r) => s + r.evLossBb, 0) / mistakes.length) * 100).toFixed(2))
        : 0,
      freqDiffPct: count ? Number((totalFreqDiff / count).toFixed(2)) : 0,
      byStreet: groupBy(['preflop', 'flop', 'turn', 'river'], (r) => r.streetReached),
      byPreflopAction: groupBy(['RFI', 'SRP', '3-Bet', '4-Bet', 'Limp', 'Iso', 'Squeeze'], (r) => r.potType),
      byPosition: groupBy(['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'], (r) => r.heroPos),
      byAggression: groupBy(['Raiser', 'Caller', 'Blind'], (r) => r.aggression),
    }
  }

  getGtoReports(
    userId: string,
    opts?: { variant?: string; format?: string; players?: number; street?: string; diff?: string },
  ): GtoReportMetricRow[] {
    const filter: HandHistoryFilter = {}
    if (opts?.format) filter.formats = [opts.format]
    if (opts?.players != null && Number.isFinite(opts.players) && opts.players > 0) {
      filter.playersCounts = [opts.players]
    }
    const rows = this.queryMatchingHands(userId, Object.keys(filter).length > 0 ? filter : undefined)
    const total = rows.length
    const positions = ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'] as const

    const matchStat = (statKey: string, r: HandHistoryRecord): boolean => {
      switch (statKey) {
        case 'VPIP':
          return r.heroPreflopAction !== 'fold_unopened' && (r.potType as string) !== 'Walk'
        case 'PFR':
          return ['Raiser', '3-Bet', '4-Bet', '5-Bet'].includes(r.aggression) || ['RFI', '3-Bet', '4-Bet', '5-Bet', 'Squeeze', 'Iso'].includes(r.potType)
        case 'RFI':
          return r.heroPreflopAction === 'made_rfi' || r.potType === 'RFI'
        case 'LIMP':
          return r.potType === 'Limp'
        case 'SQUEEZE':
          return r.potType === 'Squeeze'
        case 'THREE_BET':
          return r.potType === '3-Bet' || r.heroPreflopAction === '3bet'
        case 'FOUR_BET':
          return r.potType === '4-Bet'
        case 'FIVE_BET':
          return r.potType === '5-Bet'
        case 'FLOP_CBET':
          return r.streetReached !== 'preflop' && r.aggression === 'Raiser'
        case 'TURN_CBET':
          return (r.streetReached === 'turn' || r.streetReached === 'river') && r.aggression === 'Raiser'
        case 'RIVER_CBET':
          return r.streetReached === 'river' && r.aggression === 'Raiser'
        default:
          return false
      }
    }

    let metrics = GTO_BENCHMARKS.map((m) => {
      let heroPct = 0
      if (m.statKey === 'VPIP_TO_PFR') {
        const vpipN = rows.filter((r) => matchStat('VPIP', r)).length
        const pfrN = rows.filter((r) => matchStat('PFR', r)).length
        heroPct = vpipN > 0 ? Number(((pfrN / vpipN) * 100).toFixed(1)) : 0
      } else {
        const hits = rows.filter((r) => matchStat(m.statKey, r)).length
        heroPct = total > 0 ? Number(((hits / total) * 100).toFixed(1)) : 0
      }
      const byPosition = positions.map((pos) => {
        const posRows = rows.filter((r) => r.heroPos === pos)
        const posGto = m.byPosGto[pos]
        let posHero = 0
        if (m.statKey === 'VPIP_TO_PFR') {
          const posVpip = posRows.filter((r) => matchStat('VPIP', r)).length
          const posPfr = posRows.filter((r) => matchStat('PFR', r)).length
          posHero = posVpip > 0 ? Number(((posPfr / posVpip) * 100).toFixed(1)) : 0
        } else {
          const posHits = posRows.filter((r) => matchStat(m.statKey, r)).length
          posHero = posRows.length > 0 ? Number(((posHits / posRows.length) * 100).toFixed(1)) : 0
        }
        return {
          pos,
          heroPct: posHero,
          gtoPct: posGto,
          diffPct: Number((posHero - posGto).toFixed(1)),
          sampleCount: posRows.length,
        }
      })
      return {
        statKey: m.statKey,
        label: m.label,
        street: m.street,
        heroPct,
        gtoPct: m.gtoPct,
        diffPct: Number((heroPct - m.gtoPct).toFixed(1)),
        sampleCount: total,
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
    if (opts?.diff === 'higher') metrics = metrics.filter((m) => m.diffPct > 0)
    else if (opts?.diff === 'lower') metrics = metrics.filter((m) => m.diffPct < 0)
    return metrics
  }

  getQuotaUsage(userId: string) {
    const userRow = this.db.select().from(users).where(eq(users.id, userId)).get()
    const rows = this.db.select().from(handHistories).where(eq(handHistories.userId, userId)).all()
    const totalHands = rows.length
    const solved = rows.filter((r) => r.status === 'solved').length
    const correct = rows.filter((r) => r.gtoResult === 'best' || r.gtoResult === 'correct').length
    const mistakes = rows.filter((r) => r.gtoResult === 'mistake' || r.gtoResult === 'blunder').length
    return {
      usedHands: solved,
      limitHands: userRow?.monthlyHandLimit ?? 100000,
      totalHands,
      totalMoves: totalHands * 2,
      correctMoves: correct,
      mistakeMoves: mistakes,
    }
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
