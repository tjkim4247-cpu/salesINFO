import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import { readFileSync } from 'node:fs';
import crm from '../dist/server/index.js';
import { localDatabase, openLocalSqlite } from './local-db.mjs';
import { restoreIntoEmptyDatabase } from './restore.mjs';
const db = localDatabase();
const env = {
  DB: db,
  SALESINFO_OWNER_ID: 'owner',
  SALESINFO_STAFF_EMAILS: 'rep@example.com'
};
const origin = 'https://local.salesinfo.test';
async function request(path, payload, expected = 200, user = 'rep') {
  const headers = {
    'oai-authenticated-user-id': user,
    'oai-authenticated-user-email': user + '@example.com'
  };
  if (payload) Object.assign(headers, {
    Origin: origin,
    'Content-Type': 'application/json'
  });
  const response = await crm.fetch(new Request(origin + path, {
    headers,
    method: payload ? 'POST' : 'GET',
    body: payload ? JSON.stringify(payload) : undefined
  }), env);
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body));
  return body;
}
const snapshot = () => request('/api/workspace');
await request('/api/workspace', null, 200, 'owner');
const {
  date
} = await snapshot();
const today = date.slice(0, 10);
const due = new Date(Date.parse(today) + 86400000 * 7).toISOString().slice(0, 10);
await db.batch(readFileSync(new URL('../cloudflare/seed-pack-demo.sql', import.meta.url), 'utf8').split(';').map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)));
const {
  id: accountId
} = await request('/api/records', {
  action: 'create',
  kind: 'account',
  values: {
    name: '검증 도시락',
    contact: '샘플 담당',
    owner: 'rep'
  }
}, 201);
const {
  packParts
} = await snapshot();
const [body, lid, other] = [...packParts].sort((a, b) => a.code.localeCompare(b.code));
assert.ok(packParts.every(p=>p.modelItemId===body.itemId && p.model===body.name && p.modelCode===body.code));
function legacyPackParts(backup) {
  backup.tables.pack_parts = backup.tables.pack_parts.map(({legacyModel, modelItemId, ...part}) =>
    ({...part, model:'이전 도시락 모델'}));
}
const path = '/api/field-sales';
const visit = {
  action: 'visit',
  requestId: 'V-' + 'A'.repeat(32),
  accountId,
  visitedOn: today,
  channel: '현장 방문',
  purpose: '도시락 테스트',
  nextAction: '샘플 전달'
};
const {
  id
} = await request(path, visit);
assert.equal((await request(path, visit)).id, id);
const getVisit = async () => (await snapshot()).fieldVisits.find(v => v.id === id);
const change = async (action, values = {}, status = 200, user = 'rep') => request(path, {
  action,
  id,
  version: (await getVisit()).version,
  ...values
}, status, user);
const lines = [body, lid].map(p => ({
  itemId: p.itemId,
  quantity: 1,
  bundle: '도시락'
}));
const delivery = {
  delivery: '현장 전달',
  plannedOn: today,
  reviewOn: due,
  lines
};
await change('samples', delivery);
await request(path, {
  action: 'samples',
  id,
  version: 1,
  ...delivery
}, 409);
const samples = async () => (await snapshot()).fieldSamples.filter(s => s.visitId === id);
const original = await samples();
const base = original.find(s => s.itemId === body.itemId);
const flat = original.find(s => s.itemId === lid.itemId);
await change('evaluate', {
  sampleId: base.id,
  status: '채택'
});
await change('evaluate', {
  sampleId: flat.id,
  status: '변경 요청',
  feedback: '높은 뚜껑 요청',
  reviewOn: due
});
await change('samples', {
  ...delivery,
  delivery: '택배',
  address: '시연 수령처',
  lines: [{
    itemId: other.itemId,
    quantity: 1,
    bundle: '도시락',
    replacesId: flat.id
  }]
});
const replacement = (await samples()).find(s => s.replacesId === flat.id);
await change('evaluate', {
  sampleId: replacement.id,
  status: '채택'
}, 409);
await change('deliver', {
  sampleId: replacement.id,
  deliveredOn: today,
  reviewOn: due
});
await change('evaluate', {
  sampleId: replacement.id,
  status: '채택'
});
// A separately quoted spare lid is not part of the initial order.
await change('samples', {...delivery,lines:[{itemId:lid.itemId,quantity:1,bundle:'별도 예비 뚜껑'}]});
const spare = (await samples()).find(s=>s.bundle==='별도 예비 뚜껑');
await change('evaluate',{sampleId:spare.id,status:'채택'});
const quoteLines = [{sampleId:spare.id,boxes:1,unitPrice:53},{
  sampleId: base.id,
  boxes: 30,
  unitPrice: 151
}, {
  sampleId: replacement.id,
  boxes: 30,
  unitPrice: 67
}];
const quoteForm = {
  title: '채택 조합',
  taxRate: 10,
  validUntil: due,
  lines: quoteLines
};
await change('quote', {
  ...quoteForm,
  lines: [{
    sampleId: flat.id,
    boxes: 1,
    unitPrice: 1
  }]
}, 422);
await change('next',{nextAction:'견적 작성 및 승인 요청',due});
const quoteReminder=(await snapshot()).followups.find(t=>t.visitId===id && t.visitPlan && t.status==='대기');
await change('quote', quoteForm);
assert.equal((await snapshot()).followups.find(t=>t.id===quoteReminder.id).status,'대기');
let qid = (await getVisit()).quoteId;
const quote = async () => (await snapshot()).quotes.find(q => q.id === qid);
assert.deepEqual((await quote()).items.map(i => i.quantity), [400, 12000, 12000]);
const review = async (action, user = 'rep', status = 200) => request('/api/quotes', {
  action,
  id: qid,
  version: (await quote()).version,
  values: {}
}, status, user);
await review('submit');
const submittedTask=(await snapshot()).followups.find(t=>t.id===quoteReminder.id);
assert.deepEqual([submittedTask.status,submittedTask.processRef],['완료','quote|'+id]);
await request('/api/followups',{action:'reopen',id:submittedTask.id,version:submittedTask.version,values:{}},409);
await review('approve', 'rep', 403);
await review('approve', 'owner');
const markDelivered=async id=>request('/api/quotes',{action:'deliver',id,version:(await snapshot()).quotes.find(q=>q.id===id).version,values:{channel:'방문',recipient:'검증용 담당자'}},200,(await snapshot()).quotes.find(q=>q.id===id).dealOwner);
await change('accept',{quoteId:qid,acceptedOn:today},409);
await markDelivered(qid);
await change('accept',{quoteId:qid,acceptedOn:today});
const previous = qid;
await change('revise');
qid = (await getVisit()).quoteId;
assert.notEqual(qid, previous);
assert.equal((await quote()).acceptedOn, '');
await change('quote', {
  ...quoteForm,
  recipient: 'saved',
  quoteVersion: (await quote()).version
});
await review('submit');
await review('approve', 'owner');
const documentHeaders = { 'oai-authenticated-user-id': 'rep', 'oai-authenticated-user-email':'rep@example.com' };
const print = await crm.fetch(new Request(origin+'/quotes/'+qid+'/print',{headers:documentHeaders}),env);
assert.equal(print.status,200);
assert.match(await print.text(),/400개\/박스 · 30박스/);
const pdf = await crm.fetch(new Request(origin+'/quotes/'+qid+'/pdf',{headers:documentHeaders}),env);
assert.equal(pdf.headers.get('content-type'),'application/pdf');
assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
await markDelivered(qid);
// Model a quote approved last week and accepted on its final valid day.
const yesterday = new Date(Date.parse(today)-86400000).toISOString().slice(0,10);
const approvedDay = new Date(Date.parse(today)-3*86400000).toISOString().slice(0,10);
await db.batch([db.prepare('UPDATE field_visits SET visitedOn=? WHERE id=?').bind(approvedDay,id),
  db.prepare('UPDATE quotes SET validUntil=?,createdAt=? WHERE id=?').bind(yesterday,approvedDay,qid),
  db.prepare("UPDATE quote_events SET date=? WHERE quoteId=? AND action IN ('승인','고객 전달')").bind(approvedDay,qid)]);
