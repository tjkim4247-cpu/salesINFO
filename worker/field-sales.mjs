const partKinds = ['몸체', '뚜껑', '내피', '소스컵', '기타'];
const sampleDecisions = ['채택', '변경 요청', '보류', '탈락'];
const packSelect = `SELECT p.itemId, p.part, p.fitGroup, p.material, p.dimensions, p.color, p.boxQty, p.available,
  i.code, i.name, i.unitPrice, COALESCE(u.name,i.unit) AS unit, i.active, i.version,
  p.modelItemId, m.code AS modelCode, m.name AS model
  FROM pack_parts p JOIN catalog_items i ON i.id=p.itemId LEFT JOIN catalog_units u ON u.id=i.unitId
  LEFT JOIN catalog_items m ON m.id=p.modelItemId AND m.active=1`;
async function fieldSnapshot(db, user) {
  const [parts, visits, samples, orders, designs, reorders, contacts, eco] = await db.batch([
    statement(db,packSelect+' WHERE i.active=1 OR ?=1 ORDER BY i.codeKey, i.id',[Number(user.role==='admin')]),
    db.prepare('SELECT * FROM field_visits ORDER BY visitedOn DESC, rowid DESC'), db.prepare('SELECT * FROM field_samples ORDER BY rowid'), db.prepare('SELECT * FROM field_orders ORDER BY orderedOn DESC, rowid DESC'), db.prepare('SELECT * FROM pack_design_events ORDER BY rowid'), db.prepare('SELECT * FROM pack_reorders ORDER BY rowid'), db.prepare('SELECT * FROM pack_contacts ORDER BY occurredOn,rowid'), db.prepare('SELECT * FROM eco_sample_requests ORDER BY rowid DESC')]);
  return {
    ecoRequests: eco.results.map(({requestedJson,decisionsJson,...row})=>({...row,requested:JSON.parse(requestedJson),decisions:JSON.parse(decisionsJson)})),
    packContacts: contacts.results,
    packDesignEvents: designs.results,
    packReorders: reorders.results.map(({itemsJson,...row}) => ({...row,items:JSON.parse(itemsJson)})),
    packParts: parts.results,
    fieldVisits: visits.results.map(({samplePlanJson,...visit})=>({
      ...visit, ...(samplePlanJson ? {samplePlan:JSON.parse(samplePlanJson)} : {})
    })),
    fieldSamples: samples.results.map(({
      specJson,
      historyJson,
      ...row
    }) => ({
      ...row,
      spec: JSON.parse(specJson),
      history: JSON.parse(historyJson)
    })),
    fieldOrders: orders.results.map(({
      itemsJson,
      ...row
    }) => ({
      ...row,
      items: JSON.parse(itemsJson)
    }))
  };
}
async function savePackPart(db, user, values) {
  requireAdmin(user);
  const item = await catalogItemForEdit(db, values);
  const modelItemId = field(values, 'modelItemId', '제품 모델', 35, true);
  const model = await statement(db,'SELECT code FROM catalog_items WHERE id=? AND active=1',[modelItemId]).first();
  if (!model) fail(422,'품목 마스터에서 사용 중인 제품 모델을 선택해 주세요.');
  const spec = {
    modelItemId,
    part: choice(values, 'part', '파트', partKinds),
    fitGroup: field(values, 'fitGroup', '호환 그룹', 80, true),
    material: field(values, 'material', '재질', 50),
    dimensions: field(values, 'dimensions', '치수', 80),
    color: field(values, 'color', '색상', 50),
    boxQty: integer(values, 'boxQty', '박스 입수', 1, 1000000),
    available: integer(values, 'available', '샘플 제공 여부', 0, 1)
  };
  const keys = Object.keys(spec);
  await db.batch([
    statement(db, `UPDATE catalog_items SET version = CASE WHEN version = ?
      AND EXISTS (SELECT 1 FROM catalog_items WHERE id=? AND active=1) THEN version + 1 END,
      updatedAt = ? WHERE id = ?`, [item.version, modelItemId, time(), item.id]),
    statement(db, `INSERT INTO pack_parts(itemId,legacyModel,${keys.join(',')}) VALUES (?,'',${keys.map(() => '?').join(',')})
      ON CONFLICT(itemId) DO UPDATE SET ${keys.map(k => k + '=excluded.' + k).join(',')}`, [item.id, ...Object.values(spec)]),
    adminEvent(db, user, '용기 규격 저장', item.code+' · 모델 '+model.code)
  ]);
  return {
    id: item.id
  };
}
function visitGuard(db, visit) {
  // A stale version aborts every statement in the D1/SQLite batch.
  return statement(db, 'UPDATE field_visits SET version = CASE WHEN version = ? THEN version + 1 END WHERE id = ?', [visit.version, visit.id]);
}
async function addFieldVisit(db, user, values) {
  const client = await record(db, 'account', values.accountId);
  const visit = {
    id: field(values, 'requestId', '방문 식별자', 34, true),
    accountId: client.id,
    owner: await ownerFor(db, user, values.owner),
    ...packDemand(values),
    visitedOn: calendarDate(values, 'visitedOn', '상담일', true),
    channel: choice(values, 'channel', '접수 경로', ['현장 방문', '전화 상담', '웹 신청']),
    contact: field(values, 'contact', '고객 담당자', 65) || client.contact,
    contactPhone: field(values, 'contactPhone', '연락처', 60),
    purpose: field(values, 'purpose', '상담 용도', 80, true),
    needs: field(values, 'needs', '고객 요구', 1000),
    nextAction: field(values, 'nextAction', '다음 행동', 140, true),
    due: calendarDate(values, 'due', '다음 연락일')
  };
  if (!/^V-[A-F0-9]{32}$/.test(visit.id)) fail(422, '방문 등록 화면을 다시 열어 주세요.');
  const prior = await statement(db, 'SELECT * FROM field_visits WHERE id=?', [visit.id]).first();
  if (prior) {
    if (!Object.entries(visit).every(([key, val]) => prior[key] === val)) fail(409, '이미 저장된 상담입니다.');
    return {
      id: visit.id
    };
  }
  await db.batch([insert(db, 'field_visits', visit), ...visitAppointment(db,visit,time()), logEntry(db, user, {
    ...visit,
    id: client.id
  }, 'account', '방문 상담', visit.purpose, time())]);
  return {
    id: visit.id
  };
}
// A part can be selected on its own or under its linked catalog model.
// Code-only integrations and the unfiltered selector use the linked model.
function selectedPackSpec(spec, line) {
  const modelItemId = field(line,'modelItemId','제품 모델',35) || (spec.model ? spec.modelItemId : spec.itemId);
  if (spec.model && modelItemId === spec.modelItemId) return spec;
  if (modelItemId !== spec.itemId) fail(422,'선택한 모델에 연결된 파트를 확인해 주세요.');
  return {...spec, modelItemId, model:spec.name, modelCode:spec.code};
}
// Catalog names need not be unique. Avoid grouping different models together
// by default while preserving explicit candidate names and older saved plans.
async function sampleBundleResolver(db, lines) {
  const duplicates = new Set();
  if (lines.some(line=>typeof line?.bundle!=='string' || !line.bundle.trim())) {
    const {results} = await db.prepare('SELECT name FROM catalog_items WHERE active=1 GROUP BY name HAVING COUNT(*)>1').run();
    for (const row of results) duplicates.add(row.name);
  }
  return (line,spec)=>{
    const chosen = field(line,'bundle','후보 조합명',80);
    if (chosen || !duplicates.has(spec.model)) return chosen || spec.model;
    const label = spec.model+' · '+spec.modelCode;
    return label.length<=80 ? label : spec.modelCode;
  };
}
async function sampleLines(db, visit, values, web = false, sampleIds = []) {
  if (!Array.isArray(values.lines) || !values.lines.length || values.lines.length > 40) fail(422, '샘플을 1~40줄 선택해 주세요.');
  const delivery = choice(values, 'delivery', '전달 방법', ['현장 전달', '택배', '방문 예정']);
  const plannedOn = calendarDate(values, 'plannedOn', '전달일', true);
  const reviewOn = calendarDate(values, 'reviewOn', '회신 예정일', true);
  if (reviewOn < plannedOn) fail(422, '회신 예정일은 전달일 이후로 선택해 주세요.');
  if (delivery === '현장 전달' && plannedOn > time().slice(0, 10)) fail(422, '예정된 방문은 방문 예정으로 등록해 주세요.');
  const address = field(values, 'address', '수령처', 300, delivery === '택배');
  const writes = [];
  const seen = new Set();
  const webQuantities = new Map();
  const assigned=[];
  const bundleFor = await sampleBundleResolver(db,values.lines);
  for (const line of values.lines) {
    if (!line || typeof line !== 'object') fail(422, '샘플 품목을 확인해 주세요.');
    const part = await statement(db, packSelect + ' WHERE p.itemId = ? AND i.active = 1', [field(line, 'itemId', '품목', 35, true)]).first();
    if (!part || !web && !part.available) fail(422, '샘플 제공이 가능한 용기 파트를 선택해 주세요.');
    const spec = selectedPackSpec(part,line);
    const bundle = bundleFor(line,spec);
    const key = JSON.stringify([bundle, spec.itemId]);
    if (seen.has(key)) fail(422, '같은 조합의 중복 파트는 한 줄에 수량을 입력해 주세요.');
    seen.add(key);
    const quantity = integer(line, 'quantity', '샘플 수량', 1, web ? 2 : 100000);
    if (web) countWebSamples(webQuantities, spec.itemId, quantity);
    const replacesId = field(line, 'replacesId', '이전 샘플', 35) || null;
    if (replacesId && !(await statement(db, "SELECT id FROM field_samples WHERE id=? AND visitId=? AND status IN ('변경 요청','제공 불가')", [replacesId, visit.id]).first())) fail(422, '이 상담에서 변경을 요청한 샘플을 선택해 주세요.');
    const delivered = delivery === '현장 전달';
    const id=sampleIds[writes.length] || idFor('S');
    assigned.push({id,visitId:visit.id,delivery,plannedOn,reviewOn,status:delivered?'평가 대기':spec.available?'전달 대기':'제공 불가'});
    writes.push(insert(db, 'field_samples', {
      id,
      visitId: visit.id,
      itemId: spec.itemId,
      specJson: JSON.stringify(spec),
      bundle,
      quantity,
      delivery,
      address,
      plannedOn,
      deliveredOn: delivered ? plannedOn : '',
      reviewOn,
      status: delivered ? '평가 대기' : spec.available ? '전달 대기' : '제공 불가',
      feedback: '',
      replacesId
    }));
  }
  if (!web) {
    const task=await statement(db,"SELECT * FROM followups WHERE visitId=? AND visitPlan=1 AND status='대기' AND processRef=''",[visit.id]).first();
    if (task) {
      const {samples,sampleId}=await appointmentContext(db,task,visit);
      const ref=appointmentRef(visit,task,[...samples,...assigned],sampleId);
      if (ref && linkedSampleRows(ref,assigned).length) {
        writes.push(statement(db,"UPDATE followups SET processRef=? WHERE id=? AND version=? AND status='대기'",[ref,task.id,task.version]));
      }
    }
  }
  return writes;
}
function countWebSamples(quantities,itemId,quantity) {
  const total = (quantities.get(itemId)||0)+quantity;
  if (total>2) fail(422,'웹 샘플은 품목당 최대 2개까지 신청할 수 있습니다.');
  quantities.set(itemId,total);
}

