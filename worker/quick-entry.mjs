const quickTemplateColumns = 'id,name,stage,channel,part,sortOrder,body,nextAction,days,guide,active,version';

async function quickSnapshot(db, user) {
  const [templates, entries] = await db.batch([
    statement(db, `SELECT ${quickTemplateColumns} FROM quick_templates
      WHERE active=1 OR ?=1 ORDER BY sortOrder,nameKey`, [Number(teamEditor(user))]),
    db.prepare(`SELECT id,targetKind,targetId,templateId,templateName,guide,sampleId,followupId,nextAction,due,independent,sourceTaskId,taskAction,stageChange,
      (SELECT reason FROM followup_history h WHERE h.followupId=COALESCE(q.followupId,q.sourceTaskId)
        AND h.dueBefore<>h.dueAfter ORDER BY h.version DESC LIMIT 1) AS dueReason
      FROM quick_entries q ORDER BY q.rowid DESC`),
  ]);
  return { quickTemplates: templates.results, quickEntries: entries.results };
}

async function saveQuickTemplate(db, user, values) {
  requireAdmin(user);
  const name = field(values, 'name', '버튼 이름', 14, true);
  const body = field(values, 'body', '기본 상담 문구', 250, true);
  if (/[{}]/.test(body.replace(/\{(담당자|품목명|고객사)\}/g, ''))) fail(422, '자동 입력할 이름은 문구 위의 버튼으로 선택해 주세요.');
  const fields = {
    name, nameKey: keyFor(name), body,
    stage: choice(values, 'stage', '노출 단계', quickStages),
    part: choice(values, 'part', '관련 파트', ['', ...partKinds]),
    channel: choice(values, 'channel', '접촉 경로', quickChannels),
    sortOrder: integer(values, 'sortOrder', '표시 순서', 1, 999),
    nextAction: field(values, 'nextAction', '다음 행동', 80),
    days: choice(values, 'days', '추천 연락일', quickDays),
    guide: choice(values, 'guide', '연결 업무', quickGuides),
    active: integer(values, 'active', '사용 상태', 0, 1),
  };
  if (fields.stage === '신규 리드' && quickNeedsSample(fields)) fail(422, '신규 리드는 샘플을 지정할 수 없습니다.');
  const id = field(values, 'id', '항목', 36) || idFor('QT');
  const old = await statement(db, 'SELECT * FROM quick_templates WHERE id=?', [id]).first();
  if (values.id && !old) fail(404, '빠른 입력 항목을 찾을 수 없습니다.');
  if (old) requireVersion(old, values.version);
  const history = old ? JSON.parse(old.historyJson) : [];
  if (old && !history.length) {
    const { historyJson, ...initial } = old;
    history.push({ ...initial, actor:'기본 제공', date:'' });
  }
  history.push({ ...fields, actor:user.name, date:time(), version:(old?.version || 0) + 1 });
  const row = { ...fields, historyJson:JSON.stringify(history) };
  const write = old
    ? statement(db, `UPDATE quick_templates SET ${Object.keys(row).map(k=>k+'=?').join(',')},version=version+1
        WHERE id=? AND version=?`, [...Object.values(row), id, old.version])
    : insert(db, 'quick_templates', { id, ...row });
  try {
    const [saved] = await db.batch([write, adminEvent(db, user, old ? '빠른 입력 변경' : '빠른 입력 등록',
      name + (fields.active ? ' · 사용 중' : ' · 사용 중지'), 1)]);
    if (saved.meta.changes !== 1) fail(409, '다른 사용자가 변경한 항목입니다. 새로고침해 주세요.');
  } catch (error) {
    if (/UNIQUE constraint failed: quick_templates.nameKey/i.test(error.message)) fail(409, '같은 버튼 이름이 이미 있습니다.');
    throw error;
  }
  return { id };
}