await change('order',{quoteId:qid},409);
await change('accept',{quoteId:qid,acceptedOn:today},422);
await change('accept',{quoteId:previous,acceptedOn:yesterday},409);
await change('accept',{quoteId:qid,acceptedOn:yesterday});
await change('accept',{quoteId:qid,acceptedOn:yesterday},409);
await change('order',{quoteId:qid,orderedOn:new Date(Date.parse(yesterday)-86400000).toISOString().slice(0,10),deliveryOn:due,
  reference:'수락 전 발주일 확인',lines:[{sampleId:base.id,boxes:1}]},422);
await change('order',{quoteId:qid,orderedOn:today,deliveryOn:due,reference:'첨부 저장 검증',lines:[{sampleId:base.id,boxes:1}],
  file:{name:'빈 발주서.pdf',encoded:''}},422);
assert.equal((await snapshot()).fieldOrders.length,0);
const filePayload={action:'add',kind:'quote',recordId:qid,name:'고객 확인.txt',encoded:Buffer.from('확인'.repeat(50000)).toString('base64')};
const proof=await request('/api/attachments',filePayload,201);
assert.equal((await snapshot()).attachments.find(f=>f.id===proof.id).recordId,qid);
await request('/api/attachments',{...filePayload,kind:'sample',recordId:'missing'},404);
const preview=await crm.fetch(new Request(origin+'/api/attachments/'+proof.id+'/preview',{headers:documentHeaders}),env);
assert.equal(await preview.text(),'확인'.repeat(50000));
const staleRevision = (await getVisit()).version;
await request(path, {
  action: 'order',
  id,
  version: staleRevision,
  quoteId: qid,
  orderedOn: today,
  deliveryOn: due,
  reference: '누락 검증',
  lines: [{
    sampleId: flat.id,
    boxes: 2
  }]
}, 422);
const orderForm = {
  quoteId: qid,
  orderedOn: today,
  deliveryOn: due,
  varianceType:'부분 발주',varianceNote:'합성 부분 발주 검증',
  reference: '고객 발주서 T-01',
  file: {name:'발주서.txt',encoded:Buffer.from('고객 발주서 T-01').toString('base64')},
  lines: [{
    sampleId: base.id,
    boxes: 1
  }, {
    sampleId: replacement.id,
    boxes: 2
  }]
};
await change('order',orderForm,422);
const policy={action:'order-policy',values:{percent:0,minimum:0}};
await request('/api/quotes',policy,403);
await request('/api/quotes',policy,200,'owner');
await change('order',{...orderForm,varianceNote:''},422);
const results = await Promise.all([0, 1].map(async () => {
  const headers = {
    'oai-authenticated-user-id': 'rep',
    'oai-authenticated-user-email': 'rep@example.com',
    Origin: origin,
    'Content-Type': 'application/json'
  };
  return (await crm.fetch(new Request(origin + path, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...orderForm,
      action: 'order',
      id,
      version: staleRevision
    })
  }), env)).status;
}));
assert.deepEqual(results.sort(), [200, 409]);
await change('order', orderForm, 409);
const state = await snapshot(),
  order = state.fieldOrders[0];
assert.equal(state.fieldOrders.length, 1);
assert.equal(state.attachments.filter(f=>f.kind==='order' && f.recordId===order.id).length,1);
assert.deepEqual(order.items.map(i => [i.code, i.quantity]), [[body.code, 400], [other.code, 800]]);
assert.equal(order.total, 125400);
const deal = state.deals.find(d => d.id === state.fieldVisits.find(v => v.id === id).dealId);
assert.equal(deal.stage, '수주');
assert.equal(Math.round(deal.amount * 10000), order.total);
const web = {
  submissionId: 'web-demo-00000001',
  name: '웹 담당',
  company: '웹 신청 고객',
  email: 'sample@example.com',
  topic: '제품·도입',
  note: '샘플 신청',
  sampleRequest: {
    phone: '000',
    address: '합성 수령처',
    lines: [{
      code: lid.code,
      quantity: 2
    }]
  }
};
await request('/api/web-inquiries', {
  ...web,
  sampleRequest: {
    ...web.sampleRequest,
    lines: [{
      code: lid.code,
      quantity: 3
    }]
  }
}, 422);
const receipt = await request('/api/web-inquiries', web, 201);
assert.equal((await request('/api/web-inquiries', web)).id, receipt.id);
const webVisit = (await snapshot()).fieldVisits.find(v => v.leadId === receipt.id);
assert.equal(webVisit.channel, '웹 신청');
await request(path, {
  action: 'next',
  id: webVisit.id,
  version: webVisit.version,
  nextAction: '담당자 확인',
  due
}, 403);
const recovery = openLocalSqlite();
try {
  restoreIntoEmptyDatabase(recovery, await request('/api/admin/backup', null, 200, 'owner'));
  assert.equal(recovery.prepare('SELECT acceptedOn FROM quotes WHERE id=?').get(qid).acceptedOn,yesterday);
  assert.equal(recovery.prepare('SELECT sum(length(encoded)) AS n FROM attachment_chunks WHERE attachmentId=?').get(proof.id).n,filePayload.encoded.length);
  assert.equal(recovery.prepare('SELECT total FROM field_orders').get().total, 125400);
  assert.equal(recovery.prepare('SELECT COUNT(*) AS n FROM field_samples').get().n, 5);
} finally {
  recovery.close();
}

const v25=await request('/api/admin/backup',null,200,'owner');
legacyPackParts(v25);
for(const row of v25.tables.quotes) delete row.acceptedOn;
for(const key of ['quick_entries','quick_templates','attachment_chunks','record_attachments','eco_sample_requests','pack_contacts','pack_reorders','pack_design_events']) delete v25.tables[key];
for(const row of v25.tables.leads) for(const k of ['phone','application','modelInterest','monthlyQty','launchOn']) delete row[k];
for(const row of v25.tables.field_visits) for(const k of ['modelInterest','monthlyQty','launchOn','reorderDue','disposition','dispositionNote']) delete row[k];
for(const row of v25.tables.tickets) for(const k of ['fieldOrderId','fieldItemCode','issueKind']) delete row[k];
v25.format='salesinfo-portable-v25';
v25.sha256=createHash('sha256').update(JSON.stringify(v25.tables)).digest('hex');
const oldRestore=openLocalSqlite();
try {
 restoreIntoEmptyDatabase(oldRestore,v25);
 assert.equal(oldRestore.prepare('SELECT COUNT(*) AS n FROM pack_parts WHERE modelItemId=? AND legacyModel=?').get(body.itemId,'이전 도시락 모델').n,3);
 assert.equal(oldRestore.prepare('SELECT total FROM field_orders WHERE id=?').get(order.id).total,order.total);
 assert.equal(oldRestore.prepare('SELECT phone FROM leads WHERE id=?').get(webVisit.leadId).phone,webVisit.contactPhone);
 assert.equal(oldRestore.prepare('SELECT disposition FROM field_visits WHERE id=?').get(id).disposition,'진행');
} finally {oldRestore.close();}
const repeatLines=[{sampleId:base.id,boxes:3}];
const repeatInput={priorId:order.id,orderedOn:today,deliveryOn:due,reference:'재주문 PO-2',reorderDue:due,lines:repeatLines};
await change('reorder',{...repeatInput,priorId:'unknown'},409);
await change('reorder',{...repeatInput,lines:[{sampleId:flat.id,boxes:1}]},422);
const repeatPlan=await request('/api/quick-entries',{kind:'visit',targetId:id,requestId:'E-'+'AB'.repeat(16),
  version:(await getVisit()).version,channel:'전화 상담',note:'재주문 수량 검토',schedule:true,
  plan:'create',title:'재주문 수량과 납기 협의',due,confirmChange:true});
