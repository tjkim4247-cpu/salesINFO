'use strict';

function packOrderNextStep(order) {
  const delivery = data.packContacts.find(contact => contact.orderId === order.id);
  const visit = packVisitById(order.visitId);
  const context = { owner: visit.owner, dealId: order.dealId || visit.dealId };
  if (!delivery) return { ...context, title: '납품 완료 확인 및 기록', due: order.deliveryOn,
    command: canEdit(visit) ? 'pack-delivery-confirm' : '', id: order.id };
  const usage=data.followups.find(t=>t.targetId===context.dealId && (t.processRef==='usage|'+order.id || !t.processRef && t.title==='고객 사용 결과 확인') && t.status==='대기');
  if(usage) return {...context,title:usage.title,due:usage.due,command:'followup',id:usage.id};
  if (visit.disposition !== '진행') return { ...context, title: visit.disposition === '종료' ? '상담 종료' : '재연락 보류' };
  if (packPurchases(visit).at(-1)?.id !== order.id) return { ...context, title: '후속 발주 등록 완료' };
  if (quickScheduledVisit(visit,true) && visit.reorderDue===visit.due) {
    return { ...context, title:visit.nextAction, due:visit.due, command:canEdit(visit)?'pack-contact':'', id:visit.id };
  }
  const latestContact = data.packContacts.filter(contact => contact.visitId === visit.id && (contact.nextAction || contact.orderId)).at(-1);
  const title = latestContact?.id !== delivery.id && latestContact?.nextAction
    ? latestContact.nextAction : delivery.nextAction || '재주문 일정 확인';
  return { ...context, title, due: visit.reorderDue || delivery.due, command: canEdit(visit) ? 'pack-contact' : '', id: visit.id };
}

function packOrdersPage() {
  const orders = packAllPurchases().reverse().sort((a, b) => b.orderedOn.localeCompare(a.orderedOn));
  const waiting = data.fieldVisits.filter(v=>packStage(v)===packAcceptanceStage);
  const rows = orders.map(order => {
    const visit = packVisitById(order.visitId);
    const next = packOrderNextStep(order);
    const delivered = data.packContacts.some(item => item.orderId === order.id);
    return [badge(delivered ? '납품 완료' : '납품 대기'), order.orderedOn, recordLink('pack-visit', visit.id, `${customer(visit.accountId)} · ${visit.purpose}`),
      badge(order.quoteId ? '초도 발주' : '재주문'), order.items.map(item => `${escapeHtml(item.name)} ${number.format(item.quantity)}개`).join('<br>'),
      krw(order.total), order.deliveryOn, nextStepCell(next, 'order', order.id, next.due !== order.deliveryOn), recordLink('pack-purchase', order.id, order.reference)];
  });
  return heading(routes['pack-orders'], '고객이 확정한 주문 수량과 납품 일정을 확인하고, 직전 발주 조건으로 재주문을 기록하세요.',
    '<a class="button" href="#quotes">견적·승인 열기</a>') +
    (waiting.length ? `<section class="panel operation-body"><h3>${packAcceptanceStage} · ${waiting.length}건</h3>${packVisitList(waiting)}</section>` : '') +
    `<section class="panel operation-body"><h3>확정 발주 ${rows.length}건</h3>${table(['상태', '발주일', '고객사·상담', '구분', '품목·수량', '발주액', '납품 요청일', '다음 업무', '발주 근거·상세'], rows,
      '승인된 용기 견적에서 초도 발주를 등록하면 이 목록에 표시됩니다.', ['발주액'])}</section>${packCycleTable()}`;
}

function packDemandFields(v={}) {
  const listId = 'interest-models-' + crypto.randomUUID();
  const suggestions = packModelOptions().map(item=>`<option value="${escapeHtml(item.label)}"></option>`).join('');
  return field('관심 모델·파트',input('modelInterest',v.modelInterest,`list="${listId}" maxlength="140" placeholder="품목명·코드 검색 또는 직접 입력"`)+
    `<datalist id="${listId}">${suggestions}</datalist>`)+
    field('예상 월 사용량 (개)',input('monthlyQty',v.monthlyQty,'type="number" min="1" max="1000000000" placeholder="미정"'))+
    field('희망 공급 시작일',input('launchOn',v.launchOn,'type="date"'));
}

