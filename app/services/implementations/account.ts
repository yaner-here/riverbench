import { DEFAULT_DASHBOARD_TILES } from '../../data/public/settings-defaults.ts'
import type { IStorageContext } from '../../data/storage/interfaces.ts'
import { toPublicUser } from '../../data/storage/public-user.ts'
import type { AccountService } from '../account.ts'

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30
const VALID_CODES = new Set(['RIVER2026', 'RIVER-ELITE', 'WORKBENCH2026'])
const AVAILABLE_SHORTCUTS = [
  'StudySolutions_lib', 'PracticeTrainer', 'AnalyzeFilesV4',
  'StudyCustomSolutions', 'PracticeRangeBuilder', 'AnalyzeHandsV4',
  'StudyCustomReports', 'PracticeDrills', 'external_HelpCenter',
  'Coaching',
  'StudySolLibSolutions', 'StudyReports', 'StudyPlansDashboard',
  'PracticeHands', 'PracticeSessions', 'PracticeStats',
  'AnalyzeHandsV4Results', 'GtoReports', 'UserAppearance',
] as const

export function createAccountService(storage: Pick<IStorageContext, 'users' | 'settings' | 'analysis'>): AccountService {
  const issueSession = (userId: string) => {
    const { token, expiresAt } = storage.users.createSession(userId, SESSION_TTL_MS)
    return { token, expiresAt }
  }
  return {
    issueSession,
    endSession: (token) => storage.users.deleteSession(token),
    findSession(token) {
      const found = storage.users.findSession(token)
      return found ? { user: found.user, token: found.session.token } : null
    },
    demoUser() {
      const demo = storage.users.findByEmail('player@example.com')
      return demo ? toPublicUser(demo) : null
    },
    login(email, password) {
      const user = storage.users.findByEmail(email)
      if (!user || !Bun.password.verifySync(password, user.passwordHash)) return null
      return { user: toPublicUser(user), session: issueSession(user.id) }
    },
    register(email, displayName, password) {
      if (storage.users.findByEmail(email)) return null
      const user = storage.users.createUser({
        email,
        displayName,
        passwordHash: Bun.password.hashSync(password),
        role: 'premium',
        subscriptionTier: 'elite',
        monthlyHandLimit: 100000,
      })
      const settings = storage.settings.getSettings(user.id)
      return { user: toPublicUser(user), settings, session: issueSession(user.id) }
    },
    getSettings: (userId) => storage.settings.getSettings(userId),
    upsertSettings: (userId, patch) => storage.settings.upsertSettings(userId, patch),
    profile(userId) {
      return { settings: storage.settings.getSettings(userId), quota: storage.analysis.getQuotaSummary(userId) }
    },
    shortcuts(userId) {
      const settings = storage.settings.getSettings(userId)
      let selected = DEFAULT_DASHBOARD_TILES
      try {
        const savedIds: unknown = JSON.parse(settings.dashboardTilesJson)
        if (Array.isArray(savedIds)) selected = savedIds.filter((id) => typeof id === 'string' && id !== 'external_Deals')
      } catch {}
      return { selected, available: AVAILABLE_SHORTCUTS }
    },
    subscription(user) {
      const tier = user?.subscriptionTier ?? 'free'
      return {
        plan: tier,
        status: user ? 'active' : 'guest',
        allFeaturesUnlocked: tier === 'elite',
        features: tier === 'elite'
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
      }
    },
    redeemCode(user, code) {
      if (!VALID_CODES.has(code)) return null
      const updated = storage.users.updateUser(user.id, {
        subscriptionTier: 'elite',
        ...(user.role !== 'admin' ? { role: 'premium' } : {}),
        monthlyHandLimit: 500000,
      })
      return updated ? toPublicUser(updated) : user
    },
  }
}