async function quickTarget(db, user, kind, id) {
  if (kind !== 'visit') {
    const row = await record(db, kind, id);
    checkEditor(user, row);
    if (kind === 'deal' && await statement(db,'SELECT id FROM field_visits WHERE dealId=? UNION ALL SELECT id FROM pack_reorders WHERE dealId=?',[id,id]).first()) {
      fail(409, '연결된 용기 상담을 선택해 주세요.');
    }
    if (kind === 'lead' && (row.dealId || await statement(db, 'SELECT id FROM field_visits WHERE leadId=?', [id]).first())) {
      fail(409, '연결된 상담 또는 고객사를 선택해 주세요.');
    }
    return { row, samples:[], ordered:false };
  }
  const row = await statement(db, 'SELECT * FROM field_visits WHERE id=?', [id]).first();
  if (!row) fail(404, '방문 상담을 찾을 수 없습니다.');
  checkEditor(user, row);
  if (row.disposition !== '진행') fail(409, '진행 중인 상담을 선택해 주세요.');
  const [parts, orders] = await db.batch([
    statement(db, 'SELECT id,visitId,specJson,status,deliveredOn,delivery,plannedOn,reviewOn FROM field_samples WHERE visitId=?', [id]),
    statement(db, 'SELECT id FROM field_orders WHERE visitId=?', [id]),
  ]);
  return { row, samples:parts.results.map(s=>({...s, spec:JSON.parse(s.specJson)})), ordered:orders.results.length > 0 };
}

