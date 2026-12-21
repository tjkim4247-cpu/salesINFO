INSERT INTO catalog_categories (id, name)
SELECT 'CG-' || upper(hex(randomblob(16))), MIN(trim(category))
FROM catalog_items
WHERE categoryId IS NULL AND trim(category) <> ''
GROUP BY trim(category) COLLATE NOCASE
ON CONFLICT (name) DO NOTHING;
--> statement-breakpoint
INSERT INTO catalog_units (id, name)
SELECT 'CU-' || upper(hex(randomblob(16))), MIN(trim(unit))
FROM catalog_items
WHERE unitId IS NULL AND trim(unit) <> ''
GROUP BY trim(unit) COLLATE NOCASE
ON CONFLICT (name) DO NOTHING;
--> statement-breakpoint
UPDATE catalog_items
SET categoryId = (SELECT id FROM catalog_categories WHERE name = trim(catalog_items.category))
WHERE categoryId IS NULL AND trim(category) <> '';
--> statement-breakpoint
UPDATE catalog_items
SET unitId = (SELECT id FROM catalog_units WHERE name = trim(catalog_items.unit))
WHERE unitId IS NULL AND trim(unit) <> '';