function packPipeline(owner){
 const leads=byOwner(data.leads,owner).filter(l=>!l.dealId&&!data.fieldVisits.some(v=>v.leadId===l.id));
 const visits=byOwner(data.fieldVisits,owner);
 const groups=[['방문 상담',['방문 상담']],['샘플 선정·준비',samplePlanStages],['샘플 전달·평가',['샘플 협의','회신 대기']],['맞춤 개발',['맞춤 개발']],['채택·견적',['채택 후 미발주','견적 협의']],[packAcceptanceStage,[packAcceptanceStage]],['발주·재주문',['초도 발주','재주문']],['보류·종료',['보류','종료']]];
 const lanes=groups.map(([title,states])=>{
 const rows=visits.filter(v=>states.includes(packStage(v)));
 return `<details class="panel operation-body"><summary>${title} · ${rows.length}건</summary>${packVisitList(rows)}</details>`;
 });
 return `<section class="pack-pipeline"><details class="panel operation-body"><summary>상담 전 리드 · ${leads.length}건</summary>${leads.map(l=>`<p>${recordLink('lead',l.id,l.company+' · '+l.name)}</p>`).join('')||'<p>접수된 리드가 없습니다.</p>'}</details>${lanes.join('')}</section>`;
}

function packLeadDue(l){
 const visit=data.fieldVisits.find(v=>v.leadId===l.id);
 if(!visit) return l.dealId?'':l.followUp;
 if(visit.disposition==='종료') return '';
 return packOrderFor(visit.id)?visit.reorderDue:visitContactDue(visit);
}

function packDesignPending(visit) {
  return ['요청','시안 등록','시제품 평가','보완 요청'].includes(packDesignFor(visit).at(-1)?.stage);
}

function packQuoteStart() {
 const candidates=data.fieldVisits.filter(v=>canEdit(v)&&v.disposition==='진행'&&!packDesignPending(v)&&
 (!v.quoteId||['초안','반려'].includes(data.quotes.find(q=>q.id===v.quoteId)?.status))&&packSamplesFor(v.id).some(s=>s.status==='채택'));
 openDialog('채택 조합 견적 작성','고객사와 상담을 선택하세요.',candidates.length?candidates.map(v=>`<p>${action('pack-quote',escapeHtml(customer(v.accountId)+' · '+v.purpose),'',v.id)}</p>`).join(''):'<p>채택한 파트가 있는 상담이 없습니다. 방문·샘플 영업에서 고객 평가를 먼저 기록하세요.</p><a class="button" href="#field-sales">방문·샘플 영업</a>');
}

function packLeadStatus(l) {
 const v=data.fieldVisits.find(v=>v.leadId===l.id);
 if (v?.disposition==='진행' && pendingSamplePlan(v)) return samplePlanStage(v.samplePlan);
 return l.dealId ? l.status : v ? '상담 '+v.disposition : l.status;
}

function packLeadEditor(id) {
 const l=data.leads.find(row=>row.id===id);
 const fields=field('상담 용도',input('purpose',l.application || l.modelInterest?.slice(0,80),'required maxlength="80"'))+
 field('상담일',input('visitedOn',day(),'type="date" required'))+field('상담 경로',select('channel',['전화 상담','현장 방문','웹 신청'],l.source==='현장 방문'?'현장 방문':'전화 상담'))+
 field('연락처',input('contactPhone',l.phone,'type="tel" maxlength="60"'))+packDemandFields(l)+memo('고객 요구', 'needs', l.note)+
 field('다음 행동',input('nextAction','후보 용기 샘플 전달','required maxlength="140"'))+field('다음 연락일',input('due',l.followUp||day(),'type="date" required'));
 openDialog('리드에서 용기 상담 시작',l.company+' · '+l.name,packForm('lead-visit',l,`<div class="form-grid">${fields}</div>`,'상담 저장 및 첫 연락 완료'));
}

function packDesignFor(v) { return data.packDesignEvents.filter(e=>e.visitId===v.id); }

function packPurchases(v) { return [packOrderFor(v.id),...data.packReorders.filter(o=>o.visitId===v.id)].filter(Boolean); }

function packAllPurchases() { return [...data.fieldOrders,...data.packReorders]; }

