'use strict';

// Derive the current action from the saved quote so it cannot remain open
// after the status changes. Independent tasks require an explicit selection.
function quoteLog(q, action) {
  return data.quoteEvents.filter(e => e.quoteId === q.id && e.action === action);
}
function requestTasks(q) {
  return data.followups.filter(t=>t.targetKind==='deal' && t.targetId===q.dealId && t.status==='대기' && canEdit(t));
}
function linkedRequest(q) {
  const link=quoteLog(q,'요청 업무 연결')[0];
  return link && requestTasks(q).find(t=>t.id===link.note && t.version===1);
}
function requestTaskControl(q) {
  const tasks=requestTasks(q);
  if (!tasks.length) return '';
  const selected=linkedRequest(q);
  return field('승인 요청과 함께 완료할 업무', select('requestTask', tasks.map(t=>({
    value:t.id+'|'+t.version,label:t.title+' · '+ownerName(t.owner)+' · '+shortDate(t.due)
  })),selected ? selected.id+'|'+selected.version : '', '', '없음 · 기존 업무 유지'),true);
}
function liveQuote(q) {
  const deal=getRecord('deal',q.dealId);
  const v=data.fieldVisits.find(v=>v.dealId===q.dealId);
  return deal && !['수주','실주'].includes(deal.stage) && !q.acceptedOn &&
    (!v || (v.quoteId===q.id && v.disposition==='진행' && !packOrderFor(v.id)));
}
function quoteWork(q) {
  if (!liveQuote(q) || q.status==='승인 대기' || (q.status==='초안' && !quoteLog(q,'반려').length)) return null;
  const approved=q.status==='승인';
  const rejected=quoteLog(q,'반려')[0];
  const event=approved ? quoteLog(q,'승인')[0] : rejected;
  const step=approved && deliveryStep(q);
  const label=approved ? step.title : '견적 수정 및 재승인 요청';
  return {kind:'quote',id:q.id,title:label,owner:q.dealOwner,due:(step?.date || event?.date || q.createdAt).slice(0,10),
    status:'대기',targetId:q.dealId,targetKind:'deal',accountId:getRecord('deal',q.dealId).accountId,
    state:approved?step.state:'수정 필요',context:[q.customerName,q.title,!approved && rejected?.note].filter(Boolean).join(' · ')};
}
function quoteFollowups() {
  return data.quotes.map(quoteWork).filter(Boolean);
}

function reviewerId(q) {
  const reviewer=quoteLog(q,'검토 지정')[0]?.note;
  return data.members.some(m=>m.id===reviewer && ['admin','manager'].includes(m.role)) ? reviewer : '';
}
function canReviewQuote(q) {
  const reviewer=reviewerId(q);
  return hasTeamEdit() && (!reviewer || reviewer===data.user.id || data.user.role==='admin');
}
function approvalInfo(q) {
  const requests=quoteLog(q,'승인 요청');
  const last=requests[0];
  const at=last?.date || q.createdAt;
  const minutes=Math.max(0,Math.floor((Date.parse(now()+'Z')-Date.parse(at+'Z'))/60000));
  const wait=minutes>=1440 ? Math.floor(minutes/1440)+'일' : minutes>=60 ? Math.floor(minutes/60)+'시간' : minutes+'분';
  return {at,wait,late:minutes>=1440,retry:requests.length>1,actor:ownerName(last?.actor||q.dealOwner),
    reviewer:reviewerId(q)?ownerName(reviewerId(q)):'매니저 공동'};
}
function reviewQueue() {
  return data.quotes.filter(q=>q.status==='승인 대기' && liveQuote(q) && canReviewQuote(q))
    .sort((a,b)=>approvalInfo(a).at.localeCompare(approvalInfo(b).at));
}
function personalQuoteAlerts() {
  return quoteFollowups().filter(t=>t.owner===data.user.id);
}
function approvalPanel(summaryOnly=false) {
  const pending=reviewQueue();
  const mine=personalQuoteAlerts();
  if (!hasTeamEdit() && !mine.length) return '';
  const stats=pending.map(approvalInfo);
  const processed=data.quoteEvents.filter(e=>e.actor===data.user.id && ['승인','반려'].includes(e.action) && e.date.startsWith(day())).length;
  const rows=pending.map(q=>{
    const info=approvalInfo(q);
    return [badge(info.retry?'재요청':'신규'),recordLink('quote',q.id,q.customerName)+'<small class="row-sub">'+escapeHtml(q.title)+'</small>',
      escapeHtml(info.actor),krw(q.total),shortDate(info.at),badge(info.wait+' 대기'),escapeHtml(info.reviewer),action('quote','검토','',q.id)];
  });
  const retries=stats.filter(s=>s.retry).length;
  return `<section class="panel quote-inbox"><div class="view-top"><h2>${hasTeamEdit()?'검토할 견적 '+rows.length+'건':'내 견적 후속 업무 '+mine.length+'건'}</h2><a href="#quotes">견적·승인 열기</a></div>
    ${hasTeamEdit()?`<div class="quote-stats"><span>신규 <b>${rows.length-retries}</b></span><span>재요청 <b>${retries}</b></span><span>24시간 이상 <b>${stats.filter(s=>s.late).length}</b></span><span>오늘 처리 <b>${processed}</b></span></div>`:''}
    ${rows.length && !summaryOnly ? table(['구분','고객사','요청자','금액','요청일','대기 시간','검토 담당','처리'],rows,'',['금액']):''}
    ${!summaryOnly ? mine.map(t=>`<div class="quote-alert">${badge(t.state)} ${recordLink('quote',t.id,t.title)} ${escapeHtml(t.context)}</div>`).join(''):''}
  </section>`;
}

