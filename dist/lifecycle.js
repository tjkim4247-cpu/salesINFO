'use strict';

const workflowNames = { lead: '리드', account: '고객사', deal: '거래', ticket: '지원 티켓', contract: '계약' };
const contractStates = ['준비', '유효', '종료'];
const dueByToday = '오늘까지 처리';
const renewalReview = '갱신 검토';
const lifecycleListSettings = {
  followups: { owner: null, status: '대기', statuses: ['대기', dueByToday, '오늘', '기한 경과', '완료', '취소'] },
  contracts: { owner: '', status: '', statuses: [...contractStates, '시작 예정', renewalReview, '만료'] },
};
const followupHistoryLabels = { owner: '담당자', due: '기한', status: '상태' };
const followupHistoryOptions = [{ value: '', label: '전체' },
  ...Object.entries(followupHistoryLabels).map(([value, label]) => ({ value, label }))];
const historyEventsByPanel = new WeakMap();
let reportOwner = '';
let reportMonth = '';

const contractById = id => data.contracts.find(item => item.id === id);
const workById = id => data.followups.find(item => item.id === id);
const workflowTarget = (kind, id) => kind === 'contract' ? contractById(id) : getRecord(kind, id);
const workflowTitle = item => item?.title || item?.name || '연결된 기록';

function lifecycleListHref(route, owner, status) {
  return `#${route}?${new URLSearchParams({ owner, status })}`;
}

function lifecycleListSelection(route) {
  const settings = lifecycleListSettings[route];
  const query = new URLSearchParams(location.hash.split('?', 2)[1]);
  const status = query.get('status');
  return {
    owner: query.get('owner') ?? settings.owner ?? data.user.id,
    status: status === '' || settings.statuses.includes(status) ? status : settings.status,
  };
}

function lifecycleListOwner(name, owner, label) {
  const available = owners();
  if (owner && !available.some(item => item.value === owner)) available.push({ value: owner, label: ownerName(owner) });
  return select(name, available, owner, `data-lifecycle-list-filter="owner" aria-label="${label}"`, '전체 담당자');
}

// Use the same pending steps and completion history for both menus and the dashboard.
function matchingFollowups(owner, status, today) {
  const rows=[...data.followups];
  if (!status || status==='완료') rows.push(...completedQuoteWork());
  if (status!=='완료' && status!=='취소') {
    rows.push(...quoteFollowups());
    for (const task of packWorkItems()) {
      const visit=packVisitById(task.id);
      rows.push({...task,status:'대기',due:task.due||'',visitId:visit.id,accountId:visit.accountId,
        targetKind:'account',targetId:visit.accountId});
    }
  }
  return byOwner(rows, owner).filter(item => {
    if (status === dueByToday) return item.status === '대기' && item.due && item.due <= today;
    return status ? item.status === status || taskLabel(item, today) === status : item.status !== '취소';
  });
}

function matchingContracts(owner, status, today) {
  return byOwner(data.contracts, owner).filter(item => !status || contractLabel(item, today) === status);
}

function dashboardWork(owner) {
  const today = day();
  const tasks = matchingFollowups(owner, dueByToday, today);
  const contracts = matchingContracts(owner, renewalReview, today);
  return `<nav class="work-digest" aria-label="영업 현황 바로가기">
    <a class="metric work-digest-card" href="${escapeHtml(lifecycleListHref('followups', owner, dueByToday))}">
      <span class="metric-icon">${uiIcon('clipboard-check')}</span>
      <span class="work-digest-label">오늘까지 처리할 후속 업무</span>
      <strong class="work-digest-value">${number.format(tasks.length)}건</strong>
      <span class="work-digest-arrow" aria-hidden="true"></span>
    </a>
    <a class="metric work-digest-card" href="${escapeHtml(lifecycleListHref('contracts', owner, renewalReview))}">
      <span class="metric-icon">${uiIcon('files')}</span>
      <span class="work-digest-label">갱신 검토 계약</span>
      <strong class="work-digest-value">${number.format(contracts.length)}건</strong>
      <span class="work-digest-arrow" aria-hidden="true"></span>
    </a>
    <a class="metric work-digest-card" href="#reports">
      <span class="metric-icon">${uiIcon('chart-no-axes-combined')}</span>
      <span class="work-digest-label">운영 리포트</span>
      <span class="work-digest-note">전환·수주·응대 지표 보기</span>
      <span class="work-digest-arrow" aria-hidden="true"></span>
    </a>
  </nav>`;
}

function taskLabel(item, today = day()) {
  if (item.status !== '대기') return item.status;
  if (item.due === today) return '오늘';
  return item.due && item.due < today ? '기한 경과' : '대기';
}

function contractLabel(item, today = day()) {
  if (item.status !== '유효') return item.status;
  if (item.endsOn && item.endsOn < today) return '만료';
  if (item.startsOn > today) return '시작 예정';
  return item.renewalOn && item.renewalOn <= today ? renewalReview : '유효';
}

function followupHistory(task) {
  const id = escapeHtml(task.id);
  const filterControl = `data-followup-history-filter="${id}"`;
  return `<details class="followup-history" data-followup-history="${id}">
    <summary class="button" data-followup-history-control="${id}">변경 이력</summary>
    <div class="followup-history-filters">
      <label>변경 항목 ${select('changeType', followupHistoryOptions, '', filterControl)}</label>
      <label>변경자 ${select('actor', [], '', `${filterControl} disabled`, '전체 변경자')}</label>
      <fieldset class="followup-history-period">
        <legend>조회 기간 · 한국 시간</legend>
        <label>시작일 ${input('from', '', `type="date" ${filterControl}`)}</label>
        <label>종료일 ${input('to', '', `type="date" ${filterControl}`)}</label>
      </fieldset>
    </div>
    <div data-followup-history-results aria-live="polite"></div>
  </details>`;
}