async function quickTaskWrites(db, user, kind, row, ordered, samples, values, note, stamp) {
  const tasks = (await statement(db,`SELECT f.*,
    (SELECT MAX(q.independent) FROM quick_entries q WHERE q.followupId=f.id) AS independent,
    r.visitId AS reorderVisitId FROM followups f
    LEFT JOIN pack_reorders r ON f.targetKind='deal' AND r.dealId=f.targetId
    WHERE f.status='대기' AND (f.targetId=? OR f.targetId=? OR f.visitId=? OR r.visitId=?)
    ORDER BY f.due,f.createdAt,f.id`,[kind==='visit'?row.accountId:row.id,kind==='visit'?row.dealId||null:null,
      kind==='visit'?row.id:null,kind==='visit'?row.id:null]).run()).results
    .filter(t=>matchesQuickTarget(kind,row,t,t.visitId||t.reorderVisitId));
  // Older quick-entry forms sent no task reference for a visit-only date.
  if (kind==='visit' && values.schedule && !values.taskId && values.plan===undefined && tasks.length===1 && tasks[0].visitPlan) {
    values={...values,taskId:tasks[0].id,taskVersion:tasks[0].version};
  }
  const mode=!values.schedule?'keep':values.plan===undefined ? (values.taskId?'change':'create') :
    choice(values,'plan','후속 업무 처리',['create','change','complete','finish','extra']);
  const previous=tasks.find(t=>t.id===(mode==='keep'?values.contextTaskId:values.taskId));
  const completing=mode==='complete'||mode==='finish';
  const editing=mode==='keep'||mode==='change'||completing;
  // A visit can have independent work pending without an active customer appointment.
  const alreadyScheduled=kind==='visit' ? tasks.some(t=>t.visitPlan) : tasks.length>0;
  if ((editing&&!previous)||(!editing&&values.taskId)||(mode==='create'&&alreadyScheduled)) {
    fail(409,'연결된 업무가 변경되었습니다. 새로고침해 주세요.');
  }
  if (previous) {
    checkEditor(user,previous);
    requireVersion(previous,values.taskVersion);
  }
  const linked=previous?.visitPlan && await appointmentContext(db,previous,row);
  if (completing) requireProcessResult(linked?.ref || await linkedDraftRequest(db,previous));
  if(mode==='keep') {
    // Fail the whole batch if the task was reassigned or completed after the lookup.
    const guard=statement(db,`UPDATE followups SET version=CASE
      WHEN version=? AND owner=? AND status='대기' THEN version END WHERE id=?`,
      [previous.version,previous.owner,previous.id]);
    return {mode,sourceTaskId:previous.id,title:previous.title,due:previous.due,writes:[guard]};
  }
  const {title,due}=mode==='complete'?previous:followupFields(values,kind==='visit');
  if (mode!=='complete' && due < stamp.slice(0,10)) fail(422,'다음 연락일은 오늘 이후로 지정해 주세요.');
  let existingDate=previous?.due || (ordered ? row.reorderDue : row.followUp || row.due);
  if (kind==='visit' && mode==='create' && (!ordered || existingDate===row.due)) {
    const completed=await statement(db,`SELECT 1 FROM followups WHERE visitId=? AND visitPlan=1 AND status='완료'
      AND title=? AND due=?`,[row.id,row.nextAction,row.due]).first();
    existingDate=remainingVisitPlan(row,samples,Boolean(completed)).due;
  }
  if ((completing || mode!=='extra' && (existingDate && existingDate!==due || previous && previous.title!==title))
      && values.confirmChange!==true) fail(422,'기존 업무 또는 연락 일정의 변경을 확인해 주세요.');
  const writes=[];
  // Independent work never replaces the primary lead/visit appointment.
  const independent=Number(mode==='extra'||Boolean(previous?.independent)||(kind==='visit' && previous && !previous.visitPlan)||
    (kind==='lead' && previous && !previous.originKey));
  const id=mode==='change'||mode==='complete'?previous.id:idFor('W');
  if (completing) {
    writes.push(followupHistoryEntry(db,user,stamp,'id=? AND version=?',[previous.id,previous.version],{status:'완료'}),
      statement(db,`UPDATE followups SET status='완료',completedAt=?,
        version=CASE WHEN version=? AND status='대기' THEN version+1 END WHERE id=?`,[stamp,previous.version,previous.id]),
      logEntry(db,user,{id:previous.targetId,accountId:previous.accountId},previous.targetKind,'후속 업무',previous.title+' · 완료',stamp));
  }
  if (mode==='complete') {
    if(kind==='deal' && !independent && row.next===title) writes.push(statement(db,
      "UPDATE deals SET next='' WHERE id=? AND next=?",[row.id,title]));
    return {id,title,due,writes,independent,mode,sourceTaskId:previous.id};
  }
  const defaultOwner=mode==='change'?previous.owner:row.owner;
  const owner=await ownerFor(db,user,values.taskOwner??defaultOwner);
  if (owner!==defaultOwner && (mode==='change'?previous.originKey:kind==='lead'&&!independent)) {
    fail(422,'연결된 리드의 담당자를 먼저 변경해 주세요.');
  }
  let processRef='';
  if(kind==='visit' && !independent) {
    checkAppointmentOwner(row,owner);
    processRef=linked?.ref || appointmentRef(row,{visitId:row.id,visitPlan:1,status:'대기',owner,title,due},samples,values.sampleId);
  }
  if (mode==='change') {
    const reason=field(values,'reason','기한 변경 사유',200);
    writes.push(followupHistoryEntry(db,user,stamp,'id=? AND version=?',[id,previous.version],{due,reason,owner}),
      statement(db, `UPDATE followups SET title=?,due=?,owner=?,processRef=?,
        note=CASE WHEN note='' OR note=(SELECT a.text FROM activities a JOIN quick_entries q ON q.id=a.id
          WHERE q.followupId=followups.id ORDER BY q.rowid DESC LIMIT 1) THEN ? ELSE note END,
        version=CASE WHEN version=? AND status='대기' THEN version+1 END WHERE id=?`,
        [title,due,owner,processRef||previous.processRef||'',note,previous.version,id]));
    if (linked && previous.due!==due) writes.push(...appointmentDateWrites(db,row,linked.targets,due));
    if (previous.title!==title || previous.due!==due || previous.owner!==owner) {
      writes.push(logEntry(db,user,{id:previous.targetId,accountId:previous.accountId},previous.targetKind,'업무 변경',
        previous.title+' ('+previous.due+') → '+title+' ('+due+')'+(previous.owner!==owner?' · 담당자 변경':'')+(reason?' · '+reason:''),stamp));
    }
  } else {
    const targetKind=kind==='visit'?(row.leadId?'lead':'account'):kind;
    const targetId=kind==='visit'?row.leadId||row.accountId:row.id;
    const item={id,targetKind,targetId,title,due,note,owner,status:'대기',createdAt:stamp,
      accountId:targetKind==='account'?targetId:row.accountId||null};
    if(kind==='visit') Object.assign(item,{visitId:row.id,visitPlan:independent?0:1,processRef});
    if(kind==='lead'&&!independent)item.originKey='quick:'+id;
    writes.push(insertPendingTask(db,item));
  }
  // Respect manual sales plans and independent tasks. A completed task is no longer a plan.
  if (kind==='deal' && !independent && row.next!==title) {
    writes.push(statement(db,`UPDATE deals SET next=? WHERE id=? AND
      (next='' OR next=? OR (NOT EXISTS (SELECT 1 FROM followups WHERE targetId=? AND status='대기' AND title=deals.next)
      AND EXISTS (SELECT 1 FROM followups WHERE targetId=? AND status='완료' AND title=deals.next)))`,
      [title,row.id,previous?.title||'',row.id,row.id]));
  }
  if (!independent && kind==='lead') writes.push(statement(db,'UPDATE leads SET followUp=? WHERE id=?',[due,row.id]));
  if (!independent && kind==='visit') {
    writes.push(statement(db,'UPDATE field_visits SET nextAction=?,due=? WHERE id=?',[title,due,row.id]));
    if(ordered) writes.push(statement(db,'UPDATE field_visits SET reorderDue=? WHERE id=?',[due,row.id]));
  }
  return {id,title,due,writes,independent,mode,sourceTaskId:previous?.id||null};
}

