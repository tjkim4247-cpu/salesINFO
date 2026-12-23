'use strict';

const quickDayLabel = days => days === '' ? '기존 일정 유지' : days === '0' ? '당일' : days + '일 후';
const quickTemplateById = id => data.quickTemplates.find(item => item.id === id);
const quickUsage = id => data.quickEntries.filter(entry => entry.templateId === id);
const quickChannelsForEntry = ['전화 상담', '현장 방문', '메모'];

function quickMasterPage() {
  if (!hasTeamEdit()) return heading('빠른 입력 마스터', '영업관리자 이상 조회할 수 있습니다.');
  const admin = data.user.role === 'admin';
  const rows = data.quickTemplates.map(item => [
    badge(item.active ? '사용 중' : '사용 중지'),
    `${item.sortOrder}`,
    recordLink('quick-edit', item.id, item.name) + `<span class="row-sub">${escapeHtml(item.channel)}</span>`,
    escapeHtml([item.stage, item.part].filter(Boolean).join(' · ')),
    escapeHtml(item.nextAction || '—') + `<span class="row-sub">${quickDayLabel(item.days)}</span>`,
    escapeHtml(item.guide),
    quickUsage(item.id).length + '회',
    ...(admin ? [action('quick-history', '이력', 'text', item.id)] : []),
  ]);
  return heading('빠른 입력 마스터', '상담 단계와 접촉 경로에 따라 표시할 공용 문구와 후속 업무를 관리합니다.',
    admin ? action('quick-add', '+ 항목 등록', 'primary') : '') +
    `<section class="panel">${table(['사용 상태','순서','버튼 이름','노출 단계','다음 행동 · 연락일','연결 업무','사용 횟수',
      ...(admin ? ['변경 이력'] : [])], rows)}</section>`;
}

function quickText(body, context) {
  return body.replace(/\{(품목명|담당자|고객사)\}/g, (_, key) => context[key] || '');
}

function quickMasterEditor(item) {
  const admin = data.user.role === 'admin';
  const row = item || {name:'', stage:'전체 상담', channel:'전화·방문', sortOrder:50, part:'',
    days:'', body:'', nextAction:'', guide:'없음', active:1};
  const fields = [
    field('버튼 이름', input('name', row.name, 'maxlength="14" required')),
    field('표시 순서', input('sortOrder', row.sortOrder, 'type="number" min="1" max="999" required')),
    field('노출 단계', select('stage', quickStages, row.stage)),
    field('접촉 경로', select('channel', quickChannels, row.channel)),
    field('관련 파트', select('part', ['몸체','뚜껑','내피','소스컵','기타'], row.part, '', '제한 없음')),
    field('사용 상태', select('active', [{value:'1',label:'사용 중'},{value:'0',label:'사용 중지'}], String(row.active))),
    `<div class="full quick-copy"><div><label for="quick-body">기본 상담 문구</label>
      ${admin ? ['고객사','담당자','품목명'].map(key=>`<button type="button" class="button text" data-token="${key}">＋ ${key}</button>`).join('') : ''}
      </div><textarea name="body" id="quick-body" rows="3" required maxlength="250">${escapeHtml(row.body)}</textarea></div>`,
    field('추천할 다음 행동',input('nextAction',row.nextAction,'maxlength="80" placeholder="직접 입력"')),
    field('추천 연락일',select('days',quickDays.map(value=>({value,label:quickDayLabel(value)})), row.days)),
    field('저장 후 안내할 업무',select('guide',quickGuides,row.guide),true)
  ].join('');
  openDialog(admin ? (item ? '빠른 입력 항목 수정' : '빠른 입력 항목 등록') : '빠른 입력 항목 조회', '기준정보 · 빠른 입력 마스터',
    `<form data-quick-master><div class="quick-master-layout">
      <fieldset class="form-grid" ${admin ? '' : 'disabled'}>${fields}</fieldset>
      <div class="quick-preview" aria-live="polite"></div></div>
      <div class="form-end">${action('close',admin?'취소':'닫기')}${admin?'<button class="button primary" type="submit">마스터 저장</button>':''}</div>
    </form>`);
  const form = dialog.querySelector('[data-quick-master]');
  const values = () => Object.fromEntries(new FormData(form));
  function preview() {
    const draft = admin ? values() : row;
    const part = draft.part || '뚜껑';
    const text = quickText(draft.body, {고객사:'한결도시락',담당자:'이지은 과장',품목명:'D-220 '+part});
    const date = draft.days === '' ? '기존 일정 유지' : fullDate(shiftCalendarDate(day(),Number(draft.days)));
    form.querySelector('.quick-preview').innerHTML = `<h3>영업사원 화면 미리보기</h3>
      <div class="quick-phone"><strong>한결도시락 · 이지은 과장</strong>
        <small>${escapeHtml(draft.stage)} · ${escapeHtml(draft.channel)}</small>
        ${Number(draft.active) ? `<span class="quick-chip is-chosen">✓ ${escapeHtml(draft.name || '버튼 이름')}</span>
        <p>${escapeHtml(text || '상담 내용')}</p>
        ${facts([['다음 행동', draft.nextAction || '직접 입력'],['추천 연락일', date],['연결 업무', draft.guide]])}` :
          '<p>사용 중지한 항목은 빠른 입력에 표시되지 않습니다.</p>'}</div>`;
  }
  preview();
  if (!admin) return;
  form.addEventListener('input', preview);
  for (const button of form.querySelectorAll('[data-token]')) {
    button.onclick = () => {
      const box = form.elements.body;
      box.setRangeText('{'+button.dataset.token+'}', box.selectionStart, box.selectionEnd, 'end');
      box.focus();
      preview();
    };
  }
  form.onsubmit = event => {
    event.preventDefault();
    const payload = { ...values(), id:item?.id, version:item?.version };
    saveQuickForm(form, '/api/quick-templates', payload, () => {
      dialog.close();
      notify('빠른 입력 마스터를 저장했습니다.', 'success', feedback);
    });
  };
}

