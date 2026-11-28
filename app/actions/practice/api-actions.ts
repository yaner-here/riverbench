import { requireActorUser, StorageKey } from '../../middleware/storage.ts'
import type { AppContext } from '../../router.ts'
import { json, readJsonBody, parseClampedInt } from '../workbench-api/request.ts'

const VALID_PRACTICE_GRADES = new Set(['best', 'correct', 'inaccuracy', 'mistake', 'blunder'])

function practiceWriteId(value: unknown): string | undefined {
  if (value === undefined) return
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('练习记录 ID 必须为 UUID v4。')
  }
  return value.toLowerCase()
}

export const practiceActions = {
  practiceDrillsList(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const q = context.url.searchParams
    const drills = storage.practice.listDrills(actor.user.id, {
      type: (q.get('type') as any) ?? 'all',
      format: q.get('format') ?? 'any',
      starredOnly: q.get('starred') === 'true',
      tag: q.get('tag') ?? undefined,
    })
    const totals = q.get('with_totals') === 'true' ? storage.practice.getPracticeTotals(actor.user.id) : undefined
    return json({ results: drills, totals })
  },

  async practiceDrillsCreate(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const body = await readJsonBody(context.request)
      if (
        body.tags !== undefined &&
        (!Array.isArray(body.tags) || !body.tags.every((t: unknown) => typeof t === 'string'))
      ) {
        return json({ error: 'tags 必须为字符串数组。' }, 400)
      }
      const created = storage.practice.createDrill(actor.user.id, {
        name: String(body.name || '未命名练习预设'),
        format: (body.format as any) ?? 'Cash',
        tags: Array.isArray(body.tags) ? body.tags : [],
        starred: Boolean(body.starred),
        sortOrder: Number(body.sortOrder ?? 0),
        configJson: typeof body.configJson === 'string' ? body.configJson : JSON.stringify(body.config ?? {}),
      })
      return json(created, 201)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '创建预设失败。' }, 400)
    }
  },

  async practiceDrillsUpdate(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const body = await readJsonBody(context.request)
      if (body.name !== undefined && typeof body.name !== 'string') {
        return json({ error: 'name 必须为字符串。' }, 400)
      }
      if (body.format !== undefined && typeof body.format !== 'string') {
        return json({ error: 'format 必须为字符串。' }, 400)
      }
      if (
        body.tags !== undefined &&
        (!Array.isArray(body.tags) || !body.tags.every((t: unknown) => typeof t === 'string'))
      ) {
        return json({ error: 'tags 必须为字符串数组。' }, 400)
      }
      if (body.starred !== undefined && typeof body.starred !== 'boolean') {
        return json({ error: 'starred 必须为布尔值。' }, 400)
      }
      if (body.sortOrder !== undefined && (typeof body.sortOrder !== 'number' || !Number.isFinite(body.sortOrder))) {
        return json({ error: 'sortOrder 必须为数字。' }, 400)
      }
      if (
        body.config !== undefined &&
        (!body.config || typeof body.config !== 'object' || Array.isArray(body.config))
      ) {
        return json({ error: 'config 必须为对象。' }, 400)
      }
      const id = (context.params as { id: string }).id
      const updated = storage.practice.updateDrill(actor.user.id, id, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.format !== undefined ? { format: body.format as any } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
        ...(body.starred !== undefined ? { starred: body.starred } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
        ...(body.config !== undefined ? { configJson: JSON.stringify(body.config) } : {}),
      })
      return updated ? json(updated) : json({ error: '未找到预设。' }, 404)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '更新预设失败。' }, 400)
    }
  },

  practiceDrillsDelete(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const ok = storage.practice.deleteDrill(actor.user.id, (context.params as { id: string }).id)
    return ok ? json({ ok: true }) : json({ error: '未找到或无权删除。' }, 404)
  },

  practiceSessionsList(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const q = context.url.searchParams
    const rows = storage.practice.listSessions(actor.user.id, {
      format: q.get('format') ?? 'any',
      starredOnly: q.get('starred') === 'true',
      limit: parseClampedInt(q.get('limit'), 100, 1, 500),
    })
    return json({ results: rows })
  },

  async practiceSessionsCreate(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const b = await readJsonBody(context.request)
      const created = storage.practice.createSessionRecord(actor.user.id, {
        drillId: b.drillId ?? null,
        name: String(b.name || 'Practice Session'),
        format: String(b.format || 'Cash'),
        handsCount: Number(b.handsCount ?? 0),
        movesCount: Number(b.movesCount ?? 0),
        mistakesCount: Number(b.mistakesCount ?? 0),
        gtoScoreAvg: Number(b.gtoScoreAvg ?? 0),
        evLossTotal: Number(b.evLossTotal ?? 0),
        evLossAvg: Number(b.evLossAvg ?? 0),
        freqDiffAvg: Number(b.freqDiffAvg ?? 0),
        starred: Boolean(b.starred),
        gradingCounts: b.gradingCounts ?? { best: 0, correct: 0, inaccuracy: 0, mistake: 0, blunder: 0 },
      }, practiceWriteId(b.id))
      return json(created, 201)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '创建 Session 失败。' }, 400)
    }
  },

  async practiceSessionsPatch(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const b = await readJsonBody(context.request)
      if (typeof b.id !== 'string' || !b.id.trim()) {
        return json({ error: '缺少有效的 session id。' }, 400)
      }
      if (b.starred !== undefined && typeof b.starred !== 'boolean') {
        return json({ error: 'starred 必须为布尔值。' }, 400)
      }
      if (b.name !== undefined && typeof b.name !== 'string') {
        return json({ error: 'name 必须为字符串。' }, 400)
      }
      const updated = storage.practice.updateSession(actor.user.id, b.id, {
        ...(b.starred !== undefined ? { starred: b.starred } : {}),
        ...(b.name !== undefined ? { name: b.name } : {}),
      })
      return updated ? json({ ok: true, session: updated }) : json({ error: '未找到 Session。' }, 404)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '更新 Session 失败。' }, 400)
    }
  },

  practiceTags(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const drills = storage.practice.listDrills(actor.user.id, { type: 'all' })
    const tags = [...new Set(drills.flatMap((d) => d.tags))]
    return json({ tags })
  },

  practiceHandsList(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const q = context.url.searchParams
    const res = storage.practice.listPracticeHands(actor.user.id, {
      sessionId: q.get('sessionId') ?? undefined,
      format: q.get('format') ?? 'any',
      potType: q.get('ffph_shortcut_type') ?? q.get('potType') ?? 'any',
      heroPos: q.get('heroPos') ?? 'any',
      grade: q.get('grade') ?? 'any',
      starredOnly: q.get('starred') === 'true',
      handClass: q.get('hand') ?? undefined,
      limit: parseClampedInt(q.get('limit'), 100, 1, 500),
      offset: parseClampedInt(q.get('offset'), 0, 0),
    })
    return json(res)
  },

  async practiceHandsCreate(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const b = await readJsonBody(context.request)
      if (typeof b.sessionId !== 'string' || !b.sessionId.trim()) {
        return json({ error: '必须提供有效的练习场次 sessionId。' }, 400)
      }
      if (typeof b.grade !== 'string' || !VALID_PRACTICE_GRADES.has(b.grade)) {
        return json({ error: '无效的评分 grade。' }, 400)
      }
      if (typeof b.holeCards !== 'string' || b.holeCards.trim().length < 4) {
        return json({ error: '必须提供有效的练习手牌 holeCards。' }, 400)
      }
      for (const numKey of ['gtoScore', 'evLossBb', 'evLossPotPct', 'freqDiffPct'] as const) {
        if (b[numKey] !== undefined && (typeof b[numKey] !== 'number' || !Number.isFinite(b[numKey]))) {
          return json({ error: `${numKey} 必须为有效数字。` }, 400)
        }
      }
      const created = storage.practice.recordPracticeHand(actor.user.id, {
        sessionId: b.sessionId.trim(),
        handId: practiceWriteId(b.handId),
        format: String(b.format || 'Cash'),
        potType: String(b.potType || 'SRP'),
        heroPos: String(b.heroPos || 'BTN'),
        holeCards: b.holeCards.trim(),
        board: String(b.board || ''),
        grade: b.grade as any,
        gtoScore: b.gtoScore ?? 0,
        evLossBb: b.evLossBb ?? 0,
        evLossPotPct: b.evLossPotPct ?? 0,
        freqDiffPct: b.freqDiffPct ?? 0,
        actionsJson: typeof b.actionsJson === 'string' ? b.actionsJson : JSON.stringify(b.actions ?? []),
        spotUrl: String(b.spotUrl || '/solutions?strategy_view=strategy'),
        starred: Boolean(b.starred),
      }, practiceWriteId(b.id))
      return json(created, 201)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '保存练习手牌失败。' }, 400)
    }
  },

  async practiceHandsPatch(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const b = await readJsonBody(context.request)
      if (typeof b.id !== 'string' || !b.id.trim()) {
        return json({ error: '缺少有效的手牌 id。' }, 400)
      }
      if (typeof b.starred !== 'boolean') {
        return json({ error: 'starred 必须为布尔值。' }, 400)
      }
      const ok = storage.practice.togglePracticeHandStar(actor.user.id, b.id, b.starred)
      return ok ? json({ ok: true }) : json({ error: '未找到手牌。' }, 404)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '更新手牌状态失败。' }, 400)
    }
  },

  practiceHandsTotals(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    const fmt = context.url.searchParams.get('format') ?? 'any'
    return json(storage.practice.getPracticeTotals(actor.user.id, { format: fmt }))
  },

  rangeBuilderGet(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    const storage = context.get(StorageKey)
    return json({ attempts: storage.practice.listRangeBuilderAttempts(actor.user.id) })
  },

  async rangeBuilderPost(context: AppContext) {
    const actor = requireActorUser(context)
    if (!actor.ok) return actor.response
    try {
      const storage = context.get(StorageKey)
      const b = await readJsonBody(context.request)
      const saved = storage.practice.saveRangeBuilderAttempt(actor.user.id, {
        gametype: String(b.gametype || 'Cash6mGeneral_6mNL25R25'),
        depth: String(b.depth || '100'),
        spotKey: String(b.spotKey || ''),
        difficulty: (b.difficulty as any) ?? 'medium',
        accuracyPct: Number(b.accuracyPct ?? 0),
        userGridJson: typeof b.userGridJson === 'string' ? b.userGridJson : JSON.stringify(b.userGrid ?? {}),
      })
      return json(saved, 201)
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : '保存范围训练结果失败。' }, 400)
    }
  },
}