await change('reorder',repeatInput);
const afterRepeat=await getVisit();
assert.equal((await snapshot()).followups.find(t=>t.id===repeatPlan.followupId).status,'완료');
assert.deepEqual([afterRepeat.reorderDue,afterRepeat.nextAction],[due,'']);
const repeat=(await snapshot()).packReorders[0];
assert.equal(repeat.items[0].unitPrice,order.items[0].unitPrice);
assert.equal(repeat.items[0].quantity,1200);
assert.equal(Math.round((await snapshot()).deals.find(d=>d.id===repeat.dealId).amount*10000),repeat.total);
await change('reorder',repeatInput,409);
await change('reorder',{...repeatInput,priorId:repeat.id,reference:'재주문 PO-3',lines:[{sampleId:base.id,boxes:1}]});
assert.equal((await snapshot()).packReorders.at(-1).priorId,repeat.id);
const priorUsage=await request('/api/followups',{action:'create',values:{targetKind:'deal',targetId:repeat.dealId,
  title:'고객 사용 결과 확인',due,note:'고객이 미리 요청한 일정'}},201);
await change('delivery-confirm',{orderId:repeat.id,occurredOn:today,note:'담당자 전량 수령',useDue:due});
const usageTasks=(await snapshot()).followups.filter(t=>t.targetId===repeat.dealId && t.title==='고객 사용 결과 확인');
assert.deepEqual(usageTasks.map(t=>[t.id,t.note,t.processRef]),[[priorUsage.id,'고객이 미리 요청한 일정','usage|'+repeat.id]]);
await change('delivery-confirm',{orderId:repeat.id,occurredOn:today,note:'중복'},409);
const ticketValues={title:'뚜껑 결합 문의',accountId,owner:'rep',source:'전화',priority:'보통',due:due+'T17:00',fieldOrderId:repeat.id,fieldItemCode:body.code,issueKind:'규격·호환'};
await request('/api/records',{action:'create',kind:'ticket',values:{...ticketValues,fieldItemCode:lid.code}},422);
await request('/api/records',{action:'create',kind:'ticket',values:{...ticketValues,accountId:webVisit.accountId}},422);
const quality=await request('/api/records',{action:'create',kind:'ticket',values:ticketValues},201);
assert.equal((await snapshot()).tickets.find(t=>t.id===quality.id).fieldOrderId,repeat.id);

const inquiry={submissionId:'custom-inquiry-001',company:'맞춤 도시락 합성 고객',name:'구매 담당',email:'buyer@example.test',topic:'맞춤 개발',note:'도시락 누수 개선',phone:'000',application:'도시락 포장',modelInterest:'타원형 몸체·뚜껑',monthlyQty:8000,launchOn:due};
const inquiryReceipt=await request('/api/web-inquiries',inquiry,201);
assert.equal((await request('/api/web-inquiries',inquiry)).id,inquiryReceipt.id);
const customLead=(await snapshot()).leads.find(l=>l.id===inquiryReceipt.id);
const start={action:'lead-visit',id:customLead.id,version:customLead.version,visitedOn:today,channel:'전화 상담',purpose:customLead.application,needs:customLead.note,nextAction:'샘플 전달',due};
await request(path,start,403);
const customId=(await request(path,start,200,'owner')).id;
assert.equal((await request(path,start,200,'owner')).id,customId);
const custom=async()=> (await snapshot()).fieldVisits.find(v=>v.id===customId);
const update=async(action,values={},status=200,user='owner')=>request(path,{action,id:customId,version:(await custom()).version,...values},status,user);
assert.deepEqual([(await custom()).monthlyQty,(await custom()).dealId],[8000,null]);
assert.equal((await snapshot()).followups.find(f=>f.originKey==='intake:'+customLead.id).status,'완료');
await update('contact',{channel:'현장 방문',occurredOn:today,note:'실제 포장 확인',nextAction:'뚜껑 시안',due});
await update('disposition',{disposition:'보류',dispositionNote:'고객 일정 연기',due});
await update('samples',delivery,409);
await update('disposition',{disposition:'진행',dispositionNote:'진행 요청',due});
await update('samples',delivery);
const prototype=(await snapshot()).fieldSamples.find(s=>s.visitId===customId);
const progress=(stage,fields={},status=200,user='rep')=>update('design',{title:'전용 몸체',spec:'밀폐부 높이 조정',documentRef:'DR-01',assignee:'rep',due,stage,...fields},status,user);
await progress('요청',{},403);
await progress('요청',{},200,'owner');
await progress('시안 등록');
await progress('시제품 평가',{sampleId:flat.id},422);
await progress('시제품 평가',{sampleId:prototype.id});
await progress('보완 요청');
await progress('시안 등록',{documentRef:'DR-02'});
await progress('시제품 평가',{sampleId:prototype.id});
const customQuote={title:'맞춤 용기',validUntil:due,taxRate:10,recipient:'primary',lines:[{sampleId:prototype.id,boxes:1,unitPrice:151}]};
await update('quote',customQuote,409);
await progress('고객 확정',{documentRef:''},422);
await progress('고객 확정',{documentRef:'고객 확인 DR-02'});
await update('quote',customQuote);
await progress('금형 진행');
await progress('양산 준비');
const customState=await snapshot();
const quoted=customState.quotes.find(q=>q.id===customState.fieldVisits.find(v=>v.id===customId).quoteId);
assert.equal(quoted.items[0].designRevision,2);
assert.equal(quoted.items[0].designApproval,'고객 확인 DR-02');
assert.equal(customState.leads.find(l=>l.id===customLead.id).dealId,quoted.dealId);
const reportWeek=await request('/api/weekly-meetings');
const won=reportWeek.members.find(member=>member.id==='rep').selected;
assert.equal(won.won,3);
assert.equal(Math.round(won.wonAmount*10000),order.total+customState.packReorders.reduce((a,o)=>a+o.total,0));
// Separate purchase dates for a second account must not affect this customer's cadence.
const makeCycleOrder=(visitId,orderedOn)=>({visitId,orderedOn,items:[{catalogId:'body',name:'몸체'}]});
const cycleFixture={data:{fieldOrders:[makeCycleOrder('a','2026-01-02'),makeCycleOrder('b','2026-01-04')],
 packReorders:[makeCycleOrder('a','2026-01-09'),makeCycleOrder('a','2026-01-09'),makeCycleOrder('a','2026-01-16')]},
 packVisitById:id=>({id,accountId:id}),shiftCalendarDate:(d,days)=>new Date(Date.parse(d)+days*86400000).toISOString().slice(0,10)};
const cycles=runInNewContext(readFileSync(new URL('../dist/pack-lifecycle.js',import.meta.url),'utf8')+'\npackCycles()',cycleFixture);
assert.equal(cycles.find(c=>c.accountId==='a').interval,7);
assert.equal(cycles.find(c=>c.accountId==='a').due,'2026-01-23');
assert.equal(cycles.find(c=>c.accountId==='b').due,'');
const backup26=await request('/api/admin/backup',null,200,'owner');
for (const key of ['quick_entries','quick_templates','eco_sample_requests','record_attachments','attachment_chunks']) delete backup26.tables[key];
for (const row of backup26.tables.quotes) delete row.acceptedOn;
backup26.format='salesinfo-portable-v26';
backup26.sha256=createHash('sha256').update(JSON.stringify(backup26.tables)).digest('hex');
const restored=openLocalSqlite();
try {
 restoreIntoEmptyDatabase(restored,backup26);
 assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM pack_reorders').get().n,2);
 assert.equal(restored.prepare('SELECT stage FROM pack_design_events ORDER BY rowid DESC LIMIT 1').get().stage,'양산 준비');
 assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM pack_contacts').get().n,3);
 assert.equal(restored.prepare("SELECT COUNT(*) AS n FROM pack_contacts WHERE visitId=? AND note='재주문 수량 검토'").get(id).n,1);
 assert.equal(restored.prepare('SELECT fieldOrderId FROM tickets WHERE id=?').get(quality.id).fieldOrderId,repeat.id);
} finally { restored.close(); }
console.log('두레 전체 흐름: 웹 리드·첫 연락, 재방문, 보류·재개, 개발 담당자와 시안 2차 확정, 발주별 재주문·실적·납품·품질 문의 및 복구 통과');


