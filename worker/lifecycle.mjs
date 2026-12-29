const contractStatuses = ['준비', '유효', '종료'];
const followupTargets = ['lead', 'account', 'deal', 'ticket', 'contract'];

function dayOffset(day, count) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function nextWeekday(day) {
  let next = dayOffset(day, 1);
  while ([0, 6].includes(new Date(`${next}T00:00:00Z`).getUTCDay())) next = dayOffset(next, 1);
  return next;
}

function initialContactTask(db, lead) {
  return insert(db, 'followups', {
    id: idFor('W'), targetKind: 'lead', targetId: lead.id, owner: lead.owner, title: '웹 문의 첫 연락',
    due: lead.followUp, note: '', status: '대기', originKey: `intake:${lead.id}`, createdAt: lead.date,
  });
}

const followupHistoryTable = meeting => meeting ? 'meeting_followup_history' : 'followup_history';

function followupHistoryEntry(db, user, stamp, where, params, updates, meeting = false) {
  return statement(db, `WITH updated AS (
      SELECT id, version + 1 AS version, owner AS ownerBefore, COALESCE(?, owner) AS ownerAfter,
        due AS dueBefore, COALESCE(?, due) AS dueAfter, status AS statusBefore, COALESCE(?, status) AS statusAfter
      FROM ${meeting ? 'weekly_meeting_actions' : 'followups'} WHERE ${where}
    )
    INSERT INTO ${followupHistoryTable(meeting)} (followupId, version, actorId, actorName, changedAt, ownerBefore, ownerAfter,
      ownerBeforeName, ownerAfterName, dueBefore, dueAfter, statusBefore, statusAfter, reason)
    SELECT updated.id, updated.version, ?, ?, ?, ownerBefore, ownerAfter,
      COALESCE(previousOwner.name, ownerBefore), COALESCE(nextOwner.name, ownerAfter),
      dueBefore, dueAfter, statusBefore, statusAfter, ?
    FROM updated
    LEFT JOIN members AS previousOwner ON previousOwner.id = ownerBefore
    LEFT JOIN members AS nextOwner ON nextOwner.id = ownerAfter
    WHERE ownerBefore <> ownerAfter OR dueBefore <> dueAfter OR statusBefore <> statusAfter`,
  [updates.owner ?? null, updates.due ?? null, updates.status ?? null, ...params, user.id, user.name, stamp, updates.reason||'']);
}

function syncIntakeFollowup(db, user, lead, version, stamp) {
  const where = `targetKind = 'lead' AND targetId = ? AND originKey IS NOT NULL AND status = '대기' AND (owner <> ? OR (? <> '' AND due <> ?))
    AND EXISTS (SELECT 1 FROM leads WHERE id = ? AND version = ? AND owner = ? AND followUp = ?)`;
  const params = [lead.id, lead.owner, lead.followUp, lead.followUp, lead.id, version, lead.owner, lead.followUp];
  return [
    followupHistoryEntry(db, user, stamp, where, params, { owner: lead.owner, due: lead.followUp || null }),
    statement(db, `UPDATE followups SET owner = ?, due = COALESCE(NULLIF(?, ''), due), version = version + 1
      WHERE ${where}`, [lead.owner, lead.followUp, ...params]),
  ];
}

const meetingActionFields = `id, weekStart AS targetId, 'meeting' AS targetKind, NULL AS accountId,
  owner, title, due, note, status, completedAt, NULL AS originKey, version, createdAt, separateFrom`;
const followupRowsSql = `SELECT id, targetId, targetKind, accountId, owner, title, due, note, status, completedAt, originKey, version, createdAt, '' AS separateFrom, visitId, visitPlan, processRef
  FROM followups UNION ALL SELECT ${meetingActionFields}, NULL, 0, '' FROM weekly_meeting_actions ORDER BY due, createdAt, id`;
