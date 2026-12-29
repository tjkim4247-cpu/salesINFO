// Fixed Korean business dates keep this historical sample set stable across local rebuilds.
// Each row lists the first purchase and its subsequent releases in boxes.
const packaging = [
  ['봄들한끼','도시락 제조','직장인 도시락',5,false, [['07-10',6],['07-28',4],['08-19',7],['09-24',9],['11-09',11],['12-14',12]]],
  ['채움베이크','베이커리','크림빵 세트',3,true, [['07-15',7],['08-27',6],['10-14',10],['12-21',9]]],
  ['온정찬방','반찬 제조','반찬 3종 세트',4,false, [['08-11',10],['09-16',8],['11-20',9]]],
  ['여울키친','간편식 제조','냉장 파스타',6,true, [['09-04',8],['10-08',5],['11-23',12],['12-18',7]]],
  ['늘담급식','단체 급식','현장 급식 도시락',7,false, [['10-19',11],['11-13',6]]],
  ['다온피크닉','케이터링','행사 샌드위치',8,true, [['11-04',6],['12-09',8]]],
  ['모락한상','도시락 제조','단체 도시락',9,false, [['11-06',9],['12-03',11]]],
  ['소담디저트','디저트 제조','겨울 디저트 세트',5,true, [['12-07',7],['12-24',6]]],
];
// Standard purchases have approved quotes of their own and no container order.
const supplies = [
  ['산들찬푸드','식품 가공','냉동식품',5,'DEMO-VAC-BAG',[['07-22',46],['09-22',74],['12-11',68]]],
  ['해담마켓','식품 유통','밀키트',4,'DEMO-FOOD-LABEL',[['08-13',8500],['10-22',9600],['12-23',12500]]],
  ['오후식탁','간편식 제조','냉장 반찬',7,'DEMO-SEAL-FILM',[['08-25',19],['09-10',24],['11-16',37]]],
];

const day = (date, offset) => new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0,10);
const at = (date, offset=0, time='10:00') => `${day(date,offset)}T${time}:00`;
const staff = n => `proposal-staff-${n}`;
const uid = (type,n,prefix='D626') => `${type}-${prefix}${n.toString(16).toUpperCase().padStart(28,'0')}`;

function rows(db, sql) {
  const result = db.exec(sql)[0];
  return result.values.map(values=>Object.fromEntries(result.columns.map((key,i)=>[key,values[i]])));
}

// Generate an INSERT-only migration against the pristine demo catalog at build time.
// Use SQLite itself to quote scalars, including the saved quote and sample snapshots.
function sampleInserts(db) {
  const sql = [];
  function put(table, row, condition='') {
    const values = Object.values(row).map(value=>db.exec('SELECT quote(?)',[value])[0].values[0][0]);
    const fields = Object.keys(row);
    // A user may already have created an account with the same display name.
    // Give the new example its own name and ID without taking over the existing account.
    if (table==='accounts') {
      const key=values[fields.indexOf('nameKey')];
      const name=`CASE WHEN EXISTS (SELECT 1 FROM accounts WHERE nameKey=${key})
        THEN ${key} || ' (리포트 ' || (SELECT count(*) FROM accounts) || ')' ELSE ${key} END`;
      values[fields.indexOf('name')]=values[fields.indexOf('nameKey')]=name;
    }
    if (table==='quotes' && row.id.startsWith('Q-D626')) {
      values[fields.indexOf('customerName')]=`(SELECT a.name FROM accounts a JOIN deals d ON d.accountId=a.id
        WHERE d.id=${values[fields.indexOf('dealId')]})`;
    }
    const select=condition ? ' WHERE '+condition : '';
    sql.push(`INSERT INTO ${table} (${fields.join(',')}) SELECT ${values.join(',')}${select};`);
    return row;
  }
  return {sql,put};
}