function packPurchaseTools(visit, order, delivery) {
  const confirm = delivery ? badge('납품 확인') : canEdit(visit) ? action('pack-delivery-confirm', '납품 완료 기록', '', order.id) : '';
  const tickets = data.tickets.filter(ticket => ticket.fieldOrderId === order.id);
  return `<div class="pack-tools">${confirm}${action('pack-ticket', '납품·품질 문의 접수', '', order.id)}
    ${tickets.map(ticket => recordLink('ticket', ticket.id, ticket.title)).join('')}</div>`;
}

function showPackPurchase(id) {
  const order = packAllPurchases().find(item => item.id === id);
  if (!order) return;
  const visit = packVisitById(order.visitId);
  if (!visit) return;
  const delivery = data.packContacts.find(contact => contact.orderId === id);
  const latest = packPurchases(visit).at(-1);
  const dealId = order.dealId || visit.dealId;
  const priorId = order.quoteId ? '' : order.priorId || packOrderFor(visit.id)?.id;
  const source = order.quoteId ? recordLink('quote', order.quoteId, '승인 견적 보기')
    : priorId ? recordLink('pack-purchase', priorId, '이전 발주 보기') : '';
  let reorder = '';
  if (latest.id !== id) reorder = recordLink('pack-purchase', latest.id, '최근 발주 보기');
  else if (canEdit(visit) && visit.disposition === '진행') reorder = action('pack-reorder', '직전 발주로 재주문', 'primary', visit.id);
  const details = [...(order.quoteId ? [['고객 수락일', data.quotes.find(q=>q.id===order.quoteId)?.acceptedOn || '미기록']] : []), ['발주 접수일', order.orderedOn], ['납품 요청일', order.deliveryOn], ['발주 근거', order.reference],
    ['실제 납품일', delivery?.occurredOn || '납품 미확인'], ['다음 업무', packOrderNextStep(order).title]];
  if (order.varianceType) {
    const q=data.quotes.find(q=>q.id===order.quoteId);
    details.push(['발주 차이',order.varianceType+' · '+order.varianceNote],['승인 금액 대비',krw(order.total-q.total)]);
  }
  if (delivery) details.push(['수령 확인 근거', delivery.note]);
  openDialog(order.quoteId ? '초도 발주 상세' : '재주문 상세', `${customer(visit.accountId)} · ${visit.purpose}`,
    `${id===latest.id ? packFlowHeader(visit) : ''}<div class="pack-tools">${badge(delivery ? '납품 완료' : '납품 대기')}${source}${recordLink('pack-visit', visit.id, '상담·샘플 이력')}${dealId ? recordLink('deal', dealId, '수주 거래 보기') : ''}</div>
    ${facts(details)}${attachmentPanel(order.quoteId?'order':'reorder',id,'발주서·납품 증빙',canEdit(visit))}<section class="section-stack"><h3 class="subhead">실제 발주 품목</h3>${quoteItemsTable(order)}
    ${facts([['공급가액', krw(order.net)], ['부가세', krw(order.tax)], ['발주 총액', krw(order.total)]])}</section>
    ${packPurchaseTools(visit, order, delivery)}${reorder}`);
}

function packCycles() {
 const rows=new Map();
 for(const o of packAllPurchases()) {
  const visit=packVisitById(o.visitId);
  for(const item of o.items) {
    const key=visit.accountId+'/'+item.catalogId;
    if (!rows.has(key)) rows.set(key,{accountId:visit.accountId,item,dates:new Set(),last:'',visit});
    const r=rows.get(key);
    r.dates.add(o.orderedOn);
    if(o.orderedOn>=r.last) Object.assign(r,{last:o.orderedOn,visit,item});
  }
 }
 return [...rows.values()].map(r=>{
  const dates=[...r.dates].sort();
  const interval=dates.length<2 ? 0 : Math.round((Date.parse(r.last)-Date.parse(dates[0]))/86400000/(dates.length-1));
  return {...r,interval,due:interval ? shiftCalendarDate(r.last,interval) : ''};
 });
}

function packEditVisit(v) {
 const owner=ownerField(v.owner);
 const fields=owner+field('상담 용도',input('purpose',v.purpose,'maxlength="80" required'))+field('고객 담당자',input('contact',v.contact,'maxlength="65" required'))+
 field('연락처',input('contactPhone',v.contactPhone,'type="tel" maxlength="60"'))+packDemandFields(v)+memo('고객 요구', 'needs',v.needs)+
 field('다음 행동',input('nextAction',v.nextAction,quickActionAttrs(v)))+field('다음 연락일',input('due',v.due,`type="date" ${v.disposition==='보류'||quickScheduledVisit(v,true)?'required':''}`));
 openDialog('상담 정보 수정',customer(v.accountId),packForm('visit-edit',v,`<div class="form-grid">${fields}</div>`,'상담 저장'));
}

