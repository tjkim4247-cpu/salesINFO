'use strict';

const packVisitById = id => data.fieldVisits.find(row => row.id === id);
const packSamplesFor = id => data.fieldSamples.filter(row => row.visitId === id);
const packOrderFor = id => data.fieldOrders.find(row => row.visitId === id);
function packModelOptions() {
  return data.catalogItems.filter(item => item.active).map(item => ({
    value: item.id, label: item.name + ' · ' + item.code
  }));
}
function packPartDetail(p) {
  return [p.code,p.material,p.dimensions,p.color].filter(Boolean).join(' · ');
}
function packPartOptions(modelItemId = '', allowUnavailable = false) {
  const parts = data.packParts.filter(p => p.active && (p.available || allowUnavailable)
    && (!modelItemId || p.modelItemId === modelItemId || p.itemId === modelItemId));
  const byName = modelItemId && Map.groupBy(parts,p=>p.name);
  return parts.map(p => {
    const detail = packPartDetail(p);
    const suffix = modelItemId ? byName.get(p.name).length>1 && p.code : detail;
    const label = [!p.available && '제공 불가', p.part, p.name, suffix].filter(Boolean).join(' · ');
    return {value:p.itemId,label,detail};
  });
}
const sampleItemSearch = p => [p.modelCode,p.model,p.code,p.name].filter(Boolean).join(' ');
const packAcceptanceStage = '고객 수락 · 발주 대기';
let packFilter = '';
let packSearch = '';
function packStage(visit) {
  if (visit.disposition!=='진행') return visit.disposition;
  if (data.packReorders.some(o=>o.visitId===visit.id)) return '재주문';
  if (packOrderFor(visit.id)) return '초도 발주';
  if (visit.quoteId && data.quotes.some(q => q.id === visit.quoteId && q.acceptedOn)) return packAcceptanceStage;
  if (visit.quoteId) return '견적 협의';
  const design=packDesignFor(visit).at(-1);
  if (design && !['중단','고객 확정','금형 진행','양산 준비'].includes(design.stage)) return '맞춤 개발';
  const plan = pendingSamplePlan(visit);
  if (plan) return samplePlanStage(plan);
  const samples = packSamplesFor(visit.id);
  if (samples.some(s => s.status === '채택')) return '채택 후 미발주';
  if (samples.some(s => s.status === '평가 대기')) return '회신 대기';
  return samples.length ? '샘플 협의' : '방문 상담';
}
function packVisitList(rows) {
  return table(['진행 상태', '상담', '다음 업무', '담당자'], rows.map(visit => {
    const next = packNextStep(visit);
    return [badge(packStage(visit)), `${recordLink('pack-visit', visit.id, visit.purpose)}
      <span class="row-sub">${escapeHtml(customer(visit.accountId))} · ${titleDate(visit.visitedOn)}</span>`,
      nextStepCell(next, 'visit', visit.id), escapeHtml(ownerName(visit.owner))];
  }), '표시할 상담이 없습니다.');
}

