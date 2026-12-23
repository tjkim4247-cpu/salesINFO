export const backupFormat = 'salesinfo-portable-v30';
export const legacyBackupTables = ['members', 'accounts', 'contacts', 'deals', 'quotes', 'quote_events', 'contracts', 'leads', 'tickets', 'activities', 'ticket_alerts', 'web_submissions', 'inquiry_routes', 'followups', 'admin_events'];
export const meetingBackupTables = [...legacyBackupTables, 'weekly_meeting_minutes', 'weekly_meeting_actions'];
export const archiveBackupTables = [...meetingBackupTables, 'weekly_meeting_archives'];
export const staffBackupTables = [...archiveBackupTables, 'staff_access'];
export const signupBackupTables = [...staffBackupTables, 'signup_domains', 'signup_applications'];
export const meetingRecordsBackupTables = [...signupBackupTables, 'weekly_meeting_records'];
export const meetingArchiveActionsBackupTables = [...meetingRecordsBackupTables, 'weekly_meeting_archive_actions'];
export const followupHistoryBackupTables = [...meetingArchiveActionsBackupTables, 'followup_history'];
export const contactTextBackupTables = [...followupHistoryBackupTables, 'meeting_followup_history'];
export const quoteRecipientBackupTables = ['contact_duties', ...contactTextBackupTables];
export const quoteDeliveryBackupTables = [...quoteRecipientBackupTables, 'quote_deliveries'];
export const quoteTemplateBackupTables = [...quoteDeliveryBackupTables, 'quote_email_templates'];
export const catalogBackupTables = [...quoteTemplateBackupTables, 'catalog_items'];
export const catalogHistoryBackupTables = [...catalogBackupTables, 'catalog_item_history'];
export const positionBackupTables = ['contact_positions', ...catalogHistoryBackupTables];
export const catalogClassificationBackupTables = ['catalog_categories', 'catalog_units', ...positionBackupTables];
export const sharedQuoteTemplateBackupTables = [...catalogClassificationBackupTables, 'shared_quote_email_templates'];
export const addressBackupTables = [...sharedQuoteTemplateBackupTables, 'shared_quote_email_default'];
export const fieldBackupTables = [...addressBackupTables, 'pack_parts', 'field_visits', 'field_samples', 'field_orders'];
export const packLifecycleBackupTables = [...fieldBackupTables,'pack_design_events','pack_reorders','pack_contacts'];
export const ecoBackupTables = [...packLifecycleBackupTables,'eco_sample_requests'];
export const deliveryBackupTables = [...ecoBackupTables,'record_attachments','attachment_chunks'];
export const backupTables = [...deliveryBackupTables, 'quick_templates', 'quick_entries'];

const csvLimit = 100;
const csvRequestLimit = 384000;
const importSchemas = {
  account: { table: 'accounts', name: '고객사', required: ['name', 'contact'], headers: { 회사명: 'name', 대표연락처: 'contact', 이메일: 'email', 업종: 'industry' } },
  lead: { table: 'leads', name: '리드', required: ['company', 'name'], headers: { 회사명: 'company', 이름: 'name', 이메일: 'email', 다음연락일: 'followUp', 문의내용: 'note', 연락처:'phone', 포장용도:'application', 관심모델:'modelInterest', 월사용량:'monthlyQty', 공급희망일:'launchOn' } },
};

function adminEvent(db, user, action, detail, expectedChanges = 0) {
  if (expectedChanges) return statement(db, `INSERT INTO admin_events (id, actor, action, detail, date)
    SELECT ?, ?, ?, ?, ? WHERE changes() = ?`, [idFor('AE'), user.id, action, detail, time(), Number(expectedChanges)]);
  return insert(db, 'admin_events', { id: idFor('AE'), actor: user.id, action, detail, date: time() });
}

function csvRecords(value) {
  if (typeof value !== 'string' || !value.trim()) fail(422, 'CSV 파일을 선택해 주세요.');
  const input = value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let closedQuote = false;
  let line = 1;
  let startLine = 1;
  const fieldEnd = () => { row.push(cell); cell = ''; closedQuote = false; };
  const rowEnd = () => {
    fieldEnd();
    if (row.some(item => item.trim())) rows.push({ line: startLine, row });
    row = [];
    startLine = line + 1;
    if (rows.length > csvLimit + 1) fail(422, `한 번에 최대 ${csvLimit}개 행을 가져올 수 있습니다.`);
  };
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') { cell += '"'; index++; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else cell += char;
    } else if (char === ',') fieldEnd();
    else if (char === '\n') rowEnd();
    else if (char === '"' && !cell && !closedQuote) quoted = true;
    else {
      if (closedQuote || char === '"') fail(422, `${line}행의 큰따옴표를 확인해 주세요.`);
      cell += char;
    }
    if (char === '\n') line++;
  }
  if (quoted) fail(422, `${startLine}행의 닫는 큰따옴표를 확인해 주세요.`);
  if (cell || row.length || closedQuote) rowEnd();
  if (rows.length < 2) fail(422, '헤더 아래에 가져올 행을 입력해 주세요.');
  return rows;
}

