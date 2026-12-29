import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import worker from '../dist/server/index.js';
import { localDatabase, openLocalSqlite } from './local-db.mjs';
import { restoreIntoEmptyDatabase } from './restore.mjs';
import { readCatalogChangeWorkbook, readCatalogImportWorkbook } from '../dist/catalog-import-xlsx.js';
import readExcelFile from 'read-excel-file/universal-single-thread';

const DB = localDatabase();
const origin = 'https://local.salesinfo.test';
const env = { DB, SALESINFO_OWNER_ID: 'owner', SALESINFO_STAFF_EMAILS: 'staff@example.com' };

async function request(path, user = 'owner', payload, expected = 200, site = origin, extra = {}) {
  const headers = new Headers(extra);
  if (user) {
    headers.set('oai-authenticated-user-id', user);
    headers.set('oai-authenticated-user-email', `${user}@example.com`);
  }
  if (payload) {
    headers.set('Content-Type', 'application/json');
    headers.set('Origin', site);
  }
  const response = await worker.fetch(new Request(`${origin}${path}`, {
    headers, method: payload ? 'POST' : 'GET', body: payload ? JSON.stringify(payload) : undefined,
  }), env);
  assert.equal(response.status, expected, `${path}: ${await response.clone().text()}`);
  return response;
}

const snapshot = async (user = 'owner') => (await request('/api/workspace', user)).json();
const mutate = async (action, kind, values, { id, version, user = 'owner', expected = 200, site } = {}) =>
  (await request('/api/records', user, { action, kind, values, id, version }, expected, site)).json();

await request('/api/workspace', null, undefined, 401);
await request('/api/workspace', 'capture', undefined, 403);
assert.match(await (await request('/')).text(), /<title>salesINFO/);
assert.equal((await snapshot()).user.role, 'admin');
assert.equal((await snapshot('staff')).user.role, 'member');

const leadFields = { company: '운영 검증 고객사', name: '검증 담당자', email: 'test@example.com', source: '웹 문의', followUp: '2027-01-15', owner: 'owner' };
await mutate('create', 'lead', leadFields, { expected: 403, site: 'https://other.example' });
await mutate('create', 'lead', { ...leadFields, followUp: '2027-02-30' }, { expected: 422 });
const lead = await mutate('create', 'lead', leadFields, { expected: 201 });
const conversionFields = { ...lead, name: '운영 시스템 도입', amount: 2100, close: '2027-02-10', owner: 'owner' };
const conversion = { id: lead.id, version: 1 };
await mutate('convert', 'lead', conversionFields, { ...conversion, user: 'staff', expected: 403 });
const deal = await mutate('convert', 'lead', conversionFields, { ...conversion, expected: 201 });
await mutate('convert', 'lead', conversionFields, { ...conversion, expected: 409 });

let data = await snapshot();
const account = data.accounts[0];
assert.equal(data.accounts.length, 1);
assert.equal(data.deals.length, 1);
assert.equal(data.leads[0].dealId, deal.id);
assert.equal(data.deals[0].accountId, account.id);
await mutate('create', 'account', { name: ' 운영  검증 고객사 ', contact: '다른 담당자', owner: 'owner' }, { expected: 409 });

const dealFields = { ...conversionFields, accountId: account.id, stage: '수주' };
await mutate('update', 'deal', dealFields, { id: deal.id, version: 1 });
await mutate('update', 'deal', { ...dealFields, amount: 999 }, { id: deal.id, version: 1, expected: 409 });
const simultaneous = await Promise.all(['최종 정리', '담당 임원 보고'].map(async next => {
  const response = await worker.fetch(new Request(`${origin}/api/records`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, 'oai-authenticated-user-id': 'owner' },
    body: JSON.stringify({ action: 'update', kind: 'deal', id: deal.id, version: 2, values: { ...dealFields, next } }),
  }), env);
  return { status: response.status, next };
}));
assert.deepEqual(simultaneous.map(item => item.status).sort(), [200, 409]);
await mutate('create', 'ticket', { accountId: account.id, title: '연결 검증', due: '2027-02-11T16:20', priority: '높음', source: '전화', owner: 'staff' }, { expected: 201 });
data = await snapshot();
const ticket = data.tickets[0];
assert.equal(data.deals[0].amount, 2100);
assert.equal(data.deals[0].next, simultaneous.find(item => item.status === 200).next);
assert.ok(data.deals[0].closedAt);
await mutate('update', 'ticket', { ...ticket, status: '해결', resolution: '재현 및 해결' }, { id: ticket.id, version: 1, user: 'staff', expected: 422 });
await mutate('update', 'ticket', { ...ticket, status: '해결', resolution: '재현 및 해결', recordResponse: 'yes' }, { id: ticket.id, version: 1, user: 'staff' });
await mutate('activity', 'ticket', { type: '전화', text: '해결 결과를 고객에게 안내함' }, { id: ticket.id, user: 'staff' });

data = await snapshot();
assert.equal(data.tickets[0].status, '해결');
assert.ok(data.tickets[0].firstResponseAt);
assert.ok(data.tickets[0].resolvedAt);
assert.equal(data.tickets[0].firstResponseDue, ticket.due);
await mutate('update', 'ticket', { ...data.tickets[0], due: '2027-02-12T09:00' }, { id: ticket.id, version: data.tickets[0].version, user: 'staff' });
assert.equal((await snapshot()).tickets[0].firstResponseDue, ticket.due);
assert.equal(data.activities.filter(entry => entry.recordId === deal.id && entry.type === '상태 변경').length, 1);
assert.ok(data.activities.some(entry => entry.text === '해결 결과를 고객에게 안내함'));
await request('/api/export', 'staff', undefined, 403);
assert.match((await request('/api/export')).headers.get('Content-Disposition'), /salesinfo-\d{4}-\d{2}-\d{2}\.json/);

await request('/api/inquiry-routes', 'staff', { mapping: { 견적: 'staff' } }, 403);
await request('/api/inquiry-routes', 'owner', { mapping: { 견적: 'staff' } });
const inquiry = { submissionId: 'local-test-inquiry-7', company: '웹 문의 고객사', name: '구매 담당자', email: 'intake@example.com', note: '견적을 요청합니다.', topic: '견적' };
await request('/api/web-inquiries', 'owner', inquiry, 403, 'https://cross-origin.example');
await request('/api/web-inquiries', null, inquiry, 401);
const received = await (await request('/api/web-inquiries', 'owner', inquiry, 201)).json();
assert.equal((await (await request('/api/web-inquiries', 'owner', inquiry)).json()).id, received.id);
await request('/api/web-inquiries', 'owner', { ...inquiry, note: '다른 내용' }, 409);
const { key } = await (await request('/api/intake-key', 'owner', {}, 201)).json();
const external = await (await request('/api/web-inquiries', null, { ...inquiry, submissionId: 'external-site-1234', topic: '기타' }, 201, 'https://other.example', { 'X-Salesinfo-Intake-Key': key })).json();
data = await snapshot();
assert.equal(data.leads.filter(item => item.id === received.id).length, 1);
assert.equal(data.leads.find(item => item.id === received.id).owner, 'staff');
assert.equal(data.leads.find(item => item.id === external.id).owner, 'owner');
assert.equal(JSON.stringify(data).includes(key), false);
const initialTask = data.followups.find(item => item.targetId === received.id);
assert.equal(data.followups.filter(item => item.targetId === received.id).length, 1);
assert.equal(initialTask.owner, 'staff');
assert.equal(initialTask.due, data.leads.find(item => item.id === received.id).followUp);
assert.ok(![0, 6].includes(new Date(`${initialTask.due}T00:00:00Z`).getUTCDay()));
const receiptLead = data.leads.find(item => item.id === received.id);
const newFollowUp = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10);
const ownerFollowup = data.followups.find(item => item.targetId === external.id);
await request('/api/followups', 'staff', { action: 'reschedule', id: ownerFollowup.id, version: ownerFollowup.version, values: { due: newFollowUp } }, 403);
await mutate('update', 'lead', { ...receiptLead, followUp: newFollowUp }, { id: receiptLead.id, version: receiptLead.version, user: 'staff' });
const movedTask = (await snapshot()).followups.find(item => item.id === initialTask.id);
assert.equal(movedTask.due, newFollowUp);
const intakeCalendarDue = new Date(Date.parse(newFollowUp) + 86400000).toISOString().slice(0, 10);
const beforeIntakeCalendar = (await snapshot()).followupRevision;
await request('/api/followups', 'staff', { action: 'reschedule', id: initialTask.id, version: movedTask.version, values: { due: intakeCalendarDue } });
const intakeCalendarState = await snapshot();
assert.equal(intakeCalendarState.leads.find(item => item.id === receiptLead.id).followUp, intakeCalendarDue);
assert.equal(intakeCalendarState.followups.find(item => item.id === initialTask.id).due, intakeCalendarDue);
const movedIntakeSync = await (await request(`/api/followups/sync?revision=${encodeURIComponent(beforeIntakeCalendar)}`)).json();
assert.equal(movedIntakeSync.intakeLeads.find(item => item.id === receiptLead.id).followUp, intakeCalendarDue);
await request('/api/followups', 'staff', { action: 'complete', id: initialTask.id, version: movedTask.version + 1, values: {} });
await request('/api/followups', 'staff', { action: 'reopen', id: initialTask.id, version: movedTask.version, values: {} }, 409);
assert.equal((await snapshot()).followups.find(item => item.id === initialTask.id).status, '완료');
const taskHistoryPath = id => `/api/followups/history?id=${id}`;
const taskHistory = async id => (await (await request(taskHistoryPath(id))).json()).events;
assert.deepEqual((await taskHistory(initialTask.id)).map(event => [event.statusAfter, event.dueBefore, event.dueAfter]), [
  ['완료', intakeCalendarDue, intakeCalendarDue],
  ['대기', newFollowUp, intakeCalendarDue],
  ['대기', initialTask.due, newFollowUp],
]);

const futureDay = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
const contactChoice = { name: '첫 연락 완료 전환', amount: 80, close: futureDay };
await mutate('convert', 'lead', { ...contactChoice, completeFirstContact: 'yes' }, { id: external.id, version: 1, user: 'staff', expected: 403 });
await mutate('convert', 'lead', { ...contactChoice, completeFirstContact: 'yes' }, { id: external.id, version: 1, expected: 201 });
const contactAfterConversion = (await snapshot()).followups.find(item => item.id === ownerFollowup.id);
assert.equal(contactAfterConversion.status, '완료');
assert.equal(contactAfterConversion.version, 2);
assert.ok(contactAfterConversion.completedAt);
assert.deepEqual((await taskHistory(ownerFollowup.id)).map(event => [event.statusBefore, event.statusAfter]), [['대기', '완료']]);
const leaveOpen = await (await request('/api/web-inquiries', 'owner', { ...inquiry, submissionId: 'contact-still-pending' }, 201)).json();
await mutate('convert', 'lead', contactChoice, { id: leaveOpen.id, version: 1, user: 'staff', expected: 201 });
const convertedTask = (await snapshot()).followups.find(item => item.targetId === leaveOpen.id);
assert.equal(convertedTask.status, '대기');
await request('/api/followups', 'owner', { action: 'reassign', id: convertedTask.id, version: convertedTask.version, values: { owner: 'owner' } }, 409);

const intakeToAssign = await (await request('/api/web-inquiries', 'owner', { ...inquiry, submissionId: 'contact-to-reassign' }, 201)).json();
const beforeAssignment = (await snapshot()).followups.find(item => item.targetId === intakeToAssign.id);
await request('/api/followups', 'owner', { action: 'reassign', id: beforeAssignment.id, version: beforeAssignment.version, values: { owner: 'owner' } });
const assignedIntake = await snapshot();
assert.equal(assignedIntake.leads.find(item => item.id === intakeToAssign.id).owner, 'owner');
assert.equal(assignedIntake.followups.find(item => item.id === beforeAssignment.id).due, beforeAssignment.due);
assert.deepEqual((await taskHistory(beforeAssignment.id)).map(event => [event.ownerBefore, event.ownerAfter]), [['staff', 'owner']]);

const staffDeal = await mutate('create', 'deal', { owner: 'staff', accountId: account.id, name: '견적 운영 검증', amount: 40, close: futureDay }, { user: 'staff', expected: 201 });
const primaryPosition = '영업 기획 팀장';
const primaryPhone = '02-1234-9012';
const recipientContact = { name: '견적 기술 담당', email: 'quote-tech@customer.example', position: '기술팀장', phone: '02-5555-1234', memo: '견적서에 포함하지 않을 내부 메모' };
const accountWithRecipient = { ...account, contactPosition: primaryPosition, contactPhone: primaryPhone, extraContacts: [recipientContact] };
await mutate('update', 'account', accountWithRecipient, { id: account.id, version: account.version });
const quoteFields = { dealId: staffDeal.id, title: '운영 검증 견적', validUntil: futureDay, taxRate: 10, items: [
  { name: '설치', quantity: 2, unitPrice: 12500 }, { name: '교육', quantity: 3, unitPrice: 4000 },
] };
const quote = await (await request('/api/quotes', 'staff', { action: 'create', values: quoteFields }, 201)).json();
const additionalQuote = await (await request('/api/quotes', 'staff', { action: 'create', values: { ...quoteFields, recipient: `extra:${recipientContact.email}` } }, 201)).json();
const recipientQuote = async () => (await snapshot()).quotes.find(item => item.id === additionalQuote.id);
const recipientValues = item => [item.customerContact, item.recipientPosition, item.recipientPhone, item.recipientEmail];
const additionalValues = [recipientContact.name, recipientContact.position, recipientContact.phone, recipientContact.email];
assert.deepEqual(recipientValues(await recipientQuote()), additionalValues);
const additionPrint = await (await request(`/quotes/${additionalQuote.id}/print`)).text();
for (const value of additionalValues) assert.ok(additionPrint.includes(value));
assert.ok(!additionPrint.includes(recipientContact.memo));
await mutate('update', 'account', { ...accountWithRecipient, extraContacts: [{ ...recipientContact, originalKey: recipientContact.email, phone: '02-5555-9876' }] }, { id: account.id, version: account.version + 1 });
await request('/api/quotes', 'staff', { action: 'edit', id: additionalQuote.id, version: 1, values: { ...quoteFields, recipient: 'saved' } });
assert.deepEqual(recipientValues(await recipientQuote()), additionalValues);
assert.equal(await (await request(`/quotes/${additionalQuote.id}/print`)).text(), additionPrint);
await request('/api/quotes', 'staff', { action: 'edit', id: additionalQuote.id, version: 2, values: { ...quoteFields, recipient: `extra:${recipientContact.email}` } });
assert.equal((await recipientQuote()).recipientPhone, '02-5555-9876');
const moveQuote = (action, version, user, values = {}, expected = 200) => request('/api/quotes', user, { action, id: quote.id, version, values }, expected);
await moveQuote('submit', 1, 'staff');
await moveQuote('approve', 2, 'staff', {}, 403);
await moveQuote('reject', 2, 'owner', {}, 422);
await moveQuote('reject', 2, 'owner', { reviewNote: '구성을 다시 확인하세요.' });
await moveQuote('edit', 3, 'staff', quoteFields);
await moveQuote('submit', 4, 'staff');
await moveQuote('approve', 5, 'owner');
await moveQuote('edit', 6, 'staff', quoteFields, 409);
data = await snapshot();
const approved = data.quotes.find(item => item.id === quote.id);
assert.equal(approved.status, '승인');
assert.equal(approved.total, 40700);
assert.deepEqual(recipientValues(approved), [account.contact, primaryPosition, primaryPhone, account.email]);
assert.equal(data.quoteEvents.filter(item => item.quoteId === quote.id).length, 6);
assert.match(await (await request(`/quotes/${quote.id}/print`)).text(), /40,700원/);

