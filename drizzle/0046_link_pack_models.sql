-- Preserve each old model's part list under one of its own items. Never
-- infer membership from a similar name or a shared compatibility group.
WITH models AS (
  SELECT p.itemId, first_value(p.itemId) OVER (
    PARTITION BY p.legacyModel
    ORDER BY i.active DESC, (i.code=p.legacyModel OR i.name=p.legacyModel) DESC,
             (p.part='몸체') DESC, i.codeKey, p.itemId
  ) AS modelItemId
  FROM pack_parts p JOIN catalog_items i ON i.id=p.itemId
  WHERE p.modelItemId IS NULL
)
UPDATE pack_parts SET modelItemId=models.modelItemId
FROM models WHERE pack_parts.itemId=models.itemId;