async function saveQuickEntry(db, user, values) {
  const id = field(values, 'requestId', '저장 번호', 34, true);
  if (!/^E-[A-F0-9]{32}$/.test(id)) fail(422, '상담 저장 번호가 올바르지 않습니다.');
  const requestHash = await digest(JSON.stringify(values));
  const retry = async () => {
    const existing = await statement(db,'SELECT actor,requestHash,followupId FROM quick_entries WHERE id=?',[id]).first();
    if (!existing) return null;
    if (existing.actor !== user.id || existing.requestHash !== requestHash) fail(409, '이미 사용된 저장 번호입니다. 상담 내역을 확인해 주세요.');
    return {id, followupId:existing.followupId};
  };
  const saved = await retry();
  if (saved) return saved;
  const kind = choice(values,'kind','상담 대상',['lead','account','visit','deal']);
  const targetId = field(values,'targetId','상담 대상',35,true);
  const {row,samples,ordered} = await quickTarget(db,user,kind,targetId);
  const stamp = time();
  const channel = choice(values,'channel','기록 유형',quickChannelsForEntry);
  const occurredAt=activityTime(values,stamp,kind==='visit'?row.visitedOn:'');
  const note = field(values,'note','상담 내용',1000,true);
  const replyDeliveryId=field(values,'replyDeliveryId','회신 대상 발송',48);
  if(replyDeliveryId){
    const delivery=await statement(db,`SELECT d.updatedAt,q.id AS quoteId,q.dealId FROM quote_deliveries d
      JOIN quotes q ON d.quoteId=q.id WHERE d.id=? AND d.status IN ('accepted','simulated')
      UNION ALL SELECT e.date,q.id,q.dealId FROM quote_events e JOIN quotes q ON q.id=e.quoteId
      WHERE e.id=? AND e.action='고객 전달'`,[replyDeliveryId,replyDeliveryId]).first();
    if (delivery) {
      const current=await findQuote(db,delivery.quoteId);
      await requireCurrentQuote(db,current);
      if (current.acceptedOn || (await latestDelivery(db,current.id))?.id!==replyDeliveryId)
        fail(409,'최신 전달 기록에서 회신을 등록해 주세요.');
    }
    if (!delivery || channel==='메모' || !['visit','deal'].includes(kind) ||
        (kind==='visit'?row.quoteId!==delivery.quoteId:row.id!==delivery.dealId) ||
        occurredAt.slice(0,16)<delivery.updatedAt.slice(0,16)) {
      fail(422,'같은 거래의 발송 견적과 발송 이후 회신 시각을 확인해 주세요.');
    }
  }
  const templateId = field(values,'templateId','빠른 입력 항목',36);
  const sampleId = field(values,'sampleId','샘플',35);
  const sample = samples.find(s=>s.id===sampleId);
  if (sampleId && !sample) fail(422,'같은 상담의 샘플을 선택해 주세요.');
  let template;
  if (templateId) {
    template = await statement(db,`SELECT ${quickTemplateColumns} FROM quick_templates WHERE id=?`,[templateId]).first();
    if (!template || channel === '메모' || !quickEligible(template,quickStage(kind,row,ordered,samples),channel)) {
      fail(409, '현재 사용할 수 없는 항목입니다. 새로고침해 주세요.');
    }
    requireVersion(template, values.templateVersion);
    if (quickNeedsSample(template) && !sample || sample && !quickSampleMatches(template,sample)) fail(422,'해당 항목에 맞는 샘플을 선택해 주세요.');
  }
  let transition;
  if (values.stage !== undefined || values.outcome !== undefined) {
    if (kind !== 'deal' || channel === '메모') fail(422,'일반 거래 상담에서만 단계를 변경할 수 있습니다.');
    const stage = choice(values,'stage','거래 단계',dealStages);
    if (stage !== row.stage) {
      await checkDealWin(db,row,stage);
      const outcome = stage==='실주' ? values.outcome
        : stage==='수주' ? field(values,'outcome','종료 메모',1000) || row.outcome : row.outcome;
      transition = fieldsFor('deal',{...row,stage,outcome},row,stamp);
    }
  }
  if (values.schedule != null && typeof values.schedule !== 'boolean') fail(422,'후속 업무 등록 여부를 확인해 주세요.');
  if (channel === '메모' && values.schedule) fail(422,'메모는 연락 일정을 변경할 수 없습니다.');
  try {
    requireVersion(row,values.version);
    const task = values.schedule || values.contextTaskId ? await quickTaskWrites(db,user,kind,row,ordered,samples,values,note,stamp) : null;
    const accountId = kind === 'account' ? row.id : row.accountId;
    const writes = [kind === 'visit' ? visitGuard(db,row) :
      statement(db,`UPDATE ${entities[kind].table} SET version=CASE WHEN version=? THEN version+1 END WHERE id=?`,[row.version,row.id])];
    if (template) {
      // Abort the whole batch if the selected button changed after validation.
      writes.push(statement(db, 'UPDATE quick_templates SET version=CASE WHEN version=? AND active=1 THEN version END WHERE id=?',
        [template.version,template.id]));
    }
    if (transition) {
      writes.push(statement(db,'UPDATE deals SET stage=?,outcome=?,closedAt=?,wonAmount=NULL WHERE id=?',
        [transition.stage,transition.outcome,transition.closedAt,row.id]),
        logEntry(db,user,row,'deal','상태 변경',row.stage+' → '+transition.stage,stamp));
    }
    if (task) writes.push(...task.writes);
    if (kind === 'visit') {
      // Reorder reminders read the last customer action from pack_contacts.
      // Keep independent task details in quick_entries and followups only.
      const planned=task && !task.independent && !['complete','keep'].includes(task.mode);
      writes.push(insert(db, 'pack_contacts', {id:idFor('VC'),visitId:row.id,actor:user.id,occurredOn:occurredAt.slice(0,10),
        channel,note,nextAction:planned?task.title:'',due:planned?task.due:'',createdAt:stamp}));
    }
    writes.push(insert(db,'activities',{id,accountId,recordId:kind==='visit'?accountId:row.id,type:channel,text:note,owner:user.id,date:stamp,occurredAt,replyDeliveryId,
      replyResult:replyDeliveryId && (template?.name==='부재중'||templateId==='missed') ? missedReply : ''}),
      insert(db,'quick_entries',{id,actor:user.id,requestHash,targetKind:kind,targetId,templateId:templateId||null,
        sourceTaskId:task?.sourceTaskId||null,taskAction:task?.mode||'',stageChange:transition?row.stage+' → '+transition.stage:'',
        templateVersion:template?.version || null,templateName:template?.name || '',guide:template?.guide || '없음',
        sampleId:sampleId||null,followupId:task?.id || null,independent:task?.independent||0,nextAction:task?.title || '',due:task?.due || ''}));
    await db.batch(writes);
    return {id,followupId:task?.id || null};
  } catch (error) {
    const repeated = await retry();
    if (repeated) return repeated;
    if (/NOT NULL constraint failed: (accounts|leads|deals|field_visits|quick_templates|followups)\.version|UNIQUE constraint failed: followups.originKey/i.test(error.message)) {
      fail(409, '상담이나 일정이 먼저 변경됐습니다. 최신 내용을 확인해 주세요.');
    }
    throw error;
  }
}

