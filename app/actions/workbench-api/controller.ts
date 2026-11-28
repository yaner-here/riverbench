import { createController } from 'remix/router'

import { importMultiFormatHands } from '../../data/hand-history-importer.ts'
import type { HandHistoryFilter } from '../../data/storage/interfaces.ts'
import { toPublicUser } from '../../data/storage/drizzle/user-repo.ts'
import { DEFAULT_DASHBOARD_TILES } from '../../data/storage/index.ts'
import {
  logoutCookie,
  requireActorUser,
  sessionCookie,
  StorageKey,
  AuthKey,
} from '../../middleware/storage.ts'
import type { AppContext } from '../../router.ts'
import { routes } from '../../routes.ts'
import { analyzePreflopActions, inferPlayersCountFromGametype, matchesSampledPreflopSpot } from '../study/public/study-types.ts'
import { prepareLivePreflop } from './live-preflop.ts'

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  })
}

async function readJsonBody(request: Request): Promise<Record<string, any>> {
  const parsed = await request.json().catch(() => null)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('需要有效 JSON 对象。')
  }
  return parsed as Record<string, any>
}

async function readJsonOrForm(request: Request): Promise<{ isForm: boolean; data: Record<string, any> }> {
  const ct = request.headers.get('content-type') ?? ''
  if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
    const fd = await request.formData()
    const out: Record<string, any> = {}
    for (const [k, v] of fd.entries()) {
      out[k] = v
    }
    return { isForm: true, data: out }
  }
  return { isForm: false, data: await readJsonBody(request) }
}

function parseClampedInt(raw: unknown, fallback: number, min: number, max?: number): number {
  if (raw === null || raw === undefined || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  const truncated = Math.trunc(n)
  const lo = Math.max(min, truncated)
  return max !== undefined ? Math.min(max, lo) : lo
}

const VALID_PRACTICE_GRADES = new Set(['best', 'correct', 'inaccuracy', 'mistake', 'blunder'])

function practiceWriteId(value: unknown): string | undefined {
  if (value === undefined) return
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('练习记录 ID 必须为 UUID v4。')
  }
  return value.toLowerCase()
}

const HAND_FILTER_STRING_ARRAYS = [
  'streets',
  'potTypes',
  'heroPreflopActions',
  'heroPositions',
  'villainPositions',
  'aggression',
  'gtoResults',
  'statuses',
  'handClasses',
  'sites',
  'formats',
  'tagColors',
] as const

const HAND_FILTER_NUMBER_FIELDS = [
  'effStackMin',
  'effStackMax',
  'evLossMin',
  'evLossMax',
  'evLossPctMin',
  'evLossPctMax',
  'gtoScoreMin',
  'gtoScoreMax',
  'freqDiffMin',
  'freqDiffMax',
  'winLossMin',
  'winLossMax',
  'potMin',
  'potMax',
] as const

const HAND_FILTER_STRING_FIELDS = ['batchId', 'formatGroup', 'relPos', 'nickname', 'search', 'sortBy', 'sortDir'] as const

