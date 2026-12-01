CREATE TABLE `__new_gto_game_modes` (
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
INSERT INTO `__new_gto_game_modes` (
	`mode_key`, `variant`, `format`, `game_type`, `players`, `stack_bb`, `tree_style`, `stakes`,
	`open_size`, `cash_drop`, `name`, `is_default`, `node_count`, `spot_count`
)
SELECT `id`, `variant`, `format`, `game_type`, `players`, `stack_bb`, `tree_style`, `stakes`,
	`open_size`, `cash_drop`, `name`, `is_default`, `node_count`, `spot_count`
FROM `gto_game_modes` ORDER BY rowid;
--> statement-breakpoint
DROP TABLE `gto_game_modes`;--> statement-breakpoint
ALTER TABLE `__new_gto_game_modes` RENAME TO `gto_game_modes`;--> statement-breakpoint
CREATE UNIQUE INDEX `gto_game_modes_mode_key_unique` ON `gto_game_modes` (`mode_key`);--> statement-breakpoint
CREATE TABLE `__new_gto_nodes` (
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
INSERT INTO `__new_gto_nodes` (
	`spot_key`, `gametype`, `depth`, `preflop_actions`, `flop_actions`, `turn_actions`, `river_actions`,
	`board`, `history_spot`, `street`, `actor_pos`, `villain_pos`, `pot_type`, `pot_bb`, `stack_bb`, `payload_zstd`
)
SELECT `spot_key`, `gametype`, `depth`, `preflop_actions`, `flop_actions`, `turn_actions`, `river_actions`,
	`board`, `history_spot`, `street`, `actor_pos`, `villain_pos`, `pot_type`, `pot_bb`, `stack_bb`, `payload_zstd`
FROM `gto_nodes` ORDER BY rowid;
--> statement-breakpoint
DROP TABLE `gto_nodes`;--> statement-breakpoint
ALTER TABLE `__new_gto_nodes` RENAME TO `gto_nodes`;--> statement-breakpoint
CREATE UNIQUE INDEX `gto_nodes_spot_key_unique` ON `gto_nodes` (`spot_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_gto_node_lookup` ON `gto_nodes` (`gametype`,`depth`,`preflop_actions`,`flop_actions`,`turn_actions`,`river_actions`,`board`,`history_spot`);--> statement-breakpoint
CREATE INDEX `idx_gto_nodes_board` ON `gto_nodes` (`gametype`,`depth`,`board`);
