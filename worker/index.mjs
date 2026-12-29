const maxBodyBytes = 24_000;
const activityTypes = ['메모', '전화', '이메일', '미팅', '전화 상담', '현장 방문'];
const leadSources = ['웹 문의', '이메일', '전화', '소개', '현장 방문', '전시회', 'CSV 가져오기', '기타'];
const ticketSources = ['웹 문의', '이메일', '전화', '채팅', '기타'];
const leadStates = ['신규', '연락 중', '검토 완료'];
const dealStages = ['발굴', '상담', '제안', '협상', '수주', '실주'];
const ticketStates = ['접수', '처리 중', '고객 답변 대기', '해결'];
const priorities = ['긴급', '높음', '보통'];
const seoulClock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'medium' });
const entities = {
  lead: { table: 'leads', prefix: 'L' }, account: { table: 'accounts', prefix: 'A' },
  deal: { table: 'deals', prefix: 'D' }, ticket: { table: 'tickets', prefix: 'T' },
};
const leadWorkspaceFields = 'id, company, name, email, source, owner, status, note, date, followUp, accountId, dealId, version, topic, phone, application, modelInterest, monthlyQty, launchOn';
const baseHeaders = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self' https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js; frame-src 'self' https://postcode.map.kakao.com https://www.google.com/maps/embed/ https://www.google.com/maps; upgrade-insecure-requests; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com",
};

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) { throw new ApiError(status, message); }
const time = (date = new Date()) => seoulClock.format(date).replace(' ', 'T');
const idFor = prefix => `${prefix}-${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`;
const keyFor = value => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ko-KR');
const statement = (db, sql, params) => db.prepare(sql).bind(...params);

function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { ...baseHeaders, ...headers } });
}

function identity(request) {
  const id = request.headers.get('oai-authenticated-user-id');
  if (!id || id.length > 256) fail(401, '로그인이 필요합니다.');
  const full = request.headers.get('oai-authenticated-user-full-name') || '';
  const email = request.headers.get('oai-authenticated-user-email') || '';
  let name = full;
  if (request.headers.get('oai-authenticated-user-full-name-encoding') === 'percent-encoded-utf-8') {
    try { name = decodeURIComponent(full); } catch { name = ''; }
  }
  return { id, email: email.trim().toLowerCase(), name: (name.trim() || email.trim() || '사용자').slice(0, 120) };
}

// Quick entries and older follow-up calls have both an activity and a contact.
// Model confirmations can have only the contact. Join one-to-one without changing
// stored history or copying a customer's unrelated conversations to a lead.
function includeVisitContacts(activities, {fieldVisits,packContacts}, quickEntries) {
  const visits=new Map(fieldVisits.map(v=>[v.id,v]));
  const targets=new Map(quickEntries.filter(q=>q.targetKind==='visit').map(q=>[q.id,q.targetId]));
  const copies=new Map();
  const key=(target,actor,stamp,channel,text)=>JSON.stringify([target,actor,stamp,channel,text]);
  for (const a of activities) {
    const id=targets.get(a.id) || (visits.has(a.recordId) ? a.recordId : null);
    if (id) a.visitId=id;
    if (!id && a.type!=='후속 상담') continue;
    const k=key(id || a.accountId,a.owner,a.date,a.type,a.text);
    if (!copies.has(k)) copies.set(k,[]);
    copies.get(k).push(a);
  }
  for (const c of packContacts) {
    const visit=visits.get(c.visitId);
    if (!visit || c.orderId) continue;
    const take=(target,channel)=>copies.get(key(target,c.actor,c.createdAt,channel,c.note))?.pop();
    const log=take(visit.id,c.channel) || take(visit.id,'후속 상담') || take(visit.accountId,'후속 상담');
    if (log) {
      log.visitId=visit.id;
      if (!log.occurredAt) log.occurredAt=c.occurredOn;
    } else {
      activities.push({id:c.id,recordId:visit.id,visitId:visit.id,accountId:visit.accountId,
        owner:c.actor,type:c.channel,text:c.note,date:c.createdAt,occurredAt:c.occurredOn});
    }
  }
}

