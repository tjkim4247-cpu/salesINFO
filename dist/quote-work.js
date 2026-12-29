'use strict';

// Derive the current action from the saved quote so it cannot remain open
// after the status changes. Independent tasks require an explicit selection.
function quoteLog(q, action) {
  return data.quoteEvents.filter(e => e.quoteId === q.id && e.action === action);
}
function quoteAppointment(q) {
  const visit=data.fieldVisits.find(v=>v.quoteId===q.id);
  const task=visit && visitSchedule(visit,true);
  return task && taskProcessRef(task)==='quote|'+visit.id ? task : null;
}
function requestTasks(q) {
  const appointment=quoteAppointment(q);
  if (appointment) return [appointment];
  return data.followups.filter(t=>!t.visitPlan && t.targetKind==='deal' && t.targetId===q.dealId && t.status==='대기' && canEdit(t));
}
function linkedRequest(q) {
  const appointment=quoteAppointment(q);
  if (appointment) return appointment;
  const link=quoteLog(q,'요청 업무 연결')[0];
  return link && data.followups.find(t=>t.id===link.note && !t.visitPlan && t.status==='대기' &&
    t.targetKind==='deal' && t.targetId===q.dealId);
}
function draftForRequest(task) {
  if (!task || task.targetKind!=='deal' || task.status!=='대기' || task.visitPlan) return null;
  return data.quotes.find(q=>q.dealId===task.targetId && ['초안','반려'].includes(q.status)
    && currentQuote(q) && linkedRequest(q)?.id===task.id);
}
function requestTaskControl(q) {
  const selected=linkedRequest(q);
  if (selected) return input('requestTask',selected.id+'|'+selected.version,'type="hidden"')+
    '<p class="panel-caption">승인 요청 시 연결 업무 ‘'+escapeHtml(selected.title)+'’도 완료됩니다.</p>';
  const tasks=requestTasks(q);
  if (!tasks.length) return '';
  return field('승인 요청과 함께 완료할 업무', select('requestTask', tasks.map(t=>({
    value:t.id+'|'+t.version,label:t.title+' · '+ownerName(t.owner)+' · '+shortDate(t.due)
  })),'', '', '없음 · 기존 업무 유지'),true);
}
function currentQuote(q) {
  return !data.quotes.some(item=>item.previousId===q.id);
}
function quoteVersions(q) {
  const root=q.rootId||q.id;
  const series=data.quotes.filter(i=>(i.rootId||i.id)===root).sort((a,b)=>b.revision-a.revision);
  if (series.length<2) return '';
  const rows=series.filter(i=>i.id!==q.id).map(i=>'<div>'+recordLink('quote',i.id,
    'V'+i.revision+' · '+(i===series[0]?'최신':'이전 승인본')+' · '+krw(i.total))+'</div>').join('');
  return '<details class="quote-versions"><summary>버전 이력 '+series.length+'건</summary>'+rows+'</details>';
}
function editRevision(q) {
  const visit=data.fieldVisits.find(v=>v.quoteId===q.id);
  if (visit) packPriceEditor(visit);
  else quoteEditor(q);
}
function reviseDialog(q) {
  const fields=field('변경 요청자',input('requestedBy',q.customerContact,'required maxlength="100"'))+
    memo('변경 사유','changeReason');
  openDialog('변경 견적 작성 · V'+(q.revision+1),q.customerName,operationForm('quote-revision',
    '<p>기존 승인본을 보관하고 새 견적에 품목과 조건을 복사합니다. 변경본은 승인과 고객 수락을 다시 받아야 합니다.</p><div class="form-grid">'+fields+'</div>',
    '변경 견적 작성',`data-id="${q.id}" data-version="${q.version}"`));
  dialog.querySelector('[name=changeReason]').required=true;
}
function liveQuote(q) {
  if (!currentQuote(q)) return false;
  const deal=getRecord('deal',q.dealId);
  const v=data.fieldVisits.find(v=>v.dealId===q.dealId);
  return deal && !['수주','실주'].includes(deal.stage) && !q.acceptedOn &&
    (!v || (v.quoteId===q.id && v.disposition==='진행' && !packOrderFor(v.id)));
}
function acceptedWork(q) {
  if (!q.acceptedOn || !currentQuote(q)) return null;
  const v=data.fieldVisits.find(v=>v.quoteId===q.id);
  const deal=getRecord('deal',q.dealId);
  if (!deal || ['수주','실주'].includes(deal.stage) || v && v.disposition!=='진행') return null;
  const title=v?q.poReference?'초도 발주 등록':'발주서 수령 확인':q.winBasis==='계약 체결'?'계약 체결 및 수주':'수주 등록';
  return {kind:'quote',id:q.id,owner:deal.owner,title,status:'대기',state:'고객 수락',targetKind:'deal',targetId:deal.id,
    accountId:deal.accountId,due:q.poDue||shiftCalendarDate(q.acceptedOn,1),context:q.customerName+' · '+q.title};
}
function quoteWork(q) {
  if (q.acceptedOn) return acceptedWork(q);
  if (!liveQuote(q) || q.status==='승인 대기' || (q.status==='초안' && !q.previousId && !quoteLog(q,'반려').length)) return null;
  const approved=q.status==='승인';
  const rejected=quoteLog(q,'반려')[0];
  const event=approved ? quoteLog(q,'승인')[0] : rejected;
  const step=approved && deliveryStep(q);
  const label=approved ? step.title : q.previousId?'변경 견적 작성':'견적 수정 및 재승인 요청';
  return {kind:'quote',id:q.id,title:label,owner:step?.delivery?.replyOwner||q.dealOwner,due:(step?.date || event?.date || q.createdAt).slice(0,10),
    status:'대기',targetId:q.dealId,targetKind:'deal',accountId:getRecord('deal',q.dealId).accountId,
    state:approved?step.state:'수정 필요',context:[q.customerName,q.title,!approved && rejected?.note].filter(Boolean).join(' · ')};
}
function quoteFollowups() {
  const tasks=data.quotes.filter(q=>!(['초안','반려'].includes(q.status) && linkedRequest(q))).map(quoteWork).filter(Boolean);
  for(const order of packAllPurchases()) {
    if(data.packContacts.some(c=>c.orderId===order.id)) continue;
    const v=packVisitById(order.visitId);
    tasks.push({kind:'pack-purchase',id:order.id,title:'납품 일정 확인 · '+order.reference,due:order.deliveryOn,
      owner:v.owner,status:'대기',state:'납품 대기',context:customer(v.accountId)+' · '+v.purpose,
      targetKind:'deal',targetId:order.dealId||v.dealId,accountId:v.accountId});
  }
  return tasks;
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
  return {at,wait,late:minutes>=1440,retry:Boolean(q.previousId)||requests.length>1,actor:ownerName(last?.actor||q.dealOwner),
    reviewer:reviewerId(q)?ownerName(reviewerId(q)):'매니저 공동'};
}
function reviewQueue() {
  return data.quotes.filter(q=>q.status==='승인 대기' && liveQuote(q) && canReviewQuote(q))
    .sort((a,b)=>approvalInfo(a).at.localeCompare(approvalInfo(b).at));
}
function personalQuoteAlerts() {
  return quoteFollowups().filter(t=>t.owner===data.user.id);
}
function approvalPanel({summaryOnly=false,owner='',reviewsOnly=false}={}) {
  const pending=reviewQueue().filter(q=>!owner || q.dealOwner===owner);
  const followups=summaryOnly || reviewsOnly ? [] : byOwner(quoteFollowups(),owner);
  if (!hasTeamEdit() && !followups.length) return '';
  const followupTitle='견적·납품 후속 '+followups.length+'건 · 예정 포함';
  const stats=pending.map(approvalInfo);
  const scopedQuotes=new Set(data.quotes.filter(q=>!owner || q.dealOwner===owner).map(q=>q.id));
  const processed=data.quoteEvents.filter(e=>scopedQuotes.has(e.quoteId) && e.actor===data.user.id && ['승인','반려'].includes(e.action) && e.date.startsWith(day())).length;
  const rows=pending.map(q=>{
    const info=approvalInfo(q);
    return [badge(q.previousId?'고객 요청 변경 견적':info.retry?'재요청':'신규'),recordLink('quote',q.id,q.customerName)+'<small class="row-sub">'+escapeHtml(q.title)+'</small>',
      escapeHtml(info.actor),krw(q.total),shortDate(info.at),badge(info.wait+' 대기'),escapeHtml(info.reviewer),action('quote','검토','',q.id)];
  });
  const retries=stats.filter(s=>s.retry).length;
  return `<section class="panel quote-inbox"><div class="view-top"><h2>${hasTeamEdit()?'검토할 견적 '+rows.length+'건':followupTitle}</h2><a href="#quotes">견적·승인 열기</a></div>
    ${hasTeamEdit()?`<div class="quote-stats"><span>신규 <b>${rows.length-retries}</b></span><span>재요청 <b>${retries}</b></span><span>24시간 이상 <b>${stats.filter(s=>s.late).length}</b></span><span>오늘 내가 처리 <b>${processed}</b></span></div>`:''}
    ${rows.length && !summaryOnly ? table(['구분','고객사','요청자','금액','요청일','대기 시간','검토 담당','처리'],rows,'',['금액']):''}
    ${followups.length && hasTeamEdit()?'<h2>'+followupTitle+'</h2>':''}
    ${followups.map(t=>`<div class="quote-alert">${badge(t.state)} ${recordLink(t.kind,t.id,t.title)} ${escapeHtml(t.context)} · ${escapeHtml(ownerName(t.owner))} · ${titleDate(t.due)}</div>`).join('')}
  </section>`;
}