function importColumns(schema, header) {
  const accepted = new Set(Object.values(schema.headers));
  const keys = header.map(name => {
    const clean = name.trim();
    return Object.hasOwn(schema.headers, clean) ? schema.headers[clean] : accepted.has(clean) ? clean : '';
  });
  if (keys.some(key => !key) || new Set(keys).size !== keys.length || schema.required.some(key => !keys.includes(key))) {
    fail(422, `CSV 헤더를 확인해 주세요. 사용 가능한 열: ${Object.keys(schema.headers).join(', ')}`);
  }
  return keys;
}

function leadDuplicateKey(item) {
  return JSON.stringify([keyFor(item.company), keyFor(item.email || item.name)]);
}

async function planImport(db, kind, csv) {
  const schema = Object.hasOwn(importSchemas, kind) ? importSchemas[kind] : null;
  if (!schema) fail(422, '가져올 기록 유형을 선택해 주세요.');
  const [header, ...records] = csvRecords(csv);
  const keys = importColumns(schema, header.row);
  const query = kind === 'account' ? 'SELECT nameKey FROM accounts' : 'SELECT company, name, email FROM leads';
  const { results } = await db.prepare(query).run();
  const existing = new Set(results.map(row => kind === 'account' ? row.nameKey : leadDuplicateKey(row)));
  const seen = new Set();
  const rows = [];
  const candidates = [];
  for (const source of records) {
    const row = { line: source.line, label: '' };
    try {
      if (source.row.length !== keys.length) fail(422, '헤더와 열 개수가 다릅니다.');
      const values = Object.fromEntries(keys.map((key, index) => [key, source.row[index]]));
      const fields = fieldsFor(kind, { ...values, source: 'CSV 가져오기' }, null, '');
      row.label = fields.company ? `${fields.company} · ${fields.name}` : fields.name;
      const key = kind === 'account' ? fields.nameKey : leadDuplicateKey(fields);
      if (existing.has(key)) Object.assign(row, { status: '중복', message: '기존 기록이 있습니다.' });
      else if (seen.has(key)) Object.assign(row, { status: '중복', message: '같은 파일에 동일한 기록이 있습니다.' });
      else {
        seen.add(key);
        Object.assign(row, { status: '추가', message: '' });
        candidates.push({ key, fields });
      }
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      Object.assign(row, { status: '오류', message: error.message });
    }
    rows.push(row);
  }
  const preview = { rows, total: rows.length, eligible: candidates.length, duplicates: rows.filter(row => row.status === '중복').length, errors: rows.filter(row => row.status === '오류').length };
  return { schema, candidates, preview };
}

async function applyCsvImport(db, user, kind, csv) {
  const { schema, candidates, preview } = await planImport(db, kind, csv);
  if (preview.errors) fail(422, '미리보기의 오류 행을 수정한 뒤 다시 가져와 주세요.');
  if (!candidates.length) return { created: 0, duplicates: preview.duplicates };
  const stamp = time();
  const plan = await Promise.all(candidates.map(async candidate => {
    const id = idFor(entities[kind].prefix);
    const fields = kind === 'lead' ? { ...candidate.fields, date: stamp, importKey: await digest(candidate.key) } : { ...candidate.fields, createdAt: stamp };
    const row = { ...fields, id, owner: user.id };
    const keys = Object.keys(row);
    const conflict = kind === 'account' ? 'nameKey' : 'importKey';
    return { id, write: statement(db, `INSERT INTO ${schema.table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')}) ON CONFLICT(${conflict}) DO NOTHING`, Object.values(row)) };
  }));
  const results = await db.batch([
    ...plan.map(item => item.write),
    statement(db, `INSERT INTO admin_events (id, actor, action, detail, date)
      SELECT ?, ?, 'CSV 가져오기', ? || ' ' || COUNT(*) || '건 추가 · ' || (CAST(? AS INTEGER) - COUNT(*)) || '건 중복', ?
      FROM ${schema.table} WHERE id IN (SELECT value FROM json_each(?))`, [idFor('AE'), user.id, schema.name, preview.total, stamp, JSON.stringify(plan.map(item => item.id))]),
  ]);
  const created = results.slice(0, plan.length).reduce((sum, result) => sum + result.meta.changes, 0);
  return { created, duplicates: preview.total - created };
}

async function makePortableBackup(db) {
  const captured = await db.batch(backupTables.map(table => db.prepare(`SELECT * FROM ${table}`)));
  const tables = Object.fromEntries(backupTables.map((table, index) => [table, captured[index].results]));
  return { format: backupFormat, createdAt: time(), sha256: await digest(JSON.stringify(tables)), tables };
}