async function dataSnapshot(db, user, env) {
  const results = await db.batch([
    db.prepare(`SELECT members.id, members.name, members.active,
      CASE WHEN members.role = 'admin' THEN 'admin' ELSE COALESCE(staff_access.role, 'member') END AS role
      FROM members LEFT JOIN staff_access ON staff_access.email = members.verifiedEmail
        AND staff_access.memberId = members.id AND staff_access.enabled = 1 ORDER BY members.name, members.id`),
    db.prepare(`SELECT a.id, a.name, a.industry, a.contact, a.email, a.contactPositionId, COALESCE(p.name, a.contactPosition) AS contactPosition,
      a.contactPhone, a.postalCode, a.baseAddress, a.addressDetail, a.deliverySitesJson, a.owner, a.version, a.createdAt
      FROM accounts a LEFT JOIN contact_positions p ON p.id = a.contactPositionId ORDER BY a.nameKey`),
    db.prepare(`SELECT c.accountId, c.contactKey, c.name, c.email, c.dutyId, c.positionId, COALESCE(p.name, c.position) AS position, c.phone, c.memo,
      COALESCE(d.name, c.responsibility) AS responsibility FROM contacts c LEFT JOIN contact_duties d ON d.id = c.dutyId
      LEFT JOIN contact_positions p ON p.id = c.positionId
      ORDER BY c.name, c.contactKey`),
    db.prepare(`SELECT ${leadWorkspaceFields} FROM leads ORDER BY date DESC, id`),
    db.prepare('SELECT * FROM deals ORDER BY close, id'),
    db.prepare('SELECT * FROM tickets ORDER BY due, id'),
    db.prepare('SELECT * FROM activities ORDER BY date DESC, rowid DESC'),
    db.prepare('SELECT id, name, active, version FROM contact_duties ORDER BY name, id'),
    db.prepare('SELECT id, name, active, version FROM contact_positions ORDER BY name, id'),
    db.prepare('SELECT id, name, active, version FROM catalog_categories ORDER BY name, id'),
    db.prepare('SELECT id, name, active, version FROM catalog_units ORDER BY name, id'),
    statement(db, `SELECT i.id, i.code, i.name, i.categoryId, COALESCE(c.name, i.category) AS category,
      i.unitId, COALESCE(u.name, i.unit) AS unit, i.unitPrice, i.description, i.active, i.version FROM catalog_items i
      LEFT JOIN catalog_categories c ON c.id = i.categoryId LEFT JOIN catalog_units u ON u.id = i.unitId
      WHERE i.active = 1 OR ? = 1 ORDER BY i.codeKey, i.id`, [Number(user.role === 'admin')]),
  ]);
  const [roster, accounts, contacts, leads, deals, tickets, activities, contactDuties, contactPositions, catalogCategories, catalogUnits, catalogItems] = results.map(item => item.results || []);
  const extra = Map.groupBy(contacts, contact => contact.accountId);
  for (const account of accounts) {
    account.extraContacts = extra.get(account.id) || [];
    account.deliverySites = JSON.parse(account.deliverySitesJson);
    delete account.deliverySitesJson;
  }
  const fieldSales = await fieldSnapshot(db, user);
  const quoteData = await operationsSnapshot(db, user, env);
  // General pipelines use 만원. The quote/order snapshots retain the exact amount in 원.
  const fieldQuotesByDeal = new Map(fieldSales.fieldVisits.filter(v => v.dealId).map(v => [v.dealId, v.quoteId]));
  const exactAmounts = new Map(quoteData.quotes.map(q => [q.id, q.total]));
  for (const order of fieldSales.fieldOrders) exactAmounts.set(order.quoteId, order.total);
  const reorderAmounts = new Map(fieldSales.packReorders.map(o=>[o.dealId,o.total]));
  for (const deal of deals) if (deal.stage==='수주' && deal.wonAmount) deal.amount=deal.wonAmount/10000;
  for (const deal of deals) if (reorderAmounts.has(deal.id)) deal.amount = reorderAmounts.get(deal.id)/10000;
  for (const deal of deals) if (fieldQuotesByDeal.has(deal.id)) deal.amount = exactAmounts.get(fieldQuotesByDeal.get(deal.id)) / 10000;
  const files = await db.prepare('SELECT * FROM record_attachments ORDER BY createdAt,id').run();
  const quick = await quickSnapshot(db,user);
  includeVisitContacts(activities,fieldSales,quick.quickEntries);
  return { ...quick, attachments: files.results, ...fieldSales, user, members: roster.filter(person => person.active).map(({ active, ...person }) => person),
    inactiveMembers: roster.filter(person => !person.active).map(({ id, name }) => ({ id, name })),
    accounts, leads, deals, tickets, activities, contactDuties, contactPositions, catalogCategories, catalogUnits, catalogItems,
    date: time(), ...quoteData, ...await lifecycleSnapshot(db,user) };
}

function field(values, key, label, max, required = false) {
  const value = values[key] ?? '';
  if (typeof value !== 'string') fail(422, `${label}을(를) 확인해 주세요.`);
  const trimmed = value.trim();
  if ((required && !trimmed) || trimmed.length > max) fail(422, `${label}은(는) ${required ? '필수이며 ' : ''}${max}자까지 입력할 수 있습니다.`);
  return trimmed;
}

function choice(values, key, label, options) {
  const value = values[key];
  if (!options.includes(value)) fail(422, `${label}을(를) 선택해 주세요.`);
  return value;
}

