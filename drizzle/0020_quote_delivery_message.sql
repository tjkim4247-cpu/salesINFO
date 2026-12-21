ALTER TABLE quote_deliveries ADD COLUMN subject TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE quote_deliveries ADD COLUMN message TEXT NOT NULL DEFAULT '';
