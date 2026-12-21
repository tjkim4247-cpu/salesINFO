CREATE TABLE contact_duties (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
ALTER TABLE contacts ADD COLUMN dutyId TEXT REFERENCES contact_duties(id);
--> statement-breakpoint
ALTER TABLE contacts ADD COLUMN position TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE contacts ADD COLUMN phone TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE contacts ADD COLUMN memo TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX contacts_duty ON contacts (dutyId);
