'use strict';

const salesCompanyKey = name => normalizeSearch(name).trim().replace(/\s+/g, ' ');
const byNewest = field => (a, b) => b[field].localeCompare(a[field]) || a.id.localeCompare(b.id);

function salesProgressCompanies(workspace) {
  const companies = new Map(workspace.accounts.map(account => [salesCompanyKey(account.name), { name: account.name, id: account.id }]));
  for (const lead of workspace.leads) {
    const key = salesCompanyKey(lead.company);
    if (!lead.accountId && !lead.dealId && !companies.has(key)) companies.set(key, { name: lead.company });
  }
  return companies;
}

function salesProgressRecords(workspace, company) {
  const key = salesCompanyKey(company.name);
  const deals = company.id ? workspace.deals.filter(deal => deal.accountId === company.id) : [];
  const latestLeads = [...workspace.leads].sort(byNewest('date'));
  const matchingLeads = latestLeads.filter(lead => !lead.dealId &&
    (lead.accountId ? lead.accountId === company.id : salesCompanyKey(lead.company) === key));
  const visits = (workspace.fieldVisits || []).filter(v => v.accountId === company.id);
  const records = [
    ...visits.map(visit => ({id:visit.id, name:visit.purpose, date:visit.visitedOn, visit})),
    ...deals.filter(d => !visits.some(v => v.dealId === d.id) && !(workspace.packReorders||[]).some(o=>o.dealId===d.id)).map(deal => ({ id: deal.id, name: deal.name, date: deal.createdAt, deal, lead: latestLeads.find(lead => lead.dealId === deal.id) })),
    ...matchingLeads.filter(l => !visits.some(v => v.leadId === l.id)).map(lead => ({ id: lead.id, name: lead.name, date: lead.date, lead })),
  ];
  return records.sort(byNewest('date'));
}