const referenceMasters = {
  '/api/admin/contact-duties': { table: 'contact_duties', prefix: 'CD', label: '담당 업무', nameLabel: '담당 업무명', limit: 120 },
  '/api/admin/contact-positions': { table: 'contact_positions', prefix: 'CP', label: '직책', nameLabel: '직책명', limit: 80 },
  '/api/admin/catalog-categories': { table: 'catalog_categories', prefix: 'CG', label: '품목 분류', nameLabel: '분류명', limit: 60 },
  '/api/admin/catalog-units': { table: 'catalog_units', prefix: 'CU', label: '판매 단위', nameLabel: '단위명', limit: 20 },
};

async function saveReferenceMaster(db, user, values, { table, prefix, label, nameLabel, limit }) {
  const name = catalogShortText(values, 'name', nameLabel, limit, true);
  try {
    if (values.id === undefined) {
      const id = idFor(prefix);
      await db.batch([insert(db, table, { id, name }), adminEvent(db, user, `${label} 등록`, name)]);
      return json({ id }, 201);
    }
    const id = field(values, 'id', label, 35, true);
    const item = await statement(db, `SELECT name, active, version FROM ${table} WHERE id = ?`, [id]).first();
    if (!item) fail(404, `등록된 ${label} 항목을 찾을 수 없습니다.`);
    requireVersion(item, values.version);
    if (typeof values.active !== 'boolean') fail(422, `${label} 사용 상태를 확인해 주세요.`);
    const active = Number(values.active);
    if (item.name === name && item.active === active) return json({ id });
    const [updated] = await db.batch([
      statement(db, `UPDATE ${table} SET name = ?, active = ?, version = version + 1 WHERE id = ? AND version = ?`, [name, active, id, item.version]),
      adminEvent(db, user, `${label} 변경`, `${name} · ${active ? '사용 중' : '사용 중지'}`, true),
    ]);
    if (updated.meta.changes !== 1) fail(409, '다른 사용자가 먼저 변경했습니다. 최신 항목을 다시 열어 주세요.');
    return json({ id });
  } catch (error) {
    if (error.message.includes(`UNIQUE constraint failed: ${table}.name`)) fail(422, `같은 이름의 ${label} 항목이 이미 등록되어 있습니다.`);
    throw error;
  }
}

async function saveSharedQuoteEmailTemplate(db, user, values) {
  const { name, nameKey, subject, message } = quoteEmailTemplateValues(values);
  const stamp = time();
  try {
    if (values.id === undefined) {
      const id = idFor('QG');
      await db.batch([
        insert(db, 'shared_quote_email_templates', { id, name, nameKey, subject, message, updatedAt: stamp }),
        adminEvent(db, user, '견적 이메일 템플릿 등록', name),
      ]);
      return json({ id }, 201);
    }
    const id = field(values, 'id', '템플릿 식별자', 35, true);
    const current = await statement(db, 'SELECT name, subject, message, active, version FROM shared_quote_email_templates WHERE id = ?', [id]).first();
    if (!current) fail(404, '견적 이메일 템플릿을 찾을 수 없습니다.');
    requireVersion(current, values.version);
    if (typeof values.active !== 'boolean') fail(422, '템플릿 사용 상태를 확인해 주세요.');
    const active = Number(values.active);
    if (current.name === name && current.subject === subject && current.message === message && current.active === active) return json({ id });
    const [saved] = await db.batch([
      statement(db, `UPDATE shared_quote_email_templates SET name = ?, nameKey = ?, subject = ?, message = ?, active = ?,
        updatedAt = ?, version = version + 1 WHERE id = ? AND version = ?`, [name, nameKey, subject, message, active, stamp, id, current.version]),
      adminEvent(db, user, '견적 이메일 템플릿 변경', `${name} · ${active ? '사용 중' : '사용 중지'}`, 1),
      statement(db, 'DELETE FROM shared_quote_email_default WHERE templateId = ? AND ? = 0 AND changes() = 1', [id, active]),
    ]);
    if (saved.meta.changes !== 1) fail(409, '다른 사용자가 먼저 변경했습니다. 최신 기록을 다시 열어 주세요.');
    return json({ id });
  } catch (error) {
    if (error.message.includes('UNIQUE constraint failed: shared_quote_email_templates.nameKey')) {
      fail(409, '같은 이름의 공용 이메일 템플릿이 이미 있습니다.');
    }
    throw error;
  }
}

async function saveDefaultQuoteEmailTemplate(db, user, values) {
  const id = field(values, 'id', '템플릿 식별자', 35, true);
  if (typeof values.enabled !== 'boolean') fail(422, '기본 템플릿 사용 여부를 확인해 주세요.');
  const template = await statement(db, 'SELECT name, active FROM shared_quote_email_templates WHERE id = ?', [id]).first();
  if (!template) fail(404, '견적 이메일 템플릿을 찾을 수 없습니다.');
  if (values.enabled && !template.active) fail(422, '사용 중인 공용 템플릿을 기본으로 지정해 주세요.');
  const change = values.enabled ? statement(db, `INSERT INTO shared_quote_email_default (id, templateId)
    SELECT 1, id FROM shared_quote_email_templates WHERE id = ? AND active = 1
    ON CONFLICT(id) DO UPDATE SET templateId = excluded.templateId`, [id])
    : statement(db, 'DELETE FROM shared_quote_email_default WHERE id = 1 AND templateId = ?', [id]);
  const [saved] = await db.batch([
    change,
    adminEvent(db, user, values.enabled ? '기본 견적 이메일 템플릿 지정' : '기본 견적 이메일 템플릿 해제', template.name, 1),
  ]);
  if (values.enabled && saved.meta.changes !== 1) fail(409, '템플릿 사용 상태가 변경되었습니다. 목록을 다시 확인해 주세요.');
  return json({ id });
}

