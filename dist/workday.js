'use strict';

const workdayTypes = {
  'pack-visit': '방문·샘플', 'pack-purchase':'납품 일정',
  followup: '후속 업무', lead: '리드 연락', deal: '거래 마감', quote: '견적 승인·후속', contract: '계약 갱신', ticket: '첫 응대',
};
const workdayPeriods = {
  overdue: '기한 경과',
  today: '오늘 마감',
  review: '일정 미정·검토',
  upcoming: '향후 7일',
  later: '이후 일정',
};
const workdayDayMs = 86_400_000;
const workdayViewKey = 'salesinfo.workdayView';
const workdayCalendarSpanKey = 'salesinfo.workdayCalendarSpan';
const workdayWeekdays = ['월', '화', '수', '목', '금', '토', '일'];
const workdayMonthLabel = new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', year: 'numeric', month: 'long' });
let workdayOwner = 'mine';
let workdayType = '';
let workdayPeriod = '';
let workdayView = 'list';
let groupWorkByDeal = false;
let workdayCompleted = false;
let workdayCalendarSpan = 'month';
let workdayCalendarDate = '';
let workdayDrag = null;
let workdayDropTarget = null;
let workdayMovePending = false;
let workdaySuppressClick = false;
let followupSyncPending = false;
let followupSyncQueued = false;
let followupChannel;
try {
  followupChannel = new BroadcastChannel('salesinfo.followups');
} catch {
  // When cross-tab messages are unavailable, the scheduled check still updates the workday.
}

try {
  if (localStorage.getItem(workdayViewKey) === 'calendar') workdayView = 'calendar';
  if (localStorage.getItem(workdayCalendarSpanKey) === 'week') workdayCalendarSpan = 'week';
} catch {
  // The view can still be changed for this tab when browser storage is unavailable.
}

function rememberWorkdayPreference(key, value) {
  try { localStorage.setItem(key, value); } catch {
    // The current tab retains the selection even when it cannot be saved.
  }
}

function classifyWorkdayDue(due, clock, today, weekEnd) {
  if (!due) return 'review';
  if (due.length > 10 ? due <= clock : due < today) return 'overdue';
  if (due.slice(0, 10) === today) return 'today';
  return due.slice(0, 10) <= weekEnd ? 'upcoming' : 'later';
}

function canMoveCalendarFollowup(item) {
  if (item?.status !== '대기' || !canEdit(item)) return false;
  if (!item.originKey) return true;
  const lead = item.targetKind === 'lead' && getRecord('lead', item.targetId);
  return Boolean(lead && !lead.dealId && canEdit(lead));
}

function workdayFollowup(item) {
  return { kind: 'followup', id: item.id, title: item.title, owner: item.owner, due: item.due,
    context: item.targetKind==='deal' && !quickVisitForTask(item.id)
      ? customer(item.accountId)+' · '+followupTargetTitle(item) : followupTargetTitle(item), completedAt: item.completedAt, version: item.version,
    visitId:item.visitId, canMove: canMoveCalendarFollowup(item) };
}

function leadSchedules() {
  const intakeByLead = new Map(data.followups.filter(item => item.originKey && item.targetKind === 'lead').map(item => [item.targetId, item]));
  const firstCalls = new Map(data.followups.filter(t=>leadFirstContact(t,t.targetId)).map(t=>[t.targetId,t]));
  const quickLeads = new Set();
  for (const link of data.quickEntries || []) {
    if (link.targetKind !== 'lead' || link.independent || !link.followupId || quickLeads.has(link.targetId)) continue;
    const task = workById(link.followupId);
    if (task) intakeByLead.set(link.targetId,task);
    quickLeads.add(link.targetId);
  }
  // A pending first contact takes precedence over older, completed calls even
  // if the prior appointment had a later due date.
  for (const task of data.followups) {
    if (task.status==='대기' && leadFirstContact(task,task.targetId)) {
      intakeByLead.set(task.targetId,task);
      firstCalls.set(task.targetId,task);
    }
  }
  const visited=new Set(data.fieldVisits.map(v=>v.leadId));
  const unconverted=data.leads.filter(l=>!visited.has(l.id) && !l.dealId && l.status!=='전환 완료');
  // A new promise made after a first call is a separate next step.
  const firstContacts=unconverted.filter(l=>l.status==='신규' &&
    (firstCalls.get(l.id) || intakeByLead.get(l.id))?.status!=='완료');
  const activeLeads = unconverted.filter(item => {
    const intake = intakeByLead.get(item.id);
    return !intake || (intake.status !== '대기' && item.followUp && item.followUp !== intake.due);
  });
  return { firstContacts, activeLeads };
}

