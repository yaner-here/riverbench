import { isSupportedLocale } from '../../data/public/locale.ts'
import {
  logoutCookie,
  requireActorUser,
  sessionCookie,
  AuthKey,
} from '../../middleware/auth.ts'
import type { AppContext } from '../../router.ts'
import type { AccountService } from '../../services/account.ts'
import { json, readJsonBody } from '../http.ts'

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

function readAccountSettings(context: AppContext, account: AccountService) {
  const actor = requireActorUser(context)
  if (!actor.ok) return actor.response
  return json(account.getSettings(actor.user.id))
}

async function saveAccountSettings(context: AppContext, account: AccountService, allowLegacyJsonFields = false) {
  const actor = requireActorUser(context)
  if (!actor.ok) return actor.response
  try {
    const body = await readJsonBody(context.request)
    if (body.locale !== undefined && !isSupportedLocale(body.locale)) {
      return json({ error: 'locale 必须为 zh 或 en。' }, 400)
    }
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
    return json(account.upsertSettings(actor.user.id, {
      locale: body.locale,
      variant: body.variant,
      ...encoded,
    }))
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : allowLegacyJsonFields ? '保存设置失败。' : '更新设置失败。' }, 400)
  }
}

async function signInHeaders(token: string) {
  const headers = new Headers()
  headers.append('Set-Cookie', await sessionCookie.serialize(token))
  headers.append('Set-Cookie', await logoutCookie.serialize('', { maxAge: 0 }))
  headers.set('Cache-Control', 'no-store')
  return headers
}

export function createAccountActions(account: AccountService) {
  const getSettings = (context: AppContext) => readAccountSettings(context, account)
  return {
    async authLogin(context: AppContext) {
      try {
        const { isForm, data } = await readJsonOrForm(context.request)
        const email = String(data.email ?? '').trim().toLowerCase()
        const password = String(data.password ?? '')
        if (!email || !password) {
          return json({ error: '请输入邮箱与密码。' }, 400)
        }
        const signedIn = account.login(email, password)
        if (!signedIn) {
          if (isForm) return Response.redirect(new URL('/login?error=invalid_credentials', context.url), 303)
          return json({ error: '邮箱或密码错误。' }, 401)
        }
        const { user, session } = signedIn
        const headers = await signInHeaders(session.token)

        if (isForm) {
          headers.set('Location', '/')
          return new Response(null, { status: 303, headers })
        }
        const settings = account.getSettings(user.id)
        headers.set('Content-Type', 'application/json')
        return new Response(JSON.stringify({ user, settings }), {
          status: 200,
          headers,
        })
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '登录失败。' }, 400)
      }
    },

    async authRegister(context: AppContext) {
      try {
        const { isForm, data } = await readJsonOrForm(context.request)
        const email = String(data.email ?? '').trim().toLowerCase()
        const displayName = String(data.displayName ?? email.split('@')[0] ?? 'Player').trim()
        const password = String(data.password ?? '')
        if (!email || !email.includes('@') || password.length < 6) {
          return json({ error: '请输入有效邮箱且密码不少于 6 位。' }, 400)
        }
        const registered = account.register(email, displayName, password)
        if (!registered) return json({ error: '该邮箱已注册。' }, 409)
        const { user, settings, session } = registered
        const headers = await signInHeaders(session.token)

        if (isForm) {
          headers.set('Location', '/')
          return new Response(null, { status: 303, headers })
        }
        headers.set('Content-Type', 'application/json')
        return new Response(JSON.stringify({ user, settings }), { status: 201, headers })
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '注册失败。' }, 400)
      }
    },

    async authLogout(context: AppContext) {
      const auth = context.get(AuthKey)
      if (auth?.sessionToken) {
        account.endSession(auth.sessionToken)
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
      return json({
        user: actor.user,
        ...account.profile(actor.user.id),
      })
    },

    async tokenRefresh(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      const session = account.issueSession(actor.user.id)
      return new Response(JSON.stringify({ ok: true, expiresAt: session.expiresAt, user: actor.user }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'Set-Cookie': await sessionCookie.serialize(session.token),
        },
      })
    },

    accountSettingsGet: getSettings,

    accountSettingsPut: (context: AppContext) => saveAccountSettings(context, account, true),

    accountsSettingsGet: getSettings,

    accountsSettingsPatch: (context: AppContext) => saveAccountSettings(context, account),

    availableShortcuts(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      return json(account.shortcuts(actor.user.id))
    },

    subscriptionPlan(context: AppContext) {
      const auth = context.get(AuthKey)
      return json(account.subscription(auth?.user ?? null))
    },

    async redeemCode(context: AppContext) {
      const actor = requireActorUser(context)
      if (!actor.ok) return actor.response
      try {
        const b = await readJsonBody(context.request)
        const code = String(b.code ?? '').trim().toUpperCase()
        const user = account.redeemCode(actor.user, code)
        if (!user) return json({ error: '兑换码无效或不存在（本地激活码示例：RIVER2026）。' }, 400)
        return json({ ok: true, code, user })
      } catch (err) {
        return json({ error: err instanceof Error ? err.message : '兑换码请求格式无效。' }, 400)
      }
    },
  }
}
