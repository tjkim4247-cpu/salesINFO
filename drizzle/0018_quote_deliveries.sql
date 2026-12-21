CREATE TABLE quote_deliveries (
  id TEXT PRIMARY KEY NOT NULL,
  quoteId TEXT NOT NULL REFERENCES quotes(id),
  actor TEXT NOT NULL REFERENCES members(id),
  recipient TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('live', 'simulation')),
  status TEXT NOT NULL CHECK (status IN ('sending', 'accepted', 'simulated', 'failed', 'uncertain')),
  providerId TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX quote_delivery_history ON quote_deliveries (quoteId, updatedAt);
--> statement-breakpoint
CREATE UNIQUE INDEX quote_delivery_active ON quote_deliveries (quoteId, mode) WHERE status <> 'failed';
