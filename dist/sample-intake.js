'use strict';

const sampleModes = {지정:'모델 지정', 추천:'모델 추천 요청', 미등록:'미등록 모델', 개발:'맞춤 개발 검토'};
const samplePlanStages = ['모델 선정 대기','파트 선정 대기','품목 등록 대기','개발 검토 대기','샘플 준비 대기'];
function pendingSamplePlan(visit) {
  return visit.samplePlan && !visit.samplePlan.plannedAt ? visit.samplePlan : null;
}
function samplePlanStage(plan) {
  if (plan.confirmed) return '샘플 준비 대기';
  if (plan.mode==='미등록') return '품목 등록 대기';
  if (plan.mode==='개발') return '개발 검토 대기';
  return plan.known.length ? '파트 선정 대기' : '모델 선정 대기';
}
function samplePlanAction(plan) {
  return plan.confirmed ? '샘플 전달 계획 등록' : '상담 후 모델 확정';
}
function samplePlanSearch(plan) {
  if (!plan) return [];
  return [plan.model,...[...plan.known,...(plan.confirmed||[])].map(sampleItemSearch)];
}

function openWebSample() {
  const fields = field('회사명',input('company','','required maxlength="65"')) +
    field('고객 담당자',input('name','','required maxlength="65"')) +
    field('이메일',input('email','','type="email" required maxlength="120"')) +
    field('연락처',input('phone','','type="tel" required maxlength="60"')) +
    field('상담 용도',input('purpose','','required maxlength="80" placeholder="예: 숙성회 배달 포장"')) +
    field('<span data-address-label>수령처</span>',input('address','','required maxlength="300"'));
  const choices = Object.entries(sampleModes).map(([mode,label])=>
    `<label><input type="radio" name="mode" value="${mode}"${mode==='지정'?' checked':''}>${label}</label>`).join('');
  const parts = ['몸체','뚜껑','내피','소스컵','기타'].map(label=>
    `<label><input type="checkbox" name="wanted" value="${label}">${label}</label>`).join('');
  const content = `<fieldset class="sample-choice"><legend>모델 선정 유형</legend>
    <div class="sample-modes">${choices}</div>
    <p class="panel-caption" data-sample-hint aria-live="polite"></p></fieldset>
    <div class="form-grid">${fields}</div>
    <fieldset data-preferences class="sample-preferences form-grid" hidden disabled>
      <legend>샘플 요청 사항</legend>
      <label class="full" data-requested-model>요청 모델명·품번${input('requestedModel','','maxlength="140" placeholder="고객이 알려준 모델명 또는 품번"')}</label>
      <fieldset class="sample-choice full"><legend>희망 파트 (복수 선택)</legend><div class="sample-wanted">${parts}</div></fieldset>
      ${field('희망 파트 상세',input('partText','','maxlength="140" placeholder="예: 높은 뚜껑, 3칸 내피"'))}
      ${field('예상 월 사용량 (개)',input('monthlyQty','','type="number" min="1" max="1000000000" placeholder="미정"'))}
      ${field('희망 규격',input('size','','maxlength="100" placeholder="예: 2인분, 500g"'))}
      ${field('희망 색상',input('color','','maxlength="50" placeholder="예: 검정 몸체, 투명 뚜껑"'))}
      ${field('고객 요구사항','<textarea name="needs" required maxlength="1000" placeholder="포장할 내용물, 사용 환경, 불편한 점 등을 적으세요."></textarea>',true)}
      ${field('참고 사진·파일 (선택)','<input type="file" name="evidenceFile" data-form-file accept=".pdf,.png,.jpg,.jpeg,.txt,.xlsx,.docx,.eml"><small>파일 1개 · 최대 5 MB</small>',true)}
      <label class="check-field full"><input type="checkbox" name="useKnown">이미 정한 파트도 함께 기록</label>
    </fieldset>
    <fieldset class="sample-choice" data-selected-parts aria-label="신청 파트">
      <div data-pack-lines>${packSampleRow(null,'web')}</div>${action('pack-add-line','+ 파트 추가')}</fieldset>`;
  openDialog('웹 샘플 신청 접수','모델을 모르는 경우 추천을 요청할 수 있습니다.',
    packForm('web',null,content,'신청 접수',`data-request-id="${crypto.randomUUID()}"`));
  const form = dialog.querySelector('[data-pack-form="web"]');
  function applyMode() {
    const mode = form.elements.mode.value, direct = mode==='지정', missing = mode==='미등록';
    const preferences = form.querySelector('[data-preferences]');
    preferences.hidden = preferences.disabled = direct;
    form.elements.requestedModel.required = missing;
    form.elements.requestedModel.disabled = form.querySelector('[data-requested-model]').hidden = !missing;
    form.elements.address.required = direct;
    form.querySelector('[data-address-label]').textContent = direct ? '수령처' : '수령처 (추후 입력 가능)';
    const selected = form.querySelector('[data-selected-parts]');
    selected.hidden = selected.disabled = !direct && !form.elements.useKnown.checked;
    form.querySelector('[data-sample-hint]').textContent = {
      지정:'신청할 파트를 선택하세요. 품목당 최대 2개까지 신청할 수 있습니다.',
      추천:'모델이 미확정이어도 접수할 수 있습니다. 영업담당자가 상담 후 모델을 확정합니다.',
      미등록:'목록에 없는 모델명을 입력하세요. 담당자가 품목 등록이나 대체품을 검토합니다.',
      개발:'필요한 사양을 적어 주세요. 상담에서 맞춤 개발을 요청하거나 기성품을 선정할 수 있습니다.'
    }[mode];
  }
  form.addEventListener('change',event=>{
    if (event.target.name==='mode') {
      const rows = [...form.querySelectorAll('[data-pack-line]')];
      const wasDirect = form.querySelector('[data-preferences]').disabled;
      rows.forEach(row=>refreshPackLine(row,true));
      if (wasDirect && rows.some(row=>row.querySelector('[name="itemId"]').value)) form.elements.useKnown.checked=true;
    }
    if (['mode','useKnown'].includes(event.target.name)) applyMode();
  });
  applyMode();
}