function packDesignEditor(v) {
 const prev=packDesignFor(v).at(-1);
 const steps={'요청':['시안 등록','중단'],'시안 등록':['시제품 평가','보완 요청','중단'],'시제품 평가':['고객 확정','보완 요청','중단'],'보완 요청':['시안 등록','중단'],'고객 확정':['금형 진행','양산 준비'],'금형 진행':['양산 준비'],'양산 준비':[]};
 const fresh=!prev || prev.stage==='중단';
 const stages=fresh?['요청']:steps[prev.stage];
 const samples=packSamplesFor(v.id).filter(s=>s.deliveredOn);
 const fields=(fresh?field('개발명',input('title',v.purpose,'maxlength="80" required')):'')+
 field('단계',select('stage',stages,stages[0],'required'))+
 field('개발 담당자',select('assignee',owners(),prev?.assignee||v.owner,'required','담당자 선택'))+
 field('다음 확인일',input('due',prev?.due||shiftCalendarDate(day(),7),'type="date"'))+
 (stages.includes('시제품 평가')?field('평가할 시제품',select('sampleId',samples.map(s=>({value:s.id,label:s.bundle+' · '+s.spec.name+' · '+s.deliveredOn})),'','','전달한 파트 선택')):'')+
 field('도면 번호·버전 또는 고객 확정 근거',input('documentRef','','maxlength="250" placeholder="예: 도면 A-02 또는 고객 확인 메일 번호"'),true)+
 field('요구 사양·변경점·고객 의견','<textarea name="spec" maxlength="1000" required></textarea>',true);
 openDialog('맞춤 용기 개발',prev?.title||v.purpose,packForm('design',v,`<div class="form-grid">${fields}</div>`,'개발 이력 저장'));
}

function packContactEditor(visit, due = '') {
  const next = due && packPurchases(visit).length ? '다음 발주 수량과 납품 일정 확인'
    : visitSchedule(visit)?.status==='완료' ? '' : visit.nextAction;
  openDialog(visit.disposition==='진행' ? '재방문·통화 기록' : '영업 활동 기록', visit.purpose, packForm('contact', visit, `<div class="form-grid">
    ${field('접촉 경로', select('channel', ['현장 방문', '전화 상담', '이메일']))}
    ${field('접촉일', input('occurredOn', day(), 'type="date" required'))}
    ${field('상담 내용', '<textarea name="note" maxlength="1000" required></textarea>', true)}
    ${field('다음 행동', input('nextAction', next, quickActionAttrs(visit)))}
    ${field('다음 연락일', input('due', due ? (due >= day() ? due : day()) : visitContactDue(visit), 'type="date" required'))}
    </div>`, '상담 이력 저장'));
}

function packReorderEditor(v) {
 const prior=packPurchases(v).at(-1);
 const tax=prior.taxRate??data.quotes.find(q=>q.id===prior.quoteId).taxRate;
 const fields=field('발주일',input('orderedOn',day(),'type="date" required'))+
 field('납품 요청일',input('deliveryOn','','type="date" required'))+field('발주 근거',input('reference','','maxlength="250" required'),true)+
 field('다음 재주문 연락일',input('reorderDue','','type="date"'));
 const rows=prior.items.map(i=>`<fieldset class="pack-line" data-price-line data-box-qty="${i.boxQty}" data-sample-id="${escapeHtml(i.sampleId)}">
 <legend><label><input type="checkbox" name="included" checked> ${escapeHtml(i.bundle)} · ${escapeHtml(i.name)}</label></legend>
 <small>${escapeHtml(i.code)} · 박스당 ${i.boxQty}개</small>${field('박스 수',input('boxes',i.quantity/i.boxQty,'type="number" required min="1" max="1000000"'))}
 ${field('낱개 단가 (원)',input('unitPrice',i.unitPrice,'type="number" readonly'))}<output data-pack-subtotal></output></fieldset>`).join('');
 openDialog('직전 발주로 재주문',prior.orderedOn+' · '+prior.reference,packForm('reorder',v,`${input('priorId',prior.id,'type="hidden"')}<div class="form-grid">${fields}</div>${rows}<output class="pack-total" data-pack-total></output>`,'재주문 확정',`data-tax="${tax}"`));
 packMath(dialog.querySelector('form'));
}

