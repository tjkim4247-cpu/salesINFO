'use strict';

function ecoFor(id) {return data.ecoRequests.find(r=>r.visitId===id);}

function ecoOrigin(r) {return r.channel==='board'?'에코두레 게시글 #'+r.articleNo:'에코두레 샘플실 전화';}

function ecoLeadSource(lead) {
  const visit=data.fieldVisits.find(v=>v.leadId===lead.id);
  const receipt=visit && ecoFor(visit.id);
  return receipt?ecoOrigin(receipt):[lead.source,lead.topic].filter(Boolean).join(' · ');
}

function ecoSalesStage(visit,receipt) {
  if (visit.disposition!=='진행' || visit.dealId || packSamplesFor(visit.id).some(s=>s.deliveredOn)) return packStage(visit);
  if (receipt.status==='접수') return '신청 내용 검토';
  if (receipt.status==='출고 완료') return '샘플 수령 확인';
  return visit.nextAction;
}

function ecoInbox() {
  const rows=data.ecoRequests.map(r=>{
    const v=packVisitById(r.visitId);
    return [recordLink('pack-visit',v.id,ecoOrigin(r)),escapeHtml(customer(v.accountId)),escapeHtml(v.purpose),
      badge(r.status),nextStepCell(ecoSalesStage(v,r),v.due),escapeHtml(ownerName(v.owner)),titleDate(r.requestedAt.slice(0,10))];
  });
  return `<section class="panel operation-panel">${panelHead('에코두레 샘플 접수','게시글 신청과 샘플실 전화 예약을 기록합니다. 현재는 담당자가 직접 접수합니다.')}
    <div class="operation-body"><div class="pack-tools">${action('pack-eco-board','게시글 신청 접수','primary')}${action('pack-eco-room','샘플실 전화 예약 접수')}</div>
    ${rows.length?table(['접수 경로','고객사','상담 용도','접수 처리','다음 업무','담당자','접수일'],rows):'<p class="panel-caption">접수된 에코두레 샘플 신청이 없습니다.</p>'}
    <a href="https://dure09801.cafe24.com/board/free/list.html?board_no=5" target="_blank" rel="noopener noreferrer">에코두레 샘플신청 게시판 열기</a></div></section>`;
}

function ecoIntakeEditor(board) {
  const fields=(board?field('원문 게시글 번호',input('articleNo','','required inputmode="numeric" pattern="[1-9][0-9]{0,17}" placeholder="원문 주소의 게시글 번호"')):'')+
    field('업체·고객명',input('company','','required maxlength="65"'))+field('신청자',input('name','','required maxlength="65"'))+
    field('연락처',input('phone','','type="tel" required maxlength="60"'))+field('이메일 (선택)',input('email','','type="email" maxlength="120"'))+
    field('포장 용도·상담명',input('purpose','','required maxlength="80"'))+
    field('신청 품목·옵션 (한 줄에 한 종류)','<textarea name="requested" required maxlength="4300" placeholder="모델명, 몸체·뚜껑, 색상 등 신청자가 적은 내용"></textarea>',true)+
    (board?field('택배 수령처 (검토 시 보완 가능)',input('address','','maxlength="300"'),true):'');
  openDialog(board?'에코두레 게시글 신청 접수':'샘플실 전화 예약 접수',board?'게시글 본문의 신청 품목을 기록하세요. 접수 후 담당자가 제공할 품목을 확인합니다.':'전화로 문의한 내용을 먼저 기록하고, 담당자가 방문 일시와 준비할 샘플을 확정합니다.',
    packForm(board?'eco-board':'eco-room',null,`<div class="form-grid">${fields}</div>`,'신청 접수',`data-request-id="${crypto.randomUUID()}"`));
}

async function submitEcoIntake(form,values) {
  const board=form.dataset.packForm==='eco-board';
  const ecoSample={channel:board?'board':'showroom',requested:values.requested.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),
    ...(board?{boardNo:5,kind:'post',articleNo:values.articleNo,address:values.address}:{})};
  const receipt=await api('/api/web-inquiries',{submissionId:form.dataset.requestId,topic:'용기 샘플',company:values.company,name:values.name,
    phone:values.phone,email:values.email,note:values.purpose,application:values.purpose,ecoSample});
  if (await refreshWorkspace()) showPackVisit(data.fieldVisits.find(v=>v.leadId===receipt.id).id);
}