function salesProgressFor(workspace, { deal, lead }, today, flow = 'sample') {
  const won = deal?.stage === '수주';
  const lost = deal?.stage === '실주';
  const contract = won ? workspace.contracts.filter(item => item.dealId === deal.id).sort(byNewest('createdAt'))[0] : null;
  const quotes = deal ? workspace.quotes.filter(item => item.dealId === deal.id && (item.id===contract?.quoteId || !workspace.quotes.some(n=>n.previousId===item.id))).sort(byNewest('createdAt')) : [];
  const quote = quotes.find(item => item.id === contract?.quoteId) || quotes[0];
  const expired = Boolean(quote?.validUntil && quote.validUntil < today && !won && !lost);
  const approved = quote?.status === '승인' && !expired;
  const firstCalls = lead ? workspace.followups.filter(item => leadFirstContact(item,lead.id)) : [];
  const firstContact = firstCalls.find(item=>item.status==='대기') || firstCalls.at(-1);
  const reviewed = lead?.status === '검토 완료';
  const contacted = reviewed || firstContact?.status === '완료';
  const activeIndex = !deal ? (reviewed ? 2 : 1)
    : lost ? 3 : won ? 6 : approved ? 5 : quote || ['제안', '협상'].includes(deal.stage) ? 4 : 3;

  const source = (kind, item, label) => item ? { kind, id: item.id, label } : null;
  const leadSource = source('lead', lead, '리드 열기');
  const dealSource = source('deal', deal, '거래 열기');
  const quoteSource = source('quote', quote, '견적 열기');
  const contractSource = source('contract', contract, '계약 열기');
  const step = (status, detail, record = null) => ({ status, detail, record });
  const noRecord = step('기록 없음', '연결된 리드 기록 없음');
  const upcoming = step(lost ? '해당 없음' : '대기', '');
  const contractState = contract && contractLabel(contract, today);
  const rows = [
    lead ? step('완료', lead.source, leadSource) : noRecord,
    lead ? step(activeIndex === 1 ? '현재' : contacted ? '완료' : firstContact?.status === '대기' ? '미완료' : '기록 없음', contacted
      ? (reviewed ? '리드 검토 완료' : deal ? '첫 연락 업무 완료' : '첫 연락 업무 완료 · 리드 검토 중')
      : deal ? (firstContact?.status === '대기' ? '첫 연락 업무 대기' : '첫 연락 완료 기록 없음') : lead.status,
    source('followup', firstContact, '첫 연락 업무 열기') || leadSource) : noRecord,
    deal && lead ? step('완료', '리드 전환 완료', dealSource) : deal ? step('해당 없음', '연결된 리드 없음', dealSource) : upcoming,
    deal ? step(lost ? '실주' : activeIndex > 3 ? '완료' : '현재', deal.stage, dealSource) : upcoming,
    quote ? step(approved ? '완료' : won || lost ? '미완료' : quote.status === '반려' || expired ? '재검토' : '현재',
      expired ? `${quote.status} · 유효일 경과` : quote.status, quoteSource)
      : activeIndex === 4 ? step('현재', '견적 미등록', dealSource) : won ? step('기록 없음', '연결된 견적 없음') : upcoming,
    won ? step('완료', '수주 기록', dealSource) : approved && !lost ? step('현재', '수주 대기', quoteSource) : upcoming,
    contract ? step(contractState === '준비' ? '현재' : '완료', contractState, contractSource)
      : won ? step('현재', '계약 미등록', dealSource) : upcoming,
  ];
  if (activeIndex === 2) rows[2] = step('현재', '영업 기회 미전환', leadSource);

  const activeTitle = [
    '', lead?.status === '신규' && !contacted ? '첫 연락 대기' : '리드 검토',
    flow === 'general' ? '일반 거래 전환 대기' : '용기 상담 시작 대기', deal?.stage,
    expired ? '견적 유효일 경과' : quote?.status === '승인 대기' ? '견적 승인 대기' : quote?.status === '반려' ? '견적 반려' : '견적 작성',
    '고객 수락 확인·수주 대기',
    contract ? ({ 준비: '계약 준비', 종료: '계약 종료', 만료: '계약 만료', '시작 예정': '계약 시작 예정', '갱신 검토': '계약 갱신 검토' }[contractState] || '계약 등록 완료') : '계약 등록 대기',
  ][activeIndex];
  const owner = contract?.owner || deal?.owner || lead?.owner;
  const approving = activeIndex === 4 && quote?.status === '승인 대기';
  const currentOwner = approving ? approvalInfo(quote).reviewer : ownerName(owner);

  const targets = new Map([['lead', lead?.id], ['deal', deal?.id], ['contract', contract?.id]]);
  const linkedTasks = workspace.followups.filter(item => targets.get(item.targetKind) === item.targetId);
  const pending = linkedTasks.filter(item => item.status === '대기')
    .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id));
  const [task, ...otherPending] = pending;
  const completed = linkedTasks.filter(item => item.status === '완료').sort((a, b) =>
    (b.completedAt || b.createdAt).localeCompare(a.completedAt || a.createdAt) || a.id.localeCompare(b.id));
  const nextAction = (title, basis, record, due = '', assignee = currentOwner) => ({ title, basis, record, due, assignee });
  let next;
  if (task) {
    next = nextAction(task.title, '등록된 후속 업무', source('followup', task, '후속 업무 열기'), task.due, ownerName(task.owner));
  } else if (lost) {
    next = nextAction('실주 처리 완료', deal.outcome || '거래에서 종료 메모를 확인하세요.', dealSource, '', '');
  } else if (contract) {
    if (contractState === '종료' || contractState === '만료') {
      next = nextAction('등록된 후속 업무 없음', '계약 종료 상태를 확인하세요.', contractSource, '', '');
    } else if (contractState === '준비' || contractState === '시작 예정') {
      next = nextAction('계약 시작 일정 확인', '계약 시작일', contractSource, contract.startsOn);
    } else if (contract.renewalOn) {
      next = nextAction('갱신 검토', '계약에 등록된 갱신 검토일', contractSource, contract.renewalOn);
    } else {
      next = nextAction('갱신 검토일 확인', '단계 기준 안내', contractSource);
    }
  } else if (won) {
    next = nextAction('수주 거래에 계약 등록', '단계 기준 안내', dealSource);
  } else if (activeIndex === 5) {
    next = nextAction(quoteNextStep(quote).title, '견적 처리 상태', quoteSource, quote.validUntil);
  } else if (activeIndex === 4) {
    if (expired && approving) next = nextAction('유효일이 지난 견적을 반려하고 재요청 안내', '단계 기준 안내', quoteSource);
    else if (expired || quote?.status === '반려') next = nextAction('견적 조건·유효일 수정 후 재요청', '단계 기준 안내', quoteSource);
    else if (approving) next = nextAction(quoteNextStep(quote).title, '승인 요청 기록', quoteSource, quote.validUntil);
    else if (quote) next = nextAction('견적 검토 후 승인 요청', '단계 기준 안내', quoteSource, quote.validUntil);
    else next = nextAction(deal.next || '견적 작성 및 승인 요청', deal.next ? '거래에 등록된 다음 조치' : '단계 기준 안내', dealSource);
  } else if (deal) {
    next = nextAction(deal.next || (deal.stage === '상담' ? '고객 요구사항과 도입 범위 확인' : '고객에게 연락해 도입 가능성 확인'),
      deal.next ? '거래에 등록된 다음 조치' : '단계 기준 안내', dealSource);
  } else {
    const title = reviewed ? (flow === 'general' ? '일반 거래로 전환' : '포장 용도 확인 후 용기 상담 시작')
      : lead.status === '신규' && !contacted ? '고객에게 첫 연락' : '요구사항 및 리드 검토 결과 기록';
    next = nextAction(title, lead.followUp ? '리드에 등록된 다음 연락일' : '단계 기준 안내', leadSource, lead.followUp);
  }
  const alreadyCompleted = !task && completed.some(item => item.title === next.title);
  if (alreadyCompleted) next = nextAction('대기 중인 후속 업무 없음', '아래에서 최근 완료한 업무를 확인할 수 있습니다.', null, '', '');
  return { rows, activeIndex, activeTitle, currentOwner, next, task, otherPending, completed,
    versions: linkedTasks.map(item => `${item.id}:${item.version}`).sort().join(','),
    target: contractSource || dealSource || leadSource, owner, suggestedTitle: task || lost || alreadyCompleted || !next.assignee ? '' : next.title };
}

