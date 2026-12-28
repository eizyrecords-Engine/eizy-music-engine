CREATE TABLE `harmony_scores` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`changed` integer NOT NULL,
	`share` text,
	`published` integer,
	`author` text,
	`snapshot` text,
	`caption` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `harmony_scores_share_unique` ON `harmony_scores` (`share`);--> statement-breakpoint
CREATE INDEX `hs_private` ON `harmony_scores` (`owner`,`changed`);--> statement-breakpoint
CREATE INDEX `hs_public` ON `harmony_scores` (`published`);