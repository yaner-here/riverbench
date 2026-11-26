CREATE TABLE `analysis_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`source` text NOT NULL,
	`filename` text NOT NULL,
	`hand_count` integer DEFAULT 0 NOT NULL,
	`graded_count` integer DEFAULT 0 NOT NULL,
	`avg_gto_score` real DEFAULT 0 NOT NULL,
	`net_won_bb` real DEFAULT 0 NOT NULL,
	`all_in_ev_bb` real DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'completed' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_batches_user` ON `analysis_batches` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `hand_histories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`batch_id` text NOT NULL,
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
	`all_in_ev_bb` real NOT NULL,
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
CREATE TABLE `practice_drills` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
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
CREATE INDEX `idx_drills_user` ON `practice_drills` (`user_id`,`is_public`);--> statement-breakpoint
CREATE TABLE `practice_hands` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`session_id` text NOT NULL,
	`format` text NOT NULL,
	`pot_type` text NOT NULL,
	`hero_pos` text NOT NULL,
	`hole_cards` text NOT NULL,
	`board` text NOT NULL,
	`grade` text NOT NULL,
	`gto_score` real NOT NULL,
	`ev_loss_bb` real NOT NULL,
	`ev_loss_pot_pct` real NOT NULL,
	`freq_diff_pct` real NOT NULL,
	`actions_json` text NOT NULL,
	`spot_url` text NOT NULL,
	`starred` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `practice_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_practice_hands_user` ON `practice_hands` (`user_id`,`pot_type`,`created_at`);--> statement-breakpoint
CREATE TABLE `practice_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`drill_id` text,
	`name` text NOT NULL,
	`format` text NOT NULL,
	`hands_count` integer DEFAULT 0 NOT NULL,
	`moves_count` integer DEFAULT 0 NOT NULL,
	`mistakes_count` integer DEFAULT 0 NOT NULL,
	`gto_score_avg` real DEFAULT 0 NOT NULL,
	`ev_loss_total` real DEFAULT 0 NOT NULL,
	`ev_loss_avg` real DEFAULT 0 NOT NULL,
	`freq_diff_avg` real DEFAULT 0 NOT NULL,
	`starred` integer DEFAULT 0 NOT NULL,
	`grading_counts_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_practice_sessions_user` ON `practice_sessions` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `range_builder_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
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
CREATE TABLE `saved_filters` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`scope` text NOT NULL,
	`name` text NOT NULL,
	`filter_json` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_saved_filters_user` ON `saved_filters` (`user_id`,`scope`);--> statement-breakpoint
CREATE TABLE `saved_spots` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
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
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_sessions_user` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `user_settings` (
	`user_id` text PRIMARY KEY NOT NULL,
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
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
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