export function reportSampleMigration(db) {
  const {sql,put}=sampleInserts(db);
  const catalog = new Map(rows(db,`SELECT id AS catalogId,code,name,unit,unitPrice FROM catalog_items`).map(r=>[r.code,r]));
  const parts = rows(db,`SELECT i.id AS itemId,i.id AS catalogId,i.code,i.name,i.unit,i.unitPrice,
    p.modelItemId,m.name AS model,m.code AS modelCode,p.part,p.fitGroup,p.material,p.dimensions,p.color,p.boxQty
    FROM catalog_items i JOIN pack_parts p ON p.itemId=i.id JOIN catalog_items m ON m.id=p.modelItemId
    WHERE i.code IN ('DEMO-BOWL-B','DEMO-BOWL-L1','DEMO-BOWL-L2') ORDER BY i.code`);
  const people = new Map(rows(db,'SELECT id,name FROM members').map(r=>[r.id,r.name]));
  let sequence=0;
  for (const [index,[name,industry,use,member,product,schedule]] of [...packaging,...supplies].entries()) {
    const general = typeof product==='string';
    const owner=staff(member), number=index+1, accountId=uid('A',number), visitId=uid('V',number);
    const account=put('accounts',{id:accountId,name:`[샘플] ${name}`,nameKey:`[샘플] ${name}`,industry,owner,
      contact:`${use} 구매 담당`,email:`reports-${number}@customer.example`,createdAt:at('2026-'+schedule[0][0],-9)});
    const title=general?`${use} ${catalog.get(product).name}`:`${use} 용기`;
    const next=general?`${use} 포장재 잔량과 추가 구매 수량 확인`:`${use} 잔여 수량 및 재주문 일정 확인`;
    const nextDate=['2027-01-08','2027-01-12','2026-12-30','2027-01-07','2027-01-06','2027-01-12',
      '2026-12-31','2027-01-14','2027-01-11','2027-01-15','2027-01-05'][index];
    let priorId=null;
    for(const [position,[md,qty]] of schedule.entries()) {
      const n=++sequence, dealId=uid('D',n), quoteId=uid('Q',n);
      const first=!general && position===0, repeat=!general && !first, last=position===schedule.length-1;
      const orderedOn='2026-'+md, deliveryOn=md==='12-24'?'2026-12-30':day(orderedOn,3);
      const reference=`PO-RPT-${orderedOn.replaceAll('-','')}-${number}`;
      const items=general?[{...catalog.get(product),quantity:qty}]:
        [parts[0],parts[product?2:1]].map((part,i)=>({...part,bundle:part.model,
          sampleId:uid('S',number*10+i),quantity:part.boxQty*qty}));
      const itemsJson=JSON.stringify(items);
      const net=items.reduce((sum,item)=>sum+item.quantity*item.unitPrice,0);
      const tax=Math.round(net/10), total=net+tax;
      const purpose=`${title} · ${first?'초도 발주':repeat?'재주문':Number(md.slice(0,2))+'월 공급'}`;
      const createdAt=at(orderedOn,repeat?-1:-8);
      put('deals',{id:dealId,accountId,owner,name:purpose,stage:'수주',amount:Math.round(total/10000),
        wonAmount:general?total:null,close:orderedOn,closedAt:at(orderedOn,0,'14:00'),createdAt,
        next:general?'':'납품 확인',outcome:reference});
      if (!repeat) {
        const acceptedOn=day(orderedOn,-1);
        put('quotes',{id:quoteId,dealId,owner,customerName:account.name,customerContact:account.contact,
          recipientEmail:account.email,recipientDuty:'구매',title:purpose+' 견적',itemsJson,taxRate:10,net,tax,total,
          status:'승인',createdAt:at(orderedOn,-4),validUntil:day(orderedOn,10),acceptedOn,
          poReference:first?reference:'',poDeliveryOn:first?deliveryOn:'',poDue:first?orderedOn:'',
          winBasis:general?'구매 확정':'',note:`${use} 포장용 · 부가세 별도 단가, 발주 수량 일괄 납품`});
        const steps=[
          ['초안 생성',-4,'10:00','수량 및 단가 확인'],['승인 요청',-4,'15:00','공급 조건 검토 요청'],
          ['승인',-3,'10:00','단가 및 납기 승인'],['고객 전달',-3,'14:00','구매 담당자에게 견적 전달'],
          ['고객 수락',-1,'11:00',acceptedOn+' · 전화 상담'],
          ...(first?[['발주서 수령',0,'09:00',reference],['발주 확정',0,'14:00',reference+' · '+total+'원']]:[]),
        ];
        for(const [i,[action,offset,time,note]] of steps.entries()) {
          put('quote_events',{id:uid('QE',n*10+i),quoteId,action,note,actor:action==='승인'?staff(1):owner,
            date:at(orderedOn,offset,time),deliveryChannel:action==='고객 전달'?'직접 전달':''});
        }
        put('activities',{id:uid('E',n),accountId,recordId:first?accountId:dealId,owner,type:'전화 상담',
          date:at(acceptedOn,0,'11:00'),occurredAt:at(acceptedOn,0,'11:00'),
          text:`${title} ${qty}${first?'박스':items[0].unit} 견적 수락 및 납품 일정 합의`,
          replyDeliveryId:uid('QE',n*10+3),replyResult:'견적 수락'});
      }
      if(general) {
        put('followups',{id:uid('W',n),targetKind:'deal',targetId:dealId,accountId,owner,
          title:last?next:'포장재 입고 및 사용 결과 확인',due:last?nextDate:day(orderedOn,6),
          status:last?'대기':'완료',completedAt:last?null:at(orderedOn,6),note:reference,createdAt:at(orderedOn,0,'15:00')});
        continue;
      }
      if(first) {
        put('field_visits',{id:visitId,accountId,owner,contact:account.contact,purpose:title,needs:`${use} 포장 높이와 적재 안정성 확인`,
          channel:'현장 방문',visitedOn:day(orderedOn,-8),modelInterest:items[0].model,monthlyQty:items[0].quantity,
          nextAction:next,due:nextDate,reorderDue:nextDate,dealId,quoteId});
        for (const item of items) {
          const feedback=item.part==='몸체'?'적재 시험과 내용물 용량 확인':'밀폐 상태와 높이 적합';
          put('field_samples',{id:item.sampleId,visitId,itemId:item.itemId,specJson:JSON.stringify(item),bundle:item.bundle,
            quantity:3,delivery:'현장 전달',address:'',plannedOn:day(orderedOn,-8),deliveredOn:day(orderedOn,-8),
            reviewOn:day(orderedOn,-5),status:'채택',feedback,
            historyJson:JSON.stringify([{status:'채택',feedback,date:at(orderedOn,-5),actor:people.get(owner)}])});
        }
      }
      const orderId=uid(first?'PO':'RO',n);
      put(first?'field_orders':'pack_reorders',{id:orderId,visitId,owner,orderedOn,deliveryOn,reference,
        itemsJson,net,tax,total,...(first?{quoteId}:{dealId,priorId,taxRate:10})});
      if(repeat)priorId=orderId;
      if(deliveryOn>'2026-12-29')continue;
      const usageDue=day(deliveryOn,5);
      put('pack_contacts',{id:uid('VC',n),visitId,actor:owner,occurredOn:deliveryOn,channel:'납품 확인',
        note:`${title} ${qty}박스 검수 완료`,nextAction:next,due:last?nextDate:usageDue,orderId,createdAt:at(deliveryOn)});
      put('followups',{id:uid('W',n),targetKind:'deal',targetId:dealId,accountId,owner,title:'고객 사용 결과 확인',
        due:usageDue,status:'완료',completedAt:at(usageDue),note:reference,processRef:'usage|'+orderId,createdAt:at(deliveryOn)});
    }
  }
  // Keep the same marker as the local preview so a rebuild never duplicates these rows.
  return {filename:'demo:local-sales-history-2026-07-12-v1',sql:sql.join('\n')};
}