// Record changes append to history. Meeting actions carry their own versions.
const followupRevisionSql = `SELECT (SELECT COALESCE(MAX(rowid), 0) FROM followups) || ':' ||
  (SELECT COALESCE(MAX(rowid), 0) FROM followup_history) || ':' ||
  (SELECT COALESCE(SUM(version), 0) FROM weekly_meeting_actions) || ':' ||
  ((SELECT COALESCE(SUM(version), 0) FROM field_visits) +
   (SELECT COALESCE(SUM(version), 0) FROM quotes) +
   (SELECT COALESCE(SUM(version), 0) FROM tickets) +
   (SELECT COALESCE(SUM(version), 0) FROM contracts) +
   (SELECT COALESCE(SUM(version), 0) FROM deals) +
   (SELECT COALESCE(SUM(version), 0) FROM leads) +
   (SELECT COALESCE(MAX(rowid), 0) FROM quote_events) +
   (SELECT COALESCE(MAX(rowid), 0) FROM activities) +
   (SELECT COALESCE(MAX(rowid), 0) FROM quick_entries) +
   (SELECT COALESCE(SUM(version), 0) FROM followups WHERE visitId IS NOT NULL OR id IN (SELECT followupId FROM quick_entries))) AS revision`;
const isMeetingAction = id => typeof id === 'string' && /^MW-[0-9A-F]{32}$/.test(id);

async function workflowRecord(db, kind, id) {
  if (kind === 'followup' && isMeetingAction(id)) {
    const item = await statement(db, `SELECT ${meetingActionFields} FROM weekly_meeting_actions WHERE id = ?`, [id]).first();
    if (!item) fail(404, '기록을 찾을 수 없습니다.');
    return item;
  }
  const table = kind === 'contract' ? 'contracts' : 'followups';
  const prefix = kind === 'contract' ? 'C' : 'W';
  if (typeof id !== 'string' || !new RegExp(`^${prefix}-[0-9A-F]{32}$`).test(id)) fail(404, '기록을 찾을 수 없습니다.');
  const row = await statement(db, `SELECT * FROM ${table} WHERE id = ?`, [id]).first();
  if (!row) fail(404, '기록을 찾을 수 없습니다.');
  return row;
}

async function checkTicketContract(db, accountId, contractId) {
  const contract = await workflowRecord(db, 'contract', contractId);
  if (contract.accountId !== accountId) fail(422, '선택한 고객사의 계약을 연결해 주세요.');
}

async function updateWorkflow(db, user, table, kind, item, updates, label, activityType = '업무 변경', stamp = time(), reason = '') {
  const link=item.visitPlan && await appointmentContext(db,item);
  if (link) {
    if (updates.owner && updates.owner!==item.owner) checkAppointmentOwner(link.visit,updates.owner);
    if (updates.status==='완료') requireProcessResult(link.ref);
    if (updates.status==='대기' && (item.processRef || link.visit.disposition==='종료')) fail(409,'처리된 영업 단계입니다. 상담에서 새 업무를 등록해 주세요.');
    updates={...updates,processRef:link.ref || appointmentRef(link.visit,{...item,...updates},link.samples,link.sampleId)};
  }
  const mirrorDeal = kind==='followup' && item.targetKind==='deal' && updates.title &&
    item.title!==updates.title && !await statement(db,'SELECT id FROM field_visits WHERE dealId=?',[item.targetId]).first();
  const auditTarget = kind === 'followup' ? { ...item, id: item.targetId } : item;
  const where = 'id = ? AND version = ?';
  const params = [item.id, item.version];
  const history = kind === 'followup' ? [followupHistoryEntry(db, user, stamp, where, params, {...updates,reason}, item.targetKind === 'meeting')] : [];
  const results = await db.batch([
    ...history,
    statement(db, `UPDATE ${table} SET ${Object.keys(updates).map(key => `${key} = ?`).join(', ')}, version = version + 1 WHERE ${where}`, [...Object.values(updates), ...params]),
    logEntry(db, user, { ...auditTarget, ...updates }, kind === 'followup' ? item.targetKind : kind, activityType, label, stamp, true),
    ...(mirrorDeal ? [statement(db,`UPDATE deals SET next=?,version=version+1 WHERE changes()=1
      AND id=? AND next=? AND (owner=? OR ?=1)`,[updates.title,item.targetId,item.title,user.id,Number(teamEditor(user))])]
      : kind === 'followup' ? quickScheduleChanges(db, item, updates) : []),
    ...(link && updates.due && item.due!==updates.due && link.targets.length ? [
      statement(db,`UPDATE followups SET version=CASE WHEN version=? AND changes()=1 THEN version END WHERE id=?`,[item.version+1,item.id]),
      ...appointmentDateWrites(db,link.visit,link.targets,updates.due)
    ] : []),
  ]);
  if (results[history.length].meta.changes !== 1) fail(409, '다른 사용자가 먼저 변경했습니다. 최신 기록을 다시 열어 주세요.');
  return item.id;
}

