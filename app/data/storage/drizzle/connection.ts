import { Database } from 'bun:sqlite'
import { drizzle, type BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite'
import * as fs from 'node:fs'
import * as path from 'node:path'

import * as schema from './schema.ts'

export type WorkbenchDb = BunSQLiteDatabase<typeof schema>
export type GtoDb = BunSQLiteDatabase<typeof schema>

const WORKBENCH_DDL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'premium',
  subscription_tier TEXT NOT NULL DEFAULT 'elite',
  monthly_hand_limit INTEGER NOT NULL DEFAULT 100000,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  locale TEXT NOT NULL DEFAULT 'zh',
  variant TEXT NOT NULL DEFAULT 'nlholdem',
  appearance_json TEXT NOT NULL,
  hotkeys_json TEXT NOT NULL,
  game_settings_json TEXT NOT NULL,
  dashboard_tiles_json TEXT NOT NULL,
  trainer_prefs_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_spots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  gametype TEXT NOT NULL,
  depth TEXT NOT NULL,
  url_query TEXT NOT NULL,
  config_json TEXT NOT NULL,
  starred INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saved_spots_user ON saved_spots(user_id);

CREATE TABLE IF NOT EXISTS analysis_batches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  filename TEXT NOT NULL,
  hand_count INTEGER NOT NULL DEFAULT 0,
  graded_count INTEGER NOT NULL DEFAULT 0,
  avg_gto_score REAL NOT NULL DEFAULT 0,
  net_won_bb REAL NOT NULL DEFAULT 0,
  all_in_ev_bb REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_batches_user ON analysis_batches(user_id, created_at);

CREATE TABLE IF NOT EXISTS hand_histories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch_id TEXT NOT NULL REFERENCES analysis_batches(id) ON DELETE CASCADE,
  site TEXT NOT NULL,
  format TEXT NOT NULL,
  players_count INTEGER NOT NULL,
  stakes TEXT NOT NULL,
  rake TEXT NOT NULL,
  hero_nickname TEXT NOT NULL,
  hero_pos TEXT NOT NULL,
  villain_pos TEXT NOT NULL,
  rel_pos TEXT NOT NULL,
  hole_cards TEXT NOT NULL,
  hand_class TEXT NOT NULL,
  board TEXT NOT NULL,
  street_reached TEXT NOT NULL,
  pot_type TEXT NOT NULL,
  hero_preflop_action TEXT NOT NULL,
  aggression TEXT NOT NULL,
  eff_stack_bb REAL NOT NULL,
  pot_bb REAL NOT NULL,
  win_loss_bb REAL NOT NULL,
  all_in_ev_bb REAL NOT NULL,
  won_with_sd_bb REAL NOT NULL,
  won_without_sd_bb REAL NOT NULL,
  ev_loss_bb REAL NOT NULL,
  ev_loss_pct REAL NOT NULL,
  gto_result TEXT NOT NULL,
  gto_score REAL NOT NULL,
  freq_diff_pct REAL NOT NULL,
  status TEXT NOT NULL,
  actions_json TEXT NOT NULL,
  replay_json TEXT NOT NULL,
  raw_text TEXT NOT NULL,
  tag TEXT NOT NULL DEFAULT '',
  tag_color TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  played_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hands_user_played ON hand_histories(user_id, played_at);
CREATE INDEX IF NOT EXISTS idx_hands_user_batch ON hand_histories(user_id, batch_id);
CREATE INDEX IF NOT EXISTS idx_hands_user_format ON hand_histories(user_id, format, pot_type);

CREATE TABLE IF NOT EXISTS saved_filters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  name TEXT NOT NULL,
  filter_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saved_filters_user ON saved_filters(user_id, scope);

CREATE TABLE IF NOT EXISTS practice_drills (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  is_public INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  starred INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  config_json TEXT NOT NULL,
  hands_played INTEGER NOT NULL DEFAULT 0,
  avg_gto_score REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_drills_user ON practice_drills(user_id, is_public);

CREATE TABLE IF NOT EXISTS practice_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  drill_id TEXT,
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  hands_count INTEGER NOT NULL DEFAULT 0,
  moves_count INTEGER NOT NULL DEFAULT 0,
  mistakes_count INTEGER NOT NULL DEFAULT 0,
  gto_score_avg REAL NOT NULL DEFAULT 0,
  ev_loss_total REAL NOT NULL DEFAULT 0,
  ev_loss_avg REAL NOT NULL DEFAULT 0,
  freq_diff_avg REAL NOT NULL DEFAULT 0,
  starred INTEGER NOT NULL DEFAULT 0,
  grading_counts_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_practice_sessions_user ON practice_sessions(user_id, created_at);

CREATE TABLE IF NOT EXISTS practice_hands (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES practice_sessions(id) ON DELETE CASCADE,
  format TEXT NOT NULL,
  pot_type TEXT NOT NULL,
  hero_pos TEXT NOT NULL,
  hole_cards TEXT NOT NULL,
  board TEXT NOT NULL,
  grade TEXT NOT NULL,
  gto_score REAL NOT NULL,
  ev_loss_bb REAL NOT NULL,
  ev_loss_pot_pct REAL NOT NULL,
  freq_diff_pct REAL NOT NULL,
  actions_json TEXT NOT NULL,
  spot_url TEXT NOT NULL,
  starred INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_practice_hands_user ON practice_hands(user_id, pot_type, created_at);

CREATE TABLE IF NOT EXISTS range_builder_attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gametype TEXT NOT NULL,
  depth TEXT NOT NULL,
  spot_key TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  accuracy_pct REAL NOT NULL,
  user_grid_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rb_attempts_user ON range_builder_attempts(user_id, created_at);
`

export const GTO_DDL = `
CREATE TABLE IF NOT EXISTS gto_game_modes (
  id TEXT PRIMARY KEY,
  variant TEXT NOT NULL,
  format TEXT NOT NULL,
  game_type TEXT NOT NULL,
  players INTEGER NOT NULL,
  stack_bb REAL NOT NULL,
  tree_style TEXT NOT NULL,
  stakes TEXT NOT NULL,
  open_size TEXT NOT NULL,
  cash_drop TEXT NOT NULL,
  name TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  node_count INTEGER NOT NULL DEFAULT 0,
  spot_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS gto_nodes (
  spot_key TEXT PRIMARY KEY,
  gametype TEXT NOT NULL,
  depth TEXT NOT NULL,
  preflop_actions TEXT NOT NULL,
  flop_actions TEXT NOT NULL,
  turn_actions TEXT NOT NULL,
  river_actions TEXT NOT NULL,
  board TEXT NOT NULL,
  history_spot INTEGER NOT NULL,
  street TEXT NOT NULL,
  actor_pos TEXT NOT NULL,
  villain_pos TEXT NOT NULL,
  pot_type TEXT NOT NULL,
  pot_bb REAL NOT NULL,
  stack_bb REAL NOT NULL,
  payload_zstd BLOB NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_gto_node_lookup ON gto_nodes(
  gametype, depth, preflop_actions, flop_actions, turn_actions, river_actions, board, history_spot
);
CREATE INDEX IF NOT EXISTS idx_gto_nodes_board ON gto_nodes(gametype, depth, board);

CREATE TABLE IF NOT EXISTS gto_flop_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gametype TEXT NOT NULL,
  depth TEXT NOT NULL,
  preflop_actions TEXT NOT NULL,
  flop TEXT NOT NULL,
  suit_class TEXT NOT NULL,
  pair_class TEXT NOT NULL,
  conn_class TEXT NOT NULL,
  high_card TEXT NOT NULL,
  mid_card TEXT NOT NULL,
  low_card TEXT NOT NULL,
  subset_25 INTEGER NOT NULL DEFAULT 0,
  subset_49 INTEGER NOT NULL DEFAULT 0,
  subset_85 INTEGER NOT NULL DEFAULT 1,
  oop_eq REAL NOT NULL,
  ip_eq REAL NOT NULL,
  oop_ev REAL NOT NULL,
  ip_ev REAL NOT NULL,
  pot_bb REAL NOT NULL,
  action_freqs_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gto_flop_reports_key ON gto_flop_reports(gametype, depth, preflop_actions);
`

function ensureParentDir(dbPath: string) {
  if (!dbPath || dbPath === ':memory:') return
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
}

export function openWorkbenchSqlite(dbPath: string): { sqlite: Database; db: WorkbenchDb } {
  ensureParentDir(dbPath)
  const sqlite = new Database(dbPath, { create: true })
  sqlite.exec(WORKBENCH_DDL)
  return { sqlite, db: drizzle(sqlite, { schema }) }
}

export function openGtoLibrarySqlite(
  dbPath: string,
  options: { readonly?: boolean } = {},
): { sqlite: Database; db: GtoDb } {
  const readonly = options.readonly ?? true
  if (readonly && dbPath !== ':memory:' && !fs.existsSync(dbPath)) {
    // Missing precomputed file in test/bootstrap: open empty in-memory schema read-only fallback
    const sqlite = new Database(':memory:')
    sqlite.exec(GTO_DDL)
    return { sqlite, db: drizzle(sqlite, { schema }) }
  }
  if (!readonly) {
    ensureParentDir(dbPath)
    const sqlite = new Database(dbPath, { create: true, readwrite: true })
    sqlite.exec('PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;')
    sqlite.exec(GTO_DDL)
    return { sqlite, db: drizzle(sqlite, { schema }) }
  }
  const sqlite = dbPath === ':memory:' ? new Database(':memory:') : new Database(dbPath, { readonly: true })
  if (dbPath === ':memory:') sqlite.exec(GTO_DDL)
  return { sqlite, db: drizzle(sqlite, { schema }) }
}
