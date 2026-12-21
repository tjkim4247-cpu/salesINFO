CREATE TABLE contact_positions (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
ALTER TABLE accounts ADD COLUMN contactPositionId TEXT REFERENCES contact_positions(id);
--> statement-breakpoint
ALTER TABLE contacts ADD COLUMN positionId TEXT REFERENCES contact_positions(id);