const positionPath = '/api/admin/contact-positions';
const positionName = '구매 검토 책임자';
const renamedPosition = '구매 협의 책임자';
await request(positionPath, 'staff', { name: positionName }, 403);
const { id: positionId } = await (await request(positionPath, 'owner', { name: positionName }, 201)).json();
await request(positionPath, 'owner', { name: positionName }, 422);
const positionAccountFields = { name: '직책 마스터 검증 고객사', contact: '대표 담당', contactPositionId: positionId,
  extraContacts: [{ name: '추가 담당', email: 'position-check@customer.example', positionId }],
};
const positionAccount = await mutate('create', 'account', positionAccountFields, { user: 'staff', expected: 201 });
const positionDeal = await mutate('create', 'deal', { owner: 'staff', accountId: positionAccount.id, name: '직책 검증 거래', amount: 40, close: futureDay }, { user: 'staff', expected: 201 });
const { id: positionQuote } = await (await request('/api/quotes', 'staff', { action: 'create',
  values: { ...quoteFields, dealId: positionDeal.id, recipient: 'extra:position-check@customer.example' },
}, 201)).json();
await request(positionPath, 'owner', { id: positionId, version: 1, name: renamedPosition, active: false });
const customersWithPosition = await snapshot('staff');
const selectedPositions = customersWithPosition.accounts.find(item => item.id === positionAccount.id);
assert.deepEqual([selectedPositions.contactPositionId, selectedPositions.contactPosition,
  selectedPositions.extraContacts[0].positionId, selectedPositions.extraContacts[0].position],
[positionId, renamedPosition, positionId, renamedPosition]);
assert.equal(customersWithPosition.quotes.find(item => item.id === positionQuote).recipientPosition, positionName);
const { id: newPositionQuote } = await (await request('/api/quotes', 'staff', { action: 'create',
  values: { ...quoteFields, dealId: positionDeal.id },
}, 201)).json();
assert.equal((await snapshot('staff')).quotes.find(item => item.id === newPositionQuote).recipientPosition, renamedPosition);
await mutate('create', 'account', { ...positionAccountFields, name: '사용 중지 직책 검증 고객사' }, { user: 'staff', expected: 422 });
await mutate('update', 'account', { ...positionAccountFields,
  extraContacts: [{ ...positionAccountFields.extraContacts[0], originalKey: 'position-check@customer.example' }],
}, { id: positionAccount.id, version: selectedPositions.version, user: 'staff' });

const catalogPath = '/api/admin/catalog-items';
const catalogFields = { code: 'SRV-001', name: '장비 설치 서비스', category: '기술 지원', unit: '회', unitPrice: 180000, description: '현장 설치 1회' };
await request(catalogPath, 'staff', catalogFields, 403);
const categoryPath = '/api/admin/catalog-categories';
const unitPath = '/api/admin/catalog-units';
await request(categoryPath, 'staff', { name: catalogFields.category }, 403);
await request(catalogPath, 'owner', catalogFields, 422);
const { id: categoryId } = await (await request(categoryPath, 'owner', { name: catalogFields.category }, 201)).json();
const { id: unitId } = await (await request(unitPath, 'owner', { name: catalogFields.unit }, 201)).json();
await request(unitPath, 'owner', { name: catalogFields.unit }, 422);
const catalogItem = await (await request(catalogPath, 'owner', { ...catalogFields, categoryId, unitId }, 201)).json();
const catalogHistoryPath = id => `/api/admin/catalog-history?id=${id}`;
const catalogHistory = async (id = catalogItem.id) => (await (await request(catalogHistoryPath(id))).json()).history;
const catalogHistoryValues = ({ source, unitPriceBefore, unitPriceAfter, activeBefore, activeAfter }) =>
  [source, unitPriceBefore, unitPriceAfter, activeBefore, activeAfter];
await request(catalogHistoryPath(catalogItem.id), 'staff', undefined, 403);
await request(catalogHistoryPath('missing'), 'owner', undefined, 404);
assert.deepEqual(await catalogHistory(), []);
await request(catalogPath, 'owner', { ...catalogFields, code: 'srv-001' }, 422);
assert.equal((await snapshot('staff')).catalogItems.find(item => item.id === catalogItem.id).unitPrice, 180000);
const catalogQuoteFields = { ...quoteFields, title: '마스터 품목 검증', items: [{ catalogId: catalogItem.id, catalogVersion: 1, quantity: 2 }] };
const catalogQuote = await (await request('/api/quotes', 'staff', { action: 'create', values: catalogQuoteFields }, 201)).json();
const storedCatalogQuote = async () => (await snapshot()).quotes.find(item => item.id === catalogQuote.id);
const catalogLine = { catalogId: catalogItem.id, code: 'SRV-001', name: '장비 설치 서비스', unit: '회', quantity: 2, unitPrice: 180000 };
assert.deepEqual((await storedCatalogQuote()).items, [catalogLine]);
assert.equal((await storedCatalogQuote()).total, 396000);
const catalogChange = { ...catalogFields, id: catalogItem.id, version: 1, active: true, name: '설치·점검 서비스', unitPrice: 210000 };
await request(catalogPath, 'owner', catalogChange);
await request(catalogPath, 'owner', catalogChange, 409);
await request('/api/quotes', 'staff', { action: 'create', values: catalogQuoteFields }, 409);
await request(catalogPath, 'owner', { ...catalogChange, version: 2, active: false });
assert.deepEqual((await catalogHistory()).map(catalogHistoryValues), [
  ['manual', 210000, 210000, 1, 0], ['manual', 180000, 210000, 1, 1],
]);
assert.ok(!(await snapshot('staff')).catalogItems.some(item => item.id === catalogItem.id));
await request('/api/quotes', 'staff', { action: 'create', values: { ...catalogQuoteFields,
  items: [{ ...catalogQuoteFields.items[0], catalogVersion: 3 }] } }, 409);
await request('/api/quotes', 'staff', { action: 'edit', id: catalogQuote.id, version: 1, values: { ...catalogQuoteFields,
  items: [{ savedIndex: 0, quantity: 3, unitPrice: 170000 }] } });
assert.deepEqual((await storedCatalogQuote()).items, [{ ...catalogLine, quantity: 3, unitPrice: 170000 }]);
const catalogPrint = await (await request(`/quotes/${catalogQuote.id}/print`)).text();
for (const value of ['장비 설치 서비스', 'SRV-001', '단위 회', '170,000원', '561,000원']) assert.ok(catalogPrint.includes(value));

await request('/api/admin/catalog-template', 'staff', undefined, 403);
const catalogTemplate = await request('/api/admin/catalog-template');
assert.match(catalogTemplate.headers.get('content-type'), /spreadsheetml\.sheet/);
await assert.rejects(readCatalogImportWorkbook(await catalogTemplate.blob(), readExcelFile), /6행부터/);
const importCatalogPath = '/api/admin/catalog-import';
const newCatalogRow = { ...catalogFields, line: 6, code: '001234', unitPrice: 0 };
const anotherCatalogRow = { ...catalogFields, line: 7, code: 'SRV-002', unitPrice: 85000 };
const invalidCatalogRows = [newCatalogRow, anotherCatalogRow,
  { ...anotherCatalogRow, line: 10, code: 'srv-002' }, { ...catalogFields, line: 11, code: 'srv-001' },
  { ...catalogFields, line: 12, code: 'SRV-INVALID', name: '', unitPrice: -1 },
];
await request(importCatalogPath, 'staff', { mode: 'preview', rows: invalidCatalogRows }, 403);
const badReview = await (await request(importCatalogPath, 'owner', { mode: 'preview', rows: invalidCatalogRows })).json();
assert.deepEqual([badReview.eligible, badReview.duplicates, badReview.errors], [1, 3, 1]);
assert.equal(badReview.rows.find(row => row.line === 12).notes.length, 2);
await request(importCatalogPath, 'owner', { mode: 'apply', rows: invalidCatalogRows }, 409);
assert.ok(!(await snapshot()).catalogItems.some(item => item.code === newCatalogRow.code));
const cleanCatalogRows = [newCatalogRow, anotherCatalogRow];
assert.equal((await (await request(importCatalogPath, 'owner', { mode: 'preview', rows: cleanCatalogRows })).json()).eligible, 2);
await request(catalogPath, 'owner', anotherCatalogRow, 201);
await request(catalogPath, 'owner', { ...catalogChange, code: anotherCatalogRow.code, version: 3, unitPrice: 215000 }, 422);
assert.equal((await catalogHistory()).length, 2);
await request(importCatalogPath, 'owner', { mode: 'apply', rows: cleanCatalogRows }, 409);
assert.ok(!(await snapshot()).catalogItems.some(item => item.code === newCatalogRow.code));
const correctedCatalogRows = [newCatalogRow, { ...anotherCatalogRow, code: 'SRV-003' }];
assert.equal((await (await request(importCatalogPath, 'owner', { mode: 'preview', rows: correctedCatalogRows })).json()).eligible, 2);
assert.deepEqual(await (await request(importCatalogPath, 'owner', { mode: 'apply', rows: correctedCatalogRows }, 201)).json(), { created: 2 });
assert.equal((await snapshot('staff')).catalogItems.find(item => item.code === '001234').unitPrice, 0);
await request(importCatalogPath, 'owner', { mode: 'apply', rows: correctedCatalogRows }, 409);

const catalogExportPath = '/api/admin/catalog-export';
const catalogUpdatePath = '/api/admin/catalog-update';
await request(catalogExportPath, 'staff', undefined, 403);
const exportedCatalog = await request(catalogExportPath);
assert.match(exportedCatalog.headers.get('content-disposition'), /salesINFO-items-.*\.xlsx/);
const originalCatalogRows = await readCatalogChangeWorkbook(await exportedCatalog.blob(), readExcelFile);
assert.equal(originalCatalogRows.find(row => row.code === '001234').unitPrice, 0);
assert.equal(originalCatalogRows.find(row => row.code === catalogFields.code).status, '사용 중지');
const unchangedCatalog = await (await request(catalogUpdatePath, 'owner', { mode: 'preview', rows: originalCatalogRows })).json();
assert.deepEqual(unchangedCatalog, { changed: 0, unchanged: originalCatalogRows.length, errors: 0, rows: [] });
const changedCatalogRows = originalCatalogRows.map(row => row.code === catalogFields.code
  ? { ...row, unitPrice: 230000, status: '사용 중' }
  : row.code === '001234' ? { ...row, status: '사용 중지' } : row);
