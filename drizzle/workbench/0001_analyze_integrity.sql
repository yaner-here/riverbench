ALTER TABLE `hand_histories` ADD `external_hand_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
CREATE INDEX `idx_hands_user_ext_id` ON `hand_histories` (`user_id`,`site`,`external_hand_id`);
--> statement-breakpoint
CREATE TABLE `quota_usage_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`month_key` text NOT NULL,
	`hands_count` integer NOT NULL,
	`batch_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_quota_usage_user_month` ON `quota_usage_logs` (`user_id`,`month_key`);