// Store preferences and any known parts without creating delivery or evaluation records.
async function webPartSelection(db, lines, confirming) {
  if (!Array.isArray(lines) || lines.length > 40 || (confirming && !lines.length)) fail(422,'확정할 샘플 파트를 1~40줄 선택해 주세요.');
  if (!lines.length) return [];
  const ids = lines.map(line=>{
    if (!line || typeof line !== 'object') fail(422,'샘플 파트를 확인해 주세요.');
    return field(line,'itemId','품목',35,true);
  });
  const {results} = await statement(db,packSelect+' WHERE p.itemId IN (SELECT value FROM json_each(?)) AND i.active=1 AND p.available=1',[JSON.stringify(ids)]).run();
  const parts = [], fits = new Map(), quantities = new Map();
  const bundleFor = await sampleBundleResolver(db,lines);
  for (const [index,line] of lines.entries()) {
    const itemId = ids[index];
    const row = results.find(p=>p.itemId===itemId);
    if (!row) fail(422,'품목 마스터에서 샘플 제공이 가능한 파트를 선택해 주세요.');
    const spec = selectedPackSpec(row,line);
    const bundle = bundleFor(line,spec);
    const quantity = integer(line,'quantity','샘플 수량',1,2);
    if (parts.some(p=>p.itemId===itemId && p.bundle===bundle)) fail(422,'같은 조합의 중복 파트는 한 줄에 수량을 입력해 주세요.');
    if (fits.has(bundle) && fits.get(bundle)!==spec.fitGroup) fail(422,'같은 조합에는 호환 그룹이 같은 파트를 선택해 주세요.');
    fits.set(bundle,spec.fitGroup);
    countWebSamples(quantities,itemId,quantity);
    const {modelItemId,modelCode,model,part,code,name,fitGroup,material,dimensions,color} = spec;
    parts.push({itemId,bundle,quantity,modelItemId,modelCode,model,part,code,name,fitGroup,material,dimensions,color});
  }
  return parts;
}