async function quickHistory(id, control) {
  const finish = beginPendingAction(control, '조회 중…');
  try {
    const {history} = await api('/api/quick-templates?id='+encodeURIComponent(id));
    const item = quickTemplateById(id);
    const rows = history.length ? history : [{...item,actor:'기본 제공'}];
    openDialog('빠른 입력 변경 이력', item.name, rows.map(entry=>`<section class="section-stack">
      <h3>${escapeHtml(entry.name)} · ${entry.version}판 ${badge(entry.active?'사용 중':'사용 중지')}</h3>
      <small>${escapeHtml([entry.date,entry.actor].filter(Boolean).join(' · '))}</small>
      <p>${escapeHtml(entry.body)}</p>${facts([['노출 단계', [entry.stage,entry.part].filter(Boolean).join(' · ')],
        ['접촉 경로',entry.channel],['표시 순서',entry.sortOrder],['다음 행동',entry.nextAction],
        ['추천 연락일',quickDayLabel(entry.days)],['연결 업무',entry.guide]])}</section>`).join(''));
  } catch (error) { notify(error.message,'error'); }
  finally { finish(); }
}

function quickLink(kind, row, showTasks = true) {
  if (!row || !canEdit(row) || kind === 'visit' && row.disposition !== '진행') return '';
  const links = showTasks && kind === 'visit' ? quickVisitTasks(row.id) : '';
  return `<div class="quick-shortcut">${action('quick-open','＋ 빠른 입력','primary',kind+'|'+row.id)}${links}</div>`;
}

function quickLinkForLead(lead, visit) {
  if (visit) return quickLink('visit',visit);
  return lead.dealId ? quickLink('account',account(lead.accountId)) : quickLink('lead',lead);
}

function quickFollowupLink(task) {
  if (task.status !== '대기') return '';
  const visit = quickVisitForTask(task.id);
  if (visit) return quickLink('visit', visit, false);
  if (task.targetKind === 'lead' && (task.originKey || data.quickEntries.some(e=>e.followupId===task.id))) {
    const lead = getRecord('lead', task.targetId);
    if (lead && !lead.dealId && !data.fieldVisits.some(v=>v.leadId===lead.id)) return quickLink('lead',lead);
  }
  if (task.targetKind === 'account' && data.quickEntries.some(e=>e.followupId===task.id)) {
    return quickLink('account', account(task.targetId));
  }
  return '';
}

function quickVisitForTask(id) {
  const entry = data.quickEntries?.find(e=>e.followupId === id && e.targetKind === 'visit');
  return entry && packVisitById(entry.targetId);
}

