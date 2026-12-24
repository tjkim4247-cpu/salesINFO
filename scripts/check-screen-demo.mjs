import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import initSqlJs from 'sql.js';
import { demoRequest } from '../cloudflare/screen-demo-request.mjs';

const SQL = await initSqlJs();
const sample = new URL('../.salesinfo-local/browser-demo/screen-demo-samples.sqlite', import.meta.url);
const db = new SQL.Database(await readFile(sample));
db.run('PRAGMA foreign_keys = ON');

async function request(account, path = '/api/workspace', payload, status = 200) {
  // The demo must ignore any caller-supplied CRM identity.
  const request = new Request('https://screen.example' + path, {
    headers: { 'Content-Type': 'application/json', 'oai-authenticated-user-id': 'local-owner' },
    method: payload ? 'POST' : 'GET', body: payload ? JSON.stringify(payload) : undefined,
  });
  const response = await demoRequest(db, request, account);
  const body = await response.json();
  assert.equal(response.status, status, `${path} · ${account} · ${body.error || response.status}`);
  return body;
}

const initial = await request(null);
const rep = initial.user.id;
const manager = initial.members.find(m => m.role === 'manager').id;
const other = initial.members.find(m => m.role === 'member' && m.id !== rep).id;
const admin = initial.members.find(m => m.role === 'admin').id;
assert.equal(initial.user.role, 'member');
assert.equal(initial.members.length, 10);
for (const { id, role, name } of initial.members) {
  const { user } = await request(id);
  assert.deepEqual([user.id, user.role, user.name], [id, role, name]);
}

const draft = initial.quotes.find(q => q.status === '초안');
assert.equal(draft.dealOwner, rep);
const transition = (quote, action) => ({ id: quote.id, version: quote.version, action, values: {} });
await request(other, '/api/quotes', transition(draft, 'submit'), 403);
await request(rep, '/api/quotes', transition(draft, 'submit'));
const waiting = (await request(manager)).quotes.find(q => q.id === draft.id);
assert.equal(waiting.status, '승인 대기');
await request(rep, '/api/quotes', transition(waiting, 'approve'), 403);
await request(manager, '/api/quotes', transition(waiting, 'approve'));
const { quotes, quoteEvents } = await request(rep);
assert.equal(quotes.find(q => q.id === draft.id).status, '승인');
assert.deepEqual(quoteEvents.filter(e => e.quoteId === draft.id).slice(0, 2).map(e => [e.action, e.actor]),
  [['승인', manager], ['승인 요청', rep]]);

const task = initial.followups.find(t => t.owner === rep);
const assign = { id: task.id, version: task.version, action: 'reassign', values: { owner: other } };
await request(rep, '/api/followups', assign, 403);
await request(manager, '/api/followups', assign);
const reassigned = (await request(other)).followups.find(t => t.id === task.id);
assert.equal(reassigned.owner, other);
const finish = { id: task.id, version: reassigned.version, action: 'complete', values: {} };
await request(rep, '/api/followups', finish, 403);
await request(other, '/api/followups', finish);
const history = await request(manager, '/api/followups/history?id=' + task.id);
assert.deepEqual(history.events.map(e => e.actorId), [other, manager]);

for (const id of [rep, manager]) await request(id, '/api/admin/state', null, 403);
await request(admin, '/api/admin/state');
for (const path of ['/api/admin/staff', '/api/intake-key', '/api/auth/login', '/api/jobs/ticket-alerts']) {
  await request(admin, path, null, 403);
}
await request('unknown', '/api/workspace', null, 403);
db.run('UPDATE staff_access SET enabled = 0 WHERE memberId = ?', [manager]);
await request(manager, '/api/workspace', null, 403);
db.run('UPDATE members SET active = 0 WHERE id = ?', [other]);
await request(other, '/api/workspace', null, 403);
assert.equal(db.exec('PRAGMA foreign_key_check').length, 0);
db.close();
console.log('공개 시안 10개 계정, 권한별 견적 요청·승인과 후속 업무 재배정·완료, 이력 및 접근 제한 통과');