function parseHandHistoryFilter(raw: Record<string, any>): HandHistoryFilter {
  const out: Record<string, any> = {}
  for (const key of HAND_FILTER_STRING_ARRAYS) {
    if (raw[key] !== undefined) {
      if (!Array.isArray(raw[key]) || !raw[key].every((x: unknown) => typeof x === 'string')) {
        throw new Error(`筛选字段 ${key} 必须为字符串数组。`)
      }
      out[key] = raw[key]
    }
  }
  if (raw.playersCounts !== undefined) {
    if (!Array.isArray(raw.playersCounts) || !raw.playersCounts.every((x: unknown) => typeof x === 'number' && Number.isFinite(x))) {
      throw new Error('筛选字段 playersCounts 必须为数字数组。')
    }
    out.playersCounts = raw.playersCounts
  }
  if (raw.effStackBuckets !== undefined) {
    if (!Array.isArray(raw.effStackBuckets) || !raw.effStackBuckets.every((x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= 1)) {
      throw new Error('筛选字段 effStackBuckets 必须为正整数数组。')
    }
    out.effStackBuckets = raw.effStackBuckets
  }
  for (const key of HAND_FILTER_NUMBER_FIELDS) {
    if (raw[key] !== undefined && raw[key] !== null) {
      if (typeof raw[key] !== 'number' || !Number.isFinite(raw[key])) {
        throw new Error(`筛选字段 ${key} 必须为有效数字。`)
      }
      out[key] = raw[key]
    }
  }
  for (const key of HAND_FILTER_STRING_FIELDS) {
    if (raw[key] !== undefined && raw[key] !== null) {
      if (typeof raw[key] !== 'string') {
        throw new Error(`筛选字段 ${key} 必须为字符串。`)
      }
      out[key] = raw[key]
    }
  }
  for (const key of ['vpipOnly', 'onlySolved'] as const) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== 'boolean') {
        throw new Error(`筛选字段 ${key} 必须为布尔值。`)
      }
      out[key] = raw[key]
    }
  }
  if (raw.limit !== undefined) {
    if (typeof raw.limit !== 'number' || !Number.isFinite(raw.limit)) {
      throw new Error('limit 必须为数字。')
    }
    out.limit = parseClampedInt(raw.limit, 100, 1, 5000)
  }
  if (raw.offset !== undefined) {
    if (typeof raw.offset !== 'number' || !Number.isFinite(raw.offset)) {
      throw new Error('offset 必须为数字。')
    }
    out.offset = parseClampedInt(raw.offset, 0, 0)
  }
  return out as HandHistoryFilter
}

