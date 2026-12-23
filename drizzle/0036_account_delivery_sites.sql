ALTER TABLE accounts ADD COLUMN deliverySitesJson TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(deliverySitesJson) AND json_type(deliverySitesJson) = 'array');
