INSERT INTO catalog_items(id,code,codeKey,name,category,unit,unitPrice,description,createdAt,updatedAt)
VALUES
 ('CI-FE000000000000000000000000000001','DEMO-BOWL-B','demo-bowl-b','[시연] 도시락 몸체','용기','개',151,'합성 시연 품목',datetime('now'),datetime('now')),
 ('CI-FE000000000000000000000000000002','DEMO-BOWL-L1','demo-bowl-l1','[시연] 평뚜껑','용기','개',53,'합성 시연 품목',datetime('now'),datetime('now')),
 ('CI-FE000000000000000000000000000003','DEMO-BOWL-L2','demo-bowl-l2','[시연] 높임 뚜껑','용기','개',67,'합성 시연 품목',datetime('now'),datetime('now'))
ON CONFLICT DO NOTHING;
INSERT INTO pack_parts(itemId,modelItemId,legacyModel,part,fitGroup,material,dimensions,color,boxQty,available)
SELECT id,'CI-FE000000000000000000000000000001','',CASE code WHEN 'DEMO-BOWL-B' THEN '몸체' ELSE '뚜껑' END,'DEMO-180',
  CASE code WHEN 'DEMO-BOWL-B' THEN 'PP' ELSE 'PET' END,
  CASE code WHEN 'DEMO-BOWL-B' THEN '180×120×55' WHEN 'DEMO-BOWL-L1' THEN '180×120×10' ELSE '180×120×25' END,
  CASE code WHEN 'DEMO-BOWL-B' THEN '백색' ELSE '투명' END,400,1
FROM catalog_items WHERE id IN ('CI-FE000000000000000000000000000001','CI-FE000000000000000000000000000002','CI-FE000000000000000000000000000003')
ON CONFLICT(itemId) DO NOTHING;
