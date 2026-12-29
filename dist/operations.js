'use strict';

const webTopics = ['용기 샘플', '기성품 견적', '맞춤 개발', '재발주', '납품·품질', '제품·도입', '견적', '기술 지원', '기타'];
const quoteStates = ['초안', '승인 대기', '승인', '반려'];
const quoteDeliveryLabels = { sending: '발송 요청 처리 중', accepted: '이메일 발송 접수', simulated: '모의 발송 완료', failed: '이메일 발송 실패', uncertain: '이메일 발송 결과 확인 필요' };
let activeQuoteFilter = '';
let quoteOwner = '';
let quoteViewer = '';
let quoteQuery = '';
const appliedQuoteEmailTemplates = new WeakMap();

function krw(value) { return `${number.format(value)}원`; }

function operationForm(type, contents, label, attributes = '') {
  return `<form data-operation="${type}" ${attributes}>${contents}<p class="form-error" role="alert"></p><div class="form-end"><button class="button primary" type="submit">${label}</button></div></form>`;
}

function intakePage() {
  const topicSelect = select('topic', webTopics, '', 'required', '문의 유형 선택');
  const form = operationForm('intake', `<div class="form-grid">${[
    field('회사명', input('company', '', 'required maxlength="65"')),
    field('이름', input('name', '', 'required maxlength="65"')),
    field('이메일', input('email', '', 'type="email" required maxlength="120"')),
    field('문의 유형', topicSelect), field('연락처',input('phone','','type="tel" maxlength="60"')), field('포장 용도',input('application','','maxlength="80"')), packDemandFields(),
    field('문의 내용', '<textarea name="note" required maxlength="1000"></textarea>', true),
  ].join('')}</div>`, '문의 접수');
  const admin = data.user.role === 'admin';
  const integration = admin && !isProposal ? `<section class="panel operation-panel">${panelHead('외부 웹사이트 연동', '외부 문의 폼의 서버에서 비공개 접수 API로 제출할 수 있습니다.')}<div class="operation-body"><code>POST /api/web-inquiries</code><p class="panel-caption">에코두레 자동 수신은 향후 연동 대상입니다. 연결할 때는 서버에서 발급한 연동 키와 원문 게시글 번호를 사용합니다.</p>${action('intake-key', data.intakeKeyConfigured ? '연동 키 교체' : '연동 키 발급')}</div></section>` : '';
  return heading('웹 문의', '접수한 문의는 리드로 저장되고 유형별 담당자에게 자동 배정됩니다.',
    admin ? '<a class="button" href="#inquiry-routing">웹 문의 배정 규칙</a>' : '') +
    ecoInbox() + `<div class="operations-grid"><section class="panel operation-panel">${panelHead('일반 문의 양식', '회신받을 이메일과 문의 내용을 입력하세요.')}<div class="operation-body">${action('pack-web','용기 샘플 신청 접수')}${form}</div></section>${integration}</div>`;
}

function inquiryRoutingPage() {
  const title = '웹 문의 배정 규칙';
  if (data.user.role !== 'admin') return heading(title, '관리자 권한이 필요합니다.');
  const assigned = new Map(data.inquiryRoutes.map(rule => [rule.topic, rule.owner]));
  const roster = owners();
  const routeOptions = ['기본', ...webTopics].map((topic, index) => {
    const label = topic === '기본' ? '기본 담당자' : topic;
    const fallback = topic === '기본' ? '관리자 자동 배정' : '기본 담당자에게 배정';
    return field(label, select(`route-${index}`, roster, assigned.get(topic), '', fallback));
  }).join('');
  return heading(title, '문의 유형에 맞는 담당자가 없으면 기본 담당자에게 배정됩니다.',
    '<a class="button" href="#intake">웹 문의</a>') +
    `<section class="panel operation-panel"><div class="operation-body">${operationForm('routes',
      `<div class="form-grid">${routeOptions}</div>`, '배정 규칙 저장')}</div></section>`;
}

function quotesPage() {
  if (quoteViewer!==data.user.id) {
    quoteViewer=data.user.id;
    quoteOwner=hasTeamEdit()?'':data.user.id;
    activeQuoteFilter=hasTeamEdit()?'내 검토함':'';
    quoteQuery='';
  }
  const scopes=hasTeamEdit()?['내 검토함','재승인 요청','24시간 이상 대기']:['전달 필요','회신 대기'];
  const master = data.user.role === 'admin' ? '<a class="button" href="#catalog-items">품목 마스터</a>' : '';
  return heading('견적·승인', '담당자와 상태로 견적을 찾고 다음 업무를 처리하세요.', master + (hasTeamEdit()?action('order-policy','발주 재승인 기준'):'') + action('new-quote', '일반 견적 생성') + action('pack-quote-start', '채택 조합 견적 작성', 'primary')) +
    `<section class="panel"><div class="view-top"><span class="muted" data-quote-count role="status"></span><div class="filters">${input('quoteQuery', quoteQuery, 'class="filter-search" type="search" data-quote-query aria-label="견적 검색" placeholder="견적 제목, 고객사 또는 번호"')}${select('quoteOwner', owners(), quoteOwner, 'data-quote-filter aria-label="견적 담당자"', '전체 담당자')}${select('quoteFilter', [...scopes,...quoteStates, packAcceptanceStage], activeQuoteFilter, 'data-quote-filter aria-label="견적 상태"', '모든 상태')}</div></div><div data-quote-results></div></section>`;
}

function quoteNextStep(quote) {
  if (!currentQuote(quote)) return {title:'이전 승인본 · 조회 및 출력'};
  const order = data.fieldOrders?.find(item => item.quoteId === quote.id);
  if (order) return packOrderNextStep(order);
  const deal = getRecord('deal', quote.dealId);
  if (!deal) return { title: '연결 거래 확인' };
  if (deal?.stage === '실주') return { title: '거래 무산 처리 완료' };
  const visit = data.fieldVisits.find(item => item.dealId === deal.id);
  if (visit?.quoteId && visit.quoteId !== quote.id) return { title: '이전 견적 · 최신 견적 확인' };
  if (visit?.disposition === '보류') return packNextStep(visit);
  if (visit?.disposition === '종료') return { title: '상담 종료' };
  const base = { due: quote.validUntil, owner: deal.owner, dealId: deal.id, id: quote.id };
  const edit = canEdit(deal);
  if (deal.stage === '수주') {
    const currentContract = data.contracts.filter(item => item.dealId === deal.id).sort(byNewest('createdAt'))[0];
    if (currentContract) return contractNextStep(currentContract);
    return { ...base, title: '계약 등록', command: edit ? 'new-contract' : '', id: deal.id, due: deal.close };
  }
  const accepted=acceptedWork(quote);
  if (accepted) return {...base,title:accepted.title,due:accepted.due,command:'quote'};
  const revise = { ...base, title: '견적 조건과 유효일 수정', command: edit ? visit ? 'pack-quote' : 'edit-quote' : '', id: visit?.id || quote.id };
  if (quote.status==='승인 대기') {
    const info=approvalInfo(quote);
    const title=canReviewQuote(quote) ? quote.validUntil<day()?'유효일 경과 · 반려 검토':info.retry?'변경 내용 검토':'견적 검토'
      : (info.retry?'매니저 재검토 대기':'매니저 검토 대기')+(reviewerId(quote)?' · '+info.reviewer:'');
    return {...base,title,command:'quote'};
  }
  if(quote.dealOwner!==data.user.id) {
    const title=quote.status==='반려'?'담당자 수정 대기':quote.status==='초안'?'담당자 작성 중':
      quote.acceptedOn?'고객 수락 완료':deliveryStep(quote).state==='전달 필요'?'승인 완료 · 담당자 전달 대기':deliveryStep(quote).state;
    return {...base,title,command:'quote'};
  }
  if (quote.status==='반려') return {...revise,title:'반려 · 수정 및 재요청'};
  if (quote.status === '초안' && quote.validUntil < day()) return revise;
  if (quote.status === '초안') return { ...base, title: quote.previousId||quoteLog(quote,'반려').length?'재승인 요청':'견적 확인 후 승인 요청', command:'quote' };
  if (quote.status==='승인' && liveQuote(quote)) {
    const step=deliveryStep(quote);
    return {...base,title:step.title,command:'quote',due:step.date?.slice(0,10)||day()};
  }
  return {...base,title:'견적 확인',command:'quote'};
}