function catalogShortText(values, key, label, max, required = false) {
  const text = field(values, key, label, max, required);
  if (/[\x00-\x1f\x7f\u2028\u2029]/.test(text)) fail(422, `${label}은(는) 한 줄로 입력해 주세요.`);
  return text;
}

const catalogFieldRules = {
  code: values => catalogShortText(values, 'code', '품목 코드', 40, true),
  name: values => catalogShortText(values, 'name', '품목명', 80, true),
  unitPrice: values => integer(values, 'unitPrice', '기본 판매 단가', 0, 100000000),
  description: values => field(values, 'description', '품목 설명', 500),
};

const catalogAssignments = [
  { ...referenceMasters['/api/admin/catalog-categories'], key: 'category', idKey: 'categoryId', required: false },
  { ...referenceMasters['/api/admin/catalog-units'], key: 'unit', idKey: 'unitId', required: true },
];

function catalogNameKey(name) {
  return name.replace(/[A-Z]/g, letter => letter.toLowerCase());
}

async function catalogReferences(db) {
  const lists = await db.batch(catalogAssignments.map(({ table }) => db.prepare(`SELECT id, name, active FROM ${table}`)));
  return catalogAssignments.map((assignment, index) => {
    const rows = lists[index].results;
    return { ...assignment, byId: new Map(rows.map(row => [row.id, row])),
      byName: new Map(rows.map(row => [catalogNameKey(row.name), row])) };
  });
}

function checkedCatalogFields(values, references, current) {
  const fields = {};
  const errors = [];
  const checks = Object.entries(catalogFieldRules).map(([key, check]) => () => { fields[key] = check(values); });
  for (const { key, idKey, label, limit, required, byId, byName } of references) {
    checks.push(() => {
      const usesId = Object.hasOwn(values, idKey);
      const value = usesId ? field(values, idKey, label, 35, required) : catalogShortText(values, key, label, limit, required);
      const selected = usesId ? byId.get(value) : byName.get(catalogNameKey(value));
      if (value && (!selected || (!selected.active && selected.id !== current?.[idKey]))) {
        fail(422, `사용 중인 ${label} 마스터 항목을 확인해 주세요.`);
      }
      fields[key] = selected?.name ?? '';
      fields[idKey] = selected?.id ?? null;
    });
  }
  for (const check of checks) {
    try { check(); }
    catch (error) {
      if (!(error instanceof ApiError) || error.status !== 422) throw error;
      errors.push(error.message);
    }
  }
  if (fields.code) fields.codeKey = keyFor(fields.code);
  return { fields, errors };
}

function catalogItemsInsert(db, entries, stamp) {
  const columns = ['id', 'code', 'codeKey', 'name', 'category', 'unit', 'unitPrice', 'description', 'categoryId', 'unitId'];
  const assignmentsActive = catalogAssignments.map(({ idKey, table }) =>
    `(p.${idKey} IS NULL OR EXISTS (SELECT 1 FROM ${table} WHERE id = p.${idKey} AND active = 1))`).join(' AND ');
  return statement(db, `WITH proposed AS MATERIALIZED (
    SELECT ${columns.map(key => `json_extract(value, '$.${key}') AS ${key}`).join(', ')} FROM json_each(?)
  ), eligible AS MATERIALIZED (SELECT p.* FROM proposed p WHERE ${assignmentsActive})
  INSERT INTO catalog_items (${columns.join(', ')}, createdAt, updatedAt)
  SELECT ${columns.join(', ')}, ?, ? FROM eligible WHERE (SELECT COUNT(*) FROM eligible) = ?`,
  [JSON.stringify(entries), stamp, stamp, entries.length]);
}

function catalogCodeConflict(error) {
  return /UNIQUE constraint failed: catalog_items\.codeKey/i.test(error.message);
}

function requireCatalogExcelRow(row, prior, firstLine) {
  if (!row || typeof row !== 'object' || Array.isArray(row) || !Number.isInteger(row.line) || row.line < firstLine || row.line > 1048576
      || (prior && row.line <= prior.line)) fail(422, '엑셀 행 정보를 확인해 주세요.');
}

const catalogChangeSet = `WITH proposed AS MATERIALIZED (
  SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.version') AS version,
    json_extract(value, '$.unitPrice') AS unitPrice, json_extract(value, '$.active') AS active FROM json_each(?)
), eligible AS MATERIALIZED (
  SELECT COUNT(*) AS total FROM proposed JOIN catalog_items AS current ON current.id = proposed.id AND current.version = proposed.version
)`;

