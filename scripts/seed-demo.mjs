import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openLocalSqlite } from './local-db.mjs';
import { meetingSampleRecordsQuery } from '../worker/meetings.mjs';

const { values: options } = parseArgs({ options: { large: { type: 'boolean' }, output: { type: 'string' } } });
const large = Boolean(options.large);
const output = options.output ? resolve(options.output) : fileURLToPath(new URL('../.salesinfo-local/demo.sqlite', import.meta.url));
const scenarios = [
  ['제조', '생산 품질 대시보드', '공정 실적 검증', '설비 운영 연동'],
  ['물류', '출고 관제 시스템', '운송사 포털', '재고 추적 연동'],
  ['유통', '매장 운영 리포트', '거래처 주문 포털', '수요예측 연동'],
  ['IT·서비스', '고객지원 포털', '서비스 구독 관리', '업무 자동화 연동'],
  ['의료기기', '장비 유지보수 관리', '납품 이력 관리', '현장 점검 연동'],
  ['에너지', '설비 데이터 수집', '안전 점검 대시보드', '현장 운영 지원'],
  ['건설·시설', '현장 협력사 포털', '하자 접수 시스템', '시설 운영 리포트'],
  ['교육·콘텐츠', '교육 서비스 운영', '수강기관 문의 관리', '콘텐츠 공급 관리'],
];
const wellKnownCompanies = ['리프트웍스', '라이트웨이브', '포레스트랩', '셀로윈테크', '모자이크로지스'];
const brands = ['오르빛', '마루온', '하늬', '누리결', '노을곁', '나래온', '솔빛', '다래샘', '은하숲', '푸른담', '별바다', '브릿지온', '온결', '물결', '새벽길', '바른터', '한울', '플로잉', '예담', '아람결', '솔내음', '맑은뜰', '이든숲', '청람'];
const branches = ['본사', '수도권', '중부', '영남', '호남', '강원', '동부', '서부', '남부', '북부'];
const divisions = ['테크', '시스템즈'];
const surnames = ['김', '이', '박', '최', '윤', '서', '임', '배', '정', '한', '권', '오'];
const givenNames = ['가온', '다은', '시온', '예린', '해온', '세린', '이든', '하람', '소민', '유찬', '세아', '라온', '도담', '해솔', '나율', '솔하'];
const employeeNames = ['윤다온', '한소율', '서이담', '배누리', '정라온', '임하진', '오다인', '신예솔', '박도겸', '최라희', '이해준', '권윤슬', '문세윤', '송이든', '김해원', '강나율', '정수린', '윤하랑', '도예진', '한가람'];
const leadSources = ['웹 문의', '이메일', '전화', '소개', '전시회', 'CSV 가져오기', '기타'];
const inquiryTopics = ['제품·도입', '견적', '기술 지원', '기타'];
const ticketTopics = ['대시보드 접근 문의', 'CSV 일괄 등록 오류', '계정 권한 요청', '보고서 합계 확인', '연동 데이터 누락 문의', '알림 수신 확인'];
const actions = ['요구사항 문서 공유', '예산·구매 일정 확인', '시연 일정 조율', '기술 검토 의견 회신', '제안 조건 재검토', '도입 범위 확인'];
const lostReasons = ['예산 축소', '내부 우선순위 변경', '기존 솔루션 유지', '타사 제안 채택'];
const sampleProducts = [
  ['다용도 PET 투명 트레이', '트레이·용기', '개', 165],
  ['수산 진공포장 트레이', '트레이·용기', '개', 480],
  ['정육 흡수패드 트레이', '트레이·용기', '개', 330],
  ['조리식품 PP 도시락 용기', '트레이·용기', '세트', 650],
  ['베이커리 투명 샌드위치 케이스', '트레이·용기', '개', 420],
  ['청과 통기형 포장 용기', '트레이·용기', '박스', 37000],
  ['식품용 진공 포장봉투', '필름·봉투', '팩', 16900],
  ['식품용 실링 필름', '필름·봉투', '롤', 28400],
  ['맞춤 인쇄 포장 필름', '필름·봉투', '롤', 68500],
  ['베이커리 크라프트 상자', '상자·완충재', '개', 570],
  ['냉장 배송 골판지 상자', '상자·완충재', '개', 1350],
  ['식품 식별 라벨', '라벨', '장', 64],
];
const samplePositions = ['주임', '대리', '과장', '팀장'];
const sampleDuties = ['구매', '자재·물류', '품질관리'];
const sampleStages = ['발굴', '상담', '제안', '협상', '실주'];
const dayMs = 86_400_000;
const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'medium' });
const now = clock.format(new Date()).replace(' ', 'T');
const today = now.slice(0, 10);
const anchor = Date.parse(today);
const day = offset => new Date(anchor + offset * dayMs).toISOString().slice(0, 10);
const stamp = (offset, time = '10:00:00') => `${day(offset)}T${time}`;
const moveMinutes = (value, minutes) => new Date(Date.parse(`${value}Z`) + minutes * 60_000).toISOString().slice(0, 19);
const earlier = (left, right) => left <= right ? left : right;
const weekday = offset => new Date(anchor + offset * dayMs).getUTCDay();
const monday = value => {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return date.toISOString().slice(0, 10);
};
const keyFor = value => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ko-KR');
const person = i => surnames[i % surnames.length] + givenNames[Math.floor(i / surnames.length) % givenNames.length];

