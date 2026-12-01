
import type {
  PokerVariant,
  GtoGameMode,
  GtoGameModeFilter,
  GtoSpotQuery,
  GtoSpotPayload,
  GtoFlopReportRow,
  GtoFlopReportQuery,
  GtoBoardUsageItem,
} from '../public/gto-library-types.ts'
import type {
  AnalysisBatchRecord,
  HandHistoryRecord,
  HandHistoryFilter,
  HandStatsSummary,
  HandResultsSummary,
  GtoReportMetricRow,
  GtoReportOptions,
  SavedFilterRecord,
} from '../public/hand-history-types.ts'
import type {
  PracticeDrillRecord,
  PracticeSessionRecord,
  PracticeHandRecord,
  PracticeHandWrite,
  PracticeHandWriteResult,
  PracticeHandFilter,
  PracticeStatsOverview,
  RangeBuilderAttemptRecord,
} from '../public/practice-records.ts'
import type { LocaleCode } from '../public/locale.ts'
import type { RangeStrategyInput, RangeStrategyRecord } from '../public/range-strategies.ts'

export interface UserRecord {
  id: string
  email: string
  displayName: string
  passwordHash: string
  role: 'user' | 'premium' | 'admin'
  subscriptionTier: 'free' | 'starter' | 'premium' | 'elite'
  monthlyHandLimit: number
  createdAt: number
  updatedAt: number
}

export interface PublicUser {
  id: string
  email: string
  displayName: string
  role: 'user' | 'premium' | 'admin'
  subscriptionTier: 'free' | 'starter' | 'premium' | 'elite'
  monthlyHandLimit: number
  createdAt: number
}

export interface CreateUserInput {
  email: string
  displayName: string
  passwordHash: string
  role?: 'user' | 'premium' | 'admin'
  subscriptionTier?: 'free' | 'starter' | 'premium' | 'elite'
  monthlyHandLimit?: number
}

export interface SessionRecord {
  id: number
  token: string
  userId: string
  expiresAt: number
  createdAt: number
}

export interface UserSettingsRecord {
  userId: string
  locale: LocaleCode
  variant: PokerVariant
  appearanceJson: string
  hotkeysJson: string
  gameSettingsJson: string
  dashboardTilesJson: string
  trainerPrefsJson: string
  updatedAt: number
}

export interface SavedSpotRecord {
  id: string
  userId: string
  name: string
  gametype: string
  depth: string
  urlQuery: string
  configJson: string
  starred: boolean
  createdAt: number
}

/** Read-only precomputed GTO Decision Library Repository (NO server-side dynamic solve caching) */
export interface IGtoLibraryRepository {
  listGameModes(filter?: GtoGameModeFilter): GtoGameMode[]
  getSpotSolution(query: GtoSpotQuery): GtoSpotPayload | null
  listBoardUsage(gametype: string, depth: string, preflopActions?: string): GtoBoardUsageItem[]
  listAggregatedReports(query: GtoFlopReportQuery): { rows: GtoFlopReportRow[]; total: number }
  hasData(): boolean
}

export interface IUserRepository {
  findById(id: string): UserRecord | null
  findByEmail(email: string): UserRecord | null
  createUser(input: CreateUserInput): UserRecord
  updateUser(id: string, patch: Partial<Pick<UserRecord, 'displayName' | 'role' | 'subscriptionTier' | 'monthlyHandLimit'>>): UserRecord | null
  createSession(userId: string, ttlMs: number): SessionRecord
  findSession(token: string): { session: SessionRecord; user: PublicUser } | null
  deleteSession(token: string): void
  deleteExpiredSessions(now: number): number
}

export interface IUserSettingsRepository {
  getSettings(userId: string): UserSettingsRecord
  upsertSettings(userId: string, patch: Partial<Omit<UserSettingsRecord, 'userId' | 'updatedAt'>>): UserSettingsRecord
  listSavedSpots(userId: string): SavedSpotRecord[]
  createSavedSpot(userId: string, input: Omit<SavedSpotRecord, 'id' | 'userId' | 'createdAt'>): SavedSpotRecord
  deleteSavedSpot(userId: string, id: string): boolean
}

export type ProfileHand = Pick<HandHistoryRecord,
  'id' | 'playedAt' | 'site' | 'format' | 'heroNickname' | 'heroPos' | 'playersCount' |
  'stakes' | 'holeCards' | 'board' | 'replayJson'
> & Partial<Pick<HandHistoryRecord, 'rawText' | 'externalHandId' | 'winLossBb'>> & { potType?: string }

export type HandHistoryDraft = Omit<HandHistoryRecord, 'id' | 'userId' | 'batchId' | 'createdAt'>

export type HandHistoryImport =
  | { status: 'imported'; batch: AnalysisBatchRecord; hands: HandHistoryRecord[]; duplicateCount: number }
  | { status: 'duplicate'; duplicateCount: number }
  | { status: 'over_quota'; quota: ReturnType<IHandAnalysisRepository['getQuotaUsage']>; handCount: number }

export type HandImportKey = Pick<HandHistoryDraft, 'site' | 'externalHandId'>
export type HandImportPlan<T extends HandImportKey> =
  | { status: 'ready'; hands: T[]; duplicateCount: number }
  | Exclude<HandHistoryImport, { status: 'imported' }>