function readFollowupHistoryFilters(history) {
  const filters = Object.fromEntries([...history.querySelectorAll('[data-followup-history-filter]')]
    .map(control => [control.name, control.value]));
  filters.actor = history.dataset.restoredActor ?? filters.actor;
  return filters;
}

function openedFollowupHistories(container) {
  return new Map([...container.querySelectorAll('[data-followup-history][open]')].map(history =>
    [history.dataset.followupHistory, readFollowupHistoryFilters(history)]));
}

function restoreFollowupHistories(container, filters) {
  if (!filters.size) return;
  for (const history of container.querySelectorAll('[data-followup-history]')) {
    const selection = filters.get(history.dataset.followupHistory);
    if (!selection) continue;
    for (const control of history.querySelectorAll('[data-followup-history-filter]')) {
      if (control.name !== 'actor') control.value = selection[control.name];
    }
    history.dataset.restoredActor = selection.actor;
    const group = history.parentElement.closest('details');
    if (group) group.open = true;
    history.open = true;
  }
}

function historyActorOptions(events) {
  const actors = new Map();
  for (const event of events) {
    if (!actors.has(event.actorId)) actors.set(event.actorId, event.actorName);
  }
  const byName = Map.groupBy(actors, ([, name]) => name);
  return [...actors].sort(([idA, nameA], [idB, nameB]) => nameA.localeCompare(nameB, 'ko-KR') || idA.localeCompare(idB))
    .map(([value, name]) => ({ value, label: byName.get(name).length > 1 ? `${name} (${value})` : name }));
}

function downloadFile(file, filename) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function filterFollowupHistory(events, { changeType, actor, from, to }) {
  return events.flatMap(event => {
    const changedOn = event.changedAt.slice(0, 10);
    if ((actor && event.actorId !== actor) || (from && changedOn < from) || (to && changedOn > to)) return [];
    const changes = Object.entries(followupHistoryLabels)
      .filter(([field]) => (!changeType || field === changeType) && event[`${field}Before`] !== event[`${field}After`])
      .map(([field, label]) => {
        const suffix = field === 'owner' ? 'Name' : '';
        return { field, label, before: event[`${field}Before${suffix}`], after: event[`${field}After${suffix}`] };
      });
    return changes.length ? [{ actorName: event.actorName, changedAt: event.changedAt, reason:event.reason||'', changes }] : [];
  });
}

function downloadFollowupHistory(section, filters, entries) {
  const id = section.dataset.followupHistory;
  const task = workById(id);
  const target = task && task.targetKind !== 'meeting' ? workflowTarget(task.targetKind, task.targetId) : null;
  const accountId = task?.targetKind === 'account' ? task.targetId : target?.accountId || task?.accountId;
  const customerName = account(accountId)?.name || target?.company || '고객사 미지정';
  const actorLabel = section.querySelector('[name="actor"]').selectedOptions[0]?.label || '전체 변경자';
  const rows = entries.flatMap(({ actorName, changedAt, changes, reason }) => changes.map(({ field, label, before, after }) => [
    actorName, xlsxDate(changedAt), label,
    field === 'due' ? xlsxDate(before) || '—' : before,
    field === 'due' ? xlsxDate(after) || '—' : after,field==='due'?reason:'',
  ]));
  const file = makeXlsx([
    {
      name: '조회 정보', headers: ['항목', '내용'], widths: [30, 64], filter: false, wrap: [1],
      rows: [
        ['고객사명', customerName],
        ['후속 업무명', task?.title || '—'],
        ['변경 항목', followupHistoryLabels[filters.changeType] || '전체'],
        ['변경자', actorLabel],
        ['조회 시작일 (한국 시간)', xlsxDate(filters.from) || '제한 없음'],
        ['조회 종료일 (한국 시간)', xlsxDate(filters.to) || '제한 없음'],
      ],
    },
    {
      name: '후속 업무 변경 이력', headers: ['변경자', '변경 시각 (한국 시간)', '변경 항목', '이전 값', '이후 값', '기한 변경 사유'],
      widths: [28, 27, 15, 28, 28, 40], rows,
    },
  ]);
  downloadFile(file, `salesinfo-followup-history-${id}.xlsx`);
}

function renderFollowupHistory(section, events) {
  const output = section.querySelector('[data-followup-history-results]');
  const filters = readFollowupHistoryFilters(section);
  if (filters.from && filters.to && filters.from > filters.to) {
    output.innerHTML = '<p class="form-error">종료일은 시작일 이후로 선택해 주세요.</p>';
    return;
  }
  if (!events.length) {
    output.textContent = '이력 기능 적용 이후 기록된 변경이 없습니다.';
    return;
  }
  const entries = filterFollowupHistory(events, filters);
  if (!entries.length) {
    output.textContent = '선택한 조건에 해당하는 변경 이력이 없습니다.';
    return;
  }
  const historyValue = (field, value) => field === 'status' ? badge(value) : escapeHtml(field === 'due' ? fullDate(value) : value);
  const items = entries.map(({ actorName, changedAt, changes, reason }) => {
    const date = `${fullDate(changedAt.slice(0, 10))} ${changedAt.slice(11)}`;
    return `<li>
      <div class="followup-history-meta"><strong>${escapeHtml(actorName)}</strong>
        <time datetime="${escapeHtml(changedAt)}+09:00">${escapeHtml(date)}</time></div>
      ${reason && changes.some(c=>c.field==='due')?`<p>사유 · ${escapeHtml(reason)}</p>`:''}
      <dl>${changes.map(({ field, label, before, after }) => `<div><dt>${label}</dt>
        <dd><span><small>이전</small> ${historyValue(field, before)}</span>
        <span aria-hidden="true">→</span><strong><small>이후</small> ${historyValue(field, after)}</strong></dd></div>`).join('')}</dl>
    </li>`;
  });
  output.innerHTML = `<div class="followup-history-toolbar">
    <p class="followup-history-count">${entries.length}건</p>
    <button type="button" class="button" data-followup-history-export>엑셀 내려받기</button>
  </div><ol>${items.join('')}</ol>`;
  output.querySelector('[data-followup-history-export]').addEventListener('click', () => {
    downloadFollowupHistory(section, filters, entries);
  });
}

