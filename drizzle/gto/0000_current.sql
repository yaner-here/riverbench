CREATE TABLE `gto_flop_reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`gametype` text NOT NULL,
	`depth` text NOT NULL,
	`preflop_actions` text NOT NULL,
	`flop` text NOT NULL,
	`suit_class` text NOT NULL,
	`pair_class` text NOT NULL,
	`conn_class` text NOT NULL,
	`high_card` text NOT NULL,
	`mid_card` text NOT NULL,
	`low_card` text NOT NULL,
	`subset_25` integer DEFAULT 0 NOT NULL,
	`subset_49` integer DEFAULT 0 NOT NULL,
	`subset_85` integer DEFAULT 1 NOT NULL,
	`oop_eq` real NOT NULL,
	`ip_eq` real NOT NULL,
	`oop_ev` real NOT NULL,
	`ip_ev` real NOT NULL,
	`pot_bb` real NOT NULL,
	`action_freqs_json` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_gto_flop_reports_key` ON `gto_flop_reports` (`gametype`,`depth`,`preflop_actions`);--> statement-breakpoint
CREATE TABLE `gto_game_modes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mode_key` text NOT NULL,
	`variant` text NOT NULL,
	`format` text NOT NULL,
	`game_type` text NOT NULL,
	`players` integer NOT NULL,
	`stack_bb` real NOT NULL,
	`tree_style` text NOT NULL,
	`stakes` text NOT NULL,
	`open_size` text NOT NULL,
	`cash_drop` text NOT NULL,
	`name` text NOT NULL,
	`is_default` integer DEFAULT 0 NOT NULL,
	`node_count` integer DEFAULT 0 NOT NULL,
	`spot_count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gto_game_modes_mode_key_unique` ON `gto_game_modes` (`mode_key`);--> statement-breakpoint
CREATE TABLE `gto_model_solutions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`model_id` text NOT NULL,
	`payload_zstd` blob NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gto_model_solutions_model_id_unique` ON `gto_model_solutions` (`model_id`);--> statement-breakpoint
CREATE TABLE `gto_nodes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`spot_key` text NOT NULL,
	`gametype` text NOT NULL,
	`depth` text NOT NULL,
	`preflop_actions` text NOT NULL,
	`flop_actions` text NOT NULL,
	`turn_actions` text NOT NULL,
	`river_actions` text NOT NULL,
	`board` text NOT NULL,
	`history_spot` integer NOT NULL,
	`street` text NOT NULL,
	`actor_pos` text NOT NULL,
	`villain_pos` text NOT NULL,
	`pot_type` text NOT NULL,
	`pot_bb` real NOT NULL,
	`stack_bb` real NOT NULL,
	`payload_zstd` blob NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gto_nodes_spot_key_unique` ON `gto_nodes` (`spot_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_gto_node_lookup` ON `gto_nodes` (`gametype`,`depth`,`preflop_actions`,`flop_actions`,`turn_actions`,`river_actions`,`board`,`history_spot`);--> statement-breakpoint
CREATE INDEX `idx_gto_nodes_board` ON `gto_nodes` (`gametype`,`depth`,`board`);