// Broadcast only an invalidation. Each tab reloads under its own identity.
let quoteSyncNeeded=false;
function syncQuoteChanges() {
  if (!quoteSyncNeeded || typeof currentRoute!=='function' || workspaceState!=='ready') return;
  const filter=main.querySelector(':is([data-filter],[data-month],[data-review-days],[data-workday-filter],[data-lifecycle-list-filter],[data-followup-search]):focus');
  if (workspaceLoads || dialog.open || changedForms(document).length || document.querySelector('[data-pending]') ||
      main.querySelector('dialog[open],.sales-followup-editor[open]') ||
      (!filter && main.querySelector('input:focus,textarea:focus,select:focus'))) return;
  quoteSyncNeeded=false;
  const route=currentRoute();
  void refreshWorkspace().then(ok=>{
    if (!ok) quoteSyncNeeded=true;
    if (!filter || currentRoute()!==route || document.activeElement!==document.body) return;
    const next=main.querySelector(filter.name?'[name="'+CSS.escape(filter.name)+'"]':'[data-followup-search]');
    next?.focus({preventScroll:true});
    if (next?.type==='search') next.setSelectionRange(filter.selectionStart,filter.selectionEnd);
  });
}
document.addEventListener('close',()=>setTimeout(syncQuoteChanges,100),true);
setInterval(syncQuoteChanges,2500);

