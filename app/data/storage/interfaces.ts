/**
 * Pure domain types and storage repository interfaces.
 * Zero ORM / database driver dependencies belong in this module.
 */

export type PokerVariant = 'nlholdem' | 'plo4' | 'plo5' | 'plo'
export type LocaleCode =
  | 'en'
  | 'uk'
  | 'zh'
  | 'es'
  | 'it'
  | 'ko'
  | 'de'
  | 'ja'
  | 'nl'
  | 'ru'
  | 'pt'
  | 'fr'
  | 'th'
  | 'ro'
  | 'pl'
  | 'hu'
  | 'hr'
  | 'cs'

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
  id?: string
  email: string
  displayName: string
  passwordHash: string
  role?: 'user' | 'premium' | 'admin'
  subscriptionTier?: 'free' | 'starter' | 'premium' | 'elite'
  monthlyHandLimit?: number
}

export interface SessionRecord {
  id: string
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

export interface GtoGameMode {
  id: string
  variant: PokerVariant
  format: 'Cash' | 'Mtt' | 'Spins' | 'HuSng'
  gameType: string
  players: number
  stackBb: number
  treeStyle: 'SingleSize' | 'Simple' | 'General' | 'Research' | 'Basic'
  stakes: string
  openSize: string
  cashDrop: string
  name: string
  isDefault: boolean
  nodeCount: number
  spotCount: number
  preflopDepths?: number[]
}

export interface GtoGameModeFilter {
  variant?: PokerVariant
  format?: 'Cash' | 'Mtt' | 'Spins' | 'HuSng'
  gameType?: string
  players?: number
  stackBb?: number
  treeStyle?: string
}

export interface GtoSpotQuery {
  gametype: string
  depth: string
  preflopActions: string
  flopActions?: string
  turnActions?: string
  riverActions?: string
  board?: string
  historySpot?: number
}

export interface GtoSpotAction {
  code: string
  label: string
  sizeBb?: number | null
  kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'
  totalFreq: number
  combosCount: number
  nextAction?: string
  actorAfter?: string
}

export interface GtoHandClassCell {
  hand: string
  combos: number
  reach: number
  ev: number
  eq: number
  eqr: number
  probs: Record<string, number>
  actionEvs: Record<string, number>
}

export interface GtoComboDetail {
  combo: string
  hand: string
  weight: number
  weightSource?: 'reported' | 'allocated' | 'inferred' | 'unavailable'
  ev: number
  eq: number
  eqr: number
  blockerEvDelta: number
  blockerFoldDelta: number
  probs: Record<string, number>
  actionEvs: Record<string, number>
  handCategory: string
  drawCategory: string
}

export interface GtoBreakdownBucket {
  category: string
  group: 'made' | 'draw'
  combos: number
  pct: number
  ev: number
  eq: number
  probs: Record<string, number>
}

export interface GtoBlockerImpact {
  card: string
  rank: string
  suit: string
  heroFoldDeltaPct: number
  villainContinueDeltaPct: number
  evShiftBb: number
}

export interface GtoSampleEvidence {
  modelSha256: string
  continuation: string
  rangeSource: string
  livePositions: string[]
  seeds: number[]
  trainingIterations: number
  evaluationIterations: number
  conditionalStatsAvailable?: boolean
  sampledBrEvaluation?: 'holdout'
  sampledNashConvBb100?: number
  sampledNashConv?: number
  utilityUnits?: 'chips' | 'prize_units'
}

export interface GtoSpotPayload {
  spotKey: string
  gametype: string
  depth: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  board: string
  preflopActions: string
  flopActions: string
  turnActions: string
  riverActions: string
  historySpot: number
  actorPos: string
  villainPos: string
  potType: string
  potBb: number
  stackBb: number
  exactPrecomputed: boolean
  solverSource?: 'native_cfr' | 'baseline_fallback' | 'sampled_mccfr'
  sampleEvidence?: GtoSampleEvidence
  reachSource?: 'reported' | 'inferred'
  /** Effective combo count from relative range reach. */
  effectiveRangeCombos?: number
  actions: GtoSpotAction[]
  heroRangeCount: number
  villainRangeCount: number
  avgEv: number
  avgEq: number
  avgEqr: number
  matrix: Record<string, GtoHandClassCell>
  ploBuckets?: Record<string, GtoHandClassCell>
  combos: GtoComboDetail[]
  breakdown: GtoBreakdownBucket[]
  blockers: GtoBlockerImpact[]
  historyTrail: Array<{
    step: number
    street: 'preflop' | 'flop' | 'turn' | 'river'
    pos: string
    stackBb: number
    potBb: number
    chosenCode?: string
    options: Array<{ code: string; label: string; kind: string; freq: number }>
  }>
}

export interface GtoFlopReportRow {
  id: number
  gametype: string
  depth: string
  preflopActions: string
  flop: string
  suitClass: 'rainbow' | 'flush_draw' | 'monotone'
  pairClass: 'unpaired' | 'paired' | 'trips'
  connClass: 'disconnected' | 'oesd' | 'connected'
  highCard: string
  midCard: string
  lowCard: string
  subset25: boolean
  subset49: boolean
  subset85: boolean
  oopEq: number
  ipEq: number
  oopEv: number
  ipEv: number
  potBb: number
  actionFreqs: Record<string, number>
}

export interface GtoFlopReportQuery {
  gametype: string
  depth: string
  preflopActions?: string
  suitClass?: 'all' | 'rainbow' | 'flush_draw' | 'monotone'
  pairClass?: 'all' | 'unpaired' | 'paired' | 'trips'
  connClass?: 'all' | 'disconnected' | 'oesd' | 'connected'
  subset?: 'all' | '25' | '49' | '85'
  highCard?: string
  sortBy?: 'flop' | 'oopEq' | 'ipEq' | 'oopEv' | 'ipEv' | 'betFreq' | 'checkFreq'
  sortDir?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

export interface GtoBoardUsageItem {
  flop: string
  suitClass: string
  spotCount: number
  cbetFreq: number
  checkFreq: number
}

export interface AnalysisBatchRecord {
  id: string
  userId: string
  source: string
  filename: string
  handCount: number
  gradedCount: number
  avgGtoScore: number
  netWonBb: number
  allInEvBb: number | null
  status: 'processing' | 'completed' | 'failed'
  createdAt: number
}

export type HandGradingSource = 'browser-cfr' | 'native-cfr' | 'sampled-mccfr' | 'heuristic-library' | 'unsolved'

export interface HandHistoryRecord {
  id: string
  userId: string
  batchId: string
  externalHandId?: string
  site: string
  format: string
  playersCount: number
  stakes: string
  rake: string
  heroNickname: string
  heroPos: string
  villainPos: string
  relPos: 'IP' | 'OOP' | ''
  holeCards: string
  handClass: string
  board: string
  streetReached: 'preflop' | 'flop' | 'turn' | 'river'
  potType: 'RFI' | 'SRP' | 'Limp' | 'Iso' | 'Squeeze' | '3-Bet' | '4-Bet' | '5-Bet' | 'Walk'
  heroPreflopAction: string
  aggression: 'Raiser' | 'Caller' | 'Blind' | 'None'
  effStackBb: number
  potBb: number
  winLossBb: number
  allInEvBb: number | null
  wonWithSdBb: number
  wonWithoutSdBb: number
  evLossBb: number
  evLossPct: number
  gtoResult: 'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder' | 'unsolved'
  gtoScore: number
  freqDiffPct: number
  status: 'solved' | 'unsupported_depth' | 'unsolved' | 'no_gto'
  actionsJson: string
  replayJson: string
  rawText: string
  tag: string
  tagColor: string
  note: string
  playedAt: number
  createdAt: number
}

export interface HandHistoryFilter {
  batchId?: string
  formatGroup?: 'all' | 'CASH' | 'TOURNAMENT' | 'RIVERBENCH'
  streets?: string[]
  relPos?: 'all' | 'IP' | 'OOP'
  vpipOnly?: boolean
  potTypes?: string[]
  heroPreflopActions?: string[]
  heroPositions?: string[]
  villainPositions?: string[]
  aggression?: string[]
  effStackMin?: number
  effStackMax?: number
  effStackBuckets?: number[]
  gtoResults?: string[]
  statuses?: string[]
  onlySolved?: boolean
  evLossMin?: number
  evLossMax?: number
  evLossPctMin?: number
  evLossPctMax?: number
  gtoScoreMin?: number
  gtoScoreMax?: number
  freqDiffMin?: number
  freqDiffMax?: number
  winLossMin?: number
  winLossMax?: number
  potMin?: number
  potMax?: number
  handClasses?: string[]
  sites?: string[]
  formats?: string[]
  playersCounts?: number[]
  tagColors?: string[]
  nickname?: string
  search?: string
  sortBy?: 'playedAt' | 'potBb' | 'winLossBb' | 'evLossBb' | 'evLossPct' | 'gtoScore' | 'freqDiffPct' | 'effStackBb'
  sortDir?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

export interface HandStatsBreakdownRow {
  key: string
  label: string
  totalMoves: number
  bestPct: number | null
  correctPct: number | null
  inaccuracyPct: number | null
  mistakePct: number | null
  blunderPct: number | null
  avgEvLossBb: number | null
  gtoScorePct: number | null
}

export interface HandStatsSummary {
  handsCount: number
  movesCount: number
  gtoScorePct: number | null
  avgEvLossPer100HandsBb: number | null
  avgEvLossPotPct: number | null
  evLossPer100MistakesBb: number | null
  freqDiffPct: number | null
  byStreet: HandStatsBreakdownRow[]
  byPreflopAction: HandStatsBreakdownRow[]
  byPosition: HandStatsBreakdownRow[]
  byAggression: HandStatsBreakdownRow[]
}

export interface HandResultsSummary {
  handsCount: number
  netWonBb: number
  allInEvBb: number | null
  wonWithSdBb: number
  wonWithoutSdBb: number
  avgEvLossBb?: number
  series: Array<{ index: number; handId: string; cumWonBb: number; cumEvBb: number | null; cumSdBb: number; cumNoSdBb: number }>
  matrix: Record<string, { hand: string; count: number; winLossBb: number; evBb: number | null }>
  byPosition?: Array<{ pos: string; hands: number; net: number; ev: number | null; gto: number | null }>
  recentHands: HandHistoryRecord[]
}

export interface GtoReportMetricRow {
  statKey: string
  label: string
  street: 'preflop' | 'flop' | 'turn' | 'river'
  heroPct: number
  gtoPct: number | null
  diffPct: number | null
  benchmarkLabel?: string
  sampleCount: number
  byPosition: Array<{ pos: string; heroPct: number; gtoPct: number | null; diffPct: number | null; sampleCount: number; benchmarkSource?: 'library' | 'reference' | null }>
  definition: string
  proTip: string
  articleTitle: string
  articleUrl: string
}

export interface SavedFilterRecord {
  id: string
  userId: string
  scope: 'analyze' | 'practice'
  name: string
  filterJson: string
  createdAt: number
}

export interface PracticeDrillRecord {
  id: string
  userId: string | null
  isPublic: boolean
  name: string
  format: 'Cash' | 'Mtt' | 'Spins' | 'HuSnG' | 'Straddle+Ante' | 'Custom'
  tags: string[]
  starred: boolean
  sortOrder: number
  configJson: string
  handsPlayed: number
  avgGtoScore: number
  createdAt: number
  updatedAt: number
}

export interface PracticeSessionRecord {
  id: string
  userId: string
  drillId: string | null
  name: string
  format: string
  handsCount: number
  movesCount: number
  mistakesCount: number
  gtoScoreAvg: number
  evLossTotal: number
  evLossAvg: number
  freqDiffAvg: number
  starred: boolean
  gradingCounts: { best: number; correct: number; inaccuracy: number; mistake: number; blunder: number }
  createdAt: number
}

export interface PracticeHandRecord {
  id: string
  userId: string
  sessionId: string
  handId?: string
  format: string
  potType: string
  heroPos: string
  holeCards: string
  board: string
  grade: 'best' | 'correct' | 'inaccuracy' | 'mistake' | 'blunder'
  gtoScore: number
  evLossBb: number
  evLossPotPct: number
  freqDiffPct: number
  actionsJson: string
  spotUrl: string
  starred: boolean
  createdAt: number
}

export interface PracticeHandFilter {
  sessionId?: string
  format?: string
  potType?: string
  heroPos?: string
  grade?: string
  starredOnly?: boolean
  handClass?: string
  limit?: number
  offset?: number
}

export interface PracticeStatsOverview {
  handsCount: number
  movesCount: number
  mistakesCount: number
  gtoScoreAvg: number
  evLossTotal: number
  evLossAvg: number
  evLossPerMistake: number
  freqDiffAvg: number
  gradingCounts: { best: number; correct: number; inaccuracy: number; mistake: number; blunder: number }
  byPotType: Array<{
    potType: 'SRP' | '3bet' | '4bet' | '5bet' | 'iso' | 'limp'
    label: string
    handsCount: number
    gtoScoreAvg: number
    evLossTotal: number
  }>
  scoreProgression: Array<{ handIndex: number; gtoScore: number }>
}

export interface RangeBuilderAttemptRecord {
  id: string
  userId: string
  gametype: string
  depth: string
  spotKey: string
  difficulty: 'easy' | 'medium' | 'hard'
  accuracyPct: number
  userGridJson: string
  createdAt: number
}

/** Read-only precomputed GTO Decision Library Repository (NO server-side dynamic solve caching) */
export interface IGtoLibraryRepository {
  listGameModes(filter?: GtoGameModeFilter): GtoGameMode[]
  getSpotSolution(query: GtoSpotQuery): GtoSpotPayload | null
  listBoardUsage(gametype: string, depth: string, preflopActions?: string): GtoBoardUsageItem[]
  listAggregatedReports(query: GtoFlopReportQuery): { rows: GtoFlopReportRow[]; total: number }
  hasData(): boolean
  close(): void
}

export interface IUserRepository {
  findById(id: string): UserRecord | null
  findByEmail(email: string): UserRecord | null
  createUser(input: CreateUserInput): UserRecord
  updateUser(id: string, patch: Partial<Pick<UserRecord, 'displayName' | 'role' | 'subscriptionTier' | 'monthlyHandLimit'>>): UserRecord | null
  createSession(userId: string, ttlMs: number): SessionRecord
  findSession(sessionId: string): { session: SessionRecord; user: PublicUser } | null
  deleteSession(sessionId: string): void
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
>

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
  getGtoReports(
    userId: string,
    opts?: {
      variant?: string
      format?: string
      players?: number
      street?: string
      diff?: string
      filter?: HandHistoryFilter
    },
  ): GtoReportMetricRow[]
  getQuotaSummary(userId: string): { usedHands: number; limitHands: number; totalHands: number; correctMoves: number; mistakeMoves: number }
  getQuotaUsage(userId: string): ReturnType<IHandAnalysisRepository['getQuotaSummary']> & { totalMoves: number }
  listSavedFilters(userId: string, scope: 'analyze' | 'practice'): SavedFilterRecord[]
  createSavedFilter(userId: string, scope: 'analyze' | 'practice', name: string, filterJson: string): SavedFilterRecord
  deleteSavedFilter(userId: string, id: string): boolean
}

export interface IPracticeRepository {
  listDrills(userId: string, opts?: { type?: 'my' | 'public' | 'all'; format?: string; starredOnly?: boolean; tag?: string }): PracticeDrillRecord[]
  createDrill(userId: string, input: Omit<PracticeDrillRecord, 'id' | 'userId' | 'isPublic' | 'handsPlayed' | 'avgGtoScore' | 'createdAt' | 'updatedAt'>): PracticeDrillRecord
  updateDrill(userId: string, id: string, patch: Partial<Pick<PracticeDrillRecord, 'name' | 'format' | 'tags' | 'starred' | 'sortOrder' | 'configJson'>>): PracticeDrillRecord | null
  deleteDrill(userId: string, id: string): boolean
  listSessions(userId: string, opts?: { format?: string; starredOnly?: boolean; limit?: number }): PracticeSessionRecord[]
  createSessionRecord(userId: string, input: Omit<PracticeSessionRecord, 'id' | 'userId' | 'createdAt'>, id?: string): PracticeSessionRecord
  updateSession(userId: string, id: string, patch: { starred?: boolean; name?: string }): PracticeSessionRecord | null
  toggleSessionStar(userId: string, id: string, starred: boolean): boolean
  listPracticeHands(userId: string, filter?: PracticeHandFilter): { rows: PracticeHandRecord[]; total: number }
  recordPracticeHand(userId: string, input: Omit<PracticeHandRecord, 'id' | 'userId' | 'createdAt'>, id?: string): PracticeHandRecord
  togglePracticeHandStar(userId: string, id: string, starred: boolean): boolean
  getPracticeTotals(userId: string, opts?: { format?: string }): PracticeStatsOverview
  listRangeBuilderAttempts(userId: string, opts?: { limit?: number }): RangeBuilderAttemptRecord[]
  saveRangeBuilderAttempt(userId: string, input: Omit<RangeBuilderAttemptRecord, 'id' | 'userId' | 'createdAt'>): RangeBuilderAttemptRecord
}

export interface IStorageContext {
  gto: IGtoLibraryRepository
  users: IUserRepository
  settings: IUserSettingsRepository
  analysis: IHandAnalysisRepository
  practice: IPracticeRepository
  close(): void
}
