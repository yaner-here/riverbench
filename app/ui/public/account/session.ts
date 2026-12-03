import { routes } from '../../../routes.ts'
import type { PokerVariant } from '../../../data/public/gto-library-types.ts'

export interface AuthMeSummary {
  email: string
  displayName: string
  tier: string
  monthlyHandLimit: number
}

export interface AuthMePayload {
  user?: { email: string; displayName: string; subscriptionTier: string; monthlyHandLimit: number }
  settings?: {
    locale?: string
    variant?: PokerVariant
    appearanceJson?: string
    hotkeysJson?: string
    gameSettingsJson?: string
    trainerPrefsJson?: string
  }
  quota?: {
    usedHands: number
    limitHands: number
    totalHands: number
    correctMoves?: number
    mistakeMoves?: number
  }
}

type AuthMeCacheWindow = Window & {
  __rwbAuthMePromise?: Promise<AuthMePayload | null>
  __rwbAuthMeTimestamp?: number
}

export function invalidateAuthMeCache(): void {
  if (typeof window === 'undefined') return
  const win = window as AuthMeCacheWindow
  win.__rwbAuthMePromise = undefined
  win.__rwbAuthMeTimestamp = undefined
}

export function fetchAuthMeOnce(force = false): Promise<AuthMePayload | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return Promise.resolve(null)
  const win = window as AuthMeCacheWindow
  const now = Date.now()
  if (!force && win.__rwbAuthMePromise && win.__rwbAuthMeTimestamp && now - win.__rwbAuthMeTimestamp < 5000) {
    return win.__rwbAuthMePromise
  }
  win.__rwbAuthMeTimestamp = now
  const promise = fetch(routes.workbenchApi.authMe.href())
    .then(async (res) => {
      if (!res.ok) return null
      const data = (await res.json()) as AuthMePayload
      window.dispatchEvent(new CustomEvent('rwb:auth-me', { detail: data }))
      return data
    })
    .catch(() => null)
  win.__rwbAuthMePromise = promise
  return promise
}