function packNextStep(visit) {
  if (visit.disposition === '종료') return { title: '상담 종료' };
  const editable = canEdit(visit);
  const base = { due: visit.due, owner: visit.owner, dealId: visit.dealId };
  const step = (title, command, id = visit.id, due = base.due) => ({ ...base, title, command: editable ? command : '', id, due });
  if (visit.disposition === '보류') return step('보류 사유 확인 후 상담 재개 검토', 'pack-disposition');
  const order = packPurchases(visit).at(-1);
  if (order) return packOrderNextStep(order);
  const quote = data.quotes.find(item => item.id === visit.quoteId);
  if (quote) return quoteNextStep(quote);
  const appointment = visitNextTask(visit);
  if (appointment) {
    const target=sampleTaskStep(appointment) || {command:'followup',id:appointment.id};
    return {...base,...target,title:appointment.title,due:appointment.due,owner:appointment.owner};
  }
  const contactPlan=visitContactPlan(visit);
  base.due=contactPlan.due;
  const plan = pendingSamplePlan(visit);
  if (plan) return step(samplePlanAction(plan),'pack-samples');
  const receipt = ecoFor(visit.id);
  if (receipt?.status === '접수') return step('신청 품목 검토', 'pack-eco-review');
  if (receipt?.status === '출고 대기') return step('실제 출고 기록', 'pack-eco-ship');
  if (receipt && !receipt.notifiedAt && ['출고 완료', '수령 완료', '제공 불가'].includes(receipt.status)) {
    return step('고객 안내 완료 기록', 'pack-eco-notify', visit.id, receipt.shippedOn || visit.due);
  }
  const samples = packSamplesFor(visit.id);
  const delivery = samples.find(item => ['전달 대기', '배송 중'].includes(item.status));
  if (delivery) return step(delivery.status === '배송 중' ? '샘플 수령 확인' : '샘플 전달 확인', 'pack-deliver', delivery.id,
    delivery.status === '배송 중' ? delivery.reviewOn : delivery.plannedOn);
  const design = packDesignFor(visit).at(-1);
  if (packDesignPending(visit)) return { ...base, due: design.due || base.due, owner: design.assignee,
    title: '개발 시안 검토 결과 기록', command: editable || design.assignee === data.user.id ? 'pack-design' : '', id: visit.id };
  const evaluation = samples.find(item => ['평가 대기', '보류'].includes(item.status) && item.deliveredOn);
  if (evaluation) return step('샘플 평가와 채택 여부 기록', 'pack-evaluate', evaluation.id, evaluation.reviewOn);
  if (samples.some(item => item.status === '채택')) return step('채택 조합으로 견적 작성', 'pack-quote');
  const replacement = samples.find(item => ['변경 요청', '제공 불가'].includes(item.status)
    && !samples.some(candidate => candidate.replacesId === item.id));
  if (replacement) return step('대체 샘플 기록', 'pack-replace', replacement.id, replacement.reviewOn);
  return samples.length ? step(contactPlan.title || '후속 상담 기록', 'pack-contact') : step('샘플 전달 계획 등록', 'pack-samples');
}
function packResults() {
  const search = packSearch.trim().toLocaleLowerCase();
  return packVisitList(data.fieldVisits.filter(v => (!packFilter || packStage(v) === packFilter) && [customer(v.accountId), v.contact, v.purpose, v.modelInterest, ...samplePlanSearch(v.samplePlan), ...packSamplesFor(v.id).map(s=>sampleItemSearch(s.spec)), ownerName(v.owner)].join(' ').toLocaleLowerCase().includes(search)));
}
function packPage() {
  const actions = (data.user.role === 'admin' ? action('pack-part', '용기 규격 설정') : '') + action('pack-new', '+ 방문 상담', 'primary');
  return heading('방문·샘플 영업', '방문 상담별로 전달한 샘플, 맞춤 개발, 견적과 발주 이력을 확인하세요.', actions) + `<section class="panel operation-body"><h3>상담 ${data.fieldVisits.length}건 · 금액 미정 ${data.fieldVisits.filter(v => !v.dealId).length}건</h3><div class="pack-tools">
    ${field('상담 검색', input('packSearch', packSearch, 'type="search" placeholder="고객사·상담명·담당자"'))}
    ${field('진행 상태', select('packFilter', ['방문 상담', ...samplePlanStages, '샘플 협의', '회신 대기', '채택 후 미발주', '견적 협의', packAcceptanceStage, '초도 발주', '맞춤 개발', '재주문', '보류', '종료'], packFilter, '', '전체 상태'))}</div>
    <div data-pack-results>${packResults()}</div></section>`;
}
function packAccountActions(client) {
  const visits = data.fieldVisits.filter(v => v.accountId === client.id);
  return `<section class="section-stack"><div class="pack-tools">${action('pack-new', '방문 상담 기록', 'primary', client.id)}
    ${action('pack-start-samples', '용기 샘플 전달', '', client.id)}</div>${visits.length ? packVisitList(visits) : ''}${packCycleTable(client.id)}</section>`;
}
function packForm(kind, visit, fields, button, extra = '') {
  const fileLabel = {receipt:'발주서',order:'발주서',reorder:'발주서',accept:'수락 메일·확인서',design:'개발 시안·도면'}[kind];
  const upload = fileLabel ? field(fileLabel + ' 첨부 (선택)', '<input type="file" name="evidenceFile" data-form-file accept=".pdf,.png,.jpg,.jpeg,.txt,.xlsx,.docx,.eml"><small>파일 1개 · 최대 5 MB</small>') : '';
  const synced = visit && ['contact','visit-edit','next','cadence','disposition'].includes(kind)
    && quickScheduledVisit(visit,true) && (kind!=='cadence' || visit.reorderDue===visit.due);
  const hint = synced ? `<p class="panel-caption">연결된 후속 업무에도 변경한 일정이 반영됩니다.</p>` +
    (kind==='disposition' ? '<label class="check-field"><input type="checkbox" name="completeQuick" value="yes">상담 종료 시 연결된 후속 업무도 완료 처리</label>' : '')
    : ['next','contact','visit'].includes(kind) ? '<p class="panel-caption">다음 행동과 연락일을 입력하면 후속 업무에도 등록됩니다.</p>' : '';
  return `<form data-pack-form="${kind}" data-id="${escapeHtml(visit?.id || '')}" data-version="${visit?.version || 0}" ${extra}>
    ${fields}${hint}${upload}<p class="form-error" role="alert"></p><div class="form-end">${action('close', '닫기')}
    <button class="button primary" type="submit">${button}</button></div></form>`;
}
function packVisitEditor(accountId = '', startSamples = false) {
  if (!data.accounts.length) {
    openDialog('방문할 고객사 등록', '', action('new-account', '고객사 등록', 'primary'));
    return;
  }
  const client = account(accountId);
  const fields = field('고객사', select('accountId', companyOptions(), accountId, 'required', '고객사 선택'), true) + field('상담일', input('visitedOn', day(), 'type="date" required')) + ownerField(data.user.id) + field('접수 경로', select('channel', ['현장 방문', '전화 상담', '웹 신청'], '현장 방문')) + field('고객 담당자', input('contact', client?.contact, 'maxlength="65"')) + field('담당자 연락처', input('contactPhone', client?.contactPhone, 'type="tel" maxlength="60"')) + field('상담 용도', input('purpose', '', 'required maxlength="80" placeholder="예: 배달 도시락 2칸 용기"')) + packDemandFields() + memo('음식·사용 방식·원하는 크기·현재 불편', 'needs', '') + field('다음 행동', input('nextAction', startSamples ? '샘플 전달' : '', 'required maxlength="140" placeholder="예: 뚜껑 후보 2종 전달"')) + field('다음 연락일', input('due', '', 'type="date"'));
  openDialog('방문 상담 기록', '', packForm('visit', null, `<div class="form-grid">${fields}</div>`, startSamples ? '저장 후 샘플 선택' : '상담 저장', `data-samples="${startSamples}" data-request-id="V-${crypto.randomUUID().replaceAll('-', '').toUpperCase()}"`));
}
function packPartEditor(id = '') {
  if (!data.catalogItems.length && data.user.role === 'admin') {
    openDialog('용기 품목 등록', '기준정보에 품목을 등록한 뒤 파트별 규격과 박스 입수를 지정하세요.', action('add-catalog-item','품목 등록','primary'));
    return;
  }
  if (data.user.role !== 'admin') return;
  const item = data.catalogItems.find(p => p.id === id),
    part = data.packParts.find(p => p.itemId === id);
  const fields = field('품목 마스터', select('id', data.catalogItems.map(i => ({
    value: i.id,
    label: i.code + ' · ' + i.name
  })), id, 'required', '품목 선택'), true) +
    field('제품 모델', select('modelItemId', packModelOptions(), part?.modelItemId || id, 'required',
      part && !part.model ? '기존 모델 사용 중지 · 다시 선택' : '품목 선택')) +
    field('파트', select('part', ['몸체', '뚜껑', '내피', '소스컵', '기타'], part?.part)) +
    field('호환 그룹', input('fitGroup', part?.fitGroup, 'required maxlength="80" placeholder="맞물리는 파트에 같은 값 입력"')) +
    field('박스당 낱개 수', input('boxQty', part?.boxQty, 'type="number" min="1" max="1000000" required')) +
    field('재질', input('material', part?.material, 'maxlength="50"')) +
    field('치수 (mm)', input('dimensions', part?.dimensions, 'maxlength="80"')) +
    field('색상', input('color', part?.color, 'maxlength="50"')) +
    field('샘플 제공', select('available', [{value:'1',label:'가능'}, {value:'0',label:'불가'}], String(part?.available ?? 1)));
  openDialog('용기 규격 설정', '단품은 해당 품목을 제품 모델로 선택하세요. 몸체와 뚜껑을 함께 표시하려면 같은 모델을 지정하세요.',
    packForm('part', item, `<div class="form-grid">${fields}</div>`, '규격 저장'));
}
function sampleInfo(sample, actions, canAttach) {
  const spec = sample.spec;
  const prior = sample.replacesId && data.fieldSamples.find(p => p.id === sample.replacesId);
  const details = [
    ['제품 모델', [spec.model,spec.modelCode].filter(Boolean).join(' · ')],
    ['조합 · 파트', [sample.bundle, spec.part].filter(Boolean).join(' · ')],
    ['규격', [spec.material, spec.dimensions, spec.color].filter(Boolean).join(' · ')],
    [sample.deliveredOn ? '실제 전달' : '전달 예정', [sample.deliveredOn || sample.plannedOn, sample.delivery].filter(Boolean).join(' · ')],
    ['평가 확인일', sample.reviewOn], ['수령처', sample.address],
    ['교체 전 샘플', prior?.spec.code], ['고객 의견', sample.feedback]
  ];
  return `<details class="sample-history-row"><summary>
    <span class="sample-identity"><strong>${escapeHtml(spec.name)}</strong><small>${escapeHtml(spec.code)}</small></span>
    <span class="sample-quantity">${number.format(sample.quantity)}개</span>${badge(sample.status)}
    </summary><div class="sample-history-detail">
    ${facts(details.filter(([,value]) => value))}
    ${sample.history.length ? `<details><summary>고객 평가 이력 (${sample.history.length})</summary>${sample.history.map(h => `<p>${escapeHtml(h.date)} · ${escapeHtml(h.actor)} · ${badge(h.status)} · ${escapeHtml(h.feedback)}</p>`).join('')}</details>` : ''}
    ${actions}${attachmentPanel('sample', sample.id, '샘플 사진·평가 자료', canAttach)}
    </div></details>`;
}

