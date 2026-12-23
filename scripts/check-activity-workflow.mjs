import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import worker from '../dist/server/index.js';
import { localDatabase, openLocalSqlite } from './local-db.mjs';
import { restoreIntoEmptyDatabase } from './restore.mjs';

// No network or existing customer data. Exercise the same batch API as the browser demo.
const origin='https://workflow.test';
const env={DB:localDatabase(),SALESINFO_OWNER_ID:'owner',SALESINFO_STAFF_EMAILS:'staff@example.com'};
async function request(path,body,status=200,user='owner') {
  const headers={'oai-authenticated-user-id':user,'oai-authenticated-user-email':user+'@example.com',
    Origin:origin,'Content-Type':'application/json'};
  const response=await worker.fetch(new Request(origin+path,{headers,
    method:body?'POST':'GET',body:body?JSON.stringify(body):undefined}),env);
  const result=await response.json();
  if(Array.isArray(status)){
    assert.ok(status.includes(response.status),path+' '+response.status+' '+(result.error||''));
    return {status:response.status,result};
  }
  assert.equal(response.status,status,path+' '+(result.error||''));
  return result;
}
const snapshot=()=>request('/api/workspace');
const records='/api/records', quick='/api/quick-entries', tasks='/api/followups';
const today=(await snapshot()).date.slice(0,10);
const day=offset=>new Date(Date.parse(today)+86400000*offset).toISOString().slice(0,10);
const create=(kind,values)=>request(records,{action:'create',kind,values:{...values,owner:'owner'}},201);
const {id:accountId}=await create('account',{name:'[합성] 라이트웨이브',contact:'구매 담당'});
const {id:dealId}=await create('deal',{name:'용기 규격 검토',accountId,amount:12,close:day(5),next:'수량 확인'});
const payload=async values=>({
  requestId:'E-'+randomUUID().replaceAll('-','').toUpperCase(),kind:'deal',targetId:dealId,
  version:(await snapshot()).deals[0].version,channel:'전화 상담',note:'납품량 협의',schedule:true,
  title:'수량 확인',due:day(1),plan:'create',taskId:'',confirmChange:true,...values,
});
await request(quick,await payload({}),403,'staff');
await request(quick,await payload({channel:'메모'}),422);
await request(quick,await payload({occurredAt:day(1)+'T12:00'}),422);
const initial=await payload({channel:'이메일',occurredAt:day(-1)+'T11:20',note:'가'.repeat(1000)});
const first=await request(quick,initial);
assert.deepEqual(await request(quick,initial),first);
const current=await snapshot();
assert.equal(current.followups.length,1);
assert.equal(current.followups[0].targetKind,'deal');
const log=current.activities.find(a=>a.id===first.id);
assert.equal(log.recordId,dealId);
assert.equal(log.accountId,accountId);
assert.equal(log.occurredAt,day(-1)+'T11:20:00');
assert.equal(log.date.slice(0,10),today);
const accountTask={targetKind:'account',targetId:accountId,title:'수량  확인',due:day(1),owner:'owner'};
await request(tasks,{action:'create',values:accountTask},409);
await request(quick,await payload({kind:'account',targetId:accountId,version:current.accounts[0].version}),409);
assert.equal((await snapshot()).activities.length,current.activities.length);
const active={taskId:first.followupId,taskVersion:1,plan:'change',title:'포장 일정 확인'};
await request(quick,await payload({...active,taskVersion:0}),409);
await request(quick,await payload(active));
assert.equal((await snapshot()).deals[0].next,active.title);
const extra=await request(quick,await payload({plan:'extra',title:'시제품 평가',due:day(2)}));
const finish={...active,plan:'finish',title:'시제품 평가',taskVersion:2,due:day(2)};
const before=await snapshot();
await request(quick,await payload(finish),409);
const rolledBack=await snapshot();
assert.deepEqual(rolledBack.followups,before.followups);
assert.deepEqual(rolledBack.activities,before.activities);
assert.deepEqual(rolledBack.deals,before.deals);
const next=await request(quick,await payload({...finish,due:day(3)}));
const finished=await snapshot();
assert.equal(finished.followups.find(t=>t.id===first.followupId).status,'완료');
assert.equal(finished.followups.filter(t=>t.status==='대기').length,2);
assert.equal(finished.deals[0].next,finish.title);
const move=(id,version,n,reason,status=200)=>request(tasks,{id,version,action:'reschedule',values:{due:day(n),reason}},status);
const outcomes=await Promise.all([move(extra.followupId,1,4,'월말 조정',[200,409]),move(next.followupId,1,4,'납기 조정',[200,409])]);
assert.deepEqual(outcomes.map(o=>o.status).sort(),[200,409]);
const rejected=outcomes.findIndex(o=>o.status===409);
assert.match(outcomes[rejected].result.error,/같은 대기 업무/);
const afterMove=(await snapshot()).followups;
const rejectedId=[extra.followupId,next.followupId][rejected];
assert.deepEqual(afterMove.find(t=>t.id===rejectedId),finished.followups.find(t=>t.id===rejectedId));
const shifted=afterMove.find(t=>t.due===day(4));
await move(shifted.id,shifted.version,6,'개발 일정 조정');
const delays=(await snapshot()).postponed;
assert.equal(delays.find(h=>h.followupId===shifted.id).times,2);
assert.equal(delays.find(h=>h.followupId===shifted.id).reason,'개발 일정 조정');
assert.deepEqual((await request('/api/workspace',null,200,'staff')).postponed,[]);
const backup=await request('/api/admin/backup');
for(const version of [31,30]) {
  const db=openLocalSqlite();
  try {
    if(version===30){
      backup.format='salesinfo-portable-v30';
      for(const row of backup.tables.activities){delete row.occurredAt;delete row.replyDeliveryId;}
      for(const row of backup.tables.quick_entries)delete row.independent;
      for(const row of backup.tables.followup_history)delete row.reason;
      backup.sha256=createHash('sha256').update(JSON.stringify(backup.tables)).digest('hex');
    }
    restoreIntoEmptyDatabase(db,backup);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM quick_entries').get().n,4);
  } finally {db.close();}
}
console.log('활동·후속 업무 권한, 일정 충돌과 일괄 저장 취소, 반복 연기, v30·v31 복구 통과');