{
// The future adapter and manual entry share a receipt and never create a shipment at intake.
const ecoPayload={company:'[검증] 국물 도시락',name:'구매 담당',phone:'000',topic:'용기 샘플',application:'국물 포장',note:'뚜껑 비교',
  ecoSample:{channel:'board',boardNo:5,kind:'post',articleNo:'12345',requested:['몸체','높은 뚜껑','제한 품목','모델 D','모델 E','추가 모델']}};
const sourceApi='/api/web-inquiries';
const {key:demoKey}=await request('/api/intake-key',{},201,'owner');
async function fromBoard(payload,expectedStatus) {
  const response=await crm.fetch(new Request(origin+sourceApi,{method:'POST',headers:{'Content-Type':'application/json','X-Salesinfo-Intake-Key':demoKey},body:JSON.stringify(payload)}),env);
  const result=await response.json();
  assert.equal(response.status,expectedStatus,JSON.stringify(result));
  return result;
}
for(const patch of [{kind:'comment'},{boardNo:6},{articleNo:'잘못된 번호'}]) await fromBoard({...ecoPayload,ecoSample:{...ecoPayload.ecoSample,...patch}},422);
const received=await fromBoard(ecoPayload,201);
assert.equal((await fromBoard({...ecoPayload,submissionId:'different-retry-key'},200)).id,received.id);
await fromBoard({...ecoPayload,note:'다른 본문'},409);
const ecoState=await snapshot();
const intakeVisit=ecoState.fieldVisits.find(v=>v.leadId===received.id);
assert.equal(ecoState.ecoRequests.filter(r=>r.visitId===intakeVisit.id).length,1);
assert.equal(ecoState.fieldSamples.filter(s=>s.visitId===intakeVisit.id).length,0);
assert.equal(intakeVisit.dealId,null);
const ecoAction=async (visitId,action,values,expected=200,actor='owner')=>request(path,{action,id:visitId,version:(await snapshot()).fieldVisits.find(v=>v.id===visitId).version,...values},expected,actor);
const review={plannedOn:today,reviewOn:due,address:'합성 수령처',decisions:[{itemId:body.itemId,quantity:2},{itemId:lid.itemId,quantity:1},...Array.from({length:4},()=>({reason:'재고·제공 제한'}))]};
await ecoAction(intakeVisit.id,'eco-review',review,403,'rep');
await request('/api/attachments',{action:'add',kind:'visit',recordId:intakeVisit.id,name:'자료.txt',encoded:'dGVzdA=='},403,'rep');
await ecoAction(intakeVisit.id,'samples',delivery,409);
await ecoAction(intakeVisit.id,'eco-review',{...review,address:''},422);
await ecoAction(intakeVisit.id,'eco-review',{...review,decisions:review.decisions.slice(1)},422);
const excessive=await ecoAction(intakeVisit.id,'eco-review',{...review,decisions:Array.from({length:6},(_,i)=>({itemId:'CI-'+i,quantity:1}))},422);
assert.match(excessive.error,/5종/);
await ecoAction(intakeVisit.id,'eco-review',review);
await ecoAction(intakeVisit.id,'eco-review',review,409);
const reviewed=(await snapshot()).ecoRequests.find(r=>r.visitId===intakeVisit.id);
const deliveredId=reviewed.decisions[0].sampleId;
const deliverSample={sampleId:deliveredId,deliveredOn:today,reviewOn:due};
await ecoAction(intakeVisit.id,'deliver',deliverSample,409);
await ecoAction(intakeVisit.id,'eco-notify',{},409);
await ecoAction(intakeVisit.id,'unavailable',{sampleId:reviewed.decisions[1].sampleId,feedback:'출고 전 품절 확인',reviewOn:due});
await ecoAction(intakeVisit.id,'eco-ship',{shippedOn:today,tracking:'TEST-01'});
await ecoAction(intakeVisit.id,'eco-ship',{shippedOn:today,tracking:'TEST-01'},409);
await ecoAction(intakeVisit.id,'deliver',deliverSample);
const quickEco = async (seq,templateId,taskId='') => {
  const state = await snapshot();
  const template = state.quickTemplates.find(t=>t.id===templateId);
  return request('/api/quick-entries',{kind:'visit',targetId:intakeVisit.id,requestId:'E-'+seq.repeat(32),
    version:state.fieldVisits.find(v=>v.id===intakeVisit.id).version,channel:'전화 상담',
    templateId,templateVersion:template.version,sampleId:deliveredId,note:template.name,
    schedule:true,title:template.nextAction,due,confirmChange:true,taskId,
    taskVersion:state.followups.find(t=>t.id===taskId)?.version},200,'owner');
};
const testCall = await quickEco('A','testing');
assert.equal((await snapshot()).fieldSamples.find(s=>s.id===deliveredId).status,'평가 대기');
await ecoAction(intakeVisit.id,'evaluate',{sampleId:deliveredId,status:'채택',feedback:'포장 테스트 완료',reviewOn:due});
await ecoAction(intakeVisit.id,'quote',{...customQuote,lines:[{sampleId:deliveredId,boxes:1,unitPrice:151}]});
const adoptedQuote=(await snapshot()).fieldVisits.find(v=>v.id===intakeVisit.id).quoteId;
const quoteBeforeCall = (await snapshot()).quotes.find(q=>q.id===adoptedQuote);
assert.equal((await snapshot()).followups.find(t=>t.id===testCall.followupId).status,'완료');
const priceCall=await quickEco('B','price');
assert.notEqual(priceCall.followupId,testCall.followupId);
assert.deepEqual((await snapshot()).quotes.find(q=>q.id===adoptedQuote),quoteBeforeCall);
for (const action of ['submit','approve']) {
  const {version}=(await snapshot()).quotes.find(q=>q.id===adoptedQuote);
  await request('/api/quotes',{action,id:adoptedQuote,version,values:{}},200,'owner');
}
await markDelivered(adoptedQuote);
await ecoAction(intakeVisit.id,'accept',{quoteId:adoptedQuote,acceptedOn:today});
await ecoAction(intakeVisit.id,'order',{...orderForm,quoteId:adoptedQuote,reference:'합성 초도 발주',lines:[{sampleId:deliveredId,boxes:1}]});
const firstOrder=(await snapshot()).fieldOrders.find(o=>o.visitId===intakeVisit.id);
assert.equal(firstOrder.quoteId,adoptedQuote);
assert.equal(firstOrder.items[0].sampleId,deliveredId);
assert.equal((await quickEco('C','repeat',priceCall.followupId)).followupId,priceCall.followupId);
await ecoAction(intakeVisit.id,'cadence',{reorderDue:today});
const afterCall=await snapshot();
assert.deepEqual(afterCall.fieldOrders.find(o=>o.visitId===intakeVisit.id),firstOrder);
assert.equal(afterCall.followups.find(f=>f.id===priceCall.followupId).due,today);
assert.equal(afterCall.fieldVisits.find(v=>v.id===intakeVisit.id).due,today);
assert.equal(afterCall.quickEntries.filter(q=>q.followupId===testCall.followupId).length,1);
assert.equal(afterCall.quickEntries.filter(q=>q.followupId===priceCall.followupId).length,2);
assert.equal(afterCall.activities.filter(a=>a.visitId===intakeVisit.id && a.id===testCall.id).length,1);
const orderedVisit=afterCall.fieldVisits.find(v=>v.id===intakeVisit.id);
const separate=await request('/api/quick-entries',{kind:'visit',targetId:orderedVisit.id,requestId:'E-'+'D1'.repeat(16),
  version:orderedVisit.version,channel:'전화 상담',note:'납품 후 포장 확인',schedule:true,plan:'extra',title:'내부 출고 검토',due},200,'owner');
const afterExtra=await snapshot();
const extraContact=afterExtra.packContacts.find(c=>c.visitId===orderedVisit.id && c.note==='납품 후 포장 확인');
assert.deepEqual([extraContact.nextAction,extraContact.due],['','']);
assert.equal(afterExtra.quickEntries.find(q=>q.id===separate.id).nextAction,'내부 출고 검토');
assert.equal(afterExtra.followups.find(t=>t.id===separate.followupId).visitPlan,0);
assert.equal(afterExtra.fieldVisits.find(v=>v.id===orderedVisit.id).reorderDue,today);
await ecoAction(intakeVisit.id,'eco-notify',{});
await ecoAction(intakeVisit.id,'eco-notify',{},409);
const second=await fromBoard({...ecoPayload,ecoSample:{...ecoPayload.ecoSample,articleNo:'12346',requested:['제한 품목']}},201);
const secondVisit=(await snapshot()).fieldVisits.find(v=>v.leadId===second.id);
assert.equal(secondVisit.accountId,intakeVisit.accountId);
await ecoAction(secondVisit.id,'eco-review',{decisions:[{reason:'제공 제한'}]});
await ecoAction(secondVisit.id,'eco-notify',{});
const room=await request(sourceApi,{...ecoPayload,submissionId:'reservation-00001',ecoSample:{channel:'showroom',requested:['몸체']}},201);
const roomVisit=(await snapshot()).fieldVisits.find(v=>v.leadId===room.id);
await ecoAction(roomVisit.id,'eco-review',{decisions:[review.decisions[0]],reviewOn:due},422);
await ecoAction(roomVisit.id,'eco-review',{decisions:[review.decisions[0]],appointmentAt:today+'T10:00',reviewOn:due});
const roomSample=(await snapshot()).fieldSamples.find(s=>s.visitId===roomVisit.id);
await ecoAction(roomVisit.id,'deliver',{sampleId:roomSample.id,deliveredOn:today,reviewOn:due});
assert.equal((await snapshot()).ecoRequests.find(r=>r.visitId===roomVisit.id).status,'방문 전달 완료');
const finalBackup=await request('/api/admin/backup',null,200,'owner');
const ecoRecovery=openLocalSqlite();
try {
  restoreIntoEmptyDatabase(ecoRecovery,finalBackup);
  const restoredBoard=ecoRecovery.prepare('SELECT status,tracking,decisionsJson FROM eco_sample_requests WHERE articleNo=?').get('12345');
  assert.equal(restoredBoard.status,'수령 완료');
  assert.equal(restoredBoard.tracking,'TEST-01');
  assert.equal(JSON.parse(restoredBoard.decisionsJson)[0].sampleId,deliveredId);
} finally {ecoRecovery.close();}
console.log('에코두레 게시글 중복·댓글 제외, 품목 검토·제외·5종, 출고→수령→채택 견적→승인→초도 발주, 전화 예약 및 복구 통과');
}
console.log('두레 현장 영업: 샘플 교체·채택, 변경 견적, 역할별 승인, 초도 발주, 웹 신청 중복 방지, 백업 복구 통과');

