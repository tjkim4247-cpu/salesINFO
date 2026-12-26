// Record the conversation and the business decision in the same transaction.
// The quote version serializes competing replies and delivery changes.
async function latestDelivery(db,id) {
  return statement(db,`SELECT id, updatedAt FROM (
    SELECT id,updatedAt,rowid AS seq,1 AS mail FROM quote_deliveries WHERE quoteId=? AND status IN ('accepted','simulated')
    UNION ALL SELECT id,date,rowid,0 FROM quote_events WHERE quoteId=? AND action='고객 전달'
  ) ORDER BY updatedAt DESC,mail DESC,seq DESC LIMIT 1`,[id,id]).first();
}

async function saveQuoteReply(db,user,q,deal,visit,values) {
  const delivery=await latestDelivery(db,q.id);
  if (!delivery || delivery.id!==values.deliveryId || q.status!=='승인' || q.acceptedOn ||
      ['수주','실주'].includes(deal.stage) || visit && visit.disposition!=='진행')
    fail(409,'현재 전달한 승인 견적과 회신 상태를 다시 확인해 주세요.');
  const stamp=time(), id=idFor('E');
  const occurredAt=activityTime(values,stamp,visit?.visitedOn);
  if (occurredAt.slice(0,16)<delivery.updatedAt.slice(0,16))
    fail(422,'견적 전달 이후의 회신 시각을 입력해 주세요.');
  const channel=choice(values,'channel','연락 방법',['전화 상담','현장 방문','이메일','카카오톡','미팅','기타']);
  const result=choice(values,'replyResult','회신 결과',Object.keys(quoteReplyActions));
  const note=field(values,'note','상담 내용',1000,true);
  const lost=result==='구매 거절' && choice(values,'refusal','처리 방법',['재협의','실주'])==='실주';
  const next=lost?'실주':quoteReplyActions[result];
  const scheduled=!lost && next!=='변경 견적 작성' && result!=='견적 수락';
  const due=scheduled?calendarDate(values,'replyDue','다음 확인일',true):'';
  if (due && due<occurredAt.slice(0,10)) fail(422,'다음 확인일은 상담일 이후로 지정해 주세요.');
  const writes=[
    statement(db,'UPDATE quotes SET version=CASE WHEN version=? THEN version+1 END WHERE id=?',[q.version,q.id]),
    statement(db,'UPDATE deals SET version=CASE WHEN version=? THEN version+1 END WHERE id=?',[deal.version,deal.id]),
    insert(db,'activities',{id,accountId:deal.accountId,recordId:visit?deal.accountId:deal.id,type:channel,text:note,
      owner:user.id,date:stamp,occurredAt,replyDeliveryId:delivery.id,replyResult:result,replyDue:due}),
    insert(db,'quick_entries',{id,actor:user.id,requestHash:await digest(id),targetKind:visit?'visit':'deal',
      targetId:visit?.id||deal.id,templateName:result===missedReply?'부재중':'',guide:'견적 확인',nextAction:next,due}),
    quoteEvent(db,user,q.id,result===missedReply?'연락 시도':'고객 회신',[result,occurredAt.slice(0,16),channel,note,due&&next+' '+due].filter(Boolean).join(' · '))
  ];
  if (visit) writes.push(visitGuard(db,visit),insert(db,'pack_contacts',{id:idFor('VC'),visitId:visit.id,actor:user.id,
    occurredOn:occurredAt.slice(0,10),channel,note,nextAction:next,due,createdAt:stamp}));
  if (lost) {
    writes.push(statement(db,"UPDATE deals SET stage='실주',closedAt=?,outcome=?,next='' WHERE id=?",[stamp,note,deal.id]));
    if (visit) writes.push(statement(db,"UPDATE field_visits SET disposition='종료',dispositionNote=? WHERE id=?",[note,visit.id]));
  }
  if (result==='견적 수락') {
    const acceptedOn=calendarDate(values,'acceptedOn','고객 수락일',true);
    if (acceptedOn<delivery.updatedAt.slice(0,10) || acceptedOn>occurredAt.slice(0,10) || acceptedOn>q.validUntil)
      fail(422,'전달일부터 유효기간 내 실제 회신일까지의 수락일을 입력해 주세요.');
    const received=visit && choice(values,'receipt','발주서 수령 여부',['수령','미수령'])==='수령';
    const reference=received?field(values,'reference','발주번호',250,true):'';
    const deliveryOn=received?calendarDate(values,'deliveryOn','납품 요청일',true):'';
    const poDue=visit?calendarDate(values,'poDue','발주 확인일',true):'';
    if (poDue && poDue<acceptedOn || deliveryOn && deliveryOn<acceptedOn) fail(422,'발주 확인일과 납품 요청일을 확인해 주세요.');
    writes.push(statement(db,'UPDATE quotes SET acceptedOn=?,poReference=?,poDeliveryOn=?,poDue=? WHERE id=?',
      [acceptedOn,reference,deliveryOn,poDue,q.id]),quoteEvent(db,user,q.id,'고객 수락',[acceptedOn,channel,reference,deliveryOn].filter(Boolean).join(' · ')));
    if (!visit) {
      const basis=choice(values,'winBasis','수주 기준',['구매 확정','계약 체결']);
      writes.push(statement(db,'UPDATE quotes SET winBasis=? WHERE id=?',[basis,q.id]));
    }
    if (values.placeOrder) {
      if (!received) fail(422,'발주서 수령과 발주번호를 확인해 주세요.');
      await requirePackReady(db,visit);
      const lines=JSON.parse(q.itemsJson).map(i=>({sampleId:i.sampleId,boxes:i.quantity/i.boxQty}));
      writes.push(...await firstOrderWrites(db,user,visit,{quoteId:q.id,orderedOn:occurredAt.slice(0,10),reference,deliveryOn,lines,file:values.file},
        {...q,acceptedOn}));
    } else if (values.file) writes.push(...attachmentWrites(db,user,'quote',q.id,values.file).writes);
  }
  let quoteId=q.id;
  if (next==='변경 견적 작성') {
    const copy=await revisionWrites(db,user,q,visit,note,field(values,'requestedBy','요청자',100)||q.customerContact);
    writes.push(...copy.writes);
    quoteId=copy.id;
  }
  await db.batch(writes);
  return quoteId;
}

