CREATE TABLE quick_templates (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  nameKey TEXT NOT NULL UNIQUE,
  sortOrder INTEGER NOT NULL,
  stage TEXT NOT NULL,
  channel TEXT NOT NULL,
  part TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  nextAction TEXT NOT NULL,
  days TEXT NOT NULL,
  guide TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  historyJson TEXT NOT NULL DEFAULT '[]'
);
--> statement-breakpoint
INSERT INTO quick_templates (id, name, nameKey, sortOrder, stage, channel, part, body, nextAction, days, guide)
VALUES
 ('lid','뚜껑 변경 요청','뚜껑 변경 요청',10,'샘플 평가 대기','전화·방문','뚜껑','{품목명} 대신 높이가 더 높은 뚜껑을 요청함.','호환되는 높은 뚜껑 확인','3','샘플 평가'),
 ('body','몸체 변경 요청','몸체 변경 요청',15,'샘플 평가 대기','전화·방문','몸체','{품목명}의 규격 변경을 요청함.','대체 몸체와 호환 뚜껑 확인','3','샘플 평가'),
 ('testing','포장 테스트 중','포장 테스트 중',20,'샘플 평가 대기','전화·방문','','{품목명} 포장 테스트 진행 중.','포장 테스트 결과 확인','7','없음'),
 ('request','샘플 요청','샘플 요청',10,'신규 리드','전화·방문','','용기 샘플을 요청함.','사용 용도와 희망 규격 확인','1','용기 상담 시작'),
 ('visit','방문 약속','방문 약속',20,'신규 리드','전화·방문','','방문 상담을 요청함.','고객사 방문 일정 확인','1','용기 상담 시작'),
 ('more','추가 샘플 요청','추가 샘플 요청',30,'샘플 평가 대기','전화·방문','','추가 샘플을 요청함.','제공 가능 수량과 재고 확인','1','샘플 전달'),
 ('send','샘플 준비','샘플 준비',10,'방문 상담','전화·방문','','포장 용도에 맞는 샘플을 요청함.','샘플 준비 및 전달','1','샘플 전달'),
 ('price','단가 재협의','단가 재협의',10,'견적 협의','전화·방문','','{담당자}에게서 수량별 단가 조정 요청을 받음.','수량별 견적 조건 확인','3','견적 확인'),
 ('review','내부 검토','내부 검토',20,'견적 협의','전화·방문','','고객사 내부에서 견적을 검토 중임.','견적 검토 결과 확인','3','견적 확인'),
 ('repeat','재주문 문의','재주문 문의',10,'발주·납품','전화·방문','','기존 납품 품목의 추가 발주를 문의함.','재주문 수량과 납기 협의','1','발주 확인'),
 ('delivery','납기 확인','납기 확인',20,'발주·납품','전화·방문','','납품 일정을 문의함.','납품 가능일 안내','0','발주 확인'),
 ('missed','부재중','부재중',40,'전체 상담','전화 상담','','담당자 부재로 통화하지 못함.','담당자에게 다시 전화','1','없음'),
 ('call','재연락','재연락',50,'전체 상담','전화·방문','','추후 다시 연락하기로 함.','담당자에게 재연락','1','없음'),
 ('site','현장 확인','현장 확인',60,'전체 상담','현장 방문','','고객의 포장 공정과 용기 사용 방식을 확인함.','','','없음');
--> statement-breakpoint
CREATE TABLE quick_entries (
  id TEXT PRIMARY KEY NOT NULL REFERENCES activities(id),
  actor TEXT NOT NULL REFERENCES members(id),
  requestHash TEXT NOT NULL,
  targetKind TEXT NOT NULL,
  targetId TEXT NOT NULL,
  templateId TEXT REFERENCES quick_templates(id),
  templateVersion INTEGER,
  templateName TEXT NOT NULL,
  guide TEXT NOT NULL,
  sampleId TEXT REFERENCES field_samples(id),
  followupId TEXT REFERENCES followups(id),
  nextAction TEXT NOT NULL,
  due TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX quick_entries_target ON quick_entries(targetKind, targetId, followupId);