// Every dated consultation has at most one current appointment. Other
// follow-ups retain their own titles, owners and deadlines.
// Resolve existing appointments lazily so backups predating processRef remain usable.
async function appointmentContext(db,task,visit=null) {
  if (!task?.visitPlan) return null;
  visit ||= await statement(db,'SELECT * FROM field_visits WHERE id=?',[task.visitId]).first();
  if (!visit || visit.id!==task.visitId) return null;
  const [parts,entries]=await db.batch([
    statement(db,'SELECT id,visitId,delivery,status,plannedOn,reviewOn,deliveredOn FROM field_samples WHERE visitId=?',[visit.id]),
    statement(db,"SELECT sampleId FROM quick_entries WHERE targetKind='visit' AND targetId=? AND followupId=? ORDER BY rowid DESC LIMIT 1",[visit.id,task.id])
  ]);
  const samples=parts.results, sampleId=entries.results[0]?.sampleId;
  const ref=appointmentRef(visit,task,samples,sampleId);
  return {visit,samples,sampleId,ref,targets:linkedSampleRows(ref,samples)};
}

async function pendingProcessTask(db,visit,phase) {
  const task=await statement(db,"SELECT * FROM followups WHERE visitId=? AND visitPlan=1 AND status='대기'",[visit.id]).first();
  if (!task) return null;
  const {ref}=await appointmentContext(db,task,visit);
  return ref===phase+'|'+visit.id ? {...task,processRef:ref} : null;
}