// A quick contact, the activity snapshot and its appointment are one transaction.
{
  const masterPath = '/api/quick-templates';
  const quickPath = '/api/quick-entries';
  const template = {name:'검증 뚜껑',stage:'샘플 평가 대기',channel:'현장 방문',part:'뚜껑',
    sortOrder:1,body:'{담당자}에게서 {품목명} 변경 요청을 받음.',nextAction:'높은 뚜껑 확인',days:'3',guide:'샘플 평가',active:1};
  await request(masterPath,template,403);
  const created = await request(masterPath,template,200,'owner');
  await request(masterPath,template,409,'owner');
  const originVisit = await request(path,{...visit,requestId:'V-'+'B'.repeat(32),due});
  const visitId = originVisit.id;
  const current = async () => (await snapshot()).fieldVisits.find(v=>v.id===visitId);
  await request(path,{action:'samples',id:visitId,version:(await current()).version,...delivery});
  const parts = (await snapshot()).fieldSamples.filter(s=>s.visitId===visitId);
  const selected = parts.find(s=>s.itemId===lid.itemId);
  const log = {requestId:'E-'+'1'.repeat(32),kind:'visit',targetId:visitId,version:(await current()).version,
    channel:'현장 방문',note:'평뚜껑 대신 높은 뚜껑을 요청함.',templateId:created.id,templateVersion:1,
    sampleId:selected.id,schedule:true,title:template.nextAction,due:today,taskId:'',confirmChange:true};
  await request(quickPath,{...log,confirmChange:false},422);
  await request(quickPath,{...log,channel:'전화 상담'},409);
  await request(quickPath,{...log,sampleId:parts.find(s=>s.itemId===body.itemId).id},422);
  assert.ok(!(await snapshot()).quickEntries.some(e=>e.targetId===visitId));
  const [first,repeated] = await Promise.all([request(quickPath,log),request(quickPath,log)]);
  assert.equal(first.followupId,repeated.followupId);
  await request(quickPath,{...log,note:'다른 기록'},409);
  const after = await snapshot();
  assert.equal(after.packContacts.filter(c=>c.visitId===visitId).length,1);
  assert.equal(after.activities.find(a=>a.id===first.id).text,log.note);
  assert.deepEqual(after.activities.filter(a=>a.visitId===visitId && a.text===log.note).map(a=>a.id),[first.id]);
  assert.equal(after.quickEntries[0].sampleId,selected.id);
  assert.equal(after.fieldSamples.find(s=>s.id===selected.id).status,'평가 대기');
  const task = after.followups.find(f=>f.id===first.followupId);
  assert.equal(task.title,log.title);
  const next = {...log,requestId:'E-'+'2'.repeat(32),version:(await current()).version,taskId:task.id,taskVersion:task.version,due};
  await request(quickPath,{...next,taskVersion:0},409);
  const updated = await request(quickPath,next);
  assert.equal(updated.followupId,task.id);
  assert.equal((await current()).due,due);
  await request('/api/followups',{id:task.id,version:task.version+1,action:'reschedule',values:{due:today}});
  assert.equal((await current()).due,today);
  await request(masterPath,{...template,id:created.id,version:1,name:'비활성 항목',active:0},200,'owner');
  assert.ok(!(await snapshot()).quickTemplates.some(t=>t.id===created.id));
  const history = await request(masterPath+'?id='+created.id,null,200,'owner');
  assert.deepEqual(history.history.map(item=>item.name),['비활성 항목',template.name]);
  await request(quickPath,{...next,requestId:'E-'+'3'.repeat(32),version:(await current()).version},409);
  await request(quickPath,{kind:'visit',targetId:visitId,requestId:'E-'+'4'.repeat(32),version:(await current()).version,
    note:'고객 참고 사항',channel:'메모',schedule:false});
  assert.equal((await current()).due,today);
  const linkedTask = async () => (await snapshot()).followups.find(f=>f.id===task.id);
  const editVisit = async (action,fields) => request(path,{id:visitId,version:(await current()).version,action,...fields});
  await editVisit('contact',{channel:'전화 상담',occurredOn:today,note:'추가 통화',nextAction:'고객 회신 확인',due});
  assert.equal((await linkedTask()).title,'고객 회신 확인');
  assert.equal((await linkedTask()).due,due);
  const beforeRename = (await snapshot()).followupRevision;
  await editVisit('next',{nextAction:'추가 회신 확인',due});
  assert.equal((await linkedTask()).title,'추가 회신 확인');
  assert.notEqual((await snapshot()).followupRevision,beforeRename);
  await editVisit('disposition',{disposition:'보류',dispositionNote:'확인 대기',due:today});
  assert.equal((await linkedTask()).due,today);
  await editVisit('disposition',{disposition:'진행',dispositionNote:'상담 재개',due});
  assert.equal((await linkedTask()).due,due);
  await editVisit('disposition',{disposition:'종료',dispositionNote:'고객 확인',completeQuick:'yes'});
  assert.equal((await linkedTask()).status,'완료');
  await editVisit('disposition',{disposition:'진행',dispositionNote:'고객 재문의',due});
  const reopened = await request(quickPath,{kind:'visit',targetId:visitId,requestId:'E-'+'7'.repeat(32),
    version:(await current()).version,channel:'전화 상담',note:'재문의',schedule:true,title:'새 연락',due,taskId:''});
  assert.notEqual(reopened.followupId,task.id);
  await request('/api/followups',{id:task.id,version:(await linkedTask()).version,action:'reopen',values:{}},409);
  const leadReceipt = await request('/api/web-inquiries',{...inquiry,submissionId:'quick-web-inquiry-001'},201);
  const workspace = await snapshot();
  const firstCall = workspace.followups.find(f=>f.targetId===leadReceipt.id);
  const attempt = {kind:'lead',targetId:leadReceipt.id,requestId:'E-'+'5'.repeat(32),
    version:workspace.leads.find(l=>l.id===leadReceipt.id).version,channel:'전화 상담',note:'통화 중',
    schedule:true,taskId:firstCall.id,taskVersion:firstCall.version,title:'다시 전화',due,confirmChange:true};
  await request(quickPath,attempt,403);
  assert.equal((await request(quickPath,attempt,200,'owner')).followupId,firstCall.id);
  const final = await snapshot();
  assert.equal(final.followups.filter(f=>f.targetId===leadReceipt.id).length,1);
  const quickLead = final.leads.find(l=>l.id===leadReceipt.id);
  assert.equal(quickLead.followUp,due);
  await request('/api/followups',{id:firstCall.id,version:firstCall.version+1,action:'complete',values:{}},200,'owner');
  const laterCall = await request(quickPath,{...attempt,requestId:'E-'+'6'.repeat(32),taskId:'',
    version:quickLead.version,title:'추가 확인'},200,'owner');
  assert.notEqual(laterCall.followupId,firstCall.id);
  await request('/api/followups',{id:firstCall.id,version:firstCall.version+2,action:'reopen',values:{}},409,'owner');
  await request('/api/followups',{id:laterCall.followupId,version:1,action:'reschedule',values:{due:today}},200,'owner');
  assert.equal((await snapshot()).leads.find(l=>l.id===quickLead.id).followUp,today);
  const recovered = openLocalSqlite();
  try {
    restoreIntoEmptyDatabase(recovered,await request('/api/admin/backup',null,200,'owner'));
    const entry = recovered.prepare('SELECT * FROM quick_entries WHERE id=?').get(first.id);
    assert.equal(entry.templateName,template.name);
    assert.equal(entry.followupId,task.id);
    assert.equal(entry.sampleId,selected.id);
  } finally { recovered.close(); }
  console.log('빠른 입력 마스터 권한·변경 이력, 상담·샘플 연결, 재전송, 기한 동기화, 웹 첫 연락 재사용 및 복구 통과');
}

