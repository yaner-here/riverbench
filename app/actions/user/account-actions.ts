import { toPublicUser } from '../../data/storage/drizzle/user-repo.ts'
import { DEFAULT_DASHBOARD_TILES } from '../../data/public/settings-defaults.ts'
import {
  logoutCookie,
  requireActorUser,
  sessionCookie,
  StorageKey,
  AuthKey,
} from '../../middleware/storage.ts'
import type { AppContext } from '../../router.ts'
import { json, readJsonBody } from '../workbench-api/request.ts'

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

function readAccountSettings(context: AppContext) {
  const actor = requireActorUser(context)
  if (!actor.ok) return actor.response
  return json(context.get(StorageKey).settings.getSettings(actor.user.id))
}

async function saveAccountSettings(context: AppContext, allowLegacyJsonFields = false) {
  const actor = requireActorUser(context)
  if (!actor.ok) return actor.response
  try {
    const body = await readJsonBody(context.request)
    if (
      body.trainerPrefs !== undefined &&
      (!body.trainerPrefs || typeof body.trainerPrefs !== 'object' || Array.isArray(body.trainerPrefs))
    ) {
      return json({ error: 'trainerPrefs 必须为对象。' }, 400)
    }
    const fields = ['appearance', 'hotkeys', 'gameSettings', 'dashboardTiles', 'trainerPrefs']
    const encoded = Object.fromEntries(fields.map((field) => {
      const column = `${field}Json`
      const value = allowLegacyJsonFields && body[column] !== undefined ? body[column] : JSON.stringify(body[field])
      return [column, value]
    }))
    return json(context.get(StorageKey).settings.upsertSettings(actor.user.id, {
      locale: body.locale,
      variant: body.variant,
      ...encoded,
    }))
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : allowLegacyJsonFields ? '保存设置失败。' : '更新设置失败。' }, 400)
  }
}

export const accountActions = {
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
      quota: storage.analysis.getQuotaSummary(actor.user.id),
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

  accountSettingsGet: readAccountSettings,

  accountSettingsPut: (context: AppContext) => saveAccountSettings(context, true),

  accountsSettingsGet: readAccountSettings,

  accountsSettingsPatch: (context: AppContext) => saveAccountSettings(context),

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
}