function appointmentDateWrites(db,visit,targets,due) {
  if (!due || !targets.length) return [];
  const delivery=targets[0].status==='전달 대기';
  if (targets.some(s=>due<(delivery ? visit.visitedOn : s.deliveredOn || visit.visitedOn))) {
    fail(422,'샘플 접수일 또는 실제 전달일 이후로 기한을 지정해 주세요.');
  }
  const dates=delivery ? 'plannedOn=?,reviewOn=MAX(reviewOn,?)' : 'reviewOn=?';
  return [statement(db,`UPDATE field_samples SET ${dates} WHERE visitId=? AND id IN (SELECT value FROM json_each(?))`,
    [...(delivery?[due,due]:[due]),visit.id,JSON.stringify(targets.map(s=>s.id))])];
}

function checkAppointmentOwner(visit,owner) {
  if (owner!==visit.owner) fail(409,'상담 일정은 방문·샘플 영업의 상담 정보 수정에서 담당자를 함께 변경해 주세요.');
}

async function linkedDraftRequest(db,task) {
  if (!task || task.targetKind!=='deal' || task.visitPlan) return null;
  return statement(db,`SELECT q.id FROM quotes q WHERE q.dealId=? AND q.status IN ('초안','반려')
    AND NOT EXISTS(SELECT 1 FROM quotes n WHERE n.previousId=q.id)
    AND ?=(SELECT note FROM quote_events WHERE quoteId=q.id AND action='요청 업무 연결' ORDER BY rowid DESC LIMIT 1)`,
    [task.targetId,task.id]).first();
}

function requireProcessResult(ref) {
  if (ref) fail(409,'연결된 영업 단계에서 결과를 기록하면 업무가 완료됩니다. 해당 업무를 다시 열어 처리해 주세요.');
}

function visitAppointment(db, visit, stamp, processRef='') {
  if (!visit.due || !visit.nextAction) return [];
  return [insertPendingTask(db, {
    id:idFor('W'),visitId:visit.id,visitPlan:1,processRef,targetKind:visit.leadId?'lead':'account',
    targetId:visit.leadId||visit.accountId,accountId:visit.accountId,owner:visit.owner,
    title:visit.nextAction,due:visit.due,note:'',status:'대기',createdAt:stamp
  })];
}