function salesProgressLink(record) {
  return record ? recordLink(record.kind, record.id, record.label) : '';
}

document.addEventListener('toggle', event => {
  const section = event.target;
  if (!section.open && section.isConnected && section.matches('.sales-followup-editor')) {
    void syncFollowupViews();
  }
}, true);

function salesFollowupActions(task) {
  if (!canEdit(task)) return '';
  if (task.status === '완료') return canReopenTask(task) ? workflowForm('followup', 'reopen', task, '', '다시 대기로', 'button') : '';
  const complete = sampleTaskAction(task) || workflowForm('followup', 'complete', task, '', '완료 처리', 'button');
  if (task.originKey) return complete;
  const fields = `<div class="form-grid">
    ${task.visitPlan ? field('담당자',escapeHtml(ownerName(task.owner))+' · 상담 정보에서 변경') : ownerField(task.owner)}
    ${field('업무 기한', input('due', task.due, 'type="date" required'))}${scheduleReasonField()}
  </div>`;
  return `${complete}<details class="sales-followup-editor sales-followup-edit">
    <summary class="button">업무 수정</summary>
    ${workflowForm('followup', 'update', task, fields, '변경 저장')}
  </details>`;
}

function salesFollowupEditor(progress) {
  const { kind, id } = progress.target;
  if (!canEdit(workflowTarget(kind, id))) return '';
  const { suggestedTitle, next, owner, task } = progress;
  const title = suggestedTitle.length <= 80 ? suggestedTitle : '';
  const due = !task && next.due >= day() ? next.due : day();
  const fields = `<input type="hidden" name="target" value="${escapeHtml(`${kind}|${id}`)}">
    <div class="form-grid">
      ${field('업무명', input('title', title, 'required maxlength="80"'), true)}
      ${ownerField(owner)}
      ${field('업무 기한', input('due', due, 'type="date" required'))}
    </div>`;
  return `<details class="sales-followup-editor"><summary class="button">+ 후속 업무 등록</summary>
    ${workflowForm('followup', 'create', null, fields, '업무 등록')}
  </details>`;
}

function salesFollowupRows(tasks, finished = false) {
  return tasks.map(item => `<li>
    <div>${badge(taskLabel(item))} ${recordLink('followup', item.id, item.title)}
      <p>${escapeHtml(ownerName(item.owner))} · ${escapeHtml(fullDate(item.due))} 기한
        ${finished && item.completedAt ? ` · ${escapeHtml(shortDate(item.completedAt))} 완료` : ''}</p>
    </div>${salesFollowupActions(item)}${followupHistory(item)}</li>`).join('');
}

function salesNextWork(progress, recordId) {
  const { next, task, otherPending, completed } = progress;
  return `<div class="sales-next-work" data-sales-followup-panel="${escapeHtml(recordId)}">
    <h3>다음에 할 일</h3>${task ? `${badge(taskLabel(task))} ` : ''}<strong>${escapeHtml(next.title)}</strong>
    <p>${escapeHtml(next.basis)}${next.due ? ` · ${escapeHtml(fullDate(next.due))}` : ''}</p>
    ${next.assignee ? `<p>담당자 ${escapeHtml(next.assignee)}</p>` : ''}
    <div class="sales-next-actions">${salesProgressLink(next.record)}${task ? salesFollowupActions(task) + followupHistory(task) : ''}</div>
    <p class="action-feedback" data-sales-followup-feedback role="status"></p>
    ${otherPending.length ? `<div class="sales-followup-list"><h4>다른 대기 업무</h4><ul>${salesFollowupRows(otherPending)}</ul></div>` : ''}
    ${completed.length ? `<details class="sales-followup-list" data-sales-completed open><summary>완료한 업무</summary>
      <ul>${salesFollowupRows(completed, true)}</ul></details>` : ''}
    ${salesFollowupEditor(progress)}
  </div>`;
}

function salesProgressSummary(progress, recordId) {
  return `<div><h3>현재 단계</h3><strong>${toneByStatus.has(progress.activeTitle) ? badge(progress.activeTitle) : escapeHtml(progress.activeTitle)}</strong><p>담당자 ${escapeHtml(progress.currentOwner)}</p></div>
    ${salesNextWork(progress, recordId)}`;
}