document.addEventListener('toggle', async event => {
  const section = event.target;
  if (!section.open || !section.hasAttribute('data-followup-history')) return;
  const output = section.querySelector('[data-followup-history-results]');
  if (output.hasAttribute('aria-busy')) return;
  const actorControl = section.querySelector('[name="actor"]');
  output.setAttribute('aria-busy', 'true');
  actorControl.disabled = true;
  historyEventsByPanel.delete(section);
  output.textContent = '변경 이력을 불러오는 중입니다.';
  try {
    const { events } = await api(`/api/followups/history?id=${encodeURIComponent(section.dataset.followupHistory)}`);
    if (!section.isConnected) return;
    actorControl.innerHTML = options(historyActorOptions(events), readFollowupHistoryFilters(section).actor, '전체 변경자');
    delete section.dataset.restoredActor;
    historyEventsByPanel.set(section, events);
    renderFollowupHistory(section, events);
  } catch (error) {
    output.textContent = `${error.message} 이력을 닫았다가 다시 열어 주세요.`;
  } finally {
    actorControl.disabled = false;
    output.removeAttribute('aria-busy');
  }
}, true);

document.addEventListener('change', event => {
  const control = event.target;
  if (!control.hasAttribute('data-followup-history-filter')) return;
  const section = control.closest('[data-followup-history]');
  const events = historyEventsByPanel.get(section);
  if (events) renderFollowupHistory(section, events);
});

function followupTargetTitle(item) {
  const visit = item.visitId ? packVisitById(item.visitId) : quickVisitForTask(item.id);
  if (visit) return [customer(visit.accountId),visit.contact,visit.purpose].filter(Boolean).join(' · ');
  return item.targetKind === 'meeting' ? `${shortDate(item.targetId)} 주간 영업회의${item.separateFrom?' · 별도 업무 '+shortId(item.id):''}`
    : workflowTitle(workflowTarget(item.targetKind, item.targetId));
}

function followupTargetLink(item) {
  const visit = item.visitId ? packVisitById(item.visitId) : quickVisitForTask(item.id);
  if (visit) return recordLink('pack-visit',visit.id,followupTargetTitle(item));
  return recordLink(item.targetKind === 'meeting' ? 'meeting-week' : item.targetKind, item.targetId, followupTargetTitle(item));
}

let followupQuery='';
document.addEventListener('input',event=>{
  if(!event.target.matches('[data-followup-search]'))return;
  followupQuery=event.target.value;
  main.querySelector('[data-live-followups]').innerHTML=followupsContent();
});

function followupsContent() {
  const { owner, status } = lifecycleListSelection('followups');
  const today = day();
  const terms=normalizeSearch(followupQuery).trim().split(/\s+/);
  const tasks = matchingFollowups(owner, status, today).filter(t=>{
    const text=normalizeSearch([t.title,followupTargetTitle(t),customer(t.accountId),ownerName(t.owner)].join(' '));
    return terms.every(term=>text.includes(term));
  }).sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));
  const columns = ['업무명', '연결 기록', '담당자', '기한', '상태'];
  const rows = tasks.map(item => [recordLink(item.kind||'followup', item.id, item.title),
    followupTargetLink(item), escapeHtml(ownerName(item.owner)), titleDate(item.due), badge(taskLabel(item, today))]);
  return `<div class="view-top"><span class="muted">후속 업무 ${number.format(tasks.length)}건</span><div class="filters">
    ${lifecycleListOwner('workOwner', owner, '업무 담당자')}
    ${select('workFilter', lifecycleListSettings.followups.statuses, status, 'data-lifecycle-list-filter="status" aria-label="업무 상태"', '취소 제외 전체')}
  </div></div>${table(columns, rows, '조건에 맞는 후속 업무가 없습니다.')}`;
}

function followupsPage() {
  return heading('후속 업무', '담당자와 기한을 기준으로 다음 연락과 고객 후속 조치를 관리하세요.', action('new-followup', '+ 후속 업무 추가', 'primary')) +
    `<section class="panel"><div class="followup-search"><input type="search" aria-label="후속 업무 검색" data-followup-search placeholder="업무명·고객사·거래명·담당자" value="${escapeHtml(followupQuery)}"></div><div data-live-followups>${followupsContent()}</div></section>`;
}

function recordFollowups(kind, item, leadVisit = null) {
  const visit = kind==='visit' ? item : leadVisit;
  const target = kind==='lead' ? leadActivityTarget(item,leadVisit) : {kind,row:item};
  const editable = target.row && canEdit(target.row);
  const list = visit ? visitFollowups(visit) : data.followups.filter(task =>
    (task.targetKind===kind && task.targetId===item.id) ||
    (kind==='lead' && item.dealId && task.targetKind==='deal' && task.targetId===item.dealId));
  if (!list.length && !editable) return '';
  const pending = list.filter(t=>t.status==='대기').sort((a,b)=>a.due.localeCompare(b.due));
  const done = list.filter(t=>t.status!=='대기').sort((a,b)=>(b.completedAt||'').localeCompare(a.completedAt||''));
  const rows = tasks => tasks.map(task=>`<div class="record-task">${badge(taskLabel(task))}
    ${recordLink('followup',task.id,task.title)}<small>${task.visitPlan?'상담 일정 · ':''}${escapeHtml(ownerName(task.owner))}</small><time>${titleDate(task.due)}</time></div>`).join('');
  return `<section class="record-work"><div class="record-head"><h3 class="subhead">후속 업무 · 대기 ${pending.length}건</h3>
    ${editable?action('new-followup',['deal','lead','account','visit'].includes(kind)?'＋ 업무 추가':'＋ 후속 업무 추가','text',target.kind+'|'+target.row.id):''}</div>
    ${rows(pending.slice(0,3))}
    ${pending.length>3?`<details class="record-fold" data-fold="pending"><summary>다른 대기 업무 ${pending.length-3}건</summary>${rows(pending.slice(3))}</details>`:''}
    ${done.length?`<details class="record-fold" data-fold="done"><summary>완료한 업무 ${done.length}건</summary>${rows(done)}</details>`:''}
    </section>`;
}