function catalogHistoryInsert(db, user, stamp, source, proposed, count) {
  return statement(db, `${catalogChangeSet}
    INSERT INTO catalog_item_history (itemId, version, actorId, actorName, changedAt, source, unitPriceBefore, unitPriceAfter, activeBefore, activeAfter)
    SELECT item.id, item.version + 1, ?, ?, ?, ?, item.unitPrice, proposed.unitPrice, item.active, proposed.active
    FROM proposed JOIN catalog_items AS item ON item.id = proposed.id AND item.version = proposed.version
    CROSS JOIN eligible WHERE eligible.total = ? AND (item.unitPrice <> proposed.unitPrice OR item.active <> proposed.active)`,
  [proposed, user.id, user.name, stamp, source, count]);
}

async function catalogItemHistory(db, id) {
  if (!id || !/^CI-[A-F0-9]{32}$/.test(id)) fail(404, '등록된 품목을 찾을 수 없습니다.');
  const [item, history] = await db.batch([
    statement(db, 'SELECT code, name FROM catalog_items WHERE id = ?', [id]),
    statement(db, `SELECT version, actorId, actorName, changedAt, source, unitPriceBefore, unitPriceAfter, activeBefore, activeAfter
      FROM catalog_item_history WHERE itemId = ? ORDER BY version DESC`, [id]),
  ]);
  if (!item.results.length) fail(404, '등록된 품목을 찾을 수 없습니다.');
  return json({ item: item.results[0], history: history.results });
}

async function catalogItemForEdit(db, values) {
  const id = field(values, 'id', '품목 식별자', 35, true);
  const current = await statement(db, 'SELECT id, code, name, unitPrice, active, version, categoryId, unitId FROM catalog_items WHERE id = ?', [id]).first();
  if (!current) fail(404, '등록된 품목을 찾을 수 없습니다.');
  requireVersion(current, values.version);
  return current;
}

async function updateCatalogItem(db, user, current, updates, action, detail) {
  const { id, version } = current;
  const stamp = time();
  const newAssignments = catalogAssignments.filter(({ idKey }) => updates[idKey] && updates[idKey] !== current[idKey]);
  const activeChecks = newAssignments.map(({ table }) => ` AND EXISTS (SELECT 1 FROM ${table} WHERE id = ? AND active = 1)`).join('');
  const updatesBatch = [statement(db, `UPDATE catalog_items SET ${Object.keys(updates).map(key => `${key} = ?`).join(', ')},
    updatedAt = ?, version = version + 1 WHERE id = ? AND version = ?${activeChecks}`,
  [...Object.values(updates), stamp, id, version, ...newAssignments.map(({ idKey }) => updates[idKey])])];
  const unitPrice = updates.unitPrice ?? current.unitPrice;
  const active = updates.active ?? current.active;
  if (unitPrice !== current.unitPrice || active !== current.active) {
    updatesBatch.push(statement(db, `INSERT INTO catalog_item_history
      (itemId, version, actorId, actorName, changedAt, source, unitPriceBefore, unitPriceAfter, activeBefore, activeAfter)
      SELECT ?, ?, ?, ?, ?, 'manual', ?, ?, ?, ? WHERE changes() = 1`,
    [id, version + 1, user.id, user.name, stamp, current.unitPrice, unitPrice, current.active, active]));
  }
  updatesBatch.push(adminEvent(db, user, action, detail, 1));
  const [updated] = await db.batch(updatesBatch);
  if (updated.meta.changes !== 1) fail(409, '품목 또는 기준정보가 변경되었습니다. 최신 정보를 확인해 주세요.');
  return json({ id });
}

async function saveCatalogPrice(db, user, values) {
  const item = await catalogItemForEdit(db, values);
  const unitPrice = catalogFieldRules.unitPrice(values);
  if (unitPrice === item.unitPrice) return json({ id: item.id });
  return updateCatalogItem(db, user, item, { unitPrice }, '품목 단가 변경', `${item.code} · ${item.name}`);
}

async function saveCatalogItem(db, user, values) {
  const current = values.id === undefined ? null : await catalogItemForEdit(db, values);
  const { fields, errors } = checkedCatalogFields(values, await catalogReferences(db), current);
  if (errors.length) fail(422, errors[0]);
  const { code, name } = fields;
  try {
    if (!current) {
      const id = idFor('CI');
      const [saved] = await db.batch([
        catalogItemsInsert(db, [{ id, ...fields }], time()),
        adminEvent(db, user, '품목 등록', `${code} · ${name}`, 1),
      ]);
      if (saved.meta.changes !== 1) fail(409, '기준정보가 변경되었습니다. 최신 정보를 확인해 주세요.');
      return json({ id }, 201);
    }
    if (typeof values.active !== 'boolean') fail(422, '품목 사용 상태를 확인해 주세요.');
    const active = Number(values.active);
    return await updateCatalogItem(db, user, current, { ...fields, active }, '품목 변경', `${code} · ${name} · ${active ? '사용 중' : '사용 중지'}`);
  } catch (error) {
    if (catalogCodeConflict(error)) fail(422, '같은 품목 코드가 이미 등록되어 있습니다.');
    throw error;
  }
}

