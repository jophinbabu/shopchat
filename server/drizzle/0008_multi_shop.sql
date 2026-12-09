ALTER TABLE `sessions` ADD `is_platform` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `status` text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `onboarded_at` integer;--> statement-breakpoint
UPDATE `shops` SET `onboarded_at` = `created_at`;