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
// Replay the customer cycle in a disposable copy. All data changes go through CRM permissions.
{
  const today=initial.date.slice(0,10);
  const qid=draft.id;
  const load=async id=>(await request(rep)).quotes.find(q=>q.id===id);
  const act=async(id,action,values={},who=rep,status=200)=>request(who,'/api/quotes',{...transition(await load(id),action),values},status);
  const delivery=async id=>(await request(rep)).quoteEvents.find(e=>e.quoteId===id && e.action==='고객 전달');
  const reply=async(id,replyResult,fields={},status=200)=>act(id,'reply',{
    deliveryId:(await delivery(id)).id,channel:'카카오톡',note:'합성 고객 협의',replyResult,replyDue:today,...fields
  },rep,status);
  const hand={channel:'카카오톡',recipient:'구매 담당',replyDue:today};
  await act(qid,'deliver',{...hand,redeliverOf:(await delivery(qid)).id});
  for (const result of ['부재중·연락 불가','내부 검토 중','구매 보류','구매 거절']) {
    await reply(qid,result,{refusal:'재협의'});
    const saved=await request(rep);
    assert.equal(saved.activities[0].replyResult,result);
    assert.equal(saved.activities[0].replyDue,today);
    if(result.startsWith('부재중')) assert.equal(saved.quickEntries.find(e=>e.id===saved.activities[0].id).templateName,'부재중');
  }
  const v1=await load(qid);
  const v2id=(await reply(qid,'단가·조건 변경 요청',{requestedBy:'구매팀',note:'몸체 단가 145원'})).id;
  const v2=await load(v2id);
  assert.deepEqual([v2.previousId,v2.revision,v2.requestedBy,v2.status],[qid,2,'구매팀','초안']);
  assert.equal(v2.total,v1.total);
  await act(qid,'deliver',hand,rep,409);
  await request(rep,'/api/quotes/send',{id:qid,version:(await load(qid)).version,confirmed:true},409);
  const visit=async()=>(await request(rep)).fieldVisits.find(v=>v.quoteId===v2id);
  const edit={action:'quote',id:(await visit()).id,version:(await visit()).version,quoteVersion:v2.version,
    title:v2.title,recipient:'saved',validUntil:v2.validUntil,taxRate:v2.taxRate,note:'운임 포함',resubmit:true,reviewer:manager,
    lines:v2.items.map(i=>({sampleId:i.sampleId,boxes:i.quantity/i.boxQty,unitPrice:i.unitPrice===151?145:i.unitPrice,bundle:i.bundle}))};
  await request(rep,'/api/field-sales',{...edit,reviewer:other},422);
  await request(rep,'/api/field-sales',edit);
  assert.equal((await load(v2id)).total,174240);
  assert.equal((await load(qid)).total,179520);
  await act(v2id,'approve',{},rep,403);
  await act(v2id,'approve',{},manager);
  await act(v2id,'deliver',hand);
  const acceptance={acceptedOn:today,receipt:'수령',reference:'PO-REVISION-2',deliveryOn:today,poDue:today,placeOrder:true};
  await reply(v2id,'견적 수락',{...acceptance,receipt:'미수령'},422);
  assert.equal((await load(v2id)).acceptedOn,'');
  await reply(v2id,'견적 수락',{...acceptance,file:{name:'발주.txt',encoded:Buffer.from('합성 발주서').toString('base64')}});
  await reply(v2id,'견적 수락',acceptance,409);
  const won=await request(manager);
  const po=won.fieldOrders.find(o=>o.quoteId===v2id);
  assert.equal(po.total,174240);
  assert.equal(won.attachments.filter(f=>f.recordId===po.id).length,1);
  assert.equal(won.deals.find(d=>d.id===v2.dealId).amount,17.424);
  await request(rep,'/api/field-sales',{action:'delivery-confirm',id:po.visitId,version:(await visit()).version,
    orderId:po.id,occurredOn:today,note:'수령 확인'});
  assert.ok((await request(rep)).followups.some(t=>t.title==='고객 사용 결과 확인' && t.targetId===v2.dealId));
  for(const winBasis of ['구매 확정','계약 체결']) {
    const {id:dealId}=await request(rep,'/api/records',{action:'create',kind:'deal',values:{
      accountId:(await visit()).accountId,name:'일반 '+winBasis,amount:18,close:today,owner:rep}},201);
    const {id}=await request(rep,'/api/quotes',{action:'create',values:{dealId,title:'일반 견적',validUntil:today,taxRate:10,
      items:[{name:'용기',quantity:800,unitPrice:145}]}},201);
    await act(id,'submit',{reviewer:manager});
    await act(id,'approve',{},manager);
    const payload={id,version:(await load(id)).version,confirmed:true,replyDue:today};
    const mail=await request(rep,'/api/quotes/send',payload);
    const again=await request(rep,'/api/quotes/send',{...payload,resendOf:mail.id});
    assert.notEqual(again.id,mail.id);
    assert.equal((await request(rep,'/api/quotes/send',{...payload,resendOf:mail.id})).id,again.id);
    await act(id,'reply',{deliveryId:again.id,channel:'이메일',note:'고객 구매 동의',replyResult:'견적 수락',acceptedOn:today,winBasis});
    const getDeal=async()=>(await request(rep)).deals.find(d=>d.id===dealId);
    assert.notEqual((await getDeal()).stage,'수주');
    const confirm={dealVersion:(await getDeal()).version,outcome:'고객 확인'};
    await act(id,'win',confirm,rep,winBasis==='구매 확정'?200:409);
    await request(rep,'/api/contracts',{action:'create',values:{dealId,quoteId:id,title:'검증 계약',startsOn:today,status:'유효'}},201);
    assert.deepEqual([(await getDeal()).stage,(await getDeal()).wonAmount],['수주',127600]);
    assert.equal((await request(rep)).contracts.find(c=>c.dealId===dealId).amount,127600);
  }
  assert.equal(db.exec('PRAGMA foreign_key_check').length,0);
  console.log('고객 회신·V2 재승인·이전본 보호·발주/수주·납품 후속·일반/프로젝트 원 단위 실적·메일 재전달 통과');
}
db.close();
db=baseDb;
// A legacy draft links the task by ID. Rescheduling must keep that link and
// submitting the draft must retire exactly that task, even without form data.
const link=initial.quoteEvents.find(e=>e.quoteId===draft.id && e.action==='요청 업무 연결');
const linked=initial.followups.find(t=>t.id===link.note);
const due=new Date(Date.parse(linked.due)+86400000).toISOString().slice(0,10);
const change=(t,action,values={})=>({id:t.id,version:t.version,action,values});
await request(rep,'/api/followups',change(linked,'reschedule',{due,reason:'일정 조정'}));
const moved=(await request(rep)).followups.find(t=>t.id===linked.id);
assert.equal(moved.due,due);
await request(rep,'/api/followups',change(moved,'complete'),409);
await request(rep,'/api/quotes',{...transition(draft,'submit'),values:{requestTask:linked.id+'|'+linked.version}},409);
await request(other, '/api/quotes', transition(draft, 'submit'), 403);
const separate=await request(rep,'/api/followups',{action:'create',values:{
  targetKind:'deal',targetId:draft.dealId,owner:rep,title:'별도 확인',due}},201);