await request(catalogUpdatePath, 'staff', { mode: 'preview', rows: changedCatalogRows }, 403);
const catalogDiff = await (await request(catalogUpdatePath, 'owner', { mode: 'preview', rows: changedCatalogRows })).json();
assert.deepEqual([catalogDiff.changed, catalogDiff.unchanged, catalogDiff.errors], [2, originalCatalogRows.length - 2, 0]);
const catalogPriceDiff = catalogDiff.rows.find(row => row.code === catalogFields.code);
assert.deepEqual([catalogPriceDiff.beforePrice, catalogPriceDiff.afterPrice, catalogPriceDiff.beforeActive, catalogPriceDiff.afterActive], [210000, 230000, 0, 1]);
assert.equal((await snapshot()).catalogItems.find(item => item.id === catalogItem.id).unitPrice, 210000);
assert.equal((await catalogHistory()).length, 2);
const invalidCatalogEdit = changedCatalogRows.map(row => row.code === '001234' ? { ...row, status: '알 수 없음', unitPrice: -1 } : row);
assert.equal((await (await request(catalogUpdatePath, 'owner', { mode: 'preview', rows: invalidCatalogEdit })).json()).errors, 1);
await request(catalogUpdatePath, 'owner', { mode: 'apply', rows: invalidCatalogEdit }, 409);
assert.deepEqual(await (await request(catalogUpdatePath, 'owner', { mode: 'apply', rows: changedCatalogRows })).json(), { updated: 2 });
assert.deepEqual(await (await request(catalogUpdatePath, 'owner', { mode: 'apply', rows: changedCatalogRows })).json(), { updated: 0 });
const catalogAudit = await (await request('/api/admin/state')).json();
assert.ok(catalogAudit.audit.some(item => item.action === '품목 엑셀 일괄 변경' && item.detail === '2건 반영'));
const loggedCatalogChanges = await catalogHistory();
assert.deepEqual(loggedCatalogChanges.map(catalogHistoryValues), [
  ['excel', 210000, 230000, 0, 1], ['manual', 210000, 210000, 1, 0], ['manual', 180000, 210000, 1, 1],
]);
const catalogActor = (await snapshot()).user;
for (const entry of loggedCatalogChanges) {
  assert.equal(entry.actorId, catalogActor.id);
  assert.equal(entry.actorName, catalogActor.name);
  assert.match(entry.changedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
}
const zeroPriceItem = (await snapshot()).catalogItems.find(item => item.code === '001234');
assert.deepEqual((await catalogHistory(zeroPriceItem.id)).map(catalogHistoryValues), [['excel', 0, 0, 1, 0]]);
const allCatalogHistoryPath = '/api/admin/catalog-history/all';
await request(allCatalogHistoryPath, null, undefined, 401);
await request(allCatalogHistoryPath, 'staff', undefined, 403);
const allCatalogHistory = (await (await request(allCatalogHistoryPath)).json()).history;
assert.equal(allCatalogHistory.length, 4);
assert.deepEqual(allCatalogHistory.filter(row => row.itemId === catalogItem.id).map(({ itemId, code, name, ...event }) => {
  assert.equal(code, catalogFields.code);
  assert.equal(name, catalogChange.name);
  return event;
}), loggedCatalogChanges);
assert.deepEqual(allCatalogHistory.filter(row => row.itemId === zeroPriceItem.id).map(catalogHistoryValues), [['excel', 0, 0, 1, 0]]);
assert.deepEqual(allCatalogHistory.map(row => row.changedAt), allCatalogHistory.map(row => row.changedAt).sort().reverse());
const freshCatalogItem = (await snapshot('staff')).catalogItems.find(item => item.id === catalogItem.id);
assert.equal(freshCatalogItem.unitPrice, 230000);
assert.ok(!(await snapshot('staff')).catalogItems.some(item => item.code === '001234'));
const staleCatalogRows = changedCatalogRows.map(row => row.code === catalogFields.code ? { ...row, unitPrice: 240000 } : row);
assert.equal((await (await request(catalogUpdatePath, 'owner', { mode: 'preview', rows: staleCatalogRows })).json()).errors, 1);
await request(catalogUpdatePath, 'owner', { mode: 'apply', rows: staleCatalogRows }, 409);
const freshCatalogQuote = await (await request('/api/quotes', 'staff', { action: 'create', values: { ...catalogQuoteFields,
  items: [{ catalogId: catalogItem.id, catalogVersion: freshCatalogItem.version, quantity: 2 }] } }, 201)).json();
assert.equal((await snapshot()).quotes.find(quote => quote.id === freshCatalogQuote.id).total, 506000);
assert.equal((await storedCatalogQuote()).total, 561000);
await request(catalogPath, 'owner', { ...catalogChange, version: freshCatalogItem.version, unitPrice: 230000, active: true, description: '설명만 수정' });
assert.deepEqual(await catalogHistory(), loggedCatalogChanges);
const priceItem = (await snapshot()).catalogItems.find(item => item.code === 'SRV-002');
const priceChange = { id: priceItem.id, version: priceItem.version, unitPrice: 90000, name: '변경하지 않을 품목명' };
await request('/api/admin/catalog-prices', 'staff', priceChange, 403);
await request('/api/admin/catalog-prices', 'owner', priceChange);
await request('/api/admin/catalog-prices', 'owner', priceChange, 409);
assert.equal((await snapshot()).catalogItems.find(item => item.id === priceItem.id).name, priceItem.name);
assert.deepEqual((await catalogHistory(priceItem.id)).map(catalogHistoryValues), [['manual', 85000, 90000, 1, 1]]);

const revisedUnit = '방문 회차';
await request(categoryPath, 'owner', { id: categoryId, version: 1, name: catalogFields.category, active: false });
await request(unitPath, 'owner', { id: unitId, version: 1, name: revisedUnit, active: false });
const classifiedItem = (await snapshot()).catalogItems.find(item => item.id === priceItem.id);
assert.deepEqual([classifiedItem.categoryId, classifiedItem.category, classifiedItem.unitId, classifiedItem.unit],
  [categoryId, catalogFields.category, unitId, revisedUnit]);
const inactiveAssignments = { ...catalogFields, code: 'SRV-INACTIVE-REFERENCES', categoryId, unitId };
await request(catalogPath, 'owner', inactiveAssignments, 422);
await request(catalogPath, 'owner', { ...inactiveAssignments, categoryId: '' }, 422);
const inactiveReview = await (await request(importCatalogPath, 'owner', { mode: 'preview',
  rows: [{ ...catalogFields, code: inactiveAssignments.code, unit: revisedUnit, line: 6 }],
})).json();
assert.equal(inactiveReview.rows[0].notes.length, 2);
assert.deepEqual([inactiveReview.errors, inactiveReview.eligible], [1, 0]);
await request(catalogPath, 'owner', { ...classifiedItem, active: true, description: '기존 기준정보 유지' });
const unitQuote = await (await request('/api/quotes', 'staff', { action: 'create', values: { ...catalogQuoteFields, title: '판매 단위 스냅샷 확인',
  items: [{ catalogId: priceItem.id, catalogVersion: classifiedItem.version + 1, quantity: 1 }],
} }, 201)).json();
assert.equal((await snapshot()).quotes.find(item => item.id === unitQuote.id).items[0].unit, revisedUnit);
assert.equal((await storedCatalogQuote()).items[0].unit, catalogLine.unit);

const laterDay = new Date(Date.now() + 47 * 86400000).toISOString().slice(0, 10);
const term = { dealId: staffDeal.id, quoteId: quote.id, title: '연간 서비스 계약', startsOn: futureDay, endsOn: laterDay, status: '유효' };
await request('/api/contracts', 'staff', { action: 'create', values: term }, 422);
await mutate('update', 'deal', { owner: 'staff', accountId: account.id, name: '견적 운영 검증', amount: 40, close: futureDay, stage: '수주' }, { id: staffDeal.id, version: 1, user: 'staff' });
await request('/api/contracts', 'owner', { action: 'create', values: { ...term, dealId: deal.id } }, 422);
const { id: contractId } = await (await request('/api/contracts', 'staff', { action: 'create', values: term }, 201)).json();
const contract = (await snapshot()).contracts.find(item => item.id === contractId);
assert.equal(contract.amount, 40700);
assert.equal(contract.renewalOn, new Date(Date.parse(`${laterDay}T00:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10));
const work = { targetKind: 'contract', targetId: contractId, title: '설치 인수인계', due: futureDay };
const { id: workId } = await (await request('/api/followups', 'staff', { action: 'create', values: work }, 201)).json();
assert.equal((await snapshot()).followups.find(item => item.id === workId).accountId, account.id);
const taskMove = { action: 'reschedule', id: workId, version: 1, values: { due: laterDay } };
await request('/api/followups', 'staff', { ...taskMove, values: { due: '2027-02-30' } }, 422);
await request('/api/followups', 'staff', taskMove);
await request('/api/followups', 'staff', taskMove, 409);
const calendarSnapshot = await snapshot();
const calendarMoved = calendarSnapshot.followups.find(item => item.id === workId);
assert.deepEqual([calendarMoved.due, calendarMoved.title, calendarMoved.owner, calendarMoved.targetId, calendarMoved.version], [laterDay, work.title, 'staff', contractId, 2]);
const syncTasks = async (revision, user = 'staff') => (await request(`/api/followups/sync?revision=${encodeURIComponent(revision)}`, user)).json();
await request('/api/followups/sync', null, undefined, 401);
assert.deepEqual(await syncTasks(calendarSnapshot.followupRevision), {
  revision: calendarSnapshot.followupRevision, viewer: { id: 'staff', role: 'member' },
});
await request('/api/followups', 'staff', { action: 'complete', id: workId, version: 2, values: {} });
const completedSync = await syncTasks(calendarSnapshot.followupRevision);
assert.equal(completedSync.followups.find(item => item.id === workId).status, '완료');
await request('/api/followups', 'staff', { ...taskMove, version: 3 }, 409);
assert.ok((await snapshot()).activities.some(entry => entry.recordId === contractId && entry.text.includes('설치 인수인계 · 완료')));
await request(taskHistoryPath(workId), null, undefined, 401);
await request(taskHistoryPath(workId), 'capture', undefined, 403);
await request('/api/followups', 'staff', { action: 'reopen', id: workId, version: 3, values: {} });
const assignWork = { action: 'update', id: workId, version: 4, values: { ...work, owner: 'owner' } };
await request('/api/followups', 'owner', assignWork);
await request('/api/followups', 'owner', assignWork, 409);
await request('/api/followups', 'owner', { ...assignWork, version: 5 });
const reassignedSync = await syncTasks(completedSync.revision, 'owner');
const reassignedWork = reassignedSync.followups.find(item => item.id === workId);
assert.deepEqual([reassignedWork.owner, reassignedWork.due, reassignedWork.status], ['owner', futureDay, '대기']);
assert.notEqual(reassignedSync.revision, completedSync.revision);
const workHistory = await taskHistory(workId);
assert.deepEqual(workHistory.map(event => [event.version, event.statusBefore, event.statusAfter]), [
  [5, '대기', '대기'], [4, '완료', '대기'], [3, '대기', '완료'], [2, '대기', '대기'],
]);
assert.equal(workHistory[0].actorId, 'owner');
assert.deepEqual(
  [workHistory[0].actorName, workHistory[0].ownerBeforeName, workHistory[0].ownerAfterName, workHistory[0].dueBefore, workHistory[0].dueAfter],
  ['owner@example.com', 'staff@example.com', 'owner@example.com', laterDay, futureDay],
);
assert.match(workHistory[0].changedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
const reassignOnly = { action: 'reassign', id: workId, version: 6, values: { owner: 'staff' } };
await request('/api/followups', 'owner', reassignOnly);
const afterReassignOnly = await snapshot();
const reassignedOnly = afterReassignOnly.followups.find(item => item.id === workId);
assert.deepEqual([reassignedOnly.owner, reassignedOnly.due, reassignedOnly.title, reassignedOnly.status], ['staff', futureDay, work.title, '대기']);
await request('/api/followups', 'staff', { ...reassignOnly, version: 7, values: { owner: 'staff' } }, 403);
await request('/api/followups', 'owner', { ...reassignOnly, version: 7 });
assert.equal((await snapshot()).followupRevision, afterReassignOnly.followupRevision);
const [assignmentHistory] = await taskHistory(workId);
assert.deepEqual([assignmentHistory.ownerBefore, assignmentHistory.ownerAfter, assignmentHistory.dueBefore, assignmentHistory.dueAfter],
  ['owner', 'staff', futureDay, futureDay]);

const korea = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' });
const dueAt = offset => korea.format(new Date(Date.now() + offset * 60000)).replace(' ', 'T');
const issue = { accountId: account.id, contractId, title: '알림 확인', priority: '높음', source: '전화', owner: 'staff' };
const otherAccountFields = { name: '다른 고객사', contact: '담당자' };
const dutyPath = '/api/admin/contact-duties';
const registerDuty = async name => (await (await request(dutyPath, 'owner', { name }, 201)).json()).id;
await request(dutyPath, 'staff', { name: '구매 승인' }, 403);
const buyerDuty = await registerDuty('구매 승인');
const contractDuty = await registerDuty('계약과 구매 승인');
const operationsDuty = await registerDuty('서비스 운영');
await request(dutyPath, 'owner', { name: '구매 승인' }, 422);
const buyer = { name: '고객 구매 담당', email: 'buyer@customer.example', dutyId: buyerDuty,
  position: '구매팀장', phone: '02-1234-5678', memo: '구매 요청은 이메일 선호\n월요일 연락 가능' };
const sampleAddress = { postalCode: '04524', baseAddress: '서울특별시 중구 세종대로 110', addressDetail: '시연용 3층' };
const deliverySites = [{ name: '수령 창고', ...sampleAddress },
  { name: '현장 납품처', postalCode: '', baseAddress: '서울특별시 종로구 세종대로 175', addressDetail: '수령 데스크' }];
const secondAccount = await mutate('create', 'account', { ...otherAccountFields, ...sampleAddress, deliverySites, extraContacts: [buyer] }, { expected: 201 });
for (const invalid of [{ ...sampleAddress, postalCode: '1234' }, { ...sampleAddress, baseAddress: '' }, { ...sampleAddress, addressDetail: '가'.repeat(121) }]) {
  await mutate('update', 'account', { ...otherAccountFields, ...invalid }, { id: secondAccount.id, version: 1, expected: 422 });
}
for (const invalid of [null, [{}], [{...deliverySites[0],postalCode:'12'}], [{...deliverySites[0],baseAddress:''}]]) {
  await mutate('update', 'account', { ...otherAccountFields, deliverySites: invalid }, { id: secondAccount.id, version: 1, expected: 422 });
}
const otherAccount = async () => (await snapshot()).accounts.find(item => item.id === secondAccount.id);
assert.deepEqual((await otherAccount()).extraContacts, [{ accountId: secondAccount.id, contactKey: buyer.email, ...buyer, positionId: null, responsibility: '구매 승인' }]);
const contactUpdate = { ...otherAccountFields, extraContacts: [
  { ...buyer, originalKey: buyer.email, email: 'updated@customer.example', dutyId: contractDuty },
  { name: '고객 운영 담당', dutyId: operationsDuty },
] };
await mutate('update', 'account', contactUpdate, { id: secondAccount.id, version: 1, user: 'staff', expected: 403 });
await mutate('update', 'account', contactUpdate, { id: secondAccount.id, version: 1 });
const accountWithContacts = await otherAccount();
assert.deepEqual(accountWithContacts.deliverySites, deliverySites);
for (const [key, value] of Object.entries(sampleAddress)) assert.equal(accountWithContacts[key], value);
await request('/api/quotes', 'staff', { action: 'create', values: { ...quoteFields, recipient: 'extra:updated@customer.example' } }, 422);
assert.deepEqual(accountWithContacts.extraContacts.map(({ email, responsibility }) => [email, responsibility]), [
  ['updated@customer.example', '계약과 구매 승인'], ['', '서비스 운영'],
]);
await mutate('update', 'account', contactUpdate, { id: secondAccount.id, version: 1, expected: 409 });
await mutate('update', 'account', { ...otherAccountFields, industry: '중복으로 저장되면 안 됨', extraContacts: [buyer,
  { ...buyer, email: 'UPDATED@customer.example' }] }, { id: secondAccount.id, version: 2, expected: 422 });
assert.deepEqual(await otherAccount(), accountWithContacts);
await request(dutyPath, 'owner', { id: contractDuty, name: '계약·구매 승인', active: true, version: 1 });
assert.equal((await otherAccount()).extraContacts.find(item => item.dutyId === contractDuty).responsibility, '계약·구매 승인');
await request(dutyPath, 'owner', { id: operationsDuty, name: '서비스 운영', active: false, version: 1 });
await mutate('update', 'account', { ...otherAccountFields, extraContacts: [{ name: '새 담당자', dutyId: operationsDuty }] }, { id: secondAccount.id, version: 2, expected: 422 });
await mutate('update', 'account', { ...otherAccountFields, extraContacts: [{ originalKey: '고객 운영 담당', name: '고객 운영 담당', dutyId: operationsDuty, memo: '기존 업무 유지' }] }, { id: secondAccount.id, version: 2 });
assert.equal((await otherAccount()).extraContacts.find(item => item.dutyId === operationsDuty).memo, '기존 업무 유지');
await mutate('update', 'account', { ...otherAccountFields, extraContacts: [{ name: '새 담당자', responsibility: '미등록 임의 업무' }] }, { id: secondAccount.id, version: 3, expected: 422 });
await mutate('create', 'ticket', { ...issue, accountId: secondAccount.id, due: dueAt(30) }, { expected: 422 });
const overdue = await mutate('create', 'ticket', { ...issue, due: dueAt(-5) }, { expected: 201 });
const approaching = await mutate('create', 'ticket', { ...issue, due: dueAt(30) }, { expected: 201 });
await mutate('create', 'ticket', { ...issue, due: dueAt(100) }, { expected: 201 });
await request('/api/jobs/ticket-alerts', 'staff', {}, 403);
const firstScan = await (await request('/api/jobs/ticket-alerts', null, {})).json();
assert.equal(firstScan.created, 2);
const repeatedScan = await (await request('/api/jobs/ticket-alerts', null, {})).json();
assert.equal(repeatedScan.created, 0);
const { alerts } = await snapshot('staff');
assert.equal(alerts.find(item => item.ticketId === overdue.id).severity, 'overdue');
assert.equal(alerts.find(item => item.ticketId === approaching.id).severity, 'due-soon');
assert.equal((await snapshot()).tickets.find(item => item.id === approaching.id).contractId, contractId);
assert.equal((await snapshot()).alerts.length, 0);
assert.equal((await snapshot()).alertsLastJob, repeatedScan.checkedAt);
await request('/api/alerts', 'owner', { id: alerts[0].id }, 404);
await request('/api/alerts', 'staff', { id: alerts[0].id });
assert.ok((await snapshot('staff')).alerts.find(item => item.id === alerts[0].id).readAt);

const importCsv = (kind, mode, csv, user = 'owner', expected = 200) => request('/api/admin/import', user, { kind, mode, csv }, expected);
const accountCsv = '\uFEFF회사명,대표연락처,이메일,업종\r\n"파일,고객사",김하나,import@example.com,제조\r\n"파일,고객사",김두나,,제조\r\n';
await importCsv('account', 'preview', accountCsv, 'staff', 403);
await request('/api/admin/backup', 'staff', undefined, 403);
await request('/api/admin/state', 'staff', undefined, 403);
const beforeImport = (await snapshot()).accounts.length;
const preview = await (await importCsv('account', 'preview', accountCsv)).json();
assert.equal(preview.eligible, 1);
assert.equal(preview.duplicates, 1);
assert.equal((await snapshot()).accounts.length, beforeImport);
const invalid = '회사명,대표연락처,이메일\n파일고객둘,김하나,bad-email\n파일고객셋,박하나,valid@example.com';
assert.equal((await (await importCsv('account', 'preview', invalid)).json()).errors, 1);
await importCsv('account', 'apply', invalid, 'owner', 422);
assert.equal((await snapshot()).accounts.length, beforeImport);
assert.deepEqual(await (await importCsv('account', 'apply', accountCsv)).json(), { created: 1, duplicates: 1 });
assert.deepEqual(await (await importCsv('account', 'apply', accountCsv)).json(), { created: 0, duplicates: 2 });
await importCsv('account', 'preview', '회사명,대표연락처\n"닫히지 않은 큰따옴표,김하나', 'owner', 422);
const leadCsv = '회사명,이름,이메일,다음연락일,문의내용\n파일리드,오하나,import-lead@example.com,2027-03-01,"첫 줄\n둘째 ""인용"""';
const importedLead = await Promise.all([1, 2].map(async () => (await importCsv('lead', 'apply', leadCsv)).json()));
assert.equal(importedLead.reduce((sum, record) => sum + record.created, 0), 1);
const csvLead = (await snapshot()).leads.find(row => row.company === '파일리드');
assert.equal(csvLead.source, 'CSV 가져오기');
assert.equal(csvLead.note, '첫 줄\n둘째 "인용"');
assert.equal(Object.hasOwn(csvLead, 'importKey'), false);

const meetingWeek = '2025-12-29';
const meetingPath = '/api/weekly-meetings';
const weeklyExportPath = `${meetingPath}/export?week=${meetingWeek}`;
const weekly = async (week = meetingWeek, user = 'owner') =>
  (await request(`${meetingPath}?week=${week}`, user)).json();
await request(meetingPath, null, undefined, 401);
await request(weeklyExportPath, null, undefined, 401);
await request(weeklyExportPath, 'owner', undefined, 409);
await request(`${meetingPath}?week=2025-12-30`, 'owner', undefined, 422);
const currentWeek = await (await request(meetingPath)).json();
assert.equal(new Date(`${currentWeek.week}T00:00:00Z`).getUTCDay(), 1);
assert.equal(currentWeek.week <= (await snapshot()).date.slice(0, 10), true);

const weekLead = await mutate('create', 'lead', { ...leadFields, source: '소개', owner: 'staff' }, { expected: 201 });
await DB.prepare('UPDATE leads SET date = ? WHERE id = ?').bind('2025-12-29T00:00:00', weekLead.id).run();
await DB.prepare('UPDATE leads SET date = ? WHERE id = ?').bind('2025-12-28T23:59:59', lead.id).run();
await DB.prepare('UPDATE deals SET closedAt = ? WHERE id = ?').bind('2025-12-28T23:59:59', deal.id).run();
await DB.prepare('UPDATE deals SET closedAt = ? WHERE id = ?').bind('2026-01-04T23:59:59', staffDeal.id).run();
const lostFields = { ...dealFields, name: '주간 거래 무산 검증', amount: 30, stage: '실주', outcome: '타사 제안 채택' };
const lost = await mutate('create', 'deal', lostFields, { expected: 201 });
await mutate('update', 'deal', lostFields, { id: lost.id, version: 1 });
await DB.prepare('UPDATE deals SET closedAt = ? WHERE id = ?').bind('2026-01-04T23:59:59', lost.id).run();
const nextWeek = await mutate('create', 'deal', { ...dealFields, name: '다음 주 검증' }, { expected: 201 });
await mutate('update', 'deal', dealFields, { id: nextWeek.id, version: 1 });
await DB.prepare('UPDATE deals SET closedAt = ? WHERE id = ?').bind('2026-01-05T00:00:00', nextWeek.id).run();

const report = await weekly();
assert.equal(report.previous, '2025-12-22');
assert.equal(report.weekEnd, '2026-01-04');
assert.equal(report.previousEnd, '2025-12-28');
assert.equal(report.minutes, null);
assert.deepEqual(report.members.find(member => member.id === 'staff').selected, { leads: 1, won: 1, lost: 0, wonAmount: 40, lostAmount: 0 });
assert.deepEqual(report.members.find(member => member.id === 'owner').selected, { leads: 0, won: 0, lost: 1, wonAmount: 0, lostAmount: 30 });
assert.deepEqual(report.members.find(member => member.id === 'owner').previous, { leads: 1, won: 1, lost: 0, wonAmount: 2100, lostAmount: 0 });
assert.deepEqual(report.records.map(({ id, owner, metric, amount }) => [id, owner, metric, amount]).sort(), [
  [weekLead.id, 'staff', 'leads', 0], [staffDeal.id, 'staff', 'won', 40], [lost.id, 'owner', 'lost', 30],
].sort());
assert.equal((await weekly('2026-01-05')).members.find(member => member.id === 'owner').selected.won, 1);

const firstMinutes = { week: meetingWeek, version: 0, minutes: '주간 회의\n• 의사결정자에게 제안서 전달' };
await request(meetingPath, 'owner', firstMinutes, 403, 'https://other.example');
const minutesAttempts = await Promise.allSettled([request(meetingPath, 'owner', firstMinutes), request(meetingPath, 'staff', firstMinutes)]);
assert.equal(minutesAttempts.filter(attempt => attempt.status === 'fulfilled').length, 1);
assert.match(String(minutesAttempts.find(attempt => attempt.status === 'rejected').reason), /다른 사용자가 먼저 저장/);
assert.equal((await weekly(meetingWeek, 'staff')).minutes.minutes, firstMinutes.minutes);
await request(meetingPath, 'staff', { ...firstMinutes, version: 1, minutes: '수정한 회의록' });
await request(meetingPath, 'owner', { ...firstMinutes, version: 1 }, 409);
assert.equal((await weekly()).minutes.minutes, '수정한 회의록');

const meetingAction = { targetKind: 'meeting', targetId: meetingWeek, owner: 'staff', title: '제안서 후속 연락', due: '2026-01-02' };
const taskPath = '/api/followups';
await request(taskPath, 'staff', { action: 'create', values: { ...meetingAction, owner: 'owner' } }, 403);
const { id: meetingActionId } = await (await request(taskPath, 'owner', { action: 'create', values: meetingAction }, 201)).json();
await request(taskPath, 'owner', {action:'create',values:{...meetingAction,title:'제안서후속 연락'}},409);
const updateTask = (action, version, values = {}, user = 'staff', expected = 200) =>
  request(taskPath, user, { action, id: meetingActionId, version, values }, expected);
await updateTask('update', 1, { ...meetingAction, due: '2026-01-05' });
await updateTask('update', 1, meetingAction, 'owner', 409);
await updateTask('complete', 2);
let savedTask = (await snapshot('staff')).followups.find(item => item.id === meetingActionId);
assert.equal(savedTask.status, '완료');
assert.ok(savedTask.completedAt);
await updateTask('reopen', 3);
await updateTask('cancel', 4);
assert.equal((await snapshot()).followups.find(item => item.id === meetingActionId).status, '취소');
await updateTask('reopen', 5);
savedTask = (await snapshot()).followups.find(item => item.id === meetingActionId);
assert.deepEqual([savedTask.targetKind, savedTask.targetId, savedTask.owner, savedTask.due, savedTask.status],
  ['meeting', meetingWeek, 'staff', '2026-01-05', '대기']);
const meetingHistory = await taskHistory(meetingActionId);
assert.deepEqual(meetingHistory.map(event => [event.version, event.statusBefore, event.statusAfter]), [
  [6, '취소', '대기'], [5, '대기', '취소'], [4, '완료', '대기'], [3, '대기', '완료'], [2, '대기', '대기'],
]);
assert.deepEqual([meetingHistory[4].actorName, meetingHistory[4].dueBefore, meetingHistory[4].dueAfter],
  ['staff@example.com', '2026-01-02', '2026-01-05']);

env.SALESINFO_STAFF_EMAILS = '';
await request('/api/workspace', 'staff', undefined, 403);
const reassigned = await (await request('/api/web-inquiries', null, { ...inquiry, submissionId: 'revoked-staff-intake' }, 201, origin, { 'X-Salesinfo-Intake-Key': key })).json();
data = await snapshot();
assert.equal(data.leads.find(item => item.id === reassigned.id).owner, 'owner');
assert.equal(data.members.some(member => member.id === 'staff'), false);
assert.equal((await weekly()).members.find(member => member.id === 'staff').active, 0);
env.SALESINFO_STAFF_EMAILS = 'staff@example.com';
assert.equal((await snapshot('staff')).user.role, 'member');

const finalize = async (week, version, user = 'owner', expected = 200) =>
  (await request(meetingPath, user, { action: 'finalize', week, version }, expected)).json();
await finalize(meetingWeek, 2, 'staff', 403);
await finalize(meetingWeek, 1, 'owner', 409);
assert.equal((await weekly()).finalized, null);

const priorWeek = '2025-12-22';
await request(taskPath, 'owner', { action: 'create', values: { ...meetingAction, targetId: priorWeek, title: '이월 업무' } }, 201);
const priorArchive = (await finalize(priorWeek, 0)).report;
assert.equal(priorArchive.minutes, null);
assert.equal(priorArchive.records.find(item => item.id === deal.id).owner, 'owner');
await request(meetingPath, 'owner', { week: priorWeek, version: 0, minutes: '확정 뒤 추가' }, 409);
const crmBefore = await snapshot();
const priorDeal = crmBefore.deals.find(item => item.id === deal.id);
await mutate('update', 'deal', { ...priorDeal, owner: 'staff' }, { id: priorDeal.id, version: priorDeal.version });
assert.deepEqual((await weekly()).members.find(member => member.id === 'owner').previous,
  priorArchive.members.find(member => member.id === 'owner').selected);
assert.deepEqual((await weekly()).previousRecords, priorArchive.records);

const closingAttempts = await Promise.all([finalize(meetingWeek, 2), finalize(meetingWeek, 2)]);
assert.equal(closingAttempts.filter(attempt => attempt.created).length, 1);
const finalReport = closingAttempts[0].report;
assert.deepEqual(closingAttempts[1].report, finalReport);
assert.equal(finalReport.minutes.minutes, '수정한 회의록');
assert.equal(finalReport.finalized.by, 'owner@example.com');
assert.ok(finalReport.finalized.at);
assert.deepEqual(finalReport.previousRecords, priorArchive.records);
const frozenLead = finalReport.records.find(item => item.id === weekLead.id);
const frozenDeal = finalReport.records.find(item => item.id === staffDeal.id);
assert.deepEqual([frozenLead.owner, frozenLead.state, frozenLead.source], ['staff', '신규', '소개']);
assert.deepEqual([frozenDeal.owner, frozenDeal.state, frozenDeal.amount, frozenDeal.happened], ['staff', '수주', 40, '2026-01-04T23:59:59']);
await request(meetingPath, 'owner', { ...firstMinutes, version: 2, minutes: '확정 뒤 수정' }, 409);
const weeklyExport = await request(weeklyExportPath, 'staff');
assert.match(weeklyExport.headers.get('Content-Type'), /spreadsheetml\.sheet/);
assert.match(weeklyExport.headers.get('Content-Disposition'), /salesinfo-weekly-2025-12-29\.xlsx/);
const workbookBefore = Buffer.from(await weeklyExport.arrayBuffer());
assert.equal(workbookBefore.readUInt32LE(0), 0x04034B50);
for (const text of ['담당자별 실적', '리드·거래', '수정한 회의록', '후속 업무', '제안서 후속 연락', '이월 업무', '400000']) {
  assert.ok(workbookBefore.includes(Buffer.from(text)), text);
}

// The stored snapshot keeps its original stage. Both the metric and stage in Excel use the display name.
assert.equal(finalReport.records.find(item => item.id === lost.id).state, '실주');
const weeklySheets = await readExcelFile(new Blob([workbookBefore]), { worker: false });
const metricHeaders = weeklySheets.find(sheet => sheet.sheet === '담당자별 실적').data[0];
for (const period of ['선택 주', '전주']) {
  assert.ok(metricHeaders.includes(period + ' 거래 무산(건)'));
  assert.ok(metricHeaders.includes(period + ' 거래 무산 금액(원)'));
}
const lostRow = weeklySheets.find(sheet => sheet.sheet === '리드·거래').data.find(row => row[2] === lost.id);
assert.deepEqual([lostRow[1], lostRow[6], lostRow[8], lostRow[11]], ['거래 무산', '거래 무산', 300000, lostFields.outcome]);

const liveLead = crmBefore.leads.find(item => item.id === weekLead.id);
const liveDeal = crmBefore.deals.find(item => item.id === staffDeal.id);
const liveLost = crmBefore.deals.find(item => item.id === lost.id);
await mutate('update', 'lead', { ...liveLead, owner: 'owner' }, { id: liveLead.id, version: liveLead.version });
await mutate('update', 'deal', { ...liveDeal, owner: 'owner', stage: '협상' }, { id: liveDeal.id, version: liveDeal.version });
await mutate('update', 'deal', { ...liveLost, stage: '수주' }, { id: liveLost.id, version: liveLost.version });
const crmAfter = await snapshot();
assert.equal(crmAfter.leads.find(item => item.id === liveLead.id).owner, 'owner');
assert.equal(crmAfter.deals.find(item => item.id === liveDeal.id).closedAt, null);
assert.equal(crmAfter.deals.find(item => item.id === liveLost.id).stage, '수주');
assert.deepEqual(await weekly(meetingWeek, 'staff'), finalReport);
assert.deepEqual((await weekly('2026-01-05')).members.find(member => member.id === 'staff').previous,
  finalReport.members.find(member => member.id === 'staff').selected);
assert.deepEqual((await weekly('2026-01-05')).previousRecords, finalReport.records);
await updateTask('complete', 6);
assert.equal((await snapshot()).followups.find(item => item.id === meetingActionId).status, '완료');
await request(taskPath, 'owner', { action: 'create', values: { ...meetingAction, title: '확정 이후 추가' } }, 201);
const newMeetingTask={...meetingAction,title:'다음 회의 안건 점검',targetId:'2026-01-12',due:'2026-01-13'};
const addMeetingTask=async title=>(await request(taskPath,'owner',{action:'create',values:{...newMeetingTask,title}},201)).json();
const firstMeetingTask=await addMeetingTask(newMeetingTask.title);
await request(taskPath,'staff',{action:'complete',id:firstMeetingTask.id,version:1,values:{}});
const nextMeetingTask=await addMeetingTask(newMeetingTask.title);
await request(taskPath,'staff',{action:'reopen',id:firstMeetingTask.id,version:2,values:{}},409);
const distinctMeetingTask=await addMeetingTask('납기 확인');
await request(taskPath,'staff',{action:'update',id:distinctMeetingTask.id,version:1,values:newMeetingTask},409);
assert.equal((await snapshot()).followups.find(t=>t.id===nextMeetingTask.id).status,'대기');
assert.equal((await finalize(meetingWeek, 2)).created, false);
assert.deepEqual(Buffer.from(await (await request(weeklyExportPath)).arrayBuffer()), workbookBefore);

const staffPath = '/api/admin/staff';
const staffChange = async (user, payload, expected = 200) => (await request(staffPath, user, payload, expected)).json();
await staffChange('staff', undefined, 403);
const newSalesUser = { email: ' NewRep@Example.com ', role: 'member', action: 'create' };
assert.equal((await staffChange('owner', newSalesUser, 201)).people.find(person => person.email === 'newrep@example.com').linked, 0);
await staffChange('owner', { ...newSalesUser, email: 'owner@example.com' }, 422);
await staffChange('owner', { ...newSalesUser, role: 'admin' }, 422);
await staffChange('owner', newSalesUser, 409);
assert.equal((await snapshot()).members.some(person => person.id === 'newrep'), false);
assert.equal((await snapshot('newrep')).user.role, 'member');
assert.ok((await staffChange('owner')).people.find(person => person.email === 'newrep@example.com').lastSeenAt);
const differentIdentity = await worker.fetch(new Request(`${origin}/api/workspace`, {
  headers: { 'oai-authenticated-user-id': 'different-id', 'oai-authenticated-user-email': 'newrep@example.com' },
}), env);
assert.equal(differentIdentity.status, 403);
const newRepLead = await mutate('create', 'lead', { ...leadFields, owner: 'newrep' }, { user: 'newrep', expected: 201 });
const proposedLead = { ...leadFields, status: '신규', owner: 'staff' };
await mutate('update', 'lead', proposedLead, { id: newRepLead.id, version: 1, user: 'newrep', expected: 403 });
await staffChange('newrep', { ...newSalesUser, action: 'update', enabled: true, version: 1 }, 403);
const accessUpdate = { ...newSalesUser, action: 'update', role: 'manager', enabled: true, version: 1 };
await staffChange('owner', accessUpdate);
assert.equal((await snapshot('newrep')).user.role, 'manager');
await staffChange('newrep', undefined, 403);
await request('/api/admin/backup', 'newrep', undefined, 403);
await finalize(meetingWeek, 2, 'newrep', 403);
await mutate('update', 'lead', proposedLead, { id: newRepLead.id, version: 1, user: 'newrep' });
assert.equal((await snapshot()).leads.find(item => item.id === newRepLead.id).owner, 'staff');

const pendingManagerQuote = await (await request('/api/quotes', 'owner', { action: 'create', values: quoteFields }, 201)).json();
const managerQuote = (action, version, user, expected) => request('/api/quotes', user, {
  action, id: pendingManagerQuote.id, version, values: {},
}, expected);
await managerQuote('submit', 1, 'owner');
await managerQuote('approve', 2, 'staff', 403);
await managerQuote('approve', 2, 'newrep');
assert.equal((await snapshot()).quotes.find(item => item.id === pendingManagerQuote.id).status, '승인');

const sendPath = '/api/quotes/send';
const editedMail = { subject: '[수정] 12월 견적 검토 요청', message: '안녕하세요, 담당자님.\n\n첨부 PDF에서 금액을 확인해 주세요.\n검토 범위: <설치> & 운영 지원' };
const primaryMail = { id: quote.id, version: 6, confirmed: true, ...editedMail };
const managerMail = { id: pendingManagerQuote.id, version: 3, confirmed: true };
const pdfPath = `/quotes/${quote.id}/pdf`;
const messagePath = `/api/quotes/email?quote=${quote.id}`;
await request(`/quotes/${additionalQuote.id}/pdf`, 'owner', undefined, 409);
const previewPdf = await request(pdfPath);
assert.equal(previewPdf.headers.get('content-type'), 'application/pdf');
assert.equal(previewPdf.headers.get('content-disposition'), `inline; filename="salesINFO-${quote.id}.pdf"`);
const previewBytes = Buffer.from(await previewPdf.arrayBuffer());
assert.equal(previewBytes.subarray(0, 5).toString('ascii'), '%PDF-');
async function assertSavedPdf(delivery) {
  const response = await request(`${pdfPath}?delivery=${delivery.id}`);
  assert.equal(Buffer.compare(Buffer.from(await response.arrayBuffer()), previewBytes), 0);
}
await request(sendPath, 'owner', { id: additionalQuote.id, version: 3, confirmed: true }, 409);
await request(sendPath, 'owner', { ...primaryMail, confirmed: false }, 422);
await request(sendPath, 'staff', primaryMail, 403);
await request(sendPath, 'owner', primaryMail, 503);
const fetchBeforeQuoteMail = globalThis.fetch;
const providerCalls = [];
const providerReplies = [new Error('provider timeout'), { status: 200 }, { status: 422 }, { status: 200 }];
globalThis.fetch = async (url, init) => {
  providerCalls.push({ url, key: init.headers['Idempotency-Key'], content: JSON.parse(init.body) });
  const reply = providerReplies.shift();
  if (reply instanceof Error) throw reply;
  return Response.json({ id: `mock-receipt-${providerCalls.length}` }, { status: reply.status });
};
let simulatedMail;
let personalTemplate;
let inactiveSharedTemplate;
let defaultSharedTemplate;
let sentTemplate;
const renamedSharedTemplate = '공용 견적 검토 개정';
const templatePath = '/api/quotes/email-templates';
const sharedTemplatePath = '/api/admin/quote-email-templates';
const defaultSharedPath = `${sharedTemplatePath}/default`;
const templateDraft = { name: '견적 검토 요청', subject: '[{{고객사명}}] 견적 검토', message: '{{수신 담당자}}님, 안녕하세요.\n\n견적 금액은 {{견적 금액}}입니다.' };
try {
  env.SALESINFO_LOCAL_QUOTE_MAIL = true;
  await request(messagePath, null, undefined, 401);
  await request(messagePath, 'staff', undefined, 403);
  const initialMail = await (await request(messagePath)).json();
  assert.match(initialMail.subject, /^\[salesINFO 견적서\]/);
  assert.match(initialMail.message, /40,700원/);
  assert.equal(initialMail.locked, false);
  assert.deepEqual(initialMail.templates, []);
  await request(templatePath, null, templateDraft, 401);
  await request(templatePath, 'owner', { ...templateDraft, subject: '{{잘못된 변수}}' }, 422);
  personalTemplate = await (await request(templatePath, 'owner', templateDraft, 201)).json();
  await request(templatePath, 'owner', { ...templateDraft, name: '견적  검토 요청' }, 409);
  assert.deepEqual((await (await request(messagePath)).json()).templates, [personalTemplate]);
  assert.deepEqual((await (await request(messagePath, 'newrep')).json()).templates, []);
  const applyTemplatePath = `${messagePath}&template=${personalTemplate.id}`;
  await request(applyTemplatePath, 'newrep', undefined, 404);
  assert.deepEqual(await (await request(applyTemplatePath)).json(), {
    subject: `[${approved.customerName}] 견적 검토`,
    message: `${approved.customerContact}님, 안녕하세요.\n\n견적 금액은 40,700원입니다.`,
    template: { ...personalTemplate, kind: 'personal', version: 1 },
  });
  await request(sharedTemplatePath, 'newrep', undefined, 403);
  await request(sharedTemplatePath, 'newrep', templateDraft, 403);
  await request(sharedTemplatePath, 'owner', { ...templateDraft, message: '{{잘못된 변수}}' }, 422);
  const shared = await (await request(sharedTemplatePath, 'owner', templateDraft, 201)).json();
  await request(sharedTemplatePath, 'owner', { ...templateDraft, name: '견적  검토 요청' }, 409);
  const sharedEdit = { ...templateDraft, ...shared, name: '공용 견적 검토',
    subject: '[{{고객사명}}] 공용 검토 요청', message: '{{수신 담당자}}님께\n금액: {{견적 금액}}', active: true, version: 1 };
  await request(sharedTemplatePath, 'owner', sharedEdit);
  await request(sharedTemplatePath, 'owner', sharedEdit, 409);
  inactiveSharedTemplate = await (await request(sharedTemplatePath, 'owner', { ...templateDraft, name: '중지된 공용 문구' }, 201)).json();
  await request(sharedTemplatePath, 'owner', { ...templateDraft, ...inactiveSharedTemplate, name: '중지된 공용 문구', active: false, version: 1 });
  const { templates: allSharedTemplates } = await (await request(sharedTemplatePath)).json();
  assert.deepEqual(allSharedTemplates.map(({ id, active }) => [id, active]), [[shared.id, 1], [inactiveSharedTemplate.id, 0]]);
  const otherActorMail = await (await request(messagePath, 'newrep')).json();
  assert.deepEqual(otherActorMail.templates, []);
  assert.deepEqual(otherActorMail.sharedTemplates, [{ id: shared.id, name: sharedEdit.name }]);
  assert.deepEqual(await (await request(`${messagePath}&template=${shared.id}`, 'newrep')).json(), {
    subject: `[${approved.customerName}] 공용 검토 요청`,
    message: `${approved.customerContact}님께\n금액: 40,700원`,
    template: { id: shared.id, name: sharedEdit.name, kind: 'shared', version: 2 },
  });
  await request(`${messagePath}&template=${inactiveSharedTemplate.id}`, 'owner', undefined, 404);
  const alternative = await (await request(sharedTemplatePath, 'owner', { ...templateDraft, name: '공용 재안내', subject: '[{{고객사명}}] 재안내' }, 201)).json();
  await request(defaultSharedPath, 'newrep', { ...shared, enabled: true }, 403);
  await request(defaultSharedPath, 'owner', { ...inactiveSharedTemplate, enabled: true }, 422);
  await request(defaultSharedPath, 'owner', { ...shared, enabled: true });
  const initialShared = await (await request(messagePath, 'newrep')).json();
  assert.deepEqual([initialShared.defaultTemplateId, initialShared.subject, initialShared.message],
    [shared.id, `[${approved.customerName}] 공용 검토 요청`, `${approved.customerContact}님께\n금액: 40,700원`]);
  await request(defaultSharedPath, 'owner', { ...alternative, enabled: true });
  const readDefaults = async () => (await (await request(sharedTemplatePath)).json()).templates.filter(item => item.isDefault).map(item => item.id);
  assert.deepEqual(await readDefaults(), [alternative.id]);
  assert.equal((await (await request(messagePath)).json()).subject, `[${approved.customerName}] 재안내`);
  await request(defaultSharedPath, 'owner', { ...shared, enabled: false });
  assert.deepEqual(await readDefaults(), [alternative.id]);
  await request(defaultSharedPath, 'owner', { ...alternative, enabled: false });
  assert.equal((await (await request(messagePath)).json()).defaultTemplateId, '');
  await request(defaultSharedPath, 'owner', { ...alternative, enabled: true });
  await request(sharedTemplatePath, 'owner', { ...templateDraft, ...alternative, name: '공용 재안내',
    subject: '[{{고객사명}}] 재안내', active: false, version: 1 });
  assert.deepEqual(await readDefaults(), []);
  const fallbackDraft = await (await request(messagePath)).json();
  assert.deepEqual([fallbackDraft.defaultTemplateId, fallbackDraft.subject, fallbackDraft.message], ['', initialMail.subject, initialMail.message]);
  await request(defaultSharedPath, 'owner', { ...shared, enabled: true });
  defaultSharedTemplate = shared;
  sentTemplate = { ...initialShared.template, subject: sharedEdit.subject, message: sharedEdit.message };
  await request(sendPath, 'owner', { ...primaryMail, subject: '줄바꿈\n제목' }, 422);
  await request(sendPath, 'owner', { ...primaryMail, message: ' \n ' }, 422);
  await request(sendPath, 'owner', { ...primaryMail, template: { id: shared.id, version: 1 } }, 409);
  simulatedMail = await (await request(sendPath, 'owner', { ...primaryMail, template: initialShared.template })).json();
  assert.equal(simulatedMail.status, 'simulated');
  await request(sharedTemplatePath, 'owner', { ...sharedEdit, version: 2, name: renamedSharedTemplate,
    subject: '새 제목', message: '새 본문' });
  await assertSavedPdf(simulatedMail);
  await request(`/quotes/${pendingManagerQuote.id}/pdf?delivery=${simulatedMail.id}`, 'owner', undefined, 404);
  const simulatedHistory = (await snapshot()).quoteDeliveries.find(item => item.id === simulatedMail.id);
  assert.equal(simulatedHistory.hasPdf, 1);
  assert.equal(simulatedHistory.hasMessage, 1);
  assert.equal(simulatedHistory.templateName, sentTemplate.name);
  assert.ok(!Object.hasOwn(simulatedHistory, 'attachmentPdf'));
  assert.ok(!Object.hasOwn(simulatedHistory, 'message'));
  assert.ok(!Object.hasOwn(simulatedHistory, 'templateSnapshot'));
  const sentMessage = await (await request(`${messagePath}&delivery=${simulatedMail.id}`)).json();
  assert.deepEqual(sentMessage, { id: simulatedMail.id, recipient: account.email, status: 'simulated', ...editedMail, hasPdf: 1, template: sentTemplate });
  await request(`/api/quotes/email?quote=${pendingManagerQuote.id}&delivery=${simulatedMail.id}`, 'owner', undefined, 404);
  await request(messagePath, 'owner', undefined, 409);
  assert.deepEqual(await (await request(sendPath, 'owner', primaryMail)).json(), simulatedMail);
  assert.equal(providerCalls.length, 0);
  delete env.SALESINFO_LOCAL_QUOTE_MAIL;
  env.RESEND_API_KEY = 'mock-quote-mail-key';
  env.SALESINFO_MAIL_FROM = 'quotes@example.test';
  const uncertainMail = await (await request(sendPath, 'owner', primaryMail)).json();
  assert.equal(uncertainMail.status, 'uncertain');
  assert.deepEqual(await (await request(messagePath)).json(), { ...editedMail, locked: true, legacy: false });
  await request(applyTemplatePath, 'owner', undefined, 409);
  await request(sendPath, 'owner', { ...primaryMail, message: '재확인 중 수정' }, 409);
  const acceptedMail = await (await request(sendPath, 'owner', primaryMail)).json();
  assert.equal(acceptedMail.status, 'accepted');
  assert.equal(uncertainMail.id, acceptedMail.id);
  assert.deepEqual(await (await request(sendPath, 'owner', primaryMail)).json(), acceptedMail);
  assert.equal(providerCalls.length, 2);
  assert.deepEqual(providerCalls[0], providerCalls[1]);
  assert.equal(providerCalls[0].url, 'https://api.resend.com/emails');
  const deliveredContent = providerCalls[0].content;
  assert.deepEqual(deliveredContent.to, [account.email]);
  assert.equal(deliveredContent.subject, editedMail.subject);
  assert.equal(deliveredContent.text, editedMail.message);
  const attachment = deliveredContent.attachments[0];
  assert.equal(attachment.filename, `salesINFO-${quote.id}.pdf`);
  assert.equal(Buffer.compare(Buffer.from(attachment.content, 'base64'), previewBytes), 0);
  await assertSavedPdf(acceptedMail);
  const failedMail = await (await request(sendPath, 'owner', { ...managerMail, ...editedMail, template: { id: personalTemplate.id, version: 1 } })).json();
  assert.equal(failedMail.status, 'failed');
  const retryDraft = await (await request(`/api/quotes/email?quote=${pendingManagerQuote.id}`)).json();
  assert.equal(retryDraft.defaultTemplateId, '');
  assert.equal(retryDraft.subject, providerCalls[2].content.subject);
  assert.deepEqual(retryDraft.template, { ...personalTemplate, kind: 'personal', version: 1, deliveryId: failedMail.id });
  const successAfterFailure = await (await request(sendPath, 'owner', { ...managerMail,
    subject: retryDraft.subject, message: retryDraft.message, template: { deliveryId: failedMail.id } })).json();
  assert.equal(successAfterFailure.status, 'accepted');
  assert.notEqual(successAfterFailure.id, failedMail.id);
  assert.equal(providerReplies.length, 0);
  assert.deepEqual((await (await request(`/api/quotes/email?quote=${pendingManagerQuote.id}&delivery=${successAfterFailure.id}`)).json()).template,
    { ...personalTemplate, kind: 'personal', version: 1, subject: templateDraft.subject, message: templateDraft.message });
  assert.deepEqual((await snapshot()).quoteDeliveries.filter(item => item.quoteId === pendingManagerQuote.id).map(item => item.status), ['accepted', 'failed']);
} finally {
  delete env.SALESINFO_LOCAL_QUOTE_MAIL;
  delete env.RESEND_API_KEY;
  delete env.SALESINFO_MAIL_FROM;
  globalThis.fetch = fetchBeforeQuoteMail;
}

await request('/api/inquiry-routes', 'owner', { mapping: { 기타: 'newrep' } });
await staffChange('owner', { ...accessUpdate, enabled: false, version: 2 });
await staffChange('owner', accessUpdate, 409);
await request('/api/workspace', 'newrep', undefined, 403);
assert.equal((await snapshot()).members.some(person => person.id === 'newrep'), false);
const disabledRouteLead = await (await request('/api/web-inquiries', 'owner', {
  ...inquiry, topic: '기타', submissionId: 'deactivated-staff-route',
}, 201)).json();
assert.equal((await snapshot()).leads.find(item => item.id === disabledRouteLead.id).owner, 'owner');
await staffChange('owner', { ...accessUpdate, role: 'member', enabled: true, version: 3 });
assert.equal((await snapshot('newrep')).user.role, 'member');

const backupResponse = await request('/api/admin/backup');
assert.match(backupResponse.headers.get('Content-Disposition'), /salesinfo-recovery-\d{4}-\d{2}-\d{2}\.json/);
const backup = await backupResponse.json();
assert.equal(Object.hasOwn(backup.tables, 'operation_settings'), false);
assert.equal(JSON.stringify(backup).includes(key), false);
const adminState = await (await request('/api/admin/state')).json();
assert.ok(adminState.backupLastAt);
assert.ok(adminState.audit.some(item => item.action === 'CSV 가져오기'));
assert.ok(adminState.audit.some(item => item.detail === '고객사 1건 추가 · 1건 중복'));
assert.ok(adminState.audit.some(item => item.action === '복구용 백업 내보내기'));
assert.ok(adminState.audit.some(item => item.action === '웹 문의 배정 규칙 수정'));

const recovered = openLocalSqlite();
const empty = openLocalSqlite();
const previousBackup = openLocalSqlite();
const archiveBackup = openLocalSqlite();
const staffBackup = openLocalSqlite();
const signupBackup = openLocalSqlite();
const recordsBackup = openLocalSqlite();
const archiveActionsBackup = openLocalSqlite();
const followupHistoryBackup = openLocalSqlite();
const legacyContactsBackup = openLocalSqlite();
const contactTextBackup = openLocalSqlite();
const preRecipientBackup = openLocalSqlite();
const prePdfBackup = openLocalSqlite();
const preMessageBackup = openLocalSqlite();
const preTemplateBackup = openLocalSqlite();
const preCatalogBackup = openLocalSqlite();
const preCatalogHistoryBackup = openLocalSqlite();
const prePositionBackup = openLocalSqlite();
const preClassificationBackup = openLocalSqlite();
const preSharedTemplatesBackup = openLocalSqlite();
const preDefaultTemplateBackup = openLocalSqlite();
const preDeliverySnapshotBackup = openLocalSqlite();
const preAddressBackup = openLocalSqlite();
try {
  const counts = restoreIntoEmptyDatabase(recovered, backup);
  assert.equal(counts.tickets, backup.tables.tickets.length);
  const restoredContact = recovered.prepare(`SELECT d.name, c.position, c.phone, c.memo FROM contacts c
    JOIN contact_duties d ON d.id = c.dutyId WHERE c.accountId = ? AND c.contactKey = ?`).get(secondAccount.id, 'updated@customer.example');
  assert.deepEqual([restoredContact.name, restoredContact.position, restoredContact.phone, restoredContact.memo], ['계약·구매 승인', buyer.position, buyer.phone, buyer.memo]);
  assert.equal(recovered.prepare('SELECT recipientPhone FROM quotes WHERE id = ?').get(additionalQuote.id).recipientPhone, '02-5555-9876');
  const restoredDelivery = recovered.prepare('SELECT status, attachmentPdf, subject, message, templateSnapshot FROM quote_deliveries WHERE id = ?').get(simulatedMail.id);
  assert.equal(restoredDelivery.status, 'simulated');
  assert.equal(restoredDelivery.subject, editedMail.subject);
  assert.equal(restoredDelivery.message, editedMail.message);
  assert.deepEqual(JSON.parse(restoredDelivery.templateSnapshot), sentTemplate);
  assert.equal(Buffer.compare(Buffer.from(restoredDelivery.attachmentPdf, 'base64'), previewBytes), 0);
  const restoredTemplate = recovered.prepare('SELECT owner, subject, message FROM quote_email_templates WHERE id = ?').get(personalTemplate.id);
  assert.deepEqual({ ...restoredTemplate }, { owner: 'owner', subject: templateDraft.subject, message: templateDraft.message });
  assert.equal(recovered.prepare('SELECT active FROM shared_quote_email_templates WHERE id = ?').get(inactiveSharedTemplate.id).active, 0);
  assert.equal(recovered.prepare('SELECT templateId FROM shared_quote_email_default WHERE id = 1').get().templateId, defaultSharedTemplate.id);
  assert.equal(recovered.prepare('SELECT unitPrice FROM catalog_items WHERE id = ?').get(catalogItem.id).unitPrice, 230000);
  assert.deepEqual(recovered.prepare(`SELECT version, actorId, actorName, changedAt, source, unitPriceBefore, unitPriceAfter, activeBefore, activeAfter
    FROM catalog_item_history WHERE itemId = ? ORDER BY version DESC`).all(catalogItem.id).map(row => ({ ...row })), loggedCatalogChanges);
  assert.equal(recovered.prepare('SELECT contactPositionId FROM accounts WHERE id = ?').get(positionAccount.id).contactPositionId, positionId);
  assert.deepEqual({ ...recovered.prepare('SELECT categoryId, unitId FROM catalog_items WHERE id = ?').get(catalogItem.id) },
    { categoryId, unitId });
  const readAddress = db => ({ ...db.prepare('SELECT postalCode, baseAddress, addressDetail FROM accounts WHERE id = ?').get(secondAccount.id) });
  assert.deepEqual(readAddress(recovered), sampleAddress);
  const readSites = db => JSON.parse(db.prepare('SELECT deliverySitesJson FROM accounts WHERE id=?').get(secondAccount.id).deliverySitesJson);
  assert.deepEqual(readSites(recovered), deliverySites);
  const {pack_parts, field_visits, field_samples, field_orders, pack_design_events, pack_reorders, pack_contacts, eco_sample_requests, record_attachments, attachment_chunks, quick_templates, quick_entries, ...v24Tables} = backup.tables;
  const preAddressTables = { ...v24Tables, accounts: backup.tables.accounts.map(({ postalCode, baseAddress, addressDetail, deliverySitesJson, ...row }) => row) };
  restoreIntoEmptyDatabase(preAddressBackup, { format: 'salesinfo-portable-v23', tables: preAddressTables,
    sha256: createHash('sha256').update(JSON.stringify(preAddressTables)).digest('hex') });
  assert.deepEqual(readSites(preAddressBackup), []);
  assert.deepEqual(readAddress(preAddressBackup), { postalCode: '', baseAddress: '', addressDetail: '' });
  const preDeliverySnapshotTables = { ...preAddressTables,
    quote_deliveries: backup.tables.quote_deliveries.map(({ templateSnapshot, ...row }) => row),
  };
  const legacyDeliverySnapshotBackup = { format: 'salesinfo-portable-v22', tables: preDeliverySnapshotTables,
    sha256: createHash('sha256').update(JSON.stringify(preDeliverySnapshotTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(preDeliverySnapshotBackup, legacyDeliverySnapshotBackup).quote_deliveries, backup.tables.quote_deliveries.length);
  assert.deepEqual({ ...preDeliverySnapshotBackup.prepare('SELECT subject, templateSnapshot FROM quote_deliveries WHERE id = ?').get(simulatedMail.id) },
    { subject: editedMail.subject, templateSnapshot: '' });
  const { shared_quote_email_default: _defaultTemplate, ...preDefaultTemplateTables } = preDeliverySnapshotTables;
  const legacyDefaultTemplateBackup = { format: 'salesinfo-portable-v21', tables: preDefaultTemplateTables,
    sha256: createHash('sha256').update(JSON.stringify(preDefaultTemplateTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(preDefaultTemplateBackup, legacyDefaultTemplateBackup).shared_quote_email_default, 0);
  assert.equal(preDefaultTemplateBackup.prepare('SELECT name FROM shared_quote_email_templates WHERE id = ?').get(defaultSharedTemplate.id).name, renamedSharedTemplate);
  const { shared_quote_email_templates: _sharedTemplates, ...preSharedTemplateTables } = preDefaultTemplateTables;
  const legacySharedTemplateBackup = { format: 'salesinfo-portable-v20', tables: preSharedTemplateTables,
    sha256: createHash('sha256').update(JSON.stringify(preSharedTemplateTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(preSharedTemplatesBackup, legacySharedTemplateBackup).shared_quote_email_templates, 0);
  assert.equal(preSharedTemplatesBackup.prepare('SELECT owner FROM quote_email_templates WHERE id = ?').get(personalTemplate.id).owner, 'owner');
  const { catalog_categories: _categories, catalog_units: _units, ...oldClassificationTables } = preSharedTemplateTables;
  const preClassificationTables = { ...oldClassificationTables,
    catalog_items: oldClassificationTables.catalog_items.map(({ categoryId: _category, unitId: _unit, ...row }) => row),
  };
  const legacyClassificationBackup = { format: 'salesinfo-portable-v19', tables: preClassificationTables,
    sha256: createHash('sha256').update(JSON.stringify(preClassificationTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(preClassificationBackup, legacyClassificationBackup).catalog_categories, 1);
  const migratedClassification = preClassificationBackup.prepare(`SELECT c.name AS category, u.name AS unit FROM catalog_items i
    JOIN catalog_categories c ON c.id = i.categoryId JOIN catalog_units u ON u.id = i.unitId WHERE i.id = ?`).get(catalogItem.id);
  assert.deepEqual({ ...migratedClassification }, { category: catalogFields.category, unit: catalogFields.unit });
  const { contact_positions: _positions, ...oldPositionTables } = preClassificationTables;
  const prePositionTables = { ...oldPositionTables,
    accounts: oldPositionTables.accounts.map(({ contactPositionId, ...row }) => row),
    contacts: oldPositionTables.contacts.map(({ positionId: _id, ...row }) => row),
  };
  const legacyPositionBackup = { format: 'salesinfo-portable-v18', tables: prePositionTables, sha256: createHash('sha256').update(JSON.stringify(prePositionTables)).digest('hex') };
  assert.ok(restoreIntoEmptyDatabase(prePositionBackup, legacyPositionBackup).contact_positions > 0);
  assert.equal(prePositionBackup.prepare(`SELECT p.name FROM accounts a JOIN contact_positions p ON p.id = a.contactPositionId WHERE a.id = ?`).get(account.id).name, primaryPosition);
  const { catalog_item_history: _catalogHistory, ...preCatalogHistoryTables } = prePositionTables;
  const legacyHistoryBackup = { format: 'salesinfo-portable-v17', tables: preCatalogHistoryTables, sha256: createHash('sha256').update(JSON.stringify(preCatalogHistoryTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(preCatalogHistoryBackup, legacyHistoryBackup).catalog_item_history, 0);
  const { catalog_items: _catalog, ...preCatalogTables } = preCatalogHistoryTables;
  const legacyCatalogBackup = { format: 'salesinfo-portable-v16', tables: preCatalogTables, sha256: createHash('sha256').update(JSON.stringify(preCatalogTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(preCatalogBackup, legacyCatalogBackup).catalog_items, 0);
  const { quote_email_templates: _templates, ...preTemplateTables } = preCatalogTables;
  const legacyTemplateBackup = { format: 'salesinfo-portable-v15', tables: preTemplateTables, sha256: createHash('sha256').update(JSON.stringify(preTemplateTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(preTemplateBackup, legacyTemplateBackup).quote_email_templates, 0);
  const preMessageTables = { ...preTemplateTables, quote_deliveries: preTemplateTables.quote_deliveries.map(({ subject, message, ...row }) => row) };
  const legacyMessageBackup = { format: 'salesinfo-portable-v14', tables: preMessageTables, sha256: createHash('sha256').update(JSON.stringify(preMessageTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(preMessageBackup, legacyMessageBackup).quote_deliveries, preMessageTables.quote_deliveries.length);
  assert.equal(preMessageBackup.prepare('SELECT subject FROM quote_deliveries WHERE id = ?').get(simulatedMail.id).subject, '');
  const prePdfTables = { ...preMessageTables, quote_deliveries: preMessageTables.quote_deliveries.map(({ attachmentPdf, ...row }) => row) };
  const legacyDeliveryBackup = { format: 'salesinfo-portable-v13', tables: prePdfTables, sha256: createHash('sha256').update(JSON.stringify(prePdfTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(prePdfBackup, legacyDeliveryBackup).quote_deliveries, prePdfTables.quote_deliveries.length);
  assert.equal(prePdfBackup.prepare('SELECT attachmentPdf FROM quote_deliveries WHERE id = ?').get(simulatedMail.id).attachmentPdf, '');
  const { quote_deliveries: _deliveryRows, ...preDeliveryTables } = preTemplateTables;
  const preRecipientTables = { ...preDeliveryTables,
    accounts: prePositionTables.accounts.map(({ contactPosition, contactPhone, ...row }) => row),
    quotes: backup.tables.quotes.map(({ recipientDuty, recipientPosition, recipientPhone, recipientEmail, ...row }) => row),
  };
  const oldQuotesBackup = { format: 'salesinfo-portable-v11', tables: preRecipientTables, sha256: createHash('sha256').update(JSON.stringify(preRecipientTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(preRecipientBackup, oldQuotesBackup).quotes, preRecipientTables.quotes.length);
  assert.equal(preRecipientBackup.prepare('SELECT recipientPhone FROM quotes WHERE id = ?').get(quote.id).recipientPhone, '');
  const { contact_duties: _currentDuties, ...tablesWithoutDuties } = preRecipientTables;
  const textContactTables = { ...tablesWithoutDuties, contacts: prePositionTables.contacts.map(({ dutyId, position, phone, memo, ...row }) => row) };
  const textContactBackup = { format: 'salesinfo-portable-v10', tables: textContactTables, sha256: createHash('sha256').update(JSON.stringify(textContactTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(contactTextBackup, textContactBackup).contact_duties, 2);
  const migratedDuty = contactTextBackup.prepare(`SELECT d.name FROM contacts c JOIN contact_duties d ON d.id = c.dutyId
    WHERE c.accountId = ? AND c.contactKey = ?`).get(secondAccount.id, 'updated@customer.example');
  assert.equal(migratedDuty.name, '계약과 구매 승인');
  const preContactTables = { ...textContactTables, contacts: textContactTables.contacts.map(({ responsibility, ...row }) => row) };
  const preContactBackup = { format: 'salesinfo-portable-v9', tables: preContactTables, sha256: createHash('sha256').update(JSON.stringify(preContactTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(legacyContactsBackup, preContactBackup).contacts, preContactTables.contacts.length);
  assert.equal(legacyContactsBackup.prepare('SELECT responsibility FROM contacts WHERE accountId = ? AND contactKey = ?').get(secondAccount.id, 'updated@customer.example').responsibility, '');
  assert.equal(recovered.prepare('SELECT contractId FROM tickets WHERE id = ?').get(overdue.id).contractId, contractId);
  assert.equal(recovered.prepare('SELECT status FROM quotes WHERE id = ?').get(quote.id).status, '승인');
  assert.equal(recovered.prepare('SELECT active FROM members WHERE id = ?').get('staff').active, 1);
  assert.equal(recovered.prepare('SELECT minutes FROM weekly_meeting_minutes WHERE weekStart = ?').get(meetingWeek).minutes, '수정한 회의록');
  assert.equal(recovered.prepare('SELECT owner FROM weekly_meeting_actions WHERE id = ?').get(meetingActionId).owner, 'staff');
  assert.equal(counts.weekly_meeting_archives, 2);
  const restoredArchive = recovered.prepare('SELECT * FROM weekly_meeting_archives WHERE weekStart = ?').get(meetingWeek);
  assert.equal(restoredArchive.finalizedAt, finalReport.finalized.at);
  assert.equal(restoredArchive.countsJson, backup.tables.weekly_meeting_archives.find(row => row.weekStart === meetingWeek).countsJson);
  assert.equal(JSON.parse(restoredArchive.minutesJson).minutes, finalReport.minutes.minutes);
  assert.equal(restoredArchive.evidenceCoverage, 3);
  assert.equal(counts.weekly_meeting_records, backup.tables.weekly_meeting_records.length);
  assert.equal(recovered.prepare('SELECT state FROM weekly_meeting_records WHERE weekStart = ? AND selected = 1 AND recordId = ?').get(meetingWeek, staffDeal.id).state, '수주');
  assert.equal(counts.weekly_meeting_archive_actions, backup.tables.weekly_meeting_archive_actions.length);
  assert.equal(counts.followup_history, backup.tables.followup_history.length);
  assert.equal(counts.meeting_followup_history, backup.tables.meeting_followup_history.length);
  assert.equal(recovered.prepare('SELECT statusAfter FROM meeting_followup_history WHERE followupId = ? AND version = 3').get(meetingActionId).statusAfter, '완료');
  const restoredChange = recovered.prepare('SELECT * FROM followup_history WHERE followupId = ? AND version = 5').get(workId);
  assert.equal(restoredChange.actorId, 'owner');
  assert.equal(restoredChange.ownerBeforeName, workHistory[0].ownerBeforeName);
  assert.equal(recovered.prepare('SELECT status FROM weekly_meeting_archive_actions WHERE archiveWeek = ? AND actionId = ?').get(meetingWeek, meetingActionId).status, '대기');
  assert.equal(recovered.prepare('SELECT role FROM staff_access WHERE email = ?').get('newrep@example.com').role, 'member');
  assert.throws(() => restoreIntoEmptyDatabase(recovered, backup), /비어 있어야/);
  assert.throws(() => restoreIntoEmptyDatabase(empty, { ...backup, sha256: 'bad' }), /체크섬/);
  const brokenTables = { ...backup.tables, accounts: [] };
  const broken = { ...backup, tables: brokenTables, sha256: createHash('sha256').update(JSON.stringify(brokenTables)).digest('hex') };
  assert.throws(() => restoreIntoEmptyDatabase(empty, broken), /FOREIGN KEY/);
  assert.equal(empty.prepare('SELECT COUNT(*) AS n FROM members').get().n, 0);
  const { meeting_followup_history, ...followupHistoryTables } = preContactTables;
  const historyLegacy = { format: 'salesinfo-portable-v8', tables: followupHistoryTables, sha256: createHash('sha256').update(JSON.stringify(followupHistoryTables)).digest('hex') };
  const historyCounts = restoreIntoEmptyDatabase(followupHistoryBackup, historyLegacy);
  assert.equal(historyCounts.followup_history, backup.tables.followup_history.length);
  assert.equal(historyCounts.meeting_followup_history, 0);
  const { followup_history, ...archiveActionsTables } = followupHistoryTables;
  const actionsLegacy = { format: 'salesinfo-portable-v7', tables: archiveActionsTables, sha256: createHash('sha256').update(JSON.stringify(archiveActionsTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(archiveActionsBackup, actionsLegacy).followup_history, 0);
  const { weekly_meeting_archive_actions, ...recordsTables } = archiveActionsTables;
  recordsTables.weekly_meeting_archives = recordsTables.weekly_meeting_archives.map(({ actionSnapshotId, ...row }) => row);
  const recordsLegacy = { format: 'salesinfo-portable-v6', tables: recordsTables, sha256: createHash('sha256').update(JSON.stringify(recordsTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(recordsBackup, recordsLegacy).weekly_meeting_archive_actions, 0);
  assert.equal(recordsBackup.prepare('SELECT actionSnapshotId FROM weekly_meeting_archives WHERE weekStart = ?').get(meetingWeek).actionSnapshotId, null);
  const { weekly_meeting_records, ...signupTables } = recordsTables;
  signupTables.weekly_meeting_archives = signupTables.weekly_meeting_archives.map(({ evidenceCoverage, ...row }) => row);
  const signupLegacy = { format: 'salesinfo-portable-v5', tables: signupTables, sha256: createHash('sha256').update(JSON.stringify(signupTables)).digest('hex') };
  const legacyCounts = restoreIntoEmptyDatabase(signupBackup, signupLegacy);
  assert.equal(legacyCounts.weekly_meeting_archives, 2);
  assert.equal(legacyCounts.weekly_meeting_records, 0);
  assert.equal(signupBackup.prepare('SELECT evidenceCoverage FROM weekly_meeting_archives WHERE weekStart = ?').get(meetingWeek).evidenceCoverage, 0);
  const { signup_domains, signup_applications, ...staffTables } = signupTables;
  const staffLegacy = { format: 'salesinfo-portable-v4', tables: staffTables, sha256: createHash('sha256').update(JSON.stringify(staffTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(staffBackup, staffLegacy).staff_access, 1);
  const { staff_access, ...archiveTables } = staffTables;
  const archiveLegacy = { format: 'salesinfo-portable-v3', tables: archiveTables, sha256: createHash('sha256').update(JSON.stringify(archiveTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(archiveBackup, archiveLegacy).weekly_meeting_archives, 2);
  const { weekly_meeting_archives, ...priorTables } = archiveTables;
  const prior = { format: 'salesinfo-portable-v2', tables: priorTables, sha256: createHash('sha256').update(JSON.stringify(priorTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(previousBackup, prior).weekly_meeting_archives, 0);
  assert.equal(previousBackup.prepare('SELECT minutes FROM weekly_meeting_minutes WHERE weekStart = ?').get(meetingWeek).minutes, '수정한 회의록');
  const { weekly_meeting_minutes, weekly_meeting_actions, ...legacyTables } = priorTables;
  const legacy = { format: 'salesinfo-portable-v1', tables: legacyTables, sha256: createHash('sha256').update(JSON.stringify(legacyTables)).digest('hex') };
  assert.equal(restoreIntoEmptyDatabase(empty, legacy).weekly_meeting_minutes, 0);
} finally {
  recovered.close();
  empty.close();
  previousBackup.close();
  archiveBackup.close();
  staffBackup.close();
  signupBackup.close();
  recordsBackup.close();
  archiveActionsBackup.close();
  followupHistoryBackup.close();
  legacyContactsBackup.close();
  contactTextBackup.close();
  preRecipientBackup.close();
  prePdfBackup.close();
  preMessageBackup.close();
  preTemplateBackup.close();
  preCatalogBackup.close();
  preCatalogHistoryBackup.close();
  prePositionBackup.close();
  preClassificationBackup.close();
  preSharedTemplatesBackup.close();
  preDefaultTemplateBackup.close();
  preDeliverySnapshotBackup.close();
  preAddressBackup.close();
}
const mailDb = localDatabase();
const jobKey = 'isolated-mail-test-scheduler-credential-0001';
const mailEnv = {
  DB: mailDb, SALESINFO_OWNER_ID: 'mail-owner', RESEND_API_KEY: 'isolated-provider-test',
  SALESINFO_MAIL_FROM: 'salesINFO <login@example.com>', SALESINFO_LOGIN_ORIGIN: origin,
};
const admittedEmail = 'email-only-rep@example.com';
const deliveries = [];
const externalFetch = globalThis.fetch;
globalThis.fetch = async (address, init) => {
  assert.equal(address, 'https://api.resend.com/emails');
  assert.equal(init.method, 'POST');
  deliveries.push(JSON.parse(init.body));
  return Response.json({ id: 'captured-by-test' });
};
async function mailRequest(path, { values, headers = {}, expected = 200 } = {}) {
  const request = new Request(`${origin}${path}`, {
    headers: { ...headers, ...(values ? { Origin: origin, 'Content-Type': 'application/json' } : {}) },
    method: values ? 'POST' : 'GET', body: values ? JSON.stringify(values) : undefined,
  });
  const response = await worker.fetch(request, mailEnv);
  assert.equal(response.status, expected, `${path}: ${(await response.clone().text()).slice(0, 500)}`);
  return response;
}
const mailOwner = { 'oai-authenticated-user-id': 'mail-owner', 'oai-authenticated-user-email': 'mail-owner@example.com' };
const cookieFrom = result => result.headers.get('Set-Cookie').split(';')[0];
const tokenFromLastMail = () => deliveries.at(-1).text.match(/#email-(?:login|signup)=([a-f0-9]{64})/)[1];
try {
  await mailRequest('/api/admin/staff', { headers: mailOwner, values: { action: 'create', role: 'member', email: admittedEmail }, expected: 201 });
  assert.equal((await (await mailRequest('/api/auth/mode')).json()).email, true);
  mailEnv.SALESINFO_AUTH_MODE = 'email';
  mailEnv.SALESINFO_ALERT_JOB_KEY = jobKey;
  await mailRequest('/api/workspace', { expected: 401 });
  await mailRequest('/api/workspace', { headers: mailOwner, expected: 401 });
  await mailRequest('/api/export', { expected: 401 });
  await mailRequest('/api/web-inquiries', { values: inquiry, expected: 401 });
  await mailRequest(`/quotes/${quote.id}/print`, { expected: 401 });
  await mailRequest(`/quotes/${quote.id}/pdf?delivery=${simulatedMail.id}`, { expected: 401 });
  await mailRequest('/api/jobs/ticket-alerts', { values: {}, expected: 401 });
  await mailRequest('/api/jobs/ticket-alerts', { values: {}, headers: { 'X-Salesinfo-Alert-Job-Key': jobKey } });

  const unknown = await mailRequest('/api/auth/request', { values: { email: 'unlisted@example.com' }, expected: 202 });
  const requested = await mailRequest('/api/auth/request', { values: { email: admittedEmail }, expected: 202 });
  assert.deepEqual(await unknown.json(), await requested.json());
  assert.equal(deliveries.length, 1);
  assert.deepEqual(deliveries[0].to, [admittedEmail]);
  const client = { Cookie: cookieFrom(requested) };
  const claim = { token: tokenFromLastMail() };
  await mailRequest('/api/auth/request', { values: { email: admittedEmail }, headers: client, expected: 202 });
  assert.equal(deliveries.length, 1);
  await mailRequest('/api/auth/verify', { values: claim, headers: { Cookie: cookieFrom(unknown) }, expected: 401 });
  const claims = await Promise.all([1, 2].map(() => worker.fetch(new Request(`${origin}/api/auth/verify`, {
    method: 'POST', headers: { ...client, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(claim),
  }), mailEnv)));
  assert.deepEqual(claims.map(result => result.status).sort(), [200, 401]);
  const login = claims.find(result => result.ok);
  assert.match(login.headers.get('Set-Cookie'), /^__Host-salesinfo-session=[a-f0-9]{64}; Path=\/; Max-Age=43200; Secure; HttpOnly; SameSite=Lax$/);
  const session = { Cookie: cookieFrom(login) };
  assert.equal((await (await mailRequest('/api/workspace', { headers: session })).json()).user.auth, 'email');
  const databaseSession = await mailDb.prepare('SELECT tokenHash FROM email_sessions WHERE email = ?').bind(admittedEmail).first();
  assert.equal(databaseSession.tokenHash, createHash('sha256').update(session.Cookie.split('=')[1]).digest('hex'));
  await mailRequest('/api/admin/staff', { headers: session, expected: 403 });
  await mailRequest('/api/auth/sign-out', { values: {}, headers: session });
  await mailRequest('/api/workspace', { headers: session, expected: 401 });

  const ownerRequest = await mailRequest('/api/auth/request', { values: { email: 'mail-owner@example.com' }, expected: 202 });
  const ownerLogin = await mailRequest('/api/auth/verify', { values: { token: tokenFromLastMail() }, headers: { Cookie: cookieFrom(ownerRequest) } });
  const ownerSession = { Cookie: cookieFrom(ownerLogin) };
  const secondRequest = await mailRequest('/api/auth/request', { values: { email: admittedEmail }, expected: 202 });
  const expiredLink = { token: tokenFromLastMail() };
  await mailDb.prepare('UPDATE email_login_requests SET expiresAt = 0, resendAfter = 0 WHERE email = ?').bind(admittedEmail).run();
  await mailRequest('/api/auth/verify', { values: expiredLink, headers: { Cookie: cookieFrom(secondRequest) }, expected: 401 });
  const liveRequest = await mailRequest('/api/auth/request', { values: { email: admittedEmail }, expected: 202 });
  const liveSession = await mailRequest('/api/auth/verify', { values: { token: tokenFromLastMail() }, headers: { Cookie: cookieFrom(liveRequest) } });
  const toggle = { action: 'update', email: admittedEmail, role: 'member', enabled: false, version: 1 };
  await mailRequest('/api/admin/staff', { headers: ownerSession, values: toggle });
  await mailRequest('/api/admin/staff', { headers: ownerSession, values: { ...toggle, enabled: true, version: 2 } });
  await mailRequest('/api/workspace', { headers: { Cookie: cookieFrom(liveSession) }, expected: 401 });

  const enrollmentPath = '/api/admin/enrollment';
  const authorizeSignup = async (values, expected = 200, headers = ownerSession) =>
    (await mailRequest(enrollmentPath, { values, headers, expected })).json();
  const signupMode = async () => (await (await mailRequest('/api/auth/mode')).json()).signup;
  const domain = 'division.example.org';
  assert.equal(await signupMode(), false);
  await mailRequest(enrollmentPath, { expected: 401 });
  await authorizeSignup({ action: 'add-domain', domain: '*.example.org' }, 422);
  assert.deepEqual((await authorizeSignup({ action: 'add-domain', domain: ' Division.Example.org ' }, 201)).domains.map(item => item.domain), [domain]);
  await authorizeSignup({ action: 'add-domain', domain }, 409);
  assert.equal(await signupMode(), true);
  const signup = (email, name = '가입 검증 담당자') => mailRequest('/api/auth/signup', { values: { email, name }, expected: 202 });
  const applicantEmail = `employee@${domain}`;
  const beforeApplication = deliveries.length;
  for (const unapprovedDomain of ['example.org','notdivision.example.org','team.division.example.org']) {
    await signup(`employee@${unapprovedDomain}`);
  }
  assert.equal(deliveries.length, beforeApplication);
  const requestedApplication = await signup(applicantEmail);
  assert.equal(deliveries.length, beforeApplication + 1);
  assert.match(deliveries.at(-1).text, /#email-signup=/);
  const applicationToken = tokenFromLastMail();
  await signup(applicantEmail);
  assert.equal(deliveries.length, beforeApplication + 1);
  assert.equal((await authorizeSignup()).applications.length, 0);
  const decision = { action: 'approve', email: applicantEmail, role: 'member', version: 1 };
  await authorizeSignup(decision, 409);
  const applicantBrowser = { Cookie: cookieFrom(requestedApplication) };
  const confirmedApplication = await mailRequest('/api/auth/verify', { values: { token: applicationToken }, headers: applicantBrowser });
  assert.deepEqual(await confirmedApplication.json(), { signup: 'pending' });
  assert.equal(confirmedApplication.headers.has('Set-Cookie'), false);
  await mailRequest('/api/auth/verify', { values: { token: applicationToken }, headers: applicantBrowser, expected: 401 });
  await mailRequest('/api/auth/request', { values: { email: applicantEmail }, expected: 202 });
  assert.equal(deliveries.length, beforeApplication + 1);
  const queued = (await authorizeSignup()).applications[0];
  assert.deepEqual([queued.email, queued.displayName, queued.status], [applicantEmail, '가입 검증 담당자', 'pending']);

  const domainToggle = { action: 'update-domain', domain, enabled: false, version: 1 };
  await authorizeSignup(domainToggle);
  assert.equal(await signupMode(), false);
  await authorizeSignup(decision, 409);
  await authorizeSignup({ ...domainToggle, enabled: true, version: 2 });
  const [approved, alreadyReviewed] = await Promise.all([1, 2].map(() => worker.fetch(new Request(`${origin}${enrollmentPath}`, {
    method: 'POST', headers: { ...ownerSession, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(decision),
  }), mailEnv))).then(results => results.sort((a, b) => a.status - b.status));
  assert.deepEqual([approved.status, alreadyReviewed.status], [200, 409]);
  assert.equal((await approved.json()).applications[0].status, 'approved');
  const firstSignupLogin = await mailRequest('/api/auth/request', { values: { email: applicantEmail }, expected: 202 });
  const applicantLogin = await mailRequest('/api/auth/verify', { values: { token: tokenFromLastMail() }, headers: { Cookie: cookieFrom(firstSignupLogin) } });
  const newStaffSession = { Cookie: cookieFrom(applicantLogin) };
  const actualStaff = (await (await mailRequest('/api/workspace', { headers: newStaffSession })).json()).user;
  assert.deepEqual([actualStaff.name, actualStaff.role, actualStaff.auth], ['가입 검증 담당자', 'member', 'email']);
  await authorizeSignup(undefined, 403, newStaffSession);

  const rejectedEmail = `rejected@${domain}`;
  const rejectedLink = await signup(rejectedEmail);
  const rejectedToken = tokenFromLastMail();
  await mailRequest('/api/auth/verify', { values: { token: rejectedToken }, headers: { Cookie: cookieFrom(rejectedLink) } });
  await authorizeSignup({ action: 'reject', email: rejectedEmail, version: 1 });
  const mailsAfterRejection = deliveries.length;
  await mailRequest('/api/auth/request', { values: { email: rejectedEmail }, expected: 202 });
  await signup(rejectedEmail);
  assert.equal(deliveries.length, mailsAfterRejection);
  assert.equal((await authorizeSignup()).applications.find(row => row.email === rejectedEmail).status, 'rejected');

  const domainPausedLink = await signup(`during-pause@${domain}`);
  const pausedToken = tokenFromLastMail();
  await authorizeSignup({ ...domainToggle, version: 3 });
  await mailRequest('/api/auth/verify', { values: { token: pausedToken }, headers: { Cookie: cookieFrom(domainPausedLink) }, expected: 409 });
  const mailBackup = await (await mailRequest('/api/admin/backup', { headers: ownerSession })).json();
  const mailRecovered = openLocalSqlite();
  try {
    const counts = restoreIntoEmptyDatabase(mailRecovered, mailBackup);
    assert.equal(counts.signup_domains, 1);
    assert.equal(counts.signup_applications, 2);
    assert.equal(mailRecovered.prepare('SELECT COUNT(*) AS count FROM email_sessions').get().count, 0);
    assert.equal(mailRecovered.prepare('SELECT COUNT(*) AS count FROM email_login_requests').get().count, 0);
  } finally {
    mailRecovered.close();
  }
} finally {
  globalThis.fetch = externalFetch;
}
console.log('salesINFO: CRM workflows, approved company signup, single-use email login, public endpoint protection, and backup recovery passed');