async function webSamplePlan(db, request) {
  const mode = choice(request,'mode','모델 선정 유형',['추천','미등록','개발']);
  const wanted = request.wanted ?? [];
  if (!Array.isArray(wanted) || wanted.some(part=>!partKinds.includes(part))) fail(422,'희망 파트를 확인해 주세요.');
  return {
    mode, wanted:[...new Set(wanted)], model:field(request,'requestedModel','요청 모델명',140,mode==='미등록'),
    partText:field(request,'partText','희망 파트 상세',140),
    size:field(request,'size','희망 규격',100), color:field(request,'color','희망 색상',50),
    address:field(request,'address','수령처',300),
    known:await webPartSelection(db,request.lines ?? [],false)
  };
}

async function webSampleWrites(db, lead, request, stamp, eco = null, actor = null) {
  const plan = !eco && request.mode != null && request.mode!=='지정' ? await webSamplePlan(db,request) : null;
  if (!eco && !plan && (!Array.isArray(request.lines) || !request.lines.length || request.lines.length > 40)) fail(422, '샘플 신청 품목을 확인해 주세요.');
  const accountKey = keyFor(lead.company);
  const existing = await statement(db, 'SELECT id FROM accounts WHERE nameKey=?', [accountKey]).first();
  const accountId = existing?.id || idFor('A');
  const visit = {
    id: idFor('V'),
    accountId,
    leadId: lead.id,
    owner: lead.owner,
    visitedOn: stamp.slice(0, 10),
    ...packDemand(lead),
    channel: eco?.channel==='showroom' ? '샘플실 전화 예약' : '웹 신청',
    contact: lead.name,
    contactPhone: field(request, 'phone', '연락처', 60, Boolean(plan)),
    purpose: field(request, 'purpose', '용도', 80, Boolean(plan)) || (eco?.channel==='showroom'?'샘플실 방문 상담':'웹 용기 샘플 신청'),
    needs: lead.note,
    nextAction: eco ? (eco.channel==='board'?'신청 품목·재고 확인':'방문 일정 전화 확인') : '요청 샘플 발송 확인',
    due: nextWeekday(stamp.slice(0, 10))
  };
  if (plan) {
    visit.samplePlanJson = JSON.stringify(plan);
    visit.nextAction = plan.mode==='미등록' ? '요청 모델 등록 여부 확인 및 고객 상담'
      : plan.mode==='개발' ? '맞춤 개발 사양 상담' : plan.known.length ? '고객 상담 후 나머지 파트 선정' : '고객 상담 후 샘플 모델 선정';
  }
  const writes = [];
  if (!existing) writes.push(insert(db, 'accounts', {
    id: accountId,
    name: lead.company,
    nameKey: accountKey,
    industry: '',
    contact: lead.name,
    email: lead.email,
    owner: lead.owner,
    createdAt: stamp,
    contactPhone: field(request, 'phone', '연락처', 60)
  }));
  writes.push(statement(db, "UPDATE leads SET accountId=?,phone=COALESCE(NULLIF(phone,''),?),application=COALESCE(NULLIF(application,''),?) WHERE id=?", [accountId, visit.contactPhone, visit.purpose, lead.id]), insert(db, 'field_visits', visit));
  if (eco) return [...writes,ecoReceiptWrite(db,visit,eco,stamp)];
  if (plan) {
    writes.push(...visitAppointment(db,visit,stamp));
    if (request.file) writes.push(...attachmentWrites(db,actor,'visit',visit.id,request.file).writes);
    return writes;
  }
  const lines = [];
  for (const line of request.lines) {
    if (!line || typeof line !== 'object') fail(422, '신청 품목을 확인해 주세요.');
    const code = field(line, 'code', '품목 코드', 40, true);
    const item = await statement(db, 'SELECT id FROM catalog_items WHERE codeKey=?', [keyFor(code)]).first();
    if (!item) fail(422, '등록된 용기 품목 코드를 확인해 주세요.');
    if (line.itemId != null && item.id!==line.itemId) fail(409,'품목 코드가 변경되었습니다. 다시 선택해 주세요.');
    lines.push({
      itemId: item.id,
      modelItemId: line.modelItemId,
      bundle: line.bundle,
      quantity: line.quantity
    });
  }
  writes.push(...(await sampleLines(db, visit, {
    delivery: '택배',
    address: request.address,
    plannedOn: visit.due,
    reviewOn: dayOffset(visit.due, 7),
    lines
  }, true)));
  return writes;
}
async function fieldQuoteWrites(db, user, visit, values) {
  const rows = await statement(db, "SELECT * FROM field_samples WHERE visitId=? AND status='채택'", [visit.id]).run();
  const samples = new Map(rows.results.map(s => [s.id, s]));
  if (!Array.isArray(values.lines) || !values.lines.length || values.lines.length > 20) fail(422, '견적에 넣을 채택 파트를 1~20개 선택해 주세요.');
  const confirmed = (await statement(db,"SELECT * FROM pack_design_events WHERE visitId=? AND stage='고객 확정' ORDER BY rowid",[visit.id]).run()).results;
  const items = [];
  const seen = new Set();
  const fits = new Map();
  for (const line of values.lines) {
    const sample = samples.get(line?.sampleId);
    if (!sample || seen.has(sample.id)) fail(422, '이 상담에서 채택한 파트를 중복 없이 선택해 주세요.');
    seen.add(sample.id);
    const spec = JSON.parse(sample.specJson);
    const group = field(line, 'bundle', '견적 조합', 80) || sample.bundle;
    if (fits.has(group) && fits.get(group) !== spec.fitGroup) fail(422, '한 조합에는 호환 그룹이 같은 파트를 선택해 주세요.');
    fits.set(group, spec.fitGroup);
    const boxes = integer(line, 'boxes', '견적 박스 수', 1, 1000000);
    const design = confirmed.findLast(e=>e.sampleId===sample.id);
    items.push({
      ...(design ? {designRevision:design.revision, designRequest:design.requestId, designApproval:design.documentRef} : {}),
      sampleId: sample.id,
      catalogId: sample.itemId,
      code: spec.code,
      name: spec.name,
      unit: '개',
      bundle: group,
      boxQty: spec.boxQty,
      quantity: boxes * spec.boxQty,
      unitPrice: integer(line, 'unitPrice', '낱개 단가', 0, 100000000)
    });
  }
  const taxRate = integer(values, 'taxRate', '부가세율', 0, 100);
  const amounts = quoteAmounts(items, taxRate);
  if (amounts.total < 1 || amounts.total > 99999999 * 10000) fail(422, '견적 총액이 거래 금액 범위를 벗어났습니다.');
  const title = field(values, 'title', '견적명', 80, true);
  const validUntil = calendarDate(values, 'validUntil', '견적 유효일', true);
  const recipient = visit.quoteId && values.recipient === 'saved' ? {} : await quoteRecipientSnapshot(db, visit.accountId, values);
  const fields = {
    ...recipient,
    title,
    validUntil,
    taxRate,
    ...amounts,
    itemsJson: JSON.stringify(items),
    note: field(values, 'note', '견적 조건', 1000)
  };
  if (visit.quoteId) {
    const old = await findQuote(db, visit.quoteId);
    if (!['초안', '반려'].includes(old.status)) fail(409, '초안 또는 반려된 견적만 수정할 수 있습니다.');
    requireVersion(old, values.quoteVersion);
    const resubmission=await resubmitQuote(db,user,old,fields,values);
    const appointment=values.resubmit && await pendingProcessTask(db,visit,'quote');
    if (appointment) {
      resubmission.push(...await syncQuickVisit(db,user,visit,{complete:true,processRef:appointment.processRef,reason:'견적 재승인 요청'},appointment),
        statement(db,"UPDATE field_visits SET nextAction='',due='' WHERE id=? AND nextAction=? AND due=?",[visit.id,appointment.title,appointment.due]));
    }
    fields.status ||= '초안';
    const keys = Object.keys(fields);
    return [statement(db, `UPDATE quotes SET ${keys.map(k => k + '=?').join(',')},
      version=CASE WHEN version=? THEN version+1 END WHERE id=?`, [...Object.values(fields), old.version, old.id]), statement(db, "UPDATE deals SET amount=?, close=?, version=version+1 WHERE id=?", [Math.max(1, Math.round(amounts.total / 10000)), validUntil, visit.dealId]), quoteEvent(db, user, old.id, '초안 수정', revisionSummary(old,fields)), ...resubmission];
  }
  const stamp = time(),
    dealId = idFor('D'),
    quoteId = idFor('Q');
  return [insert(db, 'deals', {
    id: dealId,
    accountId: visit.accountId,
    owner: visit.owner,
    name: visit.purpose,
    stage: '제안',
    amount: Math.max(1, Math.round(amounts.total / 10000)),
    close: validUntil,
    next: '초도 발주 확인',
    outcome: '',
    createdAt: stamp
  }), insert(db, 'quotes', {
    ...fields,
    id: quoteId,
    dealId,
    owner: visit.owner,
    status: '초안',
    createdAt: stamp
  }), quoteEvent(db, user, quoteId, '초안 생성', '채택 샘플에서 생성'), ...(visit.leadId ? [statement(db, "UPDATE leads SET accountId=?,dealId=?,status='전환 완료',version=version+1 WHERE id=?", [visit.accountId, dealId, visit.leadId])] : []), statement(db, 'UPDATE field_visits SET dealId=?,quoteId=? WHERE id=?', [dealId, quoteId, visit.id])];
}
async function firstOrderWrites(db, user, visit, values, accepted=null) {
  if (!visit.quoteId) fail(409, '승인된 견적이 필요합니다.');
  const quote = accepted || await findQuote(db, visit.quoteId);
  await requireCurrentQuote(db,quote);
  if (quote.status !== '승인') fail(409, '승인된 견적에서 초도 발주를 등록해 주세요.');
  if (!quote.acceptedOn || quote.acceptedOn > quote.validUntil) fail(409, '견적 유효기간 내의 고객 수락일을 먼저 기록해 주세요.');
  if (values.quoteId !== quote.id) fail(409, '현재 견적을 다시 확인해 주세요.');
  const quoted = new Map(JSON.parse(quote.itemsJson).map(row => [row.sampleId, row]));
  if (!Array.isArray(values.lines) || !values.lines.length || values.lines.length > quoted.size) fail(422, '발주할 견적 품목을 선택해 주세요.');
  const items = values.lines.map(line => {
    const source = quoted.get(line?.sampleId);
    if (!source) fail(422, '같은 견적의 품목을 중복 없이 선택해 주세요.');
    if (line.unitPrice!=null && Number(line.unitPrice)!==source.unitPrice) fail(422,'단가 변경은 변경 견적 승인이 필요합니다.');
    quoted.delete(line.sampleId);
    const boxes = integer(line, 'boxes', '발주 박스 수', 1, 1000000);
    return {
      ...source,
      quantity: boxes * source.boxQty
    };
  });
  const orderedOn = calendarDate(values, 'orderedOn', '발주일', true),
    deliveryOn = calendarDate(values, 'deliveryOn', '납품 요청일', true);
  if (orderedOn < quote.acceptedOn || orderedOn < visit.visitedOn || orderedOn > time().slice(0, 10) || deliveryOn < orderedOn) fail(422, '발주 접수일은 고객 수락일 이후부터 오늘까지이며 납품 요청일보다 늦을 수 없습니다.');
  const reference = field(values, 'reference', '발주 근거', 250, true),
    amounts = quoteAmounts(items, quote.taxRate);
  if (amounts.total < 1 || amounts.total > 99999999 * 10000) fail(422, '발주 총액을 확인해 주세요.');
  const diff=compareFirstOrder({...quote,items:JSON.parse(quote.itemsJson)},items,amounts.total,await orderPolicy(db));
  if (diff.requiresReview) fail(422,'변동률 또는 최소 수량 기준을 벗어났습니다. 변경 견적으로 재승인을 요청해 주세요.');
  const order = {
    varianceType:diff.changed?choice(values,'varianceType','발주 차이 처리',orderVarianceTypes):'',
    varianceNote:diff.changed?field(values,'varianceNote','차이 사유',300,true):'',
    id: idFor('PO'),
    visitId: visit.id,
    quoteId: quote.id,
    owner: user.id,
    orderedOn,
    deliveryOn,
    reference,
    itemsJson: JSON.stringify(items),
    ...amounts
  };
  return [insert(db, 'field_orders', order),quoteEvent(db,user,quote.id,'발주 확정',[reference,order.total+'원',order.varianceType,order.varianceNote].filter(Boolean).join(' · ')), ...(values.file ? attachmentWrites(db,user,'order',order.id,values.file).writes : []), statement(db, "UPDATE deals SET stage='수주', amount=?, closedAt=?, outcome=?, next=?, version=version+1 WHERE id=?", [Math.max(1, Math.round(order.total / 10000)), orderedOn + 'T' + time().slice(11), reference, '초도 납품 확인', visit.dealId]), logEntry(db, user, {
    id: visit.dealId,
    accountId: visit.accountId
  }, 'deal', '초도 발주', reference, time())];
}
async function samplePlanWrites(db,user,visit,plan,values) {
  if (!plan || plan.plannedAt) fail(409,'모델 선정 또는 전달 계획이 필요한 신청을 확인해 주세요.');
  const stamp = time(), writes = [];
  const planningTitle='확정 샘플 전달 계획 등록';
  const appointment=await statement(db,"SELECT * FROM followups WHERE visitId=? AND visitPlan=1 AND status='대기'",[visit.id]).first();
  if (values.action==='confirm-model') {
    const confirmed = await webPartSelection(db,values.lines,true);
    const due = calendarDate(values,'due','샘플 준비 기한',true);
    const nextAction = planningTitle;
    let contactId = field(values,'contactId','상담 기록',35);
    if (contactId) {
      const existing = await statement(db,'SELECT id FROM pack_contacts WHERE id=? AND visitId=? AND orderId IS NULL',[contactId,visit.id]).first();
      if (!existing) fail(422,'해당 신청의 고객 상담 기록을 선택해 주세요.');
    } else {
      const note = field(values,'note','상담 결과',1000,true);
      const channel = choice(values,'channel','상담 경로',['전화 상담','현장 방문','이메일']);
      const occurredOn = calendarDate(values,'occurredOn','상담일',true);
      if (occurredOn<visit.visitedOn || occurredOn>stamp.slice(0,10)) fail(422,'접수일부터 오늘까지의 상담일을 입력해 주세요.');
      contactId = idFor('VC');
      writes.push(insert(db,'pack_contacts',{id:contactId,visitId:visit.id,actor:user.id,channel,occurredOn,note,orderId:null,nextAction,due,createdAt:stamp}));
    }
    if (due<stamp.slice(0,10)) fail(422,'샘플 준비 기한은 오늘 이후로 선택해 주세요.');
    const updated = {...plan,confirmed,confirmedAt:stamp,confirmedBy:user.id,contactId};
    const selectingModel=[planningTitle,'요청 모델 등록 여부 확인 및 고객 상담','맞춤 개발 사양 상담',
      '고객 상담 후 나머지 파트 선정','고객 상담 후 샘플 모델 선정','파트 확정'];
    if (appointment && (!selectingModel.includes(appointment.title) || appointment.owner!==visit.owner)) {
      writes.push(statement(db,'UPDATE field_visits SET samplePlanJson=? WHERE id=?',[JSON.stringify(updated),visit.id]));
    } else {
      writes.push(...await syncQuickVisit(db,user,visit,{nextAction,due},appointment),
        statement(db,'UPDATE field_visits SET samplePlanJson=?,nextAction=?,due=? WHERE id=?',[JSON.stringify(updated),nextAction,due,visit.id]));
    }
    writes.push(logEntry(db,user,{id:visit.accountId},'account',plan.confirmed?'샘플 모델 변경':'샘플 모델 확정',
        confirmed.map(p=>p.code+' × '+p.quantity+'개').join(' · '),stamp));
  } else {
    if (!plan.confirmed) fail(409,'먼저 고객 상담 후 샘플 모델을 확정해 주세요.');
    // Use only the approved items, and recheck the catalog in case it changed.
    const lines = await webPartSelection(db,plan.confirmed,true);
    if (lines.some((line,index)=>{
      const saved = plan.confirmed[index];
      // Pre-catalog confirmations have a free-text model, but stable part IDs.
      return Object.keys(line).some(key=>{
        if (!saved.modelItemId && ['modelItemId','modelCode','model'].includes(key)) return false;
        return line[key]!==saved[key];
      });
    })) {
      fail(409,'품목 정보가 변경되었습니다. 모델을 다시 확정해 주세요.');
    }
    const delivery = choice(values,'delivery','전달 방법',['택배','방문 예정']);
    const plannedOn = calendarDate(values,'plannedOn','전달 예정일',true);
    if (plannedOn<stamp.slice(0,10)) fail(422,'전달 예정일은 오늘 이후로 선택해 주세요.');
    writes.push(...await sampleLines(db,visit,{...values,lines}));
    const savedPlan=JSON.stringify({...plan,plannedAt:stamp});
    if (appointment && (appointment.title!==planningTitle || appointment.owner!==visit.owner)) {
      // A call made between confirmation and planning can replace the plan
      // reminder with a shipment appointment or an unrelated customer promise.
      writes.push(statement(db,'UPDATE field_visits SET samplePlanJson=? WHERE id=?',[savedPlan,visit.id]));
    } else {
      if (appointment) writes.push(...await syncQuickVisit(db,user,visit,{complete:true,processRef:'plan|'+visit.id,reason:'샘플 전달 계획 등록'},appointment));
      writes.push(statement(db,'UPDATE field_visits SET samplePlanJson=?,nextAction=?,due=? WHERE id=?',
        [savedPlan,delivery==='택배'?'샘플 발송 확인':'샘플 방문 전달 확인',plannedOn,visit.id]));
    }
  }
  return writes;
}