function scheduleReasonField() {
  return field('기한 변경 사유 (선택)',input('reason','','maxlength="200" placeholder="예시 · 고객 일정 변경"'),true);
}

function followupEditor(target = '', item = null, calendarDue = '') {
  const meeting = item?.targetKind === 'meeting' || target.startsWith('meeting|');
  const visit = target.startsWith('visit|') && packVisitById(target.split('|')[1]);
  const targets = meeting || visit ? [] : Object.keys(workflowNames).flatMap(kind => {
    const rows = kind === 'contract' ? data.contracts : data[recordTypes[kind].list];
    return rows.filter(canEdit).map(row => ({ value: `${kind}|${row.id}`, label: kind==='lead'
      ? ['리드',row.company,row.name,row.application,shortId(row.id)].filter(Boolean).join(' · ')
      : `${workflowNames[kind]} · ${workflowTitle(row)}` }));
  });
  if (!meeting && !visit && !item && !targets.length) {
    openDialog('연결할 기록이 필요합니다', '', `<p class="panel-caption">리드나 고객사를 등록한 뒤 후속 업무를 만들 수 있습니다.</p><div class="form-end">${action('new-lead', '리드 등록', 'primary')}</div>`);
    return;
  }
  const automatic = Boolean(item?.originKey);
  const owner = item?.owner || visit?.owner || (!meeting && target ? workflowTarget(...target.split('|'))?.owner : data.user.id);
  const fields = `<div class="form-grid">${[
    item ? '' : meeting || visit ? `<input type="hidden" name="target" value="${escapeHtml(target)}">`
      : field('연결할 기록', select('target', targets, target, 'required', '기록 선택'), true),
    field('업무명', input('title', item?.title, `required maxlength="${item?.visitId?140:80}"`), true),
    field('업무 기한', input('due', item?.due || calendarDue || day(), `type="date" required${automatic ? ' readonly' : ''}`)),
    automatic || item?.visitPlan ? field('담당자', `<span>${escapeHtml(ownerName(owner))}</span>`) : ownerField(owner),
    item&&!automatic?scheduleReasonField():'',memo('업무 메모', 'note', item?.note),
    !item && !meeting ? '<label data-independent-task hidden><input type="checkbox" name="separate" value="yes"> 첫 연락이나 상담 일정과 별개로 관리</label>' : '',
  ].join('')}</div>`;
  const caption = visit ? [customer(visit.accountId),visit.contact,visit.purpose].filter(Boolean).join(' · ')
    : item?.visitPlan ? '업무명과 기한은 상담 일정에 함께 반영됩니다. 담당자는 상담 정보 수정에서 변경하세요.'
    : automatic ? '담당자와 기한은 리드의 담당자와 다음 연락일을 따릅니다.' : calendarDue ? shortDate(calendarDue) : '';
  const matchPanel=meeting?'<section class="meeting-matches" data-meeting-matches aria-live="polite" hidden></section>':'';
  const meetingWeek=meeting && (item?.targetId||target.split('|')[1]);
  openDialog(item ? '후속 업무 수정' : '후속 업무 추가', meeting?fullDate(meetingWeek)+' 주간 영업회의':caption,
    workflowForm('followup', item ? 'update' : 'create', item, fields+matchPanel, '업무 저장'));
  if (meeting) showMeetingMatches(dialog.querySelector('form'));
  if (!item && !meeting) {
    const selector=dialog.querySelector('[name=target]');
    const independent=dialog.querySelector('[data-independent-task]');
    const refresh=()=>{
      independent.hidden=!/^(visit|lead)\|/.test(selector.value);
      if (independent.hidden) independent.querySelector('input').checked=false;
    };
    selector.addEventListener('change',refresh);
    refresh();
  }
  if (calendarDue && !item) dialog.querySelector('form').setAttribute('data-calendar-followup', '');
}

function taskContacts(id) {
  const links=new Set(data.quickEntries.filter(e=>e.followupId===id || e.sourceTaskId===id).map(e=>e.id));
  return data.activities.filter(a=>links.has(a.id))
    .sort((a,b)=>activityWhen(b).localeCompare(activityWhen(a))||b.date.localeCompare(a.date));
}

function canReopenTask(item) {
  if (!item || item.status==='대기' || processPhase(item.processRef)==='request') return false;
  if (item.visitPlan) {
    const visit=packVisitById(item.visitId);
    return !item.processRef && visit && visit.disposition!=='종료' && !visitSchedule(visit,true);
  }
  if (item.originKey && item.targetKind==='lead') {
    const lead=getRecord('lead',item.targetId);
    return lead && !lead.dealId && !data.fieldVisits.some(v=>v.leadId===lead.id) &&
      !data.followups.some(t=>t.targetId===lead.id && t.originKey && t.status==='대기');
  }
  return true;
}