async function catalogImport(db, user, { mode, rows }) {
  if (!['preview', 'apply'].includes(mode)) fail(422, '미리보기 또는 일괄 등록을 선택해 주세요.');
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) fail(422, '등록할 품목을 1~100개 입력해 주세요.');
  const byCode = new Map();
  const references = await catalogReferences(db);
  const reviewed = rows.map((row, index) => {
    requireCatalogExcelRow(row, rows[index - 1], 6);
    const { fields, errors } = checkedCatalogFields(row, references);
    if (fields.codeKey) {
      const lines = byCode.get(fields.codeKey) || [];
      lines.push(row.line);
      byCode.set(fields.codeKey, lines);
    }
    return { row, fields, errors };
  });
  const keys = Array.from(byCode.keys());
  const existing = new Set();
  if (keys.length) {
    const result = await statement(db, `SELECT codeKey FROM catalog_items WHERE codeKey IN (${keys.map(() => '?').join(', ')})`, keys).run();
    for (const item of result.results) existing.add(item.codeKey);
  }
  const preview = { eligible: 0, duplicates: 0, errors: 0, rows: [] };
  for (const { row, fields, errors } of reviewed) {
    const notes = [...errors];
    const lines = byCode.get(fields.codeKey);
    const fileDuplicate = lines && lines.length > 1;
    const existingDuplicate = existing.has(fields.codeKey);
    if (fileDuplicate) notes.push(`파일 내 코드 중복 (${lines.join(', ')}행)`);
    if (existingDuplicate) notes.push('품목 마스터에 이미 등록된 코드입니다.');
    const duplicate = fileDuplicate || existingDuplicate;
    if (errors.length) preview.errors += 1;
    if (duplicate) preview.duplicates += 1;
    if (!notes.length) preview.eligible += 1;
    preview.rows.push({ line: row.line, code: fields.code || (typeof row.code === 'string' ? row.code.slice(0, 40) : ''),
      name: fields.name || (typeof row.name === 'string' ? row.name.slice(0, 80) : ''), unit: fields.unit || '', unitPrice: fields.unitPrice ?? null,
      status: errors.length ? '오류' : duplicate ? '중복' : '등록 가능', notes });
  }
  if (mode === 'preview') return json(preview);
  if (preview.eligible !== rows.length) fail(409, '중복 코드 또는 오류가 있습니다. 파일을 다시 미리보기해 주세요.');
  const stamp = time();
  const entries = reviewed.map(({ fields }) => ({ id: idFor('CI'), ...fields }));
  try {
    const [saved] = await db.batch([
      catalogItemsInsert(db, entries, stamp),
      adminEvent(db, user, '품목 엑셀 일괄 등록', `${rows.length}건 등록`, rows.length),
    ]);
    if (saved.meta.changes !== rows.length) fail(409, '기준정보가 변경되었습니다. 파일을 다시 미리보기해 주세요.');
  } catch (error) {
    if (catalogCodeConflict(error)) fail(409, '먼저 등록된 품목 코드가 있습니다. 파일을 다시 미리보기해 주세요.');
    throw error;
  }
  return json({ created: rows.length }, 201);
}

async function catalogExport(db) {
  const { results: items } = await db.prepare(`SELECT i.id, i.code, i.name, COALESCE(c.name, i.category) AS category,
    COALESCE(u.name, i.unit) AS unit, i.unitPrice, i.active, i.description, i.version FROM catalog_items i
    LEFT JOIN catalog_categories c ON c.id = i.categoryId LEFT JOIN catalog_units u ON u.id = i.unitId ORDER BY i.codeKey, i.id`).run();
  const workbook = makeXlsx([{ name: catalogChangeSheet, headers: catalogChangeHeaders,
    widths: [22, 34, 20, 14, 23, 16, 52, 30, 13, 18, 13], editable: [4, 5], hidden: [7, 8, 9, 10],
    choices: [{ column: 5, values: catalogStatusLabels }],
    rows: items.map(item => [item.code, item.name, item.category, item.unit, item.unitPrice, catalogStatusLabels[item.active],
      item.description, item.id, item.version, item.unitPrice, catalogStatusLabels[item.active]]),
  }]);
  return new Response(workbook, { headers: { ...baseHeaders, 'Content-Type': xlsxMime,
    'Content-Disposition': `attachment; filename="salesINFO-items-${time().slice(0, 10)}.xlsx"` } });
}

