'use strict';

const main = document.querySelector('main');
const dialog = document.querySelector('dialog');
const feedback = document.querySelector('#feedback');
const profile = document.querySelector('#profile');
const isProposal = document.querySelector('meta[name="salesinfo-mode"]')?.content === 'proposal';
const proposalHiddenRoutes = new Set(['login', 'signup', 'signup-pending', 'staff', 'enrollment']);
const sidebar = document.querySelector('#sidebar');
const sidebarGroups = sidebar.querySelector('.sidebar-groups');
const routes = {
  'pack-orders': '고객 발주·재주문',
  'field-sales': '방문·샘플 영업',
  overview: '영업 현황', workday: '오늘 할 일', leads: '리드', accounts: '고객사', pipeline: '파이프라인',
  tickets: '지원 티켓', activities: '활동', analysis: 'Salesforce 기능 분석',
  intake: '웹 문의', quotes: '견적·승인', alerts: '업무 알림',
  followups: '후속 업무', contracts: '계약·갱신', reports: '운영 리포트', weekly: '주간 영업회의', admin: '운영 관리', staff: '사용자 관리', login: '이메일 로그인',
  enrollment: '가입 관리', 'contact-duties': '담당 업무 마스터', 'contact-positions': '직책 마스터',
  'catalog-items': '품목 마스터', 'catalog-categories': '품목 분류 마스터', 'catalog-units': '판매 단위 마스터',
  'catalog-prices': '단가 관리', 'catalog-history': '전체 품목 변경 이력', 'inquiry-routing': '웹 문의 배정 규칙',
  'quick-templates': '빠른 입력 마스터',
  'quote-email-templates': '견적 이메일 템플릿',
  signup: '가입 신청', 'signup-pending': '가입 신청 접수',
  ...Object.fromEntries(Object.entries(businessFlows).map(([route, flow]) => [route, flow.title])),
};
const filters = { overview: '', leads: '', leadOwner: '', pipeline: '', tickets: '', ticketOwner: '', activities: '', salesProgressCompany: '', salesProgressRecord: '' };
const number = new Intl.NumberFormat('ko-KR');
const seoulClock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'short' });
const leadSources = ['웹 문의', '이메일', '전화', '소개', '현장 방문', '전시회', 'CSV 가져오기', '기타'];
const ticketSources = ['웹 문의', '이메일', '전화', '채팅', '기타'];
let data = { accounts: [], deals: [], leads: [], tickets: [], activities: [], members: [], inactiveMembers: [], quotes: [], quoteEvents: [], quoteDeliveries: [], inquiryRoutes: [], alerts: [], contracts: [], followups: [], contactDuties: [], contactPositions: [], catalogItems: [], user: null };
let workspaceState = 'loading';
let workspaceLoads = 0;
let renderedRoute = '';
let accountQuery = '';
let reportingMonth = '';
let boardView = 'list';
let analysisGroup = '';
let analysisQuery = '';
let toastTimer;
let dialogTrigger;
let renderedHash = location.hash;

function notify(message, tone = 'info', output = dialog.open ? dialog.querySelector('[data-dialog-feedback]') : feedback) {
  output.dataset.tone = tone;
  output.textContent = message;
  if (output === feedback) {
    clearTimeout(toastTimer);
    if (tone !== 'pending') toastTimer = setTimeout(() => { feedback.textContent = ''; }, 5500);
  }
}

function actionFeedbackFor(element) {
  return element.closest('form')?.querySelector('[data-form-feedback]') || element.closest('dialog')?.querySelector('[data-dialog-feedback]');
}

function beginPendingAction(button, pendingLabel = '저장 중…') {
  const label = button.textContent;
  const output = actionFeedbackFor(button);
  if (output) notify(pendingLabel, 'pending', output);
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.dataset.pending = '';
  button.textContent = pendingLabel;
  return () => {
    button.textContent = label;
    delete button.dataset.pending;
    button.removeAttribute('aria-busy');
    button.disabled = false;
    if (output?.dataset.tone === 'pending') output.textContent = '';
  };
}

function showActionError(slot, error) {
  if (slot?.isConnected && (!slot.closest('dialog') || dialog.open)) slot.textContent = error.message;
  else notify(error.message, 'error', feedback);
}

function showDialogSave(form, refreshed, showResult, message) {
  const sameDialog = form.isConnected && dialog.open;
  const nextWork = form.dataset.nextWork;
  const notice = refreshed ? message : `${message} 화면을 새로고침해 최신 내용을 확인해 주세요.`;
  if (sameDialog && nextWork) {
    dialog.close();
    if (refreshed) {
      const replacement = [...document.querySelectorAll('[data-action="open-next-work"]')].find(button => button.dataset.id === nextWork);
      dialogTrigger = replacement || main;
    }
    notify(notice, 'success', feedback);
    return;
  }
  if (sameDialog) {
    if (refreshed) showResult();
    else dialog.close();
  }
  const output = sameDialog && refreshed ? dialog.querySelector('[data-dialog-feedback]') : feedback;
  notify(notice, 'success', output);
}

async function api(path, payload) {
  const response = await fetch(path, payload ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  } : { cache: 'no-store' });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    const error = new Error(body?.error || '서버에 연결하지 못했습니다. 다시 시도해 주세요.');
    error.status = response.status;
    throw error;
  }
  if (payload && /^\/api\/(quotes|field-sales|records|alerts|contracts|quick-entries)(\/|\?|$)/.test(path)) followupChannel?.postMessage('quotes-changed');
  if (path === '/api/followups' && payload) broadcastFollowupChange();
  return body;
}

async function refreshWorkspace() {
  workspaceLoads++;
  try {
    data = await api('/api/workspace');
    workspaceState = 'ready';
    render();
    return true;
  } catch (error) {
    if (error.status === 401 || error.status === 403 || !data.user) {
      workspaceState = error.status === 401 ? 'signed-out' : error.status === 403 ? 'forbidden' : 'error';
      if (dialog.open && !changedForms(dialog).length) dialog.close();
      render();
    }
    notify(error.message, 'error');
    return false;
  } finally {
    workspaceLoads--;
  }
}

function escapeHtml(value = '') {
  const characters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, character => characters[character]);
}

function currentRoute() {
  const [route] = location.hash.slice(1).split('?', 1);
  if (isProposal && proposalHiddenRoutes.has(route)) return 'overview';
  return Object.hasOwn(routes, route) ? route : 'overview';
}

function shortDate(date) {
  if (!date) return '—';
  const [, month, day] = date.slice(0, 10).split('-').map(Number);
  return `${month}월 ${day}일${date.length > 10 ? ` ${date.slice(11, 16)}` : ''}`;
}

function fullDate(date) {
  return date ? `${date.slice(0, 4)}년 ${shortDate(date)}` : '—';
}

function shiftCalendarDate(value, days) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function calendarMonday(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return shiftCalendarDate(date, -((weekday + 6) % 7));
}

function calendarDateRange(start, end) {
  const year = start.slice(0, 4);
  const endYear = end.slice(0, 4);
  return `${year}년 ${shortDate(start)}–${year === endYear ? '' : `${endYear}년 `}${shortDate(end)}`;
}

function money(amount) {
  if (!Number.isInteger(amount)) return `${number.format(Math.round(amount * 10000))}원`;
  if (amount < 10000) return `${number.format(amount)}만원`;
  const remainder = amount % 10000;
  return `${number.format(Math.floor(amount / 10000))}억${remainder ? ` ${number.format(remainder)}만` : ''}원`;
}

function overviewAmount(amount) {
  return money(amount).split(' ').map(part => `<span class="overview-amount-part">${part}</span>`).join(' ');
}

const now = () => seoulClock.format(new Date()).replace(' ', 'T');
const day = () => now().slice(0, 10);
const account = id => data.accounts.find(item => item.id === id);
const customer = id => account(id)?.name || '고객사 미지정';
const owners = () => data.members.map(item => ({ value: item.id, label: item.name }));
const ownerName = id => data.members.find(item => item.id === id)?.name || data.inactiveMembers.find(item => item.id === id)?.name || '담당자 미지정';
const canEdit = item => hasTeamEdit() || item.owner === data.user?.id;
const shortId = id => {
  const [kind, value] = id.split('-');
  return kind + '-' + (/^C00{20}/.test(value) ? value.slice(-8) : value.slice(0,8));
};
const responseDue = ticket => !ticket.firstResponseAt && ticket.status !== '해결';
const openDeals = list => list.filter(deal => !['수주', '실주'].includes(deal.stage));
const unresolved = list => list.filter(ticket => ticket.status !== '해결');
const total = list => list.reduce((sum, deal) => sum + deal.amount, 0);
const byOwner = (list, owner) => owner ? list.filter(item => item.owner === owner) : list;
const titleDate = date => escapeHtml(shortDate(date));
const activeClass = active => active ? ' aria-pressed="true"' : ' aria-pressed="false"';