export interface IHandAnalysisRepository {
  listProfileIdentities(userId: string, scope: HandHistoryFilter): Array<{ site: string; nickname: string; count: number }>
  listProfileHands(userId: string, scope: HandHistoryFilter, site: string, nickname: string, limit: number): {
    rows: ProfileHand[]; matched: number
  }
  createBatch(userId: string, input: Omit<AnalysisBatchRecord, 'id' | 'userId' | 'createdAt'>): AnalysisBatchRecord
  listBatches(userId: string, opts?: { limit?: number; offset?: number }): AnalysisBatchRecord[]
  deleteBatch(userId: string, batchId: string): boolean
  planHandImport<T extends HandImportKey>(userId: string, hands: T[]): HandImportPlan<T>
  importHands(userId: string, source: string, filename: string, hands: HandHistoryDraft[]): HandHistoryImport
  insertHands(userId: string, batchId: string, hands: HandHistoryDraft[]): HandHistoryRecord[]
  listHands(userId: string, filter?: HandHistoryFilter): { rows: HandHistoryRecord[]; total: number; summary: { avgEvLossBb: number; netWonBb: number } }
  listHandExportIds(userId: string, filter: HandHistoryFilter): string[]
  listHandsById(userId: string, ids: string[]): HandHistoryRecord[]
  getHand(userId: string, handId: string): HandHistoryRecord | null
  updateHandNoteTag(userId: string, handId: string, patch: { note?: string; tag?: string; tagColor?: string }): HandHistoryRecord | null
  updateHandGrade(
    userId: string,
    handId: string,
    patch: {
      gtoScore: number
      evLossBb: number
      evLossPct: number
      freqDiffPct: number
      gtoResult: HandHistoryRecord['gtoResult']
      status: HandHistoryRecord['status']
      grading?: Record<string, unknown>
    },
  ): HandHistoryRecord | null
  getHandsResults(userId: string, filter?: HandHistoryFilter): HandResultsSummary
  getHandsStats(userId: string, filter?: HandHistoryFilter): HandStatsSummary
  getGtoReports(userId: string, opts?: GtoReportOptions): GtoReportMetricRow[]
  getQuotaSummary(userId: string): { usedHands: number; limitHands: number; totalHands: number; correctMoves: number; mistakeMoves: number }
  getQuotaUsage(userId: string): ReturnType<IHandAnalysisRepository['getQuotaSummary']> & { totalMoves: number }
  listSavedFilters(userId: string, scope: 'analyze' | 'practice'): SavedFilterRecord[]
  createSavedFilter(userId: string, scope: 'analyze' | 'practice', name: string, filterJson: string): SavedFilterRecord
  deleteSavedFilter(userId: string, id: string): boolean
}

export interface IPracticeRepository {
  listDrills(userId: string, opts?: { id?: string; type?: 'my' | 'public' | 'all'; format?: string; starredOnly?: boolean; tag?: string }): PracticeDrillRecord[]
  createDrill(userId: string, input: Omit<PracticeDrillRecord, 'id' | 'userId' | 'isPublic' | 'presetKey' | 'handsPlayed' | 'avgGtoScore' | 'createdAt' | 'updatedAt'>): PracticeDrillRecord
  updateDrill(userId: string, id: string, patch: Partial<Pick<PracticeDrillRecord, 'name' | 'format' | 'tags' | 'starred' | 'sortOrder' | 'configJson'>>): PracticeDrillRecord | null
  deleteDrill(userId: string, id: string): boolean
  listSessions(userId: string, opts?: { format?: string; starredOnly?: boolean; limit?: number }): PracticeSessionRecord[]
  getPracticeSession(userId: string, id: string): PracticeSessionRecord | null
  createSessionRecord(userId: string, input: Omit<PracticeSessionRecord, 'id' | 'userId' | 'createdAt'>, writeKey?: string): PracticeSessionRecord
  updateSession(userId: string, id: string, patch: { starred?: boolean; name?: string }): PracticeSessionRecord | null
  toggleSessionStar(userId: string, id: string, starred: boolean): boolean
  listPracticeHands(userId: string, filter?: PracticeHandFilter): { rows: PracticeHandRecord[]; total: number }
  getPracticeHand(userId: string, id: string | number): PracticeHandRecord | null
  recordPracticeHand(userId: string, input: PracticeHandWrite): PracticeHandWriteResult
  togglePracticeHandStar(userId: string, id: string | number, starred: boolean): boolean
  getPracticeTotals(userId: string, opts?: { format?: string }): PracticeStatsOverview
  listRangeBuilderAttempts(userId: string, opts?: { limit?: number }): RangeBuilderAttemptRecord[]
  saveRangeBuilderAttempt(userId: string, input: Omit<RangeBuilderAttemptRecord, 'id' | 'userId' | 'createdAt'>): RangeBuilderAttemptRecord
  listRangeStrategies(userId: string): RangeStrategyRecord[]
  createRangeStrategy(userId: string, input: RangeStrategyInput): RangeStrategyRecord
  updateRangeStrategy(userId: string, id: string, input: Partial<RangeStrategyInput>): RangeStrategyRecord | null
}

export interface IStorageContext {
  gto: IGtoLibraryRepository
  users: IUserRepository
  settings: IUserSettingsRepository
  analysis: IHandAnalysisRepository
  practice: IPracticeRepository
  close(): void
}