function workdayItems(today) {
  const tasks = matchingFollowups('', '대기', today);
  const {activeLeads} = leadSchedules();
  const dealOwners = new Map(data.deals.map(item => [item.id, item.owner]));
  return [
    ...tasks.map(t=>t.kind ? t : workdayFollowup(t)),
    ...activeLeads.map(item => ({ kind: 'lead', id: item.id, title: item.name, owner: item.owner, due: item.followUp, context: item.company })),
    ...openDeals(data.deals).filter(d=>!data.fieldVisits.some(v=>v.dealId===d.id)).map(item => ({ kind: 'deal', id: item.id, title: item.name, owner: item.owner, due: item.close, context: customer(item.accountId) })),
    ...reviewQueue()
      .map(item => ({ kind: 'quote', id: item.id, title: (approvalInfo(item).retry?'재요청 · ':'')+quoteDisplayName(item), owner: dealOwners.get(item.dealId), due: '', context: [item.customerName,krw(item.total),approvalInfo(item).actor+' 요청',shortDate(approvalInfo(item).at),approvalInfo(item).wait+' 대기'].join(' · ') })),
    ...data.contracts.filter(item => item.status === '유효' && item.renewalOn && item.startsOn <= today && (!item.endsOn || item.endsOn >= today))
      .map(item => ({ kind: 'contract', id: item.id, title: item.title, owner: item.owner, due: item.renewalOn, context: customer(item.accountId) })),
    ...data.tickets.filter(responseDue)
      .map(item => ({ kind: 'ticket', id: item.id, title: item.title, owner: item.owner, due: item.due, context: customer(item.accountId) })),
  ];
}

function calendarRecordLink(item, className) {
  const id = escapeHtml(item.id);
  const title = escapeHtml(item.stage ? `${item.stage} · ${item.title}` : item.title);
  const drag = item.canMove ? `data-workday-drag="${id}"` : '';
  return `<button type="button" class="${className}" data-action="${item.kind}" data-id="${id}" title="${title}" ${drag}>${title}</button>`;
}

function workdayStatus(item, completed = workdayCompleted) {
  if (completed) return '완료';
  if (item.kind === 'quote') return item.state || '승인 대기';
  return item.period === 'review' ? '일정 미정' : workdayPeriods[item.period];
}

function workdayRow(item, calendarActions, completed) {
  const status = badge(workdayStatus(item, completed));
  const ownerLabel = item.kind === 'quote' && !item.state ? '거래 담당' : '담당';
  const movable = calendarActions && item.canMove;
  const record = movable ? calendarRecordLink(item, 'row-link') : recordLink(item.kind, item.id, item.title);
  const task=item.kind==='followup' && !completed && workById(item.id);
  const actions=task && canEdit(task) ? `<div class="workday-actions">
    ${quickFollowupLink(task,true)}
    ${sampleTaskAction(task) || workflowForm('followup','complete',task,'','완료','button')}
    ${item.canMove?`<button type="button" class="button" data-workday-edit-due="${escapeHtml(item.id)}">기한 변경</button>`:''}
  </div>`:'';
  const reassign = item.canMove && hasTeamEdit() ? `<button type="button" class="workday-row-action" data-workday-edit-owner="${escapeHtml(item.id)}">담당자 변경</button>` : '';
  const timing = completed ? `<span>${item.completedAt ? `완료 ${escapeHtml(fullDate(item.completedAt))}` : '완료일 미기록'}</span>
    <span class="row-sub">기한 ${escapeHtml(fullDate(item.due))}</span>` : titleDate(item.due);
  const state = completed ? `<div class="workday-completed-actions">${status}
    ${item.kind==='followup' && canEdit(item) && canReopenTask(workById(item.id)) ? workflowForm('followup', 'reopen', item, '', '다시 대기로', 'button') : ''}</div>`
    : status;
  return `<li class="workday-row">
    <div class="workday-record">${record}${item.stage ? badge(item.stage) : ''}${item.context ? `<span class="row-sub">${escapeHtml(item.context)}</span>` : ''}
      ${actions || (item.kind==='followup' ? followupHistory(item) : '')}</div>
    <span class="workday-type">${item.kind==='quote' && item.state ? '견적 후속' : workdayTypes[item.kind]}</span>
    <span class="workday-owner">${ownerLabel} ${escapeHtml(ownerName(item.owner))}${reassign}</span>
    <span class="workday-date${completed ? ' workday-completed-date' : ''}">${timing}</span>
    ${state}
  </li>`;
}

