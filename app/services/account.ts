import type {
  IHandAnalysisRepository, IUserSettingsRepository, PublicUser, SessionRecord, UserSettingsRecord,
} from '../data/storage/interfaces.ts'

type UserSession = Pick<SessionRecord, 'id' | 'expiresAt'>

export interface AccountService extends Pick<IUserSettingsRepository, 'getSettings' | 'upsertSettings'> {
  login(email: string, password: string): { user: PublicUser; session: UserSession } | null
  register(email: string, displayName: string, password: string): {
    user: PublicUser
    settings: UserSettingsRecord
    session: UserSession
  } | null
  issueSession(userId: string): UserSession
  endSession(sessionId: string): void
  findSession(sessionId: string): { user: PublicUser; sessionId: string } | null
  demoUser(): PublicUser | null
  profile(userId: string): {
    settings: UserSettingsRecord
    quota: ReturnType<IHandAnalysisRepository['getQuotaSummary']>
  }
  shortcuts(userId: string): { selected: readonly string[]; available: readonly string[] }
  subscription(user: PublicUser | null): {
    plan: PublicUser['subscriptionTier']
    status: 'active' | 'guest'
    allFeaturesUnlocked: boolean
    features: string[]
  }
  redeemCode(user: PublicUser, code: string): PublicUser | null
}
