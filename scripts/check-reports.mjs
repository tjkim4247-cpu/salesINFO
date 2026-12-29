import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// A December consultation crosses the year boundary before the first order.
// The next order has a different owner. No local database or clock dependency.
const customer = {accountId:'a',owner:'sales'};
const visit = {...customer,id:'v',leadId:'l',visitedOn:'2026-12-28',dealId:'d',purpose:'도시락',disposition:'진행'};
const sample = {visitId:'v',spec:{name:'몸체'},status:'채택',deliveredOn:'2026-12-30'};
const quote = {...customer,id:'q1',dealId:'open',createdAt:'2026-12-30',status:'승인',total:100000};
const ticket = {...customer,createdAt:'2027-01-02T09:00:00',due:'2027-01-02T12:00'};
const data = {
  accounts:[{id:'a',name:'리프트웍스'}],
  leads:[{id:'l',company:'리프트웍스',owner:'sales',date:'2026-12-27'},
    {id:'other',company:'리프트웍스',owner:'sales',date:'2026-12-29'}],
  deals:[
    {...customer,id:'d',stage:'수주',amount:17.424,closedAt:'2027-01-02T10:00:00'},
    {...customer,id:'repeat',owner:'new',stage:'수주',amount:20,closedAt:'2027-01-10T10:00:00'},
    {...customer,id:'lost',stage:'실주',amount:80,closedAt:'2027-01-03T10:00:00'},
    {...customer,id:'open',stage:'협상',amount:18}
  ],
  fieldVisits:[visit],fieldSamples:[sample,{...sample,spec:{name:'뚜껑'}}],
  fieldOrders:[{id:'o',visitId:'v',quoteId:'approved',orderedOn:'2027-01-02',total:174240}],
  packReorders:[{id:'r',visitId:'v',dealId:'repeat',orderedOn:'2027-01-10',total:200000}],
  packContacts:[{id:'receipt',orderId:'o',occurredOn:'2027-01-04'}],
  quotes:[quote,{...quote,id:'q2',previousId:'q1',revision:2,total:180000}],
  tickets:[
    {...ticket,id:'t1',firstResponseAt:'2027-01-02T11:00:00',firstResponseDue:'2027-01-02T10:00'},
    {...ticket,id:'t2',firstResponseAt:'2027-01-02T12:00:59'},
    {...ticket,id:'t3'}, {...ticket,id:'t4',due:'2027-02-01T12:00'}
  ],
  followups:[{id:'f',targetKind:'lead',targetId:'other',owner:'sales',due:'2026-12-30'}],
  activities:[{id:'m',type:'전화 상담',recordId:'l'}],quickEntries:[{id:'m',templateName:'부재중'}]
};
const scripts=['quick-rules','pack-lifecycle','reports'].map(name=>
  readFileSync(new URL('../dist/'+name+'.js',import.meta.url),'utf8'));
const {reportRecords,reportSum,reportRatio,reportSalesMonths,reportQuoteParts,reportComparableOrders}=runInNewContext(
  scripts.join('\n')+'\n;({reportRecords,reportSum,reportRatio,reportSalesMonths,reportQuoteParts,reportComparableOrders})',{
    document:{addEventListener(){}}, data, day:()=> '2027-01-15',now:()=> '2027-01-15T12:00',
    shiftCalendarDate:(value,delta)=>new Date(Date.parse(value)+delta*86400000).toISOString().slice(0,10),
    packStage:()=> '재주문',successfulDeliveries:()=>[],liveQuote:()=>true,acceptedWork:()=>null,
    contactTypes:new Set(['전화 상담']),activityWhen:()=> '2026-12-29'
  });
const dec=reportRecords('2026-12','');
assert.equal(dec.adopted.length,1);
assert.equal(dec.converted.length,1);
assert.equal(dec.orders.length,0);
assert.equal(dec.customerKey(dec.leads[0]),'a');
assert.equal(dec.customerKey(dec.leads[1]),'other');
assert.equal(dec.customerKey(dec.tasks[0]),'other');
assert.equal(dec.activity[0].failed,true);
const jan=reportRecords('2027-01','');
assert.equal(jan.prev,'2026-12');
assert.equal(jan.converted.length,0);
assert.equal(reportSum(jan.orders),374240);
assert.equal(reportSum(jan.won),374240);
assert.equal(reportRatio(jan.won.length,jan.closed.length),'66.7%');
assert.equal(jan.orders[0].state,'납품 완료');
assert.equal(jan.orders[1].state,'납품 대기');
assert.equal(jan.pipeline.length,1);
assert.equal(reportSum(jan.pipeline),180000);
assert.equal(jan.tickets.filter(r=>r.measured).length,3);
assert.equal(jan.tickets.filter(r=>r.onTime).length,1);
assert.equal(reportSum(reportRecords('2027-01','new').orders),200000);
assert.equal(reportSum(reportRecords('2027-01','sales').won),174240);
assert.equal(reportRatio(0,0),'—');
// Each chart uses the very same rows for display and for customer drill-down.
data.deals.push({...customer,id:'normal',stage:'수주',amount:12.3456,closedAt:'2027-01-15'},
  {...customer,id:'last',stage:'수주',amount:7,closedAt:'2026-12-31'},
  {...customer,id:'outside',stage:'수주',amount:99,closedAt:'2026-07-31'});
const mixed=reportRecords('2027-01','');
const trend=reportSalesMonths(mixed);
assert.deepEqual(Array.from(trend,m=>m.key),['2026-08','2026-09','2026-10','2026-11','2026-12','2027-01']);
assert.deepEqual(Array.from(trend,m=>m.total),[0,0,0,0,70000,497696]);
assert.equal(trend.at(-1).total,reportSum(mixed.won));
assert.deepEqual(Array.from(trend.at(-1).parts,p=>p.rows[0].id),['d','repeat','normal']);
assert.deepEqual(Array.from(reportSalesMonths(reportRecords('2027-01','new')).at(-1).parts,p=>reportSum(p.rows)),[0,200000,0]);
assert.equal(reportSalesMonths(reportRecords('2025-01','')).every(m=>!m.rows.length),true);
const quotes={...mixed,pipeline:[...mixed.pipeline,
  {id:'q3',row:{status:'승인 대기'},amount:60000},
  {id:'q4',row:{status:'승인'},amount:90000},
  {id:'q5',row:{status:'승인',acceptedOn:'2027-01-10'},amount:120000}
],quoteSent:new Map([['q4',{}],['q5',{}]])};
const stages=reportQuoteParts(quotes);
assert.deepEqual(Array.from(stages,p=>p.rows[0].id),['q3','q2','q4','q5']);
assert.equal(reportSum(stages.flatMap(p=>p.rows)),reportSum(quotes.pipeline));
const previous=[{when:'2026-12-15'},{when:'2026-12-16'},{when:'2026-12-31'}];
assert.equal(reportComparableOrders(jan,previous).length,1);
assert.equal(reportComparableOrders(dec,previous).length,3);
assert.equal(reportComparableOrders({...jan,today:'2027-01-31'},previous).length,3);
console.log('최근 6개월 수주 합계와 구성, 최신 견적 분류, 전월 동기간 비교 통과');
console.log('운영 리포트 월 경계, 담당자, 고객 연결, 채택 중복, 판본, 원 단위 집계, 응대 기한 통과');
