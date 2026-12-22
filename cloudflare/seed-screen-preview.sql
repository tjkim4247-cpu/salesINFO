UPDATE members SET name = '시연 운영 관리자', verifiedEmail = 'demo-admin@salesinfo.example'
WHERE id = 'local-owner';

INSERT INTO members (id, name, role, verifiedEmail)
VALUES ('screen-sales', '[샘플] 이다온', 'member', 'idaon@salesinfo.example');

INSERT INTO staff_access (email, role, memberId, createdAt, updatedAt)
VALUES ('idaon@salesinfo.example', 'member', 'screen-sales',
  strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'), strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'));

INSERT INTO accounts (id, name, nameKey, industry, contact, email, owner, createdAt)
VALUES ('A-10000000000000000000000000000002', '[샘플] 라이트웨이브', '[샘플] 라이트웨이브', 'IT·서비스',
  '정하람', 'lightwave@customer.example', 'screen-sales', datetime('now', '+9 hours'));

INSERT INTO leads (id, company, name, email, source, owner, status, note, date, followUp, accountId, dealId)
VALUES
  ('L-10000000000000000000000000000001', '[샘플] 리프트웍스', '김가온', 'liftworks@customer.example', '웹 문의',
    'local-owner', '전환 완료', '생산 품질 대시보드와 공정 진단의 적용 범위를 문의했습니다.',
    date('now', '+9 hours'), date('now', '+9 hours'), 'A-10000000000000000000000000000001', 'D-10000000000000000000000000000001'),
  ('L-10000000000000000000000000000002', '[샘플] 라이트웨이브', '정하람', 'lightwave@customer.example', '웹 문의',
    'screen-sales', '신규', '고객지원 포털 도입 시연과 예상 일정을 문의했습니다.',
    date('now', '+9 hours'), date('now', '+9 hours', '+1 day'), 'A-10000000000000000000000000000002', NULL);

INSERT INTO tickets (id, accountId, title, status, priority, owner, source, due, note, resolution, createdAt)
VALUES ('T-10000000000000000000000000000001', 'A-10000000000000000000000000000002',
  '[샘플] 라이트웨이브 대시보드 접근 문의', '접수', '보통', 'screen-sales', '웹 문의',
  strftime('%Y-%m-%dT%H:%M:%S', 'now', '+11 hours'), '시연 화면을 열 수 있는지 문의했습니다.', '',
  strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'));

INSERT INTO followups (id, targetKind, targetId, accountId, owner, title, due, note, status, createdAt)
VALUES ('W-10000000000000000000000000000001', 'deal', 'D-10000000000000000000000000000001',
  'A-10000000000000000000000000000001', 'local-owner', '리프트웍스 견적 검토 일정 확인',
  date('now', '+9 hours'), '공정 진단 범위와 검토 일정을 확인합니다.', '대기',
  strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'));

INSERT INTO catalog_categories (id, name)
VALUES ('CG-10000000000000000000000000000001', '서비스');

INSERT INTO catalog_units (id, name)
VALUES ('CU-10000000000000000000000000000001', '회');

INSERT INTO catalog_items (id, code, codeKey, name, category, unit, unitPrice, description, categoryId, unitId, createdAt, updatedAt)
VALUES
  ('CI-10000000000000000000000000000001', 'DEMO-SVC-01', 'demo-svc-01', '[샘플] 공정 진단 워크숍', '서비스', '회', 1200000,
    '공정 진단과 현장 인터뷰', 'CG-10000000000000000000000000000001', 'CU-10000000000000000000000000000001',
    strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'), strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours')),
  ('CI-10000000000000000000000000000002', 'DEMO-SVC-02', 'demo-svc-02', '[샘플] 운영 담당자 교육', '서비스', '회', 350000,
    '관리 화면과 주요 영업 흐름 실습', 'CG-10000000000000000000000000000001', 'CU-10000000000000000000000000000001',
    strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'), strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours'));

INSERT INTO deals (id, name, accountId, owner, stage, amount, close, next, outcome, createdAt, closedAt)
VALUES ('D-10000000000000000000000000000002', '[샘플] 라이트웨이브 고객지원 포털 구축',
  'A-10000000000000000000000000000002', 'screen-sales', '수주', 550,
  date('now', '+9 hours', '-90 days'), '갱신 범위 검토', '고객 수락 확인',
  strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours', '-120 days'),
  strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours', '-90 days'));

INSERT INTO contracts (id, dealId, accountId, owner, title, reference, startsOn, endsOn, renewalOn, amount, status, note, createdAt)
VALUES ('C-10000000000000000000000000000001', 'D-10000000000000000000000000000002',
  'A-10000000000000000000000000000002', 'screen-sales', '[샘플] 라이트웨이브 포털 운영 계약', 'DEMO-LW-01',
  date('now', '+9 hours', '-90 days'), date('now', '+9 hours', '+30 days'), date('now', '+9 hours'),
  5500000, '유효', '갱신 검토용 계약', strftime('%Y-%m-%dT%H:%M:%S', 'now', '+9 hours', '-90 days'));