function showFollowup(id) {
  const item = workById(id);
  if (!item) return;
  const editable = canEdit(item);
  const linked = followupTargetLink(item);
  const logs=taskContacts(id);
  const related=logs.length?`<section class="section-stack task-contacts">
    <h3 class="subhead">관련 상담 이력 · ${logs.length}건</h3>${activityRows(logs.slice(0,3),true,false)}
    ${logs.length>3?`<details class="record-fold"><summary>이전 상담 ${logs.length-3}건</summary>${activityRows(logs.slice(3),false,false)}</details>`:''}
  </section>`:'';
  const note=item.note && !logs.some(a=>a.text===item.note)?[['업무 메모',item.note]]:[];
  const edit = editable && item.status === '대기' ? action('edit-followup', '업무 수정', '', id) : '';
  const transition = editable && (item.status==='대기' || canReopenTask(item)) ? sampleTaskAction(item) || workflowForm('followup', item.status === '대기' ? 'complete' : 'reopen', item, '', item.status === '대기' ? '완료 처리' : '다시 열기') : '';
  const activeMeeting=item.targetKind==='meeting' && item.status==='대기';
  const peers=activeMeeting?meetingTaskMatches(item,item):[];
  const comparison=peers.length?`<section class="meeting-matches"><strong>중복 의심 · 같은 조건의 다른 업무 ${peers.length}건</strong>
    <p>${editable?'취소하기 전에 유지할 업무를 확인하세요. 취소는 현재 열어 둔 '+shortDate(item.targetId)+' 주 업무에만 적용됩니다.':'등록한 주와 메모를 비교해 담당자에게 확인하세요.'}</p>
    ${peers.map(t=>`<p>${recordLink('followup',t.id,shortDate(t.targetId)+' 주 · '+shortId(t.id))} ${escapeHtml(t.note)}</p>`).join('')}</section>`:'';
  const cancel = editable && activeMeeting
    ? workflowForm('followup', 'cancel', item, '', peers.length?'이 중복 업무 취소':'업무 취소', 'button') : '';
  const label = item.visitId ? '샘플 상담' : item.targetKind === 'meeting' ? '주간 영업회의' : workflowNames[item.targetKind];
  openDialog(item.title, `${label}의 후속 업무 · ${shortId(id)}`, `${quickFollowupLink(item)}${badge(taskLabel(item))}<section class="section-stack">${facts([['기한', shortDate(item.due)], ['담당자', ownerName(item.owner)], ['완료 시각', shortDate(item.completedAt)], ...note])}</section><section class="section-stack">${linked}</section>${comparison}${related}${followupHistory(item)}<div class="form-end">${edit}</div><div class="workflow-actions">${cancel}${transition}</div>`,item.owner);
  if (item.targetKind==='meeting') dialog.querySelector('.dialog-body').dataset.meetingDetail=id;
  if (isProposal) window.addDemoRecordPicker?.('followup', id);
}

function finishFollowupEditor(item) {
  openDialog('후속 업무 완료 기록', item.title, workflowForm('followup', 'complete', item,
    `<p>연결 기록 · ${escapeHtml(followupTargetTitle(item))}</p>`, '완료 저장'));
}

function ticketContractOptions(accountId) {
  return data.contracts.filter(item => item.accountId === accountId).map(item => ({ value: item.id, label: `${item.title} · ${contractLabel(item)}` }));
}

function ticketContractField(accountId, id) {
  return field('연결 계약', select('contractId', ticketContractOptions(accountId), id, 'data-ticket-contract', '연결 없음'));
}

function contractNextStep(item) {
  const label = contractLabel(item);
  const title = ({ 준비: '계약 내용과 시작일 확인', '시작 예정': '계약 시작 확인', 만료: '종료 또는 갱신 여부 확인', 종료: '종료 처리 완료' })[label]
    || (item.renewalOn ? '갱신 범위와 조건 검토' : '갱신 검토일 확인');
  const due = ['준비', '시작 예정'].includes(label) ? item.startsOn
    : label === '만료' ? item.endsOn : item.renewalOn;
  return { title, due: label === '종료' ? '' : due, owner: item.owner, dealId: item.dealId,
    command: label !== '종료' && canEdit(item) ? 'edit-contract' : '', id: item.id };
}

function contractsPage() {
  const { owner, status } = lifecycleListSelection('contracts');
  const today = day();
  const matches = matchingContracts(owner, status, today);
  if (status === renewalReview) matches.sort((a, b) => a.renewalOn.localeCompare(b.renewalOn));
  const rows = matches.map(item => {
    return [recordLink('contract', item.id, item.title), escapeHtml(customer(item.accountId)), badge(contractLabel(item, today)), krw(item.amount),
      escapeHtml(fullDate(item.endsOn)), escapeHtml(fullDate(item.renewalOn)), nextStepCell(contractNextStep(item), 'contract', item.id, false)];
  });
  return heading('계약·갱신', '수주한 거래를 계약으로 등록하고 종료일과 갱신 검토일을 관리하세요.', action('new-contract', '+ 계약 등록', 'primary')) +
    `<section class="panel"><div class="view-top"><span class="muted">계약 ${number.format(matches.length)}건</span><div class="filters">
      ${lifecycleListOwner('contractOwner', owner, '계약 담당자')}
      ${select('contractFilter', lifecycleListSettings.contracts.statuses, status, 'data-lifecycle-list-filter="status" aria-label="계약 상태"', '모든 상태')}
    </div></div>${table(['계약명', '고객사', '상태', '계약 금액', '종료일', '갱신 검토일', '다음 업무'], rows, '조건에 맞는 계약이 없습니다.', ['계약 금액'])}</section>`;
}

function relatedContracts(kind, item) {
  const records = data.contracts.filter(contract => (kind === 'deal' ? contract.dealId : contract.accountId) === item.id);
  const canCreate = kind === 'deal' && item.stage === '수주' && canEdit(item);
  if (!records.length && !canCreate) return '';
  const rows = records.map(contract => [recordLink('contract', contract.id, contract.title), badge(contractLabel(contract)), escapeHtml(fullDate(contract.endsOn))]);
  return `<section class="section-stack"><h3 class="subhead">계약 · ${records.length}건</h3>${rows.length ? table(['계약명', '상태', '종료일'], rows) : ''}${canCreate ? action('new-contract', '+ 계약 등록', 'text', item.id) : ''}</section>`;
}