function packVisitExtras(v) {
 const contacts=data.packContacts.filter(c=>c.visitId===v.id);
 const events=packDesignFor(v), last=events.at(-1), orders=packPurchases(v), editable=canEdit(v), active=v.disposition==='진행';
 const quote=data.quotes.find(q=>q.id===v.quoteId);
 const designAllowed=(editable||last?.assignee===data.user.id) && active && last?.stage!=='양산 준비' &&
 ((!quote||['초안','반려'].includes(quote.status))||['고객 확정','금형 진행'].includes(last?.stage));
 const designs=events.map(e=>`<article class="pack-sample"><header><strong>${escapeHtml(e.title)} · ${e.revision}차</strong>${badge(e.stage)}</header><p>${escapeHtml(e.spec)}</p>
 <small>${escapeHtml([e.documentRef, data.fieldSamples.find(s=>s.id===e.sampleId)?.spec.name,ownerName(e.assignee), e.due && '확인 '+e.due].filter(Boolean).join(' · '))}</small>${attachmentPanel('design',e.id,'개발 시안·도면',editable||e.assignee===data.user.id)}</article>`).join('');
 return `<div class="pack-tools">${v.leadId?recordLink('lead',v.leadId,'접수 리드'):''}${editable?action('pack-visit-edit','상담 정보 수정','',v.id):''}${editable&&!orders.length?action('pack-disposition','상담 상태 변경','',v.id):''}</div>
 ${facts([['관심 모델·파트',v.modelInterest],['예상 월 사용량',v.monthlyQty?number.format(v.monthlyQty)+'개':'미정'],['희망 공급 시작일',v.launchOn||'미정'],...(v.dispositionNote?[['상태 변경 사유',v.dispositionNote]]:[])])}
 ${contacts.length?`<section class="section-stack"><h3 class="subhead">후속 상담·납품 이력 · ${contacts.length}건</h3>
 ${contacts.slice().reverse().map((c,i)=>`<details class="contact-row" ${i?'':'open'}><summary><span class="contact-type">${escapeHtml(c.channel)}</span><strong>${escapeHtml(c.note.slice(0,50))}</strong><time>${titleDate(c.occurredOn)}</time></summary><div class="contact-body"><p>${escapeHtml(c.note)}</p><small>${escapeHtml([ownerName(c.actor),stageLabel(c.nextAction),c.due].filter(Boolean).join(' · '))}</small></div></details>`).join('')}</section>`:''}
 ${(events.length||designAllowed)?`<section class="section-stack"><h3>맞춤 용기 개발</h3>${designs}${designAllowed?action('pack-design',events.length?'개발 단계 기록':'맞춤 개발 요청','',v.id):''}</section>`:''}
 ${orders.length?`<section class="section-stack"><h3>재주문 · ${orders.length-1}건</h3>
 ${orders.map((o,i)=>`<article class="pack-sample"><header><strong>${badge(i ? '재주문' : '초도 발주')}${i ? ' '+i+'차' : ''} · ${o.orderedOn}</strong>${krw(o.total)}</header>
 <p>${recordLink('pack-purchase',o.id,o.reference)} · 납품 요청 ${o.deliveryOn}</p>${i?quoteItemsTable(o):''}
 ${packPurchaseTools(v,o,contacts.find(c=>c.orderId===o.id))}</article>`).join('')}
 <p>다음 재주문 연락일 · ${v.reorderDue||'품목별 구매 주기 기준'}</p>${editable?action('pack-reorder','직전 발주로 재주문','primary',v.id)+action('pack-cadence','재연락일 설정','',v.id):''}</section>`:''}`;
}

