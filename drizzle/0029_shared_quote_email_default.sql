CREATE TABLE shared_quote_email_default (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  templateId TEXT NOT NULL REFERENCES shared_quote_email_templates(id)
);
