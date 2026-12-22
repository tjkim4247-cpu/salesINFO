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
await change('quote', quoteForm);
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
await review('approve', 'rep', 403);
await review('approve', 'owner');
const previous = qid;
await change('revise');
qid = (await getVisit()).quoteId;
assert.notEqual(qid, previous);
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
const staleRevision = (await getVisit()).version;
await request(path, {
  action: 'order',
  id,
  version: staleRevision,
  orderedOn: today,
  deliveryOn: due,
  reference: '누락 검증',
  lines: [{
    sampleId: flat.id,
    boxes: 2
  }]
}, 422);
const orderForm = {
  orderedOn: today,
  deliveryOn: due,
  reference: '고객 발주서 T-01',
  lines: [{
    sampleId: base.id,
    boxes: 1
  }, {
    sampleId: replacement.id,
    boxes: 2
  }]
};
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
  assert.equal(recovery.prepare('SELECT total FROM field_orders').get().total, 125400);
  assert.equal(recovery.prepare('SELECT COUNT(*) AS n FROM field_samples').get().n, 5);
} finally {
  recovery.close();
}

const v25=await request('/api/admin/backup',null,200,'owner');
for(const key of ['pack_contacts','pack_reorders','pack_design_events']) delete v25.tables[key];
for(const row of v25.tables.leads) for(const k of ['phone','application','modelInterest','monthlyQty','launchOn']) delete row[k];
for(const row of v25.tables.field_visits) for(const k of ['modelInterest','monthlyQty','launchOn','reorderDue','disposition','dispositionNote']) delete row[k];
for(const row of v25.tables.tickets) for(const k of ['fieldOrderId','fieldItemCode','issueKind']) delete row[k];
v25.format='salesinfo-portable-v25';
v25.sha256=createHash('sha256').update(JSON.stringify(v25.tables)).digest('hex');
const oldRestore=openLocalSqlite();
try {
 restoreIntoEmptyDatabase(oldRestore,v25);
 assert.equal(oldRestore.prepare('SELECT total FROM field_orders WHERE id=?').get(order.id).total,order.total);
 assert.equal(oldRestore.prepare('SELECT phone FROM leads WHERE id=?').get(webVisit.leadId).phone,webVisit.contactPhone);
 assert.equal(oldRestore.prepare('SELECT disposition FROM field_visits WHERE id=?').get(id).disposition,'진행');
} finally {oldRestore.close();}
const repeatLines=[{sampleId:base.id,boxes:3}];
const repeatInput={priorId:order.id,orderedOn:today,deliveryOn:due,reference:'재주문 PO-2',reorderDue:due,lines:repeatLines};
await change('reorder',{...repeatInput,priorId:'unknown'},409);
await change('reorder',{...repeatInput,lines:[{sampleId:flat.id,boxes:1}]},422);
await change('reorder',repeatInput);
const repeat=(await snapshot()).packReorders[0];
assert.equal(repeat.items[0].unitPrice,order.items[0].unitPrice);
assert.equal(repeat.items[0].quantity,1200);
assert.equal(Math.round((await snapshot()).deals.find(d=>d.id===repeat.dealId).amount*10000),repeat.total);
await change('reorder',repeatInput,409);
await change('reorder',{...repeatInput,priorId:repeat.id,reference:'재주문 PO-3',lines:[{sampleId:base.id,boxes:1}]});
assert.equal((await snapshot()).packReorders.at(-1).priorId,repeat.id);
await change('delivery-confirm',{orderId:repeat.id,occurredOn:today,note:'담당자 전량 수령'});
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
const restored=openLocalSqlite();
try {
 restoreIntoEmptyDatabase(restored,backup26);
 assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM pack_reorders').get().n,2);
 assert.equal(restored.prepare('SELECT stage FROM pack_design_events ORDER BY rowid DESC LIMIT 1').get().stage,'양산 준비');
 assert.equal(restored.prepare('SELECT COUNT(*) AS n FROM pack_contacts').get().n,2);
 assert.equal(restored.prepare('SELECT fieldOrderId FROM tickets WHERE id=?').get(quality.id).fieldOrderId,repeat.id);
} finally { restored.close(); }
console.log('두레 전체 흐름: 웹 리드·첫 연락, 재방문, 보류·재개, 개발 담당자와 시안 2차 확정, 발주별 재주문·실적·납품·품질 문의 및 복구 통과');

console.log('두레 현장 영업: 샘플 교체·채택, 변경 견적, 역할별 승인, 초도 발주, 웹 신청 중복 방지, 백업 복구 통과');