// Deferred web applications keep the original request, contact and confirmed parts on one visit.
{
  const intake = '/api/web-inquiries';
  const requestBody = {
    ...web,topic:'용기 샘플',submissionId:'sample-recommend-001',company:'[검증] 포장 추천',
    note:'배달 중 쏠림 방지',monthlyQty:3000,phone:'000',application:'숙성회 2인 포장',
    sampleRequest:{mode:'추천',purpose:'숙성회 2인 포장',phone:'000',wanted:['몸체','뚜껑'],color:'검정',size:'500g',
      file:{name:'sample.txt',encoded:Buffer.from('synthetic file'.repeat(2000)).toString('base64')}}
  };
  const post = (payload,status)=>request(intake+'?withFile=1',payload,status);
  const bad = values=>post({...requestBody,sampleRequest:{...requestBody.sampleRequest,...values}},422);
  await bad({mode:'알 수 없음'});
  await bad({mode:'미등록',requestedModel:'  '});
  await bad({wanted:['unknown']});
  await bad({file:{name:'bad.png',encoded:'YWJj'}});
  await post({...requestBody,note:' '},422);
  const receipt = await post(requestBody,201);
  assert.equal((await post(requestBody,200)).id,receipt.id);
  const byLead = async leadId=>(await snapshot()).fieldVisits.find(v=>v.leadId===leadId);
  const first = await byLead(receipt.id);
  const samplesFor = async id=>(await snapshot()).fieldSamples.filter(s=>s.visitId===id);
  assert.equal(first.owner,'owner');
  const appointment = async visitId => (await snapshot()).followups.filter(t=>t.visitId===visitId && t.visitPlan && t.status==='대기');
  const initialTasks = await appointment(first.id);
  assert.equal(initialTasks.length,1);
  assert.equal(initialTasks[0].targetId,receipt.id);
  assert.equal(first.samplePlan.address,'');
  assert.deepEqual(first.samplePlan.wanted,['몸체','뚜껑']);
  assert.equal(first.monthlyQty,3000);
  assert.equal((await samplesFor(first.id)).length,0);
  assert.equal((await snapshot()).attachments.filter(file=>file.recordId===first.id).length,1);
  const confirm = {action:'confirm-model',id:first.id,version:first.version,note:'통화 후 추천',occurredOn:today,channel:'전화 상담',due,lines};
  const plan = {action:'plan-samples',id:first.id,version:first.version,delivery:'택배',plannedOn:today,reviewOn:due,address:'검증 전용 주소'};
  const adminChange = (values,status)=>request(path,values,status,'owner');
  await request(path,confirm,403);
  await adminChange({...confirm,action:'samples',...delivery},409);
  await adminChange(plan,409);
  await adminChange({...confirm,lines:[]},422);
  await adminChange({...confirm,note:''},422);
  await adminChange({...confirm,lines:[{itemId:'미등록',quantity:1}]},422);
  await adminChange({...confirm,lines:[{...lines[0],modelItemId:other.itemId}]},422);
  await adminChange({...confirm,lines:[{...lines[0],quantity:3}]},422);
  await adminChange({...confirm,lines:[{...lines[0],quantity:2},{...lines[0],bundle:'추가'}]},422);
  await adminChange(confirm,200);
  await adminChange(confirm,409);
  const ready = await byLead(receipt.id);
  assert.deepEqual((await appointment(first.id)).map(t=>[t.id,t.title,t.due]),[[initialTasks[0].id,ready.nextAction,due]]);
  assert.deepEqual(ready.samplePlan.confirmed.map(p=>p.code),[body.code,lid.code]);
  assert.ok(ready.samplePlan.confirmed.every(p=>p.modelItemId===body.itemId && p.modelCode===body.code));
  assert.equal(ready.samplePlan.confirmedBy,'owner');
  assert.equal((await samplesFor(first.id)).length,0);
  assert.equal((await snapshot()).packContacts.filter(c=>c.visitId===first.id).length,1);
  const confirmedLogs=(await snapshot()).activities.filter(a=>a.visitId===first.id && a.text===confirm.note);
  assert.equal(confirmedLogs.length,1);
  assert.equal(confirmedLogs[0].accountId,first.accountId);
  plan.version=ready.version;
  await adminChange({...plan,address:''},422);
  await adminChange({...plan,action:'samples',...delivery},409);
  await db.prepare('UPDATE pack_parts SET available=0 WHERE itemId=?').bind(lid.itemId).run();
  await adminChange(plan,422);
  await db.prepare('UPDATE pack_parts SET available=1,fitGroup=? WHERE itemId=?').bind('OTHER',lid.itemId).run();
  await adminChange(plan,422);
  await db.prepare('UPDATE pack_parts SET fitGroup=? WHERE itemId=?').bind(lid.fitGroup,lid.itemId).run();
  await db.prepare('UPDATE catalog_items SET name=? WHERE id=?').bind('변경된 모델명',body.itemId).run();
  await adminChange(plan,409);
  await db.prepare('UPDATE catalog_items SET name=? WHERE id=?').bind(body.name,body.itemId).run();
  await adminChange(plan,200);
  const planned = await byLead(receipt.id);
  assert.equal((await appointment(first.id)).length,0);
  await adminChange({...plan,version:planned.version},409);
  const created = await samplesFor(first.id);
  assert.deepEqual(created.map(s=>s.status),['전달 대기','전달 대기']);
  assert.ok(created.every(s=>s.address===plan.address && s.bundle==='도시락' && !s.deliveredOn));
  await adminChange({action:'deliver',id:first.id,version:planned.version,sampleId:created[0].id,deliveredOn:today,reviewOn:due},200);
  assert.equal((await samplesFor(first.id))[0].status,'평가 대기');

  await request('/api/inquiry-routes',{mapping:{'용기 샘플':'rep'}},200,'owner');
  const missing = {...requestBody,submissionId:'sample-missing-001',sampleRequest:{mode:'미등록',requestedModel:'고객 요청 180',
    phone:'000',purpose:'포장 상담',partText:'뚜껑 미정',lines:[lines[0]]}};
  const pending = await byLead((await request(intake,missing,201)).id);
  assert.equal(pending.owner,'rep');
  assert.equal(pending.samplePlan.known[0].code,body.code);
  assert.equal(pending.samplePlan.model,'고객 요청 180');
  await request(path,{action:'contact',id:pending.id,version:pending.version,note:'고객이 대체품에 동의',channel:'전화 상담',occurredOn:today,nextAction:'파트 확정',due});
  const contact = (await snapshot()).packContacts.find(c=>c.visitId===pending.id);
  assert.equal((await snapshot()).activities.filter(a=>a.visitId===pending.id && a.text===contact.note).length,1);
  await request('/api/records',{kind:'lead',action:'activity',id:pending.leadId,values:{type:'메모',text:'이전 화면에서 기록'}},409);
  const confirmExisting = {action:'confirm-model',id:pending.id,version:pending.version+1,contactId:contact.id,due,lines};
  await request(path,{...confirmExisting,contactId:ready.samplePlan.contactId},422);
  await request(path,confirmExisting);
  const changed = {...confirmExisting,version:pending.version+2,lines:[lines[0]]};
  await request(path,changed);
  const updated = await byLead(pending.leadId);
  assert.equal(updated.samplePlan.confirmed.length,1);
  assert.equal(updated.samplePlan.model,'고객 요청 180');
  assert.equal(updated.samplePlan.contactId,contact.id);
  assert.equal((await snapshot()).packContacts.filter(c=>c.visitId===pending.id).length,1);
  // Already-confirmed pre-migration visits can still be scheduled. Retain their original text.
  const previousPlan = {...updated.samplePlan,confirmed:updated.samplePlan.confirmed.map(
    ({modelItemId,modelCode,...part})=>({...part,model:'이전 도시락 모델'}))};
  await db.prepare('UPDATE field_visits SET samplePlanJson=? WHERE id=?').bind(JSON.stringify(previousPlan),pending.id).run();
  const nextAction='샘플 방문 전달 확인';
  await request(path,{action:'next',id:pending.id,version:updated.version,nextAction,due:today});
  const reserved=(await appointment(pending.id))[0];
  await request(path,{...plan,id:pending.id,version:(await byLead(pending.leadId)).version,delivery:'방문 예정',address:''});
  assert.deepEqual(await appointment(pending.id),[{...reserved,processRef:'deliver|'+(await samplesFor(pending.id))[0].id}]);
  assert.equal((await samplesFor(pending.id)).length,1);
  assert.equal((await byLead(pending.leadId)).samplePlan.confirmed[0].model,'이전 도시락 모델');
  assert.equal((await samplesFor(pending.id))[0].spec.modelItemId,body.itemId);
  const backup = await request('/api/admin/backup',null,200,'owner');
  const restored = openLocalSqlite();
  try {
    restoreIntoEmptyDatabase(restored,backup);
    const raw = restored.prepare('SELECT samplePlanJson FROM field_visits WHERE id=?').get(pending.id);
    assert.deepEqual(JSON.parse(raw.samplePlanJson),(await byLead(pending.leadId)).samplePlan);
  } finally {restored.close();}
  console.log('미확정·미등록 샘플 접수, 담당자 권한, 상담 근거, 모델 변경, 발송 전 검증, 평가 연결과 복구 통과');

  // Same customer and contact, different consultation IDs. Neither a separate
  // lead task nor the second visit should be replaced when the first is edited.
  const intakeVisit = async suffix=>byLead((await request(intake,{...missing,submissionId:'visit-followup-'+suffix},201)).id);
  const one=await intakeVisit('one'), two=await intakeVisit('two');
  const taskId=(await appointment(one.id))[0].id;
  const tasks='/api/followups';
  const change = async (action,values={},status=200) => {
    const t=(await snapshot()).followups.find(t=>t.id===taskId);
    return request(tasks,{id:t.id,version:t.version,action,values},status);
  };
  const title='도면 확인 후 전화';
  await request(path,{action:'next',id:one.id,version:one.version,nextAction:title,due});
  assert.deepEqual((await appointment(one.id)).map(t=>[t.id,t.title,t.due]),[[taskId,title,due]]);
  assert.equal((await snapshot()).leads.find(l=>l.id===one.leadId).followUp,due);
  assert.equal((await appointment(two.id))[0].title,two.nextAction);
  const createTask=(targetKind,targetId,title,status=201)=>request(tasks,{action:'create',values:{targetKind,targetId,title,due}},status);
  await createTask('lead',one.leadId,title,409);
  const manual=await createTask('lead',one.leadId,'별도 견적 검토');
  const added=await createTask('visit',one.id,'추가 자료 발송');
  await change('update',{title:'수정 도면 확인',due:today});
  const moved=await byLead(one.leadId);
  assert.deepEqual([moved.nextAction,moved.due],['수정 도면 확인',today]);
  assert.equal((await snapshot()).leads.find(l=>l.id===one.leadId).followUp,today);
  await change('complete');
  assert.equal((await appointment(one.id)).length,0);
  await change('reopen');
  await change('reschedule',{due});
  assert.equal((await byLead(one.leadId)).due,due);
  const related=(await snapshot()).followups.filter(t=>t.visitId===one.id);
  assert.deepEqual(related.map(t=>t.id).sort(),[taskId,manual.id,added.id].sort());
  assert.deepEqual(related.filter(t=>!t.visitPlan).map(t=>t.title).sort(),['별도 견적 검토','추가 자료 발송'].sort());

  // Simulate the old format: one visit has a matching manual task, one has
  // only a date on the consultation. Reapplying the backfill must be harmless.
  const old=await request('/api/admin/backup',null,200,'owner');
  legacyPackParts(old);
  old.format='salesinfo-portable-v34';
  old.tables.followups=old.tables.followups.filter(t=>t.visitId!==two.id);
  for(const t of old.tables.followups){delete t.visitId;delete t.visitPlan;}
  old.sha256=createHash('sha256').update(JSON.stringify(old.tables)).digest('hex');
  const recovered=openLocalSqlite();
  try {
    restoreIntoEmptyDatabase(recovered,old);
    const rows=id=>recovered.prepare('SELECT * FROM followups WHERE visitId=?').all(id);
    const before=rows(two.id);
    assert.equal(before.length,1);
    assert.equal(before[0].title,two.nextAction);
    assert.equal(rows(one.id).length,3);
    assert.equal(rows(one.id).find(t=>t.visitPlan).id,taskId);
    recovered.exec(readFileSync(new URL('../drizzle/0044_link_visit_followups.sql',import.meta.url),'utf8'));
    assert.deepEqual(rows(two.id),before);
    assert.equal(rows(one.id).length,3);
    assert.deepEqual(recovered.prepare('PRAGMA foreign_key_check').all(),[]);
  } finally {recovered.close();}
  console.log('동일 고객의 샘플 상담별 후속 업무, 별도 추가, 양방향 수정·완료·재개 및 이전 일정 중복 방지 통과');

  // A completed appointment and two pending internal tasks must not block a new promise.
  await change('complete');
  const createAppointment=async (suffix,status=200)=>request('/api/quick-entries',{
    kind:'visit',targetId:one.id,version:(await byLead(one.leadId)).version,requestId:'E-'+suffix.repeat(16),
    channel:'전화 상담',note:'고객과 샘플 평가 일정 협의',schedule:true,plan:'create',title:'샘플 평가 결과 확인',due:today
  },status);
  const fresh=await createAppointment('A1');
  const state=await snapshot();
  const updatedVisit=state.fieldVisits.find(v=>v.id===one.id);
  assert.deepEqual([updatedVisit.nextAction,updatedVisit.due],['샘플 평가 결과 확인',today]);
  assert.equal(state.leads.find(l=>l.id===one.leadId).followUp,today);
  assert.deepEqual((await appointment(one.id)).map(t=>[t.id,t.targetId,t.due]),[[fresh.followupId,one.leadId,today]]);
  for(const t of related.filter(t=>!t.visitPlan)) assert.deepEqual(state.followups.find(f=>f.id===t.id),t);
  assert.equal(state.packContacts.filter(c=>c.visitId===one.id && c.note==='고객과 샘플 평가 일정 협의').length,1);
  await createAppointment('A2',409);
  assert.equal((await appointment(one.id)).length,1);
  assert.equal((await appointment(two.id))[0].title,two.nextAction);
  console.log('별도 업무 유지, 완료된 고객 약속의 새 일정 등록 및 중복 방지 통과');
}

