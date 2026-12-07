CREATE TABLE `analysis_batches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`source` text NOT NULL,
	`filename` text NOT NULL,
	`hand_count` integer DEFAULT 0 NOT NULL,
	`graded_count` integer DEFAULT 0 NOT NULL,
	`avg_gto_score` real DEFAULT 0 NOT NULL,
	`net_won_bb` real DEFAULT 0 NOT NULL,
	`all_in_ev_bb` real DEFAULT 0,
	`status` text DEFAULT 'completed' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_batches_user` ON `analysis_batches` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `hand_histories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`batch_id` integer NOT NULL,
	`external_hand_id` text DEFAULT '' NOT NULL,
	`site` text NOT NULL,
	`format` text NOT NULL,
	`players_count` integer NOT NULL,
	`stakes` text NOT NULL,
	`rake` text NOT NULL,
	`hero_nickname` text NOT NULL,
	`hero_pos` text NOT NULL,
	`villain_pos` text NOT NULL,
	`rel_pos` text NOT NULL,
	`hole_cards` text NOT NULL,
	`hand_class` text NOT NULL,
	`board` text NOT NULL,
	`street_reached` text NOT NULL,
	`pot_type` text NOT NULL,
	`hero_preflop_action` text NOT NULL,
	`aggression` text NOT NULL,
	`eff_stack_bb` real NOT NULL,
	`pot_bb` real NOT NULL,
	`win_loss_bb` real NOT NULL,
	`all_in_ev_bb` real,
	`won_with_sd_bb` real NOT NULL,
	`won_without_sd_bb` real NOT NULL,
	`ev_loss_bb` real NOT NULL,
	`ev_loss_pct` real NOT NULL,
	`gto_result` text NOT NULL,
	`gto_score` real NOT NULL,
	`freq_diff_pct` real NOT NULL,
	`status` text NOT NULL,
	`actions_json` text NOT NULL,
	`replay_json` text NOT NULL,
	`raw_text` text NOT NULL,
	`tag` text DEFAULT '' NOT NULL,
	`tag_color` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`played_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`batch_id`) REFERENCES `analysis_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_hands_user_played` ON `hand_histories` (`user_id`,`played_at`);--> statement-breakpoint