let randomState = 20261218;
function random(min, max) {
  randomState ^= randomState << 13;
  randomState ^= randomState >>> 17;
  randomState ^= randomState << 5;
  return min + (randomState >>> 0) % (max - min + 1);
}
const pick = values => values[random(0, values.length - 1)];
const serials = new Map();
function idFor(prefix) {
  const next = (serials.get(prefix) || 0) + 1;
  serials.set(prefix, next);
  return `${prefix}-${next.toString(16).toUpperCase().padStart(8, '0')}${'0'.repeat(24)}`;
}

function seedSampleMasters(put) {
  function seedMaster(table, prefix, names) {
    return new Map([...new Set(names)].map(name => {
      const id = idFor(prefix);
      put(table, { id, name });
      return [name, id];
    }));
  }
  const categories = seedMaster('catalog_categories', 'CG', sampleProducts.map(([, category]) => category));
  const units = seedMaster('catalog_units', 'CU', sampleProducts.map(([, , unit]) => unit));
  const positions = seedMaster('contact_positions', 'CP', samplePositions);
  const duties = seedMaster('contact_duties', 'CD', sampleDuties);
  const catalog = sampleProducts.map(([name, category, unit, unitPrice], i) => {
    const id = idFor('CI');
    const code = `DEMO-${String(i + 1).padStart(2, '0')}`;
    put('catalog_items', { id, code, codeKey: keyFor(code), name, category, unit, unitPrice,
      categoryId: categories.get(category), unitId: units.get(unit), description: '시안 견적과 단가 관리를 위한 합성 품목입니다.',
      createdAt: now, updatedAt: now });
    return { catalogId: id, code, name, unit, unitPrice };
  });
  return { catalog, positions, duties };
}

