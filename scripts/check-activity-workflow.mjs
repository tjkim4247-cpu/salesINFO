import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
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
const finish={...active,stage:'제안',plan:'finish',title:'시제품 평가',taskVersion:2,due:day(2)};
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
assert.equal(finished.deals[0].stage,'제안');
assert.equal(finished.activities.filter(a=>a.type==='상태 변경'&&a.text==='발굴 → 제안').length,1);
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
// Re-registering a carried task must not create another pending ID. Verify
// conflicting edits, intentional independent copies and archived evidence.
const monday=day(-((new Date(today).getUTCDay()+6)%7));
const lastMonday=new Date(Date.parse(monday)-7*86400000).toISOString().slice(0,10);
const meeting={targetKind:'meeting',targetId:monday,owner:'owner',title:'샘플 회신 확인',due:today};
const addMeeting=(fields={},expected=201)=>request(tasks,{action:'create',values:{...meeting,...fields}},expected);
const changeMeeting=(id,version,action,values={},expected=200)=>request(tasks,{id,version,action,values},expected);
const {id:carried}=await addMeeting({targetId:lastMonday,due:day(-2)});
await changeMeeting(carried,1,'reschedule',{due:day(-1),reason:'연락 연기'});
await changeMeeting(carried,2,'reschedule',{due:today,reason:'일정 재확인'});
const beforeMeeting=await snapshot();
const delay=beforeMeeting.postponed.find(row=>row.followupId===carried);
assert.deepEqual([delay.times,delay.reason],[2,'일정 재확인']);
await addMeeting({title:'샘플회신확인'},409);
await addMeeting({separateFrom:carried,separateVersion:2},409);
const {id:later}=await addMeeting({due:day(1)});
await changeMeeting(later,1,'reschedule',{due:today},409);
const {id:delegated}=await addMeeting({owner:'staff'});
await changeMeeting(delegated,1,'reassign',{owner:'owner'},409);
assert.equal((await snapshot()).followups.find(t=>t.id===later).version,1);
const {id:separate}=await addMeeting({separateFrom:carried,separateVersion:3,note:'별도 확인'});
const reportPath='/api/weekly-meetings';
const frozen=(await request(reportPath,{action:'finalize',week:monday,version:0})).report.archivedActions;
assert.equal(frozen.filter(t=>t.actionId===carried && t.sourceWeek===lastMonday && t.status==='대기').length,1);
await changeMeeting(carried,3,'complete');
await changeMeeting(carried,4,'reopen');
await changeMeeting(separate,1,'cancel');
const afterMeeting=await snapshot();
assert.notEqual(beforeMeeting.followupRevision,afterMeeting.followupRevision);
assert.equal(afterMeeting.followups.filter(t=>t.id===carried && t.targetId===lastMonday && t.status==='대기').length,1);
assert.equal(afterMeeting.followups.find(t=>t.id===separate).status,'취소');
assert.deepEqual((await request(reportPath+'?week='+monday)).archivedActions,frozen);
await changeMeeting(later,1,'complete');
const {id:replacement}=await addMeeting({due:day(1)});
await changeMeeting(later,2,'reopen',{},409);
assert.equal((await snapshot()).followups.find(t=>t.id===replacement).status,'대기');
console.log('주간회의 이월·중복 방지·기한 및 담당자 변경·별도 업무·재개·확정본 보존 통과');

