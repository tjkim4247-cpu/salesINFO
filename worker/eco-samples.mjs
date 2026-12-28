function normalizeEcoRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(422,'에코두레 접수 정보를 확인해 주세요.');
  const channel = choice(input,'channel','접수 경로',['board','showroom']);
  let articleNo = null;
  if (channel === 'board') {
    if (input.boardNo !== 5 || input.kind !== 'post') fail(422,'에코두레 샘플신청 게시판의 신규 본문만 접수합니다.');
    articleNo = field(input,'articleNo','원문 게시글 번호',18,true);
    if (!/^[1-9]\d{0,17}$/.test(articleNo)) fail(422,'원문 게시글 번호를 확인해 주세요.');
  }
  if (!Array.isArray(input.requested) || !input.requested.length || input.requested.length>30) fail(422,'신청 품목·옵션을 1~30줄 입력해 주세요.');
  const requested = input.requested.map(name=>field({name},'name','신청 품목·옵션',140,true));
  return {channel,articleNo,requested,address:field(input,'address','수령처',300)};
}

function ecoSubmissionId(eco,payload) {
  if (eco?.channel==='board') return 'ecodure:board5:'+eco.articleNo;
  const value=field(payload,'submissionId','제출 식별자',80,true);
  if (!/^[a-z0-9_-]{12,80}$/i.test(value)) fail(422,'제출 식별자 형식을 확인해 주세요.');
  if (eco && value.length>64) fail(422,'예약 식별자는 64자 이하여야 합니다.');
  return eco ? 'ecodure:room:'+value : value;
}

function ecoReceiptWrite(db,visit,eco,stamp) {
  return insert(db,'eco_sample_requests',{visitId:visit.id,channel:eco.channel,articleNo:eco.articleNo,
    requestedJson:JSON.stringify(eco.requested),address:eco.address,requestedAt:stamp});
}

async function ecoReviewWrites(db,user,visit,receipt,values) {
  if (receipt.status!=='접수') fail(409,'이미 검토한 신청입니다.');
  const requested=JSON.parse(receipt.requestedJson);
  if (!Array.isArray(values.decisions) || values.decisions.length!==requested.length) fail(422,'신청한 모든 품목의 제공 여부를 기록해 주세요.');
  const decisions=[], lines=[], ids=[], parts=new Set();
  for (const row of values.decisions) {
    if (!row || typeof row!=='object') fail(422,'품목 검토 내용을 확인해 주세요.');
    const itemId=field(row,'itemId','제공할 품목',35);
    if (!itemId) {
      decisions.push({reason:field(row,'reason','제외 사유',180,true)});
      continue;
    }
    if (parts.has(itemId)) fail(422,'같은 품목은 한 줄에서 수량을 정하고 중복 줄에는 제외 사유를 남겨 주세요.');
    parts.add(itemId);
    const quantity=integer(row,'quantity','제공 수량',1,100000);
    const sampleId=idFor('S');
    ids.push(sampleId);
    lines.push({itemId,quantity});
    decisions.push({itemId,quantity,sampleId});
  }
  const board=receipt.channel==='board';
  if (board && lines.length>5) fail(422,'온라인 무료 샘플은 최대 5종까지 제공할 수 있습니다.');
  let appointmentAt='', address=receipt.address, due=nextWeekday(time().slice(0,10));
  const writes=[];
  if (lines.length) {
    let plannedOn;
    if (board) {
      address=field(values,'address','택배 수령처',300,true);
      plannedOn=calendarDate(values,'plannedOn','출고 예정일',true);
    } else {
      appointmentAt=calendarDate(values,'appointmentAt','전화로 확정한 방문 일시',true,true);
      plannedOn=appointmentAt.slice(0,10);
    }
    if (plannedOn<visit.visitedOn) fail(422,'접수일 이후의 일정을 입력해 주세요.');
    due=plannedOn;
    writes.push(...await sampleLines(db,visit,{delivery:board?'택배':'방문 예정',plannedOn,reviewOn:calendarDate(values,'reviewOn','고객 평가 확인일',true),address,lines},false,ids));
  }
  const status=lines.length ? (board?'출고 대기':'방문 예약') : '제공 불가';
  const action=lines.length ? (board?'샘플 출고':'샘플실 방문 전달') : '제공 불가 사유 안내';
  writes.push(statement(db,'UPDATE eco_sample_requests SET status=?,decisionsJson=?,reviewedBy=?,reviewedAt=?,appointmentAt=?,address=? WHERE visitId=?',
    [status,JSON.stringify(decisions),user.id,time(),appointmentAt,address,visit.id]),
    statement(db,'UPDATE field_visits SET nextAction=?,due=? WHERE id=?',[action,due,visit.id]));
  return writes;
}

async function ecoChange(db,user,visit,receipt,values) {
  const writes=[visitGuard(db,visit)];
  if (values.action==='eco-review') {
    writes.push(...await ecoReviewWrites(db,user,visit,receipt,values));
  } else if (values.action==='eco-ship') {
    if (receipt.status!=='출고 대기') fail(409,'출고 대기 중인 신청을 선택해 주세요.');
    const shippedOn=calendarDate(values,'shippedOn','실제 출고일',true);
    if (shippedOn>time().slice(0,10) || shippedOn<visit.visitedOn) fail(422,'접수일부터 오늘 사이의 출고일을 입력해 주세요.');
    const tracking=field(values,'tracking','운송장 번호',80,true);
    const sampleIds=JSON.parse(receipt.decisionsJson).filter(r=>r.sampleId && !r.reason).map(r=>r.sampleId);
    writes.push(...await sampleAppointmentWrites(db,user,visit,sampleIds));
    writes.push(statement(db,"UPDATE field_samples SET status='배송 중' WHERE visitId=? AND id IN (SELECT value FROM json_each(?)) AND status='전달 대기'",[visit.id,JSON.stringify(sampleIds)]),
      statement(db,"UPDATE eco_sample_requests SET status='출고 완료', shippedOn=?, tracking=? WHERE visitId=?",[shippedOn,tracking,visit.id]),
      statement(db,'UPDATE field_visits SET nextAction=?,due=? WHERE id=?',['원문 출고 안내 및 수령 확인',shippedOn,visit.id]));
  } else {
    if (receipt.notifiedAt || !['출고 완료','수령 완료','제공 불가'].includes(receipt.status)) fail(409,'출고 또는 제공 불가를 처리한 후 안내를 기록해 주세요.');
    writes.push(statement(db,'UPDATE eco_sample_requests SET notifiedAt=?,notifiedBy=? WHERE visitId=?',[time(),user.id,visit.id]));
    if (['출고 완료','수령 완료'].includes(receipt.status)) writes.push(statement(db,"UPDATE field_visits SET nextAction='샘플 수령·고객 평가 확인',due=COALESCE((SELECT MIN(NULLIF(reviewOn,'')) FROM field_samples WHERE visitId=? AND status IN ('배송 중','평가 대기')),due) WHERE id=? AND nextAction='원문 출고 안내 및 수령 확인' AND quoteId IS NULL",[visit.id,visit.id]));
    if(receipt.status==='제공 불가') writes.push(statement(db,"UPDATE field_visits SET nextAction='대체 상담 또는 종료 검토' WHERE id=?",[visit.id]));
  }
  await db.batch(writes);
  return {id:visit.id};
}