function quickScheduledVisit(visit, pendingOnly = false) {
  const link = data.quickEntries?.find(e=>e.targetId===visit.id && e.followupId);
  const task = link && workById(link.followupId);
  return task && (!pendingOnly || task.status==='대기') && task.title===visit.nextAction && task.due===visit.due;
}

function quickActionAttrs(visit) {
  return quickScheduledVisit(visit,true) ? 'required maxlength="80"' : 'required maxlength="140"';
}

function quickEntryTrail(activity) {
  const entry = data.quickEntries?.find(e=>e.id===activity.id);
  if (!entry) return '';
  const sample = entry.sampleId && data.fieldSamples.find(s=>s.id===entry.sampleId);
  const label = [entry.templateName, sample && quickSampleName(sample), entry.nextAction, entry.due].filter(Boolean);
  const visit = entry.targetKind==='visit' && packVisitById(entry.targetId);
  return `<span class="row-sub">${escapeHtml(label.join(' · '))}</span>
    ${visit ? recordLink('pack-visit',visit.id,visit.purpose) : ''}
    ${entry.followupId ? recordLink('followup',entry.followupId,'후속 업무 보기') : ''}`;
}

function quickVisitTasks(id) {
  const tasks = data.followups.filter(task => task.status==='대기' && quickVisitForTask(task.id)?.id===id);
  return tasks.map(task=>recordLink('followup',task.id,task.title+' · '+shortDate(task.due))).join('');
}

function quickContext(kind,row) {
  const visit = kind==='visit';
  const lead = kind==='lead';
  const samples = visit ? packSamplesFor(row.id) : [];
  const order = visit && packOrderFor(row.id);
  const entries = data.quickEntries.filter(e=>e.targetId===row.id && e.targetKind===kind && e.followupId);
  const task = entries.map(e=>workById(e.followupId)).find(t=>t?.status==='대기') ||
    (lead && data.followups.find(t=>t.status==='대기' && t.originKey==='intake:'+row.id));
  return {
    kind,row,samples,order,task,stage:quickStage(kind,row,order,samples),
    company:lead ? row.company : visit ? customer(row.accountId) : row.name,
    contact:lead ? row.name : row.contact, interest:row.modelInterest || '',
    oldDate:task?.due || (order ? row.reorderDue : row.followUp || row.due) || '',
    oldTitle:task?.title || row.nextAction || '',
  };
}

function quickChoose() {
  const items = [];
  const add = (kind,row,label,detail,phone) => {
    if (canEdit(row)) items.push({key:kind+'|'+row.id,label,detail,terms:normalizeSearch([label,detail,phone,row.modelInterest].join(' '))});
  };
  const linked = new Set(data.fieldVisits.map(v=>v.leadId));
  for (const v of data.fieldVisits) if (v.disposition==='진행') {
    add('visit',v,customer(v.accountId)+' · '+v.purpose,[v.contact,packStage(v)].filter(Boolean).join(' · '),v.contactPhone);
  }
  for (const l of data.leads) if (!l.dealId && !linked.has(l.id)) add('lead',l,l.company,'리드 · '+l.name,l.phone);
  for (const a of data.accounts) add('account',a,a.name,'고객사 · '+a.contact,a.contactPhone);
  openDialog('빠른 입력', '상담할 고객 또는 진행 중인 상담을 선택하세요.',
    `<div class="quick-search"><input type="search" aria-label="고객·상담 검색" placeholder="고객사·담당자·상담명·연락처">
      <div data-quick-results></div></div>`);
  const search = dialog.querySelector('.quick-search input');
  const results = dialog.querySelector('[data-quick-results]');
  function draw() {
    const words = normalizeSearch(search.value).trim().split(/\s+/);
    const matches = items.filter(item=>words.every(word=>item.terms.includes(word)));
    results.innerHTML = matches.map(item=>`<button type="button" data-action="quick-open" data-id="${escapeHtml(item.key)}">
      <strong>${escapeHtml(item.label)}</strong><small>${escapeHtml(item.detail)}</small></button>`).join('') ||
      `<p class="empty">선택할 수 있는 고객이나 상담이 없습니다.</p>${action('new-lead','+ 리드 등록')}`;
  }
  search.oninput = draw;
  draw();
  search.focus();
}

function quickSampleName(sample) {
  return [sample.spec.code,sample.spec.name].filter(Boolean).join(' · ');
}

