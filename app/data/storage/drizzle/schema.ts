import { blob, index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

/* ============================================================================
 * 1. Read-Only Precomputed GTO Decision Database Schema (data/gto-library.sqlite)
 * ============================================================================ */

export const gtoGameModes = sqliteTable('gto_game_modes', {
  id: text('id').primaryKey(),
  variant: text('variant').notNull(),
  format: text('format').notNull(),
  gameType: text('game_type').notNull(),
  players: integer('players').notNull(),
  stackBb: real('stack_bb').notNull(),
  treeStyle: text('tree_style').notNull(),
  stakes: text('stakes').notNull(),
  openSize: text('open_size').notNull(),
  cashDrop: text('cash_drop').notNull(),
  name: text('name').notNull(),
  isDefault: integer('is_default').notNull().default(0),
  nodeCount: integer('node_count').notNull().default(0),
  spotCount: integer('spot_count').notNull().default(0),
})

export const gtoNodes = sqliteTable(
  'gto_nodes',
  {
    spotKey: text('spot_key').primaryKey(),
    gametype: text('gametype').notNull(),
    depth: text('depth').notNull(),
    preflopActions: text('preflop_actions').notNull(),
    flopActions: text('flop_actions').notNull(),
    turnActions: text('turn_actions').notNull(),
    riverActions: text('river_actions').notNull(),
    board: text('board').notNull(),
    historySpot: integer('history_spot').notNull(),
    street: text('street').notNull(),
    actorPos: text('actor_pos').notNull(),
    villainPos: text('villain_pos').notNull(),
    potType: text('pot_type').notNull(),
    potBb: real('pot_bb').notNull(),
    stackBb: real('stack_bb').notNull(),
    payloadZstd: blob('payload_zstd', { mode: 'buffer' }).notNull(),
  },
  (t) => [
    uniqueIndex('uq_gto_node_lookup').on(
      t.gametype,
      t.depth,
      t.preflopActions,
      t.flopActions,
      t.turnActions,
      t.riverActions,
      t.board,
      t.historySpot,
    ),
    index('idx_gto_nodes_board').on(t.gametype, t.depth, t.board),
  ],
)

export const gtoFlopReports = sqliteTable(
  'gto_flop_reports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    gametype: text('gametype').notNull(),
    depth: text('depth').notNull(),
    preflopActions: text('preflop_actions').notNull(),
    flop: text('flop').notNull(),
    suitClass: text('suit_class').notNull(),
    pairClass: text('pair_class').notNull(),
    connClass: text('conn_class').notNull(),
    highCard: text('high_card').notNull(),
    midCard: text('mid_card').notNull(),
    lowCard: text('low_card').notNull(),
    subset25: integer('subset_25').notNull().default(0),
    subset49: integer('subset_49').notNull().default(0),
    subset85: integer('subset_85').notNull().default(1),
    oopEq: real('oop_eq').notNull(),
    ipEq: real('ip_eq').notNull(),
    oopEv: real('oop_ev').notNull(),
    ipEv: real('ip_ev').notNull(),
    potBb: real('pot_bb').notNull(),
    actionFreqsJson: text('action_freqs_json').notNull(),
  },
  (t) => [index('idx_gto_flop_reports_key').on(t.gametype, t.depth, t.preflopActions)],
)

/* ============================================================================
 * 2. Multi-User Application Database Schema (data/workbench.sqlite)
 * ============================================================================ */

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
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
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_sessions_user').on(t.userId)],
)

export const userSettings = sqliteTable('user_settings', {
  userId: text('user_id')
    .primaryKey()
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
    id: text('id').primaryKey(),
    userId: text('user_id')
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
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    filename: text('filename').notNull(),
    handCount: integer('hand_count').notNull().default(0),
    gradedCount: integer('graded_count').notNull().default(0),
    avgGtoScore: real('avg_gto_score').notNull().default(0),
    netWonBb: real('net_won_bb').notNull().default(0),
    allInEvBb: real('all_in_ev_bb').notNull().default(0),
    status: text('status').notNull().default('completed'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_batches_user').on(t.userId, t.createdAt)],
)

export const handHistories = sqliteTable(
  'hand_histories',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    batchId: text('batch_id')
      .notNull()
      .references(() => analysisBatches.id, { onDelete: 'cascade' }),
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
  ],
)

export const savedFilters = sqliteTable(
  'saved_filters',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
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
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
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
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    drillId: text('drill_id'),
    name: text('name').notNull(),
    format: text('format').notNull(),
    handsCount: integer('hands_count').notNull().default(0),
    movesCount: integer('moves_count').notNull().default(0),
    mistakesCount: integer('mistakes_count').notNull().default(0),
    gtoScoreAvg: real('gto_score_avg').notNull().default(0),
    evLossTotal: real('ev_loss_total').notNull().default(0),
    evLossAvg: real('ev_loss_avg').notNull().default(0),
    freqDiffAvg: real('freq_diff_avg').notNull().default(0),
    starred: integer('starred').notNull().default(0),
    gradingCountsJson: text('grading_counts_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_practice_sessions_user').on(t.userId, t.createdAt)],
)

export const practiceHands = sqliteTable(
  'practice_hands',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').references(() => practiceSessions.id, { onDelete: 'cascade' }),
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
  },
  (t) => [index('idx_practice_hands_user').on(t.userId, t.potType, t.createdAt)],
)

export const rangeBuilderAttempts = sqliteTable(
  'range_builder_attempts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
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