async function submitWebSample(form,v) {
  const direct = v.mode==='지정';
  const wanted = new FormData(form).getAll('wanted');
  const request = {mode:v.mode,purpose:v.purpose,phone:v.phone,address:v.address};
  if (direct) {
    request.lines = v.lines.map(({modelItemId,itemId,quantity,bundle})=>({
      modelItemId,itemId,code:data.catalogItems.find(item=>item.id===itemId)?.code,quantity,bundle
    }));
  } else {
    Object.assign(request,{wanted,requestedModel:v.requestedModel,partText:v.partText,size:v.size,color:v.color,
      lines:v.useKnown ? v.lines : [],file:v.file});
  }
  const receipt = await api('/api/web-inquiries'+(v.file?'?withFile=1':''),{
    submissionId:form.dataset.requestId,company:v.company,name:v.name,email:v.email,topic:'용기 샘플',
    application:v.purpose,phone:v.phone,note:direct?v.purpose:v.needs,sampleRequest:request,
    ...(!direct ? {monthlyQty:v.monthlyQty,modelInterest:v.requestedModel || [sampleModes[v.mode],...wanted].join(' · ')} : {})
  });
  rememberForm(form);
  if (await refreshWorkspace()) {
    const visit = data.fieldVisits.find(visit=>visit.leadId===receipt.id);
    showPackVisit(visit.id);
    notify(`샘플 신청을 접수했습니다. 담당자는 ${ownerName(visit.owner)}입니다.`,'success');
  }
}

function selectedPartsList(parts) {
  return `<ul class="sample-selection">${parts.map(p=>{
    const model = p.modelItemId===p.itemId ? [] : [p.model,p.modelCode];
    const details = [...model,p.name,p.code,p.dimensions,p.color].filter(Boolean).join(' · ');
    return `<li><strong>${escapeHtml(p.bundle)} · ${escapeHtml(p.part)} · ${p.quantity}개</strong>
      <span>${escapeHtml(details)}</span></li>`;
  }).join('')}</ul>`;
}

function samplePlanSummary(visit,editing=false) {
  const plan = visit.samplePlan;
  if (!plan) return '';
  const details = [...(editing ? [['고객 담당자',[visit.contact,visit.contactPhone].filter(Boolean).join(' · ')],['고객 요구사항',visit.needs]] : []),
    ['신청 유형',sampleModes[plan.mode]],['요청 모델명·품번',plan.model],
    ['희망 파트',[...plan.wanted,plan.partText].filter(Boolean).join(' · ')],
    ['희망 규격·색상',[plan.size,plan.color].filter(Boolean).join(' · ')],['신청 수령처',plan.address]];
  const contact = data.packContacts.find(c=>c.id===plan.contactId);
  return `<section class="sample-summary"><h3>웹 샘플 신청</h3>
    ${facts(details.filter(([,value])=>value))}
    ${plan.known.length ? '<strong>접수 시 지정한 파트</strong>'+selectedPartsList(plan.known) : ''}
    ${plan.confirmed ? `<strong>확정 품목 · ${escapeHtml(ownerName(plan.confirmedBy))} · ${titleDate(plan.confirmedAt)}</strong>
      ${selectedPartsList(plan.confirmed)}${contact ? `<p>${escapeHtml(contact.channel)} · ${escapeHtml(contact.note)}</p>` : ''}` : ''}
    ${!plan.confirmed && plan.mode==='미등록' ? '<p>관리자가 품목 마스터에서 용기 규격과 샘플 제공 여부를 설정한 뒤 선택하세요. 고객과 협의한 대체품도 선택할 수 있습니다.</p>' : ''}
    ${!canEdit(visit) && pendingSamplePlan(visit) && visit.disposition==='진행' ? `<p>담당자 ${escapeHtml(ownerName(visit.owner))} 또는 영업관리자가 다음 업무를 진행할 수 있습니다.${isProposal?' 위의 계정 전환에서 담당자를 선택하세요.':''}</p>` : ''}
  </section>`;
}

