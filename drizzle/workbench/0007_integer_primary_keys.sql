-- Rebuild the Workbench tables with database-assigned integer identifiers.
-- Keep prior identifiers as lookup aliases, authentication tokens and write keys.
-- References are copied against the replacement tables with foreign keys enabled.
-- Existing canonical positive decimal identifiers up to 15 digits are reused before
-- allocating new numbers so decimal URLs cannot collide with their legacy aliases.
CREATE TABLE new_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  legacy_id TEXT,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'premium' NOT NULL,
  subscription_tier TEXT DEFAULT 'elite' NOT NULL,
  monthly_hand_limit INTEGER DEFAULT 100000 NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX users_legacy_id_unique ON new_users (legacy_id);
--> statement-breakpoint
INSERT INTO new_users (id, legacy_id, email, display_name, password_hash, role, subscription_tier,
  monthly_hand_limit, created_at, updated_at)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, old.email, old.display_name, old.password_hash, old.role, old.subscription_tier,
  old.monthly_hand_limit, old.created_at, old.updated_at
FROM users AS old
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  token TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX sessions_token_unique ON new_sessions (token);
--> statement-breakpoint
INSERT INTO new_sessions (token, user_id, expires_at, created_at)
SELECT old.id, account.id, old.expires_at, old.created_at
FROM sessions AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
ORDER BY old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_user_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  user_id INTEGER NOT NULL,
  locale TEXT DEFAULT 'zh' NOT NULL,
  variant TEXT DEFAULT 'nlholdem' NOT NULL,
  appearance_json TEXT NOT NULL,
  hotkeys_json TEXT NOT NULL,
  game_settings_json TEXT NOT NULL,
  dashboard_tiles_json TEXT NOT NULL,
  trainer_prefs_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
INSERT INTO new_user_settings (user_id, locale, variant, appearance_json, hotkeys_json,
  game_settings_json, dashboard_tiles_json, trainer_prefs_json, updated_at)
SELECT account.id, old.locale, old.variant, old.appearance_json, old.hotkeys_json,
  old.game_settings_json, old.dashboard_tiles_json, old.trainer_prefs_json, old.updated_at
