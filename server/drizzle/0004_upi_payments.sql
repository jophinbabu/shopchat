ALTER TABLE `orders` ADD `payment_method` text DEFAULT 'cash' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `payment_ref` text;--> statement-breakpoint
ALTER TABLE `shops` ADD `cash_enabled` integer DEFAULT true NOT NULL;