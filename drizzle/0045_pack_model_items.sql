-- Keep the old label for reference only. New selections use the catalog key.
ALTER TABLE pack_parts RENAME COLUMN model TO legacyModel;
--> statement-breakpoint
ALTER TABLE pack_parts ADD COLUMN modelItemId TEXT REFERENCES catalog_items(id);