// Broadcast only an invalidation. Each tab reloads under its own identity.
let quoteSyncNeeded=false;
function syncQuoteChanges() {
  if (!quoteSyncNeeded || typeof currentRoute!=='function' || workspaceState!=='ready') return;
  if (workspaceLoads || dialog.open || changedForms(document).length || document.querySelector('[data-pending]') ||
      main.querySelector('dialog[open],input:focus,textarea:focus,select:focus')) return;
  quoteSyncNeeded=false;
  void refreshWorkspace().then(ok=>{if (!ok) quoteSyncNeeded=true;});
}
document.addEventListener('close',()=>setTimeout(syncQuoteChanges,100),true);
setInterval(syncQuoteChanges,2500);

function quoteHeading(q) {
  const info=approvalInfo(q);
  const pending=q.status==='승인 대기';
  return `<section class="quote-focus"><div>${badge(pending && info.retry?'재승인 요청':q.status)} <strong>${krw(q.total)}</strong></div>
    <p>${escapeHtml(q.customerName)} · 유효일 ${fullDate(q.validUntil)}</p>
    ${pending?`<small>${escapeHtml(info.actor)} 요청 · ${shortDate(info.at)} · ${info.wait} 대기 · 검토 ${escapeHtml(info.reviewer)}</small>`:''}
    <p class="quote-next">${escapeHtml(quoteNextStep(q).title)}</p></section>`;
}
function quoteFeedback(q) {
  if (!q) return '';
  const rejected=quoteLog(q,'반려')[0];
  const revision=quoteLog(q,'초안 수정')[0];
  const reply=quoteLog(q,'승인 요청')[0];
  const line=(title,entry,cls='')=>entry?.note?`<div class="quote-feedback ${cls}"><strong>${title}</strong> · ${escapeHtml(ownerName(entry.actor))} · ${shortDate(entry.date)}<p>${escapeHtml(entry.note)}</p></div>`:'';
  if(q.status==='승인') return line('승인 의견',quoteLog(q,'승인')[0]);
  return line('반려 사유',rejected,'returned')+
    (rejected && revision && revision.date>=rejected.date ? line('최근 수정 내용',revision):'')+
    (q.status==='승인 대기'?line('승인 요청 의견',reply):'');
}

function requestControls(q) {
  const managers=data.members.filter(m=>['admin','manager'].includes(m.role)).map(m=>({value:m.id,label:m.name}));
  return '<p>검토가 끝날 때까지 견적 품목과 금액이 잠깁니다.</p>'+
    field('검토 담당',select('reviewer',managers,reviewerId(q),'','매니저 공동 검토'))+requestTaskControl(q)+requestOpinion(q);
}
function revisionEditor(q) {
  if (!q || !quoteLog(q,'반려').length) return '';
  return quoteFeedback(q)+requestOpinion(q)+'<small>재요청 검토 담당 · '+escapeHtml(approvalInfo(q).reviewer)+'</small>';
}
function addResubmit(q) {
  if (!q || !quoteLog(q,'반려').length) return;
  const save=dialog.querySelector('form [type=submit]');
  save.insertAdjacentHTML('beforebegin','<button type="submit" class="button">임시 저장</button>');
  save.textContent='수정 후 재승인 요청';
  save.dataset.resubmit='';
}