// Complete the matching appointment in the same transaction as the last part.
// Use the version we matched, including when a different editor changes the task.
async function sampleAppointmentWrites(db,user,visit,handledIds,{deferUntil='',onsite=''}={}) {
  const task=await statement(db,"SELECT * FROM followups WHERE visitId=? AND visitPlan=1 AND status='대기'",[visit.id]).first();
  if (!task) return [];
  const {targets,ref,samples}=await appointmentContext(db,task,visit);
  let processRef=ref;
  if (onsite && !ref) {
    const line={id:'onsite',visitId:visit.id,status:'전달 대기',delivery:'현장 전달',plannedOn:onsite};
    if (!sampleAppointmentTargets(visit,task,[...samples,line]).some(s=>s.id===line.id)) return [];
    processRef='deliver|'+visit.id;
  } else if (!targets.some(s=>handledIds.includes(s.id))) return [];
  const remaining=targets.filter(s=>!handledIds.includes(s.id)).map(sampleMilestoneDue);
  if (deferUntil) remaining.push(deferUntil);
  const due=remaining.sort()[0];
  const writes=await syncQuickVisit(db,user,visit,{processRef,complete:!due,due:due||task.due,sampleResult:true,
    reason:deferUntil?'샘플 평가 보류':due?'남은 샘플 일정':'샘플 처리 완료'},task);
  if (due && due!==task.due) writes.push(statement(db,'UPDATE field_visits SET due=? WHERE id=? AND due=? AND nextAction=?',
    [due,visit.id,task.due,task.title]));
  return writes;
}

