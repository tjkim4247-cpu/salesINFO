CREATE TABLE pack_parts (
  itemId TEXT PRIMARY KEY REFERENCES catalog_items(id),
  model TEXT NOT NULL, part TEXT NOT NULL, fitGroup TEXT NOT NULL,
  material TEXT NOT NULL, dimensions TEXT NOT NULL, color TEXT NOT NULL,
  boxQty INTEGER NOT NULL CHECK (boxQty > 0), available INTEGER NOT NULL CHECK (available IN (0,1))
);
--> statement-breakpoint
CREATE TABLE field_visits (
  id TEXT PRIMARY KEY, accountId TEXT NOT NULL REFERENCES accounts(id),
  owner TEXT NOT NULL REFERENCES members(id), contact TEXT NOT NULL, contactPhone TEXT NOT NULL DEFAULT '', purpose TEXT NOT NULL,
  needs TEXT NOT NULL, nextAction TEXT NOT NULL, due TEXT NOT NULL, visitedOn TEXT NOT NULL,
  channel TEXT NOT NULL, leadId TEXT UNIQUE REFERENCES leads(id), dealId TEXT UNIQUE REFERENCES deals(id), quoteId TEXT UNIQUE REFERENCES quotes(id),
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE INDEX field_visit_account ON field_visits(accountId, visitedOn);
--> statement-breakpoint
CREATE TABLE field_samples (
  id TEXT PRIMARY KEY, visitId TEXT NOT NULL REFERENCES field_visits(id),
  itemId TEXT NOT NULL REFERENCES catalog_items(id), specJson TEXT NOT NULL,
  bundle TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity > 0),
  delivery TEXT NOT NULL, address TEXT NOT NULL, plannedOn TEXT NOT NULL,
  deliveredOn TEXT NOT NULL, reviewOn TEXT NOT NULL, status TEXT NOT NULL,
  feedback TEXT NOT NULL, historyJson TEXT NOT NULL DEFAULT '[]',
  replacesId TEXT REFERENCES field_samples(id)
);
--> statement-breakpoint
CREATE INDEX field_sample_visit ON field_samples(visitId);
--> statement-breakpoint
CREATE TABLE field_orders (
  id TEXT PRIMARY KEY, visitId TEXT NOT NULL UNIQUE REFERENCES field_visits(id),
  quoteId TEXT NOT NULL UNIQUE REFERENCES quotes(id), owner TEXT NOT NULL REFERENCES members(id),
  orderedOn TEXT NOT NULL, deliveryOn TEXT NOT NULL, reference TEXT NOT NULL, itemsJson TEXT NOT NULL,
  net INTEGER NOT NULL, tax INTEGER NOT NULL, total INTEGER NOT NULL
);