function workdayRows(items, empty, calendarActions = false, completed = workdayCompleted) {
  return items.length ? `<ul class="workday-list">${items.map(item => workdayRow(item, calendarActions, completed)).join('')}</ul>` : `<p class="empty">${empty}</p>`;
}

function compareWorkdayDates(a, b) {
  return (a.due || '').localeCompare(b.due || '') || a.title.localeCompare(b.title, 'ko');
}

function compareWorkdayCompletions(a, b) {
  return (b.completedAt || '').localeCompare(a.completedAt || '') || compareWorkdayDates(a, b);
}

function workdayCompletedList(items) {
  return `<section class="panel workday-panel" aria-labelledby="workday-completed-title">
    <div class="view-top workday-list-top"><h2 id="workday-completed-title" tabindex="-1">완료한 후속 업무 <span class="muted">${items.length}건</span></h2></div>
    ${workdayRows(items.sort(compareWorkdayCompletions), '완료한 후속 업무가 없습니다.')}
  </section>`;
}

function workdayDealGroups(items) {
  if(!items.length)return workdayRows(items,'선택한 조건에 해당하는 업무가 없습니다.');
  const tasks=new Map(data.followups.map(t=>[t.id,t]));
  const deals=new Map(data.deals.map(d=>[d.id,d]));
  const groups=Map.groupBy(items,item=>{
    if(item.kind==='deal')return item.id;
    if(item.kind==='pack-purchase')return item.targetId;
    if(item.kind==='quote')return data.quotes.find(q=>q.id===item.id)?.dealId||'';
    if(item.kind==='pack-visit')return packVisitById(item.id)?.dealId||'';
    if(item.kind==='followup'){
      const t=tasks.get(item.id);
      return t?.targetKind==='deal'?t.targetId:quickVisitForTask(item.id)?.dealId||'';
    }
    return '';
  });
  return [...groups].map(([id,items])=>{
    const deal=deals.get(id);
    const title=deal?customer(deal.accountId)+' · '+deal.name:'기타 일정';
    return `<details open class="workday-deal-group"><summary>${escapeHtml(title)}
      ${deal?badge(deal.stage):''}<small>${items.length}건</small></summary>
      ${workdayRows(deal?items.map(t=>({...t,context:''})):items,'')}</details>`;
  }).join('');
}

function workdayList(items) {
  const periods = Object.keys(workdayPeriods);
  const grouped = Map.groupBy(items, item => item.period);
  const matches = items.filter(item => workdayPeriod === 'all' || (workdayPeriod ? item.period === workdayPeriod : item.period !== 'later'))
    .sort((a, b) => periods.indexOf(a.period) - periods.indexOf(b.period) || compareWorkdayDates(a, b));
  const cards = periods.filter(key => key !== 'later').map(key => {
    const label = workdayPeriods[key];
    return `<button type="button" class="workday-card ${toneByStatus.get(label)}" data-workday-period="${key}"${activeClass(workdayPeriod === key)}>
      <span>${label}</span><strong>${grouped.get(key)?.length || 0}<small>건</small></strong>
    </button>`;
  }).join('');
  const listTitle = workdayPeriods[workdayPeriod] || (workdayPeriod === 'all' ? '전체 일정' : '우선 처리 목록');
  return `<div class="workday-cards" role="group" aria-label="업무 기한별 필터">${cards}</div>
    <section class="panel workday-panel" aria-labelledby="workday-list-title">
      <div class="view-top workday-list-top"><div><h2 id="workday-list-title">${listTitle} <span class="muted">${matches.length}건</span></h2>
      ${workdayOwner === 'mine' && hasTeamEdit() && (!workdayType || workdayType === 'quote') ? '<p class="panel-caption">공동 검토와 내게 지정된 견적을 표시합니다.</p>' : ''}</div>
      <div class="workday-list-switch"><button type="button" class="button" data-group-deal${activeClass(groupWorkByDeal)}>거래별 보기</button><button type="button" class="button" data-workday-period="all"${activeClass(workdayPeriod === 'all')}>전체 일정</button></div></div>
      ${groupWorkByDeal?workdayDealGroups(matches):workdayRows(matches, '선택한 조건에 해당하는 업무가 없습니다.')}
    </section>`;
}