function refreshSalesFollowupSummary(container) {
  const recordId = container.querySelector('[data-sales-followup-panel]').dataset.salesFollowupPanel;
  const deal = getRecord('deal', recordId);
  const lead = getRecord('lead', container.dataset.salesLead);
  const progress = salesProgressFor(data, { deal, lead }, day(), container.dataset.salesFlow);
  if (container.dataset.salesVersions === progress.versions) return false;
  const histories = openedFollowupHistories(container);
  const completedWasClosed = container.querySelector('[data-sales-completed]')?.open === false;
  container.dataset.salesVersions = progress.versions;
  container.innerHTML = salesProgressSummary(progress, recordId);
  const completed = container.querySelector('[data-sales-completed]');
  if (completed && completedWasClosed) completed.open = false;
  restoreFollowupHistories(container, histories);

  if (!deal && container.dataset.salesFlow !== 'general') return true;
  main.querySelectorAll('.flow-step-list .flow-step').forEach((step, index) => {
    const current = index === progress.activeIndex;
    if (current) step.setAttribute('aria-current', 'step');
    else step.removeAttribute('aria-current');
    const status = step.querySelector('.sales-step-progress');
    if (status) status.outerHTML = salesStepProgress(progress.rows[index]);
  });
  return true;
}

function salesFollowupFeedback(panelId, message, tone, taskId) {
  const panel = main.querySelector('[data-sales-followup-panel]');
  const output = panel?.dataset.salesFollowupPanel === panelId ? panel.querySelector('[data-sales-followup-feedback]') : null;
  if (output && taskId) {
    [...panel.querySelectorAll('button[data-action="followup"]')].find(link => link.dataset.id === taskId)?.focus();
  }
  notify(message, tone, output || feedback);
}

function visitFlowProgress(visit, flow) {
  const samples = packSamplesFor(visit.id);
  const design = packDesignFor(visit).at(-1);
  const quote = data.quotes.find(q => q.id === visit.quoteId);
  const orders = packPurchases(visit);
  const adopted = samples.some(s => s.status === '채택');
  const recommended = packDesignPending(visit) ? 'design' : orders.length || quote || adopted ? 'order' : 'sample';
  const section = flow || recommended;
  const current = visit.disposition === '진행';
  const row = (done, detail = '') => ({ status: done ? '완료' : current ? '대기' : visit.disposition, detail });
  let rows = [];
  if (section === 'sample') {
    const plan = pendingSamplePlan(visit);
    rows = [
      visit.leadId ? row(true) : { status: '직접 상담' },
      row(true, visit.visitedOn),
      row(Boolean(samples.length || plan?.confirmed), plan && samplePlanStage(plan)),
      row(samples.some(s => s.deliveredOn)),
      row(adopted),
    ];
  } else if (section === 'design' && design) {
    const stage = design.stage;
    // A revision request sends the next action back to the drawing step.
    const done = { 요청: 1, '시안 등록': 2, '보완 요청': 1, '시제품 평가': 3, '고객 확정': 4, '금형 진행': 4, '양산 준비': 5 }[stage];
    if (done) {
      rows = salesFlows.design.steps.map((_, i) => row(i < done));
      const index = ['보완 요청', '금형 진행'].includes(stage) ? done : done - 1;
      rows[index].detail = stage;
    }
  } else if (section === 'order') {
    const latest = orders.at(-1);
    const delivered = latest && data.packContacts.some(item => item.orderId === latest.id);
    rows = [
      row(quote?.status === '승인', quote?.status),
      orders.length && !quote?.acceptedOn ? { status: '미기록' } : row(quote?.acceptedOn, quote?.acceptedOn),
      row(orders.length, orders[0]?.orderedOn),
      row(delivered, latest && '최근 발주 ' + latest.orderedOn),
      row(orders.length > 1, orders.length > 1 && (orders.length - 1) + '회'),
    ];
  }
  const activeIndex = current && section === recommended ? rows.findIndex(item => item.status === '대기') : -1;
  if (activeIndex >= 0) rows[activeIndex].status = '현재';
  return { recommended, activeIndex, rows };
}