function contractFields(values) {
  const startsOn = calendarDate(values, 'startsOn', '계약 시작일', true);
  const endsOn = calendarDate(values, 'endsOn', '계약 종료일');
  let renewalOn = calendarDate(values, 'renewalOn', '갱신 검토일');
  if (endsOn && endsOn < startsOn) fail(422, '종료일은 시작일 이후로 입력해 주세요.');
  if (renewalOn && (renewalOn < startsOn || (endsOn && renewalOn > endsOn))) fail(422, '갱신 검토일은 계약 기간 안에서 선택해 주세요.');
  if (endsOn && !renewalOn) renewalOn = [startsOn, dayOffset(endsOn, -30)].sort().at(-1);
  return {
    title: field(values, 'title', '계약명', 80, true), reference: field(values, 'reference', '계약 번호', 60), startsOn, endsOn, renewalOn,
    status: choice(values, 'status', '계약 상태', contractStatuses), note: field(values, 'note', '계약 메모', 1000),
  };
}

async function handleContract(db, user, payload) {
  const { action, id, version, values } = payload;
  const fields = contractFields(values);
  if (action === 'create') {
    const deal = await record(db, 'deal', values.dealId);
    checkEditor(user, deal);
    const quote = values.quoteId ? await findQuote(db, values.quoteId) : null;
    if (quote) await requireCurrentQuote(db,quote);
    if (quote && (quote.dealId !== deal.id || quote.status !== '승인')) fail(422, '같은 거래의 승인된 견적을 선택해 주세요.');
    const project=deal.stage!=='수주' && deal.stage!=='실주' && quote?.acceptedOn && quote.winBasis==='계약 체결';
    if (deal.stage!=='수주' && !project) fail(422,'수주한 거래 또는 고객이 수락한 프로젝트 견적을 선택해 주세요.');
    if (project && fields.status!=='유효') fail(422,'계약이 체결되면 유효 상태로 등록해 주세요.');
    const fieldOrder = await statement(db,'SELECT o.total FROM field_orders o JOIN field_visits v ON v.id=o.visitId WHERE v.dealId=? UNION ALL SELECT total FROM pack_reorders WHERE dealId=?',[deal.id,deal.id]).first();
    const item = {
      ...fields, id: idFor('C'), dealId: deal.id, accountId: deal.accountId, quoteId: quote?.id || null, amount: fieldOrder?.total ?? deal.wonAmount ?? quote?.total ?? deal.amount * 10000,
      owner: await ownerFor(db, user, values.owner || deal.owner), createdAt: time(),
    };
    await db.batch([
      ...(project?[wonDealStatement(db,deal,item.amount,fields.title,item.createdAt),
        statement(db,'UPDATE quotes SET version=CASE WHEN version=? THEN version+1 END WHERE id=?',[quote.version,quote.id]),
        quoteEvent(db,user,quote.id,'계약 체결',fields.title),logEntry(db,user,deal,'deal','수주',item.amount+'원 · '+fields.title,item.createdAt)]:[]),
      insert(db, 'contracts', item),
      logEntry(db, user, item, 'contract', '계약 등록', `${item.title} 계약을 등록했습니다.`, item.createdAt),
    ]);
    return item.id;
  }
  if (action !== 'update') fail(400, '계약 작업을 확인해 주세요.');
  const old = await workflowRecord(db, 'contract', id);
  checkEditor(user, old);
  requireVersion(old, version);
  const owner = await ownerFor(db, user, values.owner || old.owner);
  const label = old.status === fields.status ? `${fields.title} 계약 정보를 수정했습니다.` : `계약 상태를 ${old.status} → ${fields.status}(으)로 변경했습니다.`;
  return updateWorkflow(db, user, 'contracts', 'contract', old, { ...fields, owner }, label);
}