function workdayMonthStart(date, offset = 0) {
  const start = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  start.setUTCMonth(start.getUTCMonth() + offset);
  return start;
}

function workdayCalendarDay(date, entries, today, selected, weekday = '') {
  const dateNumber = Number(date.slice(-2));
  const limit = weekday ? 5 : 2;
  const previews = entries.slice(0, limit).map(item => calendarRecordLink(item, `workday-preview ${toneByStatus.get(item.stage || workdayStatus(item))}`)).join('');
  const summary = `${shortDate(date)} ${workdayCompleted ? '완료 업무' : '업무'} ${entries.length}건`;
  return `<div class="workday-day${date === selected ? ' workday-day-selected' : ''}"${workdayCompleted ? '' : ` data-workday-drop="${date}"`}>
    <div class="workday-day-top"><button type="button" class="workday-day-select" data-workday-day="${date}" aria-label="${summary}"${activeClass(date === selected)}${date === today ? ' aria-current="date"' : ''}>
    <time datetime="${date}">${dateNumber}</time>${weekday ? `<span class="workday-week-date">${shortDate(date)} (${weekday})</span>` : ''}${entries.length ? `<span class="workday-day-count">${entries.length}건</span>` : ''}</button>
    ${workdayCompleted ? '' : `<button type="button" class="workday-day-add" data-workday-add="${date}" aria-label="${shortDate(date)} 후속 업무 추가" title="후속 업무 추가">+</button>`}</div>
    <div class="workday-previews">${previews}${entries.length > limit ? `<button type="button" class="workday-more" data-workday-day="${date}" aria-label="${summary} 모두 보기">외 ${entries.length - limit}건</button>` : ''}</div>
  </div>`;
}

function workdayCalendar(items, today) {
  const selected = workdayCalendarDate || today;
  const weekly = workdayCalendarSpan === 'week';
  const first = weekly ? calendarMonday(selected) : `${selected.slice(0, 7)}-01`;
  const next = weekly ? shiftCalendarDate(first, 7) : workdayMonthStart(selected, 1).toISOString().slice(0, 10);
  const leading = weekly ? 0 : (new Date(first).getUTCDay() + 6) % 7;
  const days = (Date.parse(next) - Date.parse(first)) / workdayDayMs;
  const title = weekly ? calendarDateRange(first, shiftCalendarDate(next, -1)) : workdayMonthLabel.format(new Date(first));
  const unit = weekly ? '주' : '달';
  const calendarDate = item => (workdayCompleted ? item.completedAt : item.due)?.slice(0, 10);
  const compare = workdayCompleted ? compareWorkdayCompletions : compareWorkdayDates;
  const periodItems = items.filter(item => {
    const date = calendarDate(item);
    return date && date >= first && date < next;
  }).sort(compare);
  const byDate = Map.groupBy(periodItems, calendarDate);
  const selectedItems = byDate.get(selected) || [];
  const unscheduled = items.filter(item => !calendarDate(item)).sort(compare);
  const emptyDay = '<span class="workday-day-empty" aria-hidden="true"></span>';
  const dateCells = Array.from({ length: days }, (_, i) => {
    const date = shiftCalendarDate(first, i);
    return workdayCalendarDay(date, byDate.get(date) || [], today, selected, weekly ? workdayWeekdays[i] : '');
  }).join('');
  const weekdays = workdayWeekdays.map(label => `<span class="workday-weekday" aria-hidden="true">${label}</span>`).join('');
  return `<div class="workday-calendar-layout${weekly ? ' workday-week-layout' : ''}"><section class="panel workday-calendar" aria-labelledby="workday-calendar-title">
    <div class="view-top workday-calendar-top"><div><h2 id="workday-calendar-title">${title}</h2>
    <p class="panel-caption">${workdayCompleted ? `완료일 기준 ${periodItems.length}건` : `기한이 있는 업무 ${periodItems.length}건 · 날짜의 +로 등록하거나 후속 업무를 끌어 기한을 변경하세요.`}</p></div>
    <div class="workday-calendar-controls"><div class="workday-view-options" role="group" aria-label="캘린더 보기 방식">
    <button type="button" class="button" data-workday-span="month"${activeClass(!weekly)}>월간</button>
    <button type="button" class="button" data-workday-span="week"${activeClass(weekly)}>주간</button></div>
    <div class="filters" role="group" aria-label="캘린더 이동"><button type="button" class="button" data-workday-calendar-nav="previous">이전 ${unit}</button>
    <button type="button" class="button" data-workday-calendar-nav="today">오늘</button>
    <button type="button" class="button" data-workday-calendar-nav="next">다음 ${unit}</button></div></div></div>
    <div class="workday-calendar-grid${weekly ? ' workday-week-grid' : ''}">${weekdays}${emptyDay.repeat(leading)}${dateCells}${emptyDay.repeat((7 - (leading + days) % 7) % 7)}</div>
  </section><div class="workday-calendar-side">
  <section class="panel workday-panel workday-calendar-details" aria-labelledby="workday-selected-title" aria-live="polite">
    <div class="view-top workday-list-top workday-selected-top"><h2 id="workday-selected-title" tabindex="-1">${shortDate(selected)} ${workdayCompleted ? '완료한 후속 업무' : '업무'} <span class="muted">${selectedItems.length}건</span></h2>
    ${workdayCompleted ? '' : `<button type="button" class="button" data-workday-add="${selected}">+ 후속 업무</button>`}</div>
    ${workdayRows(selectedItems, workdayCompleted ? '이 날짜에 완료한 후속 업무가 없습니다.' : '이 날짜에 예정된 업무가 없습니다.', true)}
  </section>
  ${unscheduled.length ? `<section class="panel workday-panel workday-calendar-details" aria-labelledby="workday-unscheduled-title">
    <div class="view-top workday-list-top"><div><h2 id="workday-unscheduled-title" tabindex="-1">${workdayCompleted ? '완료일 미기록' : '일정 미정·승인 대기'} <span class="muted">${unscheduled.length}건</span></h2>
    ${!workdayCompleted && workdayOwner === 'mine' && unscheduled.some(item => item.kind === 'quote' && !item.state) ? '<p class="panel-caption">공동 검토와 내게 지정된 견적을 표시합니다.</p>' : ''}</div></div>
    ${workdayRows(unscheduled, '')}
  </section>` : ''}</div></div>`;
}

