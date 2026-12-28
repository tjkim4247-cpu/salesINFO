const inquiryTopics = ['용기 샘플', '기성품 견적', '맞춤 개발', '재발주', '납품·품질', '제품·도입', '견적', '기술 지원', '기타'];
const defaultRoute = '기본';
const cents = new Intl.NumberFormat('ko-KR');

function requireAdmin(user) {
  if (user.role !== 'admin') fail(403, '관리자 권한이 필요합니다.');
}

async function digest(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function rotateIntakeKey(db, user) {
  requireAdmin(user);
  const key = `si_${crypto.randomUUID().replaceAll('-', '')}${crypto.randomUUID().replaceAll('-', '')}`;
  await db.batch([statement(db, `INSERT INTO operation_settings (key, value) VALUES ('intakeKey', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [await digest(key)]), adminEvent(db, user, '웹 문의 연동 키 발급', '')]);
  return key;
}

async function requireIntakeKey(db, request) {
  const key = request.headers.get('X-Salesinfo-Intake-Key') || '';
  if (!/^si_[a-f0-9]{64}$/.test(key)) fail(401, '웹 문의 연동 키가 필요합니다.');
  const setting = await db.prepare("SELECT value FROM operation_settings WHERE key = 'intakeKey'").first();
  if (!setting || await digest(key) !== setting.value) fail(401, '웹 문의 연동 키를 확인해 주세요.');
}

async function saveInquiryRoutes(db, user, mapping) {
  requireAdmin(user);
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) fail(422, '배정 규칙을 확인해 주세요.');
  const routes = [];
  for (const topic of [defaultRoute, ...inquiryTopics]) {
    const owner = mapping[topic];
    if (!owner) routes.push(statement(db, 'DELETE FROM inquiry_routes WHERE topic = ?', [topic]));
    else {
      if (typeof owner !== 'string' || !await statement(db, 'SELECT id FROM members WHERE id = ? AND active = 1', [owner]).first()) fail(422, '워크스페이스에 등록된 담당자를 선택해 주세요.');
      routes.push(statement(db, `INSERT INTO inquiry_routes (topic, owner) VALUES (?, ?)
        ON CONFLICT(topic) DO UPDATE SET owner = excluded.owner`, [topic, owner]));
    }
  }
  await db.batch([...routes, adminEvent(db, user, '웹 문의 배정 규칙 수정', '')]);
}

async function registerWebInquiry(db, payload, env, actor, retryAccount = true) {
  const eco = payload.ecoSample === undefined ? null : normalizeEcoRequest(payload.ecoSample);
  const submission = ecoSubmissionId(eco,payload);
  if (eco && (payload.topic !== '용기 샘플' || payload.sampleRequest)) fail(422,'에코두레 샘플 접수 유형을 확인해 주세요.');
  const topic = choice(payload, 'topic', '문의 유형', inquiryTopics);
  const deferred = payload.sampleRequest?.mode != null && payload.sampleRequest.mode !== '지정';
  if (deferred && topic !== '용기 샘플') fail(422,'용기 샘플 문의 유형을 확인해 주세요.');
  if (payload.sampleRequest?.file && (!deferred || !actor)) fail(422,'내부 샘플 상담 신청에만 자료를 첨부할 수 있습니다.');
  const fields = fieldsFor('lead', { ...payload, source: eco?.channel==='showroom'?'전화':'웹 문의', followUp: '' }, null, time());
  if (eco) field(payload,'phone','연락처',60,true);
  else email({ email: field(payload, 'email', '이메일', 120, true) });
  field(payload, 'note', '문의 내용', 1000, true);
  const {phone,application,modelInterest,monthlyQty,launchOn,...base} = fields;
  const demand = Object.fromEntries(Object.entries({phone,application,modelInterest,monthlyQty,launchOn}).filter(([,value])=>value!=null && value!==''));
  const hash = await digest(JSON.stringify({ ...base,...demand, topic, ...(eco ? {ecoSample:eco} : {}), ...(payload.sampleRequest ? {sampleRequest:payload.sampleRequest} : {}) }));
  const duplicate = async () => {
    const existing = await statement(db, 'SELECT leadId, digest FROM web_submissions WHERE id = ?', [submission]).first();
    if (!existing) return null;
    if (existing.digest !== hash) fail(409, '이미 사용된 제출 식별자입니다.');
    return { id: existing.leadId, duplicate: true };
  };
  const existing = await duplicate();
  if (existing) return existing;
  await reconcileAssignments(db, env);
  const fallback = await db.prepare("SELECT id FROM members WHERE role = 'admin' AND active = 1 ORDER BY id LIMIT 1").first();
  if (!fallback) fail(503, '관리자가 salesINFO에 처음 로그인한 뒤 문의를 접수할 수 있습니다.');
  const route = await statement(db, 'SELECT r.owner FROM inquiry_routes r JOIN members m ON m.id = r.owner WHERE m.active = 1 AND r.topic IN (?, ?) ORDER BY (r.topic = ?) DESC LIMIT 1', [topic, defaultRoute, topic]).first();
  const owner = route?.owner || fallback.id;
  const stamp = time();
  const lead = { ...fields, id: idFor('L'), owner, date: stamp, topic, followUp: nextWeekday(stamp.slice(0, 10)) };
  try {
    await db.batch([
      insert(db, 'leads', lead),
      insert(db, 'web_submissions', { id: submission, digest: hash, leadId: lead.id }),
      ...(eco || payload.sampleRequest ? await webSampleWrites(db,lead,eco ? {phone:lead.phone,purpose:lead.application} : payload.sampleRequest,stamp,eco,actor) : [initialContactTask(db, lead)]),
      logEntry(db, { id: owner }, lead, 'lead', eco?.channel==='showroom'?'샘플실 전화':'웹 문의', `${topic} 문의가 접수되어 담당자가 자동 배정되었습니다.`, lead.date),
    ]);
  } catch (error) {
    if ((eco || payload.sampleRequest) && retryAccount && /UNIQUE constraint failed: accounts\.nameKey/i.test(error.message)) return registerWebInquiry(db,payload,env,actor,false);
    if (!/UNIQUE constraint failed: web_submissions\.id/i.test(error.message)) throw error;
    const repeated = await duplicate();
    if (!repeated) throw error;
    return repeated;
  }
  return { id: lead.id, duplicate: false };
}

function integer(values, key, label, min, max) {
  const raw = values[key];
  const value = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(422, `${label}은(는) ${min}~${max} 사이의 정수로 입력해 주세요.`);
  return value;
}

function quoteAmounts(items, taxRate) {
  const net = items.reduce((sum, row) => sum + row.quantity * row.unitPrice, 0);
  const tax = Math.round(net * taxRate / 100);
  if (!Number.isSafeInteger(net + tax)) fail(422,'금액 범위를 확인해 주세요.');
  return { net, tax, total: net + tax };
}

async function quoteFields(db, values, savedItems = []) {
  if (!Array.isArray(values.items) || values.items.length < 1 || values.items.length > 20) fail(422, '견적 품목을 1~20개 입력해 주세요.');
  const catalogIds = new Set();
  for (const item of values.items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail(422, '견적 품목을 확인해 주세요.');
    if (item.catalogId === undefined) continue;
    if (typeof item.catalogId !== 'string' || !/^CI-[A-F0-9]{32}$/.test(item.catalogId)) fail(422, '품목 마스터에서 품목을 다시 선택해 주세요.');
    catalogIds.add(item.catalogId);
  }
  const ids = [...catalogIds];
  const catalog = new Map();
  if (ids.length) {
    const result = await statement(db, `SELECT i.id, i.code, i.name, COALESCE(u.name, i.unit) AS unit, i.unitPrice, i.version
      FROM catalog_items i LEFT JOIN catalog_units u ON u.id = i.unitId
      WHERE i.active = 1 AND i.id IN (${ids.map(() => '?').join(', ')})`, ids).run();
    for (const item of result.results) catalog.set(item.id, item);
  }
  const items = values.items.map(item => {
    const quantity = integer(item, 'quantity', '수량', 1, 100000000);
    if (item.savedIndex !== undefined) {
      const existing = savedItems[item.savedIndex];
      if (!Number.isSafeInteger(item.savedIndex) || !existing?.catalogId || item.catalogId !== undefined) fail(422, '저장된 견적 품목을 다시 열어 주세요.');
      return { ...existing, quantity, unitPrice: integer(item, 'unitPrice', '단가', 0, 100000000) };
    }
    if (item.catalogId !== undefined) {
      const master = catalog.get(item.catalogId);
      if (!master) fail(409, '선택한 마스터 품목을 사용할 수 없습니다. 최신 품목을 다시 선택해 주세요.');
      requireVersion(master, item.catalogVersion);
      return { catalogId: master.id, code: master.code, name: master.name, unit: master.unit, quantity,
        unitPrice: integer({ unitPrice: item.unitPrice ?? master.unitPrice }, 'unitPrice', '단가', 0, 100000000) };
    }
    return { name: field(item, 'name', '품목명', 80, true), quantity, unitPrice: integer(item, 'unitPrice', '단가', 0, 100000000) };
  });
  const taxRate = integer(values, 'taxRate', '부가세율', 0, 100);
  const {net,tax,total} = quoteAmounts(items,taxRate);
  return {
    title: field(values, 'title', '견적 제목', 80, true), validUntil: calendarDate(values, 'validUntil', '견적 유효일', true),
    itemsJson: JSON.stringify(items), taxRate, net, tax, total, note: field(values, 'note', '견적 조건', 1000),
  };
}

async function findQuote(db, id) {
  if (typeof id !== 'string' || !/^Q-[A-F0-9]{32}$/.test(id)) fail(404, '견적을 찾을 수 없습니다.');
  const quote = await statement(db, 'SELECT * FROM quotes WHERE id = ?', [id]).first();
  if (!quote) fail(404, '견적을 찾을 수 없습니다.');
  return quote;
}

async function quoteRecipientSnapshot(db, accountId, values) {
  const client = await statement(db, `SELECT a.id, a.name, a.contact, a.email, a.contactPhone,
    COALESCE(p.name, a.contactPosition) AS contactPosition FROM accounts a LEFT JOIN contact_positions p ON p.id = a.contactPositionId
    WHERE a.id = ?`, [accountId]).first();
  if (!client) fail(404, '고객사를 찾을 수 없습니다.');
  const selection = values.recipient === undefined ? 'primary' : field(values, 'recipient', '수신 담당자', maxBodyBytes, true);
  if (selection === 'primary') return {
    customerName: client.name, customerContact: client.contact, recipientDuty: '대표 연락처',
    recipientPosition: client.contactPosition, recipientPhone: client.contactPhone, recipientEmail: client.email,
  };
  if (!selection.startsWith('extra:')) fail(422, '수신 담당자를 선택해 주세요.');
  const contact = await statement(db, `SELECT c.name, COALESCE(p.name, c.position) AS position, c.phone, c.email, COALESCE(d.name, c.responsibility) AS duty
    FROM contacts c LEFT JOIN contact_duties d ON d.id = c.dutyId LEFT JOIN contact_positions p ON p.id = c.positionId
    WHERE c.accountId = ? AND c.contactKey = ?`, [client.id, selection.slice('extra:'.length)]).first();
  if (!contact) fail(422, '연결 거래의 고객사 연락처에서 수신 담당자를 다시 선택해 주세요.');
  return { customerName: client.name, customerContact: contact.name, recipientDuty: contact.duty,
    recipientPosition: contact.position, recipientPhone: contact.phone, recipientEmail: contact.email };
}

function quoteEvent(db, user, id, action, note, condition = false) {
  return statement(db, `INSERT INTO quote_events (id, quoteId, action, note, actor, date) SELECT ?, ?, ?, ?, ?, ?${condition ? ' WHERE changes() = 1' : ''}`,
    [idFor('QE'), id, action, note, user.id, time()]);
}

function revisionSummary(old, next) {
  const changes=[];
  const money=n=>Number(n).toLocaleString('ko-KR')+'원';
  if (old.total!==next.total) changes.push('총액 '+money(old.total)+' → '+money(next.total));
  const rows=items=>JSON.parse(items).map(i=>[i.sampleId||i.catalogId||i.code||i.name,i.quantity,i.unitPrice]);
  if (JSON.stringify(rows(old.itemsJson))!==JSON.stringify(rows(next.itemsJson))) changes.push('품목·수량·단가 변경');
  if (old.validUntil!==next.validUntil) changes.push('유효일 '+old.validUntil+' → '+next.validUntil);
  if (old.note!==next.note) changes.push('조건 '+(old.note||'없음')+' → '+(next.note||'없음'));
  if (old.taxRate!==next.taxRate) changes.push('부가세율 '+next.taxRate+'%');
  if (next.customerContact && next.customerContact!==old.customerContact) changes.push('수신자 변경');
  return changes.join(' · ') || '견적 정보 저장';
}
async function resubmitQuote(db,user,old,fields,values) {
  if (!values.resubmit) return [];
  if (!old.previousId && !await statement(db,"SELECT 1 FROM quote_events WHERE quoteId=? AND action='반려'",[old.id]).first()) fail(409,'반려된 견적을 다시 선택해 주세요.');
  if (fields.validUntil<time().slice(0,10)) fail(422,'유효일을 확인해 주세요.');
  fields.status='승인 대기';
  const writes=[quoteEvent(db,user,old.id,'승인 요청',field(values,'requestNote','요청 의견',1000),true)];
  if (values.reviewer!==undefined) {
    const reviewer=field(values,'reviewer','검토 담당',256);
    if (reviewer && !await statement(db,eligibleReviewer+' AND m.id=?',[reviewer]).first()) fail(422,'검토 담당을 다시 선택해 주세요.');
    writes.push(quoteEvent(db,user,old.id,'검토 지정',reviewer,true));
  }
  return writes;
}

const eligibleReviewer = `SELECT m.id FROM members m LEFT JOIN staff_access s
  ON s.memberId=m.id AND s.email=m.verifiedEmail AND s.enabled=1
  WHERE m.active=1 AND (m.role='admin' OR s.role='manager')`;

async function changeQuote(db, user, payload) {
  const { action, id, version, values } = payload;
  if (!values || typeof values !== 'object' || Array.isArray(values)) fail(422, '견적 정보를 확인해 주세요.');
  if (action==='order-policy') return setOrderPolicy(db,user,values);
  if (action === 'create') {
    const deal = await record(db, 'deal', values.dealId);
    checkEditor(user, deal);
    if (await statement(db,'SELECT id FROM field_visits WHERE dealId=? UNION ALL SELECT id FROM pack_reorders WHERE dealId=?',[deal.id,deal.id]).first()) fail(409,'현장 상담에서 채택한 파트로 견적을 작성해 주세요.');
    const quote = {
      ...await quoteFields(db, values), ...await quoteRecipientSnapshot(db, deal.accountId, values), id: idFor('Q'), dealId: deal.id, owner: deal.owner,
      status: '초안', createdAt: time(),
    };
    await db.batch([insert(db, 'quotes', quote), quoteEvent(db, user, quote.id, '초안 생성', '')]);
    return quote.id;
  }
  const quote = await findQuote(db, id);
  const deal = await record(db, 'deal', quote.dealId);
  checkEditor(user, deal);
  requireVersion(quote, version);
  const visit = await statement(db,'SELECT * FROM field_visits WHERE dealId=?',[deal.id]).first();
  await requireCurrentQuote(db,quote);
  if (visit && visit.quoteId !== id) fail(409,'현장 상담의 최신 견적을 열어 주세요.');
  if (action==='revise') {
    if (['수주','실주'].includes(deal.stage) || visit && visit.disposition!=='진행') fail(409,'진행 중인 거래에서 변경해 주세요.');
    const copy=await revisionWrites(db,user,quote,visit,field(values,'changeReason','변경 사유',1000,true),
      field(values,'requestedBy','요청자',100,true));
    await db.batch([statement(db,'UPDATE quotes SET version=CASE WHEN version=? THEN version+1 END WHERE id=?',[quote.version,id]),
      ...(visit?[visitGuard(db,visit)]:[]),...copy.writes]);
    return copy.id;
  }
  if (action==='win' && !visit) return confirmPurchase(db,user,quote,deal,values);
  if (action==='reply') return saveQuoteReply(db,user,quote,deal,visit,values);
  const { status } = quote;
  let changes;
  let label,deliveryEvent;
  let resubmission=[];
  let note = '';
  if (action === 'edit' && ['초안', '반려'].includes(status)) {
    if (await statement(db,'SELECT id FROM field_visits WHERE quoteId=?',[id]).first()) fail(409,'현장 상담에서 채택 견적을 수정해 주세요.');
    const recipient = values.recipient === undefined || values.recipient === 'saved' ? {} : await quoteRecipientSnapshot(db, deal.accountId, values);
    changes = { ...await quoteFields(db, values, JSON.parse(quote.itemsJson)), ...recipient, owner: deal.owner, status: '초안' };
    label = '초안 수정';
    note=revisionSummary(quote,changes);
    resubmission=await resubmitQuote(db,user,quote,changes,values);
  } else if (action === 'submit' && status === '초안') {
    if (quote.validUntil < time().slice(0, 10)) fail(422, '유효일이 지난 견적은 승인 요청 전에 수정해 주세요.');
    const reviewer=field(values,'reviewer','검토 담당',256);
    if (reviewer && !await statement(db,eligibleReviewer+' AND m.id=?',[reviewer]).first())
      fail(422,'검토 담당을 다시 선택해 주세요.');
    changes = { status: '승인 대기' };
    label = '승인 요청';
    note=field(values,'requestNote','요청 의견',1000);
  } else if (action==='deliver' && status==='승인') {
    const channel=field(values,'channel','전달 방법',20,true);
    if (!['전화','카카오톡','방문','외부 메일','기타'].includes(channel)) fail(422,'전달 방법을 선택해 주세요.');
    if (quote.acceptedOn || quote.validUntil<time().slice(0,10) || ['수주','실주'].includes(deal.stage) || visit && visit.disposition!=='진행')
      fail(409,'전달할 수 있는 견적을 확인해 주세요.');
    const last=await latestDelivery(db,id);
    if (last && last.id!==values.redeliverOf || await statement(db,"SELECT 1 FROM quote_deliveries WHERE quoteId=? AND status IN ('sending','uncertain')",[id]).first())
      fail(409,'기존 전달 이력을 먼저 확인해 주세요.');
    const approval=await statement(db,"SELECT date FROM quote_events WHERE quoteId=? AND action='승인' ORDER BY rowid DESC LIMIT 1",[id]).first();
    const now=time();
    const at=values.occurredAt===now.slice(0,16)?now:activityTime(values,now);
    if (at.slice(0,16)<(last?.updatedAt||approval?.date||quote.createdAt).slice(0,16)) fail(422,'승인 또는 직전 전달 이후 시각을 입력해 주세요.');
    const plan=await deliveryPlan(db,user,deal,values,at);
    const recipient=field(values,'recipient','수신자',250,true);
    label='고객 전달';
    note=[channel,recipient,plan.memo,'회신 예정 '+plan.due].filter(Boolean).join(' · ');
    deliveryEvent=statement(db,`INSERT INTO quote_events (id,quoteId,action,note,actor,date,deliveryChannel,replyDue,replyOwner)
      SELECT ?,?,?,?,?,?,?,?,? WHERE changes()=1`,[idFor('QE'),id,label,note,user.id,at,channel,plan.due,plan.owner]);
    changes={status};
  } else if (['approve', 'reject'].includes(action) && status === '승인 대기') {
    if (!teamEditor(user)) fail(403, '견적 승인에는 영업관리자 권한이 필요합니다.');
    const assigned=await statement(db,`${eligibleReviewer} AND m.id=(SELECT note FROM quote_events WHERE quoteId=? AND action='검토 지정' ORDER BY rowid DESC LIMIT 1)`,[id]).first();
    if (assigned && user.role!=='admin' && user.id!==assigned.id) fail(403,'지정된 검토 담당자만 처리할 수 있습니다.');
    if (action === 'approve' && quote.validUntil < time().slice(0, 10)) fail(422, '유효일이 지난 견적은 반려 후 수정해 주세요.');
    note = field(values, 'reviewNote', '승인 검토 의견', 300, action === 'reject');
    label = action === 'approve' ? '승인' : '반려';
    changes = { status: label };
  } else fail(409, '현재 견적 상태에서는 해당 작업을 할 수 없습니다.');
  if (visit && ['submit','approve'].includes(action)) {
    await requirePackReady(db,visit);
    const accepted = await statement(db,"SELECT id FROM field_samples WHERE visitId=? AND status='채택'",[visit.id]).run();
    const ids = new Set(accepted.results.map(row => row.id));
    if (JSON.parse(quote.itemsJson).some(row => !ids.has(row.sampleId))) fail(409,'샘플 평가가 변경되었습니다. 채택 견적을 수정해 주세요.');
  }
  // Recheck the selected task version inside the same transaction as the quote.
  const completion = [];
  let guard = '';
  const params = [];
  const appointment=action==='submit' && visit && await pendingProcessTask(db,visit,'quote');
  // Older quotes store the exact follow-up ID in the event log. A date edit
  // changes its version, not the relationship. Never match by title.
  const linked=appointment || (action==='submit' && await statement(db,`SELECT id,version FROM followups
    WHERE targetKind='deal' AND targetId=? AND visitPlan=0 AND status='대기' AND id=(
      SELECT note FROM quote_events WHERE quoteId=? AND action='요청 업무 연결' ORDER BY rowid DESC LIMIT 1)`,
    [deal.id,id]).first());
  if (action === 'submit' && (values.requestTask || linked)) {
    const [taskId, expected] = values.requestTask ? field(values, 'requestTask', '완료할 업무', 64).split('|')
      : [linked.id,linked.version];
    const task = await workflowRecord(db, 'followup', taskId);
    checkEditor(user, task);
    const eligible=appointment ? appointment.id===task.id && task.visitId===visit.id && task.visitPlan
      : task.targetKind==='deal' && task.targetId===deal.id && !task.visitPlan;
    if (!eligible || (linked && linked.id!==taskId) || task.status !== '대기' || task.version !== Number(expected))
      fail(409, '연결할 업무가 변경되었습니다. 견적을 다시 열어 주세요.');
    guard = " AND EXISTS (SELECT 1 FROM followups WHERE id=? AND version=? AND status='대기')";
    params.push(task.id,task.version);
    const where = 'id=? AND version=? AND changes()=1';
    const stamp = time();
    const processRef=appointment?.processRef || (linked ? 'request|'+id : task.processRef);
    completion.push(
      followupHistoryEntry(db,user,stamp,where,params,{status:'완료',reason:'견적 승인 요청'}),
      statement(db,`UPDATE followups SET status='완료',completedAt=?,processRef=?,version=version+1 WHERE ${where}`,[stamp,processRef,...params]),
      logEntry(db,user,deal,'deal','후속 업무',task.title+' · 견적 승인 요청으로 완료',stamp,true)
    );
    // Clear the visit's cached appointment only if it mirrors this completed task.
    if(visit && visit.nextAction===task.title && visit.due===task.due)
      completion.push(statement(db,`UPDATE field_visits SET nextAction='',due='' WHERE id=? AND changes()=1
        AND NOT EXISTS(SELECT 1 FROM followups WHERE visitId=? AND visitPlan=1 AND status='대기')`,[visit.id,visit.id]));
  }
  if (action==='submit' && (values.reviewer || await statement(db,"SELECT 1 FROM quote_events WHERE quoteId=? AND action='검토 지정'",[id]).first()))
    completion.push(quoteEvent(db,user,id,'검토 지정',field(values,'reviewer','검토 담당',256),true));
  const results = await db.batch([
    ...(visit ? [visitGuard(db,visit)] : []),
    statement(db, `UPDATE quotes SET ${Object.keys(changes).map(name => `${name} = ?`).join(', ')}, version = version + 1 WHERE id = ? AND version = ?${guard}`, [...Object.values(changes), id, version,...params]),
    deliveryEvent || quoteEvent(db, user, id, label, note, true), ...resubmission, ...completion,
  ]);
  if (results[visit ? 1 : 0].meta.changes !== 1) fail(409, '다른 사용자가 먼저 변경했습니다. 최신 견적을 다시 열어 주세요.');
  return id;
}

async function scanTicketAlerts(db, moment = new Date()) {
  const current = time(moment).slice(0, 16);
  const soon = time(new Date(moment.getTime() + 3600000)).slice(0, 16);
  // Promote the same alert at the deadline. Previously read warnings need
  // attention again, but repeated scans must not undo a later acknowledgement.
  const [promoted,result] = await db.batch([
    statement(db,`UPDATE ticket_alerts AS a SET severity='overdue',readAt=NULL,createdAt=?
      WHERE a.severity='due-soon' AND a.due<=?
        AND EXISTS(SELECT 1 FROM tickets t WHERE t.id=a.ticketId AND t.owner=a.owner AND t.due=a.due
          AND t.firstResponseAt IS NULL AND t.status<>'해결')
        AND NOT EXISTS(SELECT 1 FROM ticket_alerts b WHERE b.ticketId=a.ticketId AND b.owner=a.owner
          AND b.due=a.due AND b.severity='overdue')`,[time(moment),current]),
    statement(db, `INSERT OR IGNORE INTO ticket_alerts (id, ticketId, owner, due, severity, createdAt)
    SELECT 'N-' || upper(hex(randomblob(16))), id, owner, due,
      CASE WHEN due <= ? THEN 'overdue' ELSE 'due-soon' END, ?
    FROM tickets WHERE firstResponseAt IS NULL AND status <> '해결' AND due <= ?`, [current, time(moment), soon])
  ]);
  return promoted.meta.changes + result.meta.changes;
}

async function alertsFor(db, user) {
  const result = await statement(db, `SELECT a.*, t.title, t.firstResponseAt, t.status AS ticketStatus
    FROM ticket_alerts a JOIN tickets t ON t.id = a.ticketId
    WHERE a.owner = ? AND a.owner = t.owner AND a.due = t.due
      AND (a.severity='overdue' OR NOT EXISTS (
        SELECT 1 FROM ticket_alerts b WHERE b.ticketId=a.ticketId AND b.owner=a.owner
          AND b.due=a.due AND b.severity='overdue'))
    ORDER BY (t.firstResponseAt IS NOT NULL OR t.status='해결'), a.readAt IS NOT NULL, a.due, a.id`, [user.id]).run();
  return result.results || [];
}

async function operationsSnapshot(db, user, env) {
  await scanTicketAlerts(db);
  const [quotes, quoteEvents, routes, configured, lastScan, quoteDeliveries] = await db.batch([
    db.prepare('SELECT q.*, d.name AS dealName, d.owner AS dealOwner FROM quotes q JOIN deals d ON d.id = q.dealId ORDER BY q.createdAt DESC, q.id'),
    db.prepare('SELECT * FROM quote_events ORDER BY date DESC, rowid DESC'),
    db.prepare('SELECT topic, owner FROM inquiry_routes ORDER BY topic'),
    db.prepare("SELECT 1 AS configured FROM operation_settings WHERE key = 'intakeKey'"),
    db.prepare("SELECT value FROM operation_settings WHERE key = 'ticketAlertsLastRun'"),
    db.prepare(`SELECT id, quoteId, actor, recipient, mode, status, providerId, detail, createdAt, updatedAt, replyDue,replyOwner,deliveryNote,resendOf,
      (attachmentPdf <> '') AS hasPdf, (subject <> '') AS hasMessage,
      COALESCE(json_extract(NULLIF(templateSnapshot, ''), '$.name'), '') AS templateName
      FROM quote_deliveries ORDER BY updatedAt DESC, rowid DESC`),
  ]);
  return {
    orderPolicy:await orderPolicy(db),
    quotes: quotes.results.map(({ itemsJson, ...item }) => ({ ...item, items: JSON.parse(itemsJson) })),
    quoteEvents: quoteEvents.results, quoteDeliveries: quoteDeliveries.results, quoteMailMode: quoteMailMode(env),
    inquiryRoutes: routes.results, intakeKeyConfigured: configured.results.length > 0,
    alerts: await alertsFor(db, user), alertsLastJob: lastScan.results[0]?.value || '',
  };
}

async function operationsApi(request, url, env) {
  const path = url.pathname;
  const supported = ['/api/web-inquiries', '/api/inquiry-routes', '/api/intake-key', '/api/quotes', '/api/quotes/send', '/api/quotes/email', '/api/quotes/email-templates', '/api/alerts', '/api/jobs/ticket-alerts'];
  if (!supported.includes(path)) return null;
  const db = env.DB;
  if (!db) fail(503, 'CRM 저장소를 연결하는 중입니다.');
  if (path === '/api/web-inquiries' && request.method === 'POST') {
    const integration = request.headers.has('X-Salesinfo-Intake-Key');
    if (integration) await requireIntakeKey(db, request);
    const actor = integration ? null : (await authenticatedActor(request, env)).user;
    const withFile = actor && url.searchParams.get('withFile') === '1';
    const payload = await readRequest(request, url.origin, !integration, withFile ? Math.ceil(attachmentMaxSize/3)*4 + maxBodyBytes : maxBodyBytes);
    if (withFile && !payload.sampleRequest?.file) fail(422,'샘플 상담 자료를 확인해 주세요.');
    const result = await registerWebInquiry(db, payload, env, actor);
    return json(result, result.duplicate ? 200 : 201);
  }
  if (path === '/api/jobs/ticket-alerts' && request.method === 'POST') {
    const browser = request.headers.has('oai-authenticated-user-id') || requestCookie(request, loginSessionCookie);
    const configuredJobKey = env.SALESINFO_ALERT_JOB_KEY;
    const receivedJobKey = request.headers.get('X-Salesinfo-Alert-Job-Key') || '';
    const service = typeof configuredJobKey === 'string' && configuredJobKey.length >= 32 && receivedJobKey.length >= 32
      && await digest(receivedJobKey) === await digest(configuredJobKey);
    // The platform-only job remains available in owner-private mode. Email-only mode requires app authentication.
    if (!service && (emailOnly(env) || browser || configuredJobKey)) requireAdmin((await authenticatedActor(request, env)).user);
    await readRequest(request, url.origin, !service && Boolean(browser || emailOnly(env) || configuredJobKey));
    const checkedAt = time();
    const created = await scanTicketAlerts(db);
    await statement(db, `INSERT INTO operation_settings (key, value) VALUES ('ticketAlertsLastRun', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [checkedAt]).run();
    return json({ created, checkedAt });
  }
  const { user } = await authenticatedActor(request, env);
  if (path === '/api/quotes/email' && request.method === 'GET') {
    return json(await quoteEmailDetails(db, env, user, url.searchParams.get('quote'), url.searchParams.get('delivery'), url.searchParams.get('template'),url.searchParams.get('resendOf')));
  }
  if (path === '/api/alerts' && request.method === 'GET') {
    await scanTicketAlerts(db);
    return json({ alerts: await alertsFor(db, user) });
  }
  if (request.method !== 'POST') fail(405, '요청 방식을 확인해 주세요.');
  const withFile=path==='/api/quotes' && url.searchParams.get('withFile')==='1';
  const body = await readRequest(request,url.origin,true,withFile?Math.ceil(attachmentMaxSize/3)*4+maxBodyBytes:maxBodyBytes);
  if (withFile && (body.action!=='reply' || body.values?.replyResult!=='견적 수락')) fail(422,'수락 증빙만 첨부할 수 있습니다.');
  switch (path) {
    case '/api/inquiry-routes': await saveInquiryRoutes(db, user, body.mapping); return json({ ok: true });
    case '/api/intake-key': return json({ key: await rotateIntakeKey(db, user) }, 201);
    case '/api/quotes': return json({ id: await changeQuote(db, user, body) }, body.action === 'create' ? 201 : 200);
    case '/api/quotes/send': return json(await deliverQuote(db, env, user, body));
    case '/api/quotes/email-templates': return json(await createQuoteEmailTemplate(db, user, body), 201);
    case '/api/alerts': {
      const id = field(body, 'id', '알림 식별자', 40, true);
      const result = await statement(db, 'UPDATE ticket_alerts SET readAt = COALESCE(readAt, ?) WHERE id = ? AND owner = ?', [time(), id, user.id]).run();
      if (result.meta.changes !== 1) fail(404, '알림을 찾을 수 없습니다.');
      return json({ ok: true });
    }
    default: fail(404, '요청 주소를 확인해 주세요.');
  }
}

function safeQuoteText(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, char => entities[char]);
}

function quoteItemDetails(item) {
  return [item.code, item.unit && `단위 ${item.unit}`, item.boxQty && `${item.bundle} · ${item.boxQty}개/박스 · ${item.quantity/item.boxQty}박스`, item.designRevision && `고객 확정 ${item.designRevision}차`].filter(Boolean).join(' · ');
}

function renderQuoteDocument(quote, printHelp = true) {
  const text = safeQuoteText;
  const won = amount => `${cents.format(amount)}원`;
  const lines = JSON.parse(quote.itemsJson).map(item => {
    const details = quoteItemDetails(item);
    return `<tr><td>${text(item.name)}${details ? `<br><small>${text(details)}</small>` : ''}</td><td>${cents.format(item.quantity)}</td><td>${won(item.unitPrice)}</td><td>${won(item.quantity * item.unitPrice)}</td></tr>`;
  }).join('');
  const recipient = [['고객사', quote.customerName], ['수신 담당자', quote.customerContact], ['직책', quote.recipientPosition],
    ['전화번호', quote.recipientPhone], ['이메일', quote.recipientEmail]]
    .filter(([, value]) => value).map(([label, value]) => `<div><dt>${label}</dt><dd>${text(value)}</dd></div>`).join('');
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${text(quote.title)} | salesINFO 견적서</title>
    <style>body{max-width:800px;margin:40px auto;padding:0 20px;font:16px/1.6 'Segoe UI','Malgun Gothic',sans-serif;color:#172641}header{border-bottom:3px solid #2452c1;margin-bottom:22px}h1{font-size:32px;margin:.25em 0;overflow-wrap:anywhere}.recipient{padding:14px 16px;border:1px solid #dce3ef;border-radius:9px}.recipient h2{margin:0 0 6px;font-size:17px}.recipient dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,175px),1fr));gap:8px 18px;margin:0}.recipient dt{font-size:13px;color:#54657c}.recipient dd{margin:0;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;margin:24px 0}td,th{padding:8px;border-bottom:1px solid #dce3ef;text-align:right}td:first-child,th:first-child{text-align:left}.total{text-align:right;font-size:20px}.note{white-space:pre-wrap}.status{font-weight:bold;color:#2452c1}@media print{body{margin:0;padding:0}.print-help{display:none}.recipient{break-inside:avoid}}</style>
    <body><header><strong>salesINFO 견적서</strong><h1>${text(quote.title)}</h1><p class="status">${text(quote.status)} · ${text((quote.rootId||quote.id).slice(0, 14))} · V${quote.revision}</p></header>
    <section class="recipient" aria-labelledby="recipient-heading"><h2 id="recipient-heading">수신 정보</h2><dl>${recipient}</dl></section>
    <p>견적 유효일 ${text(quote.validUntil)}</p>
    <table><thead><tr><th>품목</th><th>수량</th><th>단가</th><th>공급 금액</th></tr></thead><tbody>${lines}</tbody></table>
    <p class="total">공급가액 ${won(quote.net)}<br>부가세 (${quote.taxRate}%) ${won(quote.tax)}<br><strong>합계 ${won(quote.total)}</strong></p>
    ${quote.note ? `<p class="note">${text(quote.note)}</p>` : ''}${printHelp ? '<p class="print-help">브라우저 인쇄 메뉴에서 인쇄하거나 PDF로 저장할 수 있습니다.</p>' : ''}</body></html>`;
}

async function quotePrint(db, id) {
  const quote = await findQuote(db, id);
  await record(db, 'deal', quote.dealId);
  return new Response(renderQuoteDocument(quote), { headers: { ...baseHeaders, 'Content-Type': 'text/html; charset=utf-8' } });
}
