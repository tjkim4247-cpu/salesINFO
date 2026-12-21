ALTER TABLE leads ADD COLUMN topic TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE inquiry_routes (
  topic TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL REFERENCES members(id)
);
--> statement-breakpoint
CREATE TABLE operation_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE web_submissions (
  id TEXT PRIMARY KEY NOT NULL,
  digest TEXT NOT NULL,
  leadId TEXT NOT NULL UNIQUE REFERENCES leads(id)
);
--> statement-breakpoint
CREATE TABLE quotes (
  id TEXT PRIMARY KEY NOT NULL,
  dealId TEXT NOT NULL REFERENCES deals(id),
  owner TEXT NOT NULL REFERENCES members(id),
  customerName TEXT NOT NULL,
  customerContact TEXT NOT NULL,
  title TEXT NOT NULL,
  validUntil TEXT NOT NULL,
  itemsJson TEXT NOT NULL,
  taxRate INTEGER NOT NULL,
  net INTEGER NOT NULL,
  tax INTEGER NOT NULL,
  total INTEGER NOT NULL,
  note TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('초안','승인 대기','승인','반려')),
  version INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX quotes_deal ON quotes (dealId);
--> statement-breakpoint
CREATE TABLE quote_events (
  id TEXT PRIMARY KEY NOT NULL,
  quoteId TEXT NOT NULL REFERENCES quotes(id),
  action TEXT NOT NULL,
  note TEXT NOT NULL,
  actor TEXT NOT NULL REFERENCES members(id),
  date TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX quote_events_parent ON quote_events (quoteId, date);
--> statement-breakpoint
CREATE TABLE ticket_alerts (
  id TEXT PRIMARY KEY NOT NULL,
  ticketId TEXT NOT NULL REFERENCES tickets(id),
  owner TEXT NOT NULL REFERENCES members(id),
  due TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('due-soon','overdue')),
  createdAt TEXT NOT NULL,
  readAt TEXT,
  UNIQUE (ticketId, owner, due, severity)
);
--> statement-breakpoint
CREATE INDEX ticket_alerts_owner ON ticket_alerts (owner, readAt, createdAt);
--> statement-breakpoint
CREATE INDEX tickets_first_response_due ON tickets (due) WHERE firstResponseAt IS NULL AND status <> '해결';