function showSampleHistory(samples, renderRow) {
  const section = dialog.querySelector('[data-sample-history]');
  const pageSize = 6;
  const paged = samples.length > pageSize;
  section.innerHTML = `<div class="sample-history-head"><h3>샘플 이력 · ${number.format(samples.length)}건</h3>
    ${paged ? '<input type="search" aria-label="샘플 검색" placeholder="품목명·코드·상태 검색">' : ''}</div>
    <div class="sample-history-list"></div>
    ${paged ? `<div class="sample-history-pages"><span role="status"></span>
      <button type="button" class="button" data-page="-1" aria-label="샘플 이전 페이지">이전</button>
      <button type="button" class="button" data-page="1" aria-label="샘플 다음 페이지">다음</button></div>` : ''}`;
  const list = section.querySelector('.sample-history-list');
  const search = section.querySelector('input');
  const pages = section.querySelector('.sample-history-pages');
  let page = 0;
  function draw() {
    const query = search?.value.trim().toLocaleLowerCase();
    const matches = query ? samples.filter(s =>
      [sampleItemSearch(s.spec), s.bundle, s.spec.part, s.status].some(value => value?.toLocaleLowerCase().includes(query))) : samples;
    const start = page * pageSize;
    const rows = matches.slice(start, start + pageSize);
    list.innerHTML = rows.length ? rows.map(renderRow).join('') :
      `<p class="muted">${query ? '검색 결과가 없습니다.' : '등록된 샘플이 없습니다.'}</p>`;
    if (pages) {
      pages.querySelector('[role="status"]').textContent = matches.length ?
        `${start + 1}–${start + rows.length} / ${number.format(matches.length)}건` : '0건';
      for (const button of pages.querySelectorAll('button')) {
        button.hidden = matches.length <= pageSize;
        button.disabled = Number(button.dataset.page) < 0 ? page === 0 : start + rows.length >= matches.length;
      }
    }
  }
  search?.addEventListener('input', () => { page = 0; draw(); });
  pages?.addEventListener('click', event => {
    const button = event.target.closest('[data-page]');
    if (!button || button.disabled) return;
    page += Number(button.dataset.page);
    draw();
    list.querySelector('summary').focus();
  });
  draw();
}
function packFlowHeader(visit) {
  const quote = data.quotes.find(q => q.id === visit.quoteId);
  const order = packOrderFor(visit.id);
  const samples = packSamplesFor(visit.id);
  const adopted = samples.filter(s => s.status === '채택').length;
  const lead = visit.leadId && getRecord('lead', visit.leadId);
  const stage = packStage(visit);
  const next = packNextStep(visit);
  const steps = [
    ...(lead ? [['문의 접수',lead.date.slice(0,10)]] : []),
    visit.samplePlan ? ['모델 확정',visit.samplePlan.confirmedAt?.slice(0,10)||'대기'] : ['방문 상담',visit.visitedOn],
    ['샘플 평가',adopted ? `채택 ${adopted}건` : samples.length ? `샘플 ${samples.length}건` : '기록 없음'],
    ...(packDesignFor(visit).length ? [['맞춤 개발',packDesignFor(visit).at(-1).stage]] : []),
    ['견적',quote?.status || '대기'],
    ['고객 수락',quote?.acceptedOn || (order ? '수락일 미기록' : '미기록')],
    ['초도 발주',order?.orderedOn || '미접수']
  ];
  if (stage === '재주문') steps.push(['재주문',packPurchases(visit).at(-1).orderedOn]);
  const focus = samplePlanStages.includes(stage) ? '모델 확정' : ({'고객 수락 · 발주 대기':'고객 수락','견적 협의':'견적','맞춤 개발':'맞춤 개발','방문 상담':'방문 상담','초도 발주':'초도 발주','재주문':'재주문'})[stage] || '샘플 평가';
  return `<section class="pack-flow-head" aria-label="업무 진행 흐름"><div class="pack-tools">${badge(stage)}<strong>다음 업무</strong> ${escapeHtml(next.title)}</div><ol>${steps.map(([label,value])=>`<li${visit.disposition==='진행' && label===focus?' aria-current="step"':''}><span>${label}</span><strong>${escapeHtml(value)}</strong></li>`).join('')}</ol></section>`;
}
function showPackVisit(id) {
  const visit = packVisitById(id);
  if (!visit) return;
  rememberQuickTarget('visit',visit);
  const samples = packSamplesFor(id),
    quote = data.quotes.find(q => q.id === visit.quoteId),
    order = packOrderFor(id);
  const editable = canEdit(visit) && visit.disposition==='진행',
    sampling = editable && !order && (!quote || ['초안', '반려'].includes(quote.status));
  const eco=ecoFor(id);
  const plan=pendingSamplePlan(visit);
  const isEcoMail=s=>eco?.channel==='board' && eco.decisions.some(d=>d.sampleId===s.id);
  const renderSample = s => {
    const actions = sampling || editable && eco && ['전달 대기','배송 중'].includes(s.status) ? `<div class="pack-tools">
    ${s.status==='배송 중' ? action('pack-deliver','수령 확인','',s.id) : s.status==='전달 대기' && !isEcoMail(s) ? action('pack-deliver','전달 기록','',s.id)+(sampling?action('pack-unavailable','제공 불가','text',s.id):'') : s.status==='전달 대기' && sampling ? action('pack-unavailable','제공 불가','text',s.id) : ''}
    ${s.deliveredOn ? action('pack-evaluate', '고객 평가', '', s.id) : ''}
    ${['변경 요청', '제공 불가'].includes(s.status) ? action('pack-replace', '대체 샘플', '', s.id) : ''}</div>` : '';
    return sampleInfo(s, actions, canEdit(visit));
  };
  const orderView = order ? `<section class="section-stack"><h3>초도 발주 · ${krw(order.total)}</h3>
    ${facts([['발주일', order.orderedOn], ['납품 요청일', order.deliveryOn], ['발주 근거', order.reference]])}
    ${quoteItemsTable(order)}<p>공급가 ${krw(order.net)} · 세액 ${krw(order.tax)}</p></section>` : '';
  const current = visitSchedule(visit);
  const {title,due:contactDue}=visitContactPlan(visit);
  const actionTitle=title || (current?.status==='완료' ? '완료 · '+current.title : '미정');
  const activity = visitActivityButton(visit);
  openDialog(visit.purpose, customer(visit.accountId) + ' · ' + visit.contact, `${activity ? `<div class="record-head">${activity}</div>` : ''}${packFlowHeader(visit)}
    ${recordFollowups('visit',visit)}
    <section class="pack-visit-facts" aria-label="상담 정보">
    ${facts([['상담 내용', visit.needs], ['상담 시 정한 행동', actionTitle], ['다음 연락일', contactDue || '미정'], ['영업 담당', ownerName(visit.owner)], ['상담 채널', visit.channel], ['고객 연락처', visit.contactPhone || '미등록']])}</section>
    ${ecoDetail(visit,eco)}${samplePlanSummary(visit)}
    <div class="pack-tools">${sampling && eco?.status!=='접수' ?
      action('pack-samples',plan ? samplePlanAction(plan) : '샘플 전달 기록','primary',id)
      + (plan?.confirmed ? action('pack-confirm-model','확정 모델 변경','',id) : '')
      + action('pack-next',current?.status==='완료'?'다음 행동 등록':'다음 행동 수정','',id) : ''}
    ${quote ? recordLink('quote', quote.id, quote.status + ' 견적 보기') : ''}
    ${sampling && !packDesignPending(visit) && samples.some(s => s.status === '채택') ? action('pack-quote', quote ? '채택 견적 수정' : '채택 조합 견적 작성', '', id) : ''}
    ${editable && quote?.status === '승인' && !order ? (quote.acceptedOn?action('pack-order','초도 발주 등록','primary',id)+action('pack-revise','변경 견적 작성','',id):action('quote',deliveryStep(quote).title,'primary',quote.id)) : ''}</div>
    <section class="section-stack" data-sample-history></section>${orderView}${packVisitExtras(visit)}${attachmentPanel('visit',id,'상담 자료',canEdit(visit))}`,visit.owner);
  if (isProposal) window.addDemoRecordPicker?.('visit', id);
  showSampleHistory(samples, renderSample);
}
const noPackParts = '선택할 파트가 없습니다. 품목 마스터에서 용기 규격·샘플 설정을 확인하세요.';
function showPackPartDetail(row) {
  const itemId = row.querySelector('[name="itemId"]').value;
  const detail = row.querySelector('[data-part-detail]');
  const part = data.packParts.find(p=>p.itemId===itemId);
  detail.textContent = part ? packPartDetail(part) : '';
  detail.hidden = !part;
}
function refreshPackLine(row, keepPart = false) {
  const model = row.querySelector('[name="model"]');
  const part = row.querySelector('[name="itemId"]');
  const parts = packPartOptions(model.value, model.form.elements.mode?.value === '지정');
  part.innerHTML = options(parts, keepPart ? part.value : '', parts.length ? '파트 선택' : '선택 가능한 파트 없음');
  row.querySelector('[data-no-parts]').hidden = !!parts.length;
  showPackPartDetail(row);
}
function packSampleRow(prior, kind = 'samples', chosen = null) {
  const web = kind==='web' || kind==='confirm-model';
  const models = packModelOptions();
  const saved = chosen || prior?.spec;
  const linked = saved && data.packParts.find(p => p.itemId===saved.itemId && p.active && p.available);
  const model = saved?.modelItemId || linked?.modelItemId;
  const modelId = models.some(item => item.value===model) && (linked || prior) ? model : '';
  const parts = packPartOptions(modelId, kind==='web');
  const current = chosen && modelId && parts.find(p=>p.value===chosen.itemId);
  return `<fieldset class="pack-line" data-pack-line><legend>샘플 파트</legend>
    ${chosen && !current ? '<small>기존 모델 또는 파트가 변경되었습니다. 다시 선택하세요.</small>' : ''}
    ${field('제품 모델', select('model', models, modelId, '', '전체 모델'))}
    ${field('파트 선택', select('itemId', parts, current?.value, 'required', parts.length ? '파트 선택' : '선택 가능한 파트 없음'))}
    <small class="panel-caption" data-part-detail${current ? '' : ' hidden'}>${escapeHtml(current?.detail || '')}</small>
    <small class="panel-caption" data-no-parts role="status"${parts.length ? ' hidden' : ''}>${noPackParts}</small>
    ${field('후보 조합명', input('bundle', chosen?.bundle || prior?.bundle, 'maxlength="80" placeholder="비우면 제품 모델명 사용"'))}
    ${field('샘플 수량 (개)', input('quantity', chosen?.quantity || 1, `type="number" min="1" max="${web ? 2 : 100000}" required`))}
    ${input('replacesId', prior?.id, 'type="hidden"')}${action('pack-remove-line', '줄 삭제', 'text')}</fieldset>`;
}
function packSamplesEditor(visit, prior = null, due = '') {
  const plan = pendingSamplePlan(visit);
  if (plan) return plan.confirmed ? planSampleDelivery(visit) : confirmSampleEditor(visit);
  if (!data.packParts.some(p => p.active && p.available)) {
    openDialog('샘플 제공 품목 없음', '기준정보에서 용기 규격과 제공 여부를 등록하세요.', data.user.role === 'admin' ? action('pack-part', '용기 규격 설정') : '');
    return;
  }
  const client = account(visit.accountId);
  const fields = `<div class="form-grid">${field('전달 방법', select('delivery', ['현장 전달', '택배', '방문 예정'], '현장 전달'))}
    ${field('전달·발송 예정일', input('plannedOn', day(), 'type="date" required'))}
    ${field('고객 평가 확인일', input('reviewOn', due >= day() ? due : shiftCalendarDate(day(), 7), 'type="date" required'))}
    ${field('택배 수령처', input('address', [client.baseAddress, client.addressDetail].filter(Boolean).join(' '), 'maxlength="300"'))}</div>
    <div data-pack-lines>${packSampleRow(prior)}</div>${action('pack-add-line', '+ 파트 추가')}`;
  openDialog(prior ? '대체 샘플 기록' : '샘플 전달 기록', visit.purpose, packForm('samples', visit, fields, '샘플 저장'));
}
function scheduledSamples(visit,task=visitSchedule(visit,true)) {
  if (!task?.visitPlan) return [];
  const entry=data.quickEntries.find(e=>e.targetKind==='visit' && e.targetId===visit.id && e.followupId===task.id);
  return sampleAppointmentTargets(visit,task,packSamplesFor(visit.id),entry?.sampleId);
}

