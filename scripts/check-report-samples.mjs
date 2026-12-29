import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import initSqlJs from 'sql.js';
import { applyDemoMigrations } from '../cloudflare/screen-demo-db.mjs';
import { demoRequest } from '../cloudflare/screen-demo-request.mjs';
import { createDemoBaseline } from './screen-demo-baseline.mjs';
import { reportSampleMigration, reportQuoteMigration, acceptedExampleMigration } from './report-samples.mjs';

const SQL = await initSqlJs();
const file = new URL('../.salesinfo-local/browser-demo/screen-demo-samples.sqlite',import.meta.url);
const {database:db} = await createDemoBaseline(SQL);
const migration = reportSampleMigration(db);
const quotes = reportQuoteMigration(db);
const migrations=[migration,quotes,acceptedExampleMigration(db)];
assert.equal(new Set(migrations.map(m=>m.filename)).size,migrations.length);
const clean = new SQL.Database(readFileSync(file));
assert.equal(applyDemoMigrations(clean,migrations),false);
const legacy = new SQL.Database(db.export());
const original = 'Q-C0000000000000000000000000000008';
legacy.run("DELETE FROM quote_events WHERE quoteId=? AND action='고객 수락'",[original]);
legacy.run("UPDATE quotes SET acceptedOn='',version=2 WHERE id=?",[original]);
legacy.run("UPDATE field_visits SET version=3 WHERE quoteId=?",[original]);
legacy.run("INSERT INTO local_migrations VALUES ('demo:legacy-tray-acceptance-v1')");
legacy.run("UPDATE accounts SET name='[샘플] 봄들한끼',nameKey='[샘플] 봄들한끼' WHERE name='[샘플] 아람베이크'");
const legacyQuote=()=>legacy.exec('SELECT * FROM quotes WHERE id=?',[original])[0].values;
const priorQuote=legacyQuote();
assert.equal(applyDemoMigrations(legacy,migrations),true);
assert.equal(applyDemoMigrations(legacy,migrations),false);
// An earlier release may have added the second-store example already.
const previous = new SQL.Database(legacy.export());
previous.run("UPDATE deals SET stage='실주' WHERE id LIKE 'D-D628%'");
assert.equal(applyDemoMigrations(previous,[{...migrations[2],filename:'test:rerun'}]),true);
assert.deepEqual(previous.exec("SELECT stage FROM deals WHERE id LIKE 'D-D628%'")[0].values,[['실주']]);
assert.deepEqual(previous.exec("SELECT count(*) FROM quote_events WHERE id LIKE 'QE-D628%'")[0].values,[[5]]);
previous.close();
assert.deepEqual(legacyQuote(),priorQuote);
assert.equal(legacy.exec("SELECT count(*) FROM accounts WHERE name LIKE '%봄들한끼%'")[0].values[0][0],2);
assert.deepEqual(legacy.exec(`SELECT q.id FROM quotes q JOIN deals d ON q.dealId=d.id
  JOIN accounts a ON a.id=d.accountId WHERE q.id LIKE 'Q-D626%' AND q.customerName<>a.name`),[]);
assert.deepEqual(legacy.exec('PRAGMA foreign_key_check'),[]);
const legacyData=await (await demoRequest(legacy,new Request('http://127.0.0.1:4184/api/workspace'),null)).json();
legacy.close();
// A previously edited snapshot must keep all records and links, including user edits.
db.run("UPDATE quotes SET note='사용자가 작성한 조건' WHERE status='초안'");
db.run("UPDATE accounts SET contact='기존 구매 담당자' WHERE name='[샘플] 한결급식'");
const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")[0].values.flat();
const snapshot = (source,table) => source.exec(`SELECT * FROM "${table}" ORDER BY rowid`)[0]?.values || [];
const before = new Map(tables.map(table=>[table,snapshot(db,table)]));
assert.equal(applyDemoMigrations(db,[migration]),true);
const withOrders = new Map(tables.map(table=>[table,snapshot(db,table)]));
assert.equal(applyDemoMigrations(db,migrations),true);
const persisted = new SQL.Database(db.export());
assert.equal(applyDemoMigrations(persisted,migrations),false);
for(const [table,original] of before) {
  const existing=withOrders.get(table);
  const after=snapshot(persisted,table);
  assert.deepEqual(existing.slice(0,original.length),original,table);
  assert.deepEqual(after.slice(0,existing.length),existing,table);
  assert.deepEqual(after.slice(existing.length),snapshot(clean,table).slice(existing.length),table);
}
clean.close();
assert.deepEqual(persisted.exec('PRAGMA foreign_key_check'),[]);
assert.deepEqual(persisted.exec('PRAGMA integrity_check')[0].values,[['ok']]);
const res=await demoRequest(persisted,new Request('http://127.0.0.1:4184/api/workspace'),null);
assert.equal(res.status,200);
const data=await res.json();
const fresh=rows=>rows.filter(r=>r.id.includes('-D626'));
assert.deepEqual([data.accounts,data.deals,data.fieldOrders,data.packReorders,data.quotes].map(rows=>fresh(rows).length),[11,34,8,17,17]);
for(const v of fresh(data.fieldVisits)) {
  const first=data.fieldOrders.find(o=>o.visitId===v.id);
  const q=data.quotes.find(q=>q.id===first.quoteId);
  assert.equal(q.dealId,v.dealId);
  assert.equal(q.total,first.total);
  assert.equal(q.status,'승인');
  let prior=null;
  for(const r of data.packReorders.filter(r=>r.visitId===v.id)) {
    assert.equal(r.priorId,prior?.id??null);
    assert.ok(r.orderedOn>(prior||first).orderedOn);
    assert.ok(r.items.every(i=>first.items.some(orig=>orig.sampleId===i.sampleId)));
    prior=r;
  }
}
const sources=['quick-rules','pack-lifecycle','sales-progress','quote-work','reports'].map(name=>
  readFileSync(new URL('../dist/'+name+'.js',import.meta.url),'utf8'));