{
  // A visit appointment covers the remaining parts of the same shipment only.
  const parcel = await request(path,{...visit,requestId:'V-'+'F1'.repeat(16),nextAction:'샘플 발송 택배로 발송',due:today});
  const current = async ()=>(await snapshot()).fieldVisits.find(v=>v.id===parcel.id);
  const update = async (action,values)=>request(path,{action,id:parcel.id,version:(await current()).version,...values});
  const tasks = async ()=>(await snapshot()).followups.filter(t=>t.visitId===parcel.id);
  const ship = (await tasks()).find(t=>t.visitPlan);
  const other = await request('/api/followups',{action:'create',values:{targetKind:'visit',targetId:parcel.id,title:'샘플 발송 비용 확인',due:today}},201);
  await update('samples',{...delivery,delivery:'택배',address:'합성 수령처'});
  const parts=(await snapshot()).fieldSamples.filter(s=>s.visitId===parcel.id);
  assert.equal(parts.length,2);
  const taskAction=async(action,values={},status=200,user='rep')=>{
    const t=(await tasks()).find(t=>t.id===ship.id);
    await request('/api/followups',{id:t.id,version:t.version,action,values},status,user);
  };
  await taskAction('reschedule',{due});
  await taskAction('complete',{},409);
  await taskAction('reassign',{owner:'owner'},409,'owner');
  assert.deepEqual((await snapshot()).fieldSamples.filter(s=>s.visitId===parcel.id).map(s=>s.plannedOn),[due,due]);
  const moved=(await tasks()).find(t=>t.id===ship.id);
  assert.deepEqual(new Set(moved.processRef.split('|')),new Set(['ship',...parts.map(s=>s.id)]));
  await request('/api/quick-entries',{kind:'visit',targetId:parcel.id,requestId:'E-'+'D4'.repeat(16),
    channel:'전화 상담',note:'확인',version:(await current()).version,schedule:true,plan:'complete',
    taskId:moved.id,taskVersion:moved.version,confirmChange:true},409);
  for (const [index,s] of parts.entries()) {
    await update('deliver',{sampleId:s.id,deliveredOn:today,reviewOn:due});
    assert.equal((await tasks()).find(t=>t.id===ship.id).status,index===0?'대기':'완료');
  }
  await taskAction('reopen',{},409);
  await update('next',{nextAction:'고객 평가 확인',due});
  const review=(await tasks()).find(t=>t.visitPlan && t.status==='대기');
  await update('evaluate',{sampleId:parts[0].id,status:'채택'});
  assert.equal((await tasks()).find(t=>t.id===review.id).status,'대기');
  const later=new Date(Date.parse(due)+86400000).toISOString().slice(0,10);
  await update('evaluate',{sampleId:parts[1].id,status:'보류',feedback:'재확인',reviewOn:later});
  assert.equal((await tasks()).find(t=>t.id===review.id).due,later);
  assert.equal((await current()).due,later);
  await update('evaluate',{sampleId:parts[1].id,status:'채택'});
  assert.equal((await tasks()).find(t=>t.id===review.id).status,'완료');
  assert.equal((await tasks()).find(t=>t.id===other.id).status,'대기');
  console.log('복수 샘플 발송·평가 일정, 보류일 변경 및 별도 업무 보존 통과');
}