function quoteListStage(quote) {
  const visit = data.fieldVisits.find(v => v.quoteId === quote.id);
  return visit && packStage(visit) === packAcceptanceStage ? packAcceptanceStage : quote.status;
}

function drawQuoteResults() {
  const host = main.querySelector('[data-quote-results]');
  if (!host) return;
  const term = normalizeSearch(quoteQuery.trim());
  const inbox=['내 검토함','재승인 요청','24시간 이상 대기'].includes(activeQuoteFilter);
  const source=inbox?reviewQueue():data.quotes.filter(currentQuote);
  const matches = source.filter(quote => matchesQuoteFilter(quote,activeQuoteFilter) &&
    (!quoteOwner || quote.dealOwner === quoteOwner) &&
    (!term || [quote.title, quote.customerName, quote.dealName, quote.id].some(value => normalizeSearch(value).includes(term))));
  const requested = new Map();
  for (const event of data.quoteEvents) {
    if (event.action === '승인 요청' && !requested.has(event.quoteId)) requested.set(event.quoteId, event.date);
  }
  main.querySelector('[data-quote-count]').textContent = `견적 ${number.format(matches.length)}건`;
  host.innerHTML = table(['견적 제목', '고객사', '담당자', '상태', '총액', '최근 요청일', '유효일', '다음 업무'], matches.map(quote => [
      `${recordLink('quote', quote.id, quoteDisplayName(quote))} ${badge('V'+quote.revision+' 최신')}${quoteRowNote(quote)}${quoteVersions(quote)}`,
      escapeHtml(quote.customerName), escapeHtml(ownerName(quote.dealOwner)), badge(quoteListStage(quote)), krw(quote.total), titleDate(requested.get(quote.id)),
      escapeHtml(fullDate(quote.validUntil)), nextStepCell(quoteNextStep(quote), 'quote', quote.id, false),
    ]), '조건에 맞는 견적이 없습니다.', ['총액']);
}

function quoteLine(item = {}, savedIndex) {
  const master = Boolean(item.catalogId);
  const source = !master ? '' : savedIndex !== undefined ? ` data-saved-index="${savedIndex}"`
    : ` data-catalog-id="${escapeHtml(item.catalogId)}" data-catalog-version="${item.catalogVersion}"`;
  return `<fieldset class="quote-line" data-quote-line${source}><legend>${master ? `${escapeHtml(item.code)} · 단위 ${escapeHtml(item.unit)}` : '견적 품목'}</legend><div class="quote-line-grid">
    ${field('품목명', input('itemName', item.name, `required maxlength="80"${master ? ' readonly' : ''}`))}
    ${field('수량', input('quantity', item.quantity ?? 1, 'type="number" min="1" max="100000000" step="1" required'))}
    ${field('단가 (원)', input('unitPrice', item.unitPrice ?? '', 'type="number" min="0" max="100000000" step="1" required'))}
    ${action('remove-line', '삭제')}
    </div></fieldset>`;
}

function quoteCatalogItems(form) {
  const filters = form && {
    query: form.elements.catalogSearch.value,
    categoryId: form.elements.catalogCategory.value,
    unitId: form.elements.catalogUnit.value,
  };
  return filterCatalogItems(data.catalogItems.filter(item => item.active), filters);
}

function quoteCatalogOptions(items) {
  return items.map(item => ({
    value: item.id, label: `${item.code} · ${item.name} · ${krw(item.unitPrice)} / ${item.unit}`,
  }));
}

function quoteCatalogPicker() {
  const items = quoteCatalogItems();
  if (!items.length) return '<p class="panel-caption">품목 마스터에 사용 중인 품목을 등록하면 견적에 불러올 수 있습니다.</p>';
  const filter = 'data-quote-catalog-filter';
  return `<fieldset class="quote-template-panel section-stack"><legend>품목 마스터에서 추가</legend>
  <div class="quote-catalog-filters">
    ${field('품목 검색', input('catalogSearch', '', 'type="search" placeholder="품목 코드, 품목명 또는 분류"'))}
    ${field('품목 분류', select('catalogCategory', catalogFilterChoices('category', items), '', filter, '전체 분류'))}
    ${field('판매 단위', select('catalogUnit', catalogFilterChoices('unit', items), '', filter, '전체 판매 단위'))}
  </div>
  <div class="quote-catalog-picker">
    ${field('마스터 품목', select('catalogItem', quoteCatalogOptions(items), '', '', '품목 선택'))}
    ${action('add-catalog-quote-line', '견적에 추가')}
  </div></fieldset>`;
}

function refreshQuoteCatalogPicker(form) {
  const choices = quoteCatalogOptions(quoteCatalogItems(form));
  const picker = form.elements.catalogItem;
  picker.innerHTML = options(choices, picker.value, choices.length ? '품목 선택' : '조건에 맞는 품목 없음');
  picker.disabled = !choices.length;
}

function addCatalogQuoteLine(control) {
  if (control.disabled) return;
  const form = control.form;
  const selected = quoteCatalogItems(form).find(item => item.id === form.elements.catalogItem.value);
  if (!selected) return;
  const item = { ...selected, catalogId: selected.id, catalogVersion: selected.version };
  const lines = form.querySelector('[data-quote-lines]');
  const first = lines.firstElementChild;
  if (lines.children.length === 1 && !first.querySelector('[name="itemName"]').value.trim() && !first.querySelector('[name="unitPrice"]').value) {
    item.quantity = first.querySelector('[name="quantity"]').value;
    first.outerHTML = quoteLine(item);
  } else {
    lines.insertAdjacentHTML('beforeend', quoteLine(item));
  }
  form.elements.catalogItem.value = '';
  form.querySelector('.form-error').textContent = '';
  refreshQuoteMath();
  lines.lastElementChild.querySelector('[name="quantity"]').focus();
}