function quickEditor(key) {
  if (!key) return quickChoose();
  const [kind,id] = key.split('|');
  const row = kind==='visit' ? packVisitById(id) : getRecord(kind,id);
  if (!row || !canEdit(row)) return notify('담당 기록을 선택해 주세요.','error');
  const context = quickContext(kind,row);
  const {company,contact,stage,samples,task,oldDate,oldTitle} = context;
  const visits = kind==='account' ? data.fieldVisits.filter(v=>v.accountId===id && v.disposition==='진행' && canEdit(v)) : [];
  const sampleOptions = samples.map(s=>({value:s.id,label:[quickSampleName(s),s.bundle,s.status].filter(Boolean).join(' · ')}));
  const locked = task && !canEdit(task);
  const target = kind==='visit' ? row.purpose : kind==='lead' ? '리드' : '고객사';
  openDialog('빠른 입력', [company,contact].filter(Boolean).join(' · '), `<form data-quick-entry>
    <div class="quick-line"><strong>${escapeHtml(target)}</strong>${badge(stage)}${action('quick-open','대상 변경','text')}</div>
    ${visits.length ? `<div class="quick-related">${visits.map(v=>action('quick-open',escapeHtml(v.purpose),'','visit|'+v.id)).join('')}</div>` : ''}
    <div class="quick-modes" role="group" aria-label="기록 유형">${quickChannelsForEntry.map((name,i)=>
      `<button class="button" type="button" data-channel="${name}" aria-pressed="${i===0}">${name}</button>`).join('')}</div>
    <input type="hidden" name="channel" value="전화 상담">
    <input type="hidden" name="templateId" value="">
    ${samples.length ? field('관련 샘플',select('sampleId',sampleOptions,samples.length===1?samples[0].id:'','','선택 안 함')) : ''}
    <div class="quick-options"></div>
    <div class="quick-custom" hidden>직접 수정한 내용이 있습니다. <button class="button text" type="button" data-reapply>선택 문구로 교체</button></div>
    <label>상담 내용<textarea name="note" required rows="3" maxlength="1000" placeholder="고객과 협의한 내용"></textarea></label>
    <div class="quick-plan">
      <label class="quick-check"><input type="checkbox" name="schedule" ${locked?'disabled':''}>
        ${task ? '기존 후속 업무 변경' : '후속 업무 등록'}</label>
      ${task || oldDate ? `<small>현재 · ${escapeHtml([oldTitle,oldDate,task && ownerName(task.owner)].filter(Boolean).join(' · '))}</small>` : ''}
      <fieldset class="quick-fields" disabled hidden>
        <label>다음 행동<input name="title" required maxlength="80"></label>
        <label>다음 연락일<input name="due" type="date" required min="${day()}"></label>
        <div class="quick-days">${quickDays.slice(1).map(d=>`<button class="button" type="button" data-days="${d}">${quickDayLabel(d)}</button>`).join('')}
          ${oldDate ? '<button type="button" class="button" data-days="">기존 일정 유지</button>' : ''}</div>
      </fieldset>
    </div>
    <div class="form-end">
      <label class="quick-check quick-confirm" hidden><input type="checkbox" name="confirmChange"><span></span></label>
      ${action('close','취소')}<button type="submit" class="button primary">상담 저장</button>
    </div>
  </form>`);
  const form = dialog.querySelector('[data-quick-entry]');
  const controls = form.elements;
  const selected = () => quickTemplateById(controls.templateId.value);
  const sample = () => samples.find(s=>s.id===controls.sampleId?.value);
  const channels = form.querySelectorAll('[data-channel]');
  const fields = form.querySelector('.quick-fields');
  const confirm = form.querySelector('.quick-confirm');
  const optionsBox = form.querySelector('.quick-options');
  const requestId = 'E-'+crypto.randomUUID().replaceAll('-','').toUpperCase();
  const custom = form.querySelector('.quick-custom');
  let expanded = false;
  let lastText = '';
  let suggestedTitle = '';
  let suggestedDate = '';
  const eligible = item => quickEligible(item,stage,controls.channel.value)
    && (!quickNeedsSample(item) || samples.some(s=>quickSampleMatches(item,s)));
  function drawButtons() {
    const items = data.quickTemplates.filter(eligible);
    const visible = expanded ? items : items.slice(0,4);
    if (selected() && !visible.includes(selected()) && items.includes(selected())) visible[3] = selected();
    optionsBox.hidden = !items.length || controls.channel.value==='메모';
    optionsBox.innerHTML = `<div class="quick-buttons">${visible.map(item=>
      `<button type="button" class="quick-chip" data-preset="${escapeHtml(item.id)}"${activeClass(item===selected())}>${escapeHtml(item.name)}</button>`).join('')}</div>` +
      (items.length>4 ? `<button type="button" class="button text" data-expand aria-expanded="${expanded}">${expanded?'접기':'더 보기 ('+(items.length-4)+')'}</button>` : '');
  }
  function refreshSchedule() {
    const enabled = controls.schedule.checked && !locked && controls.channel.value!=='메모';
    fields.hidden = fields.disabled = !enabled;
    const due = controls.due.value;
    const changed = (oldDate && due !== oldDate) || (task && controls.title.value.trim() !== task.title);
    confirm.hidden = !enabled || !changed;
    controls.confirmChange.required = !confirm.hidden;
    controls.confirmChange.checked = false;
    const dateLabel = oldDate.slice(0,4) === due.slice(0,4) ? shortDate : fullDate;
    confirm.querySelector('span').textContent = oldDate && due!==oldDate
      ? `연락일 변경 확인 · ${dateLabel(oldDate)} → ${dateLabel(due)}` : '기존 업무명 변경 확인';
    for (const button of form.querySelectorAll('[data-days]')) {
      const days = button.dataset.days;
      button.setAttribute('aria-pressed',String(due === (days==='' ? oldDate : shiftCalendarDate(day(),Number(days)))));
    }
  }
  function fillText(force=false) {
    const item = selected();
    const part = sample();
    const text = quickText(item?.body || '', {고객사:company,담당자:contact||'고객 담당자',
      품목명:part ? quickSampleName(part) : context.interest || '요청 품목'});
    const note = controls.note;
    if (force || !note.value || note.value===lastText) note.value = text;
    lastText = text;
    custom.hidden = !item || note.value === text;
  }
  function applyPreset(item) {
    controls.templateId.value = item?.id || '';
    if (controls.sampleId) {
      const matches = item ? samples.filter(s=>quickSampleMatches(item,s)) : [];
      if (item && !matches.includes(sample())) controls.sampleId.value = matches.length===1 ? matches[0].id : '';
      controls.sampleId.required = Boolean(item && quickNeedsSample(item));
      controls.sampleId.setCustomValidity('');
    }
    fillText();
    const title = item?.nextAction || oldTitle;
    const date = item && item.days!=='' ? shiftCalendarDate(day(), Number(item.days)) : oldDate;
    if (!controls.title.value || controls.title.value===suggestedTitle) controls.title.value = title.slice(0,80);
    if (!controls.due.value || controls.due.value===suggestedDate) controls.due.value = date;
    suggestedTitle = title.slice(0,80);
    suggestedDate = date;
    controls.schedule.checked = !locked && Boolean(item && (item.nextAction || item.days!==''));
    refreshSchedule();
    drawButtons();
  }
  for (const button of channels) button.onclick = () => {
    controls.channel.value = button.dataset.channel;
    for (const option of channels) option.setAttribute('aria-pressed', String(option===button));
    const memoOnly = controls.channel.value==='메모';
    form.querySelector('.quick-plan').hidden = memoOnly;
    if (memoOnly || selected() && !eligible(selected())) applyPreset(null);
    else drawButtons();
  };
  optionsBox.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-expand')) {
      expanded = !expanded;
      drawButtons();
      return;
    }
    const item = quickTemplateById(button.dataset.preset);
    applyPreset(item===selected() ? null : item);
    if (controls.sampleId?.required && !sample()) controls.sampleId.focus();
  };
  if (controls.sampleId) controls.sampleId.onchange = () => {
    const valid = !selected() || !sample() || quickSampleMatches(selected(),sample());
    controls.sampleId.setCustomValidity(valid?'':'이 문구에 맞는 파트와 전달 상태를 확인해 주세요.');
    if (valid) fillText();
    else controls.sampleId.reportValidity();
  };
  form.querySelector('[data-reapply]').onclick = () => fillText(true);
  for (const button of form.querySelectorAll('[data-days]')) button.onclick = () => {
    controls.due.value = button.dataset.days==='' ? oldDate : shiftCalendarDate(day(),Number(button.dataset.days));
    refreshSchedule();
  };
  controls.schedule.onchange = refreshSchedule;
  controls.due.oninput = controls.title.oninput = refreshSchedule;
  applyPreset(null);
  rememberForm(form);
  form.onsubmit = event => {
    event.preventDefault();
    const schedule = !fields.disabled;
    const payload = {
      requestId,kind,targetId:id,version:row.version,channel:controls.channel.value,
      note:controls.note.value.trim(),sampleId:sample()?.id || '',
      templateId:selected()?.id || '',templateVersion:selected()?.version,schedule,
      ...(schedule ? {title:controls.title.value.trim(),due:controls.due.value,confirmChange:controls.confirmChange.checked,
        taskId:task?.id || '',taskVersion:task?.version} : {}),
    };
    saveQuickForm(form,'/api/quick-entries',payload,result=>{
      if (result.followupId) broadcastFollowupChange();
      quickResult(result.id);
    });
  };
}