function salesProgress() {
  const requested = new URLSearchParams(location.hash.split('?', 2)[1]).get('flow');
  const tab = Object.hasOwn(salesFlows, requested) ? requested : '';
  const companies = salesProgressCompanies(data);
  const company = companies.get(filters.salesProgressCompany);
  const companyOptions = [...companies].sort(([, a], [, b]) => a.name.localeCompare(b.name, 'ko-KR'))
    .map(([value, item]) => ({ value, label: item.name }));
  const records = company ? salesProgressRecords(data, company) : [];
  const selected = records.find(item => item.id === filters.salesProgressRecord || item.lead?.id === filters.salesProgressRecord) || records[0];
  const recordOptions = records.map(item => ({
    value: item.id,
    label: `${item.name} · ${item.visit ? packStage(item.visit) : item.deal?.stage || `리드 ${item.lead.status}`} · ${shortDate(item.date.slice(0, 10))}`,
  }));
  const visit = selected?.visit;
  const visitProgress = visit && visitFlowProgress(visit, tab);
  const general = selected?.deal || (selected?.lead && tab === 'general');
  const recommended = visitProgress?.recommended || (general ? 'general' : 'sample');
  const flow = tab || recommended;
  const matches = flow === recommended || (visit && flow !== 'general');
  let body = '';
  let rows = [];
  let activeIndex = -1;
  if (!selected) {
    body = `<p class="sales-progress-empty">${company ? '연결된 상담·거래·리드가 없습니다.' : companyOptions.length ? '고객사를 선택하면 현재 단계와 다음 업무를 확인할 수 있습니다.' : '등록된 고객사 또는 리드가 없습니다.'}</p>`;
  } else if (matches && visit) {
    body = packVisitList([visit]);
    ({ rows, activeIndex } = visitProgress);
  } else if (matches) {
    const progress = salesProgressFor(data, selected, day(), flow);
    body = `<div class="sales-progress-summary" data-live-followups data-sales-flow="${flow}" data-sales-lead="${escapeHtml(selected.lead?.id)}"
      data-sales-versions="${escapeHtml(progress.versions)}">${salesProgressSummary(progress, selected.id)}</div>`;
    if (general) {
      ({ rows, activeIndex } = progress);
    } else {
      activeIndex = 1;
      rows = salesFlows.sample.steps.map((_, i) => ({ status: i === 0 ? '완료' : i === 1 ? '현재' : '대기' }));
    }
    if (!selected.deal && canEdit(selected.lead)) {
      body += `<div class="pack-tools">${flow === 'general' ? action('convert', '일반 거래로 전환', 'primary', selected.lead.id)
        : action('pack-lead-visit', '용기 상담 시작', 'primary', selected.lead.id)}</div>`;
    }
  }
  if (selected && flow !== recommended) {
    body += `<p class="sales-progress-order">선택한 기록의 진행 단계 보기 ${flowDestination(recommended)}</p>`;
  }
  const markup = `<section class="panel sales-progress" aria-labelledby="sales-progress-heading">
    <div class="sales-progress-filters">
      <h2 id="sales-progress-heading">고객사별 영업 진행</h2>
      <label>고객사 ${select('salesProgressCompany', companyOptions, company ? filters.salesProgressCompany : '', 'data-filter', '고객사 선택')}</label>
      ${records.length ? `<label>영업 기록 ${select('salesProgressRecord', recordOptions, selected.id, records.length > 1 ? 'data-filter aria-describedby="sales-progress-order"' : 'data-filter')}</label>` : body}
    </div>
    ${records.length > 1 ? '<p id="sales-progress-order" class="sales-progress-order">최근 상담·거래·리드 순으로 표시됩니다.</p>' : ''}
    ${selected ? body : ''}
  </section>`;
  return { markup, flow, rows, activeIndex, visit: matches && visit, selected: matches && !visit && selected };
}

function salesStepProgress(item) {
  if (!item) return '';
  return `<div class="sales-step-progress">${badge(item.status)}
    ${item.detail ? `<span>${toneByStatus.has(item.detail) ? badge(item.detail) : escapeHtml(item.detail)}</span>` : ''}${salesProgressLink(item.record)}</div>`;
}

// Follow the latest successful send per quote. Other contacts are not proof of a reply.
function successfulDeliveries() {
  const outside=data.quoteEvents.filter(e=>e.action==='고객 전달').map(e=>({...e,deliveryChannel:e.deliveryChannel||e.note.split(' · ')[0],updatedAt:e.date,status:'manual'}));
  return [...data.quoteDeliveries.filter(d=>['accepted','simulated'].includes(d.status)),...outside].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}

function unansweredDeliveries() {
  const replies=new Map();
  for(const a of data.activities) if(a.replyDeliveryId && !replies.has(a.replyDeliveryId)) replies.set(a.replyDeliveryId,a);
  const current=new Map();
  for(const item of successfulDeliveries()) {
    if(current.has(item.quoteId)) continue;
    current.set(item.quoteId,item);
  }
  const open=new Set(openDeals(data.deals).map(d=>d.id));
  const visits=new Map(data.fieldVisits.filter(v=>v.dealId).map(v=>[v.dealId,v]));
  return data.quotes.flatMap(quote=>{
    const delivery=current.get(quote.id),visit=visits.get(quote.dealId);
    const reply=replies.get(delivery?.id);
    if(!delivery || !currentQuote(quote) || (reply && !reply.replyDue && reply.replyResult!==missedReply) || !open.has(quote.dealId) || quote.acceptedOn ||
       visit && (visit.disposition!=='진행'||visit.quoteId!==quote.id))return [];
    return [{quote,delivery,visit}];
  });
}

const reviewTopics={
  unscheduled:'다음 연락 미정',inactive:'장기 미접촉',waiting:'견적 회신 대기',
  duplicate:'중복 의심',postponed:'반복 연기',late:'기한 경과'
};
let reviewTopic='', reviewDays='14', reviewLimit=8;