function savedQuoteRecipient(quote) {
  return { name: quote.customerContact, duty: quote.recipientDuty, position: quote.recipientPosition,
    phone: quote.recipientPhone, email: quote.recipientEmail };
}

function quoteRecipients(quote, dealId) {
  const client = account(getRecord('deal', dealId)?.accountId);
  const choices = quote ? [{ value: 'saved', label: [`${quote.customerContact} (저장된 정보)`, quote.recipientDuty].filter(Boolean).join(' · '), ...savedQuoteRecipient(quote) }] : [];
  if (!client) return choices;
  return [...choices,
    { value: 'primary', label: `${client.contact} · 대표 연락처`, name: client.contact, duty: '대표 연락처',
      position: client.contactPosition, phone: client.contactPhone, email: client.email },
    ...client.extraContacts.map(contact => ({ ...contact, value: `extra:${contact.contactKey}`, duty: contact.responsibility,
      label: [contact.name, contact.responsibility || '추가 연락처', contact.position].filter(Boolean).join(' · ') })),
  ];
}

function quoteRecipientDetails(recipient) {
  return facts([['이름', recipient.name], ['담당 업무', recipient.duty], ['직책', recipient.position],
    ['전화번호', recipient.phone], ['이메일', recipient.email]]);
}

function quoteRecipientFields(quote, dealId) {
  const choices = quoteRecipients(quote, dealId);
  const first = choices[0];
  return `${field('수신 담당자', select('recipient', choices, first?.value || '', first ? 'required' : 'disabled',
    first ? '' : '거래를 먼저 선택하세요'))}<div class="quote-recipient-preview" data-quote-recipient-preview aria-live="polite">${first ? quoteRecipientDetails(first) : ''}</div>`;
}

function quoteEditor(quote, dealId = '', due = '') {
  const ownedDeals = data.deals.filter(d=>!data.fieldVisits.some(v=>v.dealId===d.id) && !data.packReorders.some(o=>o.dealId===d.id)).filter(deal => canEdit(deal));
  if (!quote && !ownedDeals.length) {
    openDialog('거래를 먼저 등록해 주세요', '', `<p class="panel-caption">견적은 담당 거래에 연결됩니다.</p><div class="form-end">${action('new-deal', '거래 등록', 'primary')}</div>`);
    return;
  }
  const deals = ownedDeals.map(deal => ({ value: deal.id, label: `${deal.name} · ${customer(deal.accountId)}` }));
  const source = quote ? null : getRecord('deal', dealId);
  const fields = `<div class="form-grid">${[
    quote ? '' : field('연결 거래', select('dealId', deals, dealId, 'required', '거래 선택'), true),
    `<div class="full" data-quote-recipient-fields>${quoteRecipientFields(quote, quote?.dealId || dealId)}</div>`,
    field('견적 제목', input('title', quote?.title ?? (source ? defaultQuoteTitle(source.name) : ''), 'required maxlength="80"'), true),
    field('견적 유효일', input('validUntil', quote?.validUntil ?? (due >= day() ? due : shiftCalendarDate(day(), 14)), 'type="date" required')),
    field('부가세율 (%)', input('taxRate', quote?.taxRate ?? 10, 'type="number" min="0" max="100" step="1" required')),
  ].join('')}</div>${quoteCatalogPicker()}<div class="quote-lines" data-quote-lines>${(quote?.items || [{}]).map(quoteLine).join('')}</div>
  <div class="quote-line-actions">${action('add-line', '+ 품목 추가')}<output aria-live="polite" data-quote-total></output></div><div class="form-grid">${memo('견적 조건', 'note', quote?.note)}</div>`;
  openDialog(quote?.previousId?'변경 견적 작성 · V'+quote.revision:quote ? '견적 수정' : '견적 생성', quote?.customerName || '', operationForm('quote-editor', revisionEditor(quote)+fields, '초안 저장', `data-id="${quote?.id || ''}" data-version="${quote?.version || ''}"`),quote?.dealOwner||source?.owner);
  addResubmit(quote);
  refreshQuoteMath();
}

function refreshQuoteMath() {
  const editor = dialog.querySelector('[data-operation="quote-editor"]');
  if (!editor) return;
  const rows = [...editor.querySelectorAll('[data-quote-line]')];
  const net = rows.reduce((sum, line) => sum + Number(line.querySelector('[name="quantity"]').value) * Number(line.querySelector('[name="unitPrice"]').value), 0);
  const tax = Math.round(net * Number(editor.elements.taxRate.value) / 100);
  updateRevisionTotal(editor,net+tax);
  editor.querySelector('[data-quote-total]').textContent = `공급가 ${krw(net)} · 세액 ${krw(tax)} · 합계 ${krw(net + tax)}`;
  rows.forEach(row => { row.querySelector('[data-action="remove-line"]').disabled = rows.length === 1; });
  editor.querySelector('[data-action="add-line"]').disabled = rows.length >= 20;
  const addCatalog = editor.querySelector('[data-action="add-catalog-quote-line"]');
  if (addCatalog) addCatalog.disabled = rows.length >= 20 || !editor.elements.catalogItem.value;
}