await request(rep, '/api/quotes', transition(draft, 'submit'));
const finished=(await request(rep)).followups.find(t=>t.id===linked.id);
assert.equal(finished.status,'완료');
await request(rep,'/api/followups',change(finished,'reopen'),409);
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

const task = (await request(rep)).followups.find(t=>t.id===separate.id);
assert.equal(task.status,'대기');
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

// Simulate a previously read warning reaching its deadline and older databases
// where both severities were saved. Read acknowledgement is not a response.
{
  const due='2020-01-01T10:00';
  const values={title:'응대 확인',priority:'높음',source:'전화',owner:admin,accountId:initial.accounts[0].id,due};
  const {id}=await request(admin,'/api/records',{action:'create',kind:'ticket',values},201);
  const seed=key=>db.run(`INSERT INTO ticket_alerts(id,ticketId,owner,due,severity,createdAt,readAt)
    VALUES(?,?,?,?,'due-soon',?,?)`,[key,id,admin,due,due,due]);
  const alerts=async()=> (await request(admin,'/api/alerts')).alerts.filter(a=>a.ticketId===id);
  seed('N-'+'1'.repeat(32));
  const current=await alerts();
  assert.deepEqual(current.map(a=>[a.severity,a.readAt]),[['overdue',null]]);
  seed('N-'+'2'.repeat(32));
  await request(admin,'/api/alerts',{id:current[0].id});
  assert.deepEqual((await alerts()).map(a=>[a.severity,!!a.readAt,!!a.firstResponseAt]),[['overdue',true,false]]);
  const ticket=(await request(admin)).tickets.find(t=>t.id===id);
  await request(admin,'/api/records',{kind:'ticket',action:'update',id,version:ticket.version,
    values:{...values,status:'접수',recordResponse:'yes'}});
  assert.deepEqual((await alerts()).map(a=>!!a.firstResponseAt),[true]);
  assert.equal((await request(other,'/api/alerts')).alerts.some(a=>a.ticketId===id),false);
}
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