function reviewContactDates() {
  const last = new Map();
  function touch(id, date) {
    if (id && date && (!last.has(id) || last.get(id)<date)) last.set(id,date);
  }
  const entries = new Map(data.quickEntries.map(entry=>[entry.id,entry]));
  // The workspace already includes contact-only calls and pairs copies by visit.
  for (const log of data.activities) {
    if (!contactTypes.has(log.type) || entries.get(log.id)?.templateName==='부재중') continue;
    touch(log.visitId || log.recordId,activityWhen(log));
  }
  for (const v of data.fieldVisits) {
    if (contactTypes.has(v.channel)) touch(v.id,v.visitedOn);
    touch(v.id,last.get(v.dealId));
  }
  return last;
}

function salesReviewRows(owner,today,days) {
  const lists=Object.fromEntries(Object.keys(reviewTopics).map(k=>[k,[]]));
  const cutoff=shiftCalendarDate(today,-days);
  const inScope=row=>!owner||row.owner===owner;
  const pending=matchingFollowups('','대기',today);
  const visitByTask=new Map(data.quickEntries.filter(e=>e.targetKind==='visit' && e.followupId).map(e=>[e.followupId,e.targetId]));
  const visits=new Map(data.fieldVisits.filter(v=>v.dealId).map(v=>[v.dealId,v]));
  const approvals=new Map(data.quotes.filter(q=>q.status==='승인 대기' && liveQuote(q)).map(q=>[q.dealId,q]));
  const {activeLeads}=leadSchedules();
  const leadDates=new Map(activeLeads.map(l=>[l.id,l.followUp]));
  const scheduled=new Map();
  for (const t of pending) {
    if(t.targetKind==='meeting') continue;
    const target=t.visitId||visitByTask.get(t.id)||visits.get(t.targetId)?.id||t.targetId;
    if (!scheduled.has(target)) scheduled.set(target,[]);
    scheduled.get(target).push(t);
  }
  for (const tasks of scheduled.values()) {
    tasks.sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')||(a.createdAt||'').localeCompare(b.createdAt||'')||a.id.localeCompare(b.id));
  }
  const last=reviewContactDates();
  const leads=new Set(data.fieldVisits.map(v=>v.leadId));
  const ordered=new Set(data.fieldOrders.map(o=>o.visitId));
  const reorders=new Set(data.packReorders.map(o=>o.dealId));
  function inspect(kind,item,company,name,start,plannedDate) {
    if(!inScope(item))return;
    const date=last.get(item.id);
    const tasks=scheduled.get(item.id)||[];
    const approval=approvals.get(item.dealId||item.id);
    const due=plannedDate>=today ? plannedDate : '';
    const entry={name,company,owner:item.owner,kind:kind==='visit'?'pack-visit':kind,id:item.id,
      stage:quickDisplayStage(kind,item),when:date||start,contacted:Boolean(date),
      task:tasks[0],otherTasks:Math.max(0,tasks.length-1),approval,due,next:kind==='visit'?visitContactPlan(item).title:item.nextAction,
      action:action('quick-open','빠른 입력','',kind+'|'+item.id)};
    if(date && !tasks.length && !approval && !due)lists.unscheduled.push(entry);
    if(entry.when && entry.when.slice(0,10)<=cutoff)lists.inactive.push(entry);
  }
  for(const d of openDeals(data.deals)){
    if(!visits.has(d.id)&&!reorders.has(d.id))inspect('deal',d,customer(d.accountId),d.name,d.createdAt);
  }
  for(const l of data.leads)if(!l.dealId&&!leads.has(l.id)){
    inspect('lead',l,l.company,l.application||l.topic||l.name,l.date,leadDates.get(l.id));
  }
  for(const v of data.fieldVisits)if(v.disposition==='진행'&&!ordered.has(v.id)){
    inspect('visit',v,customer(v.accountId),v.purpose,v.visitedOn,visitContactDue(v));
  }
  for(const {quote,delivery,visit} of unansweredDeliveries()) {
    const assigned=delivery.replyOwner||quote.dealOwner;
    if(owner&&assigned!==owner)continue;
    const step=deliveryStep(quote);
    const due=step.date?.slice(0,10)||delivery.replyDue||quote.validUntil;
    const row={kind:'quote',id:quote.id,company:quote.customerName,name:quote.title+' · V'+quote.revision,owner:assigned,
      stage:due<today?'회신 기한 경과':step.state,when:delivery.updatedAt,note:step.title+' · 예정 '+due,
      action:canEdit(getRecord('deal',quote.dealId))?action('quick-reply','회신 기록','',[(visit?'visit':'deal'),visit?.id||quote.dealId,delivery.id].join('|')):recordLink('quote',quote.id,'견적 보기')};
    lists.waiting.push(row);
  }
  const replies=new Map(lists.waiting.map(r=>[r.id,r]));
  const delays=new Map((data.postponed||[]).map(row=>[row.followupId,row]));
  const same=new Map();
  for(const task of pending.filter(inScope)) {
    const target=followupTargetTitle(task);
    const reply=task.kind==='quote' && replies.get(task.id);
    const company=task.accountId?customer(task.accountId):target;
    const row={kind:task.kind||'followup',id:task.id,company,owner:task.owner,name:task.title,when:task.due,
      stage:taskLabel(task,today),target:task.context||(target===company?'':target),
      action:reply?.action || (task.kind?recordLink(task.kind,task.id,'업무 보기'):
        task.originKey?followupTargetLink(task):action('edit-followup','업무 수정','',task.id))};
    const delay=delays.get(task.id);
    if(task.due && task.due<today) lists.late.push({...row,detail:reply?.note ||
      (delay && delay.times+'회 연기 · '+(delay.reason||'최근 사유 미입력'))});
    if(task.kind)continue;
    const meeting=task.targetKind==='meeting';
    const group=meeting?'meeting:'+meetingTaskKey(task):
      JSON.stringify([task.visitId||task.accountId||task.targetId,task.owner,task.due,normalizeSearch(task.title).replace(/\s+/g,'')]);
    if(!same.has(group))same.set(group,[]);
    const members=same.get(group);
    if (!meeting || !members.some(r=>r.meetingGroup===meetingTaskGroup(task))) {
      if(meeting)row.meetingGroup=meetingTaskGroup(task);
      members.push(row);
    }
    if(delay?.times>=2)lists.postponed.push({...row,note:delay.times+'회 연기',detail:delay.reason||'최근 사유 미입력'});
  }
  for(const group of same.values())if(group.length>1)lists.duplicate.push({
    ...group[0],stage:'중복',note:'동일 조건 '+group.length+'건',
    action:group.slice(1).map((r,i)=>recordLink('followup',r.id,'비교 업무 '+(i+2))).join(' ')
  });
  for(const list of Object.values(lists))list.sort((a,b)=>a.when.localeCompare(b.when)||a.name.localeCompare(b.name,'ko'));
  return lists;
}

