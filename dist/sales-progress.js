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

function salesProgressFor(workspace, { deal, lead }, today) {
  const won = deal?.stage === '수주';
  const lost = deal?.stage === '실주';
  const contract = won ? workspace.contracts.filter(item => item.dealId === deal.id).sort(byNewest('createdAt'))[0] : null;
  const quotes = deal ? workspace.quotes.filter(item => item.dealId === deal.id).sort(byNewest('createdAt')) : [];
  const quote = quotes.find(item => item.id === contract?.quoteId) || quotes[0];
  const expired = Boolean(quote?.validUntil && quote.validUntil < today && !won && !lost);
  const approved = quote?.status === '승인' && !expired;
  const firstContact = lead && workspace.followups.find(item => item.targetKind === 'lead' && item.targetId === lead.id && item.originKey === `intake:${lead.id}`);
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
    deal ? '영업 기회 전환 대기' : '용기 상담 시작 대기', deal?.stage,
    expired ? '견적 유효일 경과' : quote?.status === '승인 대기' ? '견적 승인 대기' : quote?.status === '반려' ? '견적 반려' : '견적 작성',
    '고객 수락 확인·수주 대기',
    contract ? ({ 준비: '계약 준비', 종료: '계약 종료', 만료: '계약 만료', '시작 예정': '계약 시작 예정', '갱신 검토': '계약 갱신 검토' }[contractState] || '계약 등록 완료') : '계약 등록 대기',
  ][activeIndex];
  const owner = contract?.owner || deal?.owner || lead?.owner;
  const approving = activeIndex === 4 && quote?.status === '승인 대기';
  const currentOwner = approving ? '영업관리자·관리자 (개별 승인자 미지정)' : ownerName(owner);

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
    next = nextAction('고객 수락 여부 확인 후 수주 기록', '단계 기준 안내', quoteSource, quote.validUntil);
  } else if (activeIndex === 4) {
    if (expired && approving) next = nextAction('유효일이 지난 견적을 반려하고 재요청 안내', '단계 기준 안내', quoteSource);
    else if (expired || quote?.status === '반려') next = nextAction('견적 조건·유효일 수정 후 재요청', '단계 기준 안내', quoteSource);
    else if (approving) next = nextAction('견적 승인 또는 반려', '승인 요청 기록', quoteSource, quote.validUntil);
    else if (quote) next = nextAction('견적 검토 후 승인 요청', '단계 기준 안내', quoteSource, quote.validUntil);
    else next = nextAction(deal.next || '견적 작성 및 승인 요청', deal.next ? '거래에 등록된 다음 조치' : '단계 기준 안내', dealSource);
  } else if (deal) {
    next = nextAction(deal.next || (deal.stage === '상담' ? '고객 요구사항과 도입 범위 확인' : '고객에게 연락해 도입 가능성 확인'),
      deal.next ? '거래에 등록된 다음 조치' : '단계 기준 안내', dealSource);
  } else {
    const title = reviewed ? '포장 용도 확인 후 용기 상담 시작'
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
  if (task.status === '완료') return workflowForm('followup', 'reopen', task, '', '다시 대기로', 'button');
  const complete = workflowForm('followup', 'complete', task, '', '완료 처리', 'button');
  if (task.originKey) return complete;
  const fields = `<div class="form-grid">
    ${ownerField(task.owner)}
    ${field('업무 기한', input('due', task.due, 'type="date" required'))}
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
  const progress = salesProgressFor(data, { deal, lead }, day());
  if (container.dataset.salesVersions === progress.versions) return false;
  const histories = openedFollowupHistories(container);
  const completedWasClosed = container.querySelector('[data-sales-completed]')?.open === false;
  container.dataset.salesVersions = progress.versions;
  container.innerHTML = salesProgressSummary(progress, recordId);
  const completed = container.querySelector('[data-sales-completed]');
  if (completed && completedWasClosed) completed.open = false;
  restoreFollowupHistories(container, histories);

  if (!deal) return true;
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

function salesProgress() {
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
  const progress = selected && !selected.visit ? salesProgressFor(data, selected, day()) : null;
  const body = selected?.visit ? packVisitList([selected.visit]) : progress ? `<div class="sales-progress-summary" data-live-followups data-sales-lead="${escapeHtml(selected.lead?.id)}"
    data-sales-versions="${escapeHtml(progress.versions)}">${salesProgressSummary(progress, selected.id)}</div>`
    : `<p class="sales-progress-empty">${company ? '이 고객사에 연결된 리드 또는 거래가 없습니다.' : companyOptions.length ? '고객사를 선택하면 영업 기록의 진행 상태를 볼 수 있습니다.' : '등록된 고객사 또는 리드가 없습니다.'}</p>`;
  const markup = `<section class="panel sales-progress" aria-labelledby="sales-progress-heading">
    <h2 id="sales-progress-heading">고객사별 영업 진행</h2>
    <div class="sales-progress-filters">
      <label>고객사 ${select('salesProgressCompany', companyOptions, company ? filters.salesProgressCompany : '', 'data-filter', '고객사 선택')}</label>
      ${records.length ? `<label>영업 기록 ${select('salesProgressRecord', recordOptions, selected.id, records.length > 1 ? 'data-filter aria-describedby="sales-progress-order"' : 'data-filter')}</label>` : ''}
    </div>
    ${records.length > 1 ? '<p id="sales-progress-order" class="sales-progress-order">최근 상담·거래·리드 순으로 표시됩니다.</p>' : ''}
    ${body}
  </section>`;
  if (selected?.visit) {
    const visit=selected.visit, samples=packSamplesFor(visit.id), purchased=packPurchases(visit);
    const quote=data.quotes.find(q=>q.id===visit.quoteId);
    const completed=[Boolean(visit.leadId),true,samples.some(s=>s.deliveredOn),samples.some(s=>s.status==='채택'),quote?.status==='승인',Boolean(quote?.acceptedOn),Boolean(purchased.length),purchased.length>1];
    let activeIndex = completed.findIndex((ok,i)=>i>0 && !ok);
    if (quote?.status==='승인') activeIndex=5;
    if (purchased.length) activeIndex=purchased.length===1 ? 7 : -1;
    if (visit.disposition!=='진행') activeIndex=-1;
    const rows=completed.map((ok,i)=>({status:i===5&&!ok&&purchased.length?'미기록':i===0&&!ok?'직접 상담':i===activeIndex?'현재':ok?'완료':visit.disposition==='진행'?'대기':visit.disposition,detail:i===5 ? quote?.acceptedOn || '' : i===2 ? packDesignFor(visit).at(-1)?.stage || '' : ''}));
    const steps=packSalesSteps.map((step,i)=>i===5 && !quote?.acceptedOn ? [step[0],'고객 수락 확인',...step.slice(2)] : step);
    return {markup,visit,steps,rows,activeIndex};
  }
  if (selected?.deal) return {markup,selected,steps:legacySalesSteps,rows:progress.rows,activeIndex:progress.activeIndex};
  if (selected?.lead) {
    const rows=packSalesSteps.map((_,i)=>({status:i===0?'완료':i===1?'현재':'대기',detail:''}));
    return {markup:markup+(canEdit(selected.lead)?action('pack-lead-visit','용기 상담 시작','primary',selected.lead.id):''),selected,steps:packSalesSteps,rows,activeIndex:1};
  }
  return {markup,steps:packSalesSteps,rows:[]};
}

function salesStepProgress(item) {
  if (!item) return '';
  return `<div class="sales-step-progress">${badge(item.status)}
    ${item.detail ? `<span>${toneByStatus.has(item.detail) ? badge(item.detail) : escapeHtml(item.detail)}</span>` : ''}${salesProgressLink(item.record)}</div>`;
}