async function saveQuickForm(form, path, payload, success) {
  const submit = form.querySelector('[type=submit]');
  if (submit.disabled) return;
  const finish = beginPendingAction(submit);
  try {
    const result = await api(path,payload);
    rememberForm(form);
    const refreshed = await refreshWorkspace();
    if (!form.isConnected || !dialog.open) return;
    if (refreshed) success(result);
    else {
      dialog.close();
      notify('저장했습니다. 새로고침하면 결과를 확인할 수 있습니다.','success',feedback);
    }
  } catch (error) {
    notify(error.message,'error');
  } finally { finish(); }
}

function quickGuideLink(entry,visit) {
  if (entry.guide==='용기 상담 시작' && entry.targetKind==='lead') return action('pack-lead-visit','용기 상담 시작','primary',entry.targetId);
  if (!visit) {
    if (entry.guide==='샘플 전달' && entry.targetKind==='account') return action('pack-start-samples','샘플 전달','primary',entry.targetId);
    return '';
  }
  const quote = data.quotes.find(q=>q.id===visit.quoteId);
  const order = packOrderFor(visit.id);
  if (entry.guide==='견적 확인' && quote) return action('quote','견적 확인','primary',quote.id);
  if (entry.guide==='발주 확인' && order) return action('pack-purchase','발주 확인','primary',packPurchases(visit).at(-1).id);
  if (order || quote && !['초안','반려'].includes(quote.status)) return '';
  if (entry.guide==='샘플 평가' && entry.sampleId) return action('pack-evaluate','샘플 평가','primary',entry.sampleId);
  if (entry.guide==='샘플 전달') {
    if (ecoFor(visit.id)?.status==='접수') return action('pack-eco-review','신청 품목 검토','primary',visit.id);
    return action('pack-samples','샘플 전달','primary',visit.id);
  }
  return '';
}