function approvedQuotes(dealId) {
  return data.quotes.filter(item => item.dealId === dealId && item.status === '승인' && currentQuote(item)).map(item => ({ value: item.id, label: `${item.title} · ${krw(item.total)}` }));
}

function refreshContractAmount(form) {
  const deal = getRecord('deal', form.elements.dealId.value);
  const quote = data.quotes.find(item => item.id === form.elements.quoteId.value);
  const actual=deal && (deal.wonAmount || data.fieldVisits.some(v=>v.dealId===deal.id) || data.packReorders.some(r=>r.dealId===deal.id));
  form.querySelector('[data-contract-amount]').textContent = actual ? '계약 금액 '+krw(Math.round(deal.amount*10000))+' · 수주 확정액' : quote ? `계약 금액 ${krw(quote.total)} · 승인 견적 총액`
    : deal ? `계약 금액 ${krw(deal.amount * 10000)} · 거래 금액` : '수주 거래를 선택하면 계약 금액이 표시됩니다.';
}

function contractEditor(item = null, dealId = '', quoteId = '', due = '') {
  const project=quoteId && data.quotes.find(q=>q.id===quoteId && q.winBasis==='계약 체결' && q.acceptedOn && getRecord('deal',q.dealId).stage!=='수주');
  const deals = data.deals.filter(deal => (project?deal.id===project.dealId:deal.stage==='수주') && canEdit(deal));
  if (!item && !deals.length) {
    openDialog('수주한 거래가 필요합니다', '', '<p class="panel-caption">파이프라인에서 거래를 수주 상태로 저장하면 계약을 등록할 수 있습니다.</p><div class="form-end"><a class="button primary" href="#pipeline">파이프라인 보기</a></div>');
    return;
  }
  const source = item ? getRecord('deal', item.dealId) : getRecord('deal', dealId);
  const available = item ? [] : approvedQuotes(dealId);
  const fields = `<div class="form-grid">${[
    item ? '' : field('수주 거래', select('dealId', deals.map(deal => ({ value: deal.id, label: `${deal.name} · ${customer(deal.accountId)}` })), dealId, 'data-contract-deal required', '거래 선택'), true),
    item ? '' : field('승인 견적', select('quoteId', available, quoteId || (available.length === 1 ? available[0].value : ''), 'data-contract-quote', '거래 금액 사용'), true),
    item ? '' : '<output class="panel-caption full" data-contract-amount aria-live="polite"></output>',
    field('계약명', input('title', item?.title || source?.name, 'required maxlength="80"')),
    field('계약 번호', input('reference', item?.reference, 'maxlength="60"')),
    field('시작일', input('startsOn', item?.startsOn || (due >= day() ? due : day()), 'type="date" required')),
    field('종료일', input('endsOn', item?.endsOn, 'type="date"')),
    field('갱신 검토일', input('renewalOn', item?.renewalOn, 'type="date"')),
    field('계약 상태', select('status', contractStates, item?.status || (project?'유효':'준비'))),
    ownerField(item?.owner || source?.owner), memo('계약 메모', 'note', item?.note),
  ].join('')}</div>`;
  openDialog(item ? '계약 수정' : '계약 등록', '종료일이 있고 갱신 검토일을 비워 두면 종료 30일 전이 설정됩니다.', workflowForm('contract', item ? 'update' : 'create', item, fields, '계약 저장'));
  if (!item) refreshContractAmount(dialog.querySelector('[data-workflow="contract"]'));
}

function showContract(id) {
  const item = contractById(id);
  if (!item) return;
  const relatedTickets = data.tickets.filter(ticket => ticket.contractId === id);
  const rows = relatedTickets.map(ticket => [recordLink('ticket', ticket.id, ticket.title), badge(ticket.status), titleDate(ticket.due)]);
  const log = data.activities.filter(activity => activity.recordId === id);
  const closedAt = getRecord('deal', item.dealId)?.closedAt;
  const details = facts([['시작일', fullDate(item.startsOn)], ['종료일', fullDate(item.endsOn)], ['갱신 검토일', fullDate(item.renewalOn)],
    ['계약 금액', krw(item.amount)], ['담당자', ownerName(item.owner)], ['계약 메모', item.note]]);
  openDialog(item.title, `${customer(item.accountId)} · ${item.reference || shortId(id)}`, `${badge(contractLabel(item))}<section class="section-stack">${details}</section><div class="form-end">${recordLink('deal', item.dealId, '수주 거래 보기')} ${item.quoteId ? recordLink('quote', item.quoteId, '승인 견적 보기') : ''} ${closedAt ? meetingWeekAction(closedAt) : ''} ${canEdit(item) ? action('edit-contract', '계약 수정', '', id) : ''}</div><section class="section-stack"><h3 class="subhead">지원 티켓 · ${rows.length}건</h3>${table(['문의 제목', '상태', '응대 기한'], rows)}</section>${attachmentPanel('contract',id,'계약서·부속 서류',canEdit(item))}${recordFollowups('contract', item)}<section class="section-stack"><h3 class="subhead">계약 변경 이력</h3>${timeline(log)}</section>`,item.owner);
  if (isProposal) window.addDemoRecordPicker?.('contract', id);
}

function workflowForm(kind, action, item, content, label, buttonClass = 'button primary') {
  return `<form data-workflow="${kind}" data-step="${action}" data-id="${item?.id || ''}" data-version="${item?.version || ''}">${content}<p class="form-error" role="alert"></p><div class="form-end"><button class="${buttonClass}" type="submit">${label}</button></div></form>`;
}

