import { createCookie } from 'remix/cookie'
import { createContextKey, type Middleware } from 'remix/router'

import type { IStorageContext, PublicUser } from '../data/storage/interfaces.ts'
import { toPublicUser } from '../data/storage/drizzle/user-repo.ts'

export interface AuthState {
  user: PublicUser | null
  sessionId: string | null
  loggedOut: boolean
}

export const StorageKey = createContextKey<IStorageContext>()
export const AuthKey = createContextKey<AuthState>()

export const SESSION_COOKIE_NAME = 'rw_session'
export const LOGOUT_COOKIE_NAME = 'rw_logged_out'
const SESSION_SECRET = process.env.SESSION_SECRET ?? 'river-workbench-local-session-secret-v1'
const IS_PRODUCTION = process.env.NODE_ENV === 'production'

export const sessionCookie = createCookie(SESSION_COOKIE_NAME, {
  httpOnly: true,
  sameSite: 'Lax',
  secure: IS_PRODUCTION,
  path: '/',
  maxAge: 60 * 60 * 24 * 30,
  secrets: [SESSION_SECRET],
})

export const logoutCookie = createCookie(LOGOUT_COOKIE_NAME, {
  httpOnly: true,
  sameSite: 'Lax',
  secure: IS_PRODUCTION,
  path: '/',
  maxAge: 60 * 60 * 24 * 30,
  secrets: [SESSION_SECRET],
})

export function storageProvider(store: IStorageContext): Middleware<{
  key: typeof StorageKey
  value: IStorageContext
}> {
  return (context, next) => {
    context.set(StorageKey, store)
    return next()
  }
}

export function authSessionProvider(store: IStorageContext): Middleware<{
  key: typeof AuthKey
  value: AuthState
}> {
  return async (context, next) => {
    const cookieHeader = context.headers.get('cookie')
    const hasExplicitSessionCookie =
      typeof cookieHeader === 'string' && /(?:^|;\s*)rw_session=([^;]+)/.test(cookieHeader)
    const rawSessionId = await sessionCookie.parse(cookieHeader).catch(() => null)
    const rawLoggedOut = await logoutCookie.parse(cookieHeader).catch(() => null)

    let user: PublicUser | null = null
    let sessionId: string | null = null
    let invalidSessionCookie = false

    if (typeof rawSessionId === 'string' && rawSessionId.length > 0) {
      const found = store.users.findSession(rawSessionId)
      if (found) {
        user = found.user
        sessionId = found.session.id
      } else {
        invalidSessionCookie = true
      }
    } else if (hasExplicitSessionCookie) {
      invalidSessionCookie = true
    }

    const loggedOut = rawLoggedOut === '1' || invalidSessionCookie

    if (!user && !loggedOut) {
      const demo = store.users.findByEmail('player@example.com')
      if (demo) user = toPublicUser(demo)
    }

    context.set(AuthKey, { user, sessionId, loggedOut })
    return next()
  }
}

export function requireActorUser(context: {
  get: (key: typeof AuthKey) => AuthState
}): { ok: true; user: PublicUser } | { ok: false; response: Response } {
  const auth = context.get(AuthKey)
  if (!auth?.user) {
    return {
      ok: false,
      response: Response.json(
        { error: '未登录或会话已过期，请重新登录。', code: 'unauthorized' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      ),
    }
  }
  return { ok: true, user: auth.user }
}