function quickResult(id) {
  const entry = data.quickEntries.find(e=>e.id===id);
  const record = data.activities.find(e=>e.id===id);
  const visit = entry.targetKind==='visit' ? packVisitById(entry.targetId) : null;
  const sample = data.fieldSamples.find(s=>s.id===entry.sampleId);
  const label = visit ? customer(visit.accountId)+' · '+visit.purpose : entry.targetKind==='lead'
    ? getRecord('lead',entry.targetId).company : customer(entry.targetId);
  const task = entry.followupId && workById(entry.followupId);
  openDialog('상담을 저장했습니다', label, `<section class="section-stack">
    <h3>${escapeHtml([record.type,entry.templateName].filter(Boolean).join(' · '))}</h3>
    ${sample?`<small>${escapeHtml(quickSampleName(sample))}</small>`:''}
    <p class="note">${escapeHtml(record.text)}</p>
    ${task ? `<div class="quick-next">후속 업무 · ${recordLink('followup',task.id,task.title)} · ${fullDate(task.due)}</div>` : ''}
    <div class="form-end">${action('close','닫기')}${action(visit?'pack-visit':entry.targetKind,'기록 보기','',entry.targetId)}
    ${quickGuideLink(entry,visit)}</div></section>`);
}

function quickClick(command,id,control) {
  switch (command) {
    case 'quick-open':
      afterDraftCheck(dialog,()=>quickEditor(id));
      break;
    case 'quick-edit': quickMasterEditor(quickTemplateById(id)); break;
    case 'quick-add': quickMasterEditor(); break;
    case 'quick-history': quickHistory(id, control); break;
  }
}