function calendarDate(values, key, label, required = false, hasTime = false) {
  const value = field(values, key, label, hasTime ? 16 : 10, required);
  if (!value) return value;
  const valid = hasTime ? /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/ : /^\d{4}-\d{2}-\d{2}$/;
  const day = value.slice(0, 10);
  const parsed = new Date(`${day}T00:00:00Z`);
  if (!valid.test(value) || Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== day) fail(422, `${label}이(가) 올바른 날짜여야 합니다.`);
  return value;
}

function email(values) {
  const value = field(values, 'email', '이메일', 120);
  if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail(422, '이메일 형식을 확인해 주세요.');
  return value;
}

function deliverySitesJson(sites) {
  if (!Array.isArray(sites)) fail(422, '납품처 목록을 확인해 주세요.');
  return JSON.stringify(sites.map((site, index) => {
    const label = `납품처 ${index + 1}`;
    if (!site || typeof site !== 'object' || Array.isArray(site)) fail(422, `${label} 정보를 확인해 주세요.`);
    const postalCode = field(site, 'postalCode', `${label} 우편번호`, 5);
    if (postalCode && !/^\d{5}$/.test(postalCode)) fail(422, `${label} 우편번호는 5자리로 입력해 주세요.`);
    return {
      name: field(site, 'name', `${label} 이름`, 65, true),
      postalCode,
      baseAddress: field(site, 'baseAddress', `${label} 기본주소`, 200, true),
      addressDetail: field(site, 'addressDetail', `${label} 상세주소`, 120),
    };
  }));
}

function fieldsFor(kind, values, old, stamp) {
  switch (kind) {
    case 'lead':
      return {
        ...packLeadInfo({...old,...values}),
        company: field(values, 'company', '회사명', 65, true), name: field(values, 'name', '이름', 65, true),
        email: email(values), source: choice(values, 'source', '유입 경로', leadSources),
        status: old ? choice(values, 'status', '리드 상태', leadStates) : '신규',
        note: field(values, 'note', '문의 내용', 1000), followUp: calendarDate(values, 'followUp', '다음 연락일'),
      };
    case 'account': {
      const name = field(values, 'name', '회사명', 65, true);
      const address = { ...old, ...values };
      const postalCode = field(address, 'postalCode', '우편번호', 5);
      const baseAddress = field(address, 'baseAddress', '기본주소', 200);
      const addressDetail = field(address, 'addressDetail', '상세주소', 120);
      if (postalCode || baseAddress || addressDetail) {
        if (!/^\d{5}$/.test(postalCode)) fail(422, '주소를 저장하려면 우편번호 5자리를 입력해 주세요.');
        if (!baseAddress) fail(422, '도로명 또는 지번 기본주소를 입력해 주세요.');
      }
      return { name, nameKey: keyFor(name), industry: field(values, 'industry', '업종', 50), contact: field(values, 'contact', '대표 연락처 이름', 65, true), email: email(values),
        postalCode, baseAddress, addressDetail,
        ...(values.deliverySites === undefined ? {} : { deliverySitesJson: deliverySitesJson(values.deliverySites) }),
        contactPhone: values.contactPhone === undefined ? old?.contactPhone || '' : field(values, 'contactPhone', '대표 연락처 전화번호', 60),
      };
    }
    case 'deal': {
      const stage = old ? choice(values, 'stage', '거래 단계', dealStages) : '발굴';
      const amount = old?.wonAmount && stage==='수주' ? old.amount : typeof values.amount === 'string' && /^\d+$/.test(values.amount) ? Number(values.amount) : values.amount;
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 99_999_999) fail(422, '금액은 만원 단위의 양의 정수로 입력해 주세요.');
      const closed = ['수주', '실주'].includes(stage);
      return {
        accountId: field(values, 'accountId', '고객사', 40, true), name: field(values, 'name', '거래명', 80, true),
        stage, amount, ...(old?.wonAmount && stage!=='수주'?{wonAmount:null}:{}), close: calendarDate(values, 'close', '예상 마감일', true),
        next: field(values, 'next', '다음 조치', 140), outcome: field(values, 'outcome', '종료 메모', 1000, stage === '실주'),
        closedAt: closed ? (old?.stage === stage ? old.closedAt : stamp) : null,
      };
    }
    case 'ticket': {
      const status = old ? choice(values, 'status', '처리 상태', ticketStates) : '접수';
      const firstResponseAt = old?.firstResponseAt || (values.recordResponse === 'yes' ? stamp : null);
      if (status === '해결' && !firstResponseAt) fail(422, '고객에게 응대한 뒤 첫 응대를 기록해 주세요.');
      const due = calendarDate(values, 'due', '응답 기한', true, true);
      return {
        accountId: field(values, 'accountId', '고객사', 40, true), contractId: values.contractId === undefined ? (old?.contractId || null) : field(values, 'contractId', '계약', 40) || null,
        title: field(values, 'title', '문의 제목', 80, true),
        status, priority: choice(values, 'priority', '우선순위', priorities), source: choice(values, 'source', '접수 채널', ticketSources),
        due, note: field(values, 'note', '문의 내용', 1000),
        resolution: field(values, 'resolution', '해결 내용', 1000, status === '해결'),
        fieldOrderId: field({...old,...values},'fieldOrderId','연결 발주',40),
        fieldItemCode: field({...old,...values},'fieldItemCode','연결 품목',40),
        issueKind: field({...old,...values},'issueKind','문의 구분',50),
        firstResponseAt,
        firstResponseDue: firstResponseAt ? (old?.firstResponseAt ? old.firstResponseDue || old.due : due) : null,
        resolvedAt: status === '해결' ? (old?.resolvedAt || stamp) : null,
      };
    }
  }
}