function workdayContent() {
  const clock = now();
  const today = clock.slice(0, 10);
  const weekEnd = shiftCalendarDate(today, 7);
  const owner = workdayOwner === 'mine' ? data.user.id : workdayOwner;
  if (workdayCompleted) {
    const completed = matchingFollowups(owner,'완료',today).map(t=>t.kind ? t : workdayFollowup(t));
    return workdayView === 'calendar' ? workdayCalendar(completed, today) : workdayCompletedList(completed);
  }
  const items = workdayItems(today)
    .filter(item => (!owner || item.owner === owner || (workdayOwner === 'mine' && item.kind === 'quote' && !item.state)) &&
      (!workdayType || item.kind === workdayType || (workdayType==='pack-visit' && item.visitId) ||
        (workdayType==='followup' && item.status==='대기')))
    .map(item => ({ ...item, period: classifyWorkdayDue(item.due, clock, today, weekEnd) }));
  return workdayView === 'calendar' ? workdayCalendar(items, today) : workdayList(items);
}

document.addEventListener('click',event=>{
  const link=event.target.closest('[data-overview-workday],[data-my-workday]');
  if (!link) return;
  // A named owner scopes approvals by deal. "My work" also carries reviews
  // assigned to me on other people's deals.
  workdayOwner=link.hasAttribute('data-my-workday') || (!hasTeamEdit() && filters.overview===data.user.id)
    ? 'mine' : filters.overview;
  workdayCompleted=false;
  workdayPeriod=workdayType='';
  workdayView='list';
},true);