function quoteHeading(q) {
  const info=approvalInfo(q);
  const pending=q.status==='승인 대기';
  const task=quoteWork(q);
  return `<section class="quote-focus"><div>${badge(pending && info.retry?'재승인 요청':q.status)} <strong>V${q.revision} · ${krw(q.total)}</strong> ${badge(currentQuote(q)?'최신':'이전 승인본')}</div>
    <p>${escapeHtml(q.customerName)} · 유효일 ${fullDate(q.validUntil)}</p>
    ${pending?`<small>${escapeHtml(info.actor)} 요청 · ${shortDate(info.at)} · ${info.wait} 대기 · 검토 ${escapeHtml(info.reviewer)}</small>`:''}
    <p class="quote-next">${escapeHtml(quoteNextStep(q).title)}</p>
    ${task?.due?`<small>${escapeHtml(ownerName(task.owner))} · ${fullDate(task.due)}${task.due<day()?' · 기한 경과':''}</small>`:''}</section>`;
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
function revisionComparison(q) {
  const old=data.quotes.find(i=>i.id===q.previousId);
  if(!old) return '';
  const rows=[];
  const line=i=>i?number.format(i.quantity)+(i.unit||'개')+' × '+krw(i.unitPrice):'없음';
  const remaining=[...q.items];
  for (const before of old.items) {
    const index=remaining.findIndex(i=>before.sampleId?i.sampleId===before.sampleId:before.catalogId?i.catalogId===before.catalogId:i.name===before.name);
    const after=index<0?null:remaining.splice(index,1)[0];
    if (line(before)!==line(after)) rows.push([escapeHtml(before.name),escapeHtml(line(before)),escapeHtml(line(after))]);
  }
  for(const i of remaining) rows.push([escapeHtml(i.name),'없음',escapeHtml(line(i))]);
  for(const [label,key] of [['견적 조건','note'],['유효일','validUntil'],['세율 (%)','taxRate'],['수신자','customerContact']])
    if(old[key]!==q[key]) rows.push([label,escapeHtml(old[key]||'없음'),escapeHtml(q[key]||'없음')]);
  rows.push(['총액',krw(old.total),krw(q.total)]);
  const actor=quoteLog(old,'승인')[0]?.actor;
  return `<section class="quote-feedback"><strong>고객 요청 변경 견적 · V${q.revision}</strong>
    <p>${escapeHtml(q.requestedBy||old.customerContact)} · ${escapeHtml(q.changeReason||'조건 재협의')}</p>
    <p>기존 승인자 · ${escapeHtml(actor?ownerName(actor):'미기록')} · ${recordLink('quote',old.id,'이전 승인본')}</p>
    ${table(['변경 항목','V'+old.revision,'V'+q.revision],rows)}
    <strong data-revision-delta>${deltaLabel(q.total-old.total)}</strong></section>`;
}
function deltaLabel(delta) {
  return delta===0?'금액 동일':(delta<0?'감소 ':'증가 ')+krw(Math.abs(delta));
}
function updateRevisionTotal(form,total) {
  const el=form.querySelector('[data-revision-delta]');
  if (!el) return;
  const q=data.quotes.find(i=>i.id===(form.dataset.quoteId||form.dataset.id));
  const items=[...form.querySelectorAll('[data-price-line],[data-quote-line]')].flatMap(row=>{
    const val=name=>row.querySelector('[name="'+name+'"]')?.value;
    const sampleId=row.dataset.sampleId;
    const unitPrice=Number(val('unitPrice'));
    if (sampleId) {
      if (!row.querySelector('[name=included]').checked) return [];
      const sample=data.fieldSamples.find(s=>s.id===sampleId);
      return [{sampleId,name:sample.spec.name,quantity:Number(val('boxes'))*Number(row.dataset.boxQty),unitPrice}];
    }
    const saved=q.items[row.dataset.savedIndex];
    return [{...saved,catalogId:saved?.catalogId||row.dataset.catalogId,name:val('itemName'),quantity:Number(val('quantity')),unitPrice}];
  });
  const {note,taxRate,validUntil}=form.elements;
  el.closest('.quote-feedback').outerHTML=revisionComparison({...q,items,total,note:note.value,
    taxRate:Number(taxRate.value),validUntil:validUntil.value});
}
function revisionEditor(q) {
  if (!q || (!q.previousId && !quoteLog(q,'반려').length)) return '';
  const managers=data.members.filter(m=>['manager','admin'].includes(m.role)).map(m=>({value:m.id,label:m.name}));
  return revisionComparison(q)+quoteFeedback(q)+field('검토 담당',select('reviewer',managers,reviewerId(q),'','매니저 공동 검토'))+requestOpinion(q);
}
function addResubmit(q) {
  if (!q || (!q.previousId && !quoteLog(q,'반려').length)) return;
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
    if(a.recordId===q.dealId || (visit && a.visitId===visit.id))
      notes.push({text:a.text,at:activityWhen(a),who:a.owner});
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
  const q=data.quotes.find(q=>visit?q.id===visit.quoteId:entry.targetKind==='deal' && q.dealId===entry.targetId && currentQuote(q));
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
    q.status==='승인 대기'?[q.previousId?'고객 요청 변경 견적':info.retry?'재요청':'신규',info.actor,info.wait+' 대기'].join(' · '):
    q.dealName!==quoteDisplayName(q)?q.dealName:'';
  return note?`<span class="row-sub">${escapeHtml(note)}</span>`:'';
}

function deliveryStep(q) {
  const delivery=successfulDeliveries().find(d=>d.quoteId===q.id);
  const reply=delivery && data.activities.find(a=>a.replyDeliveryId===delivery.id);
  if(q.validUntil<day()) return {title:'유효일 경과 · 변경 견적 검토',state:'재검토',date:q.validUntil,delivery};
  if(!delivery) return {title:q.previousId?'변경 견적 전달':'고객 견적 전달',state:'전달 필요'};
  if(reply?.replyResult) {
    const result=reply.replyResult;
    return {title:quoteReplyActions[result],state:result===missedReply?'회신 대기':result,
      date:reply.replyDue||activityWhen(reply),delivery,reply};
  }
  if(reply) return {title:'고객 회신 확인 · 수락 또는 재협의',state:'회신 접수',date:activityWhen(reply),delivery};
  return {title:'고객 회신 확인',state:'회신 대기',date:delivery.replyDue||shiftCalendarDate(delivery.updatedAt.slice(0,10),1),delivery};
}
function scheduleDelivery(q,mail=false) {
  const roster=data.members.filter(m=>m.id===q.dealOwner || hasTeamEdit() && ['admin','manager'].includes(m.role));
  const client=account(getRecord('deal',q.dealId).accountId);
  const emails=[...new Set([q.recipientEmail,client.email,...client.extraContacts.map(c=>c.email)].filter(Boolean))];
  return (mail?field('수신 이메일',select('sendTo',emails,q.recipientEmail,'required'),true):
    field('실제 전달 일시',input('occurredAt',now().slice(0,16),'type="datetime-local" required')))+
    field('회신 확인 담당자',select('replyOwner',roster.map(m=>({label:m.name,value:m.id})),q.dealOwner,'required'))+
    field('회신 예정일 선택',select('replyDays',[{value:'0',label:'당일'},...[1,3,7].map(n=>({value:String(n),label:n+'일 후'})),{value:'manual',label:'직접 지정'}],'1'))+
    field('회신 예정일',input('replyDue',shiftCalendarDate(day(),1),'type="date" required'))+
    field('전달 메모',input('deliveryNote','','maxlength="300"'),true);
}
document.addEventListener('change',event=>{
  const el=event.target,f=el.form;
  if (!f?.elements.replyDays) return;
  const {replyDue,replyDays,occurredAt}=f.elements;
  if (el===replyDue) replyDays.value='manual';
  if ((el===replyDays || el===occurredAt) && replyDays.value!=='manual')
    replyDue.value=shiftCalendarDate(occurredAt?.value.slice(0,10)||day(),Number(replyDays.value));
});
function handDelivery(id) {
  const q=data.quotes.find(q=>q.id===id);
  const last=successfulDeliveries().find(d=>d.quoteId===id);
  const fields=field('전달 방법',select('channel',['전화','카카오톡','방문','외부 메일','기타'],'','required','방법 선택'))+
    field('수신 담당자',input('recipient',q.customerContact,'required maxlength="250" placeholder="추가 수신자는 쉼표로 구분"'))+
    input('redeliverOf',last?.id||'','type="hidden"')+scheduleDelivery(q);
  openDialog('고객 전달 기록',q.title,operationForm('quote-transition',
    quoteHeading(q)+'<p>이미 전달한 내용을 기록합니다. 메시지는 발송되지 않습니다.</p><div class="form-grid">'+fields+'</div>',
    '전달 완료 기록',`data-id="${q.id}" data-step="deliver" data-version="${q.version}"`));
}
function deliveryActions(q,v) {
  if(!liveQuote(q)) return '';
  const {state,delivery}=deliveryStep(q);
  if(state==='전달 필요') return action('hand-delivery','외부 전달 기록','primary',q.id);
  const change=action('quote-revise','변경 견적 작성','',q.id);
  if (state==='재검토') return change+(delivery && delivery.updatedAt.slice(0,10)<=q.validUntil?
    action('quick-reply','기한 내 회신 기록','',[(v?'visit':'deal'),v?.id||q.dealId,delivery.id].join('|')):'');
  return delivery?action('quick-reply','고객 회신 기록','primary',[(v?'visit':'deal'),v?.id||q.dealId,delivery.id].join('|')):change;
}

function quoteReplyEditor(q,delivery) {
  const channel=delivery.status==='manual'?({'전화':'전화 상담','방문':'현장 방문','카카오톡':'카카오톡','외부 메일':'이메일','기타':'기타'}[delivery.deliveryChannel]||'전화 상담'):'이메일';
  const fields=field('고객 회신 결과',select('replyResult',Object.keys(quoteReplyActions),'','required','결과 선택'),true)+
    field('연락 방법',select('channel',['전화 상담','현장 방문','카카오톡','이메일','미팅','기타'],channel))+
    field('실제 활동 시각',input('occurredAt',now().slice(0,16),'type="datetime-local" required'))+
    memo('상담 내용','note','');
  openDialog('고객 회신 기록',q.customerName+' · '+q.title,operationForm('quote-reply',
    quoteHeading(q)+input('deliveryId',delivery.id,'type="hidden"')+'<div class="form-grid">'+fields+'</div>'+
    '<div data-reply-options></div><p class="quote-next" aria-live="polite"></p>',
    '회신 저장',`data-id="${q.id}" data-version="${q.version}"`));
  const form=dialog.querySelector('form');
  form.elements.note.required=true;
  const result=form.elements.replyResult;
  const save=form.querySelector('[type=submit]');
  const visit=data.fieldVisits.find(v=>v.quoteId===q.id);
  const order=document.createElement('button');
  order.type='submit';
  order.className='button primary';
  order.textContent='수락 및 발주 등록';
  order.dataset.placeOrder='';
  order.hidden=true;
  save.after(order);
  result.onchange=()=>{
    order.hidden=true;
    const next=quoteReplyActions[result.value];
    const schedule=next && next!=='변경 견적 작성' && result.value!=='견적 수락';
    const options=form.querySelector('[data-reply-options]');
    options.innerHTML=(next==='변경 견적 작성'?field('변경 요청자',input('requestedBy',q.customerContact,'required maxlength="100"')):'')+
      (result.value==='구매 거절'?field('처리 방법',select('refusal',['재협의',stageOption('실주')],'재협의')):'')+
      (schedule?field(next+' 예정일',input('replyDue',shiftCalendarDate(day(),1),'type="date" required')):'');
    const hint=form.querySelector('[aria-live=polite]');
    hint.textContent=next?'다음 업무 · '+next:'';
    if(form.elements.refusal) form.elements.refusal.onchange=()=>{
      const lost=form.elements.refusal.value==='실주';
      form.elements.replyDue.disabled=lost;
      form.elements.replyDue.closest('label').hidden=lost;
      hint.textContent=lost ? (visit ? '‘거래 무산’으로 처리하면 연결된 상담도 종료됩니다.' : '‘거래 무산’으로 종료합니다.') : '다음 업무 · 재협의';
    };
    save.textContent=next==='변경 견적 작성'?'저장 후 변경 견적 작성':'회신 저장';
    if (result.value!=='견적 수락') return;
    save.textContent='수락만 저장';
    const accepted=field('고객 수락일',input('acceptedOn',form.elements.occurredAt.value.slice(0,10),'type="date" required'));
    const proof=field('발주서·수락 증빙 (선택, 최대 5 MB)','<input type="file" name="evidenceFile" accept=".pdf,.png,.jpg,.jpeg,.txt,.xlsx,.docx,.eml">',true);
    options.innerHTML='<div class="form-grid">'+accepted+(visit?
      field('발주서 수령 여부',select('receipt',['미수령','수령'],'미수령'))+
      field('발주 확인일',input('poDue',shiftCalendarDate(day(),1),'type="date" required'))+
      field('발주번호',input('reference','','maxlength="250" required'))+
      field('납품 요청일',input('deliveryOn','','type="date" required')):field('수주 기준',select('winBasis',[{value:'구매 확정',label:'일반 상품 · 구매 확정'},{value:'계약 체결',label:'프로젝트 · 계약 체결'}],'구매 확정')))+proof+'</div>'+
      quoteItemsTable(q)+'<strong>승인 견적 합계 '+krw(q.total)+'</strong>';
    form.elements.occurredAt.onchange=()=>{
      if(form.elements.acceptedOn) form.elements.acceptedOn.value=form.elements.occurredAt.value.slice(0,10);
    };
    if (!visit) {
      const basis=form.elements.winBasis;
      basis.onchange=()=>{
        hint.textContent='다음 업무 · '+basis.value+' 시 수주 '+krw(q.total)+' · 예상 대비 '+deltaLabel(q.total-Math.round(getRecord('deal',q.dealId).amount*10000));
      };
      basis.onchange();
    }
    if (visit) {
      const receipt=form.elements.receipt;
      receipt.onchange=()=>{
        const received=receipt.value==='수령';
        order.hidden=!received;
        for(const el of [form.elements.reference,form.elements.deliveryOn]) el.disabled=el.parentElement.hidden=!received;
        form.elements.poDue.value=received?day():shiftCalendarDate(day(),1);
        hint.textContent=received?'동시 등록 시 위 품목과 수량 그대로 발주가 확정되고 수주됩니다. 수량을 바꾸려면 수락만 저장 후 초도 발주에서 비교하세요.':'다음 업무 · 발주서 수령 확인';
      };
      receipt.onchange();
    }
  };
}

function completedQuoteWork() {
  const tasks=[];
  const add=(q,title,at,owner=q.dealOwner,kind='quote',id=q.id)=>tasks.push({
    kind,id,owner,title,status:'완료',completedAt:at,due:at.slice(0,10),state:'완료',context:q.customerName+' · '+q.title,
    targetKind:'deal',targetId:q.dealId,accountId:getRecord('deal',q.dealId).accountId
  });
  const byQuote=Map.groupBy(successfulDeliveries(),d=>d.quoteId);
  for (const q of data.quotes) {
    const deliveries=byQuote.get(q.id)||[];
    for (const d of deliveries) {
      add(q,q.previousId?'변경 견적 전달':'고객 견적 전달',d.updatedAt,d.actor);
      for(const a of data.activities.filter(a=>a.replyDeliveryId===d.id && a.replyResult!==missedReply))
        add(q,'고객 회신 확인 · '+(a.replyResult||'회신 접수'),activityWhen(a),a.owner);
    }
    const win=quoteLog(q,'구매 확정')[0]||quoteLog(q,'계약 체결')[0];
    if(win) add(q,win.action+' · 수주 등록',win.date,win.actor);
    if (q.previousId && quoteLog(q,'승인 요청').length) add(q,'변경 견적 작성',quoteLog(q,'승인 요청').at(-1).date);
    const order=data.fieldOrders.find(o=>o.quoteId===q.id);
    if (q.poReference || order) add(q,'발주서 수령 확인',quoteLog(q,'발주서 수령')[0]?.date||q.acceptedOn||order.orderedOn);
    if (order) add(q,'초도 발주 등록',order.orderedOn,order.owner);
  }
  for(const o of packAllPurchases()) {
    const c=data.packContacts.find(c=>c.orderId===o.id);
    if(!c) continue;
    const q=data.quotes.find(q=>q.id===packVisitById(o.visitId).quoteId);
    if(q) add({...q,dealId:o.dealId||q.dealId},'납품 일정 확인 · '+o.reference,c.occurredOn,c.actor,'pack-purchase',o.id);
  }
  return tasks;
}