async function targetRecord(db, kind, id) {
  if (!followupTargets.includes(kind)) fail(422, '연결할 기록 유형을 선택해 주세요.');
  return kind === 'contract' ? workflowRecord(db, kind, id) : record(db, kind, id);
}

function followupFields(values, visitPlan = false) {
  return { title: field(values, 'title', '업무명', visitPlan ? 140 : 80, true), due: calendarDate(values, 'due', '업무 기한', true), note: field(values, 'note', '업무 메모', 1000) };
}

async function updateIntakeFollowup(db, user, item, updates, label, reason='') {
  const lead = await record(db, 'lead', item.targetId);
  checkEditor(user, lead);
  if (lead.dealId || await statement(db,'SELECT id FROM field_visits WHERE leadId=?',[lead.id]).first()) fail(409, '연결된 상담 또는 거래에서 후속 업무를 관리해 주세요.');
  const taskField = 'due' in updates ? 'due' : 'owner';
  const leadField = taskField === 'due' ? 'followUp' : 'owner';
  const value = updates[taskField];
  const stamp = time();
  const where = `id = ? AND version = ? AND EXISTS (
    SELECT 1 FROM leads WHERE id = ? AND version = ? AND COALESCE(dealId, '') = ''
  )`;
  const params = [item.id, item.version, lead.id, lead.version];
  const [, saved] = await db.batch([
    followupHistoryEntry(db, user, stamp, where, params, {...updates,reason}),
    statement(db, `UPDATE followups SET ${taskField} = ?, version = version + 1 WHERE ${where}`, [value, ...params]),
    statement(db, `UPDATE leads SET ${leadField} = ?, version = version + 1 WHERE id = ? AND changes() = 1`, [value, lead.id]),
    logEntry(db, user, lead, 'lead', '업무 변경', label, stamp, true),
  ]);
  if (saved.meta.changes !== 1) fail(409, '업무 또는 리드가 먼저 변경됐습니다. 최신 기록을 다시 열어 주세요.');
  return item.id;
}

// Enforce the same rule in one INSERT even when two clients save at once.
// Separate deals can legitimately have similar tasks. Account-wide tasks overlap both.
function insertPendingTask(db, item) {
  const keys = Object.keys(item).filter(k=>k!=='id');
  return statement(db, `INSERT INTO followups (id,${keys.join(',')})
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM followups WHERE status='대기'
      AND owner=? AND due=? AND lower(replace(title,' ',''))=lower(replace(?,' ','')) AND
      CASE WHEN visitId IS NOT NULL AND ? IS NOT NULL THEN visitId=?
        ELSE targetId=? OR (accountId=? AND (targetKind='account' OR ?='account')) END) THEN ? END,
      ${keys.map(()=>'?').join(',')}`,
    [item.owner,item.due,item.title,item.visitId||null,item.visitId||null,item.targetId,item.accountId,item.targetKind,item.id,...keys.map(k=>item[k])]);
}