CREATE INDEX `idx_hands_user_batch` ON `hand_histories` (`user_id`,`batch_id`);--> statement-breakpoint
CREATE INDEX `idx_hands_user_format` ON `hand_histories` (`user_id`,`format`,`pot_type`);--> statement-breakpoint
CREATE INDEX `idx_hands_user_ext_id` ON `hand_histories` (`user_id`,`site`,`external_hand_id`);--> statement-breakpoint
CREATE TABLE `practice_decisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`write_key` text NOT NULL,
	`hand_id` integer NOT NULL,
	`action_index` integer NOT NULL,
	`board` text NOT NULL,
	`grade` text NOT NULL,
	`gto_score` real NOT NULL,
	`ev_loss_bb` real NOT NULL,
	`ev_loss_pot_pct` real NOT NULL,
	`freq_diff_pct` real NOT NULL,
	`spot_url` text NOT NULL,
	`answer_json` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`hand_id`) REFERENCES `practice_hands`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "practice_decision_action_index" CHECK("practice_decisions"."action_index" >= 0),
	CONSTRAINT "practice_decision_grade" CHECK("practice_decisions"."grade" IN ('best', 'correct', 'inaccuracy', 'mistake', 'blunder'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `practice_decisions_write_key_unique` ON `practice_decisions` (`write_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_practice_decisions_hand_action` ON `practice_decisions` (`hand_id`,`action_index`);--> statement-breakpoint
CREATE TABLE `practice_drills` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`preset_key` text,
	`user_id` integer,
	`is_public` integer DEFAULT 0 NOT NULL,
	`name` text NOT NULL,
	`format` text NOT NULL,
	`tags_json` text NOT NULL,
	`starred` integer DEFAULT 0 NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`config_json` text NOT NULL,
	`hands_played` integer DEFAULT 0 NOT NULL,
	`avg_gto_score` real DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `practice_drills_preset_key_unique` ON `practice_drills` (`preset_key`);--> statement-breakpoint
CREATE INDEX `idx_drills_user` ON `practice_drills` (`user_id`,`is_public`);--> statement-breakpoint
CREATE TABLE `practice_hands` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`write_key` text NOT NULL,
	`user_id` integer NOT NULL,
	`session_id` integer NOT NULL,
	`format` text NOT NULL,
	`pot_type` text NOT NULL,
	`hero_pos` text NOT NULL,
	`hole_cards` text NOT NULL,
	`board` text NOT NULL,
	`revision` integer NOT NULL,
	`status` text NOT NULL,
	`actions_json` text NOT NULL,
	`result_json` text,
	`starred` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`,`session_id`) REFERENCES `practice_sessions`(`user_id`,`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "practice_hand_revision" CHECK("practice_hands"."revision" >= 0),
	CONSTRAINT "practice_hand_status" CHECK("practice_hands"."status" IN ('in_progress', 'completed', 'partial'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `practice_hands_write_key_unique` ON `practice_hands` (`write_key`);--> statement-breakpoint
CREATE INDEX `idx_practice_hands_owner_created` ON `practice_hands` (`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_practice_hands_session_created` ON `practice_hands` (`user_id`,`session_id`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `practice_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`write_key` text NOT NULL,
	`user_id` integer NOT NULL,
	`drill_id` integer,
	`name` text NOT NULL,
	`format` text NOT NULL,
	`hands_count` integer DEFAULT 0 NOT NULL,
	`moves_count` integer DEFAULT 0 NOT NULL,
	`mistakes_count` integer DEFAULT 0 NOT NULL,
	`gto_score_avg` real DEFAULT 0 NOT NULL,
	`ev_loss_total` real DEFAULT 0 NOT NULL,
	`ev_loss_avg` real DEFAULT 0 NOT NULL,
	`freq_diff_avg` real DEFAULT 0 NOT NULL,
	`raw_score_sum` real,
	`raw_ev_loss_sum` real,
	`raw_freq_diff_sum` real,
	`starred` integer DEFAULT 0 NOT NULL,
	`grading_counts_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `practice_sessions_write_key_unique` ON `practice_sessions` (`write_key`);--> statement-breakpoint
CREATE INDEX `idx_practice_sessions_user` ON `practice_sessions` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_practice_sessions_user_drill` ON `practice_sessions` (`user_id`,`drill_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_practice_sessions_owner` ON `practice_sessions` (`user_id`,`id`);--> statement-breakpoint
CREATE TABLE `quota_usage_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`month_key` text NOT NULL,
	`hands_count` integer NOT NULL,
	`batch_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_quota_usage_user_month` ON `quota_usage_logs` (`user_id`,`month_key`);--> statement-breakpoint
CREATE TABLE `range_builder_attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`gametype` text NOT NULL,
	`depth` text NOT NULL,
	`spot_key` text NOT NULL,
	`difficulty` text NOT NULL,
	`accuracy_pct` real NOT NULL,
	`user_grid_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_rb_attempts_user` ON `range_builder_attempts` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `range_strategies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`gametype` text NOT NULL,
	`depth` text NOT NULL,
	`spot_id` text NOT NULL,
	`grid_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "range_strategies_grid_object" CHECK(json_valid("range_strategies"."grid_json") AND json_type("range_strategies"."grid_json") = 'object')
);
--> statement-breakpoint
CREATE INDEX `idx_range_strategies_user_updated` ON `range_strategies` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `saved_filters` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`scope` text NOT NULL,
	`name` text NOT NULL,
	`filter_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_saved_filters_user` ON `saved_filters` (`user_id`,`scope`);--> statement-breakpoint
CREATE TABLE `saved_spots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`gametype` text NOT NULL,
	`depth` text NOT NULL,
	`url_query` text NOT NULL,
	`config_json` text NOT NULL,
	`starred` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_saved_spots_user` ON `saved_spots` (`user_id`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token` text NOT NULL,
	`user_id` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_unique` ON `sessions` (`token`);--> statement-breakpoint
CREATE INDEX `idx_sessions_user` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `user_settings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`locale` text DEFAULT 'zh' NOT NULL,
	`variant` text DEFAULT 'nlholdem' NOT NULL,
	`appearance_json` text NOT NULL,
	`hotkeys_json` text NOT NULL,
	`game_settings_json` text NOT NULL,
	`dashboard_tiles_json` text NOT NULL,
	`trainer_prefs_json` text NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_settings_user_id_unique` ON `user_settings` (`user_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`display_name` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text DEFAULT 'premium' NOT NULL,
	`subscription_tier` text DEFAULT 'elite' NOT NULL,
	`monthly_hand_limit` integer DEFAULT 100000 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);