FROM user_settings AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
ORDER BY old.user_id;
--> statement-breakpoint
CREATE TABLE new_saved_spots (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  legacy_id TEXT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  gametype TEXT NOT NULL,
  depth TEXT NOT NULL,
  url_query TEXT NOT NULL,
  config_json TEXT NOT NULL,
  starred INTEGER DEFAULT 0 NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX saved_spots_legacy_id_unique ON new_saved_spots (legacy_id);
--> statement-breakpoint
INSERT INTO new_saved_spots (id, legacy_id, user_id, name, gametype, depth, url_query, config_json,
  starred, created_at)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, account.id, old.name, old.gametype, old.depth, old.url_query, old.config_json,
  old.starred, old.created_at
FROM saved_spots AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_analysis_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  legacy_id TEXT,
  user_id INTEGER NOT NULL,
  source TEXT NOT NULL,
  filename TEXT NOT NULL,
  hand_count INTEGER DEFAULT 0 NOT NULL,
  graded_count INTEGER DEFAULT 0 NOT NULL,
  avg_gto_score REAL DEFAULT 0 NOT NULL,
  net_won_bb REAL DEFAULT 0 NOT NULL,
  status TEXT DEFAULT 'completed' NOT NULL,
  created_at INTEGER NOT NULL,
  all_in_ev_bb REAL DEFAULT 0,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX analysis_batches_legacy_id_unique ON new_analysis_batches (legacy_id);
--> statement-breakpoint
INSERT INTO new_analysis_batches (id, legacy_id, user_id, source, filename, hand_count,
  graded_count, avg_gto_score, net_won_bb, status, created_at, all_in_ev_bb)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, account.id, old.source, old.filename, old.hand_count, old.graded_count, old.avg_gto_score,
  old.net_won_bb, old.status, old.created_at, old.all_in_ev_bb
FROM analysis_batches AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_hand_histories (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  legacy_id TEXT,
  user_id INTEGER NOT NULL,
  batch_id INTEGER NOT NULL,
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
  tag TEXT DEFAULT '' NOT NULL,
  tag_color TEXT DEFAULT '' NOT NULL,
  note TEXT DEFAULT '' NOT NULL,
  played_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  external_hand_id TEXT DEFAULT '' NOT NULL,
  FOREIGN KEY (batch_id) REFERENCES new_analysis_batches (id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX hand_histories_legacy_id_unique ON new_hand_histories (legacy_id);
--> statement-breakpoint
INSERT INTO new_hand_histories (id, legacy_id, user_id, batch_id, site, format, players_count,
  stakes, rake, hero_nickname, hero_pos, villain_pos, rel_pos, hole_cards, hand_class, board,
  street_reached, pot_type, hero_preflop_action, aggression, eff_stack_bb, pot_bb, win_loss_bb,
  all_in_ev_bb, won_with_sd_bb, won_without_sd_bb, ev_loss_bb, ev_loss_pct, gto_result, gto_score,
  freq_diff_pct, status, actions_json, replay_json, raw_text, tag, tag_color, note, played_at,
  created_at, external_hand_id)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, account.id, batch.id, old.site, old.format, old.players_count, old.stakes, old.rake,
  old.hero_nickname, old.hero_pos, old.villain_pos, old.rel_pos, old.hole_cards, old.hand_class,
  old.board, old.street_reached, old.pot_type, old.hero_preflop_action, old.aggression,
  old.eff_stack_bb, old.pot_bb, old.win_loss_bb, old.all_in_ev_bb, old.won_with_sd_bb,
  old.won_without_sd_bb, old.ev_loss_bb, old.ev_loss_pct, old.gto_result, old.gto_score,
  old.freq_diff_pct, old.status, old.actions_json, old.replay_json, old.raw_text, old.tag,
  old.tag_color, old.note, old.played_at, old.created_at, old.external_hand_id
FROM hand_histories AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
LEFT JOIN new_analysis_batches AS batch ON batch.legacy_id = old.batch_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_quota_usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  legacy_id TEXT,
  user_id INTEGER NOT NULL,
  month_key TEXT NOT NULL,
  hands_count INTEGER NOT NULL,
  batch_id INTEGER,
  legacy_batch_id TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX quota_usage_logs_legacy_id_unique ON new_quota_usage_logs (legacy_id);
--> statement-breakpoint
INSERT INTO new_quota_usage_logs (id, legacy_id, user_id, month_key, hands_count, batch_id,
  legacy_batch_id, created_at)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, account.id, old.month_key, old.hands_count, batch.id,
  CASE WHEN batch.id IS NULL THEN old.batch_id END, old.created_at
FROM quota_usage_logs AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
LEFT JOIN new_analysis_batches AS batch ON batch.legacy_id = old.batch_id AND batch.user_id = account.id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_saved_filters (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  legacy_id TEXT,
  user_id INTEGER NOT NULL,
  scope TEXT NOT NULL,
  name TEXT NOT NULL,
  filter_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX saved_filters_legacy_id_unique ON new_saved_filters (legacy_id);
--> statement-breakpoint
INSERT INTO new_saved_filters (id, legacy_id, user_id, scope, name, filter_json, created_at)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, account.id, old.scope, old.name, old.filter_json, old.created_at
FROM saved_filters AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_practice_drills (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  legacy_id TEXT,
  user_id INTEGER,
  is_public INTEGER DEFAULT 0 NOT NULL,
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  starred INTEGER DEFAULT 0 NOT NULL,
  sort_order INTEGER DEFAULT 0 NOT NULL,
  config_json TEXT NOT NULL,
  hands_played INTEGER DEFAULT 0 NOT NULL,
  avg_gto_score REAL DEFAULT 0 NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX practice_drills_legacy_id_unique ON new_practice_drills (legacy_id);
--> statement-breakpoint
INSERT INTO new_practice_drills (id, legacy_id, user_id, is_public, name, format, tags_json,
  starred, sort_order, config_json, hands_played, avg_gto_score, created_at, updated_at)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, CASE WHEN old.user_id IS NULL THEN NULL ELSE coalesce(account.id, -1) END, old.is_public,
  old.name, old.format, old.tags_json, old.starred, old.sort_order, old.config_json,
  old.hands_played, old.avg_gto_score, old.created_at, old.updated_at
FROM practice_drills AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_practice_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  write_key TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  drill_id INTEGER,
  legacy_drill_id TEXT,
  name TEXT NOT NULL,
  format TEXT NOT NULL,
  hands_count INTEGER DEFAULT 0 NOT NULL,
  moves_count INTEGER DEFAULT 0 NOT NULL,
  mistakes_count INTEGER DEFAULT 0 NOT NULL,
  gto_score_avg REAL DEFAULT 0 NOT NULL,
  ev_loss_total REAL DEFAULT 0 NOT NULL,
  ev_loss_avg REAL DEFAULT 0 NOT NULL,
  freq_diff_avg REAL DEFAULT 0 NOT NULL,
  starred INTEGER DEFAULT 0 NOT NULL,
  grading_counts_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  raw_score_sum REAL,
  raw_ev_loss_sum REAL,
  raw_freq_diff_sum REAL,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX practice_sessions_write_key_unique ON new_practice_sessions (write_key);
--> statement-breakpoint
CREATE UNIQUE INDEX new_practice_sessions_owner ON new_practice_sessions (user_id, id);
--> statement-breakpoint
INSERT INTO new_practice_sessions (id, write_key, user_id, drill_id, legacy_drill_id, name, format,
  hands_count, moves_count, mistakes_count, gto_score_avg, ev_loss_total, ev_loss_avg,
  freq_diff_avg, starred, grading_counts_json, created_at, raw_score_sum, raw_ev_loss_sum,
  raw_freq_diff_sum)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, account.id, drill.id, CASE WHEN drill.id IS NULL THEN old.drill_id END, old.name,
  old.format, old.hands_count, old.moves_count, old.mistakes_count, old.gto_score_avg,
  old.ev_loss_total, old.ev_loss_avg, old.freq_diff_avg, old.starred, old.grading_counts_json,
  old.created_at, old.raw_score_sum, old.raw_ev_loss_sum, old.raw_freq_diff_sum
FROM practice_sessions AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
LEFT JOIN new_practice_drills AS drill ON drill.legacy_id = old.drill_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_practice_hands (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  write_key TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  session_id INTEGER NOT NULL,
  format TEXT NOT NULL,
  pot_type TEXT NOT NULL,
  hero_pos TEXT NOT NULL,
  hole_cards TEXT NOT NULL,
  board TEXT NOT NULL,
  revision INTEGER NOT NULL,
  status TEXT NOT NULL,
  actions_json TEXT NOT NULL,
  result_json TEXT,
  starred INTEGER DEFAULT 0 NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id, session_id) REFERENCES new_practice_sessions (user_id, id) ON DELETE CASCADE,
  CONSTRAINT practice_hand_revision CHECK (revision >= 0),
  CONSTRAINT practice_hand_status CHECK (status IN ('in_progress', 'completed', 'partial'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX practice_hands_write_key_unique ON new_practice_hands (write_key);
--> statement-breakpoint
INSERT INTO new_practice_hands (id, write_key, user_id, session_id, format, pot_type, hero_pos,
  hole_cards, board, revision, status, actions_json, result_json, starred, created_at)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, account.id, practice_session.id, old.format, old.pot_type, old.hero_pos, old.hole_cards,
  old.board, old.revision, old.status, old.actions_json, old.result_json, old.starred,
  old.created_at
FROM practice_hands AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
LEFT JOIN new_practice_sessions AS practice_session ON practice_session.write_key = old.session_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_practice_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  write_key TEXT NOT NULL,
  hand_id INTEGER NOT NULL,
  action_index INTEGER NOT NULL,
  board TEXT NOT NULL,
  grade TEXT NOT NULL,
  gto_score REAL NOT NULL,
  ev_loss_bb REAL NOT NULL,
  ev_loss_pot_pct REAL NOT NULL,
  freq_diff_pct REAL NOT NULL,
  spot_url TEXT NOT NULL,
  answer_json TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (hand_id) REFERENCES new_practice_hands (id) ON DELETE CASCADE,
  CONSTRAINT practice_decision_action_index CHECK (action_index >= 0),
  CONSTRAINT practice_decision_grade CHECK (grade IN ('best', 'correct', 'inaccuracy', 'mistake', 'blunder'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX practice_decisions_write_key_unique ON new_practice_decisions (write_key);
--> statement-breakpoint
INSERT INTO new_practice_decisions (id, write_key, hand_id, action_index, board, grade, gto_score,
  ev_loss_bb, ev_loss_pot_pct, freq_diff_pct, spot_url, answer_json, created_at)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, hand.id, old.action_index, old.board, old.grade, old.gto_score, old.ev_loss_bb,
  old.ev_loss_pot_pct, old.freq_diff_pct, old.spot_url, old.answer_json, old.created_at
FROM practice_decisions AS old
LEFT JOIN new_practice_hands AS hand ON hand.write_key = old.hand_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_practice_legacy_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  legacy_id TEXT,
  user_id INTEGER NOT NULL,
  session_id INTEGER NOT NULL,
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
  starred INTEGER DEFAULT 0 NOT NULL,
  created_at INTEGER NOT NULL,
  hand_id TEXT,
  FOREIGN KEY (session_id) REFERENCES new_practice_sessions (id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX practice_legacy_decisions_legacy_id_unique ON new_practice_legacy_decisions (legacy_id);
--> statement-breakpoint
INSERT INTO new_practice_legacy_decisions (id, legacy_id, user_id, session_id, format, pot_type,
  hero_pos, hole_cards, board, grade, gto_score, ev_loss_bb, ev_loss_pot_pct, freq_diff_pct,
  actions_json, spot_url, starred, created_at, hand_id)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, account.id, practice_session.id, old.format, old.pot_type, old.hero_pos, old.hole_cards,
  old.board, old.grade, old.gto_score, old.ev_loss_bb, old.ev_loss_pot_pct, old.freq_diff_pct,
  old.actions_json, old.spot_url, old.starred, old.created_at, old.hand_id
FROM practice_legacy_decisions AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
LEFT JOIN new_practice_sessions AS practice_session ON practice_session.write_key = old.session_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_range_builder_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  legacy_id TEXT,
  user_id INTEGER NOT NULL,
  gametype TEXT NOT NULL,
  depth TEXT NOT NULL,
  spot_key TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  accuracy_pct REAL NOT NULL,
  user_grid_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX range_builder_attempts_legacy_id_unique ON new_range_builder_attempts (legacy_id);
--> statement-breakpoint
INSERT INTO new_range_builder_attempts (id, legacy_id, user_id, gametype, depth, spot_key,
  difficulty, accuracy_pct, user_grid_json, created_at)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, account.id, old.gametype, old.depth, old.spot_key, old.difficulty, old.accuracy_pct,
  old.user_grid_json, old.created_at
FROM range_builder_attempts AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
CREATE TABLE new_range_strategies (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  legacy_id TEXT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  gametype TEXT NOT NULL,
  depth TEXT NOT NULL,
  spot_id TEXT NOT NULL,
  grid_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES new_users (id) ON DELETE CASCADE,
  CONSTRAINT range_strategies_grid_object CHECK (json_valid(grid_json) AND json_type(grid_json) = 'object')
);
--> statement-breakpoint
CREATE UNIQUE INDEX range_strategies_legacy_id_unique ON new_range_strategies (legacy_id);
--> statement-breakpoint
INSERT INTO new_range_strategies (id, legacy_id, user_id, name, gametype, depth, spot_id, grid_json,
  created_at, updated_at)
SELECT CASE WHEN length(old.id) <= 15 AND CAST(old.id AS INTEGER) > 0
    AND CAST(CAST(old.id AS INTEGER) AS TEXT) = old.id
    THEN CAST(old.id AS INTEGER) END AS previous_number,
  old.id, account.id, old.name, old.gametype, old.depth, old.spot_id, old.grid_json, old.created_at,
  old.updated_at
FROM range_strategies AS old
LEFT JOIN new_users AS account ON account.legacy_id = old.user_id
ORDER BY previous_number IS NULL, old.created_at, old.id;
--> statement-breakpoint
-- Drop the original tables in reverse FK order after all records have been copied.
DROP TABLE range_strategies;
--> statement-breakpoint
DROP TABLE range_builder_attempts;
--> statement-breakpoint
DROP TABLE practice_legacy_decisions;
--> statement-breakpoint
DROP TABLE practice_decisions;
--> statement-breakpoint
DROP TABLE practice_hands;
--> statement-breakpoint
DROP TABLE practice_sessions;
--> statement-breakpoint
DROP TABLE practice_drills;
--> statement-breakpoint
DROP TABLE saved_filters;
--> statement-breakpoint
DROP TABLE quota_usage_logs;
--> statement-breakpoint
DROP TABLE hand_histories;
--> statement-breakpoint
DROP TABLE analysis_batches;
--> statement-breakpoint
DROP TABLE saved_spots;
--> statement-breakpoint
DROP TABLE user_settings;
--> statement-breakpoint
DROP TABLE sessions;
--> statement-breakpoint
DROP TABLE users;
--> statement-breakpoint
ALTER TABLE new_users RENAME TO users;
--> statement-breakpoint
ALTER TABLE new_sessions RENAME TO sessions;
--> statement-breakpoint
ALTER TABLE new_user_settings RENAME TO user_settings;
--> statement-breakpoint
ALTER TABLE new_saved_spots RENAME TO saved_spots;
--> statement-breakpoint
ALTER TABLE new_analysis_batches RENAME TO analysis_batches;
--> statement-breakpoint
ALTER TABLE new_hand_histories RENAME TO hand_histories;
--> statement-breakpoint
ALTER TABLE new_quota_usage_logs RENAME TO quota_usage_logs;
--> statement-breakpoint
ALTER TABLE new_saved_filters RENAME TO saved_filters;
--> statement-breakpoint
ALTER TABLE new_practice_drills RENAME TO practice_drills;
--> statement-breakpoint
ALTER TABLE new_practice_sessions RENAME TO practice_sessions;
--> statement-breakpoint
ALTER TABLE new_practice_hands RENAME TO practice_hands;
--> statement-breakpoint
ALTER TABLE new_practice_decisions RENAME TO practice_decisions;
--> statement-breakpoint
ALTER TABLE new_practice_legacy_decisions RENAME TO practice_legacy_decisions;
--> statement-breakpoint
ALTER TABLE new_range_builder_attempts RENAME TO range_builder_attempts;
--> statement-breakpoint
ALTER TABLE new_range_strategies RENAME TO range_strategies;
--> statement-breakpoint
CREATE UNIQUE INDEX users_email_unique ON users (email);
--> statement-breakpoint
CREATE INDEX idx_sessions_user ON sessions (user_id);
--> statement-breakpoint
CREATE UNIQUE INDEX user_settings_user_id_unique ON user_settings (user_id);
--> statement-breakpoint
CREATE INDEX idx_saved_spots_user ON saved_spots (user_id);
--> statement-breakpoint
CREATE INDEX idx_batches_user ON analysis_batches (user_id,created_at);
--> statement-breakpoint
CREATE INDEX idx_hands_user_batch ON hand_histories (user_id,batch_id);
--> statement-breakpoint
CREATE INDEX idx_hands_user_ext_id ON hand_histories (user_id,site,external_hand_id);
--> statement-breakpoint
CREATE INDEX idx_hands_user_format ON hand_histories (user_id,format,pot_type);
--> statement-breakpoint
CREATE INDEX idx_hands_user_played ON hand_histories (user_id,played_at);
--> statement-breakpoint
CREATE INDEX idx_quota_usage_user_month ON quota_usage_logs (user_id,month_key);
--> statement-breakpoint
CREATE INDEX idx_saved_filters_user ON saved_filters (user_id,scope);
--> statement-breakpoint
CREATE INDEX idx_drills_user ON practice_drills (user_id,is_public);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_practice_sessions_owner ON practice_sessions (user_id, id);
--> statement-breakpoint
CREATE INDEX idx_practice_sessions_user ON practice_sessions (user_id,created_at);
--> statement-breakpoint
CREATE INDEX idx_practice_sessions_user_drill ON practice_sessions (user_id, drill_id);
--> statement-breakpoint
CREATE INDEX idx_practice_hands_owner_created ON practice_hands (user_id, created_at, id);
--> statement-breakpoint
CREATE INDEX idx_practice_hands_session_created ON practice_hands (user_id, session_id, created_at, id);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_practice_decisions_hand_action ON practice_decisions (hand_id, action_index);
--> statement-breakpoint
CREATE INDEX idx_practice_hands_user ON "practice_legacy_decisions" (user_id,pot_type,created_at);
--> statement-breakpoint
CREATE INDEX idx_practice_hands_user_session_hand ON "practice_legacy_decisions" (user_id, session_id, hand_id);
--> statement-breakpoint
CREATE INDEX idx_rb_attempts_user ON range_builder_attempts (user_id,created_at);
--> statement-breakpoint
CREATE INDEX idx_range_strategies_user_updated ON range_strategies (user_id,updated_at);
--> statement-breakpoint
DROP INDEX new_practice_sessions_owner;