function handleLifecycleClick(command, id) {
  switch (command) {
    case 'new-followup': followupEditor(id); break;
    case 'followup': showFollowup(id); break;
    case 'edit-followup': followupEditor('', workById(id)); break;
    case 'new-contract': contractEditor(null, id); break;
    case 'contract': showContract(id); break;
    case 'edit-contract': contractEditor(contractById(id)); break;
    default: return false;
  }
  return true;
}

document.addEventListener('change', event => {
  const control = event.target;
  if (control.matches('form[data-form="new-ticket"] select[name="accountId"]')) {
    control.form.querySelector('[data-ticket-contract]').innerHTML = options(ticketContractOptions(control.value), '', '연결 없음');
    return;
  }
  if (control.hasAttribute('data-contract-deal')) {
    const available = approvedQuotes(control.value);
    control.form.querySelector('[data-contract-quote]').innerHTML = options(available, available.length === 1 ? available[0].value : '', '거래 금액 사용');
    const deal = getRecord('deal', control.value);
    if (deal) {
      control.form.elements.owner.value = deal.owner;
      control.form.elements.owner.dispatchEvent(new Event('change'));
      if (!control.form.elements.title.value) control.form.elements.title.value = deal.name;
    }
    refreshContractAmount(control.form);
    return;
  }
  if (control.hasAttribute('data-contract-quote')) {
    refreshContractAmount(control.form);
    return;
  }
  if (control.hasAttribute('data-lifecycle-list-filter')) {
    const route = currentRoute();
    const filter = control.dataset.lifecycleListFilter;
    if (location.hash.includes('?')) {
      const selection = { ...lifecycleListSelection(route), [filter]: control.value };
      history.replaceState(history.state, '', lifecycleListHref(route, selection.owner, selection.status));
    } else lifecycleListSettings[route][filter] = control.value;
  } else if (control.hasAttribute('data-report-filter')) {
    if (control.name === 'reportMonth') reportMonth = control.value;
    else reportOwner = control.value;
  } else return;
  render();
  main.querySelector(`[name="${control.name}"]`)?.focus();
});

document.addEventListener('submit', async event => {
  const form = event.target;
  const kind = form.dataset.workflow;
  if (!kind) return;
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  if (submit.disabled) return;
  const errorSlot = form.querySelector('.form-error');
  errorSlot.textContent = '';
  const step = form.dataset.step;
  const salesCard = form.closest('[data-sales-followup-panel]');
  const salesPanel = salesCard?.dataset.salesFollowupPanel;
  const workdayReopen = step === 'reopen' && form.closest('.workday-completed-actions');
  if (salesPanel) salesCard.querySelector('[data-sales-followup-feedback]').textContent = '';
  const values = Object.fromEntries(new FormData(form));
  if (form.querySelector('[data-meeting-matches]') && !checkMeetingRegistration(form,values)) return;
  const finish = beginPendingAction(submit, workdayReopen ? '대기로 돌리는 중…' : salesPanel && step === 'complete' ? '완료 처리 중…' : '저장 중…');
  let savedWithoutRefresh = false;
  if (values.target) [values.targetKind, values.targetId] = values.target.split('|');
  if (salesPanel && step === 'update') {
    const item = workById(form.dataset.id);
    values.title = item?.title;
    values.note = item?.note;
  }
  try {
    const endpoint = kind === 'contract' ? '/api/contracts' : '/api/followups';
    const result = await api(endpoint, { action: step, id: form.dataset.id, version: Number(form.dataset.version), values });
    rememberForm(form);
    if (form.hasAttribute('data-calendar-followup')) selectSavedCalendarFollowup(values.due, values.owner || workById(form.dataset.id)?.owner);
    const message = kind === 'contract' ? '계약을 저장했습니다.' : ({
      create: salesPanel ? '후속 업무를 등록했습니다.' : '후속 업무를 저장했습니다.',
      update: salesPanel ? '후속 업무의 담당자와 기한을 저장했습니다.' : '후속 업무를 저장했습니다.',
      reassign: '후속 업무 담당자를 저장했습니다.',
      reschedule: `업무 기한을 ${shortDate(values.due)}로 변경했습니다.`,
      complete: '후속 업무를 완료했습니다.',
      reopen: salesPanel || workdayReopen ? '후속 업무를 다시 대기 상태로 돌렸습니다.' : '후속 업무를 다시 열었습니다.',
      cancel: '후속 업무를 취소했습니다.',
    })[step] || '후속 업무를 저장했습니다.';
    const refreshed = await refreshWorkspace();
    if (salesPanel) {
      savedWithoutRefresh = !refreshed;
      salesFollowupFeedback(salesPanel, refreshed ? message : `${message} 새로고침하면 최신 상태를 확인할 수 있습니다.`, 'success', result.id);
    } else if (step==='complete' && form.closest('.workday-actions')) {
      savedWithoutRefresh=!refreshed;
      notify(refreshed ? message+' 완료한 후속 업무에서 다시 열 수 있습니다.' : message+' 새로고침해 주세요.','success',feedback);
    } else if (step === 'reassign') {
      if (form.isConnected && dialog.open) dialog.close();
      notify(refreshed ? message : `${message} 새로고침하면 최신 상태를 확인할 수 있습니다.`, 'success', feedback);
    } else {
      if (workdayReopen) {
        savedWithoutRefresh = !refreshed;
        if (refreshed && currentRoute() === 'workday') {
          main.querySelector('#workday-completed-title, #workday-selected-title')?.focus({ preventScroll: true });
        }
      }
      showDialogSave(form, refreshed, () => (kind === 'contract' ? showContract : showFollowup)(result.id), message);
    }
  } catch (error) {
    if (error.status===409 && form.querySelector('[data-meeting-matches]')) {
      await refreshWorkspace();
      if(form.isConnected) showMeetingMatches(form);
      showActionError(errorSlot,error);
    } else if (salesPanel && error.status === 409) {
      await refreshWorkspace();
      salesFollowupFeedback(salesPanel, error.message, 'error');
    } else if (workdayReopen && error.status === 409) {
      await refreshWorkspace();
      notify(error.message, 'error', feedback);
    } else showActionError(errorSlot, error);
  } finally {
    finish();
    if (savedWithoutRefresh) submit.disabled = true;
  }
});

