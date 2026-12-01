import { isDeepStrictEqual } from 'node:util'
import { and, asc, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm'

import type {
  PracticeDrillRecord,
  PracticeAction,
  PracticeDecisionInput,
  PracticeDecisionRecord,
  PracticeHandFilter,
  PracticeHandRecord,
  PracticeHandWrite,
  PracticeHandWriteResult,
  PracticeSessionRecord,
  PracticeStatsOverview,
  RangeBuilderAttemptRecord,
} from '../../public/practice-records.ts'
import type { RangeStrategyInput, RangeStrategyRecord } from '../../public/range-strategies.ts'
import type { IPracticeRepository } from '../interfaces.ts'
import type { WorkbenchDb } from './connection.ts'
import { recordId, requireUserId, resolveUserId } from './integer-id.ts'
import { practiceDecisions, practiceDrills, practiceHands, practiceSessions, rangeBuilderAttempts, rangeStrategies } from './schema.ts'

type PracticeTransaction = Parameters<Parameters<WorkbenchDb['transaction']>[0]>[0]
type HandRow = typeof practiceHands.$inferSelect
type DecisionRow = typeof practiceDecisions.$inferSelect

function mapRangeStrategy(
  { id, userId: _userId, legacyId: _legacyId, ...strategy }: typeof rangeStrategies.$inferSelect,
): RangeStrategyRecord {
  return { ...strategy, id: String(id) }
}

function mapRangeAttempt(row: typeof rangeBuilderAttempts.$inferSelect): RangeBuilderAttemptRecord {
  const { id, userId, legacyId: _legacyId, difficulty, ...attempt } = row
  return { ...attempt, id: String(id), userId: String(userId), difficulty: difficulty as RangeBuilderAttemptRecord['difficulty'] }
}

function mapDrill(r: typeof practiceDrills.$inferSelect): PracticeDrillRecord {
  return {
    id: String(r.id),
    userId: r.userId === null ? null : String(r.userId),
    isPublic: r.isPublic === 1,
    ...(r.isPublic === 1 && r.legacyId ? { presetKey: r.legacyId } : {}),
    name: r.name,
    format: r.format as PracticeDrillRecord['format'],
    tags: JSON.parse(r.tagsJson) as string[],
    starred: r.starred === 1,
    sortOrder: r.sortOrder,
    configJson: r.configJson,
    handsPlayed: r.handsPlayed,
    avgGtoScore: r.avgGtoScore,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }
}

function mapSession(r: typeof practiceSessions.$inferSelect): PracticeSessionRecord {
  return {
    id: String(r.id),
    userId: String(r.userId),
    drillId: r.drillId === null ? r.legacyDrillId : String(r.drillId),
    name: r.name,
    format: r.format,
    handsCount: r.handsCount,
    movesCount: r.movesCount,
    mistakesCount: r.mistakesCount,
    gtoScoreAvg: r.gtoScoreAvg,
    evLossTotal: r.evLossTotal,
    evLossAvg: r.evLossAvg,
    freqDiffAvg: r.freqDiffAvg,
    starred: r.starred === 1,
    gradingCounts: JSON.parse(r.gradingCountsJson) as PracticeSessionRecord['gradingCounts'],
    createdAt: r.createdAt,
  }
}

function mapPracticeDecision(row: DecisionRow): PracticeDecisionRecord {
  const { handId: _handId, createdAt: _createdAt, writeKey: _writeKey, answer, ...decision } = row
  return answer === null ? decision : { ...decision, answer }
}

function mapPracticeHand(r: HandRow, savedDecisions: DecisionRow[]): PracticeHandRecord {
  const decisions = savedDecisions.map(mapPracticeDecision)
  const latest = decisions.at(-1)
  return {
    id: r.id,
    userId: String(r.userId),
    sessionId: String(r.sessionId),
    format: r.format,
    potType: r.potType,
    heroPos: r.heroPos,
    holeCards: r.holeCards,
    board: r.board,
    revision: r.revision,
    status: r.status,
    actions: r.actions,
    ...(r.result === null ? {} : { result: r.result }),
    decisions,
    grade: latest?.grade ?? null,
    gtoScore: latest?.gtoScore ?? 0,
    evLossBb: latest?.evLossBb ?? 0,
    evLossPotPct: latest?.evLossPotPct ?? 0,
    freqDiffPct: latest?.freqDiffPct ?? 0,
    spotUrl: latest?.spotUrl ?? '',
    starred: r.starred === 1,
    createdAt: r.createdAt,
  }
}

function actionPrefix(prefix: PracticeAction[], actions: PracticeAction[]): boolean {
  return prefix.length <= actions.length && prefix.every((step, index) => {
    const action = actions[index]!
    return step.street === action.street && step.actor === action.actor &&
      step.code === action.code && step.isHero === action.isHero && step.potBb === action.potBb &&
      (['addedBb', 'potAfterBb', 'raiseToBb'] as const)
        .every((amount) => step[amount] === undefined || step[amount] === action[amount])
  })
}

function holeCardsCondition(rawQuery: string): SQL | undefined {
  const q = rawQuery.trim().toLowerCase().replace(/\s+/g, '')
  if (!q) return undefined
  const cards = sql`lower(replace(${practiceHands.holeCards}, ' ', ''))`
  const substring = sql`instr(${cards}, ${q}) > 0`
  if (!/^[2-9tjqka]{2}[so]?$/.test(q)) return substring

  const first = sql`substr(${cards}, 1, 1)`
  const second = sql`substr(${cards}, 3, 1)`
  const ranks = sql`((${first} || ${second}) = ${q.slice(0, 2)} OR (${second} || ${first}) = ${q.slice(0, 2)})`
  if (q.length === 2) return or(substring, ranks)
  const suit = sql`case when substr(${cards}, 2, 1) = substr(${cards}, 4, 1) then 's' else 'o' end`
  return or(substring, and(ranks, sql`${first} <> ${second} and ${suit} = ${q[2]}`))
}

export class DrizzlePracticeRepository implements IPracticeRepository {
  constructor(private readonly db: WorkbenchDb) {}

  private ownerId(userKey: string): number {
    return resolveUserId(this.db, userKey) ?? 0
  }

  listDrills(
    userKey: string,
    opts?: Parameters<IPracticeRepository['listDrills']>[1],
  ): PracticeDrillRecord[] {
    const userId = this.ownerId(userKey)
    const scopeCond =
      opts?.type === 'public'
        ? eq(practiceDrills.isPublic, 1)
        : opts?.type === 'my'
          ? and(eq(practiceDrills.userId, userId), eq(practiceDrills.isPublic, 0))
          : or(eq(practiceDrills.isPublic, 1), eq(practiceDrills.userId, userId))

    const conds = [scopeCond!]
    if (opts?.id) conds.push(recordId(practiceDrills.id, practiceDrills.legacyId, opts.id))
    if (opts?.format && opts.format !== 'any') {
      conds.push(sql`lower(${practiceDrills.format}) = ${opts.format.toLowerCase()}`)
    }
    if (opts?.starredOnly) conds.push(eq(practiceDrills.starred, 1))

    let rows = this.db
      .select()
      .from(practiceDrills)
      .where(and(...conds))
      .orderBy(asc(practiceDrills.sortOrder), desc(practiceDrills.createdAt))
      .all()
      .map(mapDrill)

    // Overlay per-user session counts so public drills also show strictly user-isolated metrics
    const userSessions = this.db
      .select({
        drillId: practiceSessions.drillId,
        handsCount: practiceSessions.handsCount,
        movesCount: practiceSessions.movesCount,
        scoreSum: practiceSessions.scoreSum,
      })
      .from(practiceSessions)
      .where(eq(practiceSessions.userId, userId))
      .all()
    if (userSessions.length > 0) {
      const agg = new Map<string, { hands: number; moves: number; weightedScore: number }>()
      for (const s of userSessions) {
        if (!s.drillId || s.handsCount <= 0) continue
        const drillId = String(s.drillId)
        const cur = agg.get(drillId) ?? { hands: 0, moves: 0, weightedScore: 0 }
        cur.hands += s.handsCount
        cur.moves += s.movesCount
        cur.weightedScore += s.scoreSum ?? 0
        agg.set(drillId, cur)
      }
      rows = rows.map((d) => {
        const stats = agg.get(d.id)
        if (!stats) return d
        return {
          ...d,
          handsPlayed: stats.hands,
          avgGtoScore: stats.moves ? Number((stats.weightedScore / stats.moves).toFixed(1)) : 0,
        }
      })
    }

    if (opts?.tag) rows = rows.filter((d) => d.tags.includes(opts.tag!))
    return rows
  }

  createDrill(
    userKey: string,
    input: Omit<
      PracticeDrillRecord,
      'id' | 'userId' | 'isPublic' | 'presetKey' | 'handsPlayed' | 'avgGtoScore' | 'createdAt' | 'updatedAt'
    >,
  ): PracticeDrillRecord {
    const now = Date.now()
    const userId = requireUserId(this.db, userKey)
    const row = this.db
      .insert(practiceDrills)
      .values({
        userId,
        isPublic: 0,
        name: input.name,
        format: input.format,
        tagsJson: JSON.stringify(input.tags),
        starred: input.starred ? 1 : 0,
        sortOrder: input.sortOrder,
        configJson: input.configJson,
        handsPlayed: 0,
        avgGtoScore: 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get()!
    return mapDrill(row)
  }

  updateDrill(
    userKey: string,
    id: string,
    patch: Partial<Pick<PracticeDrillRecord, 'name' | 'format' | 'tags' | 'starred' | 'sortOrder' | 'configJson'>>,
  ): PracticeDrillRecord | null {
    const userId = this.ownerId(userKey)
    const existing = this.db
      .select()
      .from(practiceDrills)
      .where(and(recordId(practiceDrills.id, practiceDrills.legacyId, id), eq(practiceDrills.userId, userId)))
      .get()
    if (!existing) return null
    const updateFields: Partial<typeof practiceDrills.$inferInsert> = {}
    if (patch.name !== undefined && patch.name.trim()) updateFields.name = patch.name.trim()
    if (patch.format !== undefined) updateFields.format = patch.format
    if (patch.tags !== undefined) updateFields.tagsJson = JSON.stringify(patch.tags)
    if (patch.starred !== undefined) updateFields.starred = patch.starred ? 1 : 0
    if (patch.sortOrder !== undefined) updateFields.sortOrder = patch.sortOrder
    if (patch.configJson !== undefined) updateFields.configJson = patch.configJson
    if (Object.keys(updateFields).length === 0) return mapDrill(existing)

    const now = Date.now()
    const updated = this.db
      .update(practiceDrills)
      .set({
        ...updateFields,
        updatedAt: now,
      })
      .where(and(eq(practiceDrills.id, existing.id), eq(practiceDrills.userId, userId)))
      .returning()
      .get()
    return updated ? mapDrill(updated) : null
  }

  deleteDrill(userKey: string, id: string): boolean {
    const userId = this.ownerId(userKey)
    const deleted = this.db
      .delete(practiceDrills)
      .where(and(recordId(practiceDrills.id, practiceDrills.legacyId, id), eq(practiceDrills.userId, userId)))
      .returning({ id: practiceDrills.id })
      .all()
    return deleted.length > 0
  }

  listSessions(
    userKey: string,
    opts?: { format?: string; starredOnly?: boolean; limit?: number },
  ): PracticeSessionRecord[] {
    const userId = this.ownerId(userKey)
    const conds = [eq(practiceSessions.userId, userId)]
    if (opts?.format && opts.format !== 'any') {
      conds.push(sql`lower(${practiceSessions.format}) = ${opts.format.toLowerCase()}`)
    }
    if (opts?.starredOnly) conds.push(eq(practiceSessions.starred, 1))
    return this.db
      .select()
      .from(practiceSessions)
      .where(and(...conds))
      .orderBy(desc(practiceSessions.createdAt), desc(practiceSessions.id))
      .limit(opts?.limit ?? 100)
      .all()
      .map(mapSession)
  }

  getPracticeSession(userKey: string, id: string): PracticeSessionRecord | null {
    const userId = this.ownerId(userKey)
    const session = this.db.select().from(practiceSessions)
      .where(and(eq(practiceSessions.userId, userId), recordId(practiceSessions.id, practiceSessions.writeKey, id))).get()
    return session ? mapSession(session) : null
  }

  createSessionRecord(
    userKey: string,
    input: Omit<PracticeSessionRecord, 'id' | 'userId' | 'createdAt'>,
    writeKey: string = crypto.randomUUID(),
  ): PracticeSessionRecord {
    const userId = requireUserId(this.db, userKey)
    return this.db.transaction((tx) => {
      const existing = tx.select().from(practiceSessions).where(eq(practiceSessions.writeKey, writeKey)).get()
      if (existing) {
        if (existing.userId !== userId) throw new Error('无法创建练习场次。')
        return mapSession(existing)
      }

      const drill = input.drillId ? tx.select({ id: practiceDrills.id }).from(practiceDrills)
        .where(and(recordId(practiceDrills.id, practiceDrills.legacyId, input.drillId),
          or(eq(practiceDrills.userId, userId), eq(practiceDrills.isPublic, 1)))).get() : undefined
      const created = tx.insert(practiceSessions).values({
        writeKey,
        userId,
        drillId: drill?.id ?? null,
        legacyDrillId: drill ? null : input.drillId,
        name: input.name,
        format: input.format,
        scoreSum: 0,
        evLossSum: 0,
        freqDiffSum: 0,
        starred: input.starred ? 1 : 0,
        gradingCountsJson: JSON.stringify({ best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }),
        createdAt: Date.now(),
      }).returning().get()!
      return mapSession(created)
    }, { behavior: 'immediate' })
  }

  updateSession(
    userKey: string,
    id: string,
    patch: { starred?: boolean; name?: string },
  ): PracticeSessionRecord | null {
    const userId = this.ownerId(userKey)
    const existing = this.db
      .select()
      .from(practiceSessions)
      .where(and(recordId(practiceSessions.id, practiceSessions.writeKey, id), eq(practiceSessions.userId, userId)))
      .get()
    if (!existing) return null
    const updateFields: Partial<typeof practiceSessions.$inferInsert> = {}
    if (patch.starred !== undefined) updateFields.starred = patch.starred ? 1 : 0
    if (patch.name !== undefined && patch.name.trim()) updateFields.name = patch.name.trim()
    if (Object.keys(updateFields).length === 0) return mapSession(existing)
    const updated = this.db
      .update(practiceSessions)
      .set(updateFields)
      .where(and(eq(practiceSessions.id, existing.id), eq(practiceSessions.userId, userId)))
      .returning()
      .get()
    return updated ? mapSession(updated) : null
  }

  toggleSessionStar(userId: string, id: string, starred: boolean): boolean {
    return this.updateSession(userId, id, { starred }) !== null
  }

  private updateSessionTotals(
    tx: PracticeTransaction,
    sessionRow: typeof practiceSessions.$inferSelect,
    newHand: boolean,
    decision?: PracticeDecisionInput,
  ) {
    const { userId, id: sessionId, drillId } = sessionRow
    const counts = JSON.parse(sessionRow.gradingCountsJson) as PracticeSessionRecord['gradingCounts']
    const handsCount = sessionRow.handsCount + Number(newHand)
    const movesCount = sessionRow.movesCount + Number(decision !== undefined)
    let scoreSum = sessionRow.scoreSum ?? 0
    let evLossSum = sessionRow.evLossSum ?? 0
    let freqDiffSum = sessionRow.freqDiffSum ?? 0
    if (decision) {
      counts[decision.grade]++
      scoreSum += decision.gtoScore
      evLossSum += decision.evLossBb
      freqDiffSum += decision.freqDiffPct
    }

    tx
      .update(practiceSessions)
      .set({
        handsCount,
        movesCount,
        mistakesCount: counts.mistake + counts.blunder,
        gtoScoreAvg: movesCount ? Number((scoreSum / movesCount).toFixed(1)) : 0,
        evLossTotal: Number(evLossSum.toFixed(2)),
        evLossAvg: movesCount ? Number((evLossSum / movesCount).toFixed(2)) : 0,
        freqDiffAvg: movesCount ? Number((freqDiffSum / movesCount).toFixed(1)) : 0,
        scoreSum, evLossSum, freqDiffSum,
        gradingCountsJson: JSON.stringify(counts),
      })
      .where(and(eq(practiceSessions.id, sessionId), eq(practiceSessions.userId, userId)))
      .run()

    if (drillId) {
      const s = practiceSessions
      const totals = tx.select({
        hands: sql<number>`sum(${s.handsCount})`,
        moves: sql<number>`sum(${s.movesCount})`,
        score: sql<number>`sum(${s.scoreSum})`,
      }).from(s).where(and(eq(s.userId, userId), eq(s.drillId, drillId))).get()!
      tx
        .update(practiceDrills)
        .set({
          handsPlayed: totals.hands,
          avgGtoScore: totals.moves ? Number((totals.score / totals.moves).toFixed(1)) : 0,
          updatedAt: Date.now(),
        })
        .where(and(eq(practiceDrills.id, drillId), eq(practiceDrills.userId, userId)))
        .run()
    }
  }

  listPracticeHands(userKey: string, filter?: PracticeHandFilter): { rows: PracticeHandRecord[]; total: number } {
    const userId = this.ownerId(userKey)
    const conds = [eq(practiceHands.userId, userId)]
    if (filter?.sessionId) {
      const s = practiceSessions
      const session = this.db.select({ id: s.id }).from(s)
        .where(and(eq(s.userId, userId), recordId(s.id, s.writeKey, filter.sessionId)))
      conds.push(inArray(practiceHands.sessionId, session))
    }
    if (filter?.format && filter.format !== 'any') {
      conds.push(sql`lower(${practiceHands.format}) = ${filter.format.toLowerCase()}`)
    }
    if (filter?.potType && filter.potType !== 'any') conds.push(eq(practiceHands.potType, filter.potType))
    if (filter?.heroPos && filter.heroPos !== 'any') conds.push(eq(practiceHands.heroPos, filter.heroPos))
    if (filter?.grade && filter.grade !== 'any') {
      const d = practiceDecisions
      const latest = this.db.select({ grade: d.grade }).from(d)
        .where(eq(d.handId, practiceHands.id)).orderBy(desc(d.actionIndex)).limit(1)
      conds.push(sql`(${latest}) = ${filter.grade}`)
    }
    if (filter?.starredOnly) conds.push(eq(practiceHands.starred, 1))
    const cardsMatch = holeCardsCondition(filter?.handClass ?? '')
    if (cardsMatch) conds.push(cardsMatch)

    const where = and(...conds)
    return this.db.transaction((tx) => {
      const total = tx.select({ count: sql<number>`count(*)` }).from(practiceHands).where(where).get()!.count
      const hands = tx.select().from(practiceHands).where(where)
        .orderBy(desc(practiceHands.createdAt), desc(practiceHands.id))
        .limit(filter?.limit ?? 100).offset(filter?.offset ?? 0).all()
      if (!hands.length) return { rows: [], total }

      const grouped = new Map<number, DecisionRow[]>()
      for (const decision of tx.select().from(practiceDecisions)
        .where(inArray(practiceDecisions.handId, hands.map(({ id }) => id)))
        .orderBy(asc(practiceDecisions.actionIndex)).all()) {
        let handDecisions = grouped.get(decision.handId)
        if (!handDecisions) grouped.set(decision.handId, handDecisions = [])
        handDecisions.push(decision)
      }
      return { rows: hands.map((hand) => mapPracticeHand(hand, grouped.get(hand.id) ?? [])), total }
    })
  }

  getPracticeHand(userKey: string, id: string | number): PracticeHandRecord | null {
    const userId = this.ownerId(userKey)
    return this.db.transaction((tx) => {
      const hand = tx.select().from(practiceHands)
        .where(and(eq(practiceHands.userId, userId), recordId(practiceHands.id, practiceHands.writeKey, id))).get()
      if (!hand) return null
      const decisions = tx.select().from(practiceDecisions).where(eq(practiceDecisions.handId, hand.id))
        .orderBy(asc(practiceDecisions.actionIndex)).all()
      return mapPracticeHand(hand, decisions)
    })
  }

  recordPracticeHand(userKey: string, input: PracticeHandWrite): PracticeHandWriteResult {
    const userId = requireUserId(this.db, userKey)
    const { writeKey, sessionId, format, potType, heroPos, holeCards, board, revision, actions, status, result, decision } = input
    return this.db.transaction((tx) => {
      const session = tx.select().from(practiceSessions)
        .where(and(recordId(practiceSessions.id, practiceSessions.writeKey, sessionId), eq(practiceSessions.userId, userId))).get()
      if (!session) throw new Error('无效的练习场次 sessionId。')

      const hand = tx.select().from(practiceHands).where(eq(practiceHands.writeKey, writeKey)).get()
      const progress = { board, revision, actions, status, result: result ?? null }
      const createdAt = Date.now()
      const id = hand?.id ?? tx.insert(practiceHands)
        .values({ writeKey, userId, sessionId: session.id, format, potType, heroPos, holeCards, ...progress, createdAt })
        .returning({ id: practiceHands.id }).get()!.id
      if (hand) {
        if (hand.userId !== userId || hand.sessionId !== session.id || hand.format !== format ||
            hand.potType !== potType || hand.heroPos !== heroPos || hand.holeCards !== holeCards) {
          throw new Error('手牌身份与已保存记录不一致。')
        }
        const sameResult = isDeepStrictEqual(hand.result, progress.result)
        if (revision > hand.revision) {
          if (!actionPrefix(hand.actions, actions) || !board.startsWith(hand.board) ||
              (hand.status === 'completed' && (status !== 'completed' || !sameResult ||
                actions.length !== hand.actions.length || board !== hand.board)) ||
              (hand.status === 'partial' && status === 'in_progress')) {
            throw new Error('手牌进度与已保存记录冲突。')
          }
          tx.update(practiceHands).set(progress).where(eq(practiceHands.id, id)).run()
        } else if (!actionPrefix(actions, hand.actions) || !hand.board.startsWith(board) ||
                   (revision === hand.revision && (actions.length !== hand.actions.length ||
                    !actionPrefix(hand.actions, actions) || board !== hand.board ||
                    status !== hand.status || !sameResult)) ||
                   (hand.result !== null && result !== undefined && !sameResult)) {
          throw new Error('手牌快照与已保存记录冲突。')
        }
      }

      let newDecision: PracticeDecisionInput | undefined
      let savedDecision: Pick<DecisionRow, 'id' | 'writeKey'> | undefined
      if (decision) {
        if (!actions[decision.actionIndex]?.isHero) throw new Error('决策必须关联到自己的行动。')
        const saved = tx.select().from(practiceDecisions)
          .where(or(eq(practiceDecisions.writeKey, decision.writeKey), and(eq(practiceDecisions.handId, id),
            eq(practiceDecisions.actionIndex, decision.actionIndex)))).all()
        if (saved.length) {
          const { writeKey: decisionKey, answer, ...facts } = decision
          const original = saved[0]!
          const expected = { ...facts, id: original.id, ...(answer === undefined ? {} : { answer }) }
          if (saved.length !== 1 || original.handId !== id || original.writeKey !== decisionKey ||
              !isDeepStrictEqual(mapPracticeDecision(original), expected)) {
            throw new Error('决策 ID 或行动序号冲突。')
          }
          savedDecision = original
        } else {
          savedDecision = tx.insert(practiceDecisions).values({ ...decision, handId: id, createdAt })
            .returning({ id: practiceDecisions.id, writeKey: practiceDecisions.writeKey }).get()!
          newDecision = decision
        }
      }

      if (!hand || newDecision) this.updateSessionTotals(tx, session, !hand, newDecision)
      return savedDecision
        ? { id, writeKey, decisionId: savedDecision.id, decisionWriteKey: savedDecision.writeKey }
        : { id, writeKey }
    }, { behavior: 'immediate' })
  }

  togglePracticeHandStar(userKey: string, id: string | number, starred: boolean): boolean {
    const userId = this.ownerId(userKey)
    const updated = this.db
      .update(practiceHands)
      .set({ starred: starred ? 1 : 0 })
      .where(and(recordId(practiceHands.id, practiceHands.writeKey, id), eq(practiceHands.userId, userId)))
      .returning({ id: practiceHands.id })
      .all()
    return updated.length > 0
  }

  getPracticeTotals(userKey: string, opts?: { format?: string }): PracticeStatsOverview {
    const userId = this.ownerId(userKey)
    const h = practiceHands
    const d = practiceDecisions
    const conds = [eq(h.userId, userId)]
    if (opts?.format && opts.format !== 'any') {
      conds.push(sql`lower(${h.format}) = ${opts.format.toLowerCase()}`)
    }
    const hands = this.db.select({
      potType: h.potType,
      moves: sql<number>`count(${d.id})`,
      score: sql<number>`coalesce(sum(${d.gtoScore}), 0)`,
      evLoss: sql<number>`coalesce(sum(${d.evLossBb}), 0)`,
      freqDiff: sql<number>`coalesce(sum(${d.freqDiffPct}), 0)`,
      best: sql<number>`count(case when ${d.grade} = 'best' then 1 end)`,
      correct: sql<number>`count(case when ${d.grade} = 'correct' then 1 end)`,
      inaccuracy: sql<number>`count(case when ${d.grade} = 'inaccuracy' then 1 end)`,
      mistake: sql<number>`count(case when ${d.grade} = 'mistake' then 1 end)`,
      blunder: sql<number>`count(case when ${d.grade} = 'blunder' then 1 end)`,
    }).from(h).leftJoin(d, eq(d.handId, h.id)).where(and(...conds)).groupBy(h.id)
      .orderBy(asc(h.createdAt), asc(h.id)).all()

    const potTotals = new Map<string, { hands: number; moves: number; score: number; evLoss: number }>()
    const counts = { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
    let movesCount = 0
    let scoreSum = 0
    let evLossTotal = 0
    let freqDiffSum = 0

    for (const hand of hands) {
      counts.best += hand.best
      counts.correct += hand.correct
      counts.inaccuracy += hand.inaccuracy
      counts.mistake += hand.mistake
      counts.blunder += hand.blunder
      movesCount += hand.moves
      scoreSum += hand.score
      evLossTotal += hand.evLoss
      freqDiffSum += hand.freqDiff
      const key = hand.potType.toLowerCase()
      const pot = potTotals.get(key) ?? { hands: 0, moves: 0, score: 0, evLoss: 0 }
      pot.hands++
      pot.moves += hand.moves
      pot.score += hand.score
      pot.evLoss += hand.evLoss
      potTotals.set(key, pot)
    }

    const mistakesCount = counts.mistake + counts.blunder
    const potTypes: Array<{ key: 'SRP' | '3bet' | '4bet' | '5bet' | 'iso' | 'limp'; label: string }> = [
      { key: 'SRP', label: '单次加注底池 (SRP)' },
      { key: '3bet', label: '3bet' },
      { key: '4bet', label: '4bet' },
      { key: '5bet', label: '5bet' },
      { key: 'iso', label: '隔离 (iso)' },
      { key: 'limp', label: '溜入 (limp)' },
    ]

    return {
      handsCount: hands.length,
      movesCount,
      mistakesCount,
      gtoScoreAvg: movesCount ? Number((scoreSum / movesCount).toFixed(1)) : 0,
      evLossTotal: Number(evLossTotal.toFixed(2)),
      evLossAvg: movesCount ? Number((evLossTotal / movesCount).toFixed(2)) : 0,
      evLossPerMistake: mistakesCount ? Number((evLossTotal / mistakesCount).toFixed(2)) : 0,
      freqDiffAvg: movesCount ? Number((freqDiffSum / movesCount).toFixed(2)) : 0,
      gradingCounts: counts,
      byPotType: potTypes.map(({ key, label }) => {
        const pot = potTotals.get(key.toLowerCase())
        return {
          potType: key,
          label,
          handsCount: pot?.hands ?? 0,
          gtoScoreAvg: pot?.moves ? Number((pot.score / pot.moves).toFixed(1)) : 0,
          evLossTotal: Number((pot?.evLoss ?? 0).toFixed(2)),
        }
      }),
      scoreProgression: hands.filter(({ moves }) => moves > 0).slice(-100).map(({ score, moves }, i) => ({
        handIndex: i + 1,
        gtoScore: Number((score / moves).toFixed(1)),
      })),
    }
  }

  listRangeBuilderAttempts(userKey: string, opts?: { limit?: number }): RangeBuilderAttemptRecord[] {
    const userId = this.ownerId(userKey)
    return this.db
      .select()
      .from(rangeBuilderAttempts)
      .where(eq(rangeBuilderAttempts.userId, userId))
      .orderBy(desc(rangeBuilderAttempts.createdAt))
      .limit(opts?.limit ?? 50)
      .all()
      .map(mapRangeAttempt)
  }

  saveRangeBuilderAttempt(
    userKey: string,
    input: Omit<RangeBuilderAttemptRecord, 'id' | 'userId' | 'createdAt'>,
  ): RangeBuilderAttemptRecord {
    const userId = requireUserId(this.db, userKey)
    const row = this.db
      .insert(rangeBuilderAttempts)
      .values({
        userId,
        gametype: input.gametype,
        depth: input.depth,
        spotKey: input.spotKey,
        difficulty: input.difficulty,
        accuracyPct: input.accuracyPct,
        userGridJson: input.userGridJson,
        createdAt: Date.now(),
      })
      .returning()
      .get()!
    return mapRangeAttempt(row)
  }

  listRangeStrategies(userKey: string): RangeStrategyRecord[] {
    const userId = this.ownerId(userKey)
    return this.db.select().from(rangeStrategies)
      .where(eq(rangeStrategies.userId, userId))
      .orderBy(desc(rangeStrategies.updatedAt), asc(rangeStrategies.id))
      .all()
      .map(mapRangeStrategy)
  }

  createRangeStrategy(userKey: string, input: RangeStrategyInput): RangeStrategyRecord {
    const now = Date.now()
    const userId = requireUserId(this.db, userKey)
    const row = this.db.insert(rangeStrategies).values({ ...input, userId, createdAt: now, updatedAt: now }).returning().get()!
    return mapRangeStrategy(row)
  }

  updateRangeStrategy(userKey: string, id: string, input: Partial<RangeStrategyInput>): RangeStrategyRecord | null {
    const userId = this.ownerId(userKey)
    const existing = and(eq(rangeStrategies.userId, userId), recordId(rangeStrategies.id, rangeStrategies.legacyId, id))
    const row = this.db.update(rangeStrategies)
      .set({ ...input, updatedAt: Date.now() })
      .where(existing)
      .returning()
      .get()
    return row ? mapRangeStrategy(row) : null
  }
}
