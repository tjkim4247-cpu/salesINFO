ALTER TABLE members ADD COLUMN verifiedEmail TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE leads ADD COLUMN importKey TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX leads_import_key ON leads (importKey);
--> statement-breakpoint
CREATE TABLE admin_events (
  id TEXT PRIMARY KEY NOT NULL,
  actor TEXT NOT NULL REFERENCES members(id),
  action TEXT NOT NULL,
  detail TEXT NOT NULL,
  date TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX admin_events_date ON admin_events (date DESC, id DESC);
