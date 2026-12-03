import { blob, index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

/** Read-only Precomputed GTO Decision Database Schema (data/gto-library.sqlite) */

export const gtoGameModes = sqliteTable('gto_game_modes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  modeKey: text('mode_key').notNull().unique(),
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
    id: integer('id').primaryKey({ autoIncrement: true }),
    spotKey: text('spot_key').notNull().unique(),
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

export const gtoModelSolutions = sqliteTable('gto_model_solutions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  modelId: text('model_id').notNull().unique(),
  payloadZstd: blob('payload_zstd', { mode: 'buffer' }).notNull(),
})
