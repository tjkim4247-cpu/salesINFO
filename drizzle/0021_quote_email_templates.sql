CREATE TABLE quote_email_templates (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL REFERENCES members(id),
  name TEXT NOT NULL,
  nameKey TEXT NOT NULL,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  UNIQUE (owner, nameKey)
);