const AVAILABLE_HAND_COLUMNS = [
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

export default createController(routes.workbenchApi, {
  actions: {
    async authLogin(context: AppContext) {
      try {
        const storage = context.get(StorageKey)
        const { isForm, data } = await readJsonOrForm(context.request)
        const email = String(data.email ?? '').trim().toLowerCase()
        const password = String(data.password ?? '')
        if (!email || !password) {
          return json({ error: '请输入邮箱与密码。' }, 400)
        }
        const user = storage.users.findByEmail(email)
        if (!user || !Bun.password.verifySync(password, user.passwordHash)) {
          if (isForm) return Response.redirect(new URL('/login?error=invalid_credentials', context.url), 303)
          return json({ error: '邮箱或密码错误。' }, 401)
        }
        const session = storage.users.createSession(user.id, 1000 * 60 * 60 * 24 * 30)
        const headers = new Headers()
        headers.append('Set-Cookie', await sessionCookie.serialize(session.id))
        headers.append('Set-Cookie', await logoutCookie.serialize('', { maxAge: 0 }))
        headers.set('Cache-Control', 'no-store')

        if (isForm) {
          headers.set('Location', '/')
          return new Response(null, { status: 303, headers })
        }
        const settings = storage.settings.getSettings(user.id)
        headers.set('Content-Type', 'application/json')
        return new Response(JSON.stringify({ user: toPublicUser(user), settings }), {
          status: 200,
          headers,
        })
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '登录失败。' }, 400)
      }
    },

    async authRegister(context: AppContext) {
      try {
        const storage = context.get(StorageKey)
        const { isForm, data } = await readJsonOrForm(context.request)
        const email = String(data.email ?? '').trim().toLowerCase()
        const displayName = String(data.displayName ?? email.split('@')[0] ?? 'Player').trim()
        const password = String(data.password ?? '')
        if (!email || !email.includes('@') || password.length < 6) {
          return json({ error: '请输入有效邮箱且密码不少于 6 位。' }, 400)
        }
        if (storage.users.findByEmail(email)) {
          return json({ error: '该邮箱已注册。' }, 409)
        }
        const created = storage.users.createUser({
          email,
          displayName,
          passwordHash: Bun.password.hashSync(password),
          role: 'premium',
          subscriptionTier: 'elite',
          monthlyHandLimit: 100000,
        })
        const settings = storage.settings.getSettings(created.id)
        const session = storage.users.createSession(created.id, 1000 * 60 * 60 * 24 * 30)
        const headers = new Headers()
        headers.append('Set-Cookie', await sessionCookie.serialize(session.id))
        headers.append('Set-Cookie', await logoutCookie.serialize('', { maxAge: 0 }))
        headers.set('Cache-Control', 'no-store')

        if (isForm) {
          headers.set('Location', '/')
          return new Response(null, { status: 303, headers })
        }
        headers.set('Content-Type', 'application/json')
        return new Response(JSON.stringify({ user: toPublicUser(created), settings }), { status: 201, headers })
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '注册失败。' }, 400)
      }
    },

    async authLogout(context: AppContext) {
      const storage = context.get(StorageKey)
      const auth = context.get(AuthKey)
      if (auth?.sessionId) {
        storage.users.deleteSession(auth.sessionId)
      }
      const headers = new Headers()
      headers.append('Set-Cookie', await sessionCookie.serialize('', { maxAge: 0 }))
      headers.append('Set-Cookie', await logoutCookie.serialize('1'))
      // Omit "cookies" so rw_logged_out=1 persists and prevents automatic demo-user fallback;
      // rw_session is explicitly expired above with maxAge: 0.
      headers.set('Clear-Site-Data', '"cache", "storage"')
      headers.set('Cache-Control', 'no-store')
      headers.set('Content-Type', 'application/json')
      return new Response(JSON.stringify({ ok: true, redirectTo: '/login' }), { status: 200, headers })
    },

    authMe(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      return json({
        user: actor.user,
        settings: storage.settings.getSettings(actor.user.id),
        quota: storage.analysis.getQuotaUsage(actor.user.id),
      })
    },

    async tokenRefresh(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      const session = storage.users.createSession(actor.user.id, 1000 * 60 * 60 * 24 * 30)
      return new Response(JSON.stringify({ ok: true, expiresAt: session.expiresAt, user: actor.user }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'Set-Cookie': await sessionCookie.serialize(session.id),
        },
      })
    },

    accountSettingsGet(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      return json(storage.settings.getSettings(actor.user.id))
    },

    async accountSettingsPut(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const body = await readJsonBody(context.request)
        if (
          body.trainerPrefs !== undefined &&
          (!body.trainerPrefs || typeof body.trainerPrefs !== 'object' || Array.isArray(body.trainerPrefs))
        ) {
          return json({ error: 'trainerPrefs 必须为对象。' }, 400)
        }
        const updated = storage.settings.upsertSettings(actor.user.id, {
          ...(body.locale !== undefined ? { locale: body.locale } : {}),
          ...(body.variant !== undefined ? { variant: body.variant } : {}),
          ...(body.appearance !== undefined ? { appearanceJson: JSON.stringify(body.appearance) } : {}),
          ...(body.appearanceJson !== undefined ? { appearanceJson: body.appearanceJson } : {}),
          ...(body.hotkeys !== undefined ? { hotkeysJson: JSON.stringify(body.hotkeys) } : {}),
          ...(body.hotkeysJson !== undefined ? { hotkeysJson: body.hotkeysJson } : {}),
          ...(body.gameSettings !== undefined ? { gameSettingsJson: JSON.stringify(body.gameSettings) } : {}),
          ...(body.gameSettingsJson !== undefined ? { gameSettingsJson: body.gameSettingsJson } : {}),
          ...(body.dashboardTiles !== undefined ? { dashboardTilesJson: JSON.stringify(body.dashboardTiles) } : {}),
          ...(body.dashboardTilesJson !== undefined ? { dashboardTilesJson: body.dashboardTilesJson } : {}),
          ...(body.trainerPrefs !== undefined ? { trainerPrefsJson: JSON.stringify(body.trainerPrefs) } : {}),
          ...(body.trainerPrefsJson !== undefined ? { trainerPrefsJson: body.trainerPrefsJson } : {}),
        })
        return json(updated)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '保存设置失败。' }, 400)
      }
    },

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

    savedFiltersList(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      const scope = context.url.searchParams.get('scope') === 'practice' ? 'practice' : 'analyze'
      return json({ results: storage.analysis.listSavedFilters(actor.user.id, scope) })
    },

    async savedFiltersCreate(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const b = await readJsonBody(context.request)
        if (b.scope !== undefined && b.scope !== 'analyze' && b.scope !== 'practice') {
          return json({ error: 'scope 必须为 analyze 或 practice。' }, 400)
        }
        if (b.name !== undefined && typeof b.name !== 'string') {
          return json({ error: 'name 必须为字符串。' }, 400)
        }
        if (b.filterJson !== undefined && typeof b.filterJson !== 'string') {
          return json({ error: 'filterJson 必须为字符串。' }, 400)
        }
        if (b.filter !== undefined && (!b.filter || typeof b.filter !== 'object' || Array.isArray(b.filter))) {
          return json({ error: 'filter 必须为对象。' }, 400)
        }
        const created = storage.analysis.createSavedFilter(
          actor.user.id,
          b.scope === 'practice' ? 'practice' : 'analyze',
          String(b.name || 'Saved Filter'),
          typeof b.filterJson === 'string' ? b.filterJson : JSON.stringify(b.filter ?? {}),
        )
        return json(created, 201)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '保存筛选配置失败。' }, 400)
      }
    },

    savedFiltersDelete(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      const id = context.url.searchParams.get('id') ?? ''
      return storage.analysis.deleteSavedFilter(actor.user.id, id)
        ? json({ ok: true })
        : json({ error: '未找到筛选配置。' }, 404)
    },

    availableShortcuts(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      const settings = storage.settings.getSettings(actor.user.id)
      let activeIds = DEFAULT_DASHBOARD_TILES
      try {
        const savedIds: unknown = JSON.parse(settings.dashboardTilesJson)
        if (Array.isArray(savedIds)) activeIds = savedIds.filter((id) => typeof id === 'string' && id !== 'external_Deals')
      } catch {}
      return json({
        selected: activeIds,
        available: [
          'StudySolutions_lib', 'PracticeTrainer', 'AnalyzeFilesV4',
          'StudyCustomSolutions', 'PracticeRangeBuilder', 'AnalyzeHandsV4',
          'StudyCustomReports', 'PracticeDrills', 'external_HelpCenter',
          'Coaching',
          'StudySolLibSolutions', 'StudyReports', 'StudyPlansDashboard',
          'PracticeHands', 'PracticeSessions', 'PracticeStats',
          'AnalyzeHandsV4Results', 'GtoReports', 'UserAppearance',
        ],
      })
    },

    serverTime() {
      const now = Date.now()
      return json({ serverTime: now, iso: new Date(now).toISOString(), localReplica: true })
    },

    subscriptionPlan(context: AppContext) {
      const auth = context.get(AuthKey)
      const tier = auth?.user?.subscriptionTier ?? 'free'
      return json({
        plan: tier,
        status: auth?.user ? 'active' : 'guest',
        allFeaturesUnlocked: tier === 'elite',
        features:
          tier === 'elite'
            ? [
                'blockers',
                'exact_combos',
                'aggregated_reports',
                'custom_ai_solving',
                'nodelocking',
                'unlimited_preflop_postflop',
                'unlimited_hh_uploads',
              ]
            : ['preflop_preview', 'basic_tools'],
      })
    },

    async redeemCode(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const b = await readJsonBody(context.request)
        const code = String(b.code ?? '').trim().toUpperCase()
        const validCodes = new Set(['RIVER2026', 'RIVER-ELITE', 'WORKBENCH2026'])
        if (!validCodes.has(code)) {
          return json({ error: '兑换码无效或不存在（本地激活码示例：RIVER2026）。' }, 400)
        }
        const storage = context.get(StorageKey)
        const updated = storage.users.updateUser(actor.user.id, {
          subscriptionTier: 'elite',
          ...(actor.user.role !== 'admin' ? { role: 'premium' } : {}),
          monthlyHandLimit: 500000,
        })
        return json({ ok: true, code, user: updated ? toPublicUser(updated) : actor.user })
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '兑换码请求格式无效。' }, 400)
      }
    },

    accountsSettingsGet(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      return json(storage.settings.getSettings(actor.user.id))
    },

    async accountsSettingsPatch(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const body = await readJsonBody(context.request)
        if (
          body.trainerPrefs !== undefined &&
          (!body.trainerPrefs || typeof body.trainerPrefs !== 'object' || Array.isArray(body.trainerPrefs))
        ) {
          return json({ error: 'trainerPrefs 必须为对象。' }, 400)
        }
        const updated = storage.settings.upsertSettings(actor.user.id, {
          ...(body.locale !== undefined ? { locale: body.locale } : {}),
          ...(body.variant !== undefined ? { variant: body.variant } : {}),
          ...(body.appearance !== undefined ? { appearanceJson: JSON.stringify(body.appearance) } : {}),
          ...(body.hotkeys !== undefined ? { hotkeysJson: JSON.stringify(body.hotkeys) } : {}),
          ...(body.gameSettings !== undefined ? { gameSettingsJson: JSON.stringify(body.gameSettings) } : {}),
          ...(body.dashboardTiles !== undefined ? { dashboardTilesJson: JSON.stringify(body.dashboardTiles) } : {}),
          ...(body.trainerPrefs !== undefined ? { trainerPrefsJson: JSON.stringify(body.trainerPrefs) } : {}),
        })
        return json(updated)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '更新设置失败。' }, 400)
      }
    },

    gameModes(context: AppContext) {
      const storage = context.get(StorageKey)
      const q = context.url.searchParams
      const rawPlayers = q.get('players') ? Number(q.get('players')) : undefined
      const rawStackBb = q.get('stackBb') ? Number(q.get('stackBb')) : undefined
      const modes = storage.gto.listGameModes({
        variant: (q.get('variant') as any) || undefined,
        format: (q.get('format') as any) || undefined,
        gameType: q.get('gameType') || undefined,
        players: rawPlayers !== undefined && Number.isFinite(rawPlayers) ? rawPlayers : undefined,
        stackBb: rawStackBb !== undefined && Number.isFinite(rawStackBb) ? rawStackBb : undefined,
        treeStyle: q.get('treeStyle') || undefined,
      })
      return json({ results: modes })
    },

    spotSolution(context: AppContext) {
      const storage = context.get(StorageKey)
      const q = context.url.searchParams
      const gametype = q.get('gametype') ?? 'Cash6mGeneral_6mNL50R50'
      const depth = q.get('depth') ?? '100'
      const preflopActions = q.get('preflop_actions') ?? ''
      const flopActions = q.get('flop_actions') ?? ''
      const turnActions = q.get('turn_actions') ?? ''
      const riverActions = q.get('river_actions') ?? ''
      const board = q.get('board') ?? ''
      const historySpot = parseClampedInt(q.get('history_spot'), 0, 0)

      const query = { gametype, depth, preflopActions, flopActions, turnActions, riverActions, board, historySpot }
      let spot = storage.gto.getSpotSolution(query)
      const preflop = !board && !flopActions && !turnActions && !riverActions &&
        (!/^PLO/i.test(gametype) || spot?.solverSource === 'sampled_mccfr')
        ? analyzePreflopActions(preflopActions, inferPlayersCountFromGametype(gametype), Number(depth), gametype)
        : undefined
      if (spot?.solverSource === 'sampled_mccfr' && (!preflop || !matchesSampledPreflopSpot(spot, query, preflop))) {
        spot = null
      }
      const livePreflop = q.get('live_preflop') === '1' && preflop && spot?.solverSource !== 'sampled_mccfr'
        ? prepareLivePreflop(query, preflop, (ancestor) => storage.gto.getSpotSolution(ancestor))
        : undefined

      return json({
        found: !!spot,
        precomputed: !!spot,
        fallbackToClientSolver: Boolean(livePreflop) || (!spot && (!preflop || (!preflop.closed && preflop.activePositions.length === 2))),
        livePreflop,
        query,
        spot,
      })
    },

    boardUsage(context: AppContext) {
      const storage = context.get(StorageKey)
      const q = context.url.searchParams
      const items = storage.gto.listBoardUsage(
        q.get('gametype') ?? 'Cash6mGeneral_6mNL50R50',
        q.get('depth') ?? '100',
        q.get('preflop_actions') ?? undefined,
      )
      return json({ results: items })
    },

    aggregatedReports(context: AppContext) {
      const storage = context.get(StorageKey)
      const q = context.url.searchParams
      const res = storage.gto.listAggregatedReports({
        gametype: q.get('gametype') ?? 'Cash6mGeneral_6mNL50R50',
        depth: q.get('depth') ?? '100',
        preflopActions: q.get('preflop_actions') ?? undefined,
        suitClass: (q.get('suitClass') as any) ?? 'all',
        pairClass: (q.get('pairClass') as any) ?? 'all',
        connClass: (q.get('connClass') as any) ?? 'all',
        subset: (q.get('subset') as any) ?? 'all',
        highCard: q.get('highCard') ?? 'all',
        sortBy: (q.get('sortBy') as any) ?? 'flop',
        sortDir: (q.get('sortDir') as any) ?? 'desc',
        limit: parseClampedInt(q.get('limit'), 85, 1, 500),
        offset: parseClampedInt(q.get('offset'), 0, 0),
      })
      return json(res)
    },

    savedSpotsList(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      return json({ results: storage.settings.listSavedSpots(actor.user.id) })
    },

    async savedSpotsCreate(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const b = await readJsonBody(context.request)
        for (const strKey of ['name', 'gametype', 'depth', 'urlQuery', 'configJson'] as const) {
          if (b[strKey] !== undefined && typeof b[strKey] !== 'string') {
            return json({ error: `${strKey} 必须为字符串。` }, 400)
          }
        }
        if (b.config !== undefined && (!b.config || typeof b.config !== 'object' || Array.isArray(b.config))) {
          return json({ error: 'config 必须为对象。' }, 400)
        }
        if (b.starred !== undefined && typeof b.starred !== 'boolean') {
          return json({ error: 'starred 必须为布尔值。' }, 400)
        }
        const created = storage.settings.createSavedSpot(actor.user.id, {
          name: String(b.name || 'Saved Spot'),
          gametype: String(b.gametype || 'Cash6mGeneral_6mNL50R50'),
          depth: String(b.depth || '100'),
          urlQuery: String(b.urlQuery || ''),
          configJson: typeof b.configJson === 'string' ? b.configJson : JSON.stringify(b.config ?? {}),
          starred: Boolean(b.starred),
        })
        return json(created, 201)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '保存场景失败。' }, 400)
      }
    },

    savedSpotsDelete(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      return storage.settings.deleteSavedSpot(actor.user.id, (context.params as { id: string }).id)
        ? json({ ok: true })
        : json({ error: '未找到收藏场景。' }, 404)
    },

    async hhUpload(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const ct = context.headers.get('content-type') ?? ''
        let text = ''
        let filename = 'uploaded-hands.txt'
        let sourceOverride: string | undefined

        if (ct.includes('multipart/form-data')) {
          const fd = await context.request.formData()
          const files = fd.getAll('files').concat(fd.getAll('file')).filter((x): x is File => x instanceof File)
          const rawField = fd.get('text')
          sourceOverride = fd.get('source') ? String(fd.get('source')) : undefined
          if (files.length > 0) {
            if (files.some((f) => f.name.toLowerCase().endsWith('.xml'))) {
              return json({ error: '暂不支持 .xml 格式牌谱文件，请导出为 .txt 文本牌谱后上传。' }, 400)
            }
            filename = files.map((f) => f.name).join(', ').slice(0, 120)
            const parts = await Promise.all(files.map((f) => f.text()))
            text = parts.join('\n\n')
          } else if (typeof rawField === 'string') {
            text = rawField
            if (fd.get('filename')) filename = String(fd.get('filename'))
          }
        } else {
          const b = await readJsonBody(context.request)
          text = String(b.text ?? '')
          if (b.filename) filename = String(b.filename)
          if (b.source) sourceOverride = String(b.source)
        }

        if (!text.trim()) {
          return json({ error: '请提供或拖入有效的手牌历史文本。' }, 400)
        }
        if (/^\s*<\?xml\b|^\s*<session\b/i.test(text)) {
          return json({ error: '暂不支持 XML 格式牌谱，请使用 PokerStars / GGPoker / WPT / RiverBench 文本格式。' }, 400)
        }

        const imported = importMultiFormatHands(text, storage.gto, { sourceOverride })
        if (imported.hands.length === 0) {
          return json({ error: '未能解析出可回放手牌。', warnings: imported.warnings }, 400)
        }

        // Cross-batch deduplication by (site, externalHandId) per user
        const existingKeys = storage.analysis.findExistingExternalHandKeys(
          actor.user.id,
          imported.hands
            .filter((h) => Boolean(h.externalHandId))
            .map((h) => ({ site: h.site, externalHandId: h.externalHandId! })),
        )
        const batchSeen = new Set<string>()
        const uniqueHands = imported.hands.filter((h) => {
          if (!h.externalHandId) return true
          const key = `${h.site}::${h.externalHandId}`
          if (existingKeys.has(key) || batchSeen.has(key)) return false
          batchSeen.add(key)
          return true
        })
        const duplicateCount = imported.hands.length - uniqueHands.length
        const warnings = [...imported.warnings]
        if (duplicateCount > 0) {
          warnings.push(`已跳过 ${duplicateCount} 手已导入的重复手牌。`)
        }
        if (uniqueHands.length === 0) {
          return json({ error: `所选 ${duplicateCount} 手牌均已导入分析库，无需重复上传。`, warnings, duplicateCount }, 409)
        }

        // Monthly quota enforcement before persisting
        const quota = storage.analysis.getQuotaUsage(actor.user.id)
        if (quota.usedHands + uniqueHands.length > quota.limitHands) {
          const remaining = Math.max(0, quota.limitHands - quota.usedHands)
          return json(
            {
              error: `本月分析配额不足：剩余 ${remaining} 手，本次需导入 ${uniqueHands.length} 手（月度上限 ${quota.limitHands} 手）。`,
              quota,
            },
            403,
          )
        }

        const solvedUnique = uniqueHands.filter((h) => h.status === 'solved')
        const gradedCount = solvedUnique.length
        const avgGtoScore = gradedCount
          ? Number((solvedUnique.reduce((s, h) => s + h.gtoScore, 0) / gradedCount).toFixed(1))
          : 0
        const netWonBb = Number(uniqueHands.reduce((s, h) => s + h.winLossBb, 0).toFixed(2))
        const allInEvBb = Number(uniqueHands.reduce((s, h) => s + (h.allInEvBb ?? h.winLossBb), 0).toFixed(2))

        const batch = storage.analysis.createBatch(actor.user.id, {
          source: imported.summary.source,
          filename,
          handCount: uniqueHands.length,
          gradedCount,
          avgGtoScore,
          netWonBb,
          allInEvBb,
          status: 'completed',
        })

        const hands = storage.analysis.insertHands(actor.user.id, batch.id, uniqueHands)
        return json({ batch, hands, warnings, duplicateCount }, 201)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '导入手牌失败。' }, 400)
      }
    },

    hhBatchesList(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      const q = context.url.searchParams
      return json({
        results: storage.analysis.listBatches(actor.user.id, {
          limit: parseClampedInt(q.get('limit'), 100, 1, 500),
          offset: parseClampedInt(q.get('offset'), 0, 0),
        }),
        quota: storage.analysis.getQuotaUsage(actor.user.id),
      })
    },

    hhBatchesDelete(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      const id = context.url.searchParams.get('id') ?? ''
      return storage.analysis.deleteBatch(actor.user.id, id)
        ? json({ ok: true })
        : json({ error: '未找到批次。' }, 404)
    },

    hhReportsColumns() {
      return json({ columns: AVAILABLE_HAND_COLUMNS })
    },

    async hhHandsQuery(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const raw = await readJsonBody(context.request)
        const filter = parseHandHistoryFilter(raw)
        return json(storage.analysis.listHands(actor.user.id, filter))
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '查询手牌参数无效。' }, 400)
      }
    },

    hhHandGet(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      const id = (context.params as { id: string }).id
      const hand = storage.analysis.getHand(actor.user.id, id)
      return hand ? json(hand) : json({ error: '未找到手牌。' }, 404)
    },

    async hhHandsNote(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const b = await readJsonBody(context.request)
        if (typeof b.id !== 'string' || !b.id.trim()) {
          return json({ error: '缺少有效的手牌 id。' }, 400)
        }
        for (const strKey of ['note', 'tag', 'tagColor'] as const) {
          if (b[strKey] !== undefined && typeof b[strKey] !== 'string') {
            return json({ error: `${strKey} 必须为字符串。` }, 400)
          }
        }
        const updated = storage.analysis.updateHandNoteTag(actor.user.id, b.id, {
          note: b.note,
          tag: b.tag,
          tagColor: b.tagColor,
        })
        return updated ? json(updated) : json({ error: '未找到手牌。' }, 404)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '更新手牌笔记失败。' }, 400)
      }
    },

    async hhHandsGrade(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const b = await readJsonBody(context.request)
        if (typeof b.id !== 'string' || !b.id.trim()) {
          return json({ error: '缺少有效的手牌 id。' }, 400)
        }
        for (const numKey of ['gtoScore', 'evLossBb', 'evLossPct', 'freqDiffPct'] as const) {
          if (typeof b[numKey] !== 'number' || !Number.isFinite(b[numKey])) {
            return json({ error: `${numKey} 必须为有效数字。` }, 400)
          }
        }
        const validResults = new Set(['best', 'correct', 'inaccuracy', 'mistake', 'blunder', 'unsolved'])
        const validStatuses = new Set(['solved', 'unsupported_depth', 'unsolved', 'no_gto'])
        if (typeof b.gtoResult !== 'string' || !validResults.has(b.gtoResult)) {
          return json({ error: '无效的 gtoResult。' }, 400)
        }
        if (typeof b.status !== 'string' || !validStatuses.has(b.status)) {
          return json({ error: '无效的 status。' }, 400)
        }
        if (b.grading !== undefined && (!b.grading || typeof b.grading !== 'object' || Array.isArray(b.grading))) {
          return json({ error: 'grading 必须为对象。' }, 400)
        }
        const updated = storage.analysis.updateHandGrade(actor.user.id, b.id, {
          gtoScore: Math.max(0, Math.min(100, Number(b.gtoScore.toFixed(1)))),
          evLossBb: Math.max(0, Number(b.evLossBb.toFixed(2))),
          evLossPct: Math.max(0, Math.min(100, Number(b.evLossPct.toFixed(1)))),
          freqDiffPct: Math.max(0, Math.min(100, Number(b.freqDiffPct.toFixed(1)))),
          gtoResult: b.gtoResult as any,
          status: b.status as any,
          grading: b.grading as Record<string, unknown> | undefined,
        })
        return updated ? json(updated) : json({ error: '未找到手牌。' }, 404)
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '保存浏览器 CFR 评分失败。' }, 400)
      }
    },

    async hhHandsResults(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const raw = await readJsonBody(context.request)
        const filter = parseHandHistoryFilter(raw)
        return json(storage.analysis.getHandsResults(actor.user.id, filter))
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '查询结果参数无效。' }, 400)
      }
    },

    async hhHandStatistics(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const raw = await readJsonBody(context.request)
        const filter = parseHandHistoryFilter(raw)
        return json(storage.analysis.getHandsStats(actor.user.id, filter))
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '查询统计参数无效。' }, 400)
      }
    },

    async hhReports(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const storage = context.get(StorageKey)
        const body = await readJsonBody(context.request)
        for (const strKey of ['variant', 'format', 'street', 'diff'] as const) {
          if (body[strKey] !== undefined && typeof body[strKey] !== 'string') {
            return json({ error: `${strKey} 必须为字符串。` }, 400)
          }
        }
        if (body.players !== undefined && (typeof body.players !== 'number' || !Number.isFinite(body.players))) {
          return json({ error: 'players 必须为有效数字。' }, 400)
        }
        let filter: HandHistoryFilter | undefined
        if (body.filter !== undefined) {
          if (!body.filter || typeof body.filter !== 'object' || Array.isArray(body.filter)) {
            return json({ error: 'filter 必须为对象。' }, 400)
          }
          filter = parseHandHistoryFilter(body.filter as Record<string, any>)
        }
        return json({
          metrics: storage.analysis.getGtoReports(actor.user.id, {
            variant: body.variant,
            format: body.format,
            players: body.players,
            street: body.street,
            diff: body.diff,
            filter,
          }),
        })
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '查询 GTO 报告参数无效。' }, 400)
      }
    },

    hhQuota(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const storage = context.get(StorageKey)
      return json(storage.analysis.getQuotaUsage(actor.user.id))
    },
  },
})