async function orderPolicy(db) {
  const setting=await db.prepare("SELECT value FROM operation_settings WHERE key='orderPolicy'").first();
  return setting?JSON.parse(setting.value):{percent:30,minimum:0};
}
async function setOrderPolicy(db,user,values) {
  if (!teamEditor(user)) fail(403,'영업매니저만 재승인 기준을 변경할 수 있습니다.');
  const policy={percent:integer(values,'percent','변동률',0,100),minimum:integer(values,'minimum','최소 수량',0,100000000)};
  await statement(db,"INSERT INTO operation_settings(key,value) VALUES('orderPolicy',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[JSON.stringify(policy)]).run();
  return 'orderPolicy';
}

async function requireCurrentQuote(db,q) {
  if (await statement(db,'SELECT id FROM quotes WHERE previousId=?',[q.id]).first())
    fail(409,'이전 승인본입니다. 최신 견적을 확인해 주세요.');
}
async function revisionWrites(db,user,old,visit,reason,requestedBy) {
  await requireCurrentQuote(db,old);
  if (old.status!=='승인') fail(409,'승인 견적만 새 판본을 만들 수 있습니다.');
  if (await statement(db,"SELECT id FROM quote_deliveries WHERE quoteId=? AND status IN ('sending','uncertain')",[old.id]).first())
    fail(409,'진행 중인 발송 결과를 먼저 확인해 주세요.');
  const id=idFor('Q');
  const copy={...old,id,rootId:old.rootId||old.id,previousId:old.id,revision:old.revision+1,
    requestedBy,changeReason:reason,poReference:'',poDeliveryOn:'',poDue:'',winBasis:'',acceptedOn:'',status:'초안',createdAt:time(),version:1};
  const writes=[insert(db,'quotes',copy),quoteEvent(db,user,id,'초안 생성','이전 승인 견적 '+old.id)];
  const prior=await statement(db,"SELECT actor FROM quote_events WHERE quoteId=? AND action='승인' ORDER BY rowid DESC LIMIT 1",[old.id]).first();
  if (prior && await statement(db,eligibleReviewer+' AND m.id=?',[prior.actor]).first())
    writes.push(quoteEvent(db,user,id,'검토 지정',prior.actor));
  if (visit) writes.push(statement(db,'UPDATE field_visits SET quoteId=? WHERE id=?',[id,visit.id]));
  return {id,writes};
}

function wonDealStatement(db,deal,total,note,stamp) {
  if (!Number.isSafeInteger(total) || total<1 || total>99999999*10000) fail(422,'수주 금액을 확인해 주세요.');
  return statement(db,`UPDATE deals SET stage='수주',wonAmount=?,closedAt=?,outcome=?,next='',
    version=CASE WHEN version=? AND stage NOT IN ('수주','실주') THEN version+1 END WHERE id=?`,
    [total,stamp,note,deal.version,deal.id]);
}
async function confirmPurchase(db,user,q,deal,values) {
  if (!q.acceptedOn || q.status!=='승인' || q.winBasis!=='구매 확정' || ['수주','실주'].includes(deal.stage))
    fail(409,'고객이 수락한 구매 확정 견적을 확인해 주세요.');
  requireVersion(deal,values.dealVersion);
  const note=field(values,'outcome','구매 확정 근거',1000,true);
  const stamp=time();
  await db.batch([wonDealStatement(db,deal,q.total,note,stamp),
    statement(db,'UPDATE quotes SET version=CASE WHEN version=? THEN version+1 END WHERE id=?',[q.version,q.id]),
    quoteEvent(db,user,q.id,'구매 확정',note),logEntry(db,user,deal,'deal','수주',q.total+'원 · '+note,stamp)]);
  return q.id;
}
async function checkDealWin(db,deal,stage) {
  if (stage==='수주' && deal.stage!=='수주' && await statement(db,`SELECT id FROM quotes q WHERE dealId=?
    AND winBasis<>'' AND NOT EXISTS (SELECT 1 FROM quotes n WHERE n.previousId=q.id)`,[deal.id]).first())
    fail(409,'고객 수락 견적에서 구매 확정 또는 계약 체결을 기록해 주세요.');
}

async function deliveryPlan(db,user,deal,values,at) {
  const due=calendarDate(values,'replyDue','회신 예정일') || dayOffset(at.slice(0,10),1);
  if (due<at.slice(0,10)) fail(422,'회신 예정일은 전달일보다 빠를 수 없습니다.');
  const owner=values.replyOwner || deal.owner;
  if (owner!==deal.owner) {
    if (!teamEditor(user)) fail(403,'회신 담당자 변경에는 매니저 권한이 필요합니다.');
    if (!await statement(db,eligibleReviewer+' AND m.id=?',[owner]).first()) fail(422,'거래 담당자 또는 검토 가능한 매니저를 선택해 주세요.');
  }
  return {owner,due,memo:field(values,'deliveryNote','전달 메모',300)};
}
