import { sql } from 'drizzle-orm'
import { check, foreignKey, index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { PracticeAction, PracticeDecisionInput, PracticeGrade, PracticeHandResult, PracticeHandStatus } from '../../public/practice-records.ts'
import type { RangeStrategyGrid } from '../../public/range-strategies.ts'

/** Multi-User Application Database Schema (data/workbench.sqlite) */

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  legacyId: text('legacy_id').unique(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('premium'),
  subscriptionTier: text('subscription_tier').notNull().default('elite'),
  monthlyHandLimit: integer('monthly_hand_limit').notNull().default(100000),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

export const sessions = sqliteTable(
  'sessions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    token: text('token').notNull().unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_sessions_user').on(t.userId)],
)

export const userSettings = sqliteTable('user_settings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  locale: text('locale').notNull().default('zh'),
  variant: text('variant').notNull().default('nlholdem'),
  appearanceJson: text('appearance_json').notNull(),
  hotkeysJson: text('hotkeys_json').notNull(),
  gameSettingsJson: text('game_settings_json').notNull(),
  dashboardTilesJson: text('dashboard_tiles_json').notNull(),
  trainerPrefsJson: text('trainer_prefs_json').notNull(),
  updatedAt: integer('updated_at').notNull(),
})

export const savedSpots = sqliteTable(
  'saved_spots',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    legacyId: text('legacy_id').unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    gametype: text('gametype').notNull(),
    depth: text('depth').notNull(),
    urlQuery: text('url_query').notNull(),
    configJson: text('config_json').notNull(),
    starred: integer('starred').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_saved_spots_user').on(t.userId)],
)

export const analysisBatches = sqliteTable(
  'analysis_batches',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    legacyId: text('legacy_id').unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    filename: text('filename').notNull(),
    handCount: integer('hand_count').notNull().default(0),
    gradedCount: integer('graded_count').notNull().default(0),
    avgGtoScore: real('avg_gto_score').notNull().default(0),
    netWonBb: real('net_won_bb').notNull().default(0),
    allInEvBb: real('all_in_ev_bb').default(0),
    status: text('status').notNull().default('completed'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_batches_user').on(t.userId, t.createdAt)],
)

export const handHistories = sqliteTable(
  'hand_histories',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    legacyId: text('legacy_id').unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    batchId: integer('batch_id')
      .notNull()
      .references(() => analysisBatches.id, { onDelete: 'cascade' }),
    externalHandId: text('external_hand_id').notNull().default(''),
    site: text('site').notNull(),
    format: text('format').notNull(),
    playersCount: integer('players_count').notNull(),
    stakes: text('stakes').notNull(),
    rake: text('rake').notNull(),
    heroNickname: text('hero_nickname').notNull(),
    heroPos: text('hero_pos').notNull(),
    villainPos: text('villain_pos').notNull(),
    relPos: text('rel_pos').notNull(),
    holeCards: text('hole_cards').notNull(),
    handClass: text('hand_class').notNull(),
    board: text('board').notNull(),
    streetReached: text('street_reached').notNull(),
    potType: text('pot_type').notNull(),
    heroPreflopAction: text('hero_preflop_action').notNull(),
    aggression: text('aggression').notNull(),
    effStackBb: real('eff_stack_bb').notNull(),
    potBb: real('pot_bb').notNull(),
    winLossBb: real('win_loss_bb').notNull(),
    allInEvBb: real('all_in_ev_bb').notNull(),
    wonWithSdBb: real('won_with_sd_bb').notNull(),
    wonWithoutSdBb: real('won_without_sd_bb').notNull(),
    evLossBb: real('ev_loss_bb').notNull(),
    evLossPct: real('ev_loss_pct').notNull(),
    gtoResult: text('gto_result').notNull(),
    gtoScore: real('gto_score').notNull(),
    freqDiffPct: real('freq_diff_pct').notNull(),
    status: text('status').notNull(),
    actionsJson: text('actions_json').notNull(),
    replayJson: text('replay_json').notNull(),
    rawText: text('raw_text').notNull(),
    tag: text('tag').notNull().default(''),
    tagColor: text('tag_color').notNull().default(''),
    note: text('note').notNull().default(''),
    playedAt: integer('played_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('idx_hands_user_played').on(t.userId, t.playedAt),
    index('idx_hands_user_batch').on(t.userId, t.batchId),
    index('idx_hands_user_format').on(t.userId, t.format, t.potType),
    index('idx_hands_user_ext_id').on(t.userId, t.site, t.externalHandId),
  ],
)

export const quotaUsageLogs = sqliteTable(
  'quota_usage_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    legacyId: text('legacy_id').unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    monthKey: text('month_key').notNull(),
    handsCount: integer('hands_count').notNull(),
    batchId: integer('batch_id'),
    legacyBatchId: text('legacy_batch_id'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_quota_usage_user_month').on(t.userId, t.monthKey)],
)

export const savedFilters = sqliteTable(
  'saved_filters',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    legacyId: text('legacy_id').unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull(),
    name: text('name').notNull(),
    filterJson: text('filter_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_saved_filters_user').on(t.userId, t.scope)],
)

export const practiceDrills = sqliteTable(
  'practice_drills',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    legacyId: text('legacy_id').unique(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    isPublic: integer('is_public').notNull().default(0),
    name: text('name').notNull(),
    format: text('format').notNull(),
    tagsJson: text('tags_json').notNull(),
    starred: integer('starred').notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
    configJson: text('config_json').notNull(),
    handsPlayed: integer('hands_played').notNull().default(0),
    avgGtoScore: real('avg_gto_score').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('idx_drills_user').on(t.userId, t.isPublic)],
)

export const practiceSessions = sqliteTable(
  'practice_sessions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    writeKey: text('write_key').notNull().unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    drillId: integer('drill_id'),
    legacyDrillId: text('legacy_drill_id'),
    name: text('name').notNull(),
    format: text('format').notNull(),
    handsCount: integer('hands_count').notNull().default(0),
    movesCount: integer('moves_count').notNull().default(0),
    mistakesCount: integer('mistakes_count').notNull().default(0),
    gtoScoreAvg: real('gto_score_avg').notNull().default(0),
    evLossTotal: real('ev_loss_total').notNull().default(0),
    evLossAvg: real('ev_loss_avg').notNull().default(0),
    freqDiffAvg: real('freq_diff_avg').notNull().default(0),
    scoreSum: real('raw_score_sum'),
    evLossSum: real('raw_ev_loss_sum'),
    freqDiffSum: real('raw_freq_diff_sum'),
    starred: integer('starred').notNull().default(0),
    gradingCountsJson: text('grading_counts_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('idx_practice_sessions_user').on(t.userId, t.createdAt),
    index('idx_practice_sessions_user_drill').on(t.userId, t.drillId),
    uniqueIndex('idx_practice_sessions_owner').on(t.userId, t.id),
  ],
)

export const practiceHands = sqliteTable(
  'practice_hands',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    writeKey: text('write_key').notNull().unique(),
    userId: integer('user_id').notNull(),
    sessionId: integer('session_id').notNull(),
    format: text('format').notNull(),
    potType: text('pot_type').notNull(),
    heroPos: text('hero_pos').notNull(),
    holeCards: text('hole_cards').notNull(),
    board: text('board').notNull(),
    revision: integer('revision').notNull(),
    status: text('status').$type<PracticeHandStatus>().notNull(),
    actions: text('actions_json', { mode: 'json' }).$type<PracticeAction[]>().notNull(),
    result: text('result_json', { mode: 'json' }).$type<PracticeHandResult>(),
    starred: integer('starred').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.userId, t.sessionId],
      foreignColumns: [practiceSessions.userId, practiceSessions.id],
    }).onDelete('cascade'),
    index('idx_practice_hands_owner_created').on(t.userId, t.createdAt, t.id),
    index('idx_practice_hands_session_created').on(t.userId, t.sessionId, t.createdAt, t.id),
    check('practice_hand_revision', sql`${t.revision} >= 0`),
    check('practice_hand_status', sql`${t.status} IN ('in_progress', 'completed', 'partial')`),
  ],
)

