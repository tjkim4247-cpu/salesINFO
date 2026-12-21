CREATE TABLE catalog_categories (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE catalog_units (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
ALTER TABLE catalog_items ADD COLUMN categoryId TEXT REFERENCES catalog_categories(id);
--> statement-breakpoint
ALTER TABLE catalog_items ADD COLUMN unitId TEXT REFERENCES catalog_units(id);