function packExtraAction(cmd,id) {
 if(cmd==='pack-monthly-records') {
  showPackMonthlyRecords(id);
  return true;
 }
 const v=packVisitById(id);
 switch(cmd) {
 case 'pack-visit-edit':packEditVisit(v);break;
 case 'pack-lead-visit':packLeadEditor(id);break;
 case 'pack-design':packDesignEditor(v);break;
 case 'pack-purchase':showPackPurchase(id);break;
 case 'pack-reorder':packReorderEditor(v);break;
 case 'pack-quote-start': packQuoteStart();break;
 case 'pack-ticket-start':{
 const rows=packAllPurchases().slice().reverse().sort((a,b)=>b.orderedOn.localeCompare(a.orderedOn));
 openDialog('납품·품질 문의 접수','문의가 발생한 발주를 선택하세요.',rows.map(o=>`<p>${action('pack-ticket',escapeHtml(customer(packVisitById(o.visitId).accountId)+' · '+o.orderedOn+' · '+o.reference),'',o.id)}</p>`).join('')||'<p>확정된 발주가 없습니다.</p>');break;
 }
 case 'pack-contact':packContactEditor(v);break;
 case 'pack-delivery-confirm':{
 const o=packAllPurchases().find(o=>o.id===id);
 const visit=packVisitById(o.visitId);
 const usage=data.followups.find(t=>t.status==='대기' && t.targetKind==='deal' && t.targetId===(o.dealId||visit.dealId)
   && t.owner===visit.owner && t.title.replaceAll(' ','')==='고객사용결과확인' && !t.processRef && t.due>=day());
 const hint=usage ? '<p class="panel-caption">기존 고객 사용 결과 확인 업무가 있습니다. '+shortDate(usage.due)+'로 저장하면 기존 업무에 연결됩니다.</p>' : '';
 openDialog('납품 완료 기록',o.reference,packForm('delivery-confirm',visit,hint+input('orderId',o.id,'type="hidden"')+field('실제 납품일',input('occurredOn',day(),'type="date" required'))+field('사용 결과 확인일',input('useDue',usage?.due || shiftCalendarDate(day(),7),'type="date" required'))+field('수령 확인 근거',input('note','','maxlength="1000" required')),'납품 확인'));break;
 }
 case 'pack-ticket':newTicket(packAllPurchases().find(o=>o.id===id));break;
 case 'pack-disposition':
 openDialog('상담 상태 변경',v.purpose,packForm('disposition',v,`<div class="form-grid">${field('상담 상태',select('disposition',['진행','보류','종료'],v.disposition))}
 ${field('다음 연락일 (보류 시 필수)',input('due',v.due,'type="date"'))}${field('변경 사유',input('dispositionNote','','maxlength="500" required'),true)}</div>`,'상태 저장'));break;
 case 'pack-cadence':
 openDialog('재주문 연락일',v.purpose,packForm('cadence',v,field('다음 연락일',input('reorderDue',v.reorderDue,'type="date"')),'저장'));break;
 default:return false;
 }
 return true;
}

function packExtraWork() {
 const result=[];
 const task=(v,title,due,owner=v.owner)=>result.push({kind:'pack-visit',id:v.id,title,due,owner,context:customer(v.accountId)+' · '+v.purpose});
 for(const v of data.fieldVisits) {
  if(v.disposition==='보류') {if(!quickScheduledVisit(v)) task(v,'보류 상담 재확인',v.due);continue;}
  if(v.disposition==='종료') continue;
  const e=packDesignFor(v).at(-1);
  if(e && !['양산 준비','중단'].includes(e.stage)) task(v,'맞춤 개발 · '+e.title+' · '+e.stage,e.due,e.assignee);
  if(v.reorderDue && !(quickScheduledVisit(v) && v.reorderDue===v.due)) task(v,'재주문 연락',v.reorderDue);
 }
 for(const c of packCycles()) if(c.due && !c.visit.reorderDue) task(c.visit,'재주문 예상 · '+c.item.name,c.due);
 return result;
}

function packCycleTable(accountId) {
 const cycles=packCycles().filter(c=>!accountId||c.accountId===accountId);
 if(!cycles.length)return '';
 return `<section class="panel operation-body"><h3>품목별 재주문 주기</h3>${table(['고객사·품목','최근 발주일','평균 간격','다음 연락일'],cycles.map(c=>[recordLink('pack-visit',c.visit.id,customer(c.accountId)+' · '+c.item.name),c.last,c.interval?c.interval+'일':'발주일 2회부터 계산',c.visit.reorderDue||c.due||'미정']))}</section>`;
}

function packMonthlyOrderOwner(order) {
  const dealId = order.dealId || packVisitById(order.visitId)?.dealId;
  return data.deals.find(deal => deal.id === dealId)?.owner;
}