async function fieldChange(db, user, values) {
  const visit = await statement(db, 'SELECT * FROM field_visits WHERE id=?', [field(values, 'id', '상담', 35, true)]).first();
  if (!visit) fail(404, '방문 상담을 찾을 수 없습니다.');
  if (['design','reorder','cadence','disposition','visit-edit','contact','delivery-confirm'].includes(values.action)) return packLifecycleChange(db,user,visit,values);
  checkEditor(user, visit);
  if (visit.disposition !== '진행') fail(409,'상담을 재개한 후 진행해 주세요.');
  if (['quote','order'].includes(values.action)) await requirePackReady(db,visit);
  requireVersion(visit, values.version);
  const eco=await statement(db,'SELECT * FROM eco_sample_requests WHERE visitId=?',[visit.id]).first();
  if (!(eco && ['eco-ship','eco-notify','deliver'].includes(values.action)) && await statement(db,'SELECT id FROM field_orders WHERE visitId=?',[visit.id]).first()) fail(409,'이미 초도 발주가 등록되었습니다.');
  if (['eco-review','eco-ship','eco-notify'].includes(values.action)) {
    if (!eco) fail(404,'에코두레 신청을 찾을 수 없습니다.');
    return ecoChange(db,user,visit,eco,values);
  }
  if (eco?.status==='접수' && ['samples','quote','order'].includes(values.action)) fail(409,'신청 품목을 먼저 검토해 주세요.');
  const plan = visit.samplePlanJson && JSON.parse(visit.samplePlanJson);
  if (plan && !plan.plannedAt && ['samples','quote','order'].includes(values.action)) fail(409,'먼저 모델을 확정하고 확정 샘플 전달 계획을 등록해 주세요.');
  const writes = [visitGuard(db, visit)];
  if (['confirm-model','plan-samples'].includes(values.action)) {
    writes.push(...await samplePlanWrites(db,user,visit,plan,values));
  } else if (values.action === 'revise') {
    const old = await findQuote(db, visit.quoteId);
    const copy=await revisionWrites(db,user,old,visit,field(values,'changeReason','변경 사유',1000)||'조건 재협의',
      field(values,'requestedBy','요청자',100)||old.customerContact);
    writes.push(...copy.writes);
  } else if (values.action === 'accept') {
    const quote = await findQuote(db, visit.quoteId);
    if (values.quoteId !== quote.id || quote.status !== '승인' || quote.acceptedOn) fail(409, '현재 승인 견적의 수락 상태를 다시 확인해 주세요.');
    const delivered=await latestDelivery(db,quote.id);
    if (!delivered) fail(409,'고객에게 전달한 견적만 수락할 수 있습니다.');
    const approval = await statement(db, "SELECT MAX(date) AS stamp FROM quote_events WHERE quoteId=? AND action='승인'", [quote.id]).first();
    const acceptedOn = calendarDate(values, 'acceptedOn', '고객 수락일', true);
    if (acceptedOn < delivered.updatedAt.slice(0,10) || acceptedOn < (approval.stamp || quote.createdAt).slice(0,10) || acceptedOn > quote.validUntil || acceptedOn > time().slice(0,10)) {
      fail(422, '고객 수락일은 견적 승인 이후, 유효기간 이내의 실제 날짜로 입력해 주세요.');
    }
    writes.push(statement(db, 'UPDATE quotes SET acceptedOn=?,version=CASE WHEN version=? THEN version+1 END WHERE id=?', [acceptedOn, quote.version, quote.id]),
      quoteEvent(db, user, quote.id, '고객 수락', acceptedOn), ...(values.file ? attachmentWrites(db,user,'quote',quote.id,values.file).writes : []));
  } else if (values.action==='receipt') {
    const quote=await findQuote(db,visit.quoteId);
    if (!quote.acceptedOn || quote.poReference || quote.id!==values.quoteId) fail(409,'수락한 견적과 발주서 수령 상태를 확인해 주세요.');
    const reference=field(values,'reference','발주번호',250,true);
    const deliveryOn=calendarDate(values,'deliveryOn','납품 요청일',true);
    if (deliveryOn<quote.acceptedOn) fail(422,'수락일 이후의 납품 요청일을 입력해 주세요.');
    writes.push(statement(db,'UPDATE quotes SET poReference=?,poDeliveryOn=?,poDue=?,version=CASE WHEN version=? THEN version+1 END WHERE id=?',
      [reference,deliveryOn,time().slice(0,10),quote.version,quote.id]),quoteEvent(db,user,quote.id,'발주서 수령',reference+' · '+deliveryOn),
      ...(values.file?attachmentWrites(db,user,'quote',quote.id,values.file).writes:[]));
  } else if (values.action === 'quote') {
    writes.push(...await fieldQuoteWrites(db, user, visit, values));
  } else if (values.action === 'order') {
    writes.push(...await firstOrderWrites(db, user, visit, values));
  } else {
    if (visit.quoteId) {
      const quote = await findQuote(db, visit.quoteId);
      if (!['초안', '반려'].includes(quote.status) && !(eco && values.action==='deliver')) fail(409, '견적 검토가 시작된 상담입니다.');
    }
    if (values.action === 'samples') {
      writes.push(...await sampleLines(db, visit, values));
      if (values.delivery==='현장 전달') writes.push(...await sampleAppointmentWrites(db,user,visit,['onsite'],{onsite:values.plannedOn}));
    } else if (values.action === 'next') {
      const nextAction = field(values, 'nextAction', '다음 행동', 140, true);
      const due = calendarDate(values, 'due', '기한', true);
      writes.push(...await syncQuickVisit(db,user,visit,{nextAction,due}),
        statement(db, 'UPDATE field_visits SET nextAction=?,due=? WHERE id=?', [nextAction,due,visit.id]));
    } else {
      const sample = await statement(db, 'SELECT * FROM field_samples WHERE visitId=? AND id=?', [visit.id, field(values, 'sampleId', '샘플', 35, true)]).first();
      if (!sample) fail(404, '샘플을 찾을 수 없습니다.');
      const ecoLine=eco && JSON.parse(eco.decisionsJson).some(d=>d.sampleId===sample.id);
      if (ecoLine && eco.channel==='board' && sample.status==='전달 대기' && values.action==='deliver') fail(409,'신청 검토 후 출고를 기록해 주세요.');
      if (values.action === 'deliver' && ['전달 대기','배송 중'].includes(sample.status)) {
        const date = calendarDate(values, 'deliveredOn', '실제 전달일', true);
        if (ecoLine && date < (eco.shippedOn || eco.appointmentAt.slice(0,10))) fail(422,'출고일 또는 방문 예약일을 확인해 주세요.');
        if (date > time().slice(0, 10)) fail(422, '실제 전달일을 확인해 주세요.');
        const reviewOn = calendarDate(values, 'reviewOn', '회신 예정일', true);
        if (reviewOn < date) fail(422, '회신 예정일은 실제 전달일 이후여야 합니다.');
        writes.push(statement(db, "UPDATE field_samples SET deliveredOn=?,reviewOn=?,status='평가 대기' WHERE id=?", [date, reviewOn, sample.id]));
      } else if (values.action === 'unavailable' && sample.status === '전달 대기') {
        const reason=field(values,'feedback','제공 불가 사유',500,true);
        writes.push(statement(db,"UPDATE field_samples SET status='제공 불가',feedback=?,reviewOn=? WHERE id=?",[reason,calendarDate(values,'reviewOn','대체품 확인일',true),sample.id]));
        if (ecoLine) {
          const decisions=JSON.parse(eco.decisionsJson).map(d=>d.sampleId===sample.id?{...d,reason}:d);
          const status=decisions.some(d=>d.sampleId && !d.reason)?eco.status:'제공 불가';
          writes.push(statement(db,'UPDATE eco_sample_requests SET decisionsJson=?,status=? WHERE visitId=?',[JSON.stringify(decisions),status,visit.id]));
          if(status==='제공 불가') writes.push(statement(db,"UPDATE field_visits SET nextAction='제공 불가 사유 안내',due=? WHERE id=?",[time().slice(0,10),visit.id]));
        }
      } else if (values.action === 'evaluate' && sample.deliveredOn) {
        const status = choice(values, 'status', '평가', sampleDecisions),
          feedback = field(values, 'feedback', '고객 의견', 500, status === '변경 요청');
        const reviewOn = calendarDate(values, 'reviewOn', '다음 확인일', ['변경 요청', '보류'].includes(status));
        const history = [...JSON.parse(sample.historyJson), {
          status,
          feedback,
          date: time(),
          actor: user.name
        }];
        writes.push(statement(db, 'UPDATE field_samples SET status=?,feedback=?,reviewOn=?,historyJson=? WHERE id=?', [status, feedback, reviewOn, JSON.stringify(history), sample.id]));
      } else fail(409, '현재 샘플 상태에서 처리할 수 없습니다.');
      if (['deliver','evaluate','unavailable'].includes(values.action)) {
        const deferUntil=values.action==='evaluate' && values.status==='보류' ? values.reviewOn : '';
        writes.push(...await sampleAppointmentWrites(db,user,visit,[sample.id],{deferUntil}));
      }
      if (ecoLine && ['deliver','unavailable'].includes(values.action)) {
        const ids=JSON.parse(eco.decisionsJson).filter(d=>d.sampleId).map(d=>d.sampleId);
        writes.push(statement(db,`UPDATE eco_sample_requests SET status=? WHERE visitId=?
          AND EXISTS (SELECT 1 FROM field_samples WHERE id IN (SELECT value FROM json_each(?)) AND deliveredOn<>'')
          AND NOT EXISTS (SELECT 1 FROM field_samples WHERE id IN (SELECT value FROM json_each(?)) AND status IN ('배송 중','전달 대기'))`,
          [eco.channel==='board'?'수령 완료':'방문 전달 완료',visit.id,JSON.stringify(ids),JSON.stringify(ids)]));
      }
    }
  }
  await db.batch(writes);
  return {
    id: visit.id
  };
}
async function fieldSalesApi(request, url, env) {
  if (url.pathname !== '/api/field-sales') return null;
  const {
    user
  } = await authenticatedActor(request, env);
  if (request.method !== 'POST') fail(405, 'POST 요청이 필요합니다.');
  const withFile = url.searchParams.get('withFile') === '1';
  const values = await readRequest(request, url.origin, true, withFile ? Math.ceil(attachmentMaxSize/3)*4 + maxBodyBytes : maxBodyBytes);
  if (withFile && !['order','reorder','design','accept','receipt'].includes(values.action)) fail(422,'파일 첨부 대상을 확인해 주세요.');
  try {
    const result = values.action === 'lead-visit' ? await startPackLeadVisit(env.DB,user,values) : values.action === 'part' ? await savePackPart(env.DB, user, values) : values.action === 'visit' ? await addFieldVisit(env.DB, user, values) : await fieldChange(env.DB, user, values);
    return json(result);
  } catch (error) {
    if (/NOT NULL constraint failed: (field_visits|catalog_items|quotes)\.version|UNIQUE constraint failed: field_(visits|orders)\./i.test(error.message)) fail(409, '다른 사용자가 먼저 저장했습니다. 최신 기록을 다시 열어 주세요.');
    throw error;
  }
}