function ratio(part, whole) { return whole ? `${(part * 100 / whole).toFixed(1)}%` : '—'; }

function reportCounts(month, owner) {
  const leads = byOwner(data.leads, owner).filter(item => item.date.startsWith(month));
  const closed = byOwner(data.deals, owner).filter(item => item.closedAt?.startsWith(month) && ['수주', '실주'].includes(item.stage));
  const won = closed.filter(item => item.stage === '수주');
  const tickets = byOwner(data.tickets, owner).filter(item => item.createdAt.startsWith(month));
  const responded = tickets.filter(item => item.firstResponseAt);
  const unrespondedLate = tickets.filter(item => !item.firstResponseAt && item.due <= now());
  const onTime = responded.filter(item => item.firstResponseAt.slice(0, 16) <= (item.firstResponseDue || item.due));
  return { leads: leads.length, converted: leads.filter(item => item.dealId).length, closed: closed.length, won: won.length, revenue: total(won),
    tickets: tickets.length, responded: responded.length, breaches: responded.length - onTime.length + unrespondedLate.length, onTime: onTime.length, measured: responded.length + unrespondedLate.length };
}

function reportsPage() {
  const month = reportMonth || day().slice(0, 7);
  const report = reportCounts(month, reportOwner);
  const controls = `<input class="select month-input" type="month" name="reportMonth" value="${escapeHtml(month)}" data-report-filter aria-label="보고 월">${select('reportOwner', owners(), reportOwner, 'data-report-filter aria-label="보고 담당자"', '전체 담당자')}`;
  const rows = data.members.filter(item => !reportOwner || item.id === reportOwner).map(item => {
    const r = reportCounts(month, item.id);
    return [escapeHtml(item.name), `${r.leads}건`, ratio(r.converted, r.leads), `${r.won} / ${r.closed}`, money(r.revenue), `${r.tickets}건`, `${r.breaches}건`, ratio(r.onTime, r.measured)];
  });
  return heading('운영 리포트', '월과 담당자를 선택해 영업 전환과 고객 응대 품질을 확인하세요.', controls) + `<section class="metrics" aria-label="월간 운영 지표">
    ${metric('리드 전환율', ratio(report.converted, report.leads), `접수 ${report.leads}건 중 전환 ${report.converted}건`, 'target', true)}
    ${metric('수주율', ratio(report.won, report.closed), `종료 ${report.closed}건 중 수주 ${report.won}건`, 'chart-no-axes-combined')}
    ${metric('월간 수주액', money(report.revenue), '해당 월에 수주한 거래 금액', 'wallet')}
    ${metric('첫 응대 기한 준수율', ratio(report.onTime, report.measured), `판정 대상 ${report.measured}건 · 지연 ${report.breaches}건`, 'timer')}</section>
    ${packMetrics(month,reportOwner)}<section class="panel">${panelHead('담당자별 지표', '영업과 지원 기록을 같은 기간으로 확인합니다.')}${table(['담당자', '리드 접수', '전환율', '수주 / 종료', '수주액', '티켓 접수', '기한 지연', '기한 준수율'], rows, undefined, ['리드 접수', '전환율', '수주 / 종료', '수주액', '티켓 접수', '기한 지연', '기한 준수율'])}</section>
    <details class="feature report-help"><summary>지표 집계 기준</summary><div class="feature-sources report-notes"><p>리드 전환율은 선택 월에 접수된 리드 중 현재 거래로 전환된 비율입니다. 수주율은 선택 월에 수주 또는 실주로 종료된 거래를 기준으로 계산합니다.</p><p>첫 응대 기한은 응대 시점에 기록된 기한으로 판정합니다. 기존 기록에 당시 기한이 없으면 현재 저장된 기한을 사용합니다. 선택 월에 접수된 티켓 중 최초 응대가 기록됐거나 기한이 지난 티켓을 집계합니다.</p></div></details>`;
}

function benchmarkPanel() {
  const cases = [
    ['메쉬코리아', '영업 단계별 확인 항목과 진행 지침을 관리하고, 대시보드로 거래 계획과 실적을 확인합니다.', '담당자·기한·완료 상태를 가진 후속 업무와 신규 웹 문의의 첫 연락 업무를 추가했습니다.', 'meshkorea'],
    ['패스트파이브', '고객 문의를 받을 때 기존 상담과 계약 현황을 같은 시스템에서 조회합니다.', '수주 거래에 계약과 갱신일을 등록하고, 고객사와 티켓에서 해당 계약을 열 수 있습니다.', 'fastfive'],
    ['티오더', '영업·설치·서비스를 연결하고 상담 이력과 응대 품질을 지표로 관리합니다.', '월별 리드 전환율, 수주율·수주액, 첫 응대 기한 준수율을 담당자별로 확인할 수 있습니다.', 'torder'],
  ];
  return `<section class="panel benchmark-panel">${panelHead('실제 도입 사례와 운영 보완', '2026년 12월 13일 기준 Salesforce가 공개한 고객 사례의 업무 범위입니다.')}${table(['기업', '공개 구축 사례', 'salesINFO 반영'], cases.map(([name, evidence, improvement, slug]) => [`<a class="source-link" href="https://www.salesforce.com/kr/customer-stories/${slug}/" target="_blank" rel="noopener noreferrer">${name} 사례</a>`, escapeHtml(evidence), escapeHtml(improvement)]))}<p class="panel-caption benchmark-caption">추가 비교 범위에는 채널별 자동 수집, 현장 배차, 외부 시스템 연동, 조직별 세부 권한이 포함됩니다.</p></section>`;
}