function workdayPage() {
  const scope = [{ value: 'mine', label: '내 업무' }, { value: '', label: '팀 전체' },
    ...owners().filter(item => hasTeamEdit() || item.value !== data.user.id)];
  const types = Object.entries(workdayTypes).map(([value, label]) => ({ value, label }));
  const controls = `<div class="workday-view-options" role="group" aria-label="오늘 할 일 보기 방식">
    <button type="button" class="button" data-workday-view="list"${activeClass(workdayView === 'list')}>목록</button>
    <button type="button" class="button" data-workday-view="calendar"${activeClass(workdayView === 'calendar')}>캘린더</button>
    </div><div class="workday-view-options" role="group" aria-label="업무 상태 보기">
      <button type="button" class="button" data-workday-status="active"${activeClass(!workdayCompleted)}>진행 중</button>
      <button type="button" class="button" data-workday-status="completed"${activeClass(workdayCompleted)}>완료한 후속 업무</button>
    </div>${select('workdayOwner', scope, workdayOwner, 'data-workday-filter aria-label="업무 범위"')}
    ${workdayCompleted ? '' : select('workdayType', types, workdayType, 'data-workday-filter aria-label="업무 유형"', '모든 유형')}`;
  return heading('오늘 할 일', '기한이 지난 업무와 오늘 할 연락부터 확인하고 상담·완료·기한 변경을 바로 처리하세요.', '', `${shortDate(day())} · 한국 시간`) +
    `<div class="view-controls" role="group" aria-label="업무 목록 보기 및 필터">${controls}</div>${hasTeamEdit()?approvalPanel({summaryOnly:true,owner:workdayOwner==='mine'?'':workdayOwner}):''}<div data-live-followups>${workdayContent()}</div>`;
}

function broadcastFollowupChange() {
  followupChannel?.postMessage('followups-changed');
}

async function syncFollowupViews(fromAnotherTab = false) {
  // The public demo loads app.js only after its browser storage is ready.
  if (typeof currentRoute !== 'function') return;
  const route = currentRoute();
  const content = main.querySelector('[data-live-followups]');
  const detail=dialog.open ? dialog.querySelector('[data-meeting-detail]') : null;
  const summary = route === 'overview' || route === 'alerts' || route === 'weekly' || Boolean(detail);
  if ((!content && !summary && !fromAnotherTab) || content?.querySelector('.sales-followup-editor[open]') || workspaceState !== 'ready' ||
      (!fromAnotherTab && document.hidden) || workspaceLoads || workdayDrag || workdayMovePending) return;
  if (followupSyncPending) {
    followupSyncQueued ||= fromAnotherTab;
    return;
  }

  const snapshot = data;
  followupSyncPending = true;
  try {
    const result = await api(`/api/followups/sync?revision=${encodeURIComponent(snapshot.followupRevision || '')}`);
    if (snapshot !== data || workspaceLoads || currentRoute() !== route) return;
    if ((route==='weekly' || detail) && result.followups &&
        result.viewer.id===snapshot.user.id && result.viewer.role===snapshot.user.role) {
      // Preserve unsaved minutes. Only redraw an unchanged detail view, never
      // replace an editor the user opened while the refresh was in flight.
      if (document.querySelector('[data-pending]')) return;
      const id=detail?.dataset.meetingDetail;
      const before=id && workById(id);
      const ok=await refreshWorkspace();
      if (ok && id && dialog.open && detail.isConnected && !changedForms(dialog).length &&
          !dialog.querySelector('[data-pending]') && before?.version!==workById(id)?.version) {
        showFollowup(id);
      }
      return;
    }
    const relatedChanged = result.revision.split(':')[3] !== snapshot.followupRevision?.split(':')[3];
    if (relatedChanged || snapshot.date.slice(0,10)!==day() ||
        result.viewer.id !== snapshot.user.id || result.viewer.role !== snapshot.user.role ||
        (result.followups && (summary || !content))) {
      quoteSyncNeeded = true;
      syncQuoteChanges();
      return;
    }
    const currentContent = main.querySelector('[data-live-followups]');
    if (!result.followups || !currentContent || currentContent.querySelector('.sales-followup-editor[open]') ||
        workdayDrag || workdayMovePending) return;

    const focused = document.activeElement;
    const focusSelector = currentContent.contains(focused) ? focused.getAttributeNames()
      .filter(name => name === 'name' || name.startsWith('data-'))
      .map(name => `[${name}="${CSS.escape(focused.getAttribute(name))}"]`).join('') : '';
    const intakeLeads = new Map(result.intakeLeads.map(item => [item.id, item]));
    const leads = snapshot.leads.map(item => {
      const incoming = intakeLeads.get(item.id);
      return incoming?.version > item.version && incoming.accountId === item.accountId && incoming.dealId === item.dealId ? incoming : item;
    });
    data = { ...snapshot, leads, followups: result.followups, followupRevision: result.revision };
    updateAlertBadge();
    if (route === 'sales-flow') {
      if (!refreshSalesFollowupSummary(currentContent)) return;
    } else if (route === 'workday') {
      const histories = openedFollowupHistories(currentContent);
      currentContent.innerHTML = workdayContent();
      restoreFollowupHistories(currentContent, histories);
    } else currentContent.innerHTML = followupsContent();
    if (focusSelector) (currentContent.querySelector(focusSelector) || main).focus({ preventScroll: true });
  } catch (error) {
    if (error.status === 401 || error.status === 403) await refreshWorkspace();
  } finally {
    followupSyncPending = false;
    if (followupSyncQueued) {
      followupSyncQueued = false;
      void syncFollowupViews(true);
    }
  }
}

