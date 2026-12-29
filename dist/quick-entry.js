'use strict';

const quickDayLabel = days => days === '' ? '기존 일정 유지' : days === '0' ? '당일' : days + '일 후';
const quickTemplateById = id => data.quickTemplates.find(item => item.id === id);
const quickUsage = id => data.quickEntries.filter(entry => entry.templateId === id);


function quickMasterPage() {
  if (!hasTeamEdit()) return heading('빠른 입력 마스터', '영업관리자 이상 조회할 수 있습니다.');
  const admin = data.user.role === 'admin';
  const rows = data.quickTemplates.map(item => [
    badge(item.active ? '사용 중' : '사용 중지'),
    `${item.sortOrder}`,
    recordLink('quick-edit', item.id, item.name) + `<span class="row-sub">${escapeHtml(item.channel)}</span>`,
    escapeHtml([stageLabel(item.stage), item.part].filter(Boolean).join(' · ')),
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
    field('노출 단계', select('stage', quickStages.map(stageOption), row.stage)),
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
        <small>${escapeHtml(stageLabel(draft.stage))} · ${escapeHtml(draft.channel)}</small>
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
      <p>${escapeHtml(entry.body)}</p>${facts([['노출 단계', [stageLabel(entry.stage),entry.part].filter(Boolean).join(' · ')],
        ['접촉 경로',entry.channel],['표시 순서',entry.sortOrder],['다음 행동',entry.nextAction],
        ['추천 연락일',quickDayLabel(entry.days)],['연결 업무',entry.guide]])}</section>`).join(''));
  } catch (error) { notify(error.message,'error'); }
  finally { finish(); }
}

function ordinaryDeal(row) {
  return row && !data.fieldVisits.some(v=>v.dealId===row.id) && !data.packReorders.some(o=>o.dealId===row.id);
}

function quickLink(kind, row, { showTasks = true, taskId = '', compact = false, label } = {}) {
  if (!row || !canEdit(row) || kind === 'visit' && row.disposition !== '진행') return '';
  if (compact) return action('quick-open','상담','',kind+'|'+row.id+'|'+taskId);
  const links = showTasks && kind === 'visit' ? quickVisitTasks(row.id) : '';
  return `<div class="quick-shortcut">${action('quick-open',label ?? (kind==='deal'?'＋ 이 거래에 기록':'＋ 빠른 입력'),'primary',kind+'|'+row.id+(taskId?'|'+taskId:''))}${links}</div>`;
}

function leadActivityTarget(lead, visit) {
  if (visit) return {kind:'visit',row:visit,caption:'연결 상담 · '+visit.purpose};
  if (lead.dealId) {
    const deal=getRecord('deal',lead.dealId);
    return {kind:'deal',row:deal,caption:'연결 거래 · '+(deal?.name || '조회 불가')};
  }
  return {kind:'lead',row:lead,caption:''};
}

function visitActivityButton(visit) {
  if (!canEdit(visit)) return '';
  return visit.disposition==='진행' ? quickLink('visit',visit,{showTasks:false,label:'＋ 영업 활동 기록'})
    : action('pack-contact','＋ 영업 활동 기록','primary',visit.id);
}

function leadActivityHeader(lead, visit) {
  const {kind,row,caption}=leadActivityTarget(lead,visit);
  const link=visit ? visitActivityButton(visit) : quickLink(kind,row,{label:'＋ 영업 활동 기록'});
  return `<div class="record-head">${badge(packLeadStatus(lead))}
    ${caption ? `<span>${escapeHtml(caption)}</span>` : ''}${link}</div>`;
}

function quickFollowupLink(task,compact=false) {
  if (task.status !== '대기') return '';
  const visit = quickVisitForTask(task.id) || (task.targetKind==='deal' && data.fieldVisits.find(v=>v.dealId===task.targetId));
  if (visit) return quickLink('visit',visit,{showTasks:false,taskId:task.id,compact});
  if(['deal','lead','account'].includes(task.targetKind)){
    const row=getRecord(task.targetKind,task.targetId);
    if(task.targetKind==='lead' && (row?.dealId||data.fieldVisits.some(v=>v.leadId===task.targetId)))return '';
    if(task.targetKind==='deal'&&!ordinaryDeal(row))return '';
    return quickLink(task.targetKind,row,{taskId:task.id,compact});
  }
  return '';
}

function taskVisitId(task) {
  return task?.visitId || (task?.targetKind==='deal' && data.packReorders.find(o=>o.dealId===task.targetId)?.visitId);
}

function quickVisitForTask(id) {
  const visitId=taskVisitId(workById(id));
  return visitId && packVisitById(visitId);
}

function visitFollowups(visit) {
  return data.followups.filter(t=>taskVisitId(t) ? taskVisitId(t)===visit.id :
    (visit.leadId && t.targetKind==='lead' && t.targetId===visit.leadId) ||
    (visit.dealId && t.targetKind==='deal' && t.targetId===visit.dealId));
}

function visitNextTask(visit) {
  return visitFollowups(visit).filter(t=>t.status==='대기')
    .sort((a,b)=>a.due.localeCompare(b.due)||b.visitPlan-a.visitPlan)[0];
}

function quickScheduledVisit(visit, pendingOnly = false) {
  return Boolean(visitSchedule(visit,pendingOnly));
}

// A separately added task can come due first without changing the appointment
// agreed with the customer. Retain completed links to suppress stale reminders.
function visitSchedule(visit, pendingOnly = false) {
  const plans=data.followups.filter(t=>t.visitId===visit.id && t.visitPlan);
  return plans.find(t=>t.status==='대기') || (!pendingOnly && plans.find(t=>t.title===visit.nextAction && t.due===visit.due));
}

function visitContactPlan(visit) {
  const schedule=visitSchedule(visit);
  if (schedule?.status==='대기') return schedule;
  return remainingVisitPlan(visit,packSamplesFor(visit.id),Boolean(schedule));
}

function visitContactDue(visit) {
  return visitContactPlan(visit).due;
}

function quickActionAttrs() {
  return 'required maxlength="140"';
}

function consultationTask(entry,id,source=false) {
  const task=id && workById(id);
  if(!task)return '';
  const snapshot=!source || entry.taskAction==='keep';
  const changed=snapshot && entry.due && entry.due!==task.due;
  const oldTitle=snapshot && entry.nextAction && entry.nextAction!==task.title;
  const original=[oldTitle && entry.nextAction,changed && fullDate(entry.due)].filter(Boolean).join(' · ');
  const completed=task.status==='완료';
  const when=completed?'완료일 '+fullDate(task.completedAt):'기한 '+fullDate(task.due);
  const label=source?'기존 업무':entry.taskAction==='finish'?'다음 업무':entry.independent?'별도 업무':'연결 업무';
  return `<div class="contact-task"><span>${label}</span>${recordLink('followup',task.id,task.title)}
    ${badge(taskLabel(task))}<span>${escapeHtml(when)}</span>
    ${original?`<small>상담 당시 ${escapeHtml(original)}${completed&&changed?' · 변경 기한 '+fullDate(task.due):''}${changed&&entry.dueReason?' · 변경 사유 '+escapeHtml(entry.dueReason):''}</small>`:''}</div>`;
}

function quickEntryTrail(activity) {
  const entry = data.quickEntries?.find(e=>e.id===activity.id);
  if (!entry) {
    const visit=activity.visitId && packVisitById(activity.visitId);
    return visit ? recordLink('pack-visit',visit.id,visit.purpose) : '';
  }
  const sample = entry.sampleId && data.fieldSamples.find(s=>s.id===entry.sampleId);
  const label = [activity.replyResult || (activity.replyDeliveryId&&'견적 회신'),entry.templateName, sample && quickSampleName(sample)].filter(Boolean);
  const visit = entry.targetKind==='visit' && packVisitById(entry.targetId);
  return `${label.length?`<span class="row-sub">${escapeHtml(label.join(' · '))}</span>`:'' }
    ${visit ? recordLink('pack-visit',visit.id,visit.purpose) : ''}
    ${entry.sourceTaskId && entry.sourceTaskId!==entry.followupId ? consultationTask(entry,entry.sourceTaskId,true):''}
    ${consultationTask(entry,entry.followupId)}
    ${entry.stageChange?`<span class="contact-stage">거래 단계 · ${escapeHtml(stageChangeLabel(entry.stageChange))}</span>`:''}`;
}

function quickVisitTasks(id) {
  const tasks = data.followups.filter(task => task.status==='대기' && task.visitId===id);
  return tasks.map(task=>recordLink('followup',task.id,task.title+' · '+shortDate(task.due))).join('');
}

function pendingQuickTasks(kind,row) {
  return data.followups.filter(t=>t.status==='대기' &&
    matchesQuickTarget(kind,row,t,taskVisitId(t)))
    .sort((a,b)=>b.visitPlan-a.visitPlan||a.due.localeCompare(b.due)||a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
}

function quickContext(kind,row,taskId) {
  const visit = kind==='visit';
  const lead = kind==='lead';
  const samples = visit ? packSamplesFor(row.id) : [];
  const order = visit && packOrderFor(row.id);
  const deal=kind==='deal';
  const tasks=pendingQuickTasks(kind,row);
  // Separate work can be selected explicitly but must not stand in for a customer appointment.
  const canAddVisitPlan = visit && !tasks.some(t=>t.visitPlan);
  const contactPlan=visit && visitContactPlan(row);
  const task=tasks.find(t=>t.id===taskId) || (canAddVisitPlan ? undefined : tasks[0]);
  return {
    kind,row,samples,order,tasks,task,stage:quickStage(kind,row,order,samples),
    company:lead ? row.company : visit || deal ? customer(row.accountId) : row.name,
    contact:lead ? row.name : deal ? account(row.accountId)?.contact : row.contact, interest:row.modelInterest || '',
    canAddVisitPlan,
    baseDate:(order && row.reorderDue!==row.due ? row.reorderDue : visit ? contactPlan.due : row.followUp || row.due) || '',
    baseTitle:(visit ? canAddVisitPlan && contactPlan.title : row.nextAction) || '',
  };
}

const quickKinds = {deal:'일반 거래',visit:'용기 상담',lead:'리드',account:'고객사'};
let quickQuery = '', quickFilter = '', quickScope = '';

function recentQuickKeys() {
  try {
    const saved = JSON.parse(sessionStorage.getItem('salesinfo:recent:'+data.user.id)||'[]');
    return Array.isArray(saved) ? saved.slice(0,12) : [];
  } catch { return []; }
}

function rememberQuickTarget(kind, row) {
  if (!canEdit(row)) return;
  const key = kind+'|'+row.id;
  try {
    sessionStorage.setItem('salesinfo:recent:'+data.user.id,JSON.stringify([key,...recentQuickKeys().filter(k=>k!==key)].slice(0,12)));
  } catch { /* A storage-disabled session can still search. */ }
}

function quickDisplayStage(kind,row) {
  if(kind==='visit') return packStage(row);
  if(kind==='deal') return stageLabel(row.stage);
  if(kind==='lead') return packLeadStatus(row);
  return '공통 기록';
}

function quickChoose(restore=false) {
  if(!restore) quickQuery=quickFilter=quickScope='';
  const recent = recentQuickKeys(), today=day(), items=[];
  const contacts=reviewContactDates();
  const recentStart=shiftCalendarDate(today,-29);
  const linked=new Set(data.fieldVisits.map(v=>v.leadId));
  const accounts=new Map(data.accounts.map(a=>[a.id,a]));
  const pending=new Map();
  const visitByDeal=new Map(data.fieldVisits.filter(v=>v.dealId).map(v=>[v.dealId,v.id]));
  for (const order of data.packReorders) visitByDeal.set(order.dealId,order.visitId);
  for(const t of data.followups) {
    const id=t.visitId||visitByDeal.get(t.targetId)||t.targetId;
    if(t.status!=='대기') continue;
    if(!pending.has(id)) pending.set(id,[]);
    pending.get(id).push(t);
  }
  function add(kind,row) {
    if(!canEdit(row))return;
    const lead=kind==='lead', common=kind==='account', visit=kind==='visit';
    const a=common?row:accounts.get(row.accountId);
    const company=lead?row.company:a?.name||'고객사 미지정';
    const group=a?.id||'lead|'+salesCompanyKey(company);
    const name=common?'고객사 공통 기록':visit?row.purpose:lead?row.application||row.topic||row.name:row.name;
    const stage=quickDisplayStage(kind,row);
    const contact=lead?row.name:visit?row.contact:a?.contact;
    const phone=lead?row.phone:row.contactPhone||a?.contactPhone;
    const owner=ownerName(row.owner);
    const key=kind+'|'+row.id;
    const tasks=pending.get(row.id)||[];
    const contactPlan=visit && visitContactPlan(row);
    const planned=lead?row.followUp:visit?row.reorderDue||contactPlan.due:'';
    const schedules=tasks.length ? tasks : [{due:planned,title:visit?contactPlan.title:lead&&planned?'다음 연락':''}];
    schedules.sort((a,b)=>Number(b.due===today)-Number(a.due===today)||a.due.localeCompare(b.due)
      ||a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
    const rank=recent.indexOf(key);
    const detail=[contact,phone && '끝번호 '+phone.replace(/\D/g,'').slice(-4),'영업 '+owner].filter(Boolean).join(' · ');
    const extra=(a?.extraContacts||[]).map(c=>({label:[c.name,c.responsibility,c.phone&&'끝번호 '+c.phone.replace(/\D/g,'').slice(-4)].filter(Boolean).join(' · '),
      terms:normalizeSearch([c.name,c.phone,c.phone?.replace(/\D/g,''),c.email,c.responsibility,c.position].join(' '))}));
    const terms=normalizeSearch([company,name,stageSearchTerms(kind==='deal'?row.stage:stage),quickKinds[kind],owner,contact,phone,phone?.replace(/\D/g,''),
      row.email,a?.email,row.modelInterest,row.id,shortId(row.id),...extra.map(e=>e.terms)].join(' '));
    const last=contacts.get(row.id)||'';
    const isRecent=last.slice(0,10)>=recentStart;
    items.push({key,kind,group,company,name,stage,terms,extra,detail,rank,last,isRecent,schedules});
  }
  for(const d of data.deals.filter(ordinaryDeal))add('deal',d);
  for(const v of data.fieldVisits)if(v.disposition==='진행')add('visit',v);
  for(const l of data.leads)if(!l.dealId&&!linked.has(l.id))add('lead',l);
  for(const a of data.accounts)add('account',a);
  openDialog('빠른 입력','상담 내용을 남길 기록을 선택하세요.',`<div class="quick-search">
    <div class="quick-search-bar"><input type="search" aria-label="고객·상담 검색" value="${escapeHtml(quickQuery)}" placeholder="고객사·거래명·담당자·전화번호">
    ${select('targetFilter',Object.entries(quickKinds).map(([value,label])=>({value,label})),quickFilter,'aria-label="기록 유형 필터"','전체 유형')}
    <div class="quick-scopes" role="group" aria-label="연락 대상">
      ${[['','전체'],['today','오늘 연락'],['late','기한 경과'],['recent','최근 상담']].map(([key,label])=>
        `<button type="button" class="button" data-scope="${key}"${activeClass(quickScope===key)}>${label}</button>`).join('')}
    </div><small role="status"></small></div><div data-quick-results></div></div>`);
  const search=dialog.querySelector('.quick-search input'), filter=dialog.querySelector('[name=targetFilter]');
  const results=dialog.querySelector('[data-quick-results]');
  let limit=10;
  function draw() {
    quickQuery=search.value;quickFilter=filter.value;
    const query=normalizeSearch(quickQuery).trim().replace(/(\d)[- .](?=\d)/g,'$1');
    const words=query.split(/\s+/);
    const exact=item=>query&&[item.company,item.name].some(s=>normalizeSearch(s)===query)?0:1;
    const matches=items.flatMap(item=>{
      if(quickFilter && item.kind!==quickFilter || quickScope==='recent' && !item.isRecent) return [];
      // One result per sales record, linked to the task that matched the search and due filter.
      for(const {due,title,id} of item.schedules) {
        const timing=due===today?'today':due&&due<today?'late':'';
        if(quickScope && quickScope!=='recent' && timing!==quickScope) continue;
        const terms=item.terms+' '+normalizeSearch(title||'');
        if(!words.every(w=>terms.includes(w))) continue;
        const priority=timing==='today'?0:timing==='late'?1:item.isRecent?2:item.rank>=0?3:item.kind==='account'?5:4;
        return [{...item,key:id?item.key+'|'+id:item.key,title,due,timing,priority}];
      }
      return [];
    })
      .sort((a,b)=>exact(a)-exact(b)||(quickScope==='recent'?b.last.localeCompare(a.last):0)||a.priority-b.priority||
        (a.priority===2?b.last.localeCompare(a.last):a.priority===3?a.rank-b.rank:0)||
        (a.due||'9999').localeCompare(b.due||'9999')||a.company.localeCompare(b.company,'ko'));
    const groups=[...Map.groupBy(matches,item=>item.group).values()];
    const rows=groups.slice(0,limit);
    dialog.querySelector('.quick-search-bar small').textContent=matches.length+'건'+(quickScope==='recent'?' · 최근 30일 상담순':query||quickScope?'':' · 오늘 연락, 기한 경과, 최근 상담 순');
    results.innerHTML=rows.map(group=>`<section><h3>${escapeHtml(group[0].company)}</h3>${group.sort((a,b)=>Number(a.kind==='account')-Number(b.kind==='account')).map(item=>{
      const common=item.kind==='account';
      const extra=query&&item.extra.find(c=>words.some(w=>c.terms.includes(w)));
      const timing=item.timing==='today'?'오늘 연락':item.timing==='late'?'기한 경과':'';
      const hint=[timing,item.due&&shortDate(item.due),item.title].filter(Boolean).join(' · ');
      return `<button type="button" class="${common?'quick-common':'quick-specific'}" data-action="quick-open" data-id="${escapeHtml(item.key)}" aria-label="${escapeHtml([item.company,quickKinds[item.kind],item.name,item.stage,item.detail].join(' · '))}">
        <span class="quick-result-title">${badgeForTarget(item.kind)}<strong>${escapeHtml(item.name)}</strong>${common?'':badge(item.stage)}</span>
        <small>${escapeHtml(item.detail)}</small>
        ${common?'<small>고객사에만 저장 · 개별 거래와 상담 이력에는 표시되지 않습니다.</small>':item.kind==='deal'?'<small class="quick-location">파이프라인 거래 이력에 저장</small>':''}
        ${item.isRecent?`<small>최근 상담 · ${titleDate(item.last)}</small>`:''}
        ${extra?`<small>추가 연락처 · ${escapeHtml(extra.label)}</small>`:''}
        ${hint?`<small class="${item.due&&item.due<=today?'due-now':''}">${escapeHtml(hint)}</small>`:''}
      </button>`;
    }).join('')}</section>`).join('') || `<p class="empty">선택할 수 있는 기록이 없습니다.</p>${action('new-lead','＋ 리드 등록')}`;
    if(groups.length>limit)results.insertAdjacentHTML('beforeend','<button class="button" type="button" data-more-targets>고객사 더 보기</button>');
  }
  results.onclick=e=>{if(e.target.closest('[data-more-targets]')){limit+=10;draw()}};
  search.oninput=filter.onchange=()=>{limit=10;dialog.scrollTop=0;draw()};
  const scopes=dialog.querySelectorAll('[data-scope]');
  for(const button of scopes) button.onclick=()=>{
    quickScope=button.dataset.scope;
    for(const other of scopes) other.setAttribute('aria-pressed',String(other===button));
    search.oninput();
  };
  draw();search.focus();
}

function badgeForTarget(kind) {
  const tone={deal:'blue',visit:'teal',lead:'violet',account:'amber'}[kind];
  return `<span class="badge tone-${tone}">${quickKinds[kind]}</span>`;
}

function quickSampleName(sample) {
  return [sample.spec.code,sample.spec.name].filter(Boolean).join(' · ');
}

function quickEditor(key, restore=false) {
  if (!key) return quickChoose(restore);
  const [kind,id,taskId] = key.split('|');
  const row = kind==='visit' ? packVisitById(id) : getRecord(kind,id);
  if (!row || !canEdit(row)) return notify('담당 기록을 선택해 주세요.','error');
  rememberQuickTarget(kind,row);
  const context = quickContext(kind,row,taskId);
  const {company,contact,stage,samples,tasks,canAddVisitPlan,baseDate,baseTitle}=context;
  let {task}=context;
  let oldDate=task?.due || baseDate, oldTitle=task?.title || baseTitle;
  const visit=kind==='visit';
  const taskKindLabel=t=>visit ? (t.visitPlan?'고객 약속':'별도 업무') : '대기 업무';
  const taskPicker=tasks.length>1 || (canAddVisitPlan && tasks.length>0) ? field('연결할 대기 업무',
    select('selectedTask',tasks.map(t=>({value:t.id,label:(visit?taskKindLabel(t)+' · ':'')+t.title+' · '+shortDate(t.due)+' · '+ownerName(t.owner)})),
      task?.id,'',canAddVisitPlan?'선택 안 함':'')) : '';
  const sent=unansweredDeliveries().filter(({quote})=>kind==='deal'?quote.dealId===id:kind==='visit'&&quote.id===row.quoteId);
  const visits = kind==='account' ? data.fieldVisits.filter(v=>v.accountId===id && v.disposition==='진행' && canEdit(v)) : [];
  const sampleOptions = samples.map(s=>({value:s.id,label:[quickSampleName(s),s.bundle,s.status].filter(Boolean).join(' · ')}));
  function planChoices(plan='keep') {
    const choices=[['keep',task||oldDate?'기존 유지':'상담만 기록']];
    if (!task) choices.push(['create',visit?'고객 약속 등록':'후속 업무 등록']);
    else if (canEdit(task)) {
      choices.push(['change',task.visitPlan?'고객 약속 변경':'업무 변경']);
      if (!taskProcessRef(task)) choices.push(['complete','완료만'],['finish','완료 후 등록']);
    }
    if (visit||task||oldDate) choices.push(['extra',visit?'별도 업무 추가':'별도 추가']);
    return choices.map(([value,label])=>`<label><input type="radio" name="plan" value="${value}" ${plan===value?'checked':''}>
      <span>${label}</span></label>`).join('');
  }
  const target = kind==='visit' ? row.purpose : kind==='deal' ? row.name : kind==='lead' ? row.application||row.topic||row.name : '고객사 공통 기록';
  const deals=kind==='account'?data.deals.filter(d=>d.accountId===id&&canEdit(d)&&ordinaryDeal(d)&&!['수주','실주'].includes(d.stage)):[];
  openDialog('빠른 입력', [company,contact].filter(Boolean).join(' · '), `<form data-quick-entry>
    <div class="quick-line">${badgeForTarget(kind)}<strong>${escapeHtml(target)}</strong>${kind!=='account'?badge(quickDisplayStage(kind,row)):''}${action('quick-open','대상 변경','text')}</div>
    ${kind==='account'?`<div class="quick-location-panel">
      ${deals.length||visits.length?`<strong>진행 중인 거래·상담에 기록하려면 선택하세요</strong>
        ${deals.map(d=>action('quick-open',escapeHtml(d.name)+badge(d.stage),'','deal|'+d.id)).join('')}
        ${visits.map(v=>action('quick-open',escapeHtml(v.purpose)+badge(packStage(v)),'','visit|'+v.id)).join('')}`:''}
      <p>✓ 고객사 공통 기록 선택 중 · 개별 거래의 활동 이력에는 남지 않습니다.</p></div>`:''}
    <div class="quick-modes" role="group" aria-label="기록 유형">${quickChannelsForEntry.map((name,i)=>
      `<button class="button" type="button" data-channel="${name}" aria-pressed="${i===0}">${name}</button>`).join('')}</div>
    <input type="hidden" name="channel" value="전화 상담">
    <input type="hidden" name="templateId" value="">
    ${samples.length ? field('관련 샘플',select('sampleId',sampleOptions,samples.length===1?samples[0].id:'','','선택 안 함')) : ''}
    <div class="quick-options"></div>
    <div class="quick-custom" hidden>직접 수정한 내용이 있습니다. <button class="button text" type="button" data-reapply>선택 문구로 교체</button></div>
    <label>상담 내용<textarea name="note" required rows="3" maxlength="1000" placeholder="고객과 협의한 내용"></textarea></label>
    ${activityClock()}
    ${sent.length?`<label data-quote-reply>견적 회신 연결${select('replyDeliveryId',sent.map(({quote,delivery})=>({value:delivery.id,label:quote.title+' · '+shortDate(delivery.updatedAt)})),'','','회신 아님')}</label>`:''}
    <div class="quick-plan">
      ${taskPicker}
      <small data-current-task></small>
      <fieldset class="quick-plans"><legend>후속 업무 처리</legend>
        <div data-plan-options>${planChoices()}</div></fieldset>
      <fieldset class="quick-fields" disabled hidden>
        <label><span data-title-label>다음 업무</span><input name="title" required maxlength="${kind==='visit'?140:80}"></label>
        <label><span data-due-label>다음 연락일</span><input name="due" type="date" required min="${day()}"></label>
        <div class="quick-owner full">
          <label>업무 담당자${select('taskOwner',hasTeamEdit()?owners():[{value:data.user.id,label:data.user.name}],row.owner,'required')}</label>
          ${hasTeamEdit()?`<button type="button" class="button" data-self>나에게 배정</button>`:''}
          <small class="muted" data-linked-owner hidden>리드 담당자와 연동</small>
        </div>
        <label class="full" hidden data-delay>기한 변경 사유 (선택)<input name="reason" maxlength="200" placeholder="예시 · 고객 요청으로 일정 조정"></label>
        <div class="quick-days">${quickDays.slice(1).map(d=>`<button class="button" type="button" data-days="${d}">${quickDayLabel(d)}</button>`).join('')}
          <button type="button" class="button" data-days="">기존 일정 유지</button></div>
      </fieldset>
    </div>
    ${kind==='deal'? `<div class="quick-stage">${dealStagePicker(row.stage)}
      <label hidden>종료 메모<span class="muted"></span><textarea name="outcome" rows="2" maxlength="1000" disabled></textarea></label>
      <small hidden class="muted" data-stage-notice></small></div>`:''}
    <label class="quick-check quick-confirm" hidden><input type="checkbox" name="confirmChange"><span></span></label>
    <div class="form-end">
      ${action('close','취소')}<button type="submit" class="button primary">상담 저장</button>
    </div>
  </form>`,row.owner);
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
  let manualPlan=false;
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
  function refreshStage() {
    if (kind!=='deal') return;
    const memo=controls.channel.value==='메모';
    const stage=controls.stage.value;
    const changed=!memo && stage!==row.stage;
    const closing=changed && ['수주','실주'].includes(stage);
    form.querySelector('.quick-stage').hidden=memo;
    controls.outcome.disabled=controls.outcome.parentElement.hidden=!closing;
    controls.outcome.required=closing && stage==='실주';
    controls.outcome.previousElementSibling.textContent=stage==='실주'?'거래 무산 사유 필수':row.outcome?'비워 두면 기존 메모 유지':'선택 입력';
    const notice=form.querySelector('[data-stage-notice]');
    notice.hidden=!changed;
    notice.textContent=stageLabel(row.stage)+' → '+stageLabel(stage)+(closing?' · 대기 업무는 자동 완료되지 않습니다.':'');
  }
  for (const radio of form.querySelectorAll('[name=stage]')) radio.onchange=refreshStage;
  refreshStage();
  let ownerKey='';
  function refreshOwner(plan) {
    const editing=plan==='change';
    const key=plan+'|'+(task?.id||'');
    if(ownerKey!==key){
      controls.taskOwner.value=editing?task.owner:row.owner;
      ownerKey=key;
    }
    const bound=editing?Boolean(task.originKey||task.visitPlan):plan!=='extra' && (kind==='lead' && !task?.independent || visit && (!task || task.visitPlan));
    controls.taskOwner.disabled=bound||!hasTeamEdit();
    const caption=form.querySelector('[data-linked-owner]');
    caption.hidden=!bound;
    caption.textContent=visit?'상담 정보 수정에서 담당자를 함께 변경하세요.':'리드 담당자와 연동';
    const self=form.querySelector('[data-self]');
    if(self)self.hidden=bound||controls.taskOwner.value===data.user.id;
  }
  if(form.querySelector('[data-self]')) form.querySelector('[data-self]').onclick=()=>{
    controls.taskOwner.value=data.user.id;
    refreshSchedule();
  };
  controls.taskOwner.onchange=()=>refreshSchedule();
  function refreshSchedule() {
    const plan=controls.plan.value;
    const enabled=plan!=='keep' && controls.channel.value!=='메모';
    const current=form.querySelector('[data-current-task]');
    current.textContent=[task?taskKindLabel(task):oldDate?'기존 일정':'',oldTitle,oldDate&&shortDate(oldDate),task&&ownerName(task.owner),task&&!canEdit(task)&&'변경 권한 없음'].filter(Boolean).join(' · ');
    if (taskProcessRef(task)) current.textContent+=' · 연결된 영업 단계에서 결과를 기록하면 완료됩니다.';
    current.hidden=!current.textContent;
    refreshOwner(plan);
    fields.hidden = fields.disabled = !enabled || plan==='complete';
    form.querySelector('[type=submit]').textContent=controls.channel.value==='메모'?'메모 저장':
      plan==='complete'?'상담 저장 및 업무 완료':enabled?'상담 및 업무 저장':'상담 저장';
    const separate=visit && (plan==='extra' || (task && !task.visitPlan));
    form.querySelector('[data-title-label]').textContent=visit && !separate ? '다음 행동'
      : ({finish:'완료 후 다음 업무',change:'기존 업무명',extra:'별도 업무명'})[plan]||'다음 업무';
    form.querySelector('[data-due-label]').textContent=separate?'업무 기한':'다음 연락일';
    const due = controls.due.value;
    const changed=plan==='complete' || plan==='finish' || plan!=='extra' && ((oldDate && due!==oldDate) || (task && controls.title.value.trim()!==task.title));
    controls.reason.disabled=form.querySelector('[data-delay]').hidden=!(enabled && plan==='change' && oldDate!==due);
    confirm.hidden = !enabled || !changed;
    controls.confirmChange.required = !confirm.hidden;
    controls.confirmChange.checked = false;
    const dateLabel = oldDate.slice(0,4) === due.slice(0,4) ? shortDate : fullDate;
    confirm.querySelector('span').textContent = plan==='complete'||plan==='finish'? '완료 확인 · '+task.title : oldDate && due!==oldDate
      ? `연락일 변경 확인 · ${dateLabel(oldDate)} → ${dateLabel(due)}` : '기존 업무명 변경 확인';
    for (const button of form.querySelectorAll('[data-days]')) {
      const days = button.dataset.days;
      if(days==='') button.hidden=!oldDate;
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
    if (!controls.title.value || controls.title.value===suggestedTitle) controls.title.value = title.slice(0,controls.title.maxLength);
    if (!controls.due.value || controls.due.value===suggestedDate) controls.due.value = date;
    suggestedTitle = title.slice(0,controls.title.maxLength);
    suggestedDate = date;
    // Templates can suggest a new appointment, but never replace an existing one by default.
    if(!manualPlan)controls.plan.value=!task && !oldDate && item && (item.nextAction||item.days!=='') ? 'create' : 'keep';
    refreshSchedule();
    drawButtons();
  }
  for (const button of channels) button.onclick = () => {
    controls.channel.value = button.dataset.channel;
    for (const option of channels) option.setAttribute('aria-pressed', String(option===button));
    const memoOnly = controls.channel.value==='메모';
    form.querySelector('.quick-plan').hidden = memoOnly;
    refreshStage();
    if(controls.replyDeliveryId) form.querySelector('[data-quote-reply]').hidden=memoOnly;
    if(memoOnly) {controls.plan.value='keep';manualPlan=false;}
    if (memoOnly || selected() && !eligible(selected())) applyPreset(null);
    else {refreshSchedule();drawButtons();}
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
  const taskDrafts=new Map();
  if(controls.selectedTask) controls.selectedTask.onchange=()=>{
    taskDrafts.set(task?.id,{plan:controls.plan.value,owner:controls.taskOwner.value,title:controls.title.value,due:controls.due.value,
      reason:controls.reason.value,manualPlan,suggestedTitle,suggestedDate});
    task=tasks.find(t=>t.id===controls.selectedTask.value);
    oldDate=task?.due || baseDate;oldTitle=task?.title || baseTitle;
    const saved=taskDrafts.get(task?.id);
    form.querySelector('[data-plan-options]').innerHTML=planChoices(saved?.plan);
    controls.reason.value=saved?.reason||'';
    manualPlan=saved?.manualPlan||false;
    controls.title.value=saved?.title??oldTitle;
    controls.due.value=saved?.due??oldDate;
    suggestedTitle=saved?.suggestedTitle??oldTitle;
    suggestedDate=saved?.suggestedDate??oldDate;
    refreshSchedule();
    if(saved?.owner){controls.taskOwner.value=saved.owner;refreshSchedule();}
  };
  form.querySelector('[data-plan-options]').onchange=()=>{
    manualPlan=true;
    const plan=controls.plan.value;
    if(plan==='extra'||plan==='finish'){
      if(controls.title.value===oldTitle)controls.title.value='';
      if(!controls.due.value||controls.due.value<day())controls.due.value=day();
    }else if(plan==='change'&&!controls.title.value)controls.title.value=oldTitle;
    refreshSchedule();
  };
  controls.due.oninput = controls.title.oninput = refreshSchedule;
  applyPreset(null);
  rememberForm(form);
  form.onsubmit = event => {
    event.preventDefault();
    const schedule = !fields.disabled || (controls.channel.value!=='메모' && controls.plan.value==='complete');
    const payload = {
      requestId,kind,targetId:id,version:row.version,channel:controls.channel.value,
      ...(kind==='deal' && controls.channel.value!=='메모' && controls.stage.value!==row.stage
        ? {stage:controls.stage.value,...(controls.outcome.disabled?{}:{outcome:controls.outcome.value.trim()})} : {}),
      replyDeliveryId:controls.channel.value==='메모'?'':controls.replyDeliveryId?.value||'',
      occurredAt:controls.occurredAt.value,note:controls.note.value.trim(),sampleId:sample()?.id || '',
      templateId:selected()?.id || '',templateVersion:selected()?.version,schedule,
      ...(!schedule && task && canEdit(task) && controls.channel.value!=='메모'
        ? {contextTaskId:task.id,taskVersion:task.version}:{}),
      ...(schedule ? {title:controls.title.value.trim(),due:controls.due.value,confirmChange:controls.confirmChange.checked,
        plan:controls.plan.value,...(!controls.taskOwner.disabled&&!fields.disabled?{taskOwner:controls.taskOwner.value}:{}),reason:controls.reason.disabled?'':controls.reason.value.trim(),
        taskId:controls.plan.value==='extra'?'':task?.id||'',taskVersion:task?.version} : {}),
    };
    const previous={plan:payload.plan||'keep',task,oldDate,oldTitle,stage:row.stage};
    saveQuickForm(form,'/api/quick-entries',payload,result=>{
      quickResult(result.id,previous);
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
    const plan = pendingSamplePlan(visit);
    return action('pack-samples',plan ? samplePlanAction(plan) : '샘플 전달','primary',visit.id);
  }
  return '';
}

function quickResult(id,previous) {
  const entry = data.quickEntries.find(e=>e.id===id);
  const record = data.activities.find(e=>e.id===id);
  const visit = entry.targetKind==='visit' ? packVisitById(entry.targetId) : null;
  const sample = data.fieldSamples.find(s=>s.id===entry.sampleId);
  const label = visit ? customer(visit.accountId)+' · '+visit.purpose : entry.targetKind==='lead'
    ? getRecord('lead',entry.targetId).company : entry.targetKind==='deal' ? customer(record.accountId)+' · '+getRecord('deal',entry.targetId).name : customer(entry.targetId)+' · 고객사 공통 기록';
  const task = entry.followupId && workById(entry.followupId);
  const deal=entry.targetKind==='deal' && getRecord('deal',entry.targetId);
  const linkedTask=task || (entry.sourceTaskId && workById(entry.sourceTaskId));
  const stage=deal && (previous.stage===deal.stage?badge(deal.stage)+' 유지':badge(previous.stage)+' → '+badge(deal.stage));
  const lines=[];
  function resultLine(title,content) {
    lines.push(`<div><dt>${title}</dt><dd>${content}</dd></div>`);
  }
  function taskLink(t) {
    return recordLink('followup',t.id,t.title)+' · '+escapeHtml(ownerName(t.owner))+' · '+fullDate(t.due);
  }
  if(previous.plan==='finish') resultLine('완료',escapeHtml(previous.task.title));
  if(previous.plan==='keep'||previous.plan==='extra') {
    const kept=previous.task && workById(previous.task.id);
    if(kept) resultLine('기존 업무 유지',taskLink(kept));
    else if(previous.oldDate) resultLine('일정 유지',escapeHtml(previous.oldTitle||'다음 연락')+' · '+fullDate(previous.oldDate));
    else if(!task) resultLine('후속 업무','등록 안 함');
  }
  if(task) resultLine(({complete:'완료',change:'업무 변경',extra:'별도 추가',finish:'다음 업무'})[previous.plan]||(task.visitPlan?'고객 약속 등록':'업무 등록'),taskLink(task));
  if(stage) resultLine('거래 단계',stage);
  openDialog(record.type==='메모'?'메모를 저장했습니다':'상담을 저장했습니다', label, `<section class="section-stack">
    <h3>${escapeHtml([record.type,entry.templateName].filter(Boolean).join(' · '))}</h3>
    ${sample?`<small>${escapeHtml(quickSampleName(sample))}</small>`:''}
    <p class="note">${escapeHtml(record.text)}</p>
    <dl class="quick-saved">${lines.join('')}</dl>
    <div class="form-end">${action('close','닫기')}${linkedTask?action('followup','업무 보기','',linkedTask.id):''}${action(visit?'pack-visit':entry.targetKind,deal?'거래 보기':'기록 보기','',entry.targetId)}
    ${quoteAfterContact(entry,visit)}</div></section>`,task?.owner||previous.task?.owner||deal?.owner||visit?.owner);
}

function quickClick(command,id,control) {
  switch (command) {
    case 'quick-reply': {
      const delivery=successfulDeliveries().find(d=>d.id===id.split('|').at(-1));
      if (delivery) afterDraftCheck(dialog,()=>quoteReplyEditor(data.quotes.find(q=>q.id===delivery.quoteId),delivery));
      break;
    }
    case 'quick-open':
      afterDraftCheck(dialog,()=>quickEditor(id,Boolean(control.closest('[data-quick-entry]'))));
      break;
    case 'quick-edit': quickMasterEditor(quickTemplateById(id)); break;
    case 'quick-add': quickMasterEditor(); break;
    case 'quick-history': quickHistory(id, control); break;
  }
}