async function record(db, kind, id) {
  if (!Object.hasOwn(entities, kind) || typeof id !== 'string') fail(400, '대상 기록을 확인해 주세요.');
  const entity = entities[kind];
  if (!new RegExp(`^${entity.prefix}-[A-F0-9]{32}$`).test(id)) fail(404, '기록을 찾을 수 없습니다.');
  const row = await statement(db, `SELECT * FROM ${entity.table} WHERE id = ?`, [id]).first();
  if (!row) fail(404, '기록을 찾을 수 없습니다.');
  return row;
}

function checkEditor(user, row) {
  if (!teamEditor(user) && user.id !== row.owner) fail(403, '담당자나 영업관리자만 이 기록을 변경할 수 있습니다.');
}

async function ownerFor(db, user, requested) {
  const assignee = requested || user.id;
  if (typeof assignee !== 'string' || assignee.length > 256) fail(422, '담당자를 확인해 주세요.');
  if (!teamEditor(user) && assignee !== user.id) fail(403, '담당자 변경에는 영업관리자 권한이 필요합니다.');
  if (assignee !== user.id && !await statement(db, 'SELECT id FROM members WHERE id = ? AND active = 1', [assignee]).first()) fail(422, '담당자가 워크스페이스에 등록되어 있지 않습니다.');
  return assignee;
}

