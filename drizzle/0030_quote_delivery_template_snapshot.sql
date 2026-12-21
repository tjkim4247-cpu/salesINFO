ALTER TABLE quote_deliveries ADD COLUMN templateSnapshot TEXT NOT NULL DEFAULT ''
  CHECK (templateSnapshot = '' OR json_valid(templateSnapshot));