function quoteDocumentLink(quote, label) {
  return `<a class="button" href="/quotes/${quote.id}/print" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function quotePdfLink(quote, label, deliveryId = '') {
  const query = deliveryId ? `?delivery=${encodeURIComponent(deliveryId)}` : '';
  const styling = deliveryId ? '' : ' class="button"';
  return `<a${styling} href="/quotes/${quote.id}/pdf${query}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

function quoteDeliveryAction(quote) {
  if (!quote.recipientEmail) return '<p class="panel-caption">견적서에 저장된 수신 이메일이 없습니다.</p>';
  if (data.quoteMailMode === 'unconfigured') return '<p class="panel-caption">이메일 발송을 사용하려면 Resend 설정이 필요합니다.</p>';
  const delivery = data.quoteDeliveries.find(item => item.quoteId === quote.id && item.mode === data.quoteMailMode);
  if (['accepted', 'simulated'].includes(delivery?.status)) return action('confirm-quote-email','이메일 재전달','',quote.id);
  return action('confirm-quote-email', delivery ? '이메일 발송 다시 확인' : '이메일 발송', 'primary', quote.id);
}

function quoteEmailPath(id, deliveryId = '') {
  const params = new URLSearchParams({ quote: id });
  if (deliveryId) params.set('delivery', deliveryId);
  else {
    const last=data.quoteDeliveries.find(d=>d.quoteId===id && d.mode===data.quoteMailMode && d.status!=='failed');
    if (last && ['accepted','simulated'].includes(last.status)) params.set('resendOf',last.id);
  }
  return `/api/quotes/email?${params}`;
}

function quoteEmailTemplateTokenHelp() {
  return '<p class="panel-caption">자동으로 채울 위치에 <code>{{고객사명}}</code>, <code>{{수신 담당자}}</code>, <code>{{견적 금액}}</code>을 넣으세요.</p>';
}

function quoteEmailTemplateLabel(template) {
  return `${template.name} · ${template.kind === 'shared' ? '공용 템플릿' : '개인 템플릿'}`;
}

function markAppliedQuoteEmailTemplate(form, template) {
  if (!template) return;
  const { id, version, deliveryId } = template;
  appliedQuoteEmailTemplates.set(form, deliveryId ? { deliveryId } : { id, version });
  const caption = form.querySelector('[data-applied-quote-template]');
  caption.textContent = `적용한 템플릿 · ${quoteEmailTemplateLabel(template)}`;
  caption.hidden = false;
}

function quoteEmailTemplateFields(templates, sharedTemplates, defaultTemplateId) {
  const group = (label, records) => records.length ? `<optgroup label="${label}">${options(records.map(item => ({ value: item.id, label: item.name })), defaultTemplateId)}</optgroup>` : '';
  const choices = group('공용 템플릿', sharedTemplates) + group('내 템플릿', templates);
  const picker = `<select class="select" name="mailTemplate"><option value="">템플릿 선택</option>${choices}</select>`;
  return `<fieldset class="quote-template-panel section-stack"><legend>이메일 템플릿</legend>
    <div class="quote-template-controls">
      ${field('템플릿', picker)}
      ${action('apply-quote-email-template', '적용')}${action('new-quote-email-template', '템플릿으로 저장')}
    </div>
    <div class="quote-template-editor" data-quote-template-editor hidden>
      ${quoteEmailTemplateTokenHelp()}
      <div class="form-grid">
        ${field('템플릿 이름', input('templateName', '', 'maxlength="80"'), true)}
        ${field('템플릿 제목', input('templateSubject', '', 'maxlength="180"'), true)}
        ${field('템플릿 본문', '<textarea name="templateMessage" rows="6" maxlength="4000"></textarea>', true)}
      </div>
      <div class="quote-delivery-actions">${action('save-quote-email-template', '저장', 'primary')}${action('close-quote-email-template', '취소')}</div>
    </div></fieldset>`;
}

function setQuoteEmailTemplateEditor(form, open) {
  const editor = form.querySelector('[data-quote-template-editor]');
  if (open && editor.hidden) {
    const { subject, message, templateName, templateSubject, templateMessage } = form.elements;
    templateName.value = '';
    templateSubject.value = subject.value === subject.defaultValue ? '[{{고객사명}}] 견적 검토 요청' : subject.value;
    templateMessage.value = message.value === message.defaultValue
      ? '안녕하세요, {{수신 담당자}}님.\n\n{{고객사명}} 견적서를 첨부합니다.\n견적 총액은 {{견적 금액}}입니다.\n\n검토 부탁드립니다. 감사합니다.'
      : message.value;
  }
  editor.hidden = !open;
  form.querySelector('[type="submit"]').disabled = open;
  form.querySelector('[data-action="apply-quote-email-template"]').disabled = open;
  if (open) form.elements.templateName.focus();
}

async function saveQuoteEmailTemplate(control) {
  const form = control.form;
  const { templateName, templateSubject, templateMessage, mailTemplate } = form.elements;
  const finish = beginPendingAction(control);
  try {
    const template = await api('/api/quotes/email-templates', {
      name: templateName.value, subject: templateSubject.value, message: templateMessage.value,
    });
    if (!control.isConnected || !dialog.open) return;
    let personal = mailTemplate.querySelector('optgroup[label="내 템플릿"]');
    if (!personal) {
      personal = document.createElement('optgroup');
      personal.label = '내 템플릿';
      mailTemplate.append(personal);
    }
    personal.append(new Option(template.name, template.id));
    mailTemplate.value = template.id;
    setQuoteEmailTemplateEditor(form, false);
    mailTemplate.focus();
    notify('이메일 템플릿을 저장했습니다. 적용을 누르면 현재 이메일에 불러옵니다.', 'success');
  } catch (error) {
    if (control.isConnected && dialog.open) notify(error.message, 'error');
  } finally { finish(); }
}

async function applyQuoteEmailTemplate(control) {
  const form = control.form;
  const { mailTemplate, subject, message, confirmed } = form.elements;
  const submit = form.querySelector('[type="submit"]');
  if (control.disabled || submit.disabled) return;
  if (!mailTemplate.value) {
    mailTemplate.focus();
    notify('적용할 이메일 템플릿을 선택해 주세요.', 'error');
    return;
  }
  const finish = beginPendingAction(control, '적용 중…');
  const editorButton = form.querySelector('[data-action="new-quote-email-template"]');
  const choice = mailTemplate.selectedOptions[0];
  editorButton.disabled = true;
  mailTemplate.disabled = true;
  submit.disabled = true;
  try {
    const draft = await api(`${quoteEmailPath(form.dataset.id)}&template=${encodeURIComponent(choice.value)}`);
    if (!control.isConnected || !dialog.open) return;
    subject.value = draft.subject;
    message.value = draft.message;
    markAppliedQuoteEmailTemplate(form, draft.template);
    confirmed.checked = false;
    notify('템플릿을 적용했습니다. 제목과 본문을 확인하고 수정할 수 있습니다.', 'success');
  } catch (error) {
    if (control.isConnected && dialog.open) {
      if (error.status === 404) {
        const group = choice.parentElement;
        choice.remove();
        if (group?.matches('optgroup') && !group.children.length) group.remove();
        mailTemplate.value = '';
      }
      notify(error.message, 'error');
    }
  } finally {
    submit.disabled = false;
    mailTemplate.disabled = false;
    editorButton.disabled = false;
    finish();
  }
}

async function confirmQuoteEmail(id, control) {
  const quote = data.quotes.find(item => item.id === id);
  if (quote?.status !== '승인' || !quote.recipientEmail || data.quoteMailMode === 'unconfigured') return;
  const simulated = data.quoteMailMode === 'simulation';
  const finish = beginPendingAction(control, '불러오는 중…');
  try {
    const path=quoteEmailPath(id);
    const draft = await api(path);
    const resendOf=draft.resendOf||new URL(path,location.href).searchParams.get('resendOf')||'';
    if (!control.isConnected || !dialog.open) return;
    const readonly = draft.locked ? ' readonly' : '';
    const fields = field('이메일 제목', input('subject', draft.subject, `maxlength="180" required${readonly}`), true)
      + (draft.legacy ? '<p class="panel-caption full">이전 요청에 사용한 견적 양식으로 발송 결과를 확인합니다.</p>'
        : field('이메일 본문', `<textarea name="message" rows="8" maxlength="4000" required${readonly}></textarea>`, true));
    openDialog(simulated ? '견적서 모의 발송' : '견적서 이메일 발송', quote.title, operationForm('quote-email', `
      ${simulated ? '<p class="note">로컬 모의 발송입니다. 발송 결과는 견적 이력에 기록됩니다.</p>' : ''}
      ${facts([['고객사', quote.customerName], ['수신 담당자', quote.customerContact], ['수신 이메일', quote.recipientEmail], ['견적 총액', krw(quote.total)], ['유효일', fullDate(quote.validUntil)]])}
      ${draft.locked ? '' : quoteEmailTemplateFields(draft.templates, draft.sharedTemplates, draft.defaultTemplateId)}
      <p class="panel-caption" data-applied-quote-template aria-live="polite" hidden></p>
      ${draft.defaultTemplateUnavailable ? '<p class="panel-caption">이 견적에 기본 템플릿을 적용할 수 없어 표준 안내 문구를 사용했습니다.</p>' : ''}
      <div class="form-grid section-stack">${input('resendOf',resendOf,'type="hidden"')}${draft.locked?input('sendTo',draft.sendTo||quote.recipientEmail,'type="hidden"'):scheduleDelivery(quote,true)}${fields}</div>
      ${draft.locked && !draft.legacy ? '<p class="panel-caption">이전 요청에 저장된 제목과 본문으로 발송 결과를 확인합니다.</p>' : ''}
      <div class="section-stack">${quotePdfLink(quote, '발송할 PDF 미리보기')}</div>
      <label class="check-field"><input type="checkbox" name="confirmed" value="yes" required> 수신자, 이메일 내용과 PDF 견적서를 확인했습니다.</label>`,
      draft.locked ? '발송 결과 다시 확인' : simulated ? '모의 발송' : '견적서 발송',
      `data-id="${quote.id}" data-version="${quote.version}"${draft.legacy ? ' data-legacy-mail' : ''}`));
    const form = dialog.querySelector('[data-operation="quote-email"]');
    const message = form.elements.message;
    if (message) message.defaultValue = draft.message;
    markAppliedQuoteEmailTemplate(form, draft.template);
  } catch (error) {
    notify(error.message, 'error', control.isConnected ? dialog.querySelector('[data-dialog-feedback]') : feedback);
  } finally { finish(); }
}

async function showQuoteEmail(id, control) {
  const delivery = data.quoteDeliveries.find(item => item.id === id);
  const quote = delivery && data.quotes.find(item => item.id === delivery.quoteId);
  if (!quote) return;
  const finish = beginPendingAction(control, '불러오는 중…');
  try {
    const saved = await api(quoteEmailPath(quote.id, id));
    if (!control.isConnected || !dialog.open) return;
    const source = saved.template ? `<details class="quote-template-panel section-stack">
      <summary>발송 당시 템플릿 원문</summary>
      <div class="section-stack"><h3 class="subhead">템플릿 제목</h3><p class="note">${escapeHtml(saved.template.subject)}</p>
      <h3 class="subhead">템플릿 본문</h3><div class="note">${escapeHtml(saved.template.message)}</div></div>
    </details>` : '';
    const templateLabel = saved.template ? quoteEmailTemplateLabel(saved.template) : '기록 없음';
    openDialog('발송 이메일', quote.title, `${facts([['발송 상태', quoteDeliveryLabels[saved.status]], ['수신 이메일', saved.recipient], ['발송 당시 템플릿', templateLabel]])}
      <section class="section-stack"><h3 class="subhead">이메일 제목</h3><p class="note">${escapeHtml(saved.subject)}</p>
      <h3 class="subhead">이메일 본문</h3><div class="note">${escapeHtml(saved.message)}</div>
      ${saved.hasPdf ? quotePdfLink(quote, '첨부 PDF 보기', id) : ''}</section>
      ${source}
      <div class="form-end">${action('quote', '견적 이력으로 돌아가기', '', quote.id)}</div>`);
  } catch (error) {
    notify(error.message, 'error', control.isConnected ? dialog.querySelector('[data-dialog-feedback]') : feedback);
  } finally { finish(); }
}

function quoteItemsTable(quote) {
  return table(['품목', '수량', '단가', '품목 금액'], quote.items.map(item => [
    `${escapeHtml(item.name)}${item.catalogId ? `<span class="row-sub">${escapeHtml(item.code)} · 단위 ${escapeHtml(item.unit)}${item.boxQty?' · '+escapeHtml(item.bundle)+' · 박스당 '+number.format(item.boxQty)+'개':''}${item.designRevision?' · 고객 확정 '+item.designRevision+'차':''}</span>` : ''}`,
    number.format(item.quantity) + (item.boxQty ? `개 · ${number.format(item.quantity / item.boxQty)}박스` : ''), krw(item.unitPrice), krw(item.quantity * item.unitPrice),
  ]));
}

function dealQuoteSummary(quote) {
  return `<article class="deal-quote">
    <header class="deal-quote-header"><h4>${recordLink('quote', quote.id, quote.title)}</h4>${badge(quote.status)}</header>
    ${quoteItemsTable(quote)}
    <dl class="deal-quote-amounts">
      <div><dt>공급가액</dt><dd>${krw(quote.net)}</dd></div>
      <div><dt>부가세</dt><dd>${krw(quote.tax)}</dd></div>
      <div><dt>견적 총액</dt><dd><strong>${krw(quote.total)}</strong></dd></div>
    </dl>
  </article>`;
}

function showQuote(id) {
  const quote = data.quotes.find(item => item.id === id);
  if (!quote) return;
  const deal = getRecord('deal', quote.dealId);
  const visit = data.fieldVisits.find(v => v.dealId === quote.dealId);
  const editable = currentQuote(quote) && deal && canEdit(deal) && (!visit || visit.quoteId===quote.id && visit.disposition==='진행');
  const edit = editable && ['초안', '반려'].includes(quote.status) ? action(visit ? 'pack-quote' : 'edit-quote', '견적 수정', '', visit?.id || id) : '';
  const submit = editable && quote.status === '초안' ? action('review-quote',quote.previousId||quoteLog(quote,'반려').length?'재승인 요청':'승인 요청','primary',id) : '';
  const approval = canReviewQuote(quote) && liveQuote(quote) && (!visit || visit.quoteId===quote.id && visit.disposition==='진행') && quote.status === '승인 대기' ? `${action('reject-quote','반려','',id)}${quote.validUntil>=day()?action('approve-quote','승인','primary',id):''}` : '';
  const contracts = data.contracts.filter(contract => contract.quoteId === id);
  let handoff = '';
  if (visit) {
    const order = packOrderFor(visit.id);
    handoff = action('pack-visit', '상담·샘플 이력', '', visit.id);
    if (order?.quoteId === id) handoff += action('pack-purchase', '초도 발주 보기', '', order.id);
    else if (!order && editable && quote.status === '승인' && deal.stage !== '수주') {
      if (quote.acceptedOn) handoff += (quote.poReference?'':action('pack-receipt','발주서 수령 기록','',visit.id))+action('pack-order','초도 발주 등록','primary',visit.id)+action('quote-revise','변경 견적 작성','',id);
    }
  } else if (editable && quote.status === '승인' && !contracts.length) {
    if (deal.stage === '수주') handoff = action('contract-from-quote', '이 견적으로 계약 등록', 'primary', id);
    else if (quote.acceptedOn && openDeals([deal]).length) handoff = quote.winBasis==='계약 체결'?action('contract-from-quote','계약 체결 및 수주','primary',id):action('quote-win','수주 등록','primary',id);
  }
  const print = quoteDocumentLink(quote, '견적서 보기');
  const send = editable && quote.status === '승인' ? deliveryActions(quote,visit) : '';
  const items = quoteItemsTable(quote);
  const review = data.quoteEvents.filter(event => event.quoteId === id && !['요청 업무 연결','검토 지정'].includes(event.action)).map(event => ({ ...event, type: event.action, owner: event.actor, text: event.note || event.action }));
  const deliveries = data.quoteDeliveries.filter(item => item.quoteId === id).map(item => ({ date: item.updatedAt, owner: item.actor,
    deliveryId: item.id, hasPdf: item.hasPdf, hasMessage: item.hasMessage,
    type: quoteDeliveryLabels[item.status], text: [item.recipient,item.replyDue&&'회신 예정 '+item.replyDue,item.deliveryNote, item.templateName ? `템플릿 ${item.templateName}` : '',
      ['failed', 'uncertain'].includes(item.status) ? item.detail : '',
      item.providerId ? `접수 번호 ${item.providerId}` : ''].filter(Boolean).join(' · '),
  }));
  const links = `${approval?'':visit && visit.quoteId===quote.id ? quickLink('visit', visit) : ordinaryDeal(deal)?quickLink('deal',deal):''}${recordLink('deal', quote.dealId, '연결 거래 보기')}${contracts.map(item => ` · ${recordLink('contract', item.id, item.title)}`).join('')}`;
  const details = facts([['원본 견적번호',quote.rootId||id],['연결 거래', quote.dealName], ['담당자', ownerName(quote.dealOwner)], ['유효일', fullDate(quote.validUntil)],
    ['고객 수락일',quote.acceptedOn||'미기록'],['수주 기준',visit?'초도 발주 확정':quote.winBasis||'구매 확정 또는 계약 체결'], ['다음 업무', quoteNextStep(quote).title], ['공급가액', krw(quote.net)], ['부가세 및 총액', `${krw(quote.tax)} · ${krw(quote.total)}`]]);
  const history = timeline([...deliveries, ...review], entry => {
    if (!entry.hasMessage && !entry.hasPdf) return '';
    return `<div class="quote-delivery-actions">${entry.hasMessage ? action('show-quote-email', '발송 내용 보기', 'text', entry.deliveryId) : ''}
      ${entry.hasPdf ? quotePdfLink(quote, '첨부 PDF 보기', entry.deliveryId) : ''}</div>`;
  });
  const related=visit?action('pack-visit','상담·샘플 이력','',visit.id):'';
  const controls=handoff.replace(related,'');
  const deliveryFirst=send && deliveryStep(quote).state==='전달 필요';
  const waiting=send && !deliveryFirst && deliveryStep(quote).state!=='재검토';
  const email=send && deliveryStep(quote).state!=='재검토'?quoteDeliveryAction(quote):'';
  const next=deliveryFirst?email+send:waiting?send:controls;
  const secondary=deliveryFirst?controls:waiting?
    action('quote-revise','변경 견적 작성','',id)+action('hand-delivery','외부 재전달 기록','',id)+email:send;
  openDialog(quoteDisplayName(quote), `${quote.customerName} · ${shortId(quote.rootId||quote.id)} V${quote.revision}`, `
    <div class="quote-review" data-quote-view="${escapeHtml(quote.id)}">
      ${quoteHeading(quote)}${quoteVersions(quote)}${revisionComparison(quote)}${quoteFeedback(quote)}${quoteContact(quote)}
      <section class="section-stack">${items}
        <strong>공급가 ${krw(quote.net)} · 부가세 ${krw(quote.tax)}</strong>
        <p class="note">${escapeHtml(quote.note||'별도 조건 없음')}</p>
      </section>
      <details><summary>거래 및 상담 정보</summary>${links}${related}${details}</details>
      <details><summary>수신 담당자 · ${escapeHtml(quote.customerContact)}</summary>${quoteRecipientDetails(savedQuoteRecipient(quote))}</details>
      ${attachmentPanel('quote',id,'견적·고객 수락 자료',editable)}
      <details><summary>견적 이력 · ${review.length+deliveries.length}건</summary>${history}</details>
      ${secondary?`<div class="form-end quote-send">${secondary}</div>`:''}
      <div class="form-end quote-actions">${print}${edit}${submit}${approval}${next}</div>
    </div>`,quote.dealOwner,quote.status==='승인 대기');
  if (isProposal) window.addDemoRecordPicker?.('quote', id);
}

function recordQuoteAcceptance(id) {
  const quote = data.quotes.find(item => item.id === id);
  const deal = quote && getRecord('deal', quote.dealId);
  if (quote?.status !== '승인' || !deal || !canEdit(deal) || !openDeals([deal]).length) return;
  if (!quote.acceptedOn) return;
  const expected=Math.round(deal.amount*10000);
  const note=quoteLog(quote,'고객 회신')[0]?.note||'';
  const fields=facts([['기존 예상금액',krw(expected)],['수주 실적 금액',krw(quote.total)],['예상 대비',deltaLabel(quote.total-expected)]])+
    memo('구매 확정 근거','outcome',note.slice(0,1000));
  openDialog('구매 확정 · 수주 등록',deal.name,operationForm('quote-win',fields,'수주 저장 후 계약 작성',`data-id="${id}" data-version="${quote.version}" data-deal-version="${deal.version}"`));

}

function reviewQuote(id, step) {
  const quote = data.quotes.find(item => item.id === id);
  if (!quote) return;
  const label = { submit: quote.previousId||quoteLog(quote,'반려').length?'재승인 요청':'승인 요청', approve: '견적 승인', reject: '견적 반려' }[step];
  if (!label || step!=='submit' && !canReviewQuote(quote)) return;
  const text = step === 'submit' ? requestControls(quote)
    : field(step==='reject'?'반려 사유 (필수)':'검토 의견',input('reviewNote','',`maxlength="300"${step==='reject'?' required':''}`),true);
  openDialog(label, quote.title, operationForm('quote-transition', quoteHeading(quote)+revisionComparison(quote)+text, label, `data-id="${id}" data-version="${quote.version}" data-step="${step}"`));
}

function awaitingResponse(item) { return !item.firstResponseAt && item.ticketStatus !== '해결'; }
function activeAlert(item) { return !item.readAt && awaitingResponse(item); }

function alertSummary() {
  const today=day();
  // Approval requests have no deadline. Tickets have their own warning window
  // and acknowledgement, so neither belongs in the personal due list.
  const due=workdayItems(today).filter(t=>t.owner===data.user.id && t.kind!=='ticket' &&
    t.due && t.due.slice(0,10)<=today).sort(compareWorkdayDates);
  const reviews=reviewQueue().length;
  const unread=data.alerts.filter(activeAlert).length;
  return {today,due,reviews,unread,count:due.length+reviews+unread};
}

function updateAlertBadge() {
  const indicator = document.querySelector('#alert-count');
  const summary=workspaceState==='ready' ? alertSummary() : null;
  const tasks=summary ? summary.reviews+personalQuoteAlerts().length : 0;
  const menu=document.querySelector('.sidebar a[href="#quotes"]');
  if(menu){
    menu.querySelector('.quote-count')?.remove();
    if(tasks) menu.insertAdjacentHTML('beforeend','<span class="quote-count">'+tasks+'</span>');
  }
  const count = summary?.count || 0;
  indicator.textContent = count > 99 ? '99+' : String(count);
  indicator.hidden = count === 0;
  indicator.closest('a').setAttribute('aria-label', count ? `업무 알림 ${count}건` : '업무 알림');
}

function ticketAlertTable(alerts) {
  return table(['지원 티켓', '유형', '기한', '확인'],alerts.map(alert=>[
    recordLink('ticket',alert.ticketId,alert.title),badge(alert.severity==='overdue'?'응답 지연':'기한 임박'),titleDate(alert.due),
    activeAlert(alert) ? action('read-alert','읽음 처리','text',alert.id)
      : badge(awaitingResponse(alert)?'확인함 · 응대 대기':alert.firstResponseAt?'응대 완료':'해결'),
  ]),'응대 대기 중인 티켓 알림이 없습니다.');
}

function alertsPage() {
  const {today,due,reviews,unread,count}=alertSummary();
  const open=data.alerts.filter(awaitingResponse);
  const closed=data.alerts.filter(a=>!awaitingResponse(a));
  const items=due.map(t=>({...t,period:t.due<today?'overdue':'today'}));
  return heading('업무 알림',`처리할 알림 ${count}건 · 오늘까지 내 업무 ${due.length}건 · 검토할 견적 ${reviews}건 · 미확인 티켓 ${unread}건`) +
    `<section class="panel workday-panel"><div class="view-top"><h2>오늘까지 내 업무 ${due.length}건</h2><a href="#workday" data-my-workday>오늘 할 일</a></div>
      ${workdayRows(items,'오늘까지 처리할 내 업무가 없습니다.',false,false)}</section>` +
    approvalPanel({reviewsOnly:true}) +
    `<section class="panel ticket-inbox"><div class="view-top"><h2>티켓 응대 대기 ${open.length}건</h2>
      <span class="muted">미확인 ${unread}건 · 읽음 ${open.length-unread}건</span></div>
      <p class="panel-caption">읽음 처리한 티켓도 첫 응대나 해결 전까지 대기 목록에 남습니다.</p>
      ${ticketAlertTable(open)}
      ${closed.length?`<details><summary>처리한 티켓 ${closed.length}건</summary>${ticketAlertTable(closed)}</details>`:''}
      ${data.alertsLastJob ? `<span class="muted">마지막 서버 점검 ${titleDate(data.alertsLastJob)}</span>` : ''}
    </section>`;
}

async function handleOperationClick(command, id, control) {
  switch (command) {
    case 'new-quote': quoteEditor(null, id); break;
    case 'quote': afterDraftCheck(dialog,()=>showQuote(id)); break;
    case 'order-policy': {
      const fields=field('품목 수량 또는 총액 변동률 (%)',input('percent',data.orderPolicy.percent,'type="number" min="0" max="100" required'))+
        field('품목당 최소 주문수량 (개)',input('minimum',data.orderPolicy.minimum,'type="number" min="0" max="100000000" required'));
      openDialog('발주 재승인 기준','초도 발주 · 전체 담당자 공통',operationForm('order-policy',
        '<p>승인 수량과 다르면 품목별 수량 또는 총액 변동률이 기준 이상이거나 최소 수량 미만일 때 변경 견적을 승인받습니다. 0은 해당 조건을 끕니다. 단가 변경은 항상 재승인이 필요합니다.</p><div class="form-grid">'+fields+'</div>','기준 저장'));
      break;
    }
    case 'quote-revise': reviseDialog(data.quotes.find(q=>q.id===id)); break;
    case 'hand-delivery': handDelivery(id); break;
    case 'edit-quote': quoteEditor(data.quotes.find(item => item.id === id)); break;
    case 'review-quote': reviewQuote(id, 'submit'); break;
    case 'confirm-quote-email': await confirmQuoteEmail(id, control); break;
    case 'new-quote-email-template': setQuoteEmailTemplateEditor(control.form, true); break;
    case 'close-quote-email-template': {
      setQuoteEmailTemplateEditor(control.form, false);
      control.form.querySelector('[data-action="new-quote-email-template"]').focus();
      break;
    }
    case 'save-quote-email-template': await saveQuoteEmailTemplate(control); break;
    case 'apply-quote-email-template': await applyQuoteEmailTemplate(control); break;
    case 'show-quote-email': await showQuoteEmail(id, control); break;
    case 'approve-quote': reviewQuote(id, 'approve'); break;
    case 'reject-quote': reviewQuote(id, 'reject'); break;
    case 'quote-win': recordQuoteAcceptance(id); break;
    case 'contract-from-quote': {
      const quote = data.quotes.find(item => item.id === id);
      if (quote?.status === '승인') contractEditor(null, quote.dealId, quote.id);
      break;
    }
    case 'intake-key':
      openDialog('웹 문의 연동 키', '', operationForm('intake-key', `<p>${data.intakeKeyConfigured ? '새 키를 만들면 기존 키는 즉시 만료됩니다.' : '서버 간 연동에서 사용할 전용 키를 발급합니다.'} 발급된 키는 이 화면에서 한 번 표시됩니다.</p>`, '연동 키 발급'));
      break;
    case 'add-line': dialog.querySelector('[data-quote-lines]').insertAdjacentHTML('beforeend', quoteLine()); refreshQuoteMath(); break;
    case 'add-catalog-quote-line': addCatalogQuoteLine(control); break;
    case 'remove-line': control.closest('[data-quote-line]').remove(); refreshQuoteMath(); break;
    case 'read-alert': {
      if (control.disabled) return true;
      const finish = beginPendingAction(control, '처리 중…');
      try {
        await api('/api/alerts', { id });
        await refreshWorkspace();
        notify('알림을 읽음 처리했습니다.', 'success', feedback);
      } catch (error) { notify(error.message, 'error', feedback); }
      finally { finish(); }
      break;
    }
    default: return false;
  }
  return true;
}

document.addEventListener('input', event => {
  if (event.target.form?.dataset.operation === 'quote-editor') {
    const { name, form } = event.target;
    if (name === 'catalogSearch') refreshQuoteCatalogPicker(form);
    refreshQuoteMath();
  }
  if (event.target.form?.dataset.operation === 'quote-email' && ['subject','message','sendTo'].includes(event.target.name)) {
    event.target.form.elements.confirmed.checked = false;
  }
  if (event.target.hasAttribute('data-quote-query')) {
    quoteQuery = event.target.value;
    drawQuoteResults();
  }
});

document.addEventListener('change', event => {
  const control = event.target;
  const form = control.form;
  if (form?.dataset.operation === 'quote-editor') {
    if (control.hasAttribute('data-quote-catalog-filter')) {
      refreshQuoteCatalogPicker(form);
      refreshQuoteMath();
    } else if (control.name === 'catalogItem') refreshQuoteMath();
    if (control.name === 'dealId') form.querySelector('[data-quote-recipient-fields]').innerHTML = quoteRecipientFields(null, control.value);
    if (control.name === 'recipient') {
      const quote = data.quotes.find(item => item.id === form.dataset.id);
      const recipient = quoteRecipients(quote, quote?.dealId || form.elements.dealId?.value).find(item => item.value === control.value);
      form.querySelector('[data-quote-recipient-preview]').innerHTML = recipient ? quoteRecipientDetails(recipient) : '';
    }
    return;
  }
  if (!control.hasAttribute('data-quote-filter')) return;
  if (control.name === 'quoteOwner') quoteOwner = control.value;
  else activeQuoteFilter = control.value;
  drawQuoteResults();
});

document.addEventListener('submit', async event => {
  const form = event.target;
  const operation = form.dataset.operation;
  if (!operation) return;
  event.preventDefault();
  const submit = event.submitter || form.querySelector('[type="submit"]');
  if (submit.disabled || form.querySelector('[data-pending]')) return;
  const pendingLabel = { intake: '접수 중…', 'intake-key': '발급 중…', 'quote-win': '수주 처리 중…', 'quote-transition': '처리 중…', 'quote-email': '발송 요청 중…' }[operation];
  const finish = beginPendingAction(submit, pendingLabel);
  const errorSlot = form.querySelector('.form-error');
  errorSlot.textContent = '';
  const fields = Object.fromEntries(new FormData(form));
  if(submit.hasAttribute('data-resubmit')) fields.resubmit=true;
  const id = form.dataset.id;
  const version = Number(form.dataset.version);
  try {
    if (operation === 'intake') {
      form.dataset.submission ||= crypto.randomUUID();
      const receipt = await api('/api/web-inquiries', { ...fields, submissionId: form.dataset.submission });
      rememberForm(form);
      await refreshWorkspace();
      const lead = getRecord('lead', receipt.id);
      openDialog('문의를 접수했습니다', shortId(receipt.id), `<p>${lead ? `${escapeHtml(ownerName(lead.owner))} 담당자에게 배정했습니다.` : '영업 워크스페이스에 문의를 저장했습니다.'}</p><div class="form-end">${recordLink('lead', receipt.id, '등록된 리드 보기')}</div>`);
    } else if (operation === 'routes') {
      const mapping = Object.fromEntries(['기본', ...webTopics].map((topic, index) => [topic, fields[`route-${index}`]]));
      await api('/api/inquiry-routes', { mapping });
      rememberForm(form);
      await refreshWorkspace();
      notify('담당자 배정 규칙을 저장했습니다.', 'success', feedback);
    } else if (operation === 'intake-key') {
      const { key } = await api('/api/intake-key', {});
      await refreshWorkspace();
      openDialog('웹 문의 연동 키 발급 완료', '', `<p>외부 웹사이트 서버의 비밀 설정에 저장하세요.</p>${field('연동 키', input('key', key, 'readonly autocomplete="off"'))}`);
    } else if (operation === 'quote-email') {
      const draft = form.hasAttribute('data-legacy-mail') ? {} : { subject: fields.subject, message: fields.message };
      const template = appliedQuoteEmailTemplates.get(form);
      const result = await api('/api/quotes/send', { ...fields,id, version, confirmed: fields.confirmed === 'yes', ...draft, template });
      const refreshed = await refreshWorkspace();
      const showResult = refreshed && form.isConnected && dialog.open;
      if (showResult) showQuote(id);
      const output = showResult ? dialog.querySelector('[data-dialog-feedback]') : feedback;
      notify(result.detail, ['accepted', 'simulated'].includes(result.status) ? 'success' : 'error', output);
    } else if(operation==='quote-revision') {
      const result=await api('/api/quotes',{id,version,action:'revise',values:fields});
      showDialogSave(form,await refreshWorkspace(),()=>editRevision(data.quotes.find(q=>q.id===result.id)),'변경 견적을 만들었습니다.');
    } else if(operation==='order-policy') {
      await api('/api/quotes',{action:'order-policy',values:fields});
      showDialogSave(form,await refreshWorkspace(),()=>dialog.close(),'발주 기준을 저장했습니다.');
    } else if (operation==='quote-reply') {
      const file=form.elements.evidenceFile?.files[0];
      delete fields.evidenceFile;
      if (file) {
        if (!file.size || file.size>5*1024*1024) throw new Error('첨부 파일은 1바이트부터 5 MB까지 저장할 수 있습니다.');
        fields.file={name:file.name,encoded:await fileBase64(file)};
      }
      fields.placeOrder=submit.hasAttribute('data-place-order');
      const result=await api('/api/quotes'+(file?'?withFile=1':''),{id,version,action:'reply',values:fields});
      showDialogSave(form,await refreshWorkspace(),()=>{
        if (result.id!==id) editRevision(data.quotes.find(q=>q.id===result.id));
        else if(fields.placeOrder) showPackPurchase(data.fieldOrders.find(o=>o.quoteId===id).id);
        else showQuote(id);
      },fields.placeOrder?'수락과 발주를 등록하고 수주를 확정했습니다.':fields.replyResult===missedReply?'연락 시도와 재연락 일정을 저장했습니다.':'회신 결과와 다음 업무를 저장했습니다.');
    } else if (operation === 'quote-win') {
      const quote = data.quotes.find(item => item.id === id);
      const deal = quote && getRecord('deal', quote.dealId);
      if (!deal) throw new Error('연결 거래를 다시 열어 주세요.');
      await api('/api/quotes',{id,version,action:'win',values:{...fields,dealVersion:Number(form.dataset.dealVersion)}});
      showDialogSave(form, await refreshWorkspace(), () => contractEditor(null, deal.id, id), '고객 수락을 기록하고 거래를 수주 처리했습니다.');
    } else {
      const items = [...form.querySelectorAll('[data-quote-line]')].map(line => {
        const { savedIndex, catalogId, catalogVersion } = line.dataset;
        const item = { quantity: line.querySelector('[name="quantity"]').value, unitPrice: line.querySelector('[name="unitPrice"]').value };
        if (savedIndex !== undefined) return { ...item, savedIndex: Number(savedIndex) };
        if (catalogId) return { ...item, catalogId, catalogVersion: Number(catalogVersion) };
        return { ...item, name: line.querySelector('[name="itemName"]').value };
      });
      const action = operation === 'quote-editor' ? id ? 'edit' : 'create' : form.dataset.step;
      const quote = await api('/api/quotes', { action, id, version, values: { ...fields, items } });
      const message = fields.resubmit ? '재승인을 요청했습니다.' : { deliver:'고객 전달을 기록했습니다.', submit: '견적 승인을 요청했습니다.', approve: '견적을 승인했습니다.', reject: '견적을 반려했습니다.' }[action] || '견적을 저장했습니다.';
      showDialogSave(form, await refreshWorkspace(), () => showQuote(quote.id), message);
    }
  } catch (error) {
    showActionError(errorSlot, error);
  } finally { finish(); }
});

setInterval(async () => {
  if (workspaceState !== 'ready' || document.hidden || dialog.open) return;
  try {
    const snapshot=data;
    const { alerts } = await api('/api/alerts');
    if (data!==snapshot || workspaceLoads || workspaceState!=='ready' || dialog.open) return;
    const changed = JSON.stringify(alerts) !== JSON.stringify(data.alerts);
    data.alerts = alerts;
    if (changed && currentRoute()==='alerts' && !document.querySelector('[data-pending]')) render();
    else updateAlertBadge();
  } catch { /* The manual refresh control remains available if a poll fails. */ }
}, 60000);