function taskProcessRef(task) {
  const draft=draftForRequest(task);
  if (draft) return 'request|'+draft.id;
  if (!task?.visitPlan) return '';
  const visit=packVisitById(task.visitId);
  if (!visit) return task.processRef || '';
  const entry=data.quickEntries.find(e=>e.targetKind==='visit' && e.targetId===visit.id && e.followupId===task.id);
  return appointmentRef(visit,task,packSamplesFor(visit.id),entry?.sampleId);
}

function sampleTaskStep(task) {
  const visit=task.visitPlan && task.status==='대기' && packVisitById(task.visitId);
  const ref=taskProcessRef(task),phaseKey=processPhase(ref);
  if (phaseKey==='request') return {command:'quote',label:'견적 열기',id:ref.split('|')[1]};
  if (!visit || !phaseKey) return null;
  const detail={command:'pack-visit',label:'상담에서 확인',id:visit.id};
  if (!canEdit(visit) || visit.disposition!=='진행') return detail;
  if (phaseKey==='quote') {
    if (visit.quoteId) return {command:'quote',label:'견적 열기',id:visit.quoteId};
    return !packDesignPending(visit) && packSamplesFor(visit.id).some(s=>s.status==='채택')
      ? {command:'pack-quote',label:'견적 작성',id:visit.id} : detail;
  }
  if (phaseKey==='repeat' && packOrderFor(visit.id)) return {command:'pack-reorder',label:'재주문 등록',id:visit.id};
  const samples=scheduledSamples(visit,task);
  if (!samples.length) return detail;
  const eco=ecoFor(visit.id);
  const phase=sampleMilestone(samples[0]);
  if (phase==='ship' && eco?.status==='출고 대기' && eco.decisions.some(d=>d.sampleId===samples[0].id)) {
    return {command:'pack-eco-ship',label:'실제 출고 기록',id:visit.id};
  }
  const quote=data.quotes.find(q=>q.id===visit.quoteId);
  const locked=packOrderFor(visit.id) || quote && !['초안','반려'].includes(quote.status);
  if (locked && !(eco && phase==='receive')) return detail;
  if (samples.length>1) return {command:'pack-visit',label:'샘플 '+samples.length+'건 보기',id:visit.id};
  const label={ship:'발송 처리',deliver:'전달 처리',receive:'수령 확인',review:'평가 기록'}[phase];
  return {command:phase==='review'?'pack-evaluate':'pack-deliver',label,id:samples[0].id};
}