function packMonthlyRecords(month, owner) {
  const visits = byOwner(data.fieldVisits, owner).filter(visit => visit.visitedOn.startsWith(month));
  const inPeriod = order => order.orderedOn.startsWith(month) && (!owner || packMonthlyOrderOwner(order) === owner);
  return {
    stages: [
      { key: 'visits', label: '전체 상담', rows: visits },
      { key: 'adopted', label: '샘플 채택', rows: visits.filter(visit => packSamplesFor(visit.id).some(sample => sample.status === '채택')) },
      { key: 'converted', label: '초도 발주', rows: visits.filter(visit => packOrderFor(visit.id)) },
    ],
    orders: [
      { key: 'first', label: '초도 발주', rows: data.fieldOrders.filter(inPeriod) },
      { key: 'repeat', label: '재주문', rows: data.packReorders.filter(inPeriod) },
    ],
  };
}

function packMonthlyLabel(month) {
  const [year, monthNumber] = month.split('-');
  return `${year}년 ${Number(monthNumber)}월`;
}

function packMonthlyAmount(orders) {
  return krw(orders.reduce((sum, order) => sum + order.total, 0));
}

function packMetrics(month, owner = '') {
  const { stages, orders } = packMonthlyRecords(month, owner);
  const countButton = ({ key, label, rows }, basis) => `<button type="button" class="row-link pack-monthly-count"
    data-action="pack-monthly-records" data-id="${escapeHtml(`${key}|${month}|${owner}`)}" aria-haspopup="dialog"
    aria-label="${basis} ${label} ${number.format(rows.length)}건 상세 목록">${number.format(rows.length)}<small>건</small></button>`;
  return `<section class="panel operation-body pack-monthly" aria-labelledby="pack-monthly-title">
    <h2 id="pack-monthly-title">${escapeHtml(packMonthlyLabel(month))} 용기 영업</h2>
    <div class="pack-monthly-groups">
      <section><header><h3>상담 진행 현황</h3><span>상담일 기준</span></header>
        <dl class="pack-monthly-stages">${stages.map(metric =>
          `<div><dt>${metric.label}</dt><dd>${countButton(metric, '상담일 기준')}</dd></div>`).join('')}</dl>
      </section>
      <section><header><h3>발주 실적</h3><span>발주일 기준</span></header>
        <dl class="pack-monthly-orders">${orders.map(metric =>
          `<div><dt>${metric.label}</dt><dd>${countButton(metric, '발주일 기준')}</dd><dd>${packMonthlyAmount(metric.rows)}</dd></div>`).join('')}</dl>
      </section>
    </div></section>`;
}

function showPackMonthlyRecords(selection) {
  const [key, month, ...ownerParts] = selection.split('|');
  if (!/^\d{4,}-(0[1-9]|1[0-2])$/.test(month)) return;
  const owner = ownerParts.join('|');
  const { stages, orders } = packMonthlyRecords(month, owner);
  const orderMetric = orders.find(metric => metric.key === key);
  const metric = orderMetric || stages.find(metric => metric.key === key);
  if (!metric) return;

  const title = `${metric.label} ${number.format(metric.rows.length)}건`;
  const scope = `${packMonthlyLabel(month)} · ${owner ? ownerName(owner) : '전체 담당자'}`;
  if (!orderMetric) {
    openDialog(title, `${scope} · 상담일 기준`, packVisitList(metric.rows));
    return;
  }

  const rows = metric.rows.slice().sort((a, b) => b.orderedOn.localeCompare(a.orderedOn)).map(order => {
    const visit = packVisitById(order.visitId);
    const delivered = data.packContacts.some(contact => contact.orderId === order.id);
    return [badge(delivered ? '납품 완료' : '납품 대기'), titleDate(order.orderedOn),
      recordLink('pack-purchase', order.id, order.reference) + (visit ?
        `<span class="row-sub">${escapeHtml(customer(visit.accountId))} · ${escapeHtml(visit.purpose)}</span>` : ''),
      escapeHtml(ownerName(packMonthlyOrderOwner(order))), krw(order.total)];
  });
  openDialog(`${title} · ${packMonthlyAmount(metric.rows)}`, `${scope} · 발주일 기준`,
    table(['상태', '발주일', '발주 근거·고객사', '담당자', '발주액'], rows, '선택한 조건에 해당하는 발주가 없습니다.', ['발주액']));
}
