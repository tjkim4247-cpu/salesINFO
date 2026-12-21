CREATE TABLE catalog_item_history (
  itemId TEXT NOT NULL REFERENCES catalog_items(id),
  version INTEGER NOT NULL,
  actorId TEXT NOT NULL REFERENCES members(id),
  actorName TEXT NOT NULL,
  changedAt TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('manual', 'excel')),
  unitPriceBefore INTEGER NOT NULL CHECK (unitPriceBefore BETWEEN 0 AND 100000000),
  unitPriceAfter INTEGER NOT NULL CHECK (unitPriceAfter BETWEEN 0 AND 100000000),
  activeBefore INTEGER NOT NULL CHECK (activeBefore IN (0, 1)),
  activeAfter INTEGER NOT NULL CHECK (activeAfter IN (0, 1)),
  PRIMARY KEY (itemId, version),
  CHECK (unitPriceBefore <> unitPriceAfter OR activeBefore <> activeAfter)
);