// Keep this migration independent of the six-month sales history. Existing browsers
// have already imported those orders and must only receive the new opportunities.
export function reportQuoteMigration(db) {
  const {sql,put}=sampleInserts(db);
  const catalog=new Map(rows(db,'SELECT id AS catalogId,code,name,unit,unitPrice FROM catalog_items').map(r=>[r.code,r]));
  const clients=new Map(rows(db,'SELECT * FROM accounts').map(a=>[a.name,a]));
  const scenarios=[
    {client:'이든베이크', title:'구움과자 선물세트 트레이', code:'DEMO-PET-TRAY', qty:8,
      request:'구움과자 6개입 포장용 트레이 8박스 요청', approved:'2026-12-28T15:00:00'},
    {client:'누리런치', title:'도시락 반찬용 진공 포장봉투', code:'DEMO-VAC-BAG', qty:25,
      request:'단체 도시락 반찬용 봉투 25팩의 공급 단가 문의', approved:'2026-12-29T09:30:00'},
    {client:'마루식탁', title:'간편식 밀봉용 실링 필름', code:'DEMO-SEAL-FILM', qty:14,
      request:'간편식 생산 일정에 맞춰 실링 필름 14롤 공급 요청', approved:'2026-12-28T10:00:00',
      sent:'2026-12-28T14:00:00', channel:'방문', due:'2026-12-30'},
    {client:'별담마켓', title:'밀키트 식품 식별 라벨', code:'DEMO-FOOD-LABEL', qty:4200,
      request:'밀키트 4,200세트에 부착할 라벨의 단가와 납기 문의', approved:'2026-12-23T15:00:00',
      sent:'2026-12-24T10:00:00', channel:'카카오톡', due:'2026-12-31',
      reply:'구매팀에서 입고 일정과 라벨 단가를 검토 중입니다. 12월 31일에 검토 결과를 확인하기로 했습니다.'},
  ];
  for(const [index,s] of scenarios.entries()) {
    const id=(kind,offset=0)=>uid(kind,(index+1)*10+offset,'D627');
    const account=clients.get('[샘플] '+s.client);
    const {owner,id:accountId}=account;
    const dealId=id('D'), quoteId=id('Q'), title=s.title;
    const item={...catalog.get(s.code),quantity:s.qty};
    const net=item.unitPrice*item.quantity, tax=Math.round(net/10), total=net+tax;
    const quoteDate=s.sent?'2026-12-22':'2026-12-24';
    const validUntil='2027-01-15';
    const next=s.reply?'검토 결과 확인':s.sent?'고객 회신 확인':'고객 견적 전달';
    put('deals',{id:dealId,accountId,owner,name:title,stage:s.sent?'협상':'제안',amount:Math.round(total/10000),
      close:'2027-01-08',next,outcome:'',createdAt:at(quoteDate,-1)});
    put('activities',{id:id('E'),accountId,recordId:dealId,owner,type:'전화 상담',text:s.request,
      date:at(quoteDate,-1,'11:00'),occurredAt:at(quoteDate,-1,'11:00')});
    put('quotes',{id:quoteId,dealId,owner,customerName:account.name,customerContact:account.contact,
      recipientEmail:account.email,recipientDuty:'구매',recipientPosition:account.contactPosition,
      title:title+' 견적',itemsJson:JSON.stringify([item]),taxRate:10,net,tax,total,status:'승인',validUntil,
      note:'발주 후 5영업일 이내 일괄 납품 · 부가세 별도 단가',createdAt:at(quoteDate)});
    const event=(i,action,date,note,extra={})=>put('quote_events',{id:id('QE',i),quoteId,
      action,date,note,actor:action==='승인'?staff(1):owner,...extra});
    event(0,'초안 생성',at(quoteDate),s.request);
    event(1,'승인 요청',at(quoteDate,0,'15:00'),'공급 단가와 일괄 납품 조건 검토 요청');
    event(2,'승인',s.approved,'단가와 납기 승인');
    if(!s.sent)continue;
    const delivery=event(3,'고객 전달',s.sent,`${s.channel} · ${account.contact} · 승인 견적 전달 · 회신 예정 ${s.due}`,
      {deliveryChannel:s.channel,replyDue:s.due,replyOwner:owner});
    if(s.reply) {
      const date='2026-12-28T16:00:00';
      put('activities',{id:id('E',1),accountId,recordId:dealId,owner,type:'전화 상담',text:s.reply,date,
        occurredAt:date,replyDeliveryId:delivery.id,replyResult:'내부 검토 중',replyDue:s.due});
      event(4,'고객 회신',date,'내부 검토 중 · '+s.reply);
    }
  }
  return {filename:'demo:local-open-quotes-2026-12-v1',sql:sql.join('\n')};
}