function generateDemo(db) {
  const prepared = new Map();
  const counts = {};
  const put = (table, row) => {
    if (!prepared.has(table)) {
      const columns = Object.keys(row);
      prepared.set(table, db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`));
    }
    prepared.get(table).run(...Object.values(row));
    counts[table] = (counts[table] || 0) + 1;
  };
  const admin = { id: 'local-owner', name: '시안 운영 관리자', role: 'admin', active: 1, verifiedEmail: 'admin@salesinfo.example' };
  const staff = (large ? employeeNames : employeeNames.slice(0, 11)).map((name, i) => ({
    id: `demo-staff-${String(i + 1).padStart(2, '0')}`, name: `[샘플] ${name}`, role: 'member',
    active: i < (large ? 18 : 10) ? 1 : 0, verifiedEmail: `staff${String(i + 1).padStart(2, '0')}@salesinfo.example`,
  }));
  const team = [admin, ...staff];
  const enabled = team.filter(user => user.active);
  for (const user of team) put('members', user);
  for (const [i, user] of staff.entries()) put('staff_access', { email: user.verifiedEmail, role: i < 3 ? 'manager' : 'member', enabled: user.active,
    memberId: user.id, lastSeenAt: user.active ? stamp(-random(1, 15)) : null, createdAt: stamp(-550), updatedAt: stamp(user.active ? -540 : -100) });
  for (const [i, topic] of ['기본', ...inquiryTopics].entries()) put('inquiry_routes', { topic, owner: enabled[i % enabled.length].id });
  const masters = large ? null : seedSampleMasters(put);

  const writeActivity = (recordId, accountId, owner, date, type, text) =>
    put('activities', { id: idFor('E'), accountId, recordId, type, text, owner, date });
  const followup = (targetKind, targetId, accountId, owner, title, due, createdAt, completedAt = null, originKey = null, note = '') =>
    put('followups', { id: idFor('W'), targetKind, targetId, accountId, owner, title, due, note, status: completedAt ? '완료' : '대기', completedAt, originKey, createdAt });

  const accounts = Array.from({ length: large ? 480 : 50 }, (_, i) => {
    const name = `[샘플] ${wellKnownCompanies[i] || `${brands[i % brands.length]}${divisions[Math.floor(i / brands.length) % divisions.length]} ${branches[Math.floor(i / (brands.length * divisions.length))]}`}`;
    const scenario = scenarios[i % scenarios.length];
    const code = String(i + 1).padStart(3, '0');
    const offset = -560 - (i % 180);
    const owner = enabled[i % enabled.length].id;
    const contactPosition = samplePositions[i % samplePositions.length];
    const account = { id: idFor('A'), name, nameKey: keyFor(name), industry: scenario[0], contact: person(i),
      email: `purchasing-${code}@customer.example`, owner, createdAt: stamp(offset),
      ...(masters ? { contactPosition, contactPositionId: masters.positions.get(contactPosition) } : {}) };
    put('accounts', account);
    for (const [j, position] of ['procurement', 'it', 'operations'].entries()) {
      const email = `${position}-${code}@customer.example`;
      const responsibility = sampleDuties[j];
      put('contacts', { accountId: account.id, contactKey: keyFor(email), name: person(i + j * 17 + 1), email,
        ...(masters ? { responsibility, dutyId: masters.duties.get(responsibility), position: contactPosition, positionId: account.contactPositionId } : {}) });
    }
    writeActivity(account.id, account.id, owner, account.createdAt, '고객사 등록', '구매·IT·운영 담당 연락처를 등록했습니다.');
    return { ...account, scenario };
  });

  const weeklyMetrics = new Map();
  function tally(owner, date, field, amount = 0) {
    const week = monday(date);
    if (!weeklyMetrics.has(week)) weeklyMetrics.set(week, new Map());
    const metrics = weeklyMetrics.get(week);
    if (!metrics.has(owner)) metrics.set(owner, { leads: 0, won: 0, lost: 0, wonAmount: 0, lostAmount: 0 });
    metrics.get(owner)[field]++;
    if (field !== 'leads') metrics.get(owner)[`${field}Amount`] += amount;
  }

  const accountContracts = new Map();
  for (let i = 0; i < (large ? 2400 : 65); i++) {
    const account = accounts[i % accounts.length];
    const round = Math.floor(i / accounts.length);
    const sampleLines = masters ? [masters.catalog[i % masters.catalog.length], masters.catalog[(i + 5) % masters.catalog.length]]
      .map((item, index) => ({ ...item, quantity: item.unit === '개' || item.unit === '장' ? 100 + (i % 5) * 25 : 4 + (i + index) % 6 })) : null;
    const product = sampleLines?.[0].name ?? account.scenario[1 + (round + i % 3) % 3];
    const offset = large ? (random(0, 99) < 25 ? -random(0, 45) : -random(19, 470)) : -5 - i % 29;
    const converted = large ? (i % accounts.length + round) % 5 < 3 : i < accounts.length;
    const inactive = converted && offset < -120 && i % 83 === 0;
    const owner = inactive ? staff[18 + i % 2].id : enabled[(i + 3 * round) % enabled.length].id;
    const source = pick(leadSources);
    const topic = source === '웹 문의' ? pick(inquiryTopics) : '';
    const leadId = idFor('L');
    let dealId = null;
    let leadStatus;
    if (converted) {
      dealId = idFor('D');
      leadStatus = '전환 완료';
      const openAt = Math.min(offset + random(2, 12), 0);
      const chance = random(0, 99);
      const stage = large
        ? (inactive || (openAt <= -4 && chance < 61) ? (chance < 44 ? '수주' : '실주') : pick(['발굴', '상담', '제안', '제안', '협상']))
        : (i < 30 ? '수주' : sampleStages[(i - 30) % sampleStages.length]);
      const closed = stage === '수주' || stage === '실주';
      const closeDay = closed ? Math.min(openAt + random(4, 55), 0) : Math.max(openAt + 1, random(-18, 100));
      const sampleNet = sampleLines?.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
      const amount = sampleNet === undefined ? random(9, 780) * 50 : Math.max(1, Math.round(sampleNet / 10000));
      const outcome = stage === '실주' ? pick(lostReasons) : stage === '수주' ? '고객이 공급 범위와 도입 일정을 확정했습니다.' : '';
      const createdAt = stamp(openAt, '11:00:00');
      put('deals', { id: dealId, name: `${account.name} ${product}`, accountId: account.id, owner, stage, amount,
        close: day(closeDay), next: closed ? '' : pick(actions), outcome, closedAt: closed ? stamp(closeDay, '14:00:00') : null, createdAt });
      if (closed) tally(owner, stamp(closeDay), stage === '수주' ? 'won' : 'lost', amount);
      writeActivity(dealId, account.id, owner, createdAt, '거래 등록', `${product} 도입 검토 건을 등록했습니다.`);
      writeActivity(dealId, account.id, owner, stamp(Math.min(0, openAt + 2), '13:00:00'), '미팅', '도입 범위, 견적 조건과 의사결정 일정을 검토했습니다.');
      if (closed) writeActivity(dealId, account.id, owner, stamp(closeDay, '14:00:00'), '상태 변경', `${stage} 확정 · ${outcome}`);
      let quoteId = null;
      let quoteTotal = amount * 10000;
      if (sampleLines || stage === '수주' || stage === '제안' || stage === '협상' || (stage === '실주' && i % 2 === 0)) {
        const quoteStatus = sampleLines
          ? ({ 수주: '승인', 실주: '반려', 협상: '승인', 제안: '승인 대기' }[stage] || '초안')
          : stage === '수주' ? '승인' : pick(['초안', '승인 대기', '승인 대기', '승인', '반려']);
        const quoteAt = Math.min(0, openAt + 1);
        const validUntil = quoteStatus === '승인 대기' || (sampleLines && !closed) ? day(random(3, 45)) : day(quoteAt + 45);
        const items = sampleLines || [
          { name: product, quantity: 1, unitPrice: Math.round((amount * 10000 * .8) / 1000) * 1000 },
          { name: '운영 교육 및 구축 지원', quantity: 2, unitPrice: Math.round((amount * 10000 * .1) / 1000) * 1000 },
        ];
        const net = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
        const tax = Math.round(net * .1);
        const id = idFor('Q');
        const version = quoteStatus === '초안' ? 1 : quoteStatus === '승인 대기' ? 2 : 3;
        put('quotes', { id, dealId, owner, customerName: account.name, customerContact: account.contact, title: `${account.name} ${product} 견적`,
          validUntil, itemsJson: JSON.stringify(items), taxRate: 10, net, tax, total: net + tax,
          note: sampleLines ? '시연용 품목, 수량과 공급 조건입니다.' : '부가세 포함 · 구축 범위와 지원 조건을 포함한 시안 견적입니다.',
          status: quoteStatus, version, createdAt: stamp(quoteAt, '10:30:00'),
          ...(sampleLines ? { recipientDuty: '대표 연락처', recipientPosition: account.contactPosition, recipientEmail: account.email } : {}) });
        const event = (action, actor, note, hours) => put('quote_events', { id: idFor('QE'), quoteId: id, action, note, actor, date: stamp(quoteAt, `${hours}:30:00`) });
        event('초안 생성', owner, '단가와 공급 범위를 입력했습니다.', '10');
        if (version >= 2) event('승인 요청', owner, '할인율과 유지보수 조건 검토를 요청했습니다.', '11');
        if (version === 3) event(quoteStatus, staff[i % 3].id, quoteStatus === '반려' ? '작업 범위를 명확히 기재해 주세요.' : '납기와 공급 범위를 확인했습니다.', '13');
        if (quoteStatus === '승인') { quoteId = id; quoteTotal = net + tax; }
      }
      if (stage === '수주' && !inactive) {
        const start = closeDay + random(0, 11);
        const end = start + pick([90, 120, 180, 365, 730]);
        const renewal = Math.max(start, end - 30);
        const status = start > 0 ? '준비' : end < -21 ? '종료' : '유효';
        const contract = { id: idFor('C'), dealId, accountId: account.id, quoteId, owner, title: `${account.name} ${product} 운영 계약`,
          reference: `DEMO-${today.slice(0, 4)}-${String(i + 1).padStart(4, '0')}`, startsOn: day(start), endsOn: day(end), renewalOn: day(renewal),
          amount: quoteTotal, status, note: '시안용 계약으로 운영 지원과 종료 전 갱신 검토 일정을 포함합니다.', createdAt: stamp(closeDay, '15:00:00') };
        put('contracts', contract);
        if (!accountContracts.has(account.id)) accountContracts.set(account.id, []);
        accountContracts.get(account.id).push(contract);
        writeActivity(contract.id, account.id, owner, contract.createdAt, '계약 등록', '계약 기간과 갱신 검토일을 등록했습니다.');
        if (status === '유효' && renewal < 90) followup('contract', contract.id, account.id, owner, '갱신 범위와 예산 확인',
          day(renewal), contract.createdAt, renewal < -7 && i % 3 === 0 ? stamp(renewal + 2) : null);
      }
      if (!closed && i % 4 !== 0) followup('deal', dealId, account.id, owner, pick(actions), day(Math.max(openAt, random(-20, 38))), createdAt);
    } else {
      leadStatus = pick(['신규', '연락 중', '연락 중', '검토 완료']);
    }

    const firstContact = converted ? Math.min(0, offset + 3) : Math.max(offset + 1, random(-35, 34));
    const followUp = !converted && source !== '웹 문의' && i % 7 === 0 ? '' : day(firstContact);
    const date = stamp(offset, '09:00:00');
    const note = `${product}의 도입 시기와 예상 비용을 문의했습니다. ${pick(actions)}이 필요합니다.`;
    put('leads', { id: leadId, company: account.name, name: person(i + 5), email: `lead-${i + 1}@customer.example`, source, owner, status: leadStatus,
      note, date, followUp, accountId: account.id, dealId, topic });
    tally(owner, date, 'leads');
    writeActivity(leadId, account.id, owner, date, source === '웹 문의' ? '웹 문의' : '리드 등록', `${source}로 접수한 ${product} 문의를 등록했습니다.`);
    if (leadStatus !== '신규') writeActivity(leadId, account.id, owner, stamp(Math.min(offset + 1, 0), '10:00:00'), '전화', '구매 담당자에게 도입 목적과 내부 검토 절차를 확인했습니다.');
    if (source === '웹 문의') {
      const submissionId = `demo-inquiry-${String(i + 1).padStart(5, '0')}`;
      put('web_submissions', { id: submissionId, digest: createHash('sha256').update(`${submissionId}:${leadId}`).digest('hex'), leadId });
      followup('lead', leadId, account.id, owner, '웹 문의 첫 연락', day(firstContact), date,
        converted ? stamp(firstContact, '11:00:00') : null, `intake:${leadId}`);
    } else if (!converted && followUp && i % 3 !== 0) {
      followup('lead', leadId, account.id, owner, pick(actions), followUp, date);
    }
    if (i % 3 === 0 && leadStatus !== '신규') writeActivity(leadId, account.id, owner, stamp(Math.min(0, offset + 2), '15:00:00'), '이메일', '제품 자료와 다음 상담 후보 일정을 공유했습니다.');
  }

  for (let i = 0; i < (large ? 1440 : 32); i++) {
    const account = accounts[(i * 37 + Math.floor(i / accounts.length)) % accounts.length];
    const liveCase = i < enabled.length * 2;
    const offset = random(0, 99) < 22 ? -random(1, 38) : -random(12, 435);
    const createdAt = liveCase ? moveMinutes(now, -140 - (i % 10) * 9) : stamp(offset, '10:00:00');
    const due = (liveCase ? moveMinutes(now, i % 2 ? 45 : -45) : moveMinutes(createdAt, pick([120, 240, 480, 1440, 2880]))).slice(0, 16);
    const owner = liveCase ? enabled[Math.floor(i / 2)].id : enabled[(i * 7) % enabled.length].id;
    const status = liveCase ? '접수' : pick(['해결', '해결', '해결', '처리 중', '고객 답변 대기', '접수']);
    const firstResponseAt = status === '접수' ? null : earlier(now, moveMinutes(createdAt, i % 5 === 0 ? 3100 : random(15, 110)));
    const resolvedAt = status === '해결' ? earlier(now, moveMinutes(firstResponseAt, random(45, 285))) : null;
    const contract = (accountContracts.get(account.id) || []).find(item => item.startsOn <= createdAt.slice(0, 10) && item.endsOn >= createdAt.slice(0, 10));
    const ticketId = idFor('T');
    const title = `${account.name} ${liveCase ? (i % 2 ? '응답 임박 문의' : '응답 지연 문의') : pick(ticketTopics)}`;
    const priority = pick(['긴급', '높음', '보통', '보통']);
    put('tickets', { id: ticketId, accountId: account.id, title, status, priority, owner, source: pick(['웹 문의', '이메일', '전화', '채팅']), due,
      note: '재현 화면과 영향 범위를 확인하고 고객에게 진행 상황을 안내해야 합니다.', resolution: resolvedAt ? '원인을 확인하고 설정을 조정한 뒤 고객 확인을 받았습니다.' : '',
      firstResponseAt, resolvedAt, createdAt, contractId: contract?.id || null, firstResponseDue: firstResponseAt ? due : null });
    writeActivity(ticketId, account.id, owner, createdAt, '티켓 접수', `${priority} 우선순위로 접수했습니다.`);
    if (firstResponseAt) writeActivity(ticketId, account.id, owner, firstResponseAt, '첫 응대', '접수 사실과 예상 조치 일정을 안내했습니다.');
    if (resolvedAt) writeActivity(ticketId, account.id, owner, resolvedAt, '상태 변경', '해결 내용을 고객에게 안내했습니다.');
    if (status !== '해결' && (i % 3 === 0 || liveCase)) {
      const taskDue = day(random(-8, 14));
      followup('ticket', ticketId, account.id, owner, '고객에게 처리 상황 안내', [taskDue, createdAt.slice(0, 10)].sort().at(-1), createdAt);
    }
    const alertSoon = moveMinutes(now, 60).slice(0, 16);
    if (!firstResponseAt && due <= alertSoon) put('ticket_alerts', { id: idFor('N'), ticketId, owner, due,
      severity: due <= now.slice(0, 16) ? 'overdue' : 'due-soon', createdAt: now, readAt: liveCase || i % 4 !== 0 ? null : now });
  }

  const startOfWeek = -((weekday(0) + 6) % 7);
  const archivedRecords = db.prepare(meetingSampleRecordsQuery);
  for (let i = large ? 53 : 5; i >= 0; i--) {
    const offset = startOfWeek - 7 * i;
    const week = day(offset);
    const completed = i > 0 && i % 11 !== 0;
    const meetingTime = stamp(Math.min(0, offset + 4), '16:00:00');
    const metrics = weeklyMetrics.get(week) || new Map();
    const previous = weeklyMetrics.get(day(offset - 7)) || new Map();
    const totals = [...metrics.values()].reduce((sum, row) => ({ leads: sum.leads + row.leads, won: sum.won + row.won, lost: sum.lost + row.lost }), { leads: 0, won: 0, lost: 0 });
    const minutes = `신규 리드 ${totals.leads}건, 수주 ${totals.won}건, 거래 무산 ${totals.lost}건을 점검했습니다.\n- 담당자별 연락 지연 건부터 확인합니다.\n- ${pick(actions)} 및 갱신 예정 계약을 다음 회의에서 검토합니다.`;
    put('weekly_meeting_minutes', { weekStart: week, minutes, updatedBy: admin.id, updatedAt: meetingTime });
    for (let j = 0; j < 6; j++) {
      const owner = enabled[(i * 5 + j) % enabled.length].id;
      const status = i <= 1 ? '대기' : (j === 5 && i % 4 === 0 ? '취소' : '완료');
      const dueOffset = offset + 5 + j;
      put('weekly_meeting_actions', { id: idFor('MW'), weekStart: week, owner, title: `${pick(actions)} · ${accounts[(i * 11 + j) % accounts.length].name}`,
        due: day(dueOffset), note: '회의 결정 사항을 담당자별로 확인합니다.', status,
        completedAt: status === '완료' ? stamp(Math.min(0, dueOffset)) : null, createdAt: meetingTime });
    }
    if (!completed) continue;
    const snapshot = team.flatMap(user => {
      const base = { id: user.id, name: user.name, active: user.active };
      const rows = [];
      if (metrics.has(user.id)) rows.push({ ...base, selected: 1, ...metrics.get(user.id) });
      if (previous.has(user.id)) rows.push({ ...base, selected: 0, ...previous.get(user.id) });
      if (!rows.length && user.active) rows.push({ ...base, selected: null, leads: null, won: null, lost: null, wonAmount: null, lostAmount: null });
      return rows;
    });
    put('weekly_meeting_archives', { weekStart: week, finalizedAt: meetingTime, finalizedBy: admin.id, finalizedByName: admin.name,
      countsJson: JSON.stringify(snapshot), minutesJson: JSON.stringify({ weekStart: week, minutes, updatedAt: meetingTime, updatedByName: admin.name, version: 1 }),
      evidenceCoverage: 3 });
    for (const evidence of archivedRecords.all(week, day(offset - 7), day(offset + 7))) {
      put('weekly_meeting_records', { weekStart: week, ...evidence });
    }
  }

  for (const user of staff) put('admin_events', { id: idFor('AE'), actor: admin.id, action: user.active ? '시안 사용자 등록' : '시안 사용자 사용 중지', detail: user.name, date: stamp(-1) });
  put('admin_events', { id: idFor('AE'), actor: admin.id, action: '샘플 데이터 생성', detail: '리드, 거래, 견적, 계약, 티켓, 회의록을 연결했습니다.', date: now });
  return counts;
}

if (existsSync(output)) {
  console.log(`기존 데모 DB를 사용합니다. ${output}`);
} else {
  const db = openLocalSqlite();
  let reserved = false;
  try {
    db.exec('BEGIN');
    const counts = generateDemo(db);
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('샘플 데이터의 레코드 연결을 확인해 주세요.');
    db.exec('COMMIT');
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, '', { flag: 'wx' });
    reserved = true;
    db.prepare('VACUUM INTO ?').run(output);
    console.log(JSON.stringify({ 기준일: today, 파일: output, 전체레코드: Object.values(counts).reduce((sum, count) => sum + count, 0), 테이블: counts }, null, 2));
  } catch (error) {
    if (reserved) unlinkSync(output);
    throw error;
  } finally {
    db.close();
  }
}
