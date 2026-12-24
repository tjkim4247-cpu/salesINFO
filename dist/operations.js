'use strict';

const webTopics = ['용기 샘플', '기성품 견적', '맞춤 개발', '재발주', '납품·품질', '제품·도입', '견적', '기술 지원', '기타'];
const quoteStates = ['초안', '승인 대기', '승인', '반려'];
const quoteDeliveryLabels = { sending: '발송 요청 처리 중', accepted: '이메일 발송 접수', simulated: '모의 발송 완료', failed: '이메일 발송 실패', uncertain: '이메일 발송 결과 확인 필요' };
let activeQuoteFilter = '';
let quoteOwner = '';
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
  const master = data.user.role === 'admin' ? '<a class="button" href="#catalog-items">품목 마스터</a>' : '';
  return heading('견적·승인', '고객이 채택한 파트의 견적을 만들고 승인 결과를 확인하세요.', master + action('new-quote', '일반 견적 생성') + action('pack-quote-start', '채택 조합 견적 작성', 'primary')) +
    `<section class="panel"><div class="view-top"><span class="muted" data-quote-count role="status"></span><div class="filters">${input('quoteQuery', quoteQuery, 'class="filter-search" type="search" data-quote-query aria-label="견적 검색" placeholder="견적 제목, 고객사 또는 번호"')}${select('quoteOwner', owners(), quoteOwner, 'data-quote-filter aria-label="견적 담당자"', '전체 담당자')}${select('quoteFilter', [...quoteStates, packAcceptanceStage], activeQuoteFilter, 'data-quote-filter aria-label="견적 상태"', '모든 상태')}</div></div><div data-quote-results></div></section>`;
}

function quoteNextStep(quote) {
  const order = data.fieldOrders?.find(item => item.quoteId === quote.id);
  if (order) return packOrderNextStep(order);
  const deal = getRecord('deal', quote.dealId);
  if (!deal) return { title: '연결 거래 확인' };
  if (deal?.stage === '실주') return { title: '거래 종료' };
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
  const revise = { ...base, title: '견적 조건과 유효일 수정', command: edit ? visit ? 'pack-quote' : 'edit-quote' : '', id: visit?.id || quote.id };
  if (quote.status === '반려' || (quote.status === '초안' && quote.validUntil < day())) return revise;
  if (quote.status === '초안') return { ...base, title: '견적 확인 후 승인 요청', command: edit ? 'review-quote' : '' };
  if (quote.status === '승인 대기') {
    const expired = quote.validUntil < day();
    return { ...base, title: expired ? '유효일이 지난 견적 반려' : '견적 검토 후 승인·반려',
      command: hasTeamEdit() ? expired ? 'reject-quote' : 'next-quote-decision' : '' };
  }
  if (visit && quote.status === '승인') {
    return { ...base, title: quote.acceptedOn ? '발주서 확인 후 초도 발주 등록' : '고객 수락일 확인·기록',
      command: edit ? quote.acceptedOn ? 'pack-order' : 'pack-accept' : '', id: visit.id, due: visit.due };
  }
  if (quote.validUntil < day()) {
    return { ...base, title: '유효일이 지난 견적의 변경안 준비', command: edit ? visit ? 'pack-revise' : 'new-quote' : '',
      id: visit?.id || deal.id, due: day() };
  }
  return { ...base, title: '고객 수락 확인 후 수주 기록', command: edit ? 'quote-win' : '' };
}

function quoteListStage(quote) {
  const visit = data.fieldVisits.find(v => v.quoteId === quote.id);
  return visit && packStage(visit) === packAcceptanceStage ? packAcceptanceStage : quote.status;
}