// In older proposal databases the original tray quote had no customer acceptance.
// Never change its status. Add an independent second-store example only to an
// legacy account with an open approval and no current accepted quote.
export function acceptedExampleMigration(db) {
  const {sql,put}=sampleInserts(db);
  const old='Q-C0000000000000000000000000000008';
  const [source]=rows(db,`SELECT q.*,v.accountId FROM quotes q JOIN field_visits v ON v.quoteId=q.id WHERE q.id='${old}'`);
  const {accountId,owner,customerName,customerContact,recipientEmail,net,tax,total}=source;
  const id=(kind,n=1)=>uid(kind,n,'D628');
  const dealId=id('D'),quoteId=id('Q'),visitId=id('V');
  const name='반찬 배달 트레이 · 2호점 공급';
  const items=JSON.parse(source.itemsJson).map((line,i)=>({...line,sampleId:id('S',i+1)}));
  // Versions can change independently of the workflow, including during schema upgrades.
  const missing=`NOT EXISTS (SELECT 1 FROM deals WHERE id='${dealId}')
    AND EXISTS (SELECT 1 FROM quotes q JOIN deals d ON d.id=q.dealId
      WHERE q.id='${old}' AND d.accountId='${accountId}' AND q.customerName='[샘플] 담아찬'
      AND q.acceptedOn='' AND q.status='승인' AND d.stage NOT IN ('수주','실주')
      AND NOT EXISTS (SELECT 1 FROM quotes child WHERE child.previousId=q.id)
      AND NOT EXISTS (SELECT 1 FROM quote_events WHERE quoteId=q.id AND action IN ('고객 전달','고객 수락'))
      AND NOT EXISTS (SELECT 1 FROM quote_deliveries WHERE quoteId=q.id AND status IN ('accepted','simulated')))
    AND NOT EXISTS (SELECT 1 FROM quotes q JOIN deals d ON d.id=q.dealId
      LEFT JOIN field_visits v ON v.quoteId=q.id
      WHERE q.acceptedOn<>'' AND d.stage NOT IN ('수주','실주')
      AND (v.id IS NULL OR v.disposition='진행')
      AND NOT EXISTS (SELECT 1 FROM quotes child WHERE child.previousId=q.id))`;
  // Each statement inserts one row or none. Chain the results so a skipped deal
  // also skips all its children, including when v1 already added the example.
  const exists='changes()=1';
  const due='2026-12-30',next='발주서 수령 확인';
  put('deals',{id:dealId,accountId,owner,name,stage:'협상',amount:Math.round(total/10000),
    close:due,next,outcome:'',createdAt:'2026-12-17T10:00:00'},missing);
  put('quotes',{id:quoteId,dealId,owner,customerName,customerContact,recipientEmail,recipientDuty:'구매',
    title:name+' 견적',validUntil:'2027-01-15',itemsJson:JSON.stringify(items),taxRate:10,net,tax,total,
    acceptedOn:'2026-12-28',poDue:due,note:'2호점 초도 공급용 별도 시연 견적',status:'승인',createdAt:'2026-12-22T10:00:00'},exists);
  put('field_visits',{id:visitId,accountId,owner,contact:customerContact,purpose:name,needs:'2호점 배달용 밀폐 용기 검토',
    nextAction:next,due,visitedOn:'2026-12-17',modelInterest:items[0].model,monthlyQty:items[0].quantity,
    channel:'현장 방문',dealId,quoteId},exists);
  for (const item of items) {
    put('field_samples',{id:item.sampleId,visitId,itemId:item.itemId,specJson:JSON.stringify(item),
      bundle:item.bundle,quantity:3,delivery:'현장 전달',address:'',plannedOn:'2026-12-17',deliveredOn:'2026-12-17',
      reviewOn:'2026-12-21',status:'채택',feedback:'배달 포장 적합 확인'},exists);
  }
  const events=[['초안 생성','22T10:00','수량 확인'],['승인 요청','22T14:00','공급 조건 검토 요청'],
    ['승인','23T10:00','공급 조건 승인'],['고객 전달','24T10:00','방문 · 2호점 견적 전달'],['고객 수락','28T10:00','발주서 수령 예정']];
  for (const [i,[action,time,note]] of events.entries()) {
    put('quote_events',{id:id('QE',i+1),quoteId,action,note,date:`2026-12-${time}:00`,actor:action==='승인'?staff(1):owner,
      ...(action==='고객 전달'?{deliveryChannel:'방문',replyOwner:owner,replyDue:'2026-12-28'}:{})},exists);
  }
  put('activities',{id:id('E'),accountId,recordId:accountId,type:'전화 상담',owner,date:'2026-12-28T10:00:00',
    occurredAt:'2026-12-28T10:00:00',text:'2호점 견적 수락, 12월 30일 발주서 확인 예정',replyDeliveryId:id('QE',4),replyResult:'견적 수락'},exists);
  return {filename:'demo:legacy-tray-acceptance-v2',sql:sql.join('\n')};
}
