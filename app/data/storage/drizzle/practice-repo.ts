import { and, asc, desc, eq, ne, or, sql } from 'drizzle-orm'

import type {
  PracticeDrillRecord,
  PracticeHandFilter,
  PracticeHandRecord,
  PracticeSessionRecord,
  PracticeStatsOverview,
  RangeBuilderAttemptRecord,
} from '../../public/practice-records.ts'
import type { IPracticeRepository } from '../interfaces.ts'
import type { WorkbenchDb } from './connection.ts'
import { practiceDrills, practiceHands, practiceSessions, rangeBuilderAttempts } from './schema.ts'

function mapDrill(r: typeof practiceDrills.$inferSelect): PracticeDrillRecord {
  return {
    id: r.id,
    userId: r.userId,
    isPublic: r.isPublic === 1,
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
    id: r.id,
    userId: r.userId,
    drillId: r.drillId,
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

function mapPracticeHand(r: typeof practiceHands.$inferSelect): PracticeHandRecord {
  return {
    id: r.id,
    userId: r.userId,
    sessionId: r.sessionId,
    handId: r.handId ?? undefined,
    format: r.format,
    potType: r.potType,
    heroPos: r.heroPos,
    holeCards: r.holeCards,
    board: r.board,
    grade: r.grade as PracticeHandRecord['grade'],
    gtoScore: r.gtoScore,
    evLossBb: r.evLossBb,
    evLossPotPct: r.evLossPotPct,
    freqDiffPct: r.freqDiffPct,
    actionsJson: r.actionsJson,
    spotUrl: r.spotUrl,
    starred: r.starred === 1,
    createdAt: r.createdAt,
  }
}

function handKey(record: Pick<PracticeHandRecord, 'id' | 'sessionId'> & { handId?: string | null }): string {
  return record.handId ? `${record.sessionId}:${record.handId}` : record.id
}

function matchesHoleCardsQuery(holeCards: string, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase().replace(/\s+/g, '')
  if (!q) return true
  const hole = (holeCards || '').replace(/\s+/g, '').toLowerCase()
  if (hole.includes(q)) return true
  if (hole.length >= 4) {
    const r1 = hole[0]!
    const s1 = hole[1]!
    const r2 = hole[2]!
    const s2 = hole[3]!
    if (r1 === r2) {
      if (`${r1}${r2}` === q) return true
    } else {
      const suffix = s1 === s2 ? 's' : 'o'
      const patterns = [`${r1}${r2}`, `${r2}${r1}`, `${r1}${r2}${suffix}`, `${r2}${r1}${suffix}`]
      if (patterns.includes(q)) return true
    }
  }
  return false
}

export class DrizzlePracticeRepository implements IPracticeRepository {
  constructor(private readonly db: WorkbenchDb) {}

  listDrills(
    userId: string,
    opts?: { type?: 'my' | 'public' | 'all'; format?: string; starredOnly?: boolean; tag?: string },
  ): PracticeDrillRecord[] {
    const scopeCond =
      opts?.type === 'public'
        ? eq(practiceDrills.isPublic, 1)
        : opts?.type === 'my'
          ? and(eq(practiceDrills.userId, userId), eq(practiceDrills.isPublic, 0))
          : or(eq(practiceDrills.isPublic, 1), eq(practiceDrills.userId, userId))

    const conds = [scopeCond!]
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
        gtoScoreAvg: practiceSessions.gtoScoreAvg,
      })
      .from(practiceSessions)
      .where(eq(practiceSessions.userId, userId))
      .all()
    if (userSessions.length > 0) {
      const agg = new Map<string, { hands: number; moves: number; weightedScore: number }>()
      for (const s of userSessions) {
        if (!s.drillId || s.handsCount <= 0) continue
        const cur = agg.get(s.drillId) ?? { hands: 0, moves: 0, weightedScore: 0 }
        cur.hands += s.handsCount
        cur.moves += s.movesCount
        cur.weightedScore += s.gtoScoreAvg * s.movesCount
        agg.set(s.drillId, cur)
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
    userId: string,
    input: Omit<
      PracticeDrillRecord,
      'id' | 'userId' | 'isPublic' | 'handsPlayed' | 'avgGtoScore' | 'createdAt' | 'updatedAt'
    >,
  ): PracticeDrillRecord {
    const now = Date.now()
    const id = crypto.randomUUID()
    this.db
      .insert(practiceDrills)
      .values({
        id,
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
      .run()
    return mapDrill(this.db.select().from(practiceDrills).where(eq(practiceDrills.id, id)).get()!)
  }

  updateDrill(
    userId: string,
    id: string,
    patch: Partial<Pick<PracticeDrillRecord, 'name' | 'format' | 'tags' | 'starred' | 'sortOrder' | 'configJson'>>,
  ): PracticeDrillRecord | null {
    const existing = this.db
      .select()
      .from(practiceDrills)
      .where(and(eq(practiceDrills.id, id), eq(practiceDrills.userId, userId)))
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
    this.db
      .update(practiceDrills)
      .set({
        ...updateFields,
        updatedAt: now,
      })
      .where(and(eq(practiceDrills.id, id), eq(practiceDrills.userId, userId)))
      .run()
    return mapDrill(this.db.select().from(practiceDrills).where(eq(practiceDrills.id, id)).get()!)
  }

  deleteDrill(userId: string, id: string): boolean {
    const deleted = this.db
      .delete(practiceDrills)
      .where(and(eq(practiceDrills.id, id), eq(practiceDrills.userId, userId)))
      .returning({ id: practiceDrills.id })
      .all()
    return deleted.length > 0
  }

  listSessions(
    userId: string,
    opts?: { format?: string; starredOnly?: boolean; limit?: number },
  ): PracticeSessionRecord[] {
    const conds = [eq(practiceSessions.userId, userId)]
    if (opts?.format && opts.format !== 'any') {
      conds.push(sql`lower(${practiceSessions.format}) = ${opts.format.toLowerCase()}`)
    }
    if (opts?.starredOnly) conds.push(eq(practiceSessions.starred, 1))
    return this.db
      .select()
      .from(practiceSessions)
      .where(and(...conds))
      .orderBy(desc(practiceSessions.createdAt))
      .limit(opts?.limit ?? 100)
      .all()
      .map(mapSession)
  }

  createSessionRecord(
    userId: string,
    input: Omit<PracticeSessionRecord, 'id' | 'userId' | 'createdAt'>,
    id: string = crypto.randomUUID(),
  ): PracticeSessionRecord {
    const createdAt = Date.now()
    const created = this.db
      .insert(practiceSessions)
      .values({
        id,
        userId,
        drillId: input.drillId,
        name: input.name,
        format: input.format,
        handsCount: input.handsCount,
        movesCount: input.movesCount,
        mistakesCount: input.mistakesCount,
        gtoScoreAvg: input.gtoScoreAvg,
        evLossTotal: input.evLossTotal,
        evLossAvg: input.evLossAvg,
        freqDiffAvg: input.freqDiffAvg,
        starred: input.starred ? 1 : 0,
        gradingCountsJson: JSON.stringify(input.gradingCounts),
        createdAt,
      })
      .onConflictDoNothing({ target: practiceSessions.id })
      .returning()
      .get()
    const session = created ?? this.db.select().from(practiceSessions)
      .where(and(eq(practiceSessions.id, id), eq(practiceSessions.userId, userId))).get()
    if (!session) throw new Error('无法创建练习场次。')
    return mapSession(session)
  }

  updateSession(
    userId: string,
    id: string,
    patch: { starred?: boolean; name?: string },
  ): PracticeSessionRecord | null {
    const existing = this.db
      .select()
      .from(practiceSessions)
      .where(and(eq(practiceSessions.id, id), eq(practiceSessions.userId, userId)))
      .get()
    if (!existing) return null
    const updateFields: Partial<typeof practiceSessions.$inferInsert> = {}
    if (patch.starred !== undefined) updateFields.starred = patch.starred ? 1 : 0
    if (patch.name !== undefined && patch.name.trim()) updateFields.name = patch.name.trim()
    if (Object.keys(updateFields).length > 0) {
      this.db
        .update(practiceSessions)
        .set(updateFields)
        .where(and(eq(practiceSessions.id, id), eq(practiceSessions.userId, userId)))
        .run()
    }
    const updated = this.db
      .select()
      .from(practiceSessions)
      .where(and(eq(practiceSessions.id, id), eq(practiceSessions.userId, userId)))
      .get()
    return updated ? mapSession(updated) : null
  }

  toggleSessionStar(userId: string, id: string, starred: boolean): boolean {
    return this.updateSession(userId, id, { starred }) !== null
  }

  private addSessionDecision(sessionRow: typeof practiceSessions.$inferSelect, added: typeof practiceHands.$inferSelect) {
    const { userId, id: sessionId, drillId } = sessionRow
    const h = practiceHands
    const sessionHands = and(eq(h.userId, userId), eq(h.sessionId, sessionId))
    const tracked = sessionRow.scoreSum !== null
    // Rebuild legacy totals once without deriving sums from rounded averages.
    const decisions = tracked ? [added] : this.db.select({
      id: h.id, sessionId: h.sessionId, handId: h.handId,
      grade: h.grade, gtoScore: h.gtoScore, evLossBb: h.evLossBb, freqDiffPct: h.freqDiffPct,
    }).from(h).where(sessionHands).all()
    const counts = tracked
      ? JSON.parse(sessionRow.gradingCountsJson) as PracticeSessionRecord['gradingCounts']
      : { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
    let scoreSum = sessionRow.scoreSum ?? 0
    let evLossSum = sessionRow.evLossSum ?? 0
    let freqDiffSum = sessionRow.freqDiffSum ?? 0
    for (const decision of decisions) {
      const grade = decision.grade as PracticeHandRecord['grade']
      if (Object.hasOwn(counts, grade)) counts[grade]++
      scoreSum += decision.gtoScore
      evLossSum += decision.evLossBb
      freqDiffSum += decision.freqDiffPct
    }
    const priorMove = tracked && added.handId && this.db.select({ id: h.id }).from(h)
      .where(and(sessionHands, eq(h.handId, added.handId), ne(h.id, added.id))).get()
    const handsCount = tracked
      ? sessionRow.handsCount + (priorMove ? 0 : 1)
      : new Set(decisions.map(handKey)).size
    const n = (tracked ? sessionRow.movesCount : 0) + decisions.length
    const mistakesCount = counts.mistake + counts.blunder

    this.db
      .update(practiceSessions)
      .set({
        handsCount,
        movesCount: n,
        mistakesCount,
        gtoScoreAvg: Number((scoreSum / n).toFixed(1)),
        evLossTotal: Number(evLossSum.toFixed(2)),
        evLossAvg: Number((evLossSum / n).toFixed(2)),
        freqDiffAvg: Number((freqDiffSum / n).toFixed(1)),
        scoreSum, evLossSum, freqDiffSum,
        gradingCountsJson: JSON.stringify(counts),
      })
      .where(and(eq(practiceSessions.id, sessionId), eq(practiceSessions.userId, userId)))
      .run()

    if (drillId) {
      const s = practiceSessions
      const totals = this.db.select({
        hands: sql<number>`sum(${s.handsCount})`,
        moves: sql<number>`sum(${s.movesCount})`,
        score: sql<number>`sum(${s.gtoScoreAvg} * ${s.movesCount})`,
      }).from(s).where(and(eq(s.userId, userId), eq(s.drillId, drillId))).get()!
      this.db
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

  listPracticeHands(userId: string, filter?: PracticeHandFilter): { rows: PracticeHandRecord[]; total: number } {
    const conds = [eq(practiceHands.userId, userId)]
    if (filter?.sessionId) conds.push(eq(practiceHands.sessionId, filter.sessionId))
    if (filter?.format && filter.format !== 'any') {
      conds.push(sql`lower(${practiceHands.format}) = ${filter.format.toLowerCase()}`)
    }
    if (filter?.potType && filter.potType !== 'any') conds.push(eq(practiceHands.potType, filter.potType))
    if (filter?.heroPos && filter.heroPos !== 'any') conds.push(eq(practiceHands.heroPos, filter.heroPos))
    if (filter?.grade && filter.grade !== 'any') conds.push(eq(practiceHands.grade, filter.grade))
    if (filter?.starredOnly) conds.push(eq(practiceHands.starred, 1))

    let rows = this.db
      .select()
      .from(practiceHands)
      .where(and(...conds))
      .orderBy(desc(practiceHands.createdAt))
      .all()
      .map(mapPracticeHand)

    if (filter?.handClass?.trim()) {
      const target = filter.handClass
      rows = rows.filter((h) => matchesHoleCardsQuery(h.holeCards, target))
    }
    const total = rows.length
    const offset = filter?.offset ?? 0
    const limit = filter?.limit ?? 100
    return { rows: rows.slice(offset, offset + limit), total }
  }

  recordPracticeHand(
    userId: string,
    input: Omit<PracticeHandRecord, 'id' | 'userId' | 'createdAt'>,
    id: string = crypto.randomUUID(),
  ): PracticeHandRecord {
    const sid = typeof input.sessionId === 'string' ? input.sessionId.trim() : ''
    if (!sid) {
      throw new Error('必须提供有效的练习场次 sessionId。')
    }
    const createdAt = Date.now()
    return this.db.transaction(() => {
      const sess = this.db
        .select()
        .from(practiceSessions)
        .where(and(eq(practiceSessions.id, sid), eq(practiceSessions.userId, userId)))
        .get()
      if (!sess) {
        throw new Error('无效的练习场次 sessionId。')
      }
      const created = this.db
        .insert(practiceHands)
        .values({
          id,
          userId,
          sessionId: sid,
          handId: input.handId,
          format: input.format,
          potType: input.potType,
          heroPos: input.heroPos,
          holeCards: input.holeCards,
          board: input.board,
          grade: input.grade,
          gtoScore: input.gtoScore,
          evLossBb: input.evLossBb,
          evLossPotPct: input.evLossPotPct,
          freqDiffPct: input.freqDiffPct,
          actionsJson: input.actionsJson,
          spotUrl: input.spotUrl,
          starred: input.starred ? 1 : 0,
          createdAt,
        })
        .onConflictDoNothing({ target: practiceHands.id })
        .returning()
        .get()
      if (created) {
        this.addSessionDecision(sess, created)
        return mapPracticeHand(created)
      }
      const saved = this.db.select().from(practiceHands).where(and(
        eq(practiceHands.id, id), eq(practiceHands.userId, userId), eq(practiceHands.sessionId, sid),
      )).get()
      if (!saved) throw new Error('无法保存练习记录。')
      return mapPracticeHand(saved)
    })
  }

  togglePracticeHandStar(userId: string, id: string, starred: boolean): boolean {
    const updated = this.db
      .update(practiceHands)
      .set({ starred: starred ? 1 : 0 })
      .where(and(eq(practiceHands.id, id), eq(practiceHands.userId, userId)))
      .returning({ id: practiceHands.id })
      .all()
    return updated.length > 0
  }

  getPracticeTotals(userId: string, opts?: { format?: string }): PracticeStatsOverview {
    const conds = [eq(practiceHands.userId, userId)]
    if (opts?.format && opts.format !== 'any') {
      conds.push(sql`lower(${practiceHands.format}) = ${opts.format.toLowerCase()}`)
    }
    const hands = this.db
      .select()
      .from(practiceHands)
      .where(and(...conds))
      .orderBy(asc(practiceHands.createdAt))
      .all()
      .map(mapPracticeHand)

    const counts = { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 }
    let scoreSum = 0
    let evLossTotal = 0
    let freqDiffSum = 0
    const handScores = new Map<string, { score: number; moves: number }>()

    for (const h of hands) {
      if (Object.hasOwn(counts, h.grade)) counts[h.grade] += 1
      scoreSum += h.gtoScore
      evLossTotal += h.evLossBb
      freqDiffSum += h.freqDiffPct
      const key = handKey(h)
      const summary = handScores.get(key) ?? { score: 0, moves: 0 }
      summary.score += h.gtoScore
      summary.moves++
      handScores.set(key, summary)
    }

    const mistakesCount = counts.mistake + counts.blunder
    const n = hands.length || 1
    const potTypes: Array<{ key: 'SRP' | '3bet' | '4bet' | '5bet' | 'iso' | 'limp'; label: string }> = [
      { key: 'SRP', label: '单次加注底池 (SRP)' },
      { key: '3bet', label: '3bet' },
      { key: '4bet', label: '4bet' },
      { key: '5bet', label: '5bet' },
      { key: 'iso', label: '隔离 (iso)' },
      { key: 'limp', label: '溜入 (limp)' },
    ]

    return {
      handsCount: handScores.size,
      movesCount: hands.length,
      mistakesCount,
      gtoScoreAvg: hands.length ? Number((scoreSum / n).toFixed(1)) : 0,
      evLossTotal: Number(evLossTotal.toFixed(2)),
      evLossAvg: hands.length ? Number((evLossTotal / n).toFixed(2)) : 0,
      evLossPerMistake: mistakesCount ? Number((evLossTotal / mistakesCount).toFixed(2)) : 0,
      freqDiffAvg: hands.length ? Number((freqDiffSum / n).toFixed(2)) : 0,
      gradingCounts: counts,
      byPotType: potTypes.map(({ key, label }) => {
        const sub = hands.filter((h) => h.potType.toLowerCase() === key.toLowerCase())
        return {
          potType: key,
          label,
          handsCount: new Set(sub.map(handKey)).size,
          gtoScoreAvg: sub.length
            ? Number((sub.reduce((s, x) => s + x.gtoScore, 0) / sub.length).toFixed(1))
            : 0,
          evLossTotal: Number(sub.reduce((s, x) => s + x.evLossBb, 0).toFixed(2)),
        }
      }),
      scoreProgression: Array.from(handScores.values()).slice(-100).map(({ score, moves }, i) => ({
        handIndex: i + 1,
        gtoScore: Number((score / moves).toFixed(1)),
      })),
    }
  }

  listRangeBuilderAttempts(userId: string, opts?: { limit?: number }): RangeBuilderAttemptRecord[] {
    return this.db
      .select()
      .from(rangeBuilderAttempts)
      .where(eq(rangeBuilderAttempts.userId, userId))
      .orderBy(desc(rangeBuilderAttempts.createdAt))
      .limit(opts?.limit ?? 50)
      .all()
      .map((r) => ({
        id: r.id,
        userId: r.userId,
        gametype: r.gametype,
        depth: r.depth,
        spotKey: r.spotKey,
        difficulty: r.difficulty as RangeBuilderAttemptRecord['difficulty'],
        accuracyPct: r.accuracyPct,
        userGridJson: r.userGridJson,
        createdAt: r.createdAt,
      }))
  }

  saveRangeBuilderAttempt(
    userId: string,
    input: Omit<RangeBuilderAttemptRecord, 'id' | 'userId' | 'createdAt'>,
  ): RangeBuilderAttemptRecord {
    const id = crypto.randomUUID()
    const createdAt = Date.now()
    this.db
      .insert(rangeBuilderAttempts)
      .values({
        id,
        userId,
        gametype: input.gametype,
        depth: input.depth,
        spotKey: input.spotKey,
        difficulty: input.difficulty,
        accuracyPct: input.accuracyPct,
        userGridJson: input.userGridJson,
        createdAt,
      })
      .run()
    return { ...input, id, userId, createdAt }
  }
}