followupChannel?.addEventListener('message', event => {
  if (event.data==='quotes-changed') {
    quoteSyncNeeded=true;
    if (dialog.open) notify('다른 탭에서 업무가 변경됐습니다. 창을 닫으면 최신 상태로 갱신합니다.');
    syncQuoteChanges();
  }
  if (event.data === 'followups-changed') void syncFollowupViews(true);
});
window.addEventListener('focus', () => void syncFollowupViews());
document.addEventListener('visibilitychange', () => void syncFollowupViews());
// Other browser sessions pick up changes while an affected view is open.
setInterval(() => void syncFollowupViews(), 5000);

function selectSavedCalendarFollowup(due, owner) {
  if (currentRoute() !== 'workday' || workdayView !== 'calendar') return;
  workdayCalendarDate = due;
  if (workdayType) workdayType = 'followup';
  const selected = workdayOwner === 'mine' ? data.user.id : workdayOwner;
  if (selected && owner && selected !== owner) workdayOwner = '';
}

function editWorkdayFollowupDue(id) {
  const item = workById(id);
  if (!canMoveCalendarFollowup(item)) return;
  const dateField = field('새 기한', input('due', item.due, 'type="date" required'));
  openDialog('후속 업무 기한 변경', item.title, workflowForm('followup', 'reschedule', item, dateField+scheduleReasonField(), '기한 저장'));
  dialog.querySelector('form').setAttribute('data-calendar-followup', '');
}

function editWorkdayFollowupOwner(id) {
  const item = workById(id);
  if (!hasTeamEdit() || !canMoveCalendarFollowup(item)) return;
  if (item.visitPlan) return packEditVisit(packVisitById(item.visitId));
  const caption = item.originKey ? `${item.title} · 연결된 리드의 담당자도 변경됩니다.` : item.title;
  const fields = `<div class="form-grid">${ownerField(item.owner)}</div>`;
  openDialog('후속 업무 담당자 변경', caption, workflowForm('followup', 'reassign', item, fields, '담당자 저장'));
}

function showWorkdayDropTarget(target = null) {
  if (workdayDropTarget === target) return;
  workdayDropTarget?.classList.remove('workday-drop-target');
  workdayDropTarget = target;
  target?.classList.add('workday-drop-target');
}

function endWorkdayDrag() {
  workdayDrag?.source.classList.remove('workday-dragging');
  workdayDrag?.preview?.remove();
  workdayDrag = null;
  showWorkdayDropTarget();
}

function workdayDropCell(event, item) {
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-workday-drop]');
  return target?.dataset.workdayDrop === item.due ? null : target;
}

async function saveCalendarDrop(item, due) {
  workdayMovePending = true;
  notify('업무 기한을 저장하는 중입니다…', 'pending', feedback);
  try {
    await api('/api/followups', { action: 'reschedule', id: item.id, version: item.version, values: { due } });
    selectSavedCalendarFollowup(due, item.owner);
    if (await refreshWorkspace()) {
      main.querySelector(`[data-workday-day="${due}"]`)?.focus({ preventScroll: true });
      notify(`업무 기한을 ${shortDate(due)}로 변경했습니다.`, 'success', feedback);
    } else notify('업무 기한을 저장했습니다. 새로고침해서 확인해 주세요.', 'success', feedback);
  } catch (error) {
    if (error.status === 409 || !error.status) await refreshWorkspace();
    notify(error.message, 'error', feedback);
  } finally {
    workdayMovePending = false;
  }
}

document.addEventListener('pointerdown', event => {
  workdaySuppressClick = false;
  const source = event.target.closest('[data-workday-drag]');
  if (!source || workdayMovePending || event.button !== 0 || event.pointerType === 'touch') return;
  const item = workById(source.dataset.workdayDrag);
  if (!canMoveCalendarFollowup(item)) return;
  endWorkdayDrag();
  workdayDrag = { source, item, pointer: event.pointerId, x: event.clientX, y: event.clientY, preview: null };
});