const backup=await request('/api/admin/backup');
assert.equal(backup.format,'salesinfo-portable-v38');
for(const version of [38,37,36,35,34,33,32,31,30]) {
  const db=openLocalSqlite();
  try {
    if(version===37){
      backup.format='salesinfo-portable-v37';
      for(const row of backup.tables.weekly_meeting_actions)delete row.separateFrom;
      backup.sha256=createHash('sha256').update(JSON.stringify(backup.tables)).digest('hex');
    }
    if(version===36){
      backup.format='salesinfo-portable-v36';
      for(const row of backup.tables.followups)delete row.processRef;
      backup.sha256=createHash('sha256').update(JSON.stringify(backup.tables)).digest('hex');
    }
    if(version===35) backup.format='salesinfo-portable-v35';
    if(version===34){
      backup.format='salesinfo-portable-v34';
      for(const row of backup.tables.followups){delete row.visitId;delete row.visitPlan;}
      backup.sha256=createHash('sha256').update(JSON.stringify(backup.tables)).digest('hex');
    }
    if(version===33){
      backup.format='salesinfo-portable-v33';
      for(const row of backup.tables.field_visits) delete row.samplePlanJson;
      backup.sha256=createHash('sha256').update(JSON.stringify(backup.tables)).digest('hex');
    }
    if(version===32){
      backup.format='salesinfo-portable-v32';
      for(const row of backup.tables.activities){delete row.replyResult;delete row.replyDue;}
      for(const row of backup.tables.deals) delete row.wonAmount;
      backup.sha256=createHash('sha256').update(JSON.stringify(backup.tables)).digest('hex');
    }
    if(version===31){
      backup.format='salesinfo-portable-v31';
      for(const row of backup.tables.quick_entries){
        delete row.sourceTaskId;delete row.taskAction;delete row.stageChange;
      }
      backup.sha256=createHash('sha256').update(JSON.stringify(backup.tables)).digest('hex');
    }
    if(version===30){
      backup.format='salesinfo-portable-v30';
      for(const row of backup.tables.activities){delete row.occurredAt;delete row.replyDeliveryId;}
      for(const row of backup.tables.quick_entries)delete row.independent;
      for(const row of [...backup.tables.followup_history,...backup.tables.meeting_followup_history])delete row.reason;
      backup.sha256=createHash('sha256').update(JSON.stringify(backup.tables)).digest('hex');
    }
    restoreIntoEmptyDatabase(db,backup);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM quick_entries').get().n,4);
    assert.equal(db.prepare('SELECT separateFrom FROM weekly_meeting_actions WHERE id=?').get(separate).separateFrom,version>=38?carried:'');
    assert.equal(db.prepare('SELECT status FROM weekly_meeting_actions WHERE id=?').get(carried).status,'대기');
    const link=db.prepare('SELECT sourceTaskId,stageChange FROM quick_entries WHERE id=?').get(next.id);
    assert.equal(link.sourceTaskId,version>=32?first.followupId:null);
    assert.equal(link.stageChange,version>=32?'발굴 → 제안':'');
  } finally {db.close();}
}
// Exercise the seller's own deal as a member, separate from the manager's review.
const seller=()=>request('/api/workspace',null,200,'staff');
assert.equal((await seller()).user.role,'member');
const ownAccount=await request(records,{action:'create',kind:'account',values:{name:'[합성] 영업점검',contact:'김구매'}},201,'staff');
const values={accountId:ownAccount.id,name:'샘플 테스트',amount:10,close:day(7),owner:'staff'};
const ownDeal=await request(records,{action:'create',kind:'deal',values},201,'staff');
const getDeal=async()=>(await seller()).deals.find(d=>d.id===ownDeal.id);
const call=async options=>request(quick,await payload({targetId:ownDeal.id,version:(await getDeal()).version,...options}),200,'staff');
const missed=(await seller()).quickTemplates.find(t=>t.id==='missed');
await call({templateId:missed.id,templateVersion:missed.version,note:missed.body,schedule:false});
const reviewSource=readFileSync(new URL('../dist/sales-progress.js',import.meta.url),'utf8');
const lastContact=data=>runInNewContext(reviewSource+'\nreviewContactDates()',{
  data,document:{addEventListener(){}},contactTypes:new Set(['전화 상담','현장 방문']),activityWhen:log=>log.occurredAt||log.date,
});
assert.equal(lastContact(await snapshot()).has(ownDeal.id),false);
const savedCall=await payload({targetId:ownDeal.id,version:(await getDeal()).version,
  note:'샘플 요청 확인',title:'샘플 전달',due:day(2),stage:'상담'});
await request(quick,{...savedCall,stage:'실주',outcome:' '},422,'staff');
await request(quick,{...savedCall,stage:'예약'},422,'staff');
await request(quick,{...savedCall,channel:'메모',schedule:false},422,'staff');
await request(quick,{...savedCall,kind:'account',targetId:ownAccount.id},422,'staff');
assert.equal((await getDeal()).stage,'발굴');
const follow=await request(quick,savedCall,200,'staff');
assert.deepEqual(await request(quick,savedCall,200,'staff'),follow);
const reviewed=await snapshot();
assert.equal(lastContact(reviewed).get(ownDeal.id).slice(0,10),today);
assert.equal((await getDeal()).stage,'상담');
assert.equal((await getDeal()).next,savedCall.title);
assert.equal(reviewed.activities.filter(a=>a.recordId===ownDeal.id&&a.type==='상태 변경').length,1);
await call({schedule:false,stage:'실주',outcome:'규격 차이'});
const lost=await getDeal();
assert.equal(lost.outcome,'규격 차이');
assert.equal(lost.closedAt.slice(0,10),today);
await call({schedule:false,stage:'협상'});
assert.equal((await getDeal()).closedAt,null);
await call({schedule:false,stage:'수주'});
assert.equal((await getDeal()).closedAt.slice(0,10),today);
assert.deepEqual(reviewed.followups.filter(t=>t.targetId===ownDeal.id&&t.status==='대기').map(t=>t.id),[follow.followupId]);
// Recording the last call does not require a new task. Keep the link and its original date.
const keep=await call({note:'수신처 확인',schedule:false,contextTaskId:follow.followupId,taskVersion:1});
const link=(await seller()).quickEntries.find(e=>e.id===keep.id);
assert.equal(link.sourceTaskId,follow.followupId);
assert.equal(link.due,savedCall.due);
assert.equal(keep.followupId,null);
const update=await payload({targetId:ownDeal.id,version:(await getDeal()).version,taskId:follow.followupId,
  taskVersion:1,title:savedCall.title,plan:'change',due:day(3),reason:'고객 일정 변경'});
await request(quick,{...update,taskOwner:'owner'},403,'staff');
await request(quick,update,200,'staff');
assert.equal((await seller()).quickEntries.find(e=>e.id===keep.id).dueReason,'고객 일정 변경');
const done=await payload({targetId:ownDeal.id,version:(await getDeal()).version,taskId:follow.followupId,
  taskVersion:2,plan:'complete',note:'수신 확인 완료'});
delete done.title;delete done.due;
await request(quick,{...done,confirmChange:false},422,'staff');
await request(quick,{...done,taskVersion:1},409,'staff');
await request(quick,{...done,taskId:extra.followupId},409,'staff');
const receipt=await request(quick,done,200,'staff');
assert.deepEqual(await request(quick,done,200,'staff'),receipt);
const final=await seller();
assert.equal(receipt.followupId,follow.followupId);
assert.equal(final.activities.filter(a=>a.id===receipt.id).length,1);
assert.deepEqual(final.followups.filter(t=>t.targetId===ownDeal.id).map(t=>t.status),['완료']);
assert.equal((await getDeal()).next,'');
console.log('상담·업무 권한, 일정 충돌과 원복, v30~38 복구, 영업담당자 상담 연결·기한 변경·완료만·단계 변경 통과');
