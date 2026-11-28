ALTER TABLE `analysis_batches` ADD COLUMN `nullable_all_in_ev_bb` real DEFAULT 0;
--> statement-breakpoint
UPDATE `analysis_batches`
SET `nullable_all_in_ev_bb` = CASE WHEN EXISTS (
  SELECT 1 FROM `hand_histories`
  WHERE `user_id` = `analysis_batches`.`user_id` AND `batch_id` = `analysis_batches`.`id`
    AND CASE WHEN json_valid(`replay_json`) THEN json_extract(`replay_json`, '$.allInEvUnavailable') = 1 END
) THEN NULL ELSE `all_in_ev_bb` END;
--> statement-breakpoint
ALTER TABLE `analysis_batches` DROP COLUMN `all_in_ev_bb`;
--> statement-breakpoint
ALTER TABLE `analysis_batches` RENAME COLUMN `nullable_all_in_ev_bb` TO `all_in_ev_bb`;