// The model and the requested part have separate catalog identities.
{
  const admin = (route,payload,status=200)=>request(route,payload,status,'owner');
  const catalog = '/api/admin/catalog-items';
  const unit = await admin('/api/admin/catalog-units',{name:'개'},201);
  const fields = {code:'MODEL-1', name:body.name, unitId:unit.id, unitPrice:200};
  const {id:modelItemId} = await admin(catalog,fields,201);
  const config = {action:'part',id:lid.itemId,version:lid.version,modelItemId,part:lid.part,
    fitGroup:lid.fitGroup,boxQty:lid.boxQty,available:1};
  await request(path,config,403);
  await admin(path,{...config,modelItemId:'임의 모델명'},422);
  await admin(path,config);
  await admin(path,config,409);
  const selected = async ()=>(await snapshot()).packParts.find(p=>p.itemId===lid.itemId);
  assert.equal((await selected()).modelCode,'MODEL-1');
  const duplicateName = await request('/api/web-inquiries',{...web,topic:'용기 샘플',submissionId:'duplicate-catalog-names',
    sampleRequest:{mode:'추천',purpose:'동명 모델 검증',phone:'000',lines:[
      {modelItemId:body.itemId,itemId:body.itemId,quantity:1},{modelItemId,itemId:lid.itemId,quantity:1}
    ]}},201);
  const known=(await snapshot()).fieldVisits.find(v=>v.leadId===duplicateName.id).samplePlan.known;
  assert.deepEqual(known.map(p=>p.bundle),[body.name+' · '+body.code,fields.name+' · '+fields.code]);
  const renamed = {...fields,id:modelItemId,version:1,name:'검증 모델',code:'MODEL-2',active:true};
  await admin(catalog,renamed);
  const live=await selected();
  assert.deepEqual([live.modelItemId,live.model,live.modelCode,live.name],[modelItemId,renamed.name,renamed.code,lid.name]);
  const intake = async (key,line,status=201)=>request('/api/web-inquiries',{...web,topic:'용기 샘플',
    submissionId:'catalog-sample-'+key,sampleRequest:{...web.sampleRequest,mode:'지정',lines:[line]}},status);
  const line={modelItemId,itemId:lid.itemId,code:lid.code,quantity:1,model:'무시할 입력'};
  await intake('unrelated',{...line,modelItemId:other.itemId},422);
  await intake('reused',{...line,code:other.code},409);
  const linked=await intake('linked',line);
  const single=await intake('single',{...line,modelItemId:lid.itemId});
  const sampleByLead=async leadId=>{
    const state=await snapshot();
    const visitId=state.fieldVisits.find(v=>v.leadId===leadId).id;
    return state.fieldSamples.find(s=>s.visitId===visitId);
  };
  const saved=await sampleByLead(linked.id);
  assert.deepEqual([saved.spec.modelItemId,saved.spec.model,saved.bundle,saved.itemId],[modelItemId,renamed.name,renamed.name,lid.itemId]);
  assert.equal((await sampleByLead(single.id)).spec.modelCode,lid.code);
  await admin(catalog,{...renamed,version:2,active:false});
  assert.ok(!(await snapshot()).catalogItems.some(i=>i.id===modelItemId));
  await admin(path,{...config,version:live.version},422);
  await intake('inactive',line,422);
  assert.deepEqual(await sampleByLead(linked.id),saved);
  const restored=openLocalSqlite();
  try {
    restoreIntoEmptyDatabase(restored,await admin('/api/admin/backup',null));
    assert.equal(restored.prepare('SELECT modelItemId FROM pack_parts WHERE itemId=?').get(lid.itemId).modelItemId,modelItemId);
    assert.equal(JSON.parse(restored.prepare('SELECT specJson FROM field_samples WHERE id=?').get(saved.id).specJson).modelCode,renamed.code);
  } finally {restored.close();}
  console.log('품목 마스터 모델 연결·단품 선택, 동명 품목, 코드·이름 변경, 중지, 접수 당시 정보와 모델 연결 복구 통과');
}