document.addEventListener('pointermove', event => {
  const drag = workdayDrag;
  if (!drag || drag.pointer !== event.pointerId) return;
  if (!drag.preview) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    drag.source.setPointerCapture(event.pointerId);
    drag.source.classList.add('workday-dragging');
    drag.preview = document.createElement('div');
    drag.preview.className = 'workday-drag-preview';
    drag.preview.setAttribute('aria-hidden', 'true');
    drag.preview.textContent = drag.item.title;
    document.body.append(drag.preview);
  }
  event.preventDefault();
  drag.preview.style.transform = `translate(${event.clientX + 12}px, ${event.clientY + 12}px)`;
  showWorkdayDropTarget(workdayDropCell(event, drag.item));
});

document.addEventListener('pointerup', event => {
  const drag = workdayDrag;
  if (!drag || drag.pointer !== event.pointerId) return;
  const moved = drag.preview || Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 6;
  const due = moved ? workdayDropCell(event, drag.item)?.dataset.workdayDrop : '';
  endWorkdayDrag();
  if (!moved) return;
  workdaySuppressClick = true;
  event.preventDefault();
  if (due) saveCalendarDrop(drag.item, due);
});

document.addEventListener('pointercancel', event => {
  if (workdayDrag?.pointer === event.pointerId) endWorkdayDrag();
});
window.addEventListener('blur', endWorkdayDrag);
document.addEventListener('click', event => {
  if (!workdaySuppressClick || event.detail === 0) return;
  workdaySuppressClick = false;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);

document.addEventListener('click', event => {
  const control = event.target.closest('[data-group-deal], [data-workday-period], [data-workday-view], [data-workday-status], [data-workday-span], [data-workday-day], [data-workday-calendar-nav], [data-workday-add], [data-workday-edit-due], [data-workday-edit-owner]');
  if (!control) return;
  if (control.dataset.workdayAdd) {
    followupEditor('', null, control.dataset.workdayAdd);
    return;
  }
  if (control.dataset.workdayEditDue) {
    editWorkdayFollowupDue(control.dataset.workdayEditDue);
    return;
  }
  if (control.dataset.workdayEditOwner) {
    editWorkdayFollowupOwner(control.dataset.workdayEditOwner);
    return;
  }
  const { workdayPeriod: period, workdayView: view, workdayStatus: status, workdaySpan: span,
    workdayDay: date, workdayCalendarNav: move } = control.dataset;
  let focus;
  if (control.hasAttribute('data-group-deal')) {
    groupWorkByDeal=!groupWorkByDeal;
    focus='[data-group-deal]';
  } else if (period) {
    workdayPeriod = workdayPeriod === period ? '' : period;
    focus = `[data-workday-period="${period}"]`;
  } else if (view) {
    workdayView = view;
    rememberWorkdayPreference(workdayViewKey, view);
    focus = `[data-workday-view="${view}"]`;
  } else if (status) {
    workdayCompleted = status === 'completed';
    focus = `[data-workday-status="${status}"]`;
  } else if (span) {
    workdayCalendarSpan = span;
    rememberWorkdayPreference(workdayCalendarSpanKey, span);
    focus = `[data-workday-span="${span}"]`;
  } else if (date) {
    workdayCalendarDate = date;
    focus = `[data-workday-day="${date}"]`;
  } else {
    const today = day();
    const current = workdayCalendarDate || today;
    const offset = move === 'previous' ? -1 : 1;
    if (move === 'today') workdayCalendarDate = today;
    else if (workdayCalendarSpan === 'week') workdayCalendarDate = shiftCalendarDate(current, 7 * offset);
    else {
      const first = workdayMonthStart(current, offset).toISOString().slice(0, 10);
      workdayCalendarDate = first.slice(0, 7) === today.slice(0, 7) ? today : first;
    }
    focus = `[data-workday-calendar-nav="${move}"]`;
  }
  render();
  main.querySelector(focus)?.focus({ preventScroll: true });
  if (date && event.detail > 0 && matchMedia('(max-width: 640px)').matches) {
    main.querySelector('#workday-selected-title')?.scrollIntoView({ block: 'nearest' });
  }
});

document.addEventListener('change', event => {
  const control = event.target;
  if (!control.hasAttribute('data-workday-filter')) return;
  if (control.name === 'workdayOwner') workdayOwner = control.value;
  else workdayType = control.value;
  render();
  main.querySelector(`[name="${control.name}"]`)?.focus();
});