function ecoReviewEditor(v,r) {
  const board=r.channel==='board';
  const parts=data.packParts.filter(p=>p.active&&p.available).map(p=>({value:p.itemId,label:packPartText(p)}));
  const rows=r.requested.map((name,i)=>`<fieldset class="pack-line" data-eco-line><legend>${i+1}. ${escapeHtml(name)}</legend>
    ${field('제공 품목',select('itemId',parts,'','','제외 또는 미제공'))}
    ${field('제공 수량 (개)',input('quantity',1,'type="number" min="1" max="100000"'))}
    ${field('제외 사유',input('reason','','maxlength="180" placeholder="품절, 제공 제한, 중복 신청 등"'))}</fieldset>`).join('');
  const schedule=board?field('수령처',input('address',r.address,'maxlength="300"'),true)+field('출고 예정일',input('plannedOn',day(),'type="date"')):
    field('전화로 확정한 방문 일시 (한국 시간)',input('appointmentAt','','type="datetime-local"'));
  openDialog('신청 품목 검토',board?'경냄비(은박)·우드락류 등 제공 제한, 재고, 중복 신청을 확인하고 최대 5종을 선택하세요. 제외 사유는 원문 안내에 사용합니다.':'전화로 방문 일시를 확인하고 샘플실에서 준비할 품목을 선택하세요.',
    packForm('eco-review',v,rows+`<div class="form-grid">${schedule}${field('고객 평가 확인일',input('reviewOn',shiftCalendarDate(day(),7),'type="date"'))}</div>`,'검토 결과 확정'));
}

function ecoDetail(v,r) {
  if(!r)return '';
  const edit=canEdit(v)&&v.disposition==='진행';
  const board=r.channel==='board';
  const decisions=r.requested.map((name,i)=>{
    const result=r.decisions[i],sample=result && data.fieldSamples.find(s=>s.id===result.sampleId);
    return [escapeHtml(name),result?.reason?escapeHtml('제외 · '+result.reason):sample?escapeHtml(sample.spec.code+' · '+sample.spec.name+' · '+sample.quantity+'개'):escapeHtml(result?.reason||'검토 대기')];
  });
  const source=board?`<a href="https://dure09801.cafe24.com/board/free/read.html?board_no=5&amp;no=${encodeURIComponent(r.articleNo)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ecoOrigin(r))}</a>`:escapeHtml(ecoOrigin(r));
  const similar=board?data.ecoRequests.filter(other=>other.channel==='board'&&other.visitId!==v.id&&packVisitById(other.visitId)?.accountId===v.accountId):[];
  return `<section class="section-stack"><h3>에코두레 샘플 신청</h3><div class="pack-tools">${source}${badge(r.status)}</div>
    ${table(['신청 품목·옵션','제공 품목 또는 제외 사유'],decisions)}
    ${facts([...(r.appointmentAt?[['방문 예약',r.appointmentAt.replace('T',' ')]]:[]),...(r.shippedOn?[['출고일',r.shippedOn],['운송장',r.tracking]]:[]),...(r.notifiedAt?[['고객 안내 기록',r.notifiedAt.replace('T',' ')]]:[])])}
    ${similar.length?`<details><summary>같은 고객사의 다른 신청 ${similar.length}건</summary>${similar.map(o=>recordLink('pack-visit',o.visitId,ecoOrigin(o))).join(' ')}</details>`:''}
    <div class="pack-tools">${edit && r.status==='접수'?action('pack-eco-review','신청 품목 검토','primary',v.id):''}
    ${edit && r.status==='출고 대기'?action('pack-eco-ship','실제 출고 기록','primary',v.id):''}
    ${edit && !r.notifiedAt && ['출고 완료','수령 완료','제공 불가'].includes(r.status)?action('pack-eco-notify',board?'원문 안내 완료 기록':'전화 안내 완료 기록','',v.id):''}</div></section>`;
}

function ecoClick(cmd,id) {
  if (!cmd.startsWith('pack-eco-'))return false;
  if (cmd==='pack-eco-board'||cmd==='pack-eco-room') {ecoIntakeEditor(cmd==='pack-eco-board');return true;}
  const v=packVisitById(id),r=ecoFor(id);
  if(cmd==='pack-eco-review')ecoReviewEditor(v,r);
  if(cmd==='pack-eco-ship')openDialog('실제 출고 기록',ecoOrigin(r),packForm('eco-ship',v,
    `<div class="form-grid">${field('출고일',input('shippedOn',day(),'type="date" required'))}${field('운송장 번호',input('tracking','','required maxlength="80"'))}</div>`,'출고 확정'));
  if(cmd==='pack-eco-notify')openDialog('고객 안내 기록',ecoOrigin(r),packForm('eco-notify',v,'<p>담당자가 고객에게 직접 안내한 뒤 완료를 기록하세요.</p>','안내 완료 기록'));
  return true;
}