function reviewTable(entries,today) {
  const contacts=reviewTopic==='inactive'||reviewTopic==='unscheduled';
  const quotes=reviewTopic==='waiting';
  const columns=['상태',contacts?'영업 건 / 고객사':quotes?'견적 / 고객사':'후속 업무 / 고객사','담당자',
    contacts?'연락 현황':quotes?'발송일':'업무 기한',contacts?'다음 업무':'점검 내용','바로가기'];
  const date=value=>overviewDate(value.slice(0,10),value.slice(0,4)===today.slice(0,4)?shortDate:fullDate);
  function summary(r) {
    const elapsed=(Date.parse(today)-Date.parse(r.when.slice(0,10)))/workdayDayMs;
    if (contacts) {
      const age=r.contacted?(elapsed?elapsed+'일 미접촉':'오늘 연락'):'첫 연락 전 · '+elapsed+'일';
      const timing=`<strong>${age}</strong><small>${r.contacted?'마지막 연락':'등록'} ${date(r.when)}</small>`;
      if(!r.task && r.approval) return [timing,recordLink('quote',r.approval.id,'견적 승인 대기')];
      const due=r.task?r.task.due:r.due;
      if (!due && !r.task) return [timing,'<span class="muted">미정</span>'];
      const title=r.task?recordLink(r.task.kind||'followup',r.task.id,r.task.title):escapeHtml(r.next||'다음 연락');
      return [timing,`${title}<small>${due?date(due):'일정 미정'}${due && due<today?' · 기한 경과':''}${r.otherTasks>0?' 외 '+r.otherTasks+'건':''}</small>`];
    }
    const reason=quotes?(elapsed?'발송 후 '+elapsed+'일':'오늘 발송'):reviewTopic==='late'?elapsed+'일 경과':r.note;
    const detail=quotes?r.note:r.detail||r.target;
    return [date(r.when),`<strong>${escapeHtml(reason)}</strong>${detail?`<small>${escapeHtml(detail)}</small>`:''}`];
  }
  const rows=entries.slice(0,reviewLimit).map(r=>{
    const cells=[badge(r.stage),`${recordLink(r.kind,r.id,r.name)}<small>${escapeHtml(r.company)}</small>`,
      escapeHtml(ownerName(r.owner)),...summary(r),r.action];
    return `<tr class="review-row">${cells.map((cell,i)=>`<td data-label="${columns[i]}">${cell}</td>`).join('')}</tr>`;
  });
  return `<table class="review-table" aria-label="${reviewTopics[reviewTopic]} 목록">
    <thead><tr>${columns.map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody>
    </table>`;
}

