ALTER TABLE `orders` ADD `cancel_token_hash` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `cancelled_by` text;--> statement-breakpoint
ALTER TABLE `shops` ADD `busy_extra_minutes` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `busy_until` integer;--> statement-breakpoint
ALTER TABLE `shops` ADD `delivery_paused_until` integer;