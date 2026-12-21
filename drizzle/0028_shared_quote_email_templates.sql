CREATE TABLE shared_quote_email_templates (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  nameKey TEXT NOT NULL UNIQUE,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1,
  updatedAt TEXT NOT NULL
);