async function syncQuickVisit(db, user, visit, fields, matchedTask = null) {
  const task = matchedTask || await statement(db, "SELECT * FROM followups WHERE visitId=? AND visitPlan=1 AND status='대기'",[visit.id]).first();
  if (!task) {
    if (!fields.nextAction || fields.owner && fields.nextAction===visit.nextAction && fields.due===visit.due) return [];
    const item={visitId:visit.id,visitPlan:1,title:fields.nextAction,due:fields.due,owner:fields.owner||visit.owner,status:'대기'};
    const samples=(await statement(db,'SELECT * FROM field_samples WHERE visitId=?',[visit.id]).run()).results;
    return visitAppointment(db,{...visit,...fields},time(),appointmentRef({...visit,owner:item.owner},item,samples));
  }
  if (fields.due==='') fail(422,'연결된 후속 업무의 다음 연락일을 입력해 주세요.');
  const title = fields.nextAction ?? task.title;
  const due = fields.due || task.due;
  const owner = fields.owner || task.owner;
  const link=await appointmentContext(db,task,visit);
  const ref=fields.processRef || link.ref || appointmentRef(visit,{...task,title,due},link.samples,link.sampleId);
  const status = fields.complete ? '완료' : task.status;
  if (title===task.title && due===task.due && owner===task.owner && status===task.status && ref===task.processRef) return [];
  checkEditor(user,task);
  const stamp = time();
  const writes = [
    followupHistoryEntry(db,user,stamp,'id=? AND version=?',[task.id,task.version],{due,owner,status,reason:fields.reason||''}),
    statement(db, `UPDATE followups SET title=?,due=?,owner=?,status=?,completedAt=?,processRef=?,
      version=CASE WHEN version=? AND status='대기' THEN version+1 END WHERE id=?`,
      [title,due,owner,status,fields.complete ? stamp : null,ref,task.version,task.id])
  ];
  if (due!==task.due && !fields.sampleResult) writes.push(...appointmentDateWrites(db,visit,link.targets,due));
  if (fields.cadence) writes.push(statement(db,'UPDATE field_visits SET due=? WHERE id=?',[due,visit.id]));
  else if (visit.reorderDue && visit.reorderDue===visit.due && fields.due) {
    writes.push(statement(db,'UPDATE field_visits SET reorderDue=? WHERE id=?',[due,visit.id]));
  }
  return writes;
}

// Keep the current appointment aligned with edits made from the calendar.
// A later independent change on the visit takes precedence over the old task.
function quickScheduleChanges(db, task, changes) {
  if (!task.visitPlan) return [];
  if (changes.status==='완료') return [statement(db,
    'UPDATE field_visits SET version=version+1 WHERE changes()=1 AND id=?',[task.visitId])];
  if (!changes.due && !changes.title && changes.status!=='대기') return [];
  const due = changes.due || task.due;
  return [statement(db, `UPDATE field_visits SET nextAction=?, due=?,
    reorderDue=CASE WHEN reorderDue=? THEN ? ELSE reorderDue END, version=version+1
    WHERE changes()=1 AND id=? AND (?=1 OR (nextAction=? AND due=?))`,
    [changes.title || task.title, due, task.due, due, task.visitId, Number(changes.status==='대기'),task.title,task.due])];
}

async function quickApi(request,url,db,user) {
  if (request.method === 'GET' && url.pathname === '/api/quick-templates') {
    requireAdmin(user);
    const row = await statement(db,'SELECT historyJson FROM quick_templates WHERE id=?',[url.searchParams.get('id')]).first();
    if (!row) fail(404,'항목을 찾을 수 없습니다.');
    return json({history:JSON.parse(row.historyJson).reverse()});
  }
  if (request.method !== 'POST') fail(405,'요청 방식을 확인해 주세요.');
  const values = await readRequest(request,url.origin);
  return json(url.pathname === '/api/quick-templates'
    ? await saveQuickTemplate(db,user,values)
    : await saveQuickEntry(db,user,values));
}
