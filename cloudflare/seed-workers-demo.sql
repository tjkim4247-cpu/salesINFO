-- Synthetic sales journey for the public Workers demo.
INSERT OR IGNORE INTO members (id, name, role)
SELECT 'local-owner', '시연 운영자', 'admin'
WHERE EXISTS (SELECT 1 FROM salesinfo_data_scope WHERE id = 1 AND purpose = 'demo');

INSERT OR IGNORE INTO accounts (id, name, nameKey, industry, contact, email, owner, createdAt)
SELECT id, name, name, industry, '', '', 'local-owner', datetime('now', '+9 hours')
FROM (
  SELECT 'A-70000000000000000000000000000001' AS id, '[샘플] 리프트웍스' AS name, '포장재 제조' AS industry
  UNION ALL SELECT 'A-70000000000000000000000000000002', '[샘플] 라이트웨이브', '식품 제조'
)
WHERE EXISTS (SELECT 1 FROM salesinfo_data_scope WHERE id = 1 AND purpose = 'demo');

INSERT OR IGNORE INTO deals (id, name, accountId, owner, stage, amount, close, next, outcome, createdAt)
SELECT 'D-70000000000000000000000000000001', '리프트웍스 도시락 용기 납품', id,
  owner, '수주', 49.5, date('now', '+9 hours'), '', '발주 접수', datetime('now', '+9 hours')
FROM accounts WHERE id = 'A-70000000000000000000000000000001'
  AND EXISTS (SELECT 1 FROM salesinfo_data_scope WHERE id = 1 AND purpose = 'demo');

INSERT OR IGNORE INTO deals (id, name, accountId, owner, stage, amount, close, next, outcome, createdAt)
SELECT 'D-70000000000000000000000000000002', '라이트웨이브 밀폐 뚜껑 제안', id,
  owner, '제안', 22, date('now', '+9 hours', '+14 days'), '견적 검토', '', datetime('now', '+9 hours')
FROM accounts WHERE id = 'A-70000000000000000000000000000002'
  AND EXISTS (SELECT 1 FROM salesinfo_data_scope WHERE id = 1 AND purpose = 'demo');

INSERT OR IGNORE INTO quotes (id, dealId, owner, customerName, customerContact, title, validUntil, itemsJson,
  taxRate, net, tax, total, note, status, createdAt)
SELECT 'Q-70000000000000000000000000000001', d.id, d.owner, a.name, '', '도시락 용기 세트 견적',
  date('now', '+9 hours', '+15 days'),
  '[{"name":"도시락 용기 몸체","quantity":1000,"unit":"개","unitPrice":330},{"name":"밀폐 뚜껑","quantity":1000,"unit":"개","unitPrice":120}]',
  10, 450000, 45000, 495000, '', '승인', datetime('now', '+9 hours')
FROM deals d JOIN accounts a ON a.id = d.accountId WHERE d.id = 'D-70000000000000000000000000000001'
  AND EXISTS (SELECT 1 FROM salesinfo_data_scope WHERE id = 1 AND purpose = 'demo');

INSERT OR IGNORE INTO quotes (id, dealId, owner, customerName, customerContact, title, validUntil, itemsJson,
  taxRate, net, tax, total, note, status, createdAt)
SELECT 'Q-70000000000000000000000000000002', d.id, d.owner, a.name, '', '라이트웨이브 밀폐 뚜껑 견적',
  date('now', '+9 hours', '+15 days'), '[{"name":"밀폐 뚜껑","quantity":2000,"unit":"개","unitPrice":100}]',
  10, 200000, 20000, 220000, '', '초안', datetime('now', '+9 hours')
FROM deals d JOIN accounts a ON a.id = d.accountId WHERE d.id = 'D-70000000000000000000000000000002'
  AND EXISTS (SELECT 1 FROM salesinfo_data_scope WHERE id = 1 AND purpose = 'demo');

INSERT OR IGNORE INTO field_visits (id, accountId, owner, contact, purpose, needs, nextAction, due, visitedOn, channel, dealId, quoteId)
SELECT 'V-70000000000000000000000000000001', d.accountId, d.owner, '', '시연용 용기 납품 상담', '', '',
  date('now', '+9 hours'), date('now', '+9 hours', '-7 days'), '현장 방문', d.id, q.id
FROM quotes q JOIN deals d ON d.id = q.dealId WHERE q.id = 'Q-70000000000000000000000000000001'
  AND EXISTS (SELECT 1 FROM salesinfo_data_scope WHERE id = 1 AND purpose = 'demo');

INSERT OR IGNORE INTO field_orders (id, visitId, quoteId, owner, orderedOn, deliveryOn, reference, itemsJson, net, tax, total)
SELECT 'O-70000000000000000000000000000001', v.id, q.id, v.owner, date('now', '+9 hours'),
  date('now', '+9 hours', '+7 days'), 'DEMO-PO-001', q.itemsJson, q.net, q.tax, q.total
FROM field_visits v JOIN quotes q ON q.id = v.quoteId WHERE v.id = 'V-70000000000000000000000000000001'
  AND EXISTS (SELECT 1 FROM salesinfo_data_scope WHERE id = 1 AND purpose = 'demo');