async function planCatalogChanges(db, rows) {
  if (!Array.isArray(rows) || !rows.length) fail(422, '변경할 품목이 있는 엑셀 파일을 선택해 주세요.');
  const byId = new Map();
  const byCode = new Map();
  for (const [index, row] of rows.entries()) {
    requireCatalogExcelRow(row, rows[index - 1], 2);
    if (typeof row.id === 'string' && /^CI-[A-F0-9]{32}$/.test(row.id)) byId.set(row.id, (byId.get(row.id) || 0) + 1);
    if (typeof row.code === 'string' && row.code.trim()) {
      const key = keyFor(row.code);
      byCode.set(key, (byCode.get(key) || 0) + 1);
    }
  }
  const { results } = await statement(db, `SELECT id, code, codeKey, name, unitPrice, active, version FROM catalog_items
    WHERE id IN (SELECT value FROM json_each(?))`, [JSON.stringify([...byId.keys()])]).run();
  const items = new Map(results.map(item => [item.id, item]));
  const changes = [];
  const preview = { changed: 0, unchanged: 0, errors: 0, rows: [] };
  for (const row of rows) {
    const item = items.get(row.id);
    const code = typeof row.code === 'string' ? row.code : '';
    const codeKey = keyFor(code);
    const errors = [];
    if (!item || codeKey !== item.codeKey) errors.push('내려받은 파일의 품목 코드와 기준 열을 확인해 주세요.');
    if (byId.get(row.id) > 1 || byCode.get(codeKey) > 1) errors.push('파일에 같은 품목 코드가 두 번 이상 있습니다.');
    let price;
    let basePrice;
    let version;
    try { price = catalogFieldRules.unitPrice(row); }
    catch (error) {
      if (!(error instanceof ApiError) || error.status !== 422) throw error;
      errors.push(error.message);
    }
    const active = catalogStatusLabels.indexOf(row.status);
    const baseActive = catalogStatusLabels.indexOf(row.baseStatus);
    if (active < 0) errors.push('사용 상태는 ‘사용 중’ 또는 ‘사용 중지’를 선택해 주세요.');
    try {
      version = integer(row, 'version', '기준 버전', 1, Number.MAX_SAFE_INTEGER);
      basePrice = integer(row, 'basePrice', '기준 단가', 0, 100000000);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 422) throw error;
      errors.push('엑셀의 기준 열이 비어 있거나 올바르지 않습니다. 품목 목록을 다시 내려받아 주세요.');
    }
    if (baseActive < 0) errors.push('기준 사용 상태를 확인해 주세요. 품목 목록을 다시 내려받을 수 있습니다.');

    const unitPrice = price === basePrice ? item?.unitPrice : price;
    const nextActive = active === baseActive ? item?.active : active;
    if (!errors.length && unitPrice === item.unitPrice && nextActive === item.active) {
      preview.unchanged += 1;
      continue;
    }
    if (!errors.length && (version !== item.version || basePrice !== item.unitPrice || baseActive !== item.active)) {
      errors.push('다운로드 후 품목이 변경되었습니다. 품목 목록을 다시 내려받아 주세요.');
    }
    if (errors.length) preview.errors += 1;
    else changes.push({ id: item.id, version, unitPrice, active: nextActive });
    preview.rows.push({ line: row.line, code: item?.code || code.slice(0, 40), name: item?.name || '',
      beforePrice: item?.unitPrice ?? null, afterPrice: unitPrice ?? null, beforeActive: item?.active ?? null,
      afterActive: nextActive >= 0 ? nextActive : null, errors });
  }
  preview.changed = changes.length;
  return { preview, changes };
}

async function catalogUpdate(db, user, { mode, rows }) {
  if (!['preview', 'apply'].includes(mode)) fail(422, '미리보기 또는 일괄 반영을 선택해 주세요.');
  const { preview, changes } = await planCatalogChanges(db, rows);
  if (mode === 'preview') return json(preview);
  if (preview.errors) fail(409, '변경 사항을 반영하지 못했습니다. 엑셀 파일을 다시 미리보기해 주세요.');
  if (!changes.length) return json({ updated: 0 });
  const proposed = JSON.stringify(changes);
  const stamp = time();
  // A version conflict must prevent both the updates and their history entries.
  const [, updated] = await db.batch([
    catalogHistoryInsert(db, user, stamp, 'excel', proposed, changes.length),
    statement(db, `${catalogChangeSet}
      UPDATE catalog_items SET unitPrice = proposed.unitPrice, active = proposed.active, updatedAt = ?, version = catalog_items.version + 1
      FROM proposed, eligible WHERE catalog_items.id = proposed.id AND catalog_items.version = proposed.version AND eligible.total = ?`,
    [proposed, stamp, changes.length]),
    adminEvent(db, user, '품목 엑셀 일괄 변경', `${changes.length}건 반영`, changes.length),
  ]);
  if (updated.meta.changes !== changes.length) fail(409, '다른 사용자가 먼저 품목을 변경했습니다. 변경 사항을 다시 미리보기해 주세요.');
  return json({ updated: changes.length });
}