function options(list, selected, emptyLabel, statusColors = false) {
  const blank = emptyLabel ? `<option value="">${escapeHtml(emptyLabel)}</option>` : '';
  return blank + list.map(item => {
    const { value, label } = typeof item === 'string' ? { value: item, label: item } : item;
    const tone = statusColors && toneByStatus.get(label);
    return `<option value="${escapeHtml(value)}"${tone ? ` class="${tone}"` : ''}${selected === value ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  }).join('');
}

function select(name, list, value, attributes = '', blank = '') {
  const statusColors = statusSelects.has(name);
  return `<select class="select${statusColors ? ' status-select' : ''}" name="${name}" ${attributes}>${options(list, value, blank, statusColors)}</select>`;
}

function action(name, label, className = '', id = '') {
  return `<button type="button" class="button ${className}" data-action="${name}" data-id="${escapeHtml(id)}">${label}</button>`;
}

function recordLink(kind, id, label) {
  return `<button type="button" class="row-link" data-action="${kind}" data-id="${escapeHtml(id)}">${escapeHtml(label)}</button>`;
}

const statusTones = {
  indigo: ['고객 수락 · 발주 대기'],
  blue: ['방문 상담', '신규', '접수', '상담', '진행', '현재', '시작 예정', '운영 필수', '작성 중', '요청', '기본', '발송 요청 처리 중', '확인함'],
  cyan: ['샘플 협의', '연락 중', '배송 중', '금형 진행', '향후 7일', '발굴', '이메일 발송 접수'],
  violet: ['견적 협의', '검토 완료', '제안', '시안 등록', '방문 예약', '예약 확정', '일정·승인 확인'],
  plum: ['맞춤 개발', '시제품 평가', '협상', '직접 상담'],
  amber: ['회신 대기', '승인 대기', '고객 답변 대기', '평가 대기', '출고 대기', '납품 대기', '첫 로그인 대기', '메일 발송 설정 대기', '응답 대기', '기한 임박', '높음', '검토 대기', '업무 확장', '중복', '재검토', '갱신 검토'],
  orange: ['오늘', '오늘 마감', '보류', '상담 보류', '보완 요청', '미완료', '이메일 발송 결과 확인 필요'],
  olive: ['채택 후 미발주', '양산 준비'],
  green: ['초도 발주', '수주', '해결', '승인', '전환 완료', '확정본', '채택', '완료', '유효', '납품 완료', '납품 확인', '수령 확인', '수령 완료', '고객 확정', '사용 중', '사용 허용', '신청 허용', '허용', '메일 발송 설정 완료', '메일 발송 설정 확인', '등록 가능', '추가', '변경 가능', '모의 발송 완료', '응대 완료', '가능'],
  teal: ['재주문', '상담 진행', '처리 중', '발주 확인', '출고 완료'],
  red: ['긴급', '실주', '응답 지연', '기한 경과', '반려', '거절', '만료', '제공 불가', '오류', '이메일 발송 실패', '불가'],
  rose: ['변경 요청', '취소'],
  steel: ['초안', '대기', '준비', '전달 대기', '일정 미정', '보통'],
  slate: ['종료', '상담 종료', '중단', '탈락', '중지', '사용 중지', '신청 중지', '기록 없음', '이후 일정', '별도 범위'],
  neutral: ['해당 없음', '상태 미입력'],
};
const toneByStatus = new Map(Object.entries(statusTones).flatMap(([tone, labels]) => labels.map(label => [label, `tone-${tone}`])));
const statusSelects = new Set(['stage', 'status', 'disposition', 'priority', 'leads', 'tickets', 'packFilter', 'quoteFilter', 'workFilter', 'contractFilter', 'catalogStatus', 'enabled', 'active', 'decision', 'available']);
const statusHeaders = new Set(['단계', '상태', '진행 상태', '접수 처리', '사용 상태']);

function badge(label) {
  const tone = toneByStatus.get(label) || 'tone-neutral';
  return `<span class="badge ${tone}">${escapeHtml(label)}</span>`;
}

// A page shows the operator. A record with an assignee shows that person's actual role.
function crmRole(owner='',approval=false) {
  if(!data.user)return '';
  const person=owner && owner!==data.user.id?data.members.find(m=>m.id===owner):data.user;
  const manager=approval||['admin','manager'].includes(person?.role);
  const role=isProposal && person && !approval ? demoRoles[person.role][0]
    : manager?'영업매니저(관리자)':person?'영업담당':'역할 미확인';
  const name=approval?'승인 담당':person?.name||ownerName(owner);
  const context=approval?'승인 담당':owner?'업무 담당자':'현재 사용자';
  return `<span class="crm-role${manager?' crm-manager':''}" title="${escapeHtml(context+' · '+role+' · '+name)}">
    <span>${role}</span><strong>${escapeHtml(name)}</strong></span>`;
}

function heading(name, caption, actions = '', kicker = '') {
  return `<div class="page-heading"><div>${kicker ? `<span class="date-label">${kicker}</span>` : ''}<h1>${name}</h1><p>${caption}</p></div><div class="toolbar">${actions}${crmRole()}</div></div>`;
}

function panelHead(title, caption, link = '') {
  return `<div class="panel-head"><div><h2>${title}</h2><p class="panel-caption">${caption}</p></div>${link}</div>`;
}

function uiIcon(name) {
  return `<svg class="ui-icon" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
}

function metricValue(value) {
  return value.split(' ').map(part => {
    const match = part.match(/^([\d,.]+)(억원|만원|억|원|건|%)$/);
    return match ? `<span class="overview-amount-part">${match[1]}<span class="value-unit">${match[2]}</span></span>` : escapeHtml(part);
  }).join(' ');
}

function metric(label, value, note, icon, hero = false) {
  return `<article class="metric${hero ? ' hero-metric' : ''}"><span class="metric-label"><span class="metric-icon">${uiIcon(icon)}</span>${label}</span><strong class="metric-value">${metricValue(value)}</strong><span class="metric-note">${note}</span></article>`;
}

function overviewMetric(label, value, note, attention = false) {
  return `<div><dt>${label}</dt><dd class="overview-metric-value">${metricValue(value)}</dd><dd class="overview-metric-note${attention ? ' attention-note' : ''}">${escapeHtml(note)}</dd></div>`;
}

function table(columns, rows, empty = '표시할 기록이 없습니다.', numericColumns = []) {
  if (!rows.length) return `<p class="empty">${empty}</p>`;
  const status = columns.findIndex(column => statusHeaders.has(column));
  const ordered = columns.map((_, index) => index);
  if (status >= 0) ordered.unshift(ordered.splice(status, 1)[0]);
  const attributes = columns.map((column, index) => index === status ? ' class="status-column"'
    : numericColumns.includes(column) ? ' class="number"' : '');
  const head = ordered.map(index => `<th scope="col"${attributes[index]}>${columns[index]}</th>`).join('');
  const body = rows.map(row => `<tr>${ordered.map(index => `<td${attributes[index]}>${row[index] ?? ''}</td>`).join('')}</tr>`).join('');
  return `<div class="table-scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function nextStepCell(step, kind, id, showDate = true) {
  const title = escapeHtml(step.title || '—');
  const content = step.command
    ? `<button type="button" class="row-link next-step" data-action="open-next-work" data-id="${escapeHtml(kind + '|' + id)}" aria-haspopup="dialog">${title}</button>`
    : `<span class="next-step">${title}</span>`;
  return content + (showDate && step.due ? `<span class="row-sub">${titleDate(step.due)}</span>` : '');
}

function dealNextStep(deal) {
  const reorder = data.packReorders?.find(order => order.dealId === deal.id);
  if (reorder) return packOrderNextStep(reorder);
  const visit = data.fieldVisits?.find(item => item.dealId === deal.id);
  if (visit) return packNextStep(visit);
  const { next, task, completed } = salesProgressFor(data, { deal, lead: data.leads.find(item => item.dealId === deal.id) }, day());
  const quote = data.quotes.filter(item => item.dealId === deal.id && currentQuote(item)).sort(byNewest('createdAt'))[0];
  const context = { owner: deal.owner, due: deal.close, dealId: deal.id };
  if (deal.stage === '실주') return { title: '실주 처리 완료' };
  if (task) return { ...context, ...next, owner: task.owner, command: canEdit(task) ? 'finish-followup' : '', id: task.id };
  if (deal.stage !== '수주' && quote) return quoteNextStep(quote);
  if (next.record?.kind === 'contract') return contractNextStep(contractById(next.record.id));
  if (deal.stage === '수주') return { ...context, title: '수주 거래에 계약 등록', command: canEdit(deal) ? 'new-contract' : '', id: deal.id };
  if (['발굴', '상담'].includes(deal.stage)) {
    const savedNext = deal.next && !completed.some(item => item.title === deal.next) ? deal.next : '';
    const suggestion = deal.stage === '발굴' ? '첫 상담 결과와 거래 단계 기록' : '상담 조건 확정 및 제안 준비';
    return { ...context, title: savedNext || suggestion, command: canEdit(deal) ? 'next-deal-stage' : '', id: deal.id };
  }
  return { ...context, title: '견적 작성 및 승인 요청', command: canEdit(deal) ? 'new-quote' : '', id: deal.id };
}

function leadNextStep(lead) {
  const visit = data.fieldVisits.find(record => record.leadId === lead.id);
  if (visit) return packNextStep(visit);
  const deal = getRecord('deal', lead.dealId);
  if (deal) return dealNextStep(deal);
  const { next, task } = salesProgressFor(data, { lead }, day());
  if (task) return { ...next, owner: task.owner, command: canEdit(task) ? 'finish-followup' : '', id: task.id };
  if (lead.status === '검토 완료') {
    return { title: '용기 상담 시작', due: lead.followUp, owner: lead.owner, command: canEdit(lead) ? 'pack-lead-visit' : '', id: lead.id };
  }
  return { title: '연락 및 리드 검토 결과 기록', due: lead.followUp, owner: lead.owner,
    command: canEdit(lead) ? 'next-lead-review' : '', id: lead.id };
}

function ticketNextStep(ticket) {
  const title = !ticket.firstResponseAt && ticket.status !== '해결' ? '고객에게 첫 응대'
    : ({ 접수: '처리 내용 기록', '처리 중': '조치 결과 기록', '고객 답변 대기': '고객 회신 확인', 해결: '처리 완료' })[ticket.status];
  const order = packAllPurchases().find(item => item.id === ticket.fieldOrderId);
  return { title, due: ticket.due, owner: ticket.owner, dealId: order?.dealId || packVisitById(order?.visitId)?.dealId,
    command: canEdit(ticket) && ticket.status !== '해결' ? 'next-ticket-result' : '', id: ticket.id };
}

function openNextWork(key, control) {
  const [kind, id] = key.split('|');
  const resolve = {
    deal: () => dealNextStep(getRecord('deal', id)),
    lead: () => leadNextStep(getRecord('lead', id)),
    ticket: () => ticketNextStep(getRecord('ticket', id)),
    quote: () => quoteNextStep(data.quotes.find(item => item.id === id)),
    order: () => packOrderNextStep(packAllPurchases().find(item => item.id === id)),
    visit: () => packNextStep(packVisitById(id)),
    contract: () => contractNextStep(contractById(id)),
  };
  if (!Object.hasOwn(resolve, kind)) return;
  const inlineDraft = changedForms(main).length > 0;
  const show = async () => {
    const step = resolve[kind]();
    if (!step?.command) return;
    if (inlineDraft) render();
    const deal = getRecord('deal', step.dealId);
    const date = step.due || day();
    if (step.command === 'finish-followup') finishFollowupEditor(workById(step.id));
    else if (step.command === 'next-deal-stage') editDeal(getRecord('deal', step.id));
    else if (step.command === 'next-lead-review') showLead(getRecord('lead', step.id), true);
    else if (step.command === 'next-ticket-result') showTicket(getRecord('ticket', step.id), true);
    else if (step.command === 'pack-order') packPriceEditor(packVisitById(step.id), true, date);
    else if (step.command === 'pack-quote') packPriceEditor(packVisitById(step.id), false, date);
    else if (step.command === 'pack-samples') packSamplesEditor(packVisitById(step.id), null, date);
    else if (step.command === 'pack-replace') {
      const sample = data.fieldSamples.find(item => item.id === step.id);
      packSamplesEditor(packVisitById(sample.visitId), sample, date);
    }
    else if (step.command === 'pack-contact') packContactEditor(packVisitById(step.id), date);
    else if (step.command === 'new-quote') quoteEditor(null, step.id, date);
    else if (step.command === 'new-contract') contractEditor(null, step.id, '', date);
    else if (!handlePackClick(step.command, step.id, control) && !handleLifecycleClick(step.command, step.id)) {
      await handleOperationClick(step.command, step.id, control);
    }
    const body = dialog.open && dialog.querySelector('.dialog-body');
    if (!body) return;
    const editor = body.querySelector('form');
    if (!editor) return;
    body.insertAdjacentHTML('afterbegin', `<div class="next-work-context">${facts([
      ...(deal ? [['연결 거래', deal.name]] : []), ['담당자', ownerName(step.owner)],
      ['업무 기한', date.includes('T') ? titleDate(date) : fullDate(date)],
    ])}</div>`);
    editor.dataset.nextWork = key;
  };
  afterDraftCheck(document, show);
}

function dealStageLabel(deal) {
  const visit=data.fieldVisits.find(v=>v.dealId===deal.id);
  return visit && packStage(visit)===packAcceptanceStage ? packAcceptanceStage : deal.stage;
}

function dealTable(deals) {
  return table(['단계', '영업 기회', '다음 업무', '거래 금액', '마감 예정', '담당자'], deals.map(deal => {
    const next = dealNextStep(deal);
    return [badge(dealStageLabel(deal)), `${recordLink('deal', deal.id, deal.name)}<span class="row-sub">${escapeHtml(customer(deal.accountId))}</span>`,
      nextStepCell(next, 'deal', deal.id), money(deal.amount), titleDate(deal.close), escapeHtml(ownerName(deal.owner))];
  }), undefined, ['거래 금액']);
}

function overviewDate(value, format = shortDate) {
  return value ? `<time datetime="${escapeHtml(value)}">${escapeHtml(format(value))}</time>` : '—';
}

function overviewResponseList(tickets, clock) {
  if (!tickets.length) return '<p class="empty">첫 응대를 기다리는 티켓이 없습니다.</p>';
  return `<ol class="overview-record-list">${tickets.map(ticket => `<li>
    <button type="button" class="overview-response-row" data-action="ticket" data-id="${escapeHtml(ticket.id)}">
      <strong class="overview-record-title">${escapeHtml(ticket.title)}</strong>
      <span class="overview-record-customer">${escapeHtml(customer(ticket.accountId))}</span>
      <span class="overview-response-meta">
        <span class="overview-response-due">응답 기한 ${overviewDate(ticket.due)}</span>
        <span class="overview-response-badges">${badge(ticket.priority)} ${badge(ticket.due && ticket.due <= clock ? '응답 지연' : '응답 대기')}</span>
      </span>
    </button>
  </li>`).join('')}</ol>`;
}

function overviewDueDeals(deals) {
  if (!deals.length) return '<p class="empty">표시할 기록이 없습니다.</p>';
  return `<ol class="overview-record-list">${deals.map(deal => `<li class="overview-deal-row">
    <div class="overview-deal-name">
      ${recordLink('deal', deal.id, deal.name)}
      <span class="overview-record-customer">${escapeHtml(customer(deal.accountId))}</span>
    </div>
    <div class="overview-deal-assignment">
      ${badge(deal.stage)}
      <span class="overview-deal-owner">담당 ${escapeHtml(ownerName(deal.owner))}</span>
    </div>
    <dl class="overview-deal-values">
      <div><dt>거래 금액</dt><dd>${overviewAmount(deal.amount)}</dd></div>
      <div><dt>마감일</dt><dd>${overviewDate(deal.close, fullDate)}</dd></div>
    </dl>
  </li>`).join('')}</ol>`;
}

function overview() {
  const owner = filters.overview;
  const all = byOwner(data.deals, owner);
  const deals = openDeals(all);
  const leads = byOwner(leadSchedules().firstContacts, owner);
  const tickets = unresolved(byOwner(data.tickets, owner));
  const urgentCount = tickets.filter(ticket => ticket.priority === '긴급').length;
  const firstResponse = tickets.filter(responseDue).sort((a, b) => a.due.localeCompare(b.due));
  const totals = stages.slice(0, 4).map(stage => {
    const matches = deals.filter(deal => deal.stage === stage.name);
    return { ...stage, amount: total(matches), count: matches.length };
  });
  const peak = Math.max(1, ...totals.map(stage => stage.amount));
  const weighted = Math.round(totals.reduce((sum, stage) => sum + stage.amount * stage.probability / 100, 0));
  const month = reportingMonth || day().slice(0, 7);
  const monthLabel = `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`;
  const won = all.filter(deal => deal.stage === '수주' && deal.closedAt?.startsWith(month));
  const chart = totals.map(stage => `<li class="chart-row ${toneByStatus.get(stage.name)}">
    <span class="chart-stage">${stage.name} <small class="chart-count">${number.format(stage.count)}건</small></span>
    <strong class="chart-amount">${overviewAmount(stage.amount)}</strong>
    <div class="bar-track" aria-hidden="true"><div class="bar-fill" style="--bar-width:${stage.amount / peak * 100}%"></div></div>
  </li>`).join('');
  const dueDeals = deals.toSorted((a, b) => a.close.localeCompare(b.close)).slice(0, 5);
  const gettingStarted = !data.leads.length && !data.accounts.length && !data.deals.length && !data.tickets.length
    ? `<section class="panel empty-start"><h2>첫 고객 기록을 시작하세요</h2><p>신규 문의는 리드로 등록하고, 기존 거래처는 고객사에서 추가할 수 있습니다.</p>${action('new-lead', '리드 등록', 'primary')} ${action('new-account', '고객사 등록')}</section>` : '';
  return `<section class="overview-summary" aria-labelledby="overview-title">
      <header class="overview-summary-header">
        <div class="overview-title"><h1 id="overview-title">영업 현황</h1><span>${shortDate(day())} · 한국 시간</span></div>
        <div class="overview-controls">
          <div class="overview-filters">
            ${select('overview', owners(), owner, 'data-filter aria-label="담당자 범위"', '전체 담당자')}
            <input class="select month-input" type="month" name="reportingMonth" value="${escapeHtml(month)}" data-month aria-label="수주액 집계 월">
          </div>
          <div class="overview-actions"><a class="button" href="#workday" data-overview-workday>오늘 할 일</a>${action('new-lead', '+ 리드 등록', 'primary')}${crmRole()}</div>
        </div>
      </header>
      <dl class="overview-metrics" aria-label="영업 및 지원 요약">
        ${overviewMetric('진행 중 파이프라인', money(total(deals)), `열린 거래 ${number.format(deals.length)}건 합계`)}
        ${overviewMetric('월간 수주액', money(total(won)), `${monthLabel} 수주 ${number.format(won.length)}건`)}
        ${overviewMetric('신규 리드', `${number.format(leads.length)}건`, '첫 연락 대기 고객')}
        ${overviewMetric('미해결 티켓', `${number.format(tickets.length)}건`, `긴급 ${number.format(urgentCount)}건`, urgentCount > 0)}
      </dl>
    </section>
    ${gettingStarted}
    ${approvalPanel({owner})}
    <div class="dashboard-grid">
      <section class="panel">
        ${panelHead('단계별 파이프라인', '진행 중 거래 · 예상 계약 금액', '<a class="button text" href="#pipeline">보드 보기</a>')}
        <ol class="chart" aria-label="단계별 거래 금액">${chart}</ol>
        <div class="forecast"><span title="진행 거래 금액에 발굴 15%, 상담 30%, 제안 50%, 협상 75%를 곱한 합계입니다.">가중 매출 전망 · 단계 확률 적용</span><strong>${overviewAmount(weighted)}</strong></div>
      </section>
      <section class="panel overview-response-panel">
        ${panelHead('첫 응대 대기', '첫 응대 전 티켓 · 응답 기한순', '<a class="button text" href="#tickets">티켓 보기</a>')}
        ${overviewResponseList(firstResponse.slice(0, 3), now())}
      </section>
    </div>
    ${salesReview(owner)}${packMetrics(month,owner)}${dashboardWork(owner)}
    <section class="panel overview-deals-panel">
      ${panelHead('마감이 가까운 거래', '진행 중 거래 · 예상 마감일순', '<a class="button text" href="#pipeline">전체 거래</a>')}
      ${overviewDueDeals(dueDeals)}
    </section>`;
}

function leadPage() {
  const matches = byOwner(data.leads, filters.leadOwner).filter(item => !filters.leads || packLeadStatus(item) === filters.leads);
  const controls = `${select('leadOwner', owners(), filters.leadOwner, 'data-filter aria-label="리드 담당자"', '전체 담당자')}${select('leads', [...leadStates, ...samplePlanStages, '상담 진행', '상담 보류', '상담 종료', '전환 완료'], filters.leads, 'data-filter aria-label="리드 상태"', '모든 상태')}`;
  return heading('리드', '포장할 음식과 관심 용기를 확인한 뒤 고객사 방문·샘플 상담을 시작하세요.', action('new-lead', '+ 리드 등록', 'primary')) +
    `<section class="panel"><div class="view-top"><span class="muted">리드 ${matches.length}건</span><div class="filters">${controls}</div></div>${table(['고객 / 회사', '포장 용도·관심 모델', '유입 경로', '상태', '담당자', '접수일', '다음 업무'], matches.map(item => {
      return [
        `${recordLink('lead', item.id, item.name)}<span class="row-sub">${escapeHtml(item.company)}</span>`, escapeHtml([item.application, item.modelInterest].filter(Boolean).join(' · ') || '미정'),
        escapeHtml(ecoLeadSource(item)), badge(packLeadStatus(item)), escapeHtml(ownerName(item.owner)), titleDate(item.date.slice(0, 10)), nextStepCell(leadNextStep(item), 'lead', item.id),
      ];
    }))}</section>`;
}

function accountPage() {
  return heading('고객사', '고객사별 연락처, 거래, 지원 티켓과 활동 기록을 확인하세요.', action('new-account', '+ 고객사 등록', 'primary')) +
    `<section class="panel"><div class="view-top"><span class="muted">고객사 ${data.accounts.length}곳</span><input class="filter-search" type="search" data-input="account-search" value="${escapeHtml(accountQuery)}" placeholder="고객사·연락처 검색" aria-label="고객사 및 연락처 검색"></div><div id="account-results">${accountResults()}</div></section>`;
}

function accountResults() {
  const query = accountQuery.trim().toLocaleLowerCase();
  const list = data.accounts.filter(item => [item.name, item.industry, ...accountSearchFields(item)].join(' ').toLocaleLowerCase().includes(query));
  return table(['고객사', '업종', '대표 연락처', '진행 거래', '미해결 티켓', '담당자'], list.map(item => [
      recordLink('account', item.id, item.name), escapeHtml(item.industry || '—'), escapeHtml(item.contact),
      `${openDeals(data.deals.filter(deal => deal.accountId === item.id)).length}건`, `${unresolved(data.tickets.filter(ticket => ticket.accountId === item.id)).length}건`, escapeHtml(ownerName(item.owner)),
    ]), '조건에 맞는 고객사가 없습니다.', ['진행 거래', '미해결 티켓']);
}

function pipelinePage() {
  const list = byOwner(data.deals, filters.pipeline);
  const lanes = stages.map(stage => {
    const matches = list.filter(deal => deal.stage === stage.name);
    const cards = matches.map(deal => {
      const next = dealNextStep(deal);
      return `<button class="deal-card" data-action="deal" data-id="${escapeHtml(deal.id)}"><strong>${escapeHtml(deal.name)}</strong>${dealStageLabel(deal)===packAcceptanceStage ? badge(packAcceptanceStage) : ''}<small>${escapeHtml(customer(deal.accountId))}</small><strong class="deal-amount">${money(deal.amount)}</strong><small>${titleDate(deal.close)} · ${escapeHtml(ownerName(deal.owner))}</small><small class="deal-next">다음 · ${escapeHtml(next.title)}</small></button>`;
    }).join('');
    return `<section class="lane ${toneByStatus.get(stage.name)}"><div class="lane-head"><strong>${stage.name}</strong><span>${matches.length}건</span></div>${cards || '<p class="empty">거래 없음</p>'}</section>`;
  }).join('');
  return heading('파이프라인', '샘플 채택 후 작성한 견적과 확정 발주를 거래별로 확인하세요.', action('new-deal', '일반 거래 등록') + action('pack-new', '+ 방문 상담', 'primary')) +
    `<div class="board-controls"><div class="filters"><button class="button" data-action="field-board"${activeClass(boardView === 'field-board')}>용기 영업</button><button class="button" data-action="board"${activeClass(boardView === 'board')}>거래 보드</button><button class="button" data-action="list"${activeClass(boardView === 'list')}>목록</button></div>${select('pipeline', owners(), filters.pipeline, 'data-filter aria-label="거래 담당자"', '전체 담당자')}</div>${boardView === 'field-board' ? packPipeline(filters.pipeline) : boardView === 'board' ? `<div class="board">${lanes}</div>` : `<section class="panel">${dealTable(list)}</section>`}`;
}

function ticketsPage() {
  const filter = filters.tickets;
  const scoped = byOwner(data.tickets, filters.ticketOwner);
  const matches = filter === '미해결' ? unresolved(scoped) : scoped.filter(item => !filter || (filter === '응답 지연' ? responseDue(item) && item.due <= now() : item.status === filter));
  const list = matches.sort((a, b) => a.due.localeCompare(b.due));
  const controls = `${select('ticketOwner', owners(), filters.ticketOwner, 'data-filter aria-label="티켓 담당자"', '전체 담당자')}${select('tickets', ['미해결', '응답 지연', ...ticketStates], filter, 'data-filter aria-label="티켓 상태"', '모든 상태')}`;
  return heading('지원 티켓', '발주 품목의 납기·수량·품질 문의와 첫 응대 기한을 확인하세요.', action('new-ticket', '+ 티켓 접수') + action('pack-ticket-start', '발주에서 문의 접수', 'primary')) +
    `<section class="panel"><div class="view-top"><span class="muted">티켓 ${list.length}건</span><div class="filters">${controls}</div></div>${table(['문의 제목', '우선순위', '상태', '다음 업무', '응답 기한', '첫 응대', '담당자'], list.map(item => [
      `${recordLink('ticket', item.id, item.title)}<span class="row-sub">${escapeHtml(customer(item.accountId))} · ${shortId(item.id)}</span>`, badge(item.priority), badge(item.status),
      nextStepCell(ticketNextStep(item), 'ticket', item.id, false),
      titleDate(item.due), item.firstResponseAt ? `${titleDate(item.firstResponseAt)}${item.firstResponseAt.slice(0, 16) > (item.firstResponseDue || item.due) ? ` ${badge('기한 경과')}` : ''}` : badge(item.due <= now() ? '응답 지연' : '대기'), escapeHtml(ownerName(item.owner)),
    ]))}</section>`;
}

function activitiesPage() {
  const list = byOwner(data.activities, filters.activities).slice().sort((a,b)=>activityWhen(b).localeCompare(activityWhen(a)));
  return heading('활동', '상담 내용과 각 기록의 변경 이력을 확인하세요.', data.user.role === 'admin' ? '<a class="button" href="/api/export" download>데이터 내보내기</a>' : '') +
    `<section class="panel"><div class="view-top"><span class="muted">활동 ${list.length}건</span>${select('activities', owners(), filters.activities, 'data-filter aria-label="활동 기록자"', '전체 기록자')}</div>${table(['유형', '내용', '고객사', '기록자', '활동 시각', '등록 시각'], list.map(item => [
      escapeHtml(item.type), escapeHtml(item.text) + quickEntryTrail(item), item.accountId ? recordLink('account', item.accountId, customer(item.accountId)) : '—', escapeHtml(ownerName(item.owner)), titleDate(activityWhen(item)), titleDate(item.date),
    ]))}</section>`;
}

function sources(links) {
  return links.map(([label, key]) => `<a class="source-link" href="${researchSources[key]}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`).join(' ');
}

function featureResults() {
  const query = analysisQuery.trim().toLocaleLowerCase();
  const matches = featureGroups.filter(item => (!analysisGroup || item.group === analysisGroup) && `${item.title} ${item.summary} ${item.items.flat().join(' ')}`.toLocaleLowerCase().includes(query));
  return matches.map(item => `<details class="feature"${query ? ' open' : ''}><summary><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.summary)}</small></summary>${table(['기능', 'Salesforce 제공 기능', '자체 CRM 적용안', '구현 단계'], item.items.map(row => row.map((cell, index) => index === 3 ? badge(cell) : escapeHtml(cell))))}<div class="feature-sources">${sources(item.links)}</div></details>`).join('') || '<p class="empty">검색 조건에 맞는 제품군이 없습니다.</p>';
}

function analysisPage() {
  const groups = ['', '영업·지원', '업무 확장', '플랫폼·운영'];
  const controls = groups.map(group => `<button class="button" data-action="analysis-group" data-id="${group}"${activeClass(group === analysisGroup)}>${group || '전체'}</button>`).join('');
  return heading('Salesforce 기능 분석', '공개 제품군의 기능과 salesINFO 적용 범위를 비교합니다.', '', '2026년 12월 13일 조사') +
    `<div class="analysis-intro"><p>15개 제품 영역의 비교 자료입니다. <strong>MVP</strong> 표시가 있는 기능은 이 워크스페이스에서 사용할 수 있습니다. Salesforce 에디션과 애드온은 공식 비교 자료에서 확인할 수 있습니다.</p><div>${sources([['전체 제품 목록', 'portfolio'], ['세일즈 에디션 비교', 'salesPlans'], ['공식 서비스 목록', 'operations']])}</div></div>${benchmarkPanel()}<div class="analysis-tools"><div class="filters">${controls}</div><input class="filter-search" type="search" data-input="analysis" value="${escapeHtml(analysisQuery)}" placeholder="제품 또는 기능 검색" aria-label="제품 또는 기능 검색"></div><section class="groups" id="feature-results" aria-label="Salesforce 기능 매핑">${featureResults()}</section>`;
}

const views = { 'pack-orders': packOrdersPage, 'field-sales': packPage, overview, workday: workdayPage, leads: leadPage, accounts: accountPage, pipeline: pipelinePage, tickets: ticketsPage, activities: activitiesPage, analysis: analysisPage, intake: intakePage, quotes: quotesPage, alerts: alertsPage, followups: followupsPage, contracts: contractsPage, reports: reportsPage, weekly: weeklyMeetingPage, admin: adminPage, staff: staffPage, enrollment: enrollmentPage,
  'contact-duties': () => referenceMasterPage('duty'), 'contact-positions': () => referenceMasterPage('position'),
  'catalog-categories': () => referenceMasterPage('category'), 'catalog-units': () => referenceMasterPage('unit'),
  'catalog-items': catalogItemsPage, 'catalog-prices': () => catalogItemsPage(true), 'catalog-history': catalogHistoryPage,
  'inquiry-routing': inquiryRoutingPage,
  'quick-templates': quickMasterPage,
  'quote-email-templates': sharedQuoteTemplatesPage,
  ...Object.fromEntries(Object.keys(businessFlows).map(route => [route, businessFlowPage])),
};

function render() {
  const route = currentRoute();
  if (route === renderedRoute && changedForms(main).length) {
    // Keep the minutes textarea and its selection intact while a task is saved.
    if (route==='weekly' && workspaceState==='ready') {
      refreshMeetingTasks();
      updateAlertBadge();
    }
    return;
  }
  const loginView = !isProposal && (['login', 'signup', 'signup-pending'].includes(route) || Boolean(emailAccessLink()) || workspaceState === 'signed-out' || workspaceState === 'forbidden');
  document.body.classList.toggle('auth-surface', loginView);
  const showAdminNavigation = !loginView && workspaceState === 'ready' && data.user?.role === 'admin';
  for (const entry of sidebar.querySelectorAll('[data-admin-only]')) entry.hidden = !showAdminNavigation;
  const ready = !loginView && workspaceState === 'ready';
  document.querySelector('.quick-launch').hidden = !ready;
  for (const group of sidebar.querySelectorAll('[data-team-reference]')) {
    group.hidden = !ready || !hasTeamEdit();
    for (const link of group.querySelectorAll('a')) link.hidden = !showAdminNavigation && link.hash !== '#quick-templates';
  }
  if (isProposal) {
    for (const entry of sidebar.querySelectorAll('a[href="#staff"], a[href="#enrollment"]')) entry.hidden = true;
    if (workspaceState !== 'loading') renderDemoAccounts(ready ? data.user : null, data.members);
  }
  renderWorkspaceMenuTabs(route, !loginView && workspaceState === 'ready' ? data.user : null);
  if (loginView) {
    renderedRoute = '';
    document.title = '이메일 로그인 | salesINFO';
    profile.replaceChildren();
    main.innerHTML = emailLoginScreen();
    return;
  }
  document.title = `${routes[route]} | salesINFO`;
  const menuGroup = sidebarGroups.querySelector(`a[href="#${route}"]:not([hidden])`)?.closest('[data-nav-group]:not([hidden])');
  document.querySelector('#crumb-group').textContent = menuGroup?.querySelector('h2').textContent ?? '워크스페이스';
  document.querySelector('#crumb').textContent = routes[route];
  document.querySelectorAll('.sidebar nav a').forEach(link => {
    if (link.getAttribute('href') === `#${route}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  document.querySelector('.search-button').disabled = workspaceState !== 'ready';
  updateAlertBadge();
  if (workspaceState === 'loading') {
    main.innerHTML = '<p class="page-status" role="status">salesINFO 워크스페이스를 불러오는 중입니다.</p>';
    return;
  }
  if (workspaceState !== 'ready') {
    profile.replaceChildren();
    main.innerHTML = heading('워크스페이스에 연결할 수 없습니다', '연결을 다시 확인해 주세요.', action('refresh', '다시 불러오기', 'primary'));
    return;
  }
  const { user } = data;
  const signOut = user.auth === 'email' ? '<button class="profile-signout" type="button" data-action="email-signout" aria-label="로그아웃" title="로그아웃">로그아웃</button>'
    : '<a class="profile-signout" target="_top" href="/signout-with-chatgpt?return_to=/" aria-label="로그아웃" title="로그아웃">로그아웃</a>';
  const displayName = isProposal ? demoName(user.name) : user.name;
  const roleLabel = isProposal ? demoRoles[user.role][0] : staffRoleLabels[user.role];
  profile.innerHTML = `<span class="initial" aria-hidden="true" title="${escapeHtml(user.name)}">${escapeHtml([...displayName][0])}</span><div><strong>${escapeHtml(displayName)}</strong><small>${roleLabel}</small>${isProposal ? '' : signOut}</div>`;
  const histories = route === renderedRoute ? openedFollowupHistories(main) : new Map();
  main.innerHTML = views[route]();
  rememberForms(main);
  restoreFollowupHistories(main, histories);
  if (renderedRoute !== route) {
    main.querySelector('.overview-summary, .page-heading')?.classList.add('view-enter');
    if (route === 'overview') main.querySelector('.chart')?.classList.add('chart-enter');
    renderedRoute = route;
  }
  if (route === 'admin' && data.user.role === 'admin') refreshAdminStatus();
  if (route === 'staff' && data.user.role === 'admin') refreshStaffDirectory();
  if (route === 'enrollment' && data.user.role === 'admin') refreshEnrollment();
  if (route === 'weekly') loadWeeklyMeeting();
  if (route === 'quotes') drawQuoteResults();
  if (route === 'catalog-history') loadCatalogHistory(main.querySelector('[data-catalog-history]'));
  if (route === 'quote-email-templates') refreshSharedQuoteTemplates();
}

function openDialog(title, subtitle, body, owner='',approval=false) {
  if (!dialog.open) dialogTrigger = document.activeElement;
  dialog.innerHTML = `<header class="dialog-header"><div><h2 id="dialog-title" tabindex="-1">${escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}</div><div class="dialog-assignee"></div><button class="icon-button" type="button" data-action="close" aria-label="닫기">×</button><div class="action-feedback dialog-feedback" data-dialog-feedback role="status"></div></header><div class="dialog-body">${body}</div>`;
  const ownerInput=dialog.querySelector('select[name=owner]');
  const visitId=dialog.querySelector('form[data-pack-form]')?.dataset.id;
  const workflow=dialog.querySelector('form[data-workflow=followup]');
  const fallback=owner || (visitId && packVisitById(visitId)?.owner) || (workflow?.dataset.id && workById(workflow.dataset.id)?.owner);
  const updateRole=()=>dialog.querySelector('.dialog-assignee').innerHTML=crmRole(ownerInput?.value || fallback,approval);
  updateRole();
  ownerInput?.addEventListener('change',updateRole);
  rememberForms(dialog);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector('#dialog-title').focus({ preventScroll: true });
}

function form(kind, id, content, submit = '저장') {
  const version = id ? getRecord(kind === 'new-deal' ? 'lead' : kind.slice(7), id)?.version : '';
  return `<form data-form="${kind}" data-id="${escapeHtml(id)}" data-version="${version}"><div class="form-grid">${content}</div><p class="form-error" role="alert"></p><div class="form-end">${action('close', '닫기')}<button class="button primary" type="submit">${submit}</button></div></form>`;
}

function field(label, input, full = false) {
  return `<label${full ? ' class="full"' : ''}>${label}${input}</label>`;
}

function input(name, value = '', attributes = '') {
  return `<input name="${name}" value="${escapeHtml(value)}" ${attributes}>`;
}

const companyOptions = () => data.accounts.map(item => ({ value: item.id, label: item.name }));
function ownerField(owner) {
  const options = hasTeamEdit() ? owners() : [{ label: data.user.name, value: data.user.id }];
  const selected = owner || data.user.id;
  const active = options.some(option => option.value === selected);
  return field('담당자', select('owner', options, active ? selected : '', 'required', active ? '' : '담당자 다시 지정'));
}
const memo = (label, name, value = '') => field(label, `<textarea name="${name}" maxlength="1000">${escapeHtml(value)}</textarea>`, true);

function leadFields(item = {}) {
  return [field('회사명', input('company', item.company, 'required maxlength="65"')), field('이름', input('name', item.name, 'required maxlength="65"')),
    field('이메일', input('email', item.email, 'type="email" maxlength="120"')),
    field('연락처',input('phone',item.phone,'type="tel" maxlength="60"')), field('포장 용도',input('application',item.application,'maxlength="80"')), packDemandFields(item),
    field('유입 경로', select('source', leadSources, item.source || '웹 문의')),
    field('다음 연락일', input('followUp', item.followUp, 'type="date"')), ownerField(item.owner),
    item.id ? field('상태', select('status', leadStates, item.status)) : '', memo('문의 내용', 'note', item.note),
  ].join('');
}

function newLead() {
  openDialog('리드 등록', '', form('new-lead', '', leadFields(), '리드 저장'));
}

function contactPositionSelect(name, id, savedName, extraContact = false) {
  const items = data.contactPositions.filter(position => position.active || position.id === id)
    .map(position => ({ value: position.id, label: position.active ? position.name : `${position.name} (사용 중지)` }));
  if (!id && savedName) items.unshift({ value: 'saved', label: `${savedName} (기존 직책)` });
  const selected = id || (savedName ? 'saved' : '');
  const attributes = extraContact ? `data-contact-value="positionId" data-default-value="${escapeHtml(selected)}"` : '';
  return select(name, items, selected, attributes, '선택 안 함');
}

function accountContactRow(contact = {}) {
  const key = escapeHtml(contact.contactKey || '');
  const dutyId = contact.dutyId || '';
  const duties = data.contactDuties.filter(duty => duty.active || duty.id === dutyId)
    .map(duty => ({ value: duty.id, label: duty.active ? duty.name : `${duty.name} (사용 중지)` }));
  return `<div class="account-contact-row" data-account-contact="${key}" role="group" aria-label="${key ? `${escapeHtml(contact.name)} 추가 연락처` : '새 추가 연락처'}">
    <div class="form-grid">
      ${field('이름', input('extraContactName', contact.name, 'required maxlength="65" data-contact-value="name"'))}
      ${field('직책', contactPositionSelect('extraContactPosition', contact.positionId, contact.position, true))}
      ${field('이메일', input('extraContactEmail', contact.email, 'type="email" maxlength="120" data-contact-value="email"'))}
      ${field('연락처', input('extraContactPhone', contact.phone, 'type="tel" maxlength="60" data-contact-value="phone"'))}
      ${field('담당 업무', select('extraContactDuty', duties, dutyId, `data-contact-value="dutyId" data-default-value="${escapeHtml(dutyId)}"`, '선택 안 함'), true)}
      ${field('메모', `<textarea name="extraContactMemo" maxlength="1000" data-contact-value="memo">${escapeHtml(contact.memo)}</textarea>`, true)}
    </div>
    ${key ? '' : action('remove-account-contact', '입력 행 제거', 'text')}
  </div>`;
}

function accountContactsEditor(contacts = []) {
  return `<section class="account-contacts full" aria-labelledby="account-contacts-title">
    <div class="account-contacts-head"><h3 class="subhead" id="account-contacts-title">추가 연락처</h3>${action('add-account-contact', '+ 연락처 추가')}</div>
    <p class="panel-caption">연락처는 고객사 정보와 함께 저장됩니다.</p>
    ${data.contactDuties.some(duty => duty.active) ? '' : '<p class="panel-caption">담당 업무를 선택하려면 기준정보의 담당 업무 마스터에 항목을 등록하세요.</p>'}
    <div data-account-contact-list>${contacts.map(accountContactRow).join('')}</div>
  </section>`;
}

function editedAccountContacts(list) {
  return Array.from(list.querySelectorAll('[data-account-contact]')).flatMap(row => {
    const originalKey = row.dataset.accountContact;
    const inputs = Array.from(row.querySelectorAll('[data-contact-value]'));
    if (originalKey && inputs.every(input => input.value.trim() === (input.defaultValue ?? input.dataset.defaultValue).trim())) return [];
    const contact = Object.fromEntries(inputs.map(input => [input.dataset.contactValue, input.value.trim()]));
    return [{ ...contact, originalKey }];
  });
}

function accountSearchFields(item) {
  return [item.contact, item.email, item.contactPosition, item.contactPhone, ...(item.extraContacts || []).flatMap(contact => [contact.name, contact.email, contact.responsibility, contact.position, contact.phone])];
}

function accountFields(item = {}) {
  return [field('회사명', input('name', item.name, 'required maxlength="65"')), field('업종', input('industry', item.industry, 'maxlength="50"')),
    field('대표 연락처 이름', input('contact', item.contact, 'required maxlength="65"')), field('이메일', input('email', item.email, 'type="email" maxlength="120"')),
    field('대표 연락처 직책', contactPositionSelect('contactPositionId', item.contactPositionId, item.contactPosition)),
    field('대표 연락처 전화번호', input('contactPhone', item.contactPhone, 'type="tel" maxlength="60"')), ownerField(item.owner),
    accountAddressSection(item, true), accountContactsEditor(item.extraContacts),
  ].join('');
}

function newAccount() {
  openDialog('고객사 등록', '', form('new-account', '', accountFields(), '고객사 저장'));
}

function newDeal(id = '') {
  const lead = data.leads.find(item => item.id === id && item.status !== '전환 완료');
  if (!lead && !data.accounts.length) {
    openDialog('고객사를 먼저 등록해 주세요', '', `<p class="panel-caption">거래를 연결할 고객사가 필요합니다.</p><div class="form-end">${action('new-account', '고객사 등록', 'primary')}</div>`);
    return;
  }
  const firstContact = lead && data.followups.some(item => leadFirstContact(item,lead.id) && item.status === '대기');
  openDialog(lead ? '리드를 영업 기회로 전환' : '거래 등록', lead ? `${lead.company} · ${lead.name}` : '', form('new-deal', lead?.id || '', [
    field('거래명', input('name', lead ? `${lead.company} 신규 도입`.slice(0, 80) : '', 'required maxlength="80"'), true),
    lead ? '' : field('고객사', select('accountId', companyOptions(), '', 'required', '고객사 선택')),
    ownerField(lead?.owner), field('예상 계약 금액 (만원)', input('amount', '', 'required type="number" min="1" max="99999999" step="1"')),
    field('예상 마감일', input('close', '', 'required type="date"')), field('다음 조치', input('next', '', 'maxlength="140"'), true),
    firstContact ? '<label class="check-field full"><input type="checkbox" name="completeFirstContact" value="yes">고객에게 첫 연락을 완료했습니다</label>' : '',
  ].join(''), lead ? '전환 및 거래 등록' : '거래 저장'));
}

function newTicket(order) {
  const visit=order && packVisitById(order.visitId);
  if (!data.accounts.length) {
    openDialog('고객사를 먼저 등록해 주세요', '', `<p class="panel-caption">지원 티켓을 연결할 고객사가 필요합니다.</p><div class="form-end">${action('new-account', '고객사 등록', 'primary')}</div>`);
    return;
  }
  openDialog(order?'납품·품질 문의 접수':'지원 티켓 접수', visit?customer(visit.accountId)+' · '+order.reference:'', form('new-ticket', '', [
    field('문의 제목', input('title', '', 'required maxlength="80"'), true),
    visit ? input('accountId',visit.accountId,'type="hidden"')+input('fieldOrderId',order.id,'type="hidden"')+field('문의 대상 품목',select('fieldItemCode',order.items.map(i=>({value:i.code,label:i.code+' · '+i.name})),'','','발주 전체')) : field('고객사', select('accountId', companyOptions(), '', 'required', '고객사 선택')), ownerField(),
    field('문의 구분',select('issueKind',['납기·배송','수량 부족','파손·변형','밀폐·누수','규격·호환','기타'],'','','선택')), ticketContractField(visit?.accountId||''),
    field('우선순위', select('priority', priorities, '보통')), field('접수 채널', select('source', ticketSources, '웹 문의')),
    field('응답 기한 (한국 시간)', input('due', '', 'required type="datetime-local"')), memo('문의 내용', 'note'),
  ].join(''), '티켓 저장'));
}

function timeline(list, entryAction = () => '') {
  if (!list.length) return '<p class="panel-caption">등록된 활동이 없습니다.</p>';
  const rows = list.slice().sort((a, b) => b.date.localeCompare(a.date)).map(item => `<li><small>${escapeHtml(item.type)} · ${escapeHtml(ownerName(item.owner))} · ${titleDate(item.date)}</small><span>${escapeHtml(item.text)}</span>${entryAction(item)}</li>`).join('');
  return `<ul class="timeline">${rows}</ul>`;
}

const contactTypes = new Set(['카카오톡','기타','전화','전화 상담','현장 방문','방문','이메일','미팅','후속 상담','용기 상담','샘플실 전화']);
const activityWhen = log => log.occurredAt || log.date;

function activityRows(logs,expandFirst=true,showTasks=true) {
  return logs.map((log,i)=>{
    const title = log.text.trim().split(/\r?\n/)[0];
    return `<details class="contact-row" data-fold="${escapeHtml(log.id)}" ${expandFirst&&i===0?'open':''}>
      <summary><span class="contact-type">${escapeHtml(log.type)}</span><strong class="contact-preview">${escapeHtml(title.slice(0,50))}${title.length>50?'…':''}</strong>
      <time>${titleDate(activityWhen(log))}</time></summary>
      <div class="contact-body"><p>${escapeHtml(log.text)}</p>
      <small>${escapeHtml(ownerName(log.owner))}${activityWhen(log).slice(0,16)!==log.date.slice(0,16)?' · 등록 '+titleDate(log.date):''}</small>${showTasks?quickEntryTrail(log):''}</div></details>`;
  }).join('');
}

function activityBlock(list, title = '활동 이력') {
  const personal = list.filter(log=>contactTypes.has(log.type)||log.type==='메모')
    .sort((a,b)=>activityWhen(b).localeCompare(activityWhen(a)));
  const changes = list.filter(log=>!contactTypes.has(log.type)&&log.type!=='메모');
  if (!list.length) return '';
  return `<div class="record-log">
    ${personal.length ? `<h3 class="subhead">${title} · 상담·메모 ${personal.length}건</h3>
      ${activityRows(personal.slice(0,3))}` : ''}
    ${personal.length>3?`<details class="record-fold" data-fold="prior"><summary>이전 상담·메모 ${personal.length-3}건</summary>${activityRows(personal.slice(3),false)}</details>`:''}
    ${changes.length?`<details class="record-fold" data-fold="events"><summary>업무 변경 이력 · ${changes.length}건</summary>${timeline(changes)}</details>`:''}
  </div>`;
}

function activityClock() {
  return `<label class="activity-clock">실제 활동 시각 (한국 시간)
    <input type="datetime-local" name="occurredAt" value="${now().slice(0,16)}" required></label>`;
}

function activityComposer(kind, item, label) {
  if (!canEdit(item)) return '';
  return `<details class="record-fold add-activity" data-fold="compose">
    <summary>＋ ${label}</summary>
    <form class="note-form" data-form="activity" data-kind="${kind}" data-id="${item.id}">
      ${field('유형', select('type',quickChannelsForEntry,'메모'))}
      ${field('활동 내용','<textarea required rows="2" name="text" maxlength="1000"></textarea>')}
      ${activityClock()}<p class="form-error full" role="alert"></p>
      <button class="button" type="submit">활동 추가</button>
    </form>
  </details>`;
}

function recordHistory(kind, item, leadVisit = null) {
  const recordIds = new Set([item.id]);
  if (kind==='lead') {
    if (item.dealId) recordIds.add(item.dealId);
    if (leadVisit) {
      recordIds.add(leadVisit.id);
      if (leadVisit.dealId) recordIds.add(leadVisit.dealId);
      for (const order of data.packReorders) if (order.visitId===leadVisit.id && order.dealId) recordIds.add(order.dealId);
    }
  }
  // A customer may have several inquiries. Only the customer view spans the account.
  const list = data.activities.filter(log => kind==='account' ? log.accountId===item.id
    : recordIds.has(log.recordId) || (leadVisit && log.visitId===leadVisit.id));
  const title = kind==='lead' ? '영업 활동 이력' : '활동 이력';
  return `<section class="record-activity" aria-label="${title}">
    ${recordFollowups(kind,item,leadVisit)}
    ${kind === 'ticket' ? activityComposer(kind,item,'활동 추가') : ''}
    ${activityBlock(list,title)}
  </section>`;
}

const statusFacts = new Set(['거래 단계', '처리 상태', '우선순위', '발송 상태', '당시 리드 상태', '당시 거래 단계']);

function facts(entries) {
  const rows = entries.map(([key, value]) => {
    const detail = value && statusFacts.has(key) ? badge(value) : escapeHtml(value || '—');
    return `<div><dt>${key}</dt><dd>${detail}</dd></div>`;
  });
  return `<dl class="facts">${rows.join('')}</dl>`;
}

function leadReadOnlyDetail(item) {
  const status = packLeadStatus(item);
  const active = !item.dealId && !['전환 완료', '상담 종료'].includes(status);
  const due = packLeadDue(item);
  const nextContact = due ? shortDate(due) : (active ? '미정' : '');
  const missing = [];

  function group(title, entries) {
    const rows = [];
    for (const [label, value] of entries) {
      const text = String(value ?? '').trim();
      if (text) {
        rows.push(`<div><dt>${label}</dt><dd>${escapeHtml(text)}</dd></div>`);
      } else {
        missing.push(label);
      }
    }
    return rows.length ? `<dl class="lead-detail-rows" aria-label="${title}">${rows.join('')}</dl>` : '';
  }

  const demand = group('문의 조건', [
    ['포장 용도', item.application],
    ['관심 모델', item.modelInterest],
    ['예상 월 사용량 (개)', item.monthlyQty],
    ['희망 공급 시작일', item.launchOn],
    ['유입 경로', ecoLeadSource(item)],
  ]);
  const contacts = group('담당 및 연락 정보', [
    ['담당자', item.owner && ownerName(item.owner)],
    ['이메일', item.email],
    ['연락처', item.phone],
    ['다음 연락일', nextContact],
  ]);
  const note = item.note?.trim();
  const extra = missing.length ? `<details class="lead-detail-missing">
    <summary>미입력 항목 ${missing.length}개</summary>
    <ul>${missing.map(label => `<li>${label}</li>`).join('')}</ul>
  </details>` : '';
  return `<section class="lead-detail" aria-label="리드 조회 정보">
    <header class="lead-detail-header">
      <div><h3>문의 내용</h3>${badge(status || '상태 미입력')}</div>
      <p${note ? '' : ' class="muted"'}>${escapeHtml(note || '입력된 문의 내용이 없습니다.')}</p>
    </header>
    <div class="lead-detail-body">${demand}${contacts}${extra}</div>
  </section>`;
}

function showLead(item, review = false) {
  const visit = data.fieldVisits.find(v=>v.leadId===item.id);
  const editable = canEdit(item) && !item.dealId && !visit;
  const fields = review ? { ...item, status: '검토 완료', followUp: item.followUp || day() } : item;
  const detail = editable ? form('update-lead', item.id, leadFields(fields)) : leadReadOnlyDetail(item);
  const convert = visit ? recordLink('pack-visit',visit.id,'샘플 상담 열기') : item.dealId ? recordLink('deal', item.dealId, '전환된 거래 보기') : editable ? action('pack-lead-visit','용기 상담 시작','primary',item.id) + action('convert', '일반 거래로 전환', '', item.id) : '';
  openDialog(review ? '리드 검토 결과 등록' : item.name, `${item.company} · ${shortId(item.id)}${item.topic ? ` · ${item.topic}` : ''}`,
    review ? detail : `${leadActivityHeader(item,visit)}${visit ? packFlowHeader(visit) : ''}${convert ? `<div class="pack-tools">${convert}</div>` : ''}${recordHistory('lead',item,visit)}${detail}${attachmentPanel('lead',item.id,'문의 첨부 자료',canEdit(item))}`,item.owner);
  if (isProposal && !review) window.addDemoRecordPicker?.('lead', item.id);
}

function showAccount(item) {
  const deals = data.deals.filter(deal => deal.accountId === item.id);
  const tickets = data.tickets.filter(ticket => ticket.accountId === item.id);
  const editable = canEdit(item);
  const detail = editable ? form('update-account', item.id, accountFields(item)) : facts([['업종', item.industry], ['대표 연락처', item.contact], ['대표 이메일', item.email],
    ['대표 연락처 직책', item.contactPosition], ['대표 연락처 전화번호', item.contactPhone], ['담당자', ownerName(item.owner)]]);
  const extra = editable ? '' : accountAddressSection(item, false) + accountContactsReadOnly(item.extraContacts || []);
  openDialog(item.name, `${item.industry || '업종 미지정'} · ${shortId(item.id)}`, `${editable ? `<div class="record-head">${quickLink('account',item,{label:'＋ 영업 활동 기록'})}</div>` : ''}
    ${recordHistory('account',item)}${customerChronology(item.id)}${packAccountActions(item)}${detail}${extra}${attachmentPanel('account',item.id,'고객사 공통 서류',editable)}${relatedContracts('account', item)}<section class="section-stack"><h3 class="subhead">영업 기회 · ${deals.length}건</h3>${table(['거래명', '단계', '금액'], deals.map(deal => [recordLink('deal', deal.id, deal.name), badge(deal.stage), money(deal.amount)]))}</section><section class="section-stack"><h3 class="subhead">지원 티켓 · ${tickets.length}건</h3>${table(['문의 제목', '상태'], tickets.map(ticket => [recordLink('ticket', ticket.id, ticket.title), badge(ticket.status)]))}</section>`,item.owner);
  if (isProposal) window.addDemoRecordPicker?.('account', item.id);
}

function accountContactsReadOnly(contacts) {
  if (!contacts.length) return '';
  return `<section class="section-stack account-contacts-readonly">
    <h3 class="subhead">추가 연락처</h3>
    ${contacts.map(contact => `<article class="account-contact-row"><h4>${escapeHtml(contact.name)}</h4>
      ${facts([['직책', contact.position], ['담당 업무', contact.responsibility], ['이메일', contact.email], ['연락처', contact.phone]])}
      ${contact.memo ? `<p class="note"><strong>메모</strong><br>${escapeHtml(contact.memo)}</p>` : ''}
    </article>`).join('')}
  </section>`;
}

function dealStagePicker(stage) {
  return `<fieldset class="deal-stages full"><legend>단계</legend><div>
      ${stages.map(({name})=>`<label class="${toneByStatus.get(name)}">
        <input type="radio" name="stage" value="${name}" required ${name===stage?'checked':''}><span>${name}</span>
      </label>`).join('')}</div></fieldset>`;
}

function dealEditForm(item, stage = item.stage) {
  const {task,completed}=salesProgressFor(data,{deal:item,lead:data.leads.find(l=>l.dealId===item.id)},day());
  const finished=completed.some(t=>t.title===item.next);
  const pending=pendingQuickTasks('deal',item);
  const linked=pending.some(t=>t.title===item.next);
  const next=finished&&!linked?'':item.next;
  const nextField=task && (!next||linked)
    ? input('next',next,'type="hidden"')+`<div class="full deal-next-summary">다음 조치는 대기 중인 후속 업무와 연동됩니다.</div>`
    : field(task?'별도 영업 계획 (대기 업무 우선)':'다음 조치', input('next',next,'maxlength="140"'), true);
  return form('update-deal', item.id, [
    input('accountId', item.accountId, 'type="hidden"'), field('거래명', input('name', item.name, 'required maxlength="80"'), true),
    dealStagePicker(stage), ownerField(item.owner),
    field('거래 금액 (만원)',input('amount',item.amount,item.wonAmount?'type="number" readonly step="0.0001"':'required type="number" min="1" max="99999999" step="1"')),
    field('예상 마감일', input('close', item.close, 'required type="date"')), nextField,
    memo('종료 메모 (실주 시 필수)', 'outcome', item.outcome),
  ].join(''), '거래 저장');
}

function editDeal(item) {
  const suggestedStage = ({ 발굴: '상담', 상담: '제안' })[item.stage] || item.stage;
  openDialog('상담 결과와 거래 단계 기록', item.name, dealEditForm(item, suggestedStage));
}

function showDeal(item) {
  const reorder=data.packReorders.find(o=>o.dealId===item.id);
  const visit = reorder ? packVisitById(reorder.visitId) : data.fieldVisits.find(v => v.dealId === item.id);
  if (visit) return showPackVisit(visit.id);
  const detail = canEdit(item) ? dealEditForm(item) : facts([['거래 단계', item.stage], ['거래 금액', money(item.amount)], ['예상 마감일', shortDate(item.close)], ['다음 조치', item.next], ['종료 메모', item.outcome], ['담당자', ownerName(item.owner)]]);
  const related = data.quotes.filter(quote => quote.dealId === item.id);
  const quotes = `<section class="section-stack" aria-labelledby="deal-quotes-title">
    <h3 class="subhead" id="deal-quotes-title">연결된 견적 · ${related.length}건</h3>
    ${related.map(dealQuoteSummary).join('')}
    ${canEdit(item) ? action('new-quote', '+ 견적 생성', 'text', item.id) : ''}
  </section>`;
  const source = data.leads.find(lead => lead.dealId === item.id);
  const links = [recordLink('account', item.accountId, '고객사 상세 보기'),
    source ? recordLink('lead', source.id, '전환 전 리드 보기') : '',
    item.closedAt ? meetingWeekAction(item.closedAt) : ''].filter(Boolean).join(' · ');
  openDialog(item.name, `${customer(item.accountId)} · ${shortId(item.id)}`, `<div class="record-head">${badge(item.stage)}<span>${escapeHtml(ownerName(item.owner))} · ${money(item.amount)}</span>${quickLink('deal',item,{label:'＋ 영업 활동 기록'})}</div>
    ${recordHistory('deal',item)}
    <details class="record-fold record-edit" data-fold="deal"><summary>거래 정보${canEdit(item)?' 수정':''} · 마감 ${titleDate(item.close)}</summary>${detail}</details>
    <div class="record-links">${links}</div>${quotes}${item.closedAt ? facts([['수주·실주 확정일', shortDate(item.closedAt)]]) : ''}${attachmentPanel('deal',item.id,'제안·협상 자료',canEdit(item))}${relatedContracts('deal', item)}`,item.owner);
  if (isProposal) window.addDemoRecordPicker?.('deal', item.id);
}

function showTicket(item, nextWork = false) {
  const order=packAllPurchases().find(o=>o.id===item.fieldOrderId);
  const edit = form('update-ticket', item.id, [
    input('accountId', item.accountId, 'type="hidden"'), field('문의 제목', input('title', item.title, 'required maxlength="80"'), true),
    ticketContractField(item.accountId, item.contractId),
    field('문의 구분',select('issueKind',['납기·배송','수량 부족','파손·변형','밀폐·누수','규격·호환','기타'],item.issueKind,'','선택')),
    order ? field('문의 대상 품목',select('fieldItemCode',order.items.map(i=>({value:i.code,label:i.code+' · '+i.name})),item.fieldItemCode,'','발주 전체')) : '',
    field('처리 상태', select('status', ticketStates, nextWork && item.status === '접수' ? '처리 중' : item.status)), field('우선순위', select('priority', priorities, item.priority)), ownerField(item.owner),
    field('접수 채널', select('source', ticketSources, item.source)), field('응답 기한 (한국 시간)', input('due', item.due, 'required type="datetime-local"')),
    item.firstResponseAt ? '' : `<label class="check-field"><input type="checkbox" name="recordResponse" value="yes"${nextWork ? ' checked' : ''}>첫 응대 기록</label>`,
    memo('문의 내용', 'note', item.note), memo('해결 내용 (해결 시 필수)', 'resolution', item.resolution),
  ].join(''));
  const detail = canEdit(item) ? edit : facts([['처리 상태', item.status], ['우선순위', item.priority], ['담당자', ownerName(item.owner)], ['응답 기한', shortDate(item.due)], ['문의 내용', item.note], ['해결 내용', item.resolution]]);
  if (nextWork) {
    openDialog('지원 티켓 처리 결과 등록', item.title, detail + attachmentPanel('ticket',item.id,'현장 사진·처리 증빙',canEdit(item)));
    return;
  }
  openDialog(item.title, `${customer(item.accountId)} · ${shortId(item.id)} · ${item.source}`, `${recordLink('account', item.accountId, '고객사 상세 보기')}${order ? ' · '+recordLink('pack-purchase',order.id,'발주 보기 · '+order.reference) : ''}${facts([['문의 구분',item.issueKind],['대상 품목',item.fieldItemCode || (order?'발주 전체':'')]])}${item.contractId ? ` · ${recordLink('contract', item.contractId, '계약 상세 보기')}` : ''}<div class="section-stack">${facts([['첫 응대 시각', shortDate(item.firstResponseAt)], ['해결 시각', shortDate(item.resolvedAt)]])}</div>${recordHistory('ticket',item)}<div class="section-stack">${detail}</div>${attachmentPanel('ticket',item.id,'현장 사진·처리 증빙',canEdit(item))}`,item.owner);
  if (isProposal) window.addDemoRecordPicker?.('ticket', item.id);
}

const recordTypes = {
  lead: { list: 'leads', show: showLead }, account: { list: 'accounts', show: showAccount },
  deal: { list: 'deals', show: showDeal }, ticket: { list: 'tickets', show: showTicket },
};

function getRecord(kind, id) {
  return data[recordTypes[kind].list].find(item => item.id === id);
}

function showRecord(kind, id) {
  const item = getRecord(kind, id);
  if (item) {
    if (['lead','account','deal'].includes(kind)) rememberQuickTarget(kind,item);
    recordTypes[kind].show(item);
  }
}

const searchKinds = { 'pack-visit':'용기 상담·발주', lead: '리드', account: '고객사', deal: '영업 기회', quote: '견적', contract: '계약', ticket: '지원 티켓', followup: '후속 업무' };
const normalizeSearch = value => value.normalize('NFKC').toLocaleLowerCase('ko-KR');

function searchItems(term, selectedKind = '') {
  const query = normalizeSearch(term).trim();
  if (!query) return '<p class="empty">고객사명, 기록 제목, 이메일 또는 번호를 입력하세요.</p>';
  const words = query.split(/\s+/);
  const collections = {
    'pack-visit':[data.fieldVisits.map(v=>({...v,title:v.purpose})),v=>[customer(v.accountId),v.modelInterest,...samplePlanSearch(v.samplePlan),...packSamplesFor(v.id).map(s=>sampleItemSearch(s.spec)),...packPurchases(v).map(o=>o.reference),...packDesignFor(v).map(e=>e.title+' '+e.documentRef)]],
    lead: [data.leads, item => [item.company, item.email,item.phone,item.application,item.modelInterest]],
    account: [data.accounts, accountSearchFields],
    deal: [data.deals, item => [customer(item.accountId)]],
    quote: [data.quotes, item => [item.customerName, item.dealName]],
    contract: [data.contracts, item => [customer(item.accountId), item.reference]],
    ticket: [data.tickets, item => [customer(item.accountId)]],
    followup: [data.followups, item => [followupTargetTitle(item), item.accountId ? customer(item.accountId) : '']],
  };
  const matches = [];
  for (const kind of selectedKind ? [selectedKind] : Object.keys(searchKinds)) {
    const [records, details] = collections[kind];
    for (const item of records) {
      const name = item.title || item.name;
      const fields = details(item);
      const text = normalizeSearch([item.id, name, searchKinds[kind], ...fields].join(' '));
      if (!words.every(word => text.includes(word))) continue;
      const title = normalizeSearch(name);
      const rank = title === query || normalizeSearch(item.id) === query ? 0 : title.startsWith(query) ? 1 : 2;
      matches.push({ kind, id: item.id, name, context: fields[0] || item.id, rank });
    }
  }
  if (!matches.length) return '<p class="empty">검색 결과가 없습니다.</p>';
  const limit = 20;
  const list = matches.sort((a, b) => a.rank - b.rank).slice(0, limit).map(item =>
    `<button type="button" class="search-result" data-action="${item.kind}" data-id="${escapeHtml(item.id)}"><span><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.context)}</small></span>${badge(searchKinds[item.kind])}</button>`).join('');
  return `${matches.length > limit ? `<p class="panel-caption search-summary">${matches.length}건 중 ${limit}건 표시 · 검색어나 유형으로 좁혀 주세요.</p>` : ''}${list}`;
}

function refreshSearchResults() {
  const query = dialog.querySelector('[data-input="global"]').value;
  const kind = dialog.querySelector('[data-search-kind]').value;
  dialog.querySelector('.search-results').innerHTML = searchItems(query, kind);
}

function openSearch() {
  const kinds = Object.entries(searchKinds).map(([value, label]) => ({ value, label }));
  openDialog('통합 검색', '', `<div class="search-controls"><input type="search" data-input="global" aria-label="검색어" placeholder="고객사명, 제목, 이메일 또는 번호">${select('searchKind', kinds, '', 'data-search-kind aria-label="검색 유형"', '모든 유형')}</div><div class="search-results" aria-live="polite">${searchItems('')}</div>`);
  dialog.querySelector('input').focus();
}

const operationMessages = {
  lead: ['신규 리드를 등록했습니다.', '리드를 저장했습니다.'],
  account: ['고객사를 등록했습니다.', '고객사를 저장했습니다.'],
  deal: ['거래를 등록했습니다.', '거래를 저장했습니다.'],
  ticket: ['지원 티켓을 접수했습니다.', '티켓을 저장했습니다.'],
};

async function submitRecord(element, values) {
  const { form, id, version, kind: activityKind } = element.dataset;
  const [mode, entity] = form.split('-');
  const action = mode === 'activity' ? 'activity' : form === 'new-deal' && id ? 'convert' : mode === 'new' ? 'create' : 'update';
  const kind = action === 'activity' ? activityKind : action === 'convert' ? 'lead' : entity;
  const button = element.querySelector('[type="submit"]');
  const errorSlot = element.querySelector('.form-error');
  const finish = beginPendingAction(button, action === 'convert' ? '전환 중…' : '저장 중…');
  errorSlot.textContent = '';
  try {
    const result = await api('/api/records', { action, kind, values, id, version: Number(version) });
    const message = action === 'activity' ? '활동을 기록했습니다.' : action === 'convert' ? '리드를 영업 기회로 전환했습니다.' : operationMessages[kind][action === 'update' ? 1 : 0];
    const refreshed = await refreshWorkspace();
    // Keep sibling forms intact, including dynamic contacts, addresses and their original version.
    if (element.isConnected && dialog.open && element.closest('#record-dialog') && !element.dataset.nextWork) {
      const scroll = dialog.scrollTop;
      const pending = changedForms(dialog).filter(other => other !== element);
      const folded = new Map([...dialog.querySelectorAll('details[data-fold]')].map(d=>[d.dataset.fold,d.open]));
      rememberForm(element);
      if (refreshed) {
        showRecord(action === 'convert' ? 'deal' : kind, result.id);
        for (const other of pending) {
          const slot = [...dialog.querySelectorAll('form[data-form]')].find(f =>
            f.dataset.form === other.dataset.form && f.dataset.id === other.dataset.id);
          if (slot) slot.replaceWith(other);
          else dialog.querySelector('.dialog-body').append(other);
        }
        for (const fold of dialog.querySelectorAll('[data-fold]')) {
          if (folded.has(fold.dataset.fold)) fold.open = folded.get(fold.dataset.fold);
          if (action==='activity' && fold.classList.contains('contact-row') && folded.has(fold.dataset.fold)) fold.open=false;
          if (pending.some(f=>fold.contains(f))) fold.open=true;
        }
        dialog.scrollTop = scroll;
      } else if (action === 'activity') {
        element.reset();
        rememberForm(element);
      }
      notify(message + (pending.length ? ' 다른 입력은 아직 저장되지 않았습니다.' : '') +
        (refreshed ? '' : ' 새로고침 후 확인하세요.'), 'success', dialog.querySelector('[data-dialog-feedback]'));
    } else showDialogSave(element, refreshed, () => showRecord(action === 'convert' ? 'deal' : kind, result.id), message);
  } catch (error) {
    showActionError(errorSlot, error);
    if (error.status === 409 && id) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'button text';
      retry.textContent = '서버 기록 다시 열기';
      retry.addEventListener('click', () => afterDraftCheck(dialog, async () => {
        if (await refreshWorkspace()) showRecord(kind, id);
      }));
      errorSlot.append(' ', retry);
    }
  } finally { finish(); }
}

function toggleMenu(open) {
  const control = document.querySelector('.menu-toggle');
  const returnFocus = !open && sidebar.classList.contains('open');
  if (open) sidebar.style.setProperty('--menu-top', `${control.closest('.topbar').getBoundingClientRect().bottom}px`);
  sidebar.classList.toggle('open', open);
  control.setAttribute('aria-expanded', String(open));
  control.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기');
  if (open) sidebar.querySelector('summary')?.focus({ preventScroll: true });
  if (returnFocus && control.getClientRects().length) control.focus({ preventScroll: true });
}

function restoreSidebarGroups() {
  const key = 'salesinfo:sidebar-collapsed-groups';
  const groups = [...document.querySelectorAll('#sidebar [data-nav-group]')];
  const collapsed = new Set(readWorkspaceMenus('localStorage', key));
  const save = () => saveWorkspaceMenus('localStorage', key, groups.filter(group => !group.open).map(group => group.dataset.navGroup));
  for (const group of groups) {
    group.open = !collapsed.has(group.dataset.navGroup);
    group.addEventListener('toggle', save);
  }
}

function restoreDesktopSidebar() {
  const key = 'salesinfo:sidebar-compact';
  const rail = document.querySelector('.sidebar-rail');
  const toggle = document.querySelector('.desktop-sidebar-toggle');
  for (const group of document.querySelectorAll('.sidebar-groups [data-nav-group]')) {
    const links = document.createElement('div');
    links.className = 'sidebar-rail-group';
    links.toggleAttribute('data-admin-only', group.hasAttribute('data-admin-only'));
    links.toggleAttribute('data-team-reference', group.hasAttribute('data-team-reference'));
    links.hidden = group.hidden;
    for (const source of group.querySelectorAll('a')) {
      const link = source.cloneNode(true);
      const icon = link.firstElementChild;
      icon.remove();
      link.title = link.getAttribute('aria-label') || link.textContent.trim();
      link.setAttribute('aria-label', link.title);
      link.replaceChildren(icon);
      links.append(link);
    }
    rail.append(links);
  }
  const apply = compact => {
    document.body.classList.toggle('sidebar-compact', compact);
    toggle.setAttribute('aria-expanded', String(!compact));
    toggle.title = compact ? '왼쪽 메뉴 펼치기' : '왼쪽 메뉴 접기';
    toggle.setAttribute('aria-label', toggle.title);
  };
  let compact = false;
  try { compact = localStorage.getItem(key) === 'true'; } catch { /* Layout remains available without storage. */ }
  apply(compact);
  toggle.addEventListener('click', () => {
    compact = !compact;
    apply(compact);
    try { localStorage.setItem(key, String(compact)); } catch { /* The layout still applies to the current page. */ }
  });
  matchMedia('(max-width: 740px)').addEventListener('change', () => toggleMenu(false));
}

document.addEventListener('click', async event => {
  if (event.target.closest('.skip')) {
    event.preventDefault();
    main.focus();
    return;
  }
  if (event.target.closest('.sidebar a, .mobile-home-link')) toggleMenu(false);
  const control = event.target.closest('[data-action]');
  if (!control) return;
  const { action: command, id } = control.dataset;
  if (dialog.contains(control) && dialog.querySelector('form[data-form]') &&
      !control.closest('form') && !['close','quick-open','attachment-download','attachment-remove'].includes(command) &&
      (changedForms(dialog).length || dialog.querySelector('form [data-pending]'))) {
    event.preventDefault();
    afterDraftCheck(dialog, () => control.click());
    return;
  }
  if (command.startsWith('quick-')) return quickClick(command,id,control);
  if (command === 'open-next-work') return openNextWork(id, control);
  if (command === 'refresh') return afterDraftCheck(document, async () => {
    control.disabled = true;
    if (await refreshWorkspace()) notify(isProposal ? '이 브라우저에 저장된 데이터를 다시 불러왔습니다.' : '서버에서 최신 데이터를 불러왔습니다.');
    control.disabled = false;
  });
  if (Object.hasOwn(recordTypes, command)) { showRecord(command, id); return; }
  if (handlePackClick(command,id,control)) return;
  if (handleAdministrationClick(command, id, control)) return;
  if (handleStaffClick(command, id)) return;
  if (handleEnrollmentClick(command, id)) return;
  if (handleMeetingClick(command, id)) return;
  if (handleLifecycleClick(command, id)) return;
  if (await handleOperationClick(command, id, control)) return;
  switch (command) {
    case 'email-signout': await signOutEmail(); break;
    case 'menu': toggleMenu(control.getAttribute('aria-expanded') !== 'true'); break;
    case 'close-menu': toggleMenu(false); break;
    case 'search': openSearch(); break;
    case 'review-more': reviewLimit+=8;refreshReview('[data-review-topic="'+reviewTopic+'"]');break;
    case 'close': afterDraftCheck(dialog, () => dialog.close()); break;
    case 'new-lead': newLead(); break;
    case 'new-account': newAccount(); break;
    case 'address-search': await toggleAddressSearch(control); break;
    case 'add-delivery-site': {
      const list = control.form.querySelector('[data-delivery-sites]');
      list.insertAdjacentHTML('beforeend', addressBlock({}, true, true));
      list.lastElementChild.querySelector('[data-address-field="name"]').focus();
      break;
    }
    case 'remove-delivery-site':
      control.form.querySelector('[data-action="add-delivery-site"]').focus();
      control.closest('[data-delivery-site]').remove();
      break;
    case 'add-account-contact': {
      const list = control.form.querySelector('[data-account-contact-list]');
      list.insertAdjacentHTML('beforeend', accountContactRow());
      list.lastElementChild.querySelector('input').focus();
      break;
    }
    case 'remove-account-contact':
      control.form.querySelector('[data-action="add-account-contact"]').focus();
      control.closest('[data-account-contact]').remove();
      break;
    case 'new-deal': newDeal(); break;
    case 'new-ticket': newTicket(); break;
    case 'convert': newDeal(id); break;
    case 'board': case 'list': case 'field-board':
      boardView = command;
      render();
      main.querySelector(`[data-action="${command}"]`)?.focus();
      break;
    case 'analysis-group':
      analysisGroup = id;
      document.querySelectorAll('[data-action="analysis-group"]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.id === id)));
      document.querySelector('#feature-results').innerHTML = featureResults();
      break;
  }
});

document.addEventListener('input', event => {
  const input = event.target;
  if (input.dataset.addressField === 'baseAddress') queueAddressMap(input);
  if (input.dataset.input === 'global') refreshSearchResults();
  if (input.dataset.input === 'analysis') {
    analysisQuery = input.value;
    document.querySelector('#feature-results').innerHTML = featureResults();
  }
  if (input.dataset.input === 'account-search') {
    accountQuery = input.value;
    document.querySelector('#account-results').innerHTML = accountResults();
  }
  if (input.willValidate) input.setCustomValidity('');
  if (input.form) {
    const output = actionFeedbackFor(input);
    if (output && output.dataset.tone !== 'pending') output.textContent = '';
  }
});

document.addEventListener('change', event => {
  const select = event.target;
  if (select.dataset.addressField === 'baseAddress') updateAddressMap(select.closest('.account-address'), select.value);
  if (select.hasAttribute('data-search-kind')) {
    refreshSearchResults();
    return;
  }
  if (select.hasAttribute('data-month')) {
    reportingMonth = select.value;
    render();
    main.querySelector('[data-month]')?.focus();
    return;
  }
  if (!select.hasAttribute('data-filter')) return;
  if (select.name === 'salesProgressCompany') filters.salesProgressRecord = '';
  filters[select.name] = select.value;
  render();
  main.querySelector(`[name="${select.name}"]`)?.focus();
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  if (form.querySelector('[type="submit"]').disabled || (dialog.contains(form) && dialog.querySelector('form [data-pending]'))) return;
  for (const control of form.elements) {
    if (control.required && !control.value.trim()) {
      control.setCustomValidity('내용을 입력해 주세요.');
      control.reportValidity();
      return;
    }
  }
  const fields = [...new FormData(form)].filter(([key]) => !key.startsWith('extraContact') && !key.startsWith('deliverySite'));
  const values = Object.fromEntries(fields.map(([key, value]) => [key, value.trim()]));
  const contacts = form.querySelector('[data-account-contact-list]');
  const sites = form.querySelector('[data-delivery-sites]');
  if (sites) values.deliverySites = editedDeliverySites(sites);
  if (contacts) values.extraContacts = editedAccountContacts(contacts);
  submitRecord(form, values);
});

document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !dialog.open && workspaceState === 'ready') {
    event.preventDefault();
    openSearch();
  }
  if (event.key === 'Escape' && !dialog.open) toggleMenu(false);
});

dialog.addEventListener('close', () => {
  const target = dialogTrigger?.isConnected ? dialogTrigger : main;
  target.focus({ preventScroll: true });
});

dialog.addEventListener('cancel', event => {
  event.preventDefault();
  afterDraftCheck(dialog, () => dialog.close());
});

window.addEventListener('hashchange', () => {
  const requestedHash = location.hash;
  const navigate = () => {
    if (location.hash !== requestedHash) history.replaceState(history.state, '', location.pathname + location.search + requestedHash);
    renderedHash = requestedHash;
    if (requestedHash.startsWith('#followups?')) followupQuery = '';
    if (dialog.open) dialog.close();
    render();
    window.scrollTo(0, 0);
    if (!restoreWorkspaceMenuFocus(currentRoute())) main.focus({ preventScroll: true });
    void syncFollowupViews();
  };
  if (document.querySelector('form [data-pending]') || changedForms(document).length) {
    history.replaceState(history.state, '', location.pathname + location.search + renderedHash);
    afterDraftCheck(document, navigate);
    return;
  }
  navigate();
});

restoreSidebarGroups();
restoreDesktopSidebar();
render();
refreshWorkspace();

