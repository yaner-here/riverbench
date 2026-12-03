CREATE TABLE `gto_model_solutions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`model_id` text NOT NULL,
	`payload_zstd` blob NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gto_model_solutions_model_id_unique` ON `gto_model_solutions` (`model_id`);