async function administrationApi(request, url, env) {
  const { pathname } = url;
  const referenceMaster = referenceMasters[pathname];
  if (!referenceMaster && !['/api/admin/state', '/api/admin/backup', '/api/admin/import', '/api/admin/catalog-items', '/api/admin/catalog-prices',
    '/api/admin/catalog-template', '/api/admin/catalog-import', '/api/admin/catalog-export', '/api/admin/catalog-update',
    '/api/admin/catalog-history', '/api/admin/catalog-history/all', '/api/admin/quote-email-templates',
    '/api/admin/quote-email-templates/default'].includes(pathname)) return null;
  if (!env.DB) fail(503, 'CRM 저장소를 연결하는 중입니다.');
  const db = env.DB;
  const { user } = await authenticatedActor(request, env);
  requireAdmin(user);
  if (referenceMaster && request.method === 'POST') {
    return saveReferenceMaster(db, user, await readRequest(request, url.origin), referenceMaster);
  }
  if (pathname === '/api/admin/quote-email-templates') {
    if (request.method === 'GET') {
      const { results: templates } = await db.prepare(`SELECT t.id, t.name, t.subject, t.message, t.active, t.version, t.updatedAt,
        (d.templateId IS NOT NULL) AS isDefault FROM shared_quote_email_templates t
        LEFT JOIN shared_quote_email_default d ON d.templateId = t.id AND t.active = 1
        ORDER BY isDefault DESC, t.active DESC, t.nameKey, t.id`).run();
      return json({ templates });
    }
    if (request.method === 'POST') return saveSharedQuoteEmailTemplate(db, user, await readRequest(request, url.origin));
  }
  if (pathname === '/api/admin/quote-email-templates/default' && request.method === 'POST') {
    return saveDefaultQuoteEmailTemplate(db, user, await readRequest(request, url.origin));
  }
  if (pathname === '/api/admin/catalog-items' && request.method === 'POST') {
    return saveCatalogItem(db, user, await readRequest(request, url.origin));
  }
  if (pathname === '/api/admin/catalog-prices' && request.method === 'POST') {
    return saveCatalogPrice(db, user, await readRequest(request, url.origin));
  }
  if (pathname === '/api/admin/catalog-history' && request.method === 'GET') return catalogItemHistory(db, url.searchParams.get('id'));
  if (pathname === '/api/admin/catalog-history/all' && request.method === 'GET') {
    const { results: history } = await db.prepare(`SELECT h.itemId, item.code, item.name, h.version, h.actorId, h.actorName, h.changedAt,
      h.source, h.unitPriceBefore, h.unitPriceAfter, h.activeBefore, h.activeAfter
      FROM catalog_item_history AS h JOIN catalog_items AS item ON item.id = h.itemId
      ORDER BY h.changedAt DESC, h.rowid DESC`).run();
    return json({ history });
  }
  if (pathname === '/api/admin/catalog-template' && request.method === 'GET') {
    return new Response(bytesFromBase64(catalogTemplateSource), { headers: { ...baseHeaders, 'Content-Type': xlsxMime,
      'Content-Disposition': 'attachment; filename="salesINFO-item-import.xlsx"' } });
  }
  if (pathname === '/api/admin/catalog-import' && request.method === 'POST') {
    return catalogImport(db, user, await readRequest(request, url.origin, true, 512000));
  }
  if (pathname === '/api/admin/catalog-export' && request.method === 'GET') return catalogExport(db);
  if (pathname === '/api/admin/catalog-update' && request.method === 'POST') {
    return catalogUpdate(db, user, await readRequest(request, url.origin, true, 2_000_000));
  }
  if (pathname === '/api/admin/state' && request.method === 'GET') {
    const results = await db.batch([
      db.prepare('SELECT e.id, e.action, e.detail, e.date, m.name AS actor FROM admin_events e JOIN members m ON m.id = e.actor ORDER BY e.date DESC, e.rowid DESC LIMIT 50'),
      db.prepare("SELECT value AS checkedAt FROM operation_settings WHERE key = 'ticketAlertsLastRun'"),
      db.prepare("SELECT MAX(date) AS exportedAt FROM admin_events WHERE action = '복구용 백업 내보내기'"),
    ]);
    return json({ audit: results[0].results, alertsLastJob: results[1].results[0]?.checkedAt || '', backupLastAt: results[2].results[0]?.exportedAt || '', importLimit: csvLimit });
  }
  if (pathname === '/api/admin/backup' && request.method === 'GET') {
    const backup = await makePortableBackup(db);
    await adminEvent(db, user, '복구용 백업 내보내기', `업무 테이블 ${backupTables.length}개`).run();
    return json(backup, 200, { 'Content-Disposition': `attachment; filename="salesinfo-recovery-${backup.createdAt.slice(0, 10)}.json"` });
  }
  if (pathname === '/api/admin/import' && request.method === 'POST') {
    const { kind, mode, csv } = await readRequest(request, url.origin, true, csvRequestLimit);
    if (mode === 'preview') return json((await planImport(db, kind, csv)).preview);
    if (mode === 'apply') return json(await applyCsvImport(db, user, kind, csv));
    fail(422, '미리보기 또는 가져오기를 선택해 주세요.');
  }
  fail(405, '요청 방식을 확인해 주세요.');
}