function drawQuoteResults() {
  const host = main.querySelector('[data-quote-results]');
  if (!host) return;
  const term = normalizeSearch(quoteQuery.trim());
  const matches = data.quotes.filter(quote => (!activeQuoteFilter || (activeQuoteFilter === packAcceptanceStage ? quoteListStage(quote) : quote.status) === activeQuoteFilter) &&
    (!quoteOwner || quote.dealOwner === quoteOwner) &&
    (!term || [quote.title, quote.customerName, quote.dealName, quote.id].some(value => normalizeSearch(value).includes(term))));
  const requested = new Map();
  for (const event of data.quoteEvents) {
    if (event.action === '승인 요청' && !requested.has(event.quoteId)) requested.set(event.quoteId, event.date);
  }
  main.querySelector('[data-quote-count]').textContent = `견적 ${number.format(matches.length)}건`;
  host.innerHTML = table(['견적 제목', '고객사', '담당자', '상태', '총액', '최근 요청일', '유효일', '다음 업무'], matches.map(quote => [
      `${recordLink('quote', quote.id, quote.title)}<span class="row-sub">${escapeHtml(quote.dealName)}</span>`,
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
    field('견적 제목', input('title', quote?.title ?? (source ? `${source.name.slice(0, 77)} 견적` : ''), 'required maxlength="80"'), true),
    field('견적 유효일', input('validUntil', quote?.validUntil ?? (due >= day() ? due : shiftCalendarDate(day(), 14)), 'type="date" required')),
    field('부가세율 (%)', input('taxRate', quote?.taxRate ?? 10, 'type="number" min="0" max="100" step="1" required')),
  ].join('')}</div>${quoteCatalogPicker()}<div class="quote-lines" data-quote-lines>${(quote?.items || [{}]).map(quoteLine).join('')}</div>
  <div class="quote-line-actions">${action('add-line', '+ 품목 추가')}<output aria-live="polite" data-quote-total></output></div><div class="form-grid">${memo('견적 조건', 'note', quote?.note)}</div>`;
  openDialog(quote ? '견적 수정' : '견적 생성', quote?.customerName || '', operationForm('quote-editor', fields, '초안 저장', `data-id="${quote?.id || ''}" data-version="${quote?.version || ''}"`),quote?.dealOwner||source?.owner);
  refreshQuoteMath();
}

function refreshQuoteMath() {
  const editor = dialog.querySelector('[data-operation="quote-editor"]');
  if (!editor) return;
  const rows = [...editor.querySelectorAll('[data-quote-line]')];
  const net = rows.reduce((sum, line) => sum + Number(line.querySelector('[name="quantity"]').value) * Number(line.querySelector('[name="unitPrice"]').value), 0);
  const tax = Math.round(net * Number(editor.elements.taxRate.value) / 100);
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
  if (['accepted', 'simulated'].includes(delivery?.status)) return '';
  return action('confirm-quote-email', delivery ? '이메일 발송 다시 확인' : '이메일 발송', 'primary', quote.id);
}

function quoteEmailPath(id, deliveryId = '') {
  const params = new URLSearchParams({ quote: id });
  if (deliveryId) params.set('delivery', deliveryId);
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
    const draft = await api(quoteEmailPath(id));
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
      <div class="form-grid section-stack">${fields}</div>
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
  const editable = deal && canEdit(deal) && (!visit || visit.quoteId===quote.id && visit.disposition==='진행');
  const edit = editable && ['초안', '반려'].includes(quote.status) ? action(visit ? 'pack-quote' : 'edit-quote', '견적 수정', '', visit?.id || id) : '';
  const submit = editable && quote.status === '초안' ? action('review-quote', '승인 요청', 'primary', id) : '';
  const approval = hasTeamEdit() && (!visit || visit.quoteId===quote.id && visit.disposition==='진행') && quote.status === '승인 대기' ? `${action('approve-quote', '승인', 'primary', id)}${action('reject-quote', '반려', '', id)}` : '';
  const contracts = data.contracts.filter(contract => contract.quoteId === id);
  let handoff = '';
  if (visit) {
    const order = packOrderFor(visit.id);
    handoff = action('pack-visit', '상담·샘플 이력', '', visit.id);
    if (order?.quoteId === id) handoff += action('pack-purchase', '초도 발주 보기', '', order.id);
    else if (!order && editable && quote.status === '승인' && deal.stage !== '수주') {
      handoff += action(quote.acceptedOn ? 'pack-order' : 'pack-accept', quote.acceptedOn ? '초도 발주 등록' : '고객 수락 기록', 'primary', visit.id);
      if (!quote.acceptedOn && quote.validUntil < day()) handoff += action('pack-revise','변경 견적 작성','',visit.id);
    }
  } else if (editable && quote.status === '승인' && !contracts.length) {
    if (deal.stage === '수주') handoff = action('contract-from-quote', '이 견적으로 계약 등록', 'primary', id);
    else if (openDeals([deal]).length) handoff = action('quote-win', '고객 수락 기록', 'primary', id);
  }
  const print = quoteDocumentLink(quote, '견적서 보기');
  const send = editable && quote.status === '승인' ? quoteDeliveryAction(quote) : '';
  const items = quoteItemsTable(quote);
  const review = data.quoteEvents.filter(event => event.quoteId === id).map(event => ({ ...event, type: event.action, owner: event.actor, text: event.note || event.action }));
  const deliveries = data.quoteDeliveries.filter(item => item.quoteId === id).map(item => ({ date: item.updatedAt, owner: item.actor,
    deliveryId: item.id, hasPdf: item.hasPdf, hasMessage: item.hasMessage,
    type: quoteDeliveryLabels[item.status], text: [item.recipient, item.templateName ? `템플릿 ${item.templateName}` : '',
      ['failed', 'uncertain'].includes(item.status) ? item.detail : '',
      item.providerId ? `접수 번호 ${item.providerId}` : ''].filter(Boolean).join(' · '),
  }));
  const links = `${visit && visit.quoteId===quote.id ? quickLink('visit', visit) : ordinaryDeal(deal)?quickLink('deal',deal):''}${recordLink('deal', quote.dealId, '연결 거래 보기')}${contracts.map(item => ` · ${recordLink('contract', item.id, item.title)}`).join('')}`;
  const details = facts([['연결 거래', quote.dealName], ['담당자', ownerName(quote.dealOwner)], ['유효일', fullDate(quote.validUntil)],
    ...(visit ? [['고객 수락일', quote.acceptedOn || '미기록']] : []), ['다음 업무', quoteNextStep(quote).title], ['공급가액', krw(quote.net)], ['부가세 및 총액', `${krw(quote.tax)} · ${krw(quote.total)}`]]);
  const history = timeline([...deliveries, ...review], entry => {
    if (!entry.hasMessage && !entry.hasPdf) return '';
    return `<div class="quote-delivery-actions">${entry.hasMessage ? action('show-quote-email', '발송 내용 보기', 'text', entry.deliveryId) : ''}
      ${entry.hasPdf ? quotePdfLink(quote, '첨부 PDF 보기', entry.deliveryId) : ''}</div>`;
  });
  openDialog(quote.title, `${quote.customerName} · ${shortId(quote.id)}`, `${visit?.quoteId === id ? packFlowHeader(visit) : badge(quote.status)}<section class="section-stack">${links}${details}</section><section class="section-stack"><h3 class="subhead">수신 담당자</h3>${quoteRecipientDetails(savedQuoteRecipient(quote))}</section><section class="section-stack">${items}</section>${quote.note ? `<p class="note">${escapeHtml(quote.note)}</p>` : ''}<div class="form-end">${print}${edit}${submit}${approval}${handoff}${send}</div>${attachmentPanel('quote',id,'견적·고객 수락 자료',editable)}<section class="section-stack"><h3 class="subhead">견적 이력</h3>${history}</section>`,quote.dealOwner,quote.status==='승인 대기');
  if (isProposal) window.addDemoRecordPicker?.('quote', id);
}

function recordQuoteAcceptance(id) {
  const quote = data.quotes.find(item => item.id === id);
  const deal = quote && getRecord('deal', quote.dealId);
  if (quote?.status !== '승인' || !deal || !canEdit(deal) || !openDeals([deal]).length) return;
  const fields = `<p class="panel-caption">고객 수락을 확인한 뒤 거래를 수주 처리합니다. 연결된 승인 견적 ${krw(quote.total)}을 계약에 적용할 수 있습니다.</p><div class="form-grid">${field('수주 실적 금액 (만원)', input('amount', deal.amount, 'required type="number" min="1" max="99999999" step="1"'))}${field('고객 수락 메모', '<textarea name="outcome" required maxlength="1000"></textarea>', true)}</div>`;
  openDialog('고객 수락 기록', deal.name, operationForm('quote-win', fields, '수주 저장 후 계약 작성', `data-id="${id}" data-version="${deal.version}"`));
}

function reviewQuote(id, step) {
  const quote = data.quotes.find(item => item.id === id);
  if (!quote) return;
  const label = { submit: '승인 요청', approve: '견적 승인', reject: '견적 반려', decision: '견적 검토 결과 등록' }[step];
  const decision = step === 'decision'
    ? field('검토 결과', select('decision', [{ value: 'approve', label: '승인' }, { value: 'reject', label: '반려' }], 'approve', 'required')) : '';
  const text = step === 'submit' ? '<p>검토를 요청하면 검토가 끝날 때까지 견적 품목과 금액이 잠깁니다.</p>'
    : `<div class="form-grid">${decision}${field(step === 'reject' ? '반려 사유' : '검토 의견', input('reviewNote', '', `maxlength="300"${step === 'reject' ? ' required' : ''}`), true)}</div>`;
  openDialog(label, quote.title, operationForm('quote-transition', text, label, `data-id="${id}" data-version="${quote.version}" data-step="${step}"`));
}

function activeAlert(item) { return !item.readAt && !item.firstResponseAt && item.ticketStatus !== '해결'; }

function updateAlertBadge() {
  const indicator = document.querySelector('#alert-count');
  const count = data.alerts.filter(activeAlert).length;
  indicator.textContent = count > 99 ? '99+' : String(count);
  indicator.hidden = count === 0 || workspaceState !== 'ready';
  indicator.closest('a').setAttribute('aria-label', count ? `응답 기한 알림 ${count}건` : '응답 기한 알림');
}

function alertsPage() {
  const alerts = data.alerts;
  return heading('응답 기한 알림', '첫 응대까지 60분 이내인 티켓과 기한이 지난 티켓을 확인하세요.') + `<section class="panel"><div class="view-top"><span class="muted">미확인 · 응대 필요 ${alerts.filter(activeAlert).length}건</span>${data.alertsLastJob ? `<span class="muted">마지막 서버 점검 ${titleDate(data.alertsLastJob)}</span>` : ''}</div>${table(['지원 티켓', '유형', '기한', '확인'], alerts.map(alert => [
    recordLink('ticket', alert.ticketId, alert.title), badge(alert.severity === 'overdue' ? '응답 지연' : '기한 임박'), titleDate(alert.due),
    activeAlert(alert) ? action('read-alert', '읽음 처리', 'text', alert.id) : badge(alert.firstResponseAt ? '응대 완료' : '확인함'),
  ]), '받은 응답 기한 알림이 없습니다.')}</section>`;
}

async function handleOperationClick(command, id, control) {
  switch (command) {
    case 'new-quote': quoteEditor(null, id); break;
    case 'quote': showQuote(id); break;
    case 'edit-quote': quoteEditor(data.quotes.find(item => item.id === id)); break;
    case 'review-quote': reviewQuote(id, 'submit'); break;
    case 'next-quote-decision': reviewQuote(id, 'decision'); break;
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
  if (event.target.form?.dataset.operation === 'quote-email' && ['subject', 'message'].includes(event.target.name)) {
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
  if (form?.dataset.step === 'decision' && control.name === 'decision') form.elements.reviewNote.required = control.value === 'reject';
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
  const submit = form.querySelector('[type="submit"]');
  if (submit.disabled) return;
  const pendingLabel = { intake: '접수 중…', 'intake-key': '발급 중…', 'quote-win': '수주 처리 중…', 'quote-transition': '처리 중…', 'quote-email': '발송 요청 중…' }[operation];
  const finish = beginPendingAction(submit, pendingLabel);
  const errorSlot = form.querySelector('.form-error');
  errorSlot.textContent = '';
  const fields = Object.fromEntries(new FormData(form));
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
      const result = await api('/api/quotes/send', { id, version, confirmed: fields.confirmed === 'yes', ...draft, template });
      const refreshed = await refreshWorkspace();
      const showResult = refreshed && form.isConnected && dialog.open;
      if (showResult) showQuote(id);
      const output = showResult ? dialog.querySelector('[data-dialog-feedback]') : feedback;
      notify(result.detail, ['accepted', 'simulated'].includes(result.status) ? 'success' : 'error', output);
    } else if (operation === 'quote-win') {
      const quote = data.quotes.find(item => item.id === id);
      const deal = quote && getRecord('deal', quote.dealId);
      if (!deal) throw new Error('연결 거래를 다시 열어 주세요.');
      await api('/api/records', { action: 'update', kind: 'deal', id: deal.id, version,
        values: { ...deal, ...fields, stage: '수주', next: '' } });
      showDialogSave(form, await refreshWorkspace(), () => contractEditor(null, deal.id, id), '고객 수락을 기록하고 거래를 수주 처리했습니다.');
    } else {
      const items = [...form.querySelectorAll('[data-quote-line]')].map(line => {
        const { savedIndex, catalogId, catalogVersion } = line.dataset;
        const item = { quantity: line.querySelector('[name="quantity"]').value, unitPrice: line.querySelector('[name="unitPrice"]').value };
        if (savedIndex !== undefined) return { ...item, savedIndex: Number(savedIndex) };
        if (catalogId) return { ...item, catalogId, catalogVersion: Number(catalogVersion) };
        return { ...item, name: line.querySelector('[name="itemName"]').value };
      });
      const action = operation === 'quote-editor' ? id ? 'edit' : 'create' : form.dataset.step === 'decision' ? fields.decision : form.dataset.step;
      const quote = await api('/api/quotes', { action, id, version, values: { ...fields, items } });
      const message = { submit: '견적 승인을 요청했습니다.', approve: '견적을 승인했습니다.', reject: '견적을 반려했습니다.' }[action] || '견적을 저장했습니다.';
      showDialogSave(form, await refreshWorkspace(), () => showQuote(quote.id), message);
    }
  } catch (error) {
    showActionError(errorSlot, error);
  } finally { finish(); }
});

setInterval(async () => {
  if (workspaceState !== 'ready' || document.hidden || dialog.open) return;
  try {
    const { alerts } = await api('/api/alerts');
    const changed = JSON.stringify(alerts) !== JSON.stringify(data.alerts);
    data.alerts = alerts;
    if (changed && currentRoute() === 'alerts' && !main.contains(document.activeElement)) render();
    else updateAlertBadge();
  } catch { /* The manual refresh control remains available if a poll fails. */ }
}, 60000);