async function handleFollowup(db, user, payload) {
  const { action, id, version, values } = payload;
  if (action === 'create') {
    const selectedVisit = values.targetKind==='visit' && await statement(db,'SELECT * FROM field_visits WHERE id=?',
      [field(values,'targetId','샘플 상담',35,true)]).first();
    if (values.targetKind==='visit' && !selectedVisit) fail(404,'샘플 상담을 찾을 수 없습니다.');
    const targetKind = selectedVisit ? (selectedVisit.leadId?'lead':'account') : values.targetKind;
    if (targetKind === 'meeting') {
      const weekStart = meetingWeek(values.targetId);
      const item = { ...followupFields(values), id: idFor('MW'), weekStart,
        owner: await ownerFor(db, user, values.owner), createdAt: time(), status: '대기' };
      // Check all weeks in the INSERT itself so racing requests cannot both create the same task.
      // An intentional copy must refer to the exact still-pending row the user compared.
      const separate=values.separateFrom || '';
      if (separate && (!isMeetingAction(separate) || !Number.isSafeInteger(values.separateVersion)))
        fail(422,'비교할 기존 회의 업무를 다시 확인해 주세요.');
      const match="status='대기' AND owner=? AND due=? AND lower(replace(title,' ',''))=lower(replace(?,' ',''))";
      const reference=separate
        ? `(SELECT coalesce(nullif(separateFrom,''),id) FROM weekly_meeting_actions WHERE ${match} AND id=? AND version=?)`
        : `CASE WHEN NOT EXISTS (SELECT 1 FROM weekly_meeting_actions WHERE ${match}) THEN '' END`;
      await db.batch([
        statement(db,`INSERT INTO weekly_meeting_actions(id,weekStart,title,owner,due,note,status,createdAt,separateFrom)
          VALUES(?,?,?,?,?,?,'대기',?,${reference})`,
          [item.id,weekStart,item.title,item.owner,item.due,item.note,item.createdAt,item.owner,item.due,item.title,
            ...(separate?[separate,values.separateVersion]:[])]),
        logEntry(db, user, { id: weekStart }, 'meeting', '후속 업무', `${item.title} 업무를 등록했습니다.`, item.createdAt),
      ]);
      return item.id;
    }
    const target = await targetRecord(db, targetKind, selectedVisit ? selectedVisit.leadId || selectedVisit.accountId : values.targetId);
    checkEditor(user, selectedVisit || target);
    const visit = selectedVisit || targetKind==='lead' && await statement(db,'SELECT * FROM field_visits WHERE leadId=?',[target.id]).first();
    const item = {
      ...followupFields(values), id: idFor('W'), targetKind, targetId: target.id, accountId: targetKind === 'account' ? target.id : (target.accountId || null),
      visitId:visit?.id || null,
      owner: await ownerFor(db, user, values.owner || selectedVisit?.owner || target.owner), createdAt: time(), status: '대기',
    };
    const planWrites=[];
    if (values.separate!=='yes' && visit && visit.disposition==='진행') {
      const candidate={...item,visitPlan:1,owner:visit.owner};
      const {ref}=await appointmentContext(db,candidate,visit);
      if (ref) {
        checkAppointmentOwner(visit,item.owner);
        if (await statement(db,"SELECT 1 FROM followups WHERE visitId=? AND visitPlan=1 AND status='대기'",[visit.id]).first()) {
          fail(409,'진행 중인 상담 일정이 있습니다. 해당 일정을 수정하거나 별도 업무로 등록해 주세요.');
        }
        Object.assign(item,{visitPlan:1,processRef:ref});
        planWrites.push(visitGuard(db,visit),statement(db,'UPDATE field_visits SET nextAction=?,due=? WHERE id=?',[item.title,item.due,visit.id]));
      }
    } else if (values.separate!=='yes' && targetKind==='lead' && !visit && !target.dealId && firstContactTitle(item.title)
        && target.followUp===item.due && item.owner===target.owner) {
      if (await statement(db,"SELECT 1 FROM followups WHERE targetId=? AND originKey IS NOT NULL AND status='대기'",[target.id]).first())
        fail(409,'등록된 첫 연락 업무를 확인해 주세요.');
      item.originKey='manual:'+item.id;
    }
    await db.batch([
      ...planWrites,insertPendingTask(db, item),
      logEntry(db, user, { ...item, id: target.id }, targetKind, '후속 업무', `${item.title} 업무를 등록했습니다.`, item.createdAt),
    ]);
    return item.id;
  }
  const item = await workflowRecord(db, 'followup', id);
  checkEditor(user, item);
  requireVersion(item, version);
  const meeting = item.targetKind === 'meeting';
  const table = meeting ? 'weekly_meeting_actions' : 'followups';
  if (action === 'reassign' && item.status === '대기') {
    if (!teamEditor(user)) fail(403, '담당자 변경에는 영업관리자 권한이 필요합니다.');
    const owner = await ownerFor(db, user, field(values, 'owner', '담당자', 256, true));
    if (owner === item.owner) return item.id;
    const label = `${item.title} 담당자를 변경했습니다.`;
    if (item.originKey) return updateIntakeFollowup(db, user, item, { owner }, label);
    return updateWorkflow(db, user, table, 'followup', item, { owner }, label);
  }
  if (action === 'reschedule' && item.status === '대기') {
    const due = calendarDate(values, 'due', '업무 기한', true);
    if (due === item.due) return item.id;
    const reason=field(values,'reason','기한 변경 사유',200);
    const label = `${item.title} 기한을 ${item.due}에서 ${due}로 변경했습니다.`+(reason?' · '+reason:'');
    if (item.originKey) return updateIntakeFollowup(db, user, item, { due }, label, reason);
    return updateWorkflow(db, user, table, 'followup', item, { due }, label,'업무 변경',time(),reason);
  }
  if (action === 'update' && item.status === '대기') {
    const fields = followupFields(values, item.visitId);
    if (item.originKey && fields.due !== item.due) fail(422, '후속 업무 기한은 연결된 리드의 다음 연락일에서 변경해 주세요.');
    const owner = item.originKey ? item.owner : await ownerFor(db, user, values.owner || item.owner);
    const reason=fields.due!==item.due?field(values,'reason','기한 변경 사유',200):'';
    const changes=[item.title!==fields.title && item.title+' → '+fields.title,
      item.due!==fields.due && item.due+' → '+fields.due,owner!==item.owner&&'담당자 변경',reason].filter(Boolean);
    const label=changes.length?item.title+' · '+changes.join(' · '):item.title+' 업무 메모 수정';
    return updateWorkflow(db,user,table,'followup',item,{...fields,owner},label,'업무 변경',time(),reason);
  }
  const complete = action === 'complete' && item.status === '대기';
  const reopen = action === 'reopen' && item.status !== '대기';
  const cancel = meeting && action === 'cancel' && item.status === '대기';
  if (!complete && !reopen && !cancel) fail(409, '현재 상태에서는 해당 업무를 처리할 수 없습니다.');
  const stamp = time();
  const status = complete ? '완료' : cancel ? '취소' : '대기';
  if (!meeting) await targetRecord(db, item.targetKind, item.targetId);
  if (reopen && processPhase(item.processRef)==='request') fail(409,'승인 요청을 마친 견적입니다. 새 업무를 등록해 주세요.');
  if (complete && await linkedDraftRequest(db,item)) requireProcessResult('request');
  if (reopen && item.originKey && item.targetKind==='lead' && await statement(db,
    "SELECT 1 FROM leads l WHERE l.id=? AND (l.dealId IS NOT NULL OR EXISTS(SELECT 1 FROM field_visits WHERE leadId=l.id))",[item.targetId]).first())
    fail(409,'이미 전환된 리드입니다. 연결된 상담 또는 거래에 업무를 등록해 주세요.');
  if (reopen && item.visitPlan && await statement(db,`SELECT 1 FROM followups WHERE visitId=? AND visitPlan=1 AND status='대기'`,[item.visitId]).first())
    fail(409, '이 상담에 이미 대기 중인 연락 업무가 있습니다.');
  if (reopen && item.originKey && item.targetKind === 'lead' && await statement(db,
    "SELECT 1 FROM followups WHERE targetKind='lead' AND targetId=? AND originKey IS NOT NULL AND status='대기'",
    [item.targetId]).first()) fail(409, '이 리드에 이미 대기 중인 연락 업무가 있습니다.');
  if (reopen && item.targetKind==='account' && await statement(db,`SELECT 1 FROM quick_entries old
    JOIN quick_entries other ON other.targetKind=old.targetKind AND other.targetId=old.targetId
    JOIN followups f ON f.id=other.followupId AND f.status='대기' WHERE old.followupId=? AND old.independent=0 AND other.independent=0 LIMIT 1`,
    [item.id]).first()) fail(409, '이 상담에 이미 대기 중인 연락 업무가 있습니다.');
  return updateWorkflow(db, user, table, 'followup', item, { status, completedAt: complete ? stamp : null },
    `${item.title} · ${reopen ? '다시 열기' : status}`, '후속 업무', stamp);
}