function latestQuoteContact(q) {
  const visit=data.fieldVisits.find(v=>v.dealId===q.dealId);
  const entries=new Map(data.quickEntries.map(e=>[e.id,e]));
  const notes=[];
  for(const a of data.activities){
    const e=entries.get(a.id);
    if(!contactTypes.has(a.type) || e?.templateName==='부재중') continue;
    if(a.recordId===q.dealId || (visit && e?.targetKind==='visit' && e.targetId===visit.id))
      notes.push({text:a.text,at:activityWhen(a),who:a.owner});
  }
  if(visit) for(const c of data.packContacts){
    if(c.visitId===visit.id && contactTypes.has(c.channel) && !data.activities.some(a=>a.date===c.createdAt && a.text===c.note && entries.get(a.id)?.targetId===visit.id))
      notes.push({text:c.note,at:c.createdAt,who:c.actor});
  }
  return notes.sort((a,b)=>b.at.localeCompare(a.at))[0];
}
function quoteContact(q) {
  const last=latestQuoteContact(q);
  if (q.status==='승인 대기' && last && quoteLog(q,'승인 요청')[0]?.note===last.text) return '';
  return last?`<div class="quote-feedback"><strong>최근 상담</strong> · ${escapeHtml(ownerName(last.who))} · ${shortDate(last.at)}<p>${escapeHtml(last.text)}</p></div>`:'';
}
function requestOpinion(q) {
  return `<div class="section-stack">${field('승인 요청 의견', '<textarea rows="2" maxlength="1000" name="requestNote" placeholder="매니저가 확인할 조건이나 변경 사유"></textarea>')}
    ${latestQuoteContact(q)?`<button type="button" class="button text" data-copy-contact="${escapeHtml(q.id)}">최근 상담을 의견에 넣기</button>`:''}</div>`;
}
document.addEventListener('click',e=>{
  const copy=e.target.closest('[data-copy-contact]');
  if(!copy) return;
  const box=copy.form.elements.requestNote;
  const last=latestQuoteContact(data.quotes.find(q=>q.id===copy.dataset.copyContact));
  box.value=(box.value+(box.value?'\n':'')+last.text).slice(0,1000);
  box.dispatchEvent(new Event('input',{bubbles:true}));
  box.focus();
});
function quoteAfterContact(entry,visit) {
  const q=data.quotes.find(q=>visit?q.id===visit.quoteId:entry.targetKind==='deal' && q.dealId===entry.targetId);
  if(q && liveQuote(q)){
    const label={'초안':'견적 확인 및 승인 요청','승인 대기':'승인 진행 상태 확인','반려':'견적 수정 및 재요청','승인':quoteNextStep(q).title}[q.status];
    return action('quote',label,'primary',q.id);
  }
  if(visit && !q && visit.disposition==='진행' && !packDesignPending(visit) && packSamplesFor(visit.id).some(s=>s.status==='채택'))
    return action('pack-quote','채택 조합 견적 작성','primary',visit.id);
  if(!q && entry.targetKind==='deal' && openDeals([getRecord('deal',entry.targetId)]).length)
    return action('new-quote','견적 작성','primary',entry.targetId);
  return quickGuideLink(entry,visit);
}

function matchesQuoteFilter(q,filter) {
  switch(filter) {
    case '': case '내 검토함': return true;
    case '재승인 요청': return approvalInfo(q).retry;
    case '24시간 이상 대기': return approvalInfo(q).late;
    case '전달 필요': case '회신 대기': return quoteWork(q)?.state===filter;
    case packAcceptanceStage: return quoteListStage(q)===filter;
    default: return q.status===filter;
  }
}
function defaultQuoteTitle(name) {
  return name.endsWith('견적')?name.slice(0,80):name.slice(0,77)+' 견적';
}
function quoteDisplayName(q) {
  return q.title===q.dealName+' 견적' && q.dealName.endsWith('견적')?q.dealName:q.title;
}
function quoteRowNote(q) {
  const info=approvalInfo(q);
  const note=q.status==='반려'?quoteLog(q,'반려')[0]?.note:
    q.status==='승인 대기'?[info.retry?'재요청':'신규',info.actor,info.wait+' 대기'].join(' · '):
    q.dealName!==quoteDisplayName(q)?q.dealName:'';
  return note?`<span class="row-sub">${escapeHtml(note)}</span>`:'';
}

function deliveryStep(q) {
  const delivery=successfulDeliveries().find(d=>d.quoteId===q.id);
  const reply=delivery && data.activities.find(a=>a.replyDeliveryId===delivery.id);
  if(q.validUntil<day()) return {title:'유효일 경과 · 변경 견적 검토',state:'재검토'};
  if(!delivery) return {title:'고객 견적 전달',state:'전달 필요'};
  if(reply) return {title:'고객 회신 확인 · 수락 또는 재협의',state:'회신 접수',date:activityWhen(reply)};
  return {title:'고객 회신 확인',state:'회신 대기',date:shiftCalendarDate(delivery.updatedAt.slice(0,10),1),delivery};
}
function handDelivery(id) {
  const q=data.quotes.find(q=>q.id===id);
  const fields=field('전달 방법',select('channel',['전화','카카오톡','방문','외부 메일','기타'],'','required','방법 선택'))+
    field('수신자',input('recipient',q.customerContact,'required maxlength="100"'))+
    field('전달 메모',input('deliveryNote','','maxlength="300"'),true);
  openDialog('고객 전달 기록',q.title,operationForm('quote-transition',
    quoteHeading(q)+'<p>이미 전달한 내용을 기록합니다. 메시지는 발송되지 않습니다.</p><div class="form-grid">'+fields+'</div>',
    '전달 완료 기록',`data-id="${q.id}" data-step="deliver" data-version="${q.version}"`));
}
function deliveryActions(q,v) {
  if(!liveQuote(q)) return '';
  const {state,delivery}=deliveryStep(q);
  if(state==='전달 필요') return action('hand-delivery','외부 전달 기록','primary',q.id);
  const change=v?action('pack-revise','변경 견적 작성','',v.id):action('new-quote','변경 견적 작성','',q.dealId);
  return delivery?action('quick-reply','고객 회신 기록','primary',[(v?'visit':'deal'),v?.id||q.dealId,delivery.id].join('|')):change;
}
