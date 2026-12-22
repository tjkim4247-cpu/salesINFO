INSERT INTO members (id, name, role)
VALUES ('local-owner', '시안 운영 관리자', 'admin')
ON CONFLICT(id) DO NOTHING;

INSERT INTO accounts (id, name, nameKey, industry, contact, email, owner, createdAt, postalCode, baseAddress)
VALUES ('A-10000000000000000000000000000001', '[샘플] 리프트웍스', '[샘플] 리프트웍스', '제조', '김가온',
  'liftworks@customer.example', 'local-owner', strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'), '04524', '서울특별시 중구 세종대로 110')
ON CONFLICT(id) DO NOTHING;

INSERT INTO deals (id, name, accountId, owner, stage, amount, close, next, outcome, createdAt)
VALUES ('D-10000000000000000000000000000001', '[샘플] 리프트웍스 공정 실적 검증', 'A-10000000000000000000000000000001',
  'local-owner', '제안', 132, date('now', '+9 hours', '+30 days'), '공정 진단 견적 검토', '',
  strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'))
ON CONFLICT(id) DO NOTHING;

INSERT INTO quotes (id, dealId, owner, customerName, customerContact, title, validUntil, itemsJson,
  taxRate, net, tax, total, note, status, createdAt, recipientDuty, recipientEmail)
VALUES ('Q-10000000000000000000000000000001', 'D-10000000000000000000000000000001', 'local-owner', '[샘플] 리프트웍스',
  '김가온', '[샘플] 리프트웍스 공정 진단 견적', date('now', '+9 hours', '+30 days'),
  '[{"name":"공정 진단 워크숍","quantity":1,"unitPrice":1200000}]', 10, 1200000, 120000, 1320000,
  'Cloudflare Pages 시연용 견적', '초안', strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'),
  '대표 연락처', 'liftworks@customer.example')
ON CONFLICT(id) DO NOTHING;

INSERT INTO quote_events (id, quoteId, action, note, actor, date)
VALUES ('QE-10000000000000000000000000000001', 'Q-10000000000000000000000000000001', '초안 생성',
  '시연용 샘플', 'local-owner', strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'))
ON CONFLICT(id) DO NOTHING;