function insert(db, table, values) {
  const keys = Object.keys(values);
  return statement(db, `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, Object.values(values));
}

function contactPositionFields(values, old, key, positions) {
  const idKey = `${key}Id`;
  if (values[idKey] == null) {
    const name = values[key] === undefined ? old?.[key] || '' : field(values, key, '직책', 80);
    return { [key]: name, [idKey]: name === old?.[key] ? old[idKey] || null : null };
  }
  const id = field(values, idKey, '직책', 35);
  if (!id) return { [key]: '', [idKey]: null };
  if (id === 'saved' && old?.[key] && !old[idKey]) return { [key]: old[key], [idKey]: null };
  const selected = positions.get(id);
  if (!selected || (!selected.active && id !== old?.[idKey])) fail(422, '직책 마스터에서 사용 중인 직책을 선택해 주세요.');
  return { [key]: selected.name, [idKey]: selected.id };
}

async function primaryContactPosition(db, values, old) {
  const id = typeof values.contactPositionId === 'string' ? values.contactPositionId.trim() : '';
  const positions = new Map();
  if (/^CP-[A-F0-9]{32}$/.test(id)) {
    const item = await statement(db, 'SELECT id, name, active FROM contact_positions WHERE id = ?', [id]).first();
    if (item) positions.set(item.id, item);
  }
  return contactPositionFields(values, old, 'contactPosition', positions);
}

async function accountContactWrites(db, account, entries, editing = false) {
  if (entries === undefined) return [];
  if (!Array.isArray(entries)) fail(422, '추가 연락처 입력값을 확인해 주세요.');
  if (!entries.length) return [];

  const originalKeys = new Set();
  const contactKeys = new Set();
  const primaryKey = keyFor(account.email || account.contact);
  const requested = entries.map(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail(422, '추가 연락처 입력값을 확인해 주세요.');
    const originalKey = field(entry, 'originalKey', '기존 연락처', maxBodyBytes);
    const name = field(entry, 'name', '추가 연락처 이름', 65, true);
    const address = email(entry);
    const contactKey = keyFor(address || name);
    if (originalKey) {
      if (!editing || originalKeys.has(originalKey)) fail(422, '기존 연락처를 확인해 주세요.');
      originalKeys.add(originalKey);
    }
    if (contactKey === primaryKey && originalKey !== contactKey) fail(422, '대표 연락처와 중복되는 추가 연락처가 있습니다.');
    if (contactKeys.has(contactKey)) fail(422, '추가 연락처에 같은 이메일 또는 이름이 중복되어 있습니다.');
    contactKeys.add(contactKey);
    return { entry, originalKey, contactKey, name, email: address };
  });

  const writes = [];
  const existing = new Map();
  if (originalKeys.size) {
    const keys = JSON.stringify([...originalKeys]);
    const where = 'accountId = ? AND contactKey IN (SELECT value FROM json_each(?))';
    const { results } = await statement(db, `SELECT contactKey, dutyId, responsibility, position, positionId, phone, memo FROM contacts WHERE ${where}`, [account.id, keys]).run();
    if (results.length !== originalKeys.size) fail(409, '추가 연락처가 먼저 변경되었습니다. 고객사를 다시 열어 주세요.');
    for (const item of results) existing.set(item.contactKey, item);
    writes.push(statement(db, `DELETE FROM contacts WHERE ${where}`, [account.id, keys]));
  }
  const [{ results: duties }, { results: positions }] = await db.batch([
    db.prepare('SELECT id, name, active FROM contact_duties'), db.prepare('SELECT id, name, active FROM contact_positions'),
  ]);
  const positionById = new Map(positions.map(position => [position.id, position]));
  const dutyById = new Map(duties.map(duty => [duty.id, duty]));
  const dutyByName = new Map(duties.map(duty => [duty.name, duty]));
  const contacts = requested.map(({ entry, originalKey, contactKey, name, email: address }) => {
    const original = existing.get(originalKey);
    const selectedId = entry.dutyId === undefined ? undefined : field(entry, 'dutyId', '담당 업무', 35);
    const legacyName = selectedId !== undefined || entry.responsibility === undefined ? undefined : field(entry, 'responsibility', '담당 업무', 120);
    const duty = selectedId !== undefined ? dutyById.get(selectedId)
      : legacyName !== undefined ? dutyByName.get(legacyName) : dutyById.get(original?.dutyId);
    if ((selectedId || legacyName) && !duty) fail(422, '담당 업무 마스터에서 등록한 항목을 선택해 주세요.');
    if (duty && !duty.active && duty.id !== original?.dutyId) fail(422, '사용 중인 담당 업무를 선택해 주세요.');
    const responsibility = duty?.name ?? (selectedId === undefined && legacyName === undefined ? original?.responsibility || '' : '');
    return { contactKey, name, email: address, responsibility, dutyId: duty?.id ?? null,
      ...contactPositionFields(entry, original, 'position', positionById),
      phone: entry.phone === undefined ? original?.phone || '' : field(entry, 'phone', '연락처', 60),
      memo: entry.memo === undefined ? original?.memo || '' : field(entry, 'memo', '메모', 1000),
    };
  });
  writes.push(statement(db, `INSERT INTO contacts (accountId, contactKey, name, email, responsibility, dutyId, position, positionId, phone, memo)
    SELECT ?, json_extract(value, '$.contactKey'), json_extract(value, '$.name'), json_extract(value, '$.email'),
      json_extract(value, '$.responsibility'), json_extract(value, '$.dutyId'), json_extract(value, '$.position'), json_extract(value, '$.positionId'),
      json_extract(value, '$.phone'), json_extract(value, '$.memo') FROM json_each(?)`, [account.id, JSON.stringify(contacts)]));
  return writes;
}

function logEntry(db, user, row, kind, type, text, stamp, conditional = false) {
  return statement(db, `INSERT INTO activities (id, accountId, recordId, type, text, owner, date)
    SELECT ?, ?, ?, ?, ?, ?, ?${conditional ? ' WHERE changes() = 1' : ''}`,
  [idFor('E'), kind === 'account' ? row.id : (row.accountId || null), row.id, type, text, user.id, stamp]);
}

async function createRecord(db, user, kind, values) {
  const stamp = time();
  const spec = entities[kind];
  const fields = fieldsFor(kind, values, null, stamp);
  if (kind === 'account') Object.assign(fields, await primaryContactPosition(db, values, null));
  if (fields.accountId) await record(db, 'account', fields.accountId);
  if (kind === 'ticket') await checkPackTicket(db,fields);
  if (kind === 'ticket' && fields.contractId) await checkTicketContract(db, fields.accountId, fields.contractId);
  const row = { ...fields, id: idFor(spec.prefix), owner: await ownerFor(db, user, values.owner), [kind === 'lead' ? 'date' : 'createdAt']: stamp };
  const contacts = kind === 'account' ? await accountContactWrites(db, row, values.extraContacts) : [];
  const message = contacts.length ? '고객사와 추가 연락처를 등록했습니다.' : '기록을 등록했습니다.';
  await db.batch([insert(db, spec.table, row), ...contacts, logEntry(db, user, row, kind, '등록', message, stamp)]);
  return row.id;
}

function requireVersion(row, version) {
  if (!Number.isSafeInteger(version) || version !== row.version) fail(409, '다른 사용자가 먼저 변경했습니다. 최신 기록을 다시 열어 주세요.');
}

async function updateRecord(db, user, kind, values, id, version) {
  const old = await record(db, kind, id);
  checkEditor(user, old);
  requireVersion(old, version);
  if (kind === 'deal' && await statement(db,'SELECT id FROM field_visits WHERE dealId=? UNION ALL SELECT id FROM pack_reorders WHERE dealId=?',[id,id]).first()) fail(409,'현장 상담에서 견적과 초도 발주를 관리해 주세요.');
  if (kind === 'lead' && await statement(db,'SELECT id FROM field_visits WHERE leadId=?',[id]).first()) fail(409,'연결된 용기 상담에서 후속 업무를 관리해 주세요.');
  if (kind === 'lead' && old.dealId) fail(409, '전환한 리드는 연결된 거래에서 관리해 주세요.');
  const stamp = time();
  const updates = { ...fieldsFor(kind, values, old, stamp), owner: await ownerFor(db, user, values.owner) };
  if (kind==='deal') await checkDealWin(db,old,updates.stage);
  if (kind === 'account') Object.assign(updates, await primaryContactPosition(db, values, old));
  if (updates.accountId && updates.accountId !== old.accountId) await record(db, 'account', updates.accountId);
  if (kind === 'ticket') await checkPackTicket(db,updates);
  if (kind === 'ticket' && updates.contractId) await checkTicketContract(db, updates.accountId, updates.contractId);
  const resulting = { ...old, ...updates };
  const contacts = kind === 'account' ? await accountContactWrites(db, resulting, values.extraContacts, true) : [];
  const state = kind === 'deal' ? 'stage' : 'status';
  const statusChanged = updates[state] && updates[state] !== old[state];
  const responseLogged = !old.firstResponseAt && updates.firstResponseAt;
  const message = [
    statusChanged ? `${old[state]} → ${updates[state]}` : '',
    responseLogged ? '첫 응대를 기록했습니다.' : '',
    updates.owner !== old.owner ? '담당자를 변경했습니다.' : '',
    contacts.length ? '추가 연락처를 저장했습니다.' : '',
    kind === 'ticket' && updates.contractId !== old.contractId ? '연결 계약을 변경했습니다.' : '',
    kind === 'ticket' && updates.due !== old.due ? `응답 기한을 ${old.due}에서 ${updates.due}(으)로 변경했습니다.` : '',
  ].filter(Boolean).join(' · ') || '기록 정보를 수정했습니다.';
  // Abort the entire batch on a stale account version before touching any contact rows.
  const versionClause = contacts.length ? 'version = CASE WHEN version = ? THEN version + 1 END WHERE id = ?'
    : 'version = version + 1 WHERE id = ? AND version = ?';
  const versionParams = contacts.length ? [version, id] : [id, version];
  const [result] = await db.batch([
    statement(db, `UPDATE ${entities[kind].table} SET ${Object.keys(updates).map(key => `${key} = ?`).join(', ')}, ${versionClause}`, [...Object.values(updates), ...versionParams]),
    logEntry(db, user, resulting, kind, statusChanged ? '상태 변경' : '수정', message, stamp, true),
    ...contacts,
    ...(kind === 'lead' && (updates.owner !== old.owner || updates.followUp !== old.followUp) ? syncIntakeFollowup(db, user, resulting, version + 1, stamp) : []),
  ]);
  if (result.meta.changes !== 1) fail(409, '다른 사용자가 먼저 변경했습니다. 최신 기록을 다시 열어 주세요.');
  return id;
}

async function convertLead(db, user, id, version, values) {
  const lead = await record(db, 'lead', id);
  checkEditor(user, lead);
  requireVersion(lead, version);
  if (lead.dealId) fail(409, '이미 영업 기회로 전환된 리드입니다.');
  if (await statement(db,'SELECT id FROM field_visits WHERE leadId=?',[id]).first()) fail(409,'샘플 상담에서 채택 견적을 작성해 주세요.');
  const stamp = time();
  const owner = await ownerFor(db, user, values.owner);
  const nameKey = keyFor(lead.company);
  const existing = await statement(db, 'SELECT * FROM accounts WHERE nameKey = ?', [nameKey]).first();
  const accountId = existing?.id || idFor('A');
  const info = fieldsFor('deal', { ...values, accountId }, null, stamp);
  const deal = { ...info, id: idFor('D'), owner, stage: '상담', createdAt: stamp };
  const statements = [];
  if (!existing) {
    statements.push(insert(db, 'accounts', { id: accountId, name: lead.company, nameKey, industry: '', contact: lead.name, email: lead.email, owner, createdAt: stamp }));
  } else {
    const key = keyFor(lead.email || lead.name);
    if (key !== keyFor(existing.email || existing.contact)) {
      statements.push(statement(db, 'INSERT OR IGNORE INTO contacts (accountId, contactKey, name, email) VALUES (?, ?, ?, ?)', [accountId, key, lead.name, lead.email]));
    }
  }
  statements.push(insert(db, 'deals', deal),
    // The NOT NULL version condition aborts the entire batch if the lead changed after verification.
    statement(db, `UPDATE leads SET accountId = ?, dealId = ?, status = '전환 완료', version = CASE WHEN version = ? AND dealId IS NULL THEN version + 1 ELSE NULL END WHERE id = ?`, [accountId, deal.id, version, id]),
    statement(db, 'UPDATE activities SET accountId = ? WHERE recordId = ?', [accountId, id]),
    statement(db, "UPDATE followups SET accountId = ? WHERE targetKind = 'lead' AND targetId = ?", [accountId, id]),
    logEntry(db, user, deal, 'deal', '리드 전환', `${lead.name} 리드를 영업 기회로 전환했습니다.`, stamp),
  );
  if (values.completeFirstContact === 'yes') {
    const where = "(originKey = ? OR originKey = 'manual:'||id) AND targetKind = 'lead' AND targetId = ? AND status = '대기'";
    const params = [`intake:${id}`, id];
    statements.push(
      followupHistoryEntry(db, user, stamp, where, params, { status: '완료' }),
      statement(db, `UPDATE followups SET status = '완료', completedAt = ?, version = version + 1 WHERE ${where}`, [stamp, ...params]),
      logEntry(db, user, { ...lead, accountId }, 'lead', '후속 업무', '영업 기회 전환과 함께 첫 연락을 완료했습니다.', stamp, true),
    );
  }
  await db.batch(statements);
  return deal.id;
}

function activityTime(values, stamp, earliest='') {
  const at = calendarDate(values,'occurredAt','실제 활동 시각',false,true);
  if (!at) return stamp;
  if (at>stamp.slice(0,16) || (earliest && at.slice(0,10)<earliest)) fail(422,'실제 활동 시각과 상담 시작일을 확인해 주세요. 미래 시각은 입력할 수 없습니다.');
  return at+':00';
}

async function activity(db, user, kind, id, values) {
  const row = await record(db, kind, id);
  checkEditor(user, row);
  if (kind==='lead' && (row.dealId || await statement(db,'SELECT id FROM field_visits WHERE leadId=?',[id]).first())) {
    fail(409,'리드가 전환되었습니다. 상세 화면을 다시 열어 연결된 상담이나 거래에 기록해 주세요.');
  }
  const type = choice(values, 'type', '활동 유형', activityTypes);
  const text = field(values, 'text', '활동 내용', 1000, true);
  const stamp = time();
  await insert(db,'activities',{id:idFor('E'),accountId:kind==='account'?row.id:row.accountId||null,
    recordId:id,type,text,owner:user.id,date:stamp,occurredAt:activityTime(values,stamp)}).run();
  return row.id;
}

async function readRequest(request, origin, checkOrigin = true, limit = maxBodyBytes) {
  if ((checkOrigin && request.headers.get('Origin') !== origin) || !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) fail(403, '허용된 요청 형식을 확인해 주세요.');
  if (Number(request.headers.get('Content-Length') || 0) > limit) fail(413, '입력 내용이 너무 깁니다.');
  const reader = request.body?.getReader();
  if (!reader) fail(400, '입력값을 확인해 주세요.');
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) { await reader.cancel(); fail(413, '입력 내용이 너무 깁니다.'); }
    body += decoder.decode(value, { stream: true });
  }
  let payload;
  try { payload = JSON.parse(body + decoder.decode()); } catch { fail(400, '입력값을 확인해 주세요.'); }
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') fail(400, '입력값을 확인해 주세요.');
  return payload;
}

async function api(request, url, env, context) {
  const db = env.DB;
  const auth = await emailAuthenticationApi(request, url, env, context);
  if (auth) return auth;
  const enrollment = await enrollmentAdminApi(request, url, env);
  if (enrollment) return enrollment;
  const staff = await staffAccessApi(request, url, env);
  if (staff) return staff;
  const admin = await administrationApi(request, url, env);
  if (admin) return admin;
  const meetings = await weeklyMeetingsApi(request, url, env);
  if (meetings) return meetings;
  const workflow = await lifecycleApi(request, url, env);
  if (workflow) return workflow;
  const fieldResult = await fieldSalesApi(request, url, env);
  if (fieldResult) return fieldResult;
  const operation = await operationsApi(request, url, env);
  if (operation) return operation;
  const { user } = await authenticatedActor(request, env);
  if (['/api/quick-templates', '/api/quick-entries'].includes(url.pathname)) return quickApi(request,url,db,user);
  if (url.pathname === '/api/attachments' || url.pathname.startsWith('/api/attachments/')) return attachmentApi(request,url,db,user);
  if (request.method === 'GET' && url.pathname === '/api/workspace') return json(await dataSnapshot(db, user, env));
  if (request.method === 'GET' && url.pathname === '/api/export') {
    if (user.role !== 'admin') fail(403, '관리자만 데이터를 내보낼 수 있습니다.');
    const snapshot = await dataSnapshot(db, user, env);
    await adminEvent(db, user, '업무 데이터 내보내기', 'JSON').run();
    return json(snapshot, 200, { 'Content-Disposition': `attachment; filename="salesinfo-${time().slice(0, 10)}.json"` });
  }
  if (request.method !== 'POST' || url.pathname !== '/api/records') fail(404, '요청 주소를 확인해 주세요.');
  const { action, kind, values, id, version } = await readRequest(request, url.origin);
  if (!Object.hasOwn(entities, kind) || !values || Array.isArray(values) || typeof values !== 'object') fail(400, '입력값을 확인해 주세요.');
  let changed;
  try {
    switch (action) {
      case 'create': changed = await createRecord(db, user, kind, values); break;
      case 'update': changed = await updateRecord(db, user, kind, values, id, version); break;
      case 'convert':
        if (kind !== 'lead') fail(400, '리드만 전환할 수 있습니다.');
        changed = await convertLead(db, user, id, version, values); break;
      case 'activity': changed = await activity(db, user, kind, id, values); break;
      default: fail(400, '처리할 작업을 확인해 주세요.');
    }
  } catch (error) {
    if (/UNIQUE constraint failed: accounts\.nameKey/i.test(error.message)) fail(409, '같은 이름의 고객사가 이미 있습니다. 최신 목록을 확인해 주세요.');
    if (/UNIQUE constraint failed: contacts\.accountId, contacts\.contactKey/i.test(error.message)) fail(422, '같은 이메일 또는 이름의 추가 연락처가 이미 등록되어 있습니다.');
    if (/NOT NULL constraint failed: accounts\.version/i.test(error.message)) fail(409, '고객사가 먼저 변경되었습니다. 최신 기록을 다시 열어 주세요.');
    if (/NOT NULL constraint failed: leads\.version/i.test(error.message)) fail(409, '리드가 먼저 변경되었습니다. 최신 기록을 다시 열어 주세요.');
    throw error;
  }
  return json({ id: changed }, action === 'create' || action === 'convert' ? 201 : 200);
}

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(request, url, env, context);
      if (request.method === 'GET' && /^\/quotes\/Q-[A-F0-9]{32}\/(print|pdf)$/.test(url.pathname)) {
        await authenticatedActor(request, env);
        const [, , id, format] = url.pathname.split('/');
        if (format === 'pdf') return await quotePdfResponse(env.DB, env, id, url.searchParams.get('delivery'));
        return await quotePrint(env.DB, id);
      }
      if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: baseHeaders });
      const asset = staticAssets.get(url.pathname === '/index.html' ? '/' : url.pathname);
      if (!asset) return new Response(null, { status: 404, headers: baseHeaders });
      let body = asset.body;
      const embedKey = env.SALESINFO_GOOGLE_MAPS_EMBED_KEY;
      if (asset.type.startsWith('text/html') && embedKey && /^[A-Za-z0-9_-]+$/.test(embedKey)) {
        body = body.replace('name="google-maps-embed-key" content=""', `name="google-maps-embed-key" content="${embedKey}"`);
      }
      return new Response(request.method === 'HEAD' ? null : body, { headers: { ...baseHeaders, 'Content-Type': asset.type } });
    } catch (error) {
      if (/duplicate_meeting_action|NOT NULL constraint failed: weekly_meeting_actions\.separateFrom/i.test(error.message)) return json({error:'업무명·담당자·기한이 같은 대기 업무가 있거나 비교한 업무가 변경되었습니다. 기존 회의 업무를 확인해 주세요.'},409);
      if (/duplicate_pending_schedule|NOT NULL constraint failed: followups\.id/i.test(error.message)) return json({error:'동일 고객에 업무명·기한·담당자가 같은 대기 업무가 있습니다. 기존 업무를 확인해 주세요.'},409);
      if (/NOT NULL constraint failed: (deals|quotes)\.version|UNIQUE constraint failed: (quotes\.previousId|field_orders\.)/i.test(error.message))
        return json({error:'거래 또는 견적이 변경됐습니다. 최신 기록을 다시 열어 주세요.'},409);
      if (error instanceof ApiError) return json({ error: error.message }, error.status);
      if (/NOT NULL constraint failed: (field_visits|followups)\.version|UNIQUE constraint failed: followups\.visitId/i.test(error.message)) return json({error:'상담이나 연결 업무가 먼저 변경되었습니다. 최신 기록을 다시 열어 주세요.'},409);
      console.error('salesINFO API failure', error.name);
      return json({ error: '요청을 처리하지 못했습니다. 다시 시도해 주세요.' }, 500);
    }
  },
};