const reportApi=data=>runInNewContext(
  sources.join('\n')+'\n;({reportRecords,reportSalesMonths,reportSum,reportQuoteParts,quoteWork})',{
    document:{addEventListener(){}}, setInterval(){}, data, day:()=> '2026-12-29',now:()=> '2026-12-29T12:00',
    shiftCalendarDate:(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10),
    packStage:()=> '재주문',packOrderFor:id=>data.fieldOrders.find(o=>o.visitId===id),
    getRecord:(kind,id)=>data[kind+'s'].find(row=>row.id===id),
    contactTypes:new Set(['전화 상담']),activityWhen:a=>a.occurredAt||a.date
  });
const oldApi=reportApi(legacyData);
const oldGroups=oldApi.reportQuoteParts(oldApi.reportRecords('2026-12',''));
assert.deepEqual(Array.from(oldGroups,g=>g.rows.length),[3,3,2,1]);
assert.equal(oldApi.quoteWork(oldGroups[3].rows[0].row).title,'발주서 수령 확인');
const {reportRecords,reportSalesMonths,reportSum,reportQuoteParts,quoteWork}=reportApi(data);
const ctx=reportRecords('2026-12','');
const groups=reportQuoteParts(ctx);
assert.deepEqual(Array.from(groups,g=>g.rows.length),[3,2,2,1]);
assert.deepEqual(Array.from(groups,g=>reportSum(g.rows)),[826320,646800,731500,538560]);
assert.equal(reportSum(ctx.pipeline),2743180);
const addedQuotes=[...groups[1].rows,...groups[2].rows];
assert.equal(new Set(addedQuotes.map(r=>r.accountId)).size,4);
assert.deepEqual(addedQuotes.map(r=>quoteWork(r.row).title).sort(),
  ['고객 견적 전달','고객 견적 전달','검토 결과 확인','고객 회신 확인'].sort());
for(const r of addedQuotes) {
  assert.ok(r.id.startsWith('Q-D627') && r.row.status==='승인' && !r.row.acceptedOn);
  assert.equal(r.row.net+r.row.tax,r.amount);
  assert.equal(r.row.items.reduce((sum,i)=>sum+i.unitPrice*i.quantity,0),r.row.net);
  assert.equal(ctx.deals.get(r.row.dealId).accountId,r.accountId);
  assert.ok(reportRecords('2026-07',r.owner).pipeline.some(item=>item.id===r.id));
}
console.log('기존 6개월 실적 보존, 진행 견적 4개 구간 금액·건수·담당자·다음 업무 검사 통과');
const months = reportSalesMonths(ctx);
for(const {key,rows,parts} of months) {
  const added=parts.map(p=>fresh(p.rows));
  assert.ok(added.every(group=>group.length && reportSum(group)>0));
  assert.equal(new Set(parts.flatMap(p=>p.rows.map(r=>r.id))).size,rows.length);
  assert.equal(reportSum(added.flat()),reportSum(fresh(rows)));
  for(const r of fresh(rows)) {
    const account=data.accounts.find(a=>a.id===r.accountId);
    assert.ok(account && account.owner===r.owner);
    const source=[...data.fieldOrders,...data.packReorders,...data.quotes].find(o=>
      (o.dealId||data.fieldVisits.find(v=>v.id===o.visitId)?.dealId)===r.id);
    assert.equal(r.amount,source.total);
  }
  console.log(key,...added.map(group=>reportSum(group)),reportSum(fresh(rows)),'원 추가');
}
db.close();
persisted.close();
console.log('기존 데이터 및 수정 내역 보존, 재실행 중복 방지, 원 단위 금액과 6개월 3가지 수주 유형 연결 검사 통과');
