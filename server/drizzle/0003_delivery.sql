CREATE TABLE `riders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`shop_id` integer NOT NULL,
	`name` text NOT NULL,
	`phone` text NOT NULL,
	`vehicle_type` text DEFAULT 'bike' NOT NULL,
	`vehicle_number` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`shop_id`) REFERENCES `shops`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `orders` ADD `lat` real;--> statement-breakpoint
ALTER TABLE `orders` ADD `lng` real;--> statement-breakpoint
ALTER TABLE `orders` ADD `distance_km` real;--> statement-breakpoint
ALTER TABLE `orders` ADD `rider_id` integer REFERENCES riders(id);--> statement-breakpoint
ALTER TABLE `orders` ADD `out_for_delivery_at` integer;--> statement-breakpoint
ALTER TABLE `shops` ADD `lat` real;--> statement-breakpoint
ALTER TABLE `shops` ADD `lng` real;--> statement-breakpoint
ALTER TABLE `shops` ADD `delivery_radius_km` real;--> statement-breakpoint
ALTER TABLE `shops` ADD `fee_per_km` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `shops` ADD `prep_minutes` integer DEFAULT 15 NOT NULL;