function confirmSampleEditor(visit) {
  const plan = visit.samplePlan;
  if (!data.packParts.some(p=>p.active && p.available)) {
    openDialog('샘플 제공 품목 없음','관리자에게 품목 등록과 용기 규격·샘플 설정을 요청하세요.',
      action('pack-visit','신청 내역 보기','',visit.id)+(data.user.role==='admin'?action('pack-part','용기 규격 설정','primary'):''));
    return;
  }
  const contacts = data.packContacts.filter(c=>c.visitId===visit.id && !c.orderId).reverse();
  const options = contacts.map(c=>({value:c.id,label:`${c.occurredOn} · ${c.channel} · ${c.note.slice(0,45)}`}));
  const previous = plan.confirmed || plan.known;
  const rows = previous.map(p=>packSampleRow(null,'confirm-model',p)).join('') || packSampleRow(null,'confirm-model');
  const content = `${samplePlanSummary(visit,true)}
    <div class="form-grid">
    ${options.length ? field('상담 기록',select('contactId',options,'','','새 상담 결과 입력'),true) : ''}
    <fieldset class="sample-choice full form-grid" data-contact-fields aria-label="고객 상담">
      ${field('상담일',input('occurredOn',day(),`type="date" min="${visit.visitedOn}" max="${day()}" required`))}
      ${field('상담 경로',select('channel',['전화 상담','현장 방문','이메일'],'전화 상담'))}
      ${field('상담 결과','<textarea name="note" required maxlength="1000" placeholder="고객과 협의한 모델과 선정 이유를 적으세요."></textarea>',true)}
    </fieldset>
    ${field('샘플 준비 기한',input('due',visit.due>=day()?visit.due:day(),`type="date" min="${day()}" required`))}
    </div><div data-pack-lines>${rows}</div>${action('pack-add-line','+ 파트 추가')}`;
  openDialog(plan.confirmed?'확정 모델 변경':'상담 후 모델 확정',customer(visit.accountId)+' · '+visit.purpose+' · 품목당 최대 2개',
    packForm('confirm-model',visit,content,'모델 확정'));
  const form = dialog.querySelector('[data-pack-form="confirm-model"]');
  form.elements.contactId?.addEventListener('change',event=>{
    const fields = form.querySelector('[data-contact-fields]');
    fields.hidden = fields.disabled = Boolean(event.target.value);
  });
}

function planSampleDelivery(visit) {
  const plan = visit.samplePlan, client = account(visit.accountId);
  const start = visit.due>=day()?visit.due:day();
  const address = plan.address || [client.baseAddress,client.addressDetail].filter(Boolean).join(' ');
  const content = `${selectedPartsList(plan.confirmed)}
    <div class="form-grid">
      ${field('전달 방법',select('delivery',['택배','방문 예정'],'택배'))}
      ${field('전달·발송 예정일',input('plannedOn',start,`type="date" min="${day()}" required`))}
      ${field('택배 수령처',input('address',address,'maxlength="300" required'),true)}
      ${field('고객 평가 확인일',input('reviewOn',shiftCalendarDate(start,7),'type="date" required'))}
    </div>`;
  openDialog('샘플 전달 계획 등록',customer(visit.accountId)+' · '+visit.purpose,packForm('plan-samples',visit,content,'전달 계획 저장'));
  const form = dialog.querySelector('[data-pack-form="plan-samples"]');
  form.elements.delivery.addEventListener('change',event=>{
    const mail = event.target.value==='택배';
    form.elements.address.required = mail;
    form.elements.address.disabled = form.elements.address.closest('label').hidden = !mail;
  });
}
