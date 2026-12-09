ALTER TABLE `items` ADD `stock_qty` integer;--> statement-breakpoint
ALTER TABLE `items` ADD `lead_hours` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `scheduled_for` integer;--> statement-breakpoint
ALTER TABLE `shops` ADD `preorder_days` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `closed_dates` text;--> statement-breakpoint
ALTER TABLE `shops` ADD `holiday_note` text;