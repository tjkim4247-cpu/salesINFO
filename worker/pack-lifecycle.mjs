function packDemand(values) {
  return {
    modelInterest: field(values,'modelInterest','관심 모델·파트',140),
    monthlyQty: values.monthlyQty == null || values.monthlyQty === '' ? null : integer(values,'monthlyQty','예상 월 사용량',1,1000000000),
    launchOn: calendarDate(values,'launchOn','희망 공급 시작일')
  };
}
function packLeadInfo(values) {
  return {phone:field(values,'phone','연락처',60),application:field(values,'application','포장 용도',80),...packDemand(values)};
}
async function startPackLeadVisit(db,user,values,retry = true) {
  const lead = await record(db,'lead',values.id);
  checkEditor(user,lead);
  const linked = await statement(db,'SELECT id FROM field_visits WHERE leadId=?',[lead.id]).first();
  if (linked) return {id:linked.id};
  requireVersion(lead,values.version);
  if (lead.dealId) fail(409,'이미 전환한 리드입니다.');
  const stamp = time(), nameKey = keyFor(lead.company);
  const client = await statement(db,'SELECT * FROM accounts WHERE nameKey=?',[nameKey]).first();
  const accountId = client?.id || idFor('A');
  const visit = {
    id:idFor('V'),accountId,leadId:lead.id,owner:lead.owner,contact:lead.name,
    contactPhone:field(values,'contactPhone','연락처',60) || lead.phone || client?.contactPhone || '',
    purpose:field(values,'purpose','상담 용도',80,true),needs:field(values,'needs','고객 요구',1000),
    nextAction:field(values,'nextAction','다음 행동',140,true),due:calendarDate(values,'due','다음 연락일',true),
    visitedOn:calendarDate(values,'visitedOn','상담일',true),
    channel:choice(values,'channel','상담 경로',['전화 상담','현장 방문','웹 신청']),...packDemand({...lead,...values})
  };
  const writes = [];
  if (!client) writes.push(insert(db,'accounts',{id:accountId,name:lead.company,nameKey,industry:'',contact:lead.name,email:lead.email,contactPhone:visit.contactPhone,owner:lead.owner,createdAt:stamp}));
  else if (keyFor(client.email || client.contact) !== keyFor(lead.email || lead.name)) writes.push(statement(db,'INSERT OR IGNORE INTO contacts(accountId,contactKey,name,email,phone) VALUES (?,?,?,?,?)',[accountId,keyFor(lead.email || lead.name),lead.name,lead.email,visit.contactPhone]));
  const contactWhere = "targetKind='lead' AND targetId=? AND originKey IS NOT NULL AND status='대기'";
  const contactArgs = [lead.id];
  const existingTask = await statement(db,`SELECT id,version FROM followups
    WHERE targetKind='lead' AND targetId=? AND originKey IS NULL AND status='대기'
      AND owner=? AND title=? AND due=? ORDER BY createdAt,id LIMIT 1`,
    [lead.id,visit.owner,visit.nextAction,visit.due]).first();
  writes.push(statement(db,"UPDATE leads SET accountId=?,followUp=?,status='검토 완료',version=CASE WHEN version=? AND dealId IS NULL THEN version+1 END WHERE id=?",[accountId,visit.due,lead.version,lead.id]),
    insert(db,'field_visits',visit),statement(db,'UPDATE activities SET accountId=? WHERE recordId=?',[accountId,lead.id]),
    statement(db,"UPDATE followups SET accountId=?,visitId=CASE WHEN originKey IS NULL THEN ? END WHERE targetKind='lead' AND targetId=?",[accountId,visit.id,lead.id]),
    followupHistoryEntry(db,user,stamp,contactWhere,contactArgs,{status:'완료'}),
    statement(db,"UPDATE followups SET status='완료',completedAt=?,version=version+1 WHERE "+contactWhere,[stamp,...contactArgs]),
    ...(existingTask ? [statement(db,`UPDATE followups SET visitPlan=1,
      version=CASE WHEN version=? AND status='대기' THEN version+1 END WHERE id=?`,
      [existingTask.version,existingTask.id])] : visitAppointment(db,visit,stamp)),
    logEntry(db,user,{...lead,accountId},'lead','용기 상담',visit.purpose,stamp));
  try { await db.batch(writes); }
  catch (error) {
    if (retry && /UNIQUE constraint failed: accounts\.nameKey/i.test(error.message)) return startPackLeadVisit(db,user,values,false);
    throw error;
  }
  return {id:visit.id};
}
const designTransitions = {
  '요청':['시안 등록','중단'], '시안 등록':['시제품 평가','보완 요청','중단'], '시제품 평가':['고객 확정','보완 요청','중단'],
  '보완 요청':['시안 등록','중단'], '고객 확정':['금형 진행','양산 준비'], '금형 진행':['양산 준비'], '양산 준비':[], '중단':[]
};
async function lastDesign(db,visitId) {
  return statement(db,'SELECT * FROM pack_design_events WHERE visitId=? ORDER BY rowid DESC LIMIT 1',[visitId]).first();
}
async function requirePackReady(db,visit) {
  if (visit.disposition !== '진행') fail(409,'진행 중인 상담에서 처리해 주세요.');
  const design = await lastDesign(db,visit.id);
  if (design && ['요청','시안 등록','시제품 평가','보완 요청'].includes(design.stage)) fail(409,'맞춤 시제품의 고객 확정 또는 개발 중단을 먼저 기록해 주세요.');
}
async function designWrites(db,user,visit,values,previous) {
  const newRequest = !previous || previous.stage === '중단';
  const stage = choice(values,'stage','개발 단계',newRequest ? ['요청'] : designTransitions[previous.stage]);
  const postApproval = ['금형 진행','양산 준비'].includes(stage);
  if (!postApproval && visit.quoteId && !['초안','반려'].includes((await findQuote(db,visit.quoteId)).status)) fail(409,'견적 검토가 시작된 상담입니다.');
  const staff = field(values,'assignee','개발 담당자',256,true);
  if (!await statement(db,'SELECT id FROM members WHERE id=? AND active=1',[staff]).first()) fail(422,'활성 담당자를 선택해 주세요.');
  const doc = field(values,'documentRef','도면·확정 근거',250,['시안 등록','고객 확정'].includes(stage));
  const details = field(values,'spec','사양·고객 의견',1000,true);
  let sampleId = newRequest || stage === '시안 등록' ? null : previous.sampleId;
  if (stage === '시제품 평가') {
    sampleId = field(values,'sampleId','전달한 시제품',35,true);
    if (!await statement(db,"SELECT id FROM field_samples WHERE visitId=? AND id=? AND deliveredOn<>''",[visit.id,sampleId]).first()) fail(422,'이 상담에서 전달한 시제품을 선택해 주세요.');
  }
  const writes = [];
  if (['고객 확정','보완 요청','중단'].includes(stage) && sampleId) {
    const sample = await statement(db,'SELECT * FROM field_samples WHERE visitId=? AND id=?',[visit.id,sampleId]).first();
    const status = stage === '고객 확정' ? '채택' : stage === '중단' ? '탈락' : '변경 요청';
    const history = [...JSON.parse(sample.historyJson),{status,feedback:details,date:time(),actor:user.name}];
    writes.push(statement(db,'UPDATE field_samples SET status=?,feedback=?,reviewOn=?,historyJson=? WHERE id=?',[status,details,calendarDate(values,'due','다음 확인일'),JSON.stringify(history),sampleId]));
  }
  const eventId=idFor('DE');
  writes.push(insert(db,'pack_design_events',{id:eventId,requestId:newRequest ? idFor('DR') : previous.requestId,visitId:visit.id,stage,
    title:newRequest ? field(values,'title','개발명',80,true) : previous.title,spec:details,documentRef:doc,
    revision:(newRequest ? 0 : previous.revision)+(stage === '시안 등록' ? 1 : 0),sampleId,
    assignee:staff,due:calendarDate(values,'due','다음 확인일',!['양산 준비','중단'].includes(stage)),actor:user.id,createdAt:time()}));
  if (values.file) writes.push(...attachmentWrites(db,user,'design',eventId,values.file).writes);
  return writes;
}
async function reorderWrites(db,user,visit,values) {
  const initial = await statement(db,'SELECT * FROM field_orders WHERE visitId=?',[visit.id]).first();
  if (!initial) fail(409,'초도 발주를 먼저 등록해 주세요.');
  const last = await statement(db,'SELECT * FROM pack_reorders WHERE visitId=? ORDER BY rowid DESC LIMIT 1',[visit.id]).first();
  const prior = last || initial;
  if (values.priorId !== prior.id) fail(409,'직전 발주를 다시 확인해 주세요.');
  const sources = new Map(JSON.parse(prior.itemsJson).map(row => [row.sampleId,row]));
  if (!Array.isArray(values.lines) || !values.lines.length || values.lines.length>sources.size) fail(422,'직전 발주 품목을 선택해 주세요.');
  const items = values.lines.map(line => {
    const source = sources.get(line?.sampleId);
    if (!source) fail(422,'직전 발주 품목을 중복 없이 선택해 주세요.');
    sources.delete(line.sampleId);
    return {...source,quantity:source.boxQty*integer(line,'boxes','박스 수',1,1000000)};
  });
  const orderedOn = calendarDate(values,'orderedOn','발주일',true), deliveryOn=calendarDate(values,'deliveryOn','납품 요청일',true);
  if (orderedOn<prior.orderedOn || orderedOn>time().slice(0,10) || deliveryOn<orderedOn) fail(422,'직전 발주일과 납품 요청일을 확인해 주세요.');
  const taxRate = last?.taxRate ?? (await findQuote(db,initial.quoteId)).taxRate;
  const amounts = quoteAmounts(items,taxRate);
  if (amounts.total<1 || amounts.total>99999999*10000) fail(422,'발주 총액을 확인해 주세요.');
  const reference = field(values,'reference','발주 근거',250,true), dealId=idFor('D');
  const deal = {id:dealId,accountId:visit.accountId,owner:visit.owner,name:(visit.purpose+' · 재주문').slice(0,80),
    stage:'수주',amount:Math.max(1,Math.round(amounts.total/10000)),close:orderedOn,closedAt:orderedOn+'T'+time().slice(11),next:'재주문 납품 확인',outcome:reference,createdAt:time()};
  const orderId=idFor('RO');
  const appointment=await pendingProcessTask(db,visit,'repeat');
  const complete=appointment ? await syncQuickVisit(db,user,visit,{complete:true,processRef:appointment.processRef,reason:'재주문 접수'},appointment) : [];
  if (appointment) complete.push(statement(db,
    "UPDATE field_visits SET nextAction='',due='' WHERE id=? AND nextAction=? AND due=?",[visit.id,appointment.title,appointment.due]));
  return [...complete,insert(db,'deals',deal),insert(db,'pack_reorders',{id:orderId,visitId:visit.id,dealId,priorId:last?.id || null,
    owner:user.id,orderedOn,deliveryOn,reference,itemsJson:JSON.stringify(items),taxRate,...amounts}),
    ...(values.file ? attachmentWrites(db,user,'reorder',orderId,values.file).writes : []),
    statement(db,'UPDATE field_visits SET reorderDue=? WHERE id=?',[calendarDate(values,'reorderDue','다음 재주문 연락일'),visit.id]),
    logEntry(db,user,deal,'deal','재주문',reference,time())];
}
async function packLifecycleChange(db,user,visit,values) {
  const previous = values.action === 'design' ? await lastDesign(db,visit.id) : null;
  if (!(previous && previous.assignee === user.id && previous.stage !== '중단')) checkEditor(user,visit);
  requireVersion(visit,values.version);
  const writes = [visitGuard(db,visit)];
  if (['contact','delivery-confirm'].includes(values.action)) {
    const delivered = values.action==='delivery-confirm';
    const occurredOn=calendarDate(values,'occurredOn',delivered?'실제 납품일':'접촉일',true);
    if (occurredOn>time().slice(0,10) || occurredOn<visit.visitedOn) fail(422,'상담일 이후의 실제 일자를 입력해 주세요.');
    const note=field(values,'note','처리 내용',1000,true), orderId=delivered?field(values,'orderId','발주',40,true):null;
    if (delivered) {
      const o=await statement(db,'SELECT orderedOn,reference,? AS dealId FROM field_orders WHERE id=? AND visitId=? UNION ALL SELECT orderedOn,reference,dealId FROM pack_reorders WHERE id=? AND visitId=?',[visit.dealId,orderId,visit.id,orderId,visit.id]).first();
      if (!o||occurredOn<o.orderedOn) fail(422,'같은 상담의 발주와 납품일을 확인해 주세요.');
      if (await statement(db,'SELECT id FROM pack_contacts WHERE orderId=?',[orderId]).first()) fail(409,'이미 납품을 확인했습니다.');
      const due=calendarDate(values,'useDue','사용 결과 확인일') || dayOffset(occurredOn,7);
      if (due<occurredOn) fail(422,'납품일 이후에 사용 결과를 확인해 주세요.');
      // An order has its own deal. Never consume a similar account-wide reminder
      // or a task for another order, even when their due dates happen to agree.
      const ref='usage|'+orderId, title='고객 사용 결과 확인';
      const match=`targetKind='deal' AND targetId=? AND status='대기' AND
        (processRef=? OR (processRef='' AND owner=? AND due=? AND replace(title,' ','')=replace(?,' ','')))`;
      const params=[o.dealId,ref,visit.owner,due,title];
      writes.push(statement(db,`UPDATE followups SET processRef=?,version=version+1 WHERE processRef='' AND id=(
        SELECT id FROM followups WHERE ${match} ORDER BY processRef DESC,rowid LIMIT 1)`,[ref,...params]),
        statement(db,`INSERT INTO followups(id,targetKind,targetId,accountId,title,due,owner,note,status,createdAt,processRef)
          SELECT ?,'deal',?,?,?,?,?,?,'대기',?,? WHERE NOT EXISTS (SELECT 1 FROM followups WHERE ${match})`,
          [idFor('W'),o.dealId,visit.accountId,title,due,visit.owner,o.reference,time(),ref,...params]));
    }
    const nextAction=field(values,'nextAction','다음 행동',140,!delivered);
    const due=calendarDate(values,'due','다음 연락일',!delivered);
    if (due && due<occurredOn) fail(422,'다음 연락일은 접촉일 이후로 지정해 주세요.');
    const stamp=time();
    writes.push(insert(db,'pack_contacts',{id:idFor('VC'),visitId:visit.id,actor:user.id,occurredOn,note,orderId,nextAction,due,
      channel:delivered?'납품 확인':choice(values,'channel','접촉 경로',['현장 방문','전화 상담','이메일']),createdAt:stamp}));
    if (!delivered) {
      writes.push(...await syncQuickVisit(db,user,visit,{nextAction,due}));
      writes.push(statement(db,'UPDATE field_visits SET nextAction=?,due=? WHERE id=?',[nextAction,due,visit.id]));
      if (await statement(db,'SELECT id FROM field_orders WHERE visitId=?',[visit.id]).first()) writes.push(statement(db,'UPDATE field_visits SET reorderDue=? WHERE id=?',[due,visit.id]));
    }
    writes.push(delivered ? logEntry(db,user,{id:visit.accountId},'account','납품 확인',note,stamp)
      : logEntry(db,user,visit,'visit','후속 상담',note,stamp));
  } else if (values.action === 'visit-edit') {
    const owner = await ownerFor(db,user,values.owner);
    const fields={owner,...packDemand(values),purpose:field(values,'purpose','상담 용도',80,true),contact:field(values,'contact','고객 담당자',65,true),
      contactPhone:field(values,'contactPhone','연락처',60),needs:field(values,'needs','고객 요구',1000),
      nextAction:field(values,'nextAction','다음 행동',140,true),due:calendarDate(values,'due','다음 연락일',visit.disposition==='보류')};
    writes.push(...await syncQuickVisit(db,user,visit,fields));
    writes.push(statement(db,'UPDATE field_visits SET '+Object.keys(fields).map(k=>k+'=?').join(',')+' WHERE id=?',[...Object.values(fields),visit.id]));
    if (owner!==visit.owner) {
      if (visit.leadId && !visit.dealId) writes.push(statement(db,'UPDATE leads SET owner=?,version=version+1 WHERE id=?',[owner,visit.leadId]));
      if (visit.dealId && !await statement(db,'SELECT id FROM field_orders WHERE visitId=?',[visit.id]).first()) {
        writes.push(statement(db,'UPDATE deals SET owner=?,version=version+1 WHERE id=?',[owner,visit.dealId]),statement(db,'UPDATE quotes SET owner=?,version=version+1 WHERE id=?',[owner,visit.quoteId]));
      }
    }
    writes.push(logEntry(db,user,{id:visit.accountId,accountId:visit.accountId},'account','상담 수정',fields.purpose,time()));
  } else if (values.action === 'disposition') {
    if (await statement(db,'SELECT id FROM field_orders WHERE visitId=?',[visit.id]).first()) fail(409,'발주가 확정된 상담입니다.');
    const status=choice(values,'disposition','상담 상태',['진행','보류','종료']);
    const note=field(values,'dispositionNote','변경 사유',500,true);
    const due=calendarDate(values,'due','재연락일',status==='보류');
    if (status!=='종료') writes.push(...await syncQuickVisit(db,user,visit,{due}));
    else if (values.completeQuick==='yes') writes.push(...await syncQuickVisit(db,user,visit,{complete:true}));
    writes.push(statement(db,'UPDATE field_visits SET disposition=?,dispositionNote=?,due=? WHERE id=?',[status,note,due,visit.id]));
    if (visit.dealId) writes.push(statement(db,"UPDATE deals SET stage=?,closedAt=?,outcome=?,version=version+1 WHERE id=?",[status==='종료'?'실주':'제안',status==='종료'?time():null,note,visit.dealId]));
    writes.push(logEntry(db,user,{id:visit.accountId,accountId:visit.accountId},'account','상담 '+status,note,time()));
  } else {
    if (visit.disposition!=='진행') fail(409,'상담을 재개한 후 진행해 주세요.');
    if (values.action==='design') writes.push(...await designWrites(db,user,visit,values,previous));
    if (values.action==='reorder') writes.push(...await reorderWrites(db,user,visit,values));
    if (values.action==='cadence') {
      if (!await statement(db,'SELECT id FROM field_orders WHERE visitId=?',[visit.id]).first()) fail(409,'초도 발주가 필요합니다.');
      const due=calendarDate(values,'reorderDue','다음 연락일');
      if (due && visit.reorderDue===visit.due) writes.push(...await syncQuickVisit(db,user,visit,{due,cadence:true}));
      writes.push(statement(db,'UPDATE field_visits SET reorderDue=? WHERE id=?',[due,visit.id]));
    }
  }
  await db.batch(writes);
  return {id:visit.id};
}
async function checkPackTicket(db,row) {
  if (!row.fieldOrderId) {
    if (row.fieldItemCode) fail(422,'문의 대상 발주를 선택해 주세요.');
    return;
  }
  const order = await statement(db,'SELECT o.itemsJson,v.accountId FROM (SELECT id,visitId,itemsJson FROM field_orders UNION ALL SELECT id,visitId,itemsJson FROM pack_reorders) o JOIN field_visits v ON v.id=o.visitId WHERE o.id=?',[row.fieldOrderId]).first();
  if (!order || order.accountId!==row.accountId || row.fieldItemCode && !JSON.parse(order.itemsJson).some(item=>item.code===row.fieldItemCode)) fail(422,'해당 고객사의 발주와 품목을 다시 선택해 주세요.');
}
