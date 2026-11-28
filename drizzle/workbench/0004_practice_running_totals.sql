ALTER TABLE `practice_sessions` ADD `raw_score_sum` real;
--> statement-breakpoint
ALTER TABLE `practice_sessions` ADD `raw_ev_loss_sum` real;
--> statement-breakpoint
ALTER TABLE `practice_sessions` ADD `raw_freq_diff_sum` real;
--> statement-breakpoint
CREATE INDEX `idx_practice_sessions_user_drill` ON `practice_sessions` (`user_id`, `drill_id`);
--> statement-breakpoint
CREATE INDEX `idx_practice_hands_user_session_hand` ON `practice_hands` (`user_id`, `session_id`, `hand_id`);