async function lifecycleSnapshot(db, user) {
  const [contracts, followups, revisions, delays] = await db.batch([
    db.prepare('SELECT * FROM contracts ORDER BY startsOn DESC, id'),
    db.prepare(followupRowsSql),
    db.prepare(followupRevisionSql),
    ...(teamEditor(user)?[db.prepare(`WITH postponed AS (
      SELECT h.followupId,h.changedAt,h.reason,h.version FROM followup_history h
        JOIN followups f ON f.id=h.followupId WHERE f.status='대기' AND h.dueAfter>h.dueBefore
      UNION ALL
      SELECT h.followupId,h.changedAt,h.reason,h.version FROM meeting_followup_history h
        JOIN weekly_meeting_actions m ON m.id=h.followupId WHERE m.status='대기' AND h.dueAfter>h.dueBefore
    ) SELECT followupId,COUNT(*) AS times,MAX(version) AS latest,changedAt,reason
      FROM postponed GROUP BY followupId`)]:[]),
  ]);
  return { contracts: contracts.results, followups: followups.results, followupRevision: revisions.results[0].revision,
    postponed:delays?.results||[] };
}

async function syncFollowups(db, user, knownRevision) {
  const { revision } = await db.prepare(followupRevisionSql).first();
  const viewer = { id: user.id, role: user.role };
  if (knownRevision === revision) return json({ revision, viewer });
  const [followups, revisions, intakeLeads] = await db.batch([
    db.prepare(followupRowsSql),
    db.prepare(followupRevisionSql),
    db.prepare(`SELECT ${leadWorkspaceFields} FROM leads WHERE id IN (
      SELECT targetId FROM followups WHERE targetKind = 'lead' AND originKey IS NOT NULL
    )`),
  ]);
  return json({ revision: revisions.results[0].revision, viewer, followups: followups.results, intakeLeads: intakeLeads.results });
}

