CREATE TABLE `range_strategies` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`gametype` text NOT NULL,
	`depth` text NOT NULL,
	`spot_id` text NOT NULL,
	`grid_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `range_strategies_grid_object` CHECK (json_valid(`grid_json`) AND json_type(`grid_json`) = 'object'),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_range_strategies_user_updated` ON `range_strategies` (`user_id`,`updated_at`);
