import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import initSqlJs from 'sql.js';
import { demoRequest } from '../cloudflare/screen-demo-request.mjs';

const SQL = await initSqlJs();
const sample = new URL('../.salesinfo-local/browser-demo/screen-demo-samples.sqlite', import.meta.url);
let db = new SQL.Database(await readFile(sample));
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
// Run the complete return/review path in a second database to keep the
// reassignment and shared queue checks below independent.
const baseDb=db;
db=new SQL.Database(await readFile(sample));
db.run('PRAGMA foreign_keys = ON');
{
  const assigned=initial.members.find(m=>m.role==='manager' && m.id!==manager).id;
  const task=initial.followups.find(t=>t.targetId===draft.dealId);
  const params={reviewer:assigned,requestTask:task.id+'|'+task.version,requestNote:'조합 단가 검토'};
  const submit=values=>({...transition(draft,'submit'),values});
  await request(rep,'/api/quotes',submit({...params,reviewer:other}),422);
  await request(rep,'/api/quotes',submit({...params,requestTask:task.id+'|0'}),409);
  await request(rep,'/api/quotes',submit(params));
  await request(rep,'/api/quotes',submit(params),409);
  const pending=await request(assigned);
  const q=pending.quotes.find(x=>x.id===draft.id);
  assert.equal(q.status,'승인 대기');
  assert.equal(pending.followups.find(t=>t.id===task.id).status,'완료');
  const audit=await request(rep,'/api/followups/history?id='+task.id);
  assert.equal(audit.events.length,1);
  assert.equal(audit.events[0].actorId,rep);
  await request(manager,'/api/quotes',transition(q,'approve'),403);
  await request(assigned,'/api/quotes',transition(q,'reject'),422);
  await request(assigned,'/api/quotes',{...transition(q,'reject'),values:{reviewNote:'운송비 명시'}});
  const returned=await request(rep);
  const v=returned.fieldVisits.find(v=>v.quoteId===draft.id);
  const revision={action:'quote',id:v.id,version:v.version,quoteVersion:returned.quotes.find(x=>x.id===q.id).version,
    title:q.title,recipient:'saved',validUntil:q.validUntil,taxRate:q.taxRate,note:'운송비 포함',requestNote:'고객 확인',resubmit:true,
    lines:q.items.map(i=>({sampleId:i.sampleId,boxes:i.quantity/i.boxQty,unitPrice:i.unitPrice,bundle:i.bundle}))};
  await request(rep,'/api/field-sales',revision);
  const retry=await request(assigned);
  const revised=retry.quotes.find(x=>x.id===q.id);
  assert.equal(revised.status,'승인 대기');
  assert.equal(retry.quoteEvents.filter(e=>e.quoteId===q.id && e.action==='승인 요청').length,2);
  assert.ok(retry.quoteEvents.some(e=>e.action==='초안 수정' && e.note.includes('운송비 포함') && !e.note.includes('단가 변경')));
  assert.equal(retry.fieldVisits.find(item=>item.id===v.id).nextAction,'');
  await request(assigned,'/api/quotes',transition(revised,'approve'));
  const approved=(await request(rep)).quotes.find(x=>x.id===q.id);
  const deliver={...transition(approved,'deliver'),values:{channel:'방문',recipient:q.customerContact}};
  await request(other,'/api/quotes',deliver,403);
  await request(rep,'/api/quotes',deliver);
  await request(rep,'/api/quotes',deliver,409);
  const handed=await request(rep);
  const delivery=handed.quoteEvents.find(e=>e.quoteId===q.id && e.action==='고객 전달');
  const reply=await request(rep,'/api/quick-entries',{requestId:'E-'+'D'.repeat(32),kind:'visit',targetId:v.id,
    version:handed.fieldVisits.find(x=>x.id===v.id).version,channel:'전화 상담',note:'수량 확인',schedule:false,replyDeliveryId:delivery.id});
  assert.equal((await request(rep)).activities.find(a=>a.id===reply.id).replyDeliveryId,delivery.id);
  assert.equal(db.exec('PRAGMA foreign_key_check').length,0);
  console.log('검토자 지정·연결 업무 완료·반려·수정 재요청·승인·외부 전달·고객 회신 통과');
}
db.close();
db=baseDb;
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

// The same visit stays visible to the next viewer. Its original author must not change.
const visit = initial.fieldVisits.find(v => v.dealId === draft.dealId);
const call = {requestId: 'E-' + 'B'.repeat(32), kind: 'visit', targetId: visit.id,
  version: (await request(rep)).fieldVisits.find(v => v.id === visit.id).version,
  channel: '전화 상담', note: '도면 요청 확인', schedule: false};
await request(other, '/api/quick-entries', call, 403);
const saved = await request(rep, '/api/quick-entries', call);
const fromManager = await request(manager);
assert.equal(fromManager.activities.find(a => a.id === saved.id).owner, rep);
assert.equal(fromManager.quickEntries.find(e => e.id === saved.id).targetId, visit.id);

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
console.log('공개 시안 10개 계정, 상담 기록자 보존, 권한별 견적 요청·승인과 후속 업무 재배정·완료, 이력 및 접근 제한 통과');