async function lifecycleApi(request, url, env) {
  const contracts = url.pathname === '/api/contracts';
  const history = url.pathname === '/api/followups/history';
  const sync = url.pathname === '/api/followups/sync';
  if (!contracts && !history && !sync && url.pathname !== '/api/followups') return null;
  if (request.method !== (history || sync ? 'GET' : 'POST')) fail(405, '요청 방식을 확인해 주세요.');
  if (!env.DB) fail(503, 'CRM 저장소를 연결하는 중입니다.');
  const { user } = await authenticatedActor(request, env);
  if (sync) return syncFollowups(env.DB, user, url.searchParams.get('revision'));
  if (history) {
    const id = url.searchParams.get('id');
    const task = await workflowRecord(env.DB, 'followup', id);
    const { results } = await statement(env.DB, `SELECT version, actorId, actorName, changedAt, ownerBefore, ownerAfter,
      ownerBeforeName, ownerAfterName, dueBefore, dueAfter, statusBefore, statusAfter, reason
      FROM ${followupHistoryTable(task.targetKind === 'meeting')} WHERE followupId = ? ORDER BY version DESC`, [id]).run();
    return json({ events: results });
  }
  const data = await readRequest(request, url.origin);
  if (!data.values || typeof data.values !== 'object' || Array.isArray(data.values)) fail(422, '입력값을 확인해 주세요.');
  const id = await (contracts ? handleContract : handleFollowup)(env.DB, user, data);
  return json({ id }, data.action === 'create' ? 201 : 200);
}