function salesReview(owner) {
  if(!hasTeamEdit()) owner=data.user.id;
  const today=day();
  const lists=salesReviewRows(owner,today,Number(reviewDays));
  if (!hasTeamEdit()) {
    const waiting=lists.waiting;
    return `<section class="panel operation-body review-panel"><h2>영업 점검 · 내 견적 회신 ${waiting.length}건</h2>
      ${waiting.map(r=>`<p>${badge(r.stage)} ${recordLink('quote',r.id,r.name)} · ${escapeHtml(r.note)} ${r.action}</p>`).join('')||'<p>회신 대기 중인 견적이 없습니다.</p>'}</section>`;
  }
  const entries=lists[reviewTopic]||[];
  const labels={unscheduled:'상담 후 대기 업무나 다음 연락일이 없는 진행 건',
    inactive:`마지막 연락 후 ${reviewDays}일 이상 · 첫 연락 전은 등록일 기준 · 메모와 부재중 제외`,
    waiting:'최근 전달 후 회신 대기, 검토 중, 재연락 예정 견적 · 모의 발송 포함',
    duplicate:'같은 고객 또는 주간회의에서 업무명·담당자·기한이 겹치는 대기 업무입니다. 별도 등록한 회의 업무는 제외합니다.',
    postponed:'기한을 두 번 이상 연기한 대기 업무 · 최근 변경 사유 표시',
    late:'오늘 이전에 기한이 지난 대기 업무 · 회의 이월 업무 포함'};
  const count=key=>number.format(lists[key].length)+(key==='duplicate'?'묶음':'건');
  return `<section class="panel review-panel" aria-label="영업 점검">
    <header><h2>영업 점검</h2><label>미접촉 기준 ${select('reviewDays',['7','14','30','60'].map(value=>({value,label:value+'일'})),reviewDays,'data-review-days')}</label></header>
    <div class="review-topics" role="group" aria-label="점검 항목">${Object.entries(reviewTopics).map(([key,label])=>
      `<button type="button" data-review-topic="${key}" aria-controls="review-results" aria-expanded="${key===reviewTopic}"
        aria-pressed="${key===reviewTopic}" aria-label="${label} ${count(key)}">
        <span>${label}</span><strong>${number.format(lists[key].length)}</strong></button>`).join('')}</div>
    <div id="review-results" ${reviewTopic?'':'hidden'}>${reviewTopic?`
      <div class="review-summary" role="status"><h3>${reviewTopics[reviewTopic]} <span>${count(reviewTopic)}</span></h3>
        <p>${labels[reviewTopic]}</p></div>
      ${entries.length?reviewTable(entries,today):'<p class="empty">선택한 조건에 해당하는 항목이 없습니다.</p>'}
      ${entries.length>reviewLimit?action('review-more','더 보기 ('+reviewLimit+' / '+entries.length+')','text'):''}`:''}
    </div></section>`;
}

function refreshReview(focus) {
  const panel=main.querySelector('.review-panel');
  if(!panel || !hasTeamEdit())return;
  panel.outerHTML=salesReview(filters.overview);
  main.querySelector(focus)?.focus({preventScroll:true});
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-review-topic]');
  if(!button)return;
  const topic=button.dataset.reviewTopic;
  reviewTopic=reviewTopic===topic?'':topic;
  reviewLimit=8;
  refreshReview('[data-review-topic="'+topic+'"]');
});
document.addEventListener('change',event=>{
  if(!event.target.hasAttribute('data-review-days'))return;
  reviewDays=event.target.value;
  reviewTopic='inactive';reviewLimit=8;
  refreshReview('[data-review-days]');
});

function customerChronology(id) {
  const entries=[];
  const deals=new Map(data.deals.filter(d=>d.accountId===id).map(d=>[d.id,d]));
  const visits=new Map(data.fieldVisits.filter(v=>v.accountId===id).map(v=>[v.id,v]));
  const quotes=new Map(data.quotes.filter(q=>deals.has(q.dealId)).map(q=>[q.id,q]));
  const push=(date,type,label,link)=>entries.push({date,type,label,link});
  for(const a of data.activities)if(a.accountId===id&&(contactTypes.has(a.type)||a.type==='메모')){
    const deal=deals.get(a.recordId),visit=visits.get(a.visitId);
    push(activityWhen(a),a.type,a.text,deal?recordLink('deal',deal.id,deal.name):visit?recordLink('pack-visit',visit.id,visit.purpose):escapeHtml(ownerName(a.owner)));
  }
  for(const v of visits.values()) push(v.visitedOn,'용기 상담',v.needs,recordLink('pack-visit',v.id,v.purpose));
  for(const e of data.quoteEvents)if(quotes.has(e.quoteId)) {
    const q=quotes.get(e.quoteId);push(e.date,'견적',e.action,recordLink('quote',q.id,q.title));
  }
  for(const d of data.quoteDeliveries)if(quotes.has(d.quoteId))push(d.updatedAt,'견적 발송',quoteDeliveryLabels[d.status],recordLink('quote',d.quoteId,quotes.get(d.quoteId).title));
  for(const order of packAllPurchases())if(visits.has(order.visitId))push(order.orderedOn,'발주',krw(order.total),recordLink('pack-purchase',order.id,order.reference));
  if(!entries.length)return '';
  return `<details class="record-fold customer-log" data-fold="account-history"><summary>고객사 통합 이력 · ${entries.length}건</summary>
    ${entries.sort((a,b)=>b.date.localeCompare(a.date)).map(e=>`<div class="review-row"><div><small>${titleDate(e.date)} · ${escapeHtml(e.type)}</small>
    <p>${escapeHtml(e.label)}</p>${e.link}</div></div>`).join('')}</details>`;
}