export const practiceDecisions = sqliteTable(
  'practice_decisions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    writeKey: text('write_key').notNull().unique(),
    handId: integer('hand_id').notNull().references(() => practiceHands.id, { onDelete: 'cascade' }),
    actionIndex: integer('action_index').notNull(),
    board: text('board').notNull(),
    grade: text('grade').$type<PracticeGrade>().notNull(),
    gtoScore: real('gto_score').notNull(),
    evLossBb: real('ev_loss_bb').notNull(),
    evLossPotPct: real('ev_loss_pot_pct').notNull(),
    freqDiffPct: real('freq_diff_pct').notNull(),
    spotUrl: text('spot_url').notNull(),
    answer: text('answer_json', { mode: 'json' }).$type<NonNullable<PracticeDecisionInput['answer']>>(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_practice_decisions_hand_action').on(t.handId, t.actionIndex),
    check('practice_decision_action_index', sql`${t.actionIndex} >= 0`),
    check('practice_decision_grade', sql`${t.grade} IN ('best', 'correct', 'inaccuracy', 'mistake', 'blunder')`),
  ],
)

// Original decision snapshots retained by the hand-grain migration.
export const practiceLegacyDecisions = sqliteTable(
  'practice_legacy_decisions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    legacyId: text('legacy_id').unique(),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    sessionId: integer('session_id').notNull().references(() => practiceSessions.id, { onDelete: 'cascade' }),
    format: text('format').notNull(),
    potType: text('pot_type').notNull(),
    heroPos: text('hero_pos').notNull(),
    holeCards: text('hole_cards').notNull(),
    board: text('board').notNull(),
    grade: text('grade').notNull(),
    gtoScore: real('gto_score').notNull(),
    evLossBb: real('ev_loss_bb').notNull(),
    evLossPotPct: real('ev_loss_pot_pct').notNull(),
    freqDiffPct: real('freq_diff_pct').notNull(),
    actionsJson: text('actions_json').notNull(),
    spotUrl: text('spot_url').notNull(),
    starred: integer('starred').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    sourceHandId: text('hand_id'),
  },
  (t) => [
    index('idx_practice_hands_user').on(t.userId, t.potType, t.createdAt),
    index('idx_practice_hands_user_session_hand').on(t.userId, t.sessionId, t.sourceHandId),
  ],
)

export const rangeBuilderAttempts = sqliteTable(
  'range_builder_attempts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    legacyId: text('legacy_id').unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    gametype: text('gametype').notNull(),
    depth: text('depth').notNull(),
    spotKey: text('spot_key').notNull(),
    difficulty: text('difficulty').notNull(),
    accuracyPct: real('accuracy_pct').notNull(),
    userGridJson: text('user_grid_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_rb_attempts_user').on(t.userId, t.createdAt)],
)

export const rangeStrategies = sqliteTable(
  'range_strategies',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    legacyId: text('legacy_id').unique(),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    gametype: text('gametype').notNull(),
    depth: text('depth').notNull(),
    spotId: text('spot_id').notNull(),
    grid: text('grid_json', { mode: 'json' }).$type<RangeStrategyGrid>().notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('idx_range_strategies_user_updated').on(t.userId, t.updatedAt),
    check('range_strategies_grid_object', sql`json_valid(${t.grid}) AND json_type(${t.grid}) = 'object'`),
  ],
)