function sampleTaskAction(task) {
  const step=sampleTaskStep(task);
  return step ? action(step.command,step.label,'',step.id) : '';
}

function packAssessment(sample, deliver) {
  const visit = packVisitById(sample.visitId);
  const fields = deliver ? field('실제 전달일', input('deliveredOn', day(), 'type="date" required')) : field('고객 평가', select('status', ['채택', '변경 요청', '보류', '탈락'], sample.status, 'required', '결과 선택')) + memo('고객 의견·변경 이유', 'feedback', sample.feedback);
  const targets=scheduledSamples(visit);
  const hint=targets.some(t=>t.id===sample.id)
    ? `<p class="panel-caption">${targets.length>1?'같은 일정에 남은 샘플을 모두 처리하면 상담 일정이 완료됩니다.':deliver?'전달 확인과 함께 연결된 상담 일정이 완료됩니다.':'평가를 기록하면 상담 일정이 완료됩니다. 보류하면 다음 확인일로 변경됩니다.'}</p>` : '';
  openDialog(deliver ? '샘플 전달 확인' : '고객 평가', sample.spec.name, packForm(deliver ? 'deliver' : 'evaluate', visit, `${hint}<div class="form-grid">${fields}${field('다음 확인일', input('reviewOn', sample.reviewOn, 'type="date"'))}</div>`, '저장', `data-sample-id="${sample.id}"`) + attachmentPanel('sample',sample.id,'샘플 사진·평가 자료',canEdit(visit)));
}
function packPriceEditor(visit, order = false, due = '') {
  const quote = data.quotes.find(q => q.id === visit.quoteId);
  const samples = packSamplesFor(visit.id).filter(s => s.status === '채택');
  const rows = samples.map(s => {
    const saved = quote?.items.find(i => i.sampleId === s.id);
    if (order && !saved) return '';
    const selected = !quote || Boolean(saved);
    const qty = saved ? saved.quantity / saved.boxQty : 1;
    const master = data.catalogItems.find(i => i.id === s.itemId) || s.spec;
    const eachPrice = /^(개|낱개|ea|pcs)$/i.test(master.unit) ? master.unitPrice : '';
    const price = saved?.unitPrice ?? eachPrice;
    return `<fieldset class="pack-line" data-price-line data-sample-id="${s.id}" data-box-qty="${s.spec.boxQty}">
      <legend><label><input type="checkbox" name="included" ${selected ? 'checked' : ''}> ${escapeHtml(s.spec.name)}</label></legend>
      <small>${escapeHtml(s.spec.code)} · ${escapeHtml(s.spec.part)} · 박스당 ${s.spec.boxQty}개</small>
      ${order ? '' : field('조합명', input('bundle', saved?.bundle || s.bundle, 'maxlength="80"'))}
      ${field('박스 수', input('boxes', qty, `type="number" required min="1" max="1000000"`))}
      ${field('낱개 단가 (원)', input('unitPrice', price, `type="number" min="0" max="100000000" placeholder="낱개 기준 단가 입력" required ${order ? 'readonly' : ''}`))}
      <output data-pack-subtotal></output></fieldset>`;
  }).join('');
  const today = day();
  const extra = order ? field('발주 접수일', input('orderedOn', today, `type="date" min="${quote.acceptedOn}" max="${today}" required`)) + field('납품 요청일', input('deliveryOn', quote.poDeliveryOn || (due && (due >= today ? due : today)), 'type="date" required')) + field('발주 근거', input('reference', quote.poReference, 'required maxlength="250" placeholder="발주서 번호 또는 고객 확인 내용"'), true) : field('견적 제목', input('title', quote?.title || defaultQuoteTitle(visit.purpose), 'required maxlength="80"'), true) + field('유효일', input('validUntil', quote?.validUntil || (due >= today ? due : shiftCalendarDate(today, 14)), 'type="date" required')) + field('부가세율 (%)', input('taxRate', quote?.taxRate ?? 10, 'type="number" min="0" max="100" required')) + field('견적 수신자', select('recipient', [...(quote ? [{
    value: 'saved',
    label: '저장된 수신자 · ' + quote.customerContact
  }] : []), {
    value: 'primary',
    label: account(visit.accountId).contact
  }, ...account(visit.accountId).extraContacts.map(c => ({
    value: 'extra:' + c.contactKey,
    label: c.name
  }))], quote ? 'saved' : 'primary')) + memo('견적 조건', 'note', quote?.note);
  openDialog(order ? '초도 발주 등록' : quote?.previousId?'변경 견적 작성 · V'+quote.revision:'채택 조합 견적', visit.purpose, packForm(order ? 'order' : 'quote', visit, `${order?'':revisionEditor(quote)}<div class="form-grid">${extra}</div>${rows}<output class="pack-total" data-pack-total></output>${order?orderComparisonFields(visit):''}`, order ? '발주 확정' : '견적 초안 저장', `data-quote-id="${quote?.id || ''}" data-quote-version="${quote?.version || 0}" data-tax="${quote?.taxRate ?? 10}"`));
  if(!order) addResubmit(quote);
  packMath(dialog.querySelector('form'));
}
function packMath(form) {
  let net = 0;
  const lines=[];
  for (const row of form.querySelectorAll('[data-price-line]')) {
    const included = row.querySelector('[name="included"]').checked;
    for (const control of row.querySelectorAll('input:not([name="included"])')) control.disabled = !included;
    const qty = Number(row.querySelector('[name="boxes"]').value) * Number(row.dataset.boxQty);
    const subtotal = qty * Number(row.querySelector('[name="unitPrice"]').value);
    row.querySelector('output').textContent = included ? `${number.format(qty)}개 · 공급가 ${krw(subtotal)}` : '제외';
    if (included) { net+=subtotal; lines.push({sampleId:row.dataset.sampleId,quantity:qty}); }
  }
  const tax = Math.round(net * Number(form.elements.taxRate?.value ?? form.dataset.tax) / 100);
  if (form.dataset.packForm==='order') {
    const q=data.quotes.find(q=>q.id===form.dataset.quoteId);
    const diff=compareFirstOrder(q,lines,net+tax,data.orderPolicy);
    form.querySelector('[data-comparison]').innerHTML=orderComparison(q,diff);
    const reasons=form.querySelector('[data-variance]');
    reasons.disabled=reasons.hidden=!diff.changed || diff.requiresReview;
    form.querySelector('[type=submit]').disabled=diff.requiresReview;
  }
  updateRevisionTotal(form,net+tax);
  form.querySelector('[data-pack-total]').textContent = `공급가 ${krw(net)} · 세액 ${krw(tax)} · 합계 ${krw(net + tax)}`;
}
function packWorkItems() {
  return packExtraWork().concat(data.fieldVisits.flatMap(v => {
    if (v.disposition!=='진행') return [];
    const samples = packSamplesFor(v.id),
      context = customer(v.accountId) + ' · ' + v.purpose;
    const task = (title, due) => ({
      kind: 'pack-visit',
      id: v.id,
      owner: v.owner,
      title,
      due,
      context
    });
    const eco=ecoFor(v.id);
    const pendingNotice=eco && ['출고 완료','수령 완료'].includes(eco.status) && !eco.notifiedAt;
    const ordered=Boolean(packOrderFor(v.id));
    if (ordered && !eco) return [];
    const quote = data.quotes.find(q => q.id === v.quoteId);
    const scheduled = quickScheduledVisit(v) || data.followups.some(t=>t.visitId===v.id && t.status==='대기'
      && t.title===v.nextAction && t.owner===v.owner && t.due===v.due);
    if (!samples.length && !quote) return scheduled ? [] : [task(v.nextAction, v.due)];
    const tasks = [];
    const covered=new Set(scheduledSamples(v).map(s=>s.id));
    const reminders=new Map();
    for (const s of samples) {
      const label = s.spec.name;
      const phase=sampleMilestone(s);
      if (phase && !covered.has(s.id) && !(ordered && phase==='review')) {
        const due=sampleMilestoneDue(s);
        const key=phase+'|'+due;
        if (!reminders.has(key)) reminders.set(key,{phase,due,labels:[]});
        reminders.get(key).labels.push(label);
      }
      if (ordered) continue;
      if (['변경 요청', '제공 불가'].includes(s.status) && !samples.some(r => r.replacesId === s.id)) tasks.push(task('대체 샘플 확인 · ' + label, s.reviewOn));
    }
    for (const {phase,due,labels} of reminders.values()) {
      const title={ship:'발송 대기',deliver:'방문 전달',receive:'샘플 수령 확인',review:'고객 평가 확인'}[phase];
      tasks.push(task(title+' · '+labels[0]+(labels.length>1?' 외 '+(labels.length-1)+'건':''),due));
    }
    // A web request may only have a generated next action, without a stored
    // appointment. Do not reissue its old shipping reminder after delivery.
    const autoPlan = samples.length && generatedSamplePlan(v);
    if (pendingNotice) tasks.push(task('원문 출고 안내',eco.shippedOn));
    if (quote && (quoteWork(quote) || linkedRequest(quote))) return tasks;
    if (!quote && !ordered && !tasks.length && samples.some(s=>s.status==='채택') &&
        !packDesignPending(v) && !samples.some(sampleMilestone) && !quickScheduledVisit(v,true)) {
      return [task('채택 조합 견적 작성','')];
    }
    if (quote?.status==='승인' && !ordered) {
      const next=packNextStep(v);
      tasks.push({...task(next.title,next.due),stage:quote.acceptedOn ? packAcceptanceStage : ''});
    } else if (!ordered && (!scheduled || quote) && (!tasks.length || v.due && v.channel !== '웹 신청' && !eco)) {
      if ((!autoPlan || quote) && quote?.status !== '승인 대기') tasks.push(task(quote ? quoteNextStep(quote).title : v.nextAction, v.due));
    }
    return tasks;
  }));
}
function packMeetingSummary(week) {
  const end = shiftCalendarDate(week, 7);
  const waiting = data.fieldVisits.filter(v => v.disposition==='진행' && !packOrderFor(v.id) && packSamplesFor(v.id).some(s => s.status === '평가 대기'));
  const adopted = data.fieldVisits.filter(v => v.disposition==='진행' && !packOrderFor(v.id) && packSamplesFor(v.id).some(s => s.status === '채택'));
  const orders = data.fieldOrders.filter(o => o.orderedOn >= week && o.orderedOn < end);
  const repeats=data.packReorders.filter(o=>o.orderedOn>=week && o.orderedOn<end);
  if (!data.fieldVisits.length) return '';
  const list = (title, rows) => `<details><summary>${title} · ${rows.length}건</summary>${packVisitList(rows)}</details>`;
  return `<section class="panel operation-body"><h3>현장 영업 진행 현황</h3>${list('현재 전달 후 미회신', waiting)}
    ${list('현재 채택 후 미발주', adopted)}${list('이번 주 초도 발주 ' + krw(orders.reduce((n, o) => n + o.total, 0)), orders.map(o => packVisitById(o.visitId)))}${list('이번 주 재주문 '+krw(repeats.reduce((n,o)=>n+o.total,0)),repeats.map(o=>packVisitById(o.visitId)))}</section>`;
}
function handlePackClick(cmd, id, control) {
  if (!cmd.startsWith('pack-')) return false;
  if (ecoClick(cmd,id)) return true;
  if (packExtraAction(cmd,id)) return true;
  const visit = packVisitById(id),
    sample = data.fieldSamples.find(s => s.id === id);
  switch (cmd) {
    case 'pack-web':
      openWebSample();
      break;
    case 'pack-confirm-model':
      confirmSampleEditor(visit);
      break;
    case 'pack-new':
      packVisitEditor(id);
      break;
    case 'pack-start-samples':
      {
        const visits = data.fieldVisits.filter(v => v.accountId === id && canEdit(v) && v.disposition==='진행' && !v.quoteId);
        if (!visits.length) packVisitEditor(id, true);else openDialog('샘플을 전달할 상담 선택', customer(id), visits.map(v => action('pack-samples', escapeHtml(v.purpose), '', v.id)).join(' ') + action('pack-new', '새 방문 상담', '', id));
        break;
      }
    case 'pack-visit':
      showPackVisit(id);
      break;
    case 'pack-part':
      afterDraftCheck(dialog, () => packPartEditor(id));
      break;
    case 'pack-samples':
      packSamplesEditor(visit);
      break;
    case 'pack-replace':
      packSamplesEditor(packVisitById(sample.visitId), sample);
      break;
    case 'pack-evaluate':
      packAssessment(sample, false);
      break;
    case 'pack-unavailable':
      openDialog('샘플 제공 불가', sample.spec.name, packForm('unavailable', packVisitById(sample.visitId), `<div class="form-grid">${field('사유', input('feedback', '', 'required maxlength="500"'))}${field('대체품 확인일', input('reviewOn', day(), 'type="date" required'))}</div>`, '저장', `data-sample-id="${sample.id}"`));
      break;
    case 'pack-deliver':
      packAssessment(sample, true);
      break;
    case 'pack-quote':
      packPriceEditor(visit);
      break;
    case 'pack-receipt':
      openDialog('발주서 수령 기록',visit.purpose,packForm('receipt',visit,
        field('발주번호',input('reference','','maxlength="250" required'))+
        field('납품 요청일',input('deliveryOn','','type="date" required')),'수령 저장',`data-quote-id="${visit.quoteId}"`));
      break;
    case 'pack-order':
      packPriceEditor(visit, true);
      break;
    case 'pack-revise':
      afterDraftCheck(dialog,()=>reviseDialog(data.quotes.find(q=>q.id===visit.quoteId)));
      break;
    case 'pack-add-line':
      {
        const form = control.closest('form');
        const kind = form.dataset.packForm==='web' && form.elements.mode.value!=='지정' ? 'confirm-model' : form.dataset.packForm;
        form.querySelector('[data-pack-lines]').insertAdjacentHTML('beforeend', packSampleRow(null, kind));
      }
      break;
    case 'pack-remove-line':
      {
        const lines = dialog.querySelectorAll('[data-pack-line]');
        if (lines.length > 1) control.closest('[data-pack-line]')?.remove();
        break;
      }
    case 'pack-next': {
      const finished=visitSchedule(visit)?.status==='완료';
      openDialog(finished?'다음 행동 등록':'다음 행동 수정',visit.purpose,packForm('next',visit,`<div class="form-grid">
        ${field('다음 행동',input('nextAction',visitContactPlan(visit).title,quickActionAttrs(visit)))}
        ${field('기한',input('due',visitContactDue(visit),'type="date" required'))}</div>`,'저장'));
      break;
    }
  }
  return true;
}
document.addEventListener('input', event => {
  const target = event.target;
  if (target.name === 'packSearch') {
    packSearch = target.value;
    main.querySelector('[data-pack-results]').innerHTML = packResults();
  }
  const f = target.closest('[data-pack-form="quote"],[data-pack-form="order"],[data-pack-form="reorder"]');
  if (f) packMath(f);
});
document.addEventListener('change', event => {
  const target = event.target,
    f = target.closest('[data-pack-form]');
  if (target.name === 'packFilter') {
    packFilter = target.value;
    main.querySelector('[data-pack-results]').innerHTML = packResults();
  }
  if (!f) return;
  if (f.dataset.packForm === 'part' && target.name === 'id') {
    const itemId = target.value;
    target.value = f.dataset.id;
    afterDraftCheck(dialog, () => packPartEditor(itemId));
  }
  if (f.dataset.packForm === 'visit' && target.name === 'accountId') {
    f.elements.contact.value = account(target.value)?.contact || '';
    f.elements.contactPhone.value = account(target.value)?.contactPhone || '';
  }
  const row = target.closest('[data-pack-line]');
  if (row && target.name === 'model') refreshPackLine(row);
  if (row && target.name === 'itemId') showPackPartDetail(row);
});
document.addEventListener('submit', async event => {
  const f = event.target;
  if (!f.matches('[data-pack-form]')) return;
  event.preventDefault();
  const button = event.submitter || f.querySelector('[type="submit"]');
  if (button.disabled || f.querySelector('[data-pending]')) return;
  const kind = f.dataset.packForm;
  const v = {
    ...Object.fromEntries(new FormData(f)),
    action: kind,
    id: f.dataset.id,
    version: Number(f.dataset.version)
  };
  if(button.hasAttribute('data-resubmit')) v.resubmit=true;
  delete v.evidenceFile;
  if (['order','receipt'].includes(kind)) v.quoteId = f.dataset.quoteId;
  if (kind === 'visit') v.requestId = f.dataset.requestId;
  if (kind === 'part') v.id = f.elements.id.value;
  if (['deliver', 'evaluate', 'unavailable'].includes(kind)) v.sampleId = f.dataset.sampleId;
  if (['samples','web','confirm-model'].includes(kind)) v.lines = [...f.querySelectorAll('[data-pack-line]')].map(row => ({
    modelItemId: row.querySelector('[name="model"]').value,
    itemId: row.querySelector('[name="itemId"]').value,
    bundle: row.querySelector('[name="bundle"]').value,
    quantity: row.querySelector('[name="quantity"]').value,
    replacesId: row.querySelector('[name="replacesId"]').value
  }));
  if (['quote','order','reorder'].includes(kind)) {
    v.quoteVersion = Number(f.dataset.quoteVersion);
    v.lines = [...f.querySelectorAll('[data-price-line]')].filter(row => row.querySelector('[name="included"]').checked).map(row => ({
      sampleId: row.dataset.sampleId,
      boxes: row.querySelector('[name="boxes"]').value,
      unitPrice: row.querySelector('[name="unitPrice"]').value,
      bundle: row.querySelector('[name="bundle"]')?.value
    }));
  }
  const finish = beginPendingAction(button);
  try {
    if (kind==='eco-board' || kind==='eco-room') {
      await submitEcoIntake(f,v);
      return;
    }
    if (kind==='eco-review') v.decisions=[...f.querySelectorAll('[data-eco-line]')].map(row=>({
      itemId:row.querySelector('[name="itemId"]').value, quantity:row.querySelector('[name="quantity"]').value, reason:row.querySelector('[name="reason"]').value
    }));
    const file = f.querySelector('[data-form-file]:enabled')?.files[0];
    if (file) {
      if (!file.size || file.size>5*1024*1024) throw new Error('첨부 파일은 1바이트부터 5 MB까지 저장할 수 있습니다.');
      v.file = {name:file.name,encoded:await fileBase64(file)};
    }
    if (kind === 'web') {
      await submitWebSample(f,v);
      return;
    }
    const result = await api('/api/field-sales' + (file ? '?withFile=1' : ''), v);
    const refreshed = await refreshWorkspace();
    if (f.dataset.nextWork) {
      showDialogSave(f, refreshed, () => {}, '저장했습니다.');
      return;
    }
    if (!refreshed) return;
    if (kind === 'part') {
      dialog.close();
    } else if (kind === 'quote' || kind==='receipt') {
      showQuote(packVisitById(result.id).quoteId);
    } else if (kind === 'order' || kind === 'reorder') {
      showPackPurchase(packPurchases(packVisitById(result.id)).at(-1).id);
    } else if (kind === 'delivery-confirm') {
      showPackPurchase(v.orderId);
    } else if (kind === 'visit' && f.dataset.samples === 'true') {
      packSamplesEditor(packVisitById(result.id));
    } else {
      showPackVisit(result.id);
    }
    notify('저장했습니다.', 'success', feedback);
  } catch (error) {
    showActionError(f.querySelector('.form-error'), error);
  } finally {
    finish();
  }
});

function orderComparisonFields(v) {
  return `<section class="section-stack"><div data-comparison aria-live="polite"></div>
    <fieldset class="form-grid" data-variance>
      ${field('차이 처리',select('varianceType',orderVarianceTypes,'','required','처리 방법 선택'))}
      ${field('차이 사유',input('varianceNote','','required maxlength="300"'))}
    </fieldset>${action('pack-revise','변경 견적 작성 및 재승인','',v.id)}</section>`;
}
function orderComparison(q,diff) {
  const rows=diff.differences.map(i=>[escapeHtml(i.name),number.format(i.quantity),number.format(i.actual),i.delta?number.format(i.delta):'동일']);
  rows.push(['총액',krw(q.total),krw(q.total+diff.delta),krw(diff.delta)+' ('+diff.rate.toFixed(1)+'%)']);
  return '<h3>승인 견적과 발주 비교</h3>'+table(['품목','승인','발주','차이'],rows)+
    (diff.changed?'<p class="quote-feedback returned">'+(diff.requiresReview?'재승인 필요 · 기준을 벗어났습니다. 변경 견적을 작성해 주세요.':'수량이 변경되었습니다. 처리 방법과 사유를 입력하세요.')+'</p>':'');
}
