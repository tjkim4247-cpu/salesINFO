'use strict';

const csvTemplates = {
  account: '회사명,대표연락처,이메일,업종\r\n예시 기업,홍길동,contact@example.com,IT 서비스\r\n',
  lead: '회사명,이름,이메일,다음연락일,문의내용,연락처,포장용도,관심모델,월사용량,공급희망일\r\n예시 기업,홍길동,contact@example.com,2027-01-15,샘플 요청,,배달 도시락,몸체와 투명 뚜껑,4000,2027-02-01\r\n',
};
let adminPreview = null;
const catalogFilters = { query: '', status: '', categoryId: '', unitId: '' };
const catalogImportPreviews = new WeakMap();
const catalogHistoryFields = { unitPrice: '기본 판매 단가', active: '사용 상태' };
const catalogHistoryHeaders = ['변경 시각 (한국 시간)', '변경자', '변경 방식', '변경 항목', '변경 전', '변경 후'];
const sharedQuoteTemplatesPath = '/api/admin/quote-email-templates';
let sharedQuoteTemplates = [];
const referenceMasterViews = {
  duty: { label: '담당 업무', nameLabel: '담당 업무명', records: 'contactDuties', route: 'contact-duties', limit: 120,
    caption: '고객사 추가 연락처에서 사용할 담당 업무를 관리하세요.' },
  position: { label: '직책', nameLabel: '직책명', records: 'contactPositions', route: 'contact-positions', limit: 80,
    caption: '고객사의 대표 연락처와 추가 연락처에서 사용할 직책을 관리하세요.' },
  category: { label: '품목 분류', nameLabel: '분류명', records: 'catalogCategories', route: 'catalog-categories', limit: 60,
    caption: '품목 마스터에서 선택할 분류를 관리하세요. 사용 중지한 분류는 기존 품목에서 확인할 수 있습니다.' },
  unit: { label: '판매 단위', nameLabel: '단위명', records: 'catalogUnits', route: 'catalog-units', limit: 20,
    caption: '품목 마스터에서 선택할 판매 단위를 관리하세요. 사용 중지한 단위는 기존 품목에서 확인할 수 있습니다.' },
};

function adminPage() {
  if (data.user.role !== 'admin') return heading('운영 관리', '관리자 권한이 필요합니다.');
  return heading('운영 관리', '고객 데이터 이관, 복구용 백업과 관리자 작업 기록을 관리하세요.',
    '<a class="button" href="#enrollment">회사 도메인·가입 승인</a>') +
    `<div class="operations-grid"><section class="panel operation-panel">${panelHead('CSV 가져오기', '고객사와 리드를 한 번에 최대 100행까지 추가할 수 있습니다.')}<div class="operation-body">
      <form id="admin-import-form"><div class="form-grid">${field('기록 유형', select('kind', [{ value: 'account', label: '고객사' }, { value: 'lead', label: '리드' }], 'account'))}${field('CSV 파일', '<input name="csv" type="file" accept=".csv,text/csv" required>', true)}</div>
      <p class="panel-caption">UTF-8 CSV 양식을 사용하세요. 중복 행은 건너뜁니다.</p><p class="form-error" role="alert"></p><div class="form-end">${action('csv-template', 'CSV 양식 받기')}<button class="button primary" type="submit">미리보기</button></div></form>
      <div id="admin-import-results" aria-live="polite"></div></div></section>
    <section class="panel operation-panel">${panelHead('복구용 백업', '업무 기록과 연결 정보가 포함된 복구용 JSON 파일을 내려받습니다.')}<div class="operation-body"><a class="button primary" href="${crmPath('/api/admin/backup')}" download>복구용 백업 받기</a><p class="panel-caption">백업에는 고객 정보가 들어 있습니다. 접근을 제한한 위치에 보관하세요.</p></div></section></div>
    <section class="panel">${panelHead('관리자 작업 기록', '최근 50건의 가져오기, 내보내기와 설정 변경입니다.', action('admin-refresh', '기록 새로고침', 'text'))}<div id="admin-status" aria-live="polite"><p class="empty">운영 기록을 불러오는 중입니다.</p></div></section>`;
}

function referenceMasterPage(kind) {
  const { label, nameLabel, records, caption } = referenceMasterViews[kind];
  const title = `${label} 마스터`;
  if (data.user.role !== 'admin') return heading(title, '관리자 권한이 필요합니다.');
  const rows = data[records].map(item => [
    recordLink(`edit-reference-${kind}`, item.id, item.name), workflowBadge(item.active ? '사용 중' : '사용 중지'),
  ]);
  return heading(title, caption, action('add-reference-master', `+ ${label} 등록`, 'primary', kind)) +
    `<section class="panel">${table([nameLabel, '사용 상태'], rows, '등록된 항목이 없습니다.')}</section>`;
}

function referenceMasterEditor(kind, item) {
  const { label, nameLabel, limit } = referenceMasterViews[kind];
  const fields = field(nameLabel, input('name', item?.name, `required maxlength="${limit}"`), true) + (item
    ? field('사용 상태', select('active', [{ value: 'yes', label: '사용 중' }, { value: 'no', label: '사용 중지' }], item.active ? 'yes' : 'no'), true) : '');
  openDialog(`${label} ${item ? '수정' : '등록'}`, '',
    `<form data-reference-master="${kind}" data-id="${escapeHtml(item?.id || '')}" data-version="${item?.version ?? 0}">
      <div class="form-grid">${fields}</div><p class="form-error" role="alert"></p>
      <div class="form-end">${action('close', '닫기')}<button class="button primary" type="submit">${item ? '저장' : '등록'}</button></div>
    </form>`);
}

function sharedQuoteTemplatesPage() {
  const title = '견적 이메일 템플릿';
  if (data.user.role !== 'admin') return heading(title, '관리자 권한이 필요합니다.');
  return heading(title, '공용 문구를 관리하고 발송 화면에 자동으로 채울 기본 템플릿 하나를 지정하세요.',
    action('add-shared-quote-template', '+ 템플릿 등록', 'primary')) +
    '<section class="panel" data-shared-quote-templates><p class="empty" role="status">이메일 템플릿을 불러오는 중입니다.</p></section>';
}

async function refreshSharedQuoteTemplates(view = main.querySelector('[data-shared-quote-templates]')) {
  if (!view) return false;
  try {
    const { templates } = await api(sharedQuoteTemplatesPath);
    if (!view.isConnected) return true;
    sharedQuoteTemplates = templates;
    const rows = templates.map(item => {
      const defaultControl = item.isDefault ? `<span class="badge blue">기본</span> ${action('clear-default-quote-template', '해제', 'text', item.id)}`
        : item.active ? action('set-default-quote-template', '기본으로 지정', 'text', item.id) : '—';
      return [recordLink('edit-shared-quote-template', item.id, item.name), defaultControl, workflowBadge(item.active ? '사용 중' : '사용 중지'),
        escapeHtml(item.subject), titleDate(item.updatedAt)];
    });
    view.innerHTML = table(['템플릿 이름', '기본 템플릿', '사용 상태', '이메일 제목', '변경 시각'], rows, '등록된 공용 이메일 템플릿이 없습니다.');
    return true;
  } catch (error) {
    if (view.isConnected) view.textContent = error.message;
    return false;
  }
}

async function changeDefaultQuoteTemplate(control, id, enabled) {
  if (control.disabled) return;
  const finish = beginPendingAction(control);
  try {
    await api(`${sharedQuoteTemplatesPath}/default`, { id, enabled });
    const refreshed = await refreshSharedQuoteTemplates();
    const notice = enabled ? '기본 템플릿으로 지정했습니다.' : '기본 템플릿 지정을 해제했습니다.';
    notify(refreshed ? notice : `${notice} 목록을 새로고침해 주세요.`, 'success', feedback);
  } catch (error) {
    await refreshSharedQuoteTemplates();
    notify(error.message, 'error', feedback);
  } finally { finish(); }
}

function sharedQuoteTemplateEditor(item) {
  const state = item ? field('사용 상태', select('active', [{ value: 'yes', label: '사용 중' }, { value: 'no', label: '사용 중지' }],
    item.active ? 'yes' : 'no'), true) : '';
  openDialog(item ? '견적 이메일 템플릿 수정' : '견적 이메일 템플릿 등록', '',
    `<form data-shared-quote-template="${escapeHtml(item?.id || '')}" data-version="${item?.version ?? 0}">
      ${quoteEmailTemplateTokenHelp()}
      <div class="form-grid">
        ${field('템플릿 이름', input('name', item?.name, 'required maxlength="80"'), true)}
        ${field('이메일 제목', input('subject', item?.subject, 'required maxlength="180"'), true)}
        ${field('이메일 본문', '<textarea name="message" rows="7" required maxlength="4000"></textarea>', true)}
        ${state}
      </div><p class="form-error" role="alert"></p>
      <div class="form-end">${action('close', '닫기')}<button class="button primary" type="submit">${item ? '저장' : '등록'}</button></div>
    </form>`);
  dialog.querySelector('[name="message"]').value = item?.message ?? '';
}

function filterCatalogItems(items, { query = '', categoryId = '', unitId = '' } = {}) {
  const search = normalizeSearch(query.trim());
  return items.filter(item => (!categoryId || item.categoryId === categoryId) && (!unitId || item.unitId === unitId)
    && (!search || [item.code, item.name, item.category].some(value => normalizeSearch(value).includes(search))));
}

function catalogFilterChoices(kind, items) {
  const assignedIds = items && new Set(items.map(item => item[`${kind}Id`]));
  return data[referenceMasterViews[kind].records].filter(entry => !assignedIds || assignedIds.has(entry.id))
    .map(entry => ({ value: entry.id, label: entry.name }));
}

function catalogItemsTable(priceOnly = currentRoute() === 'catalog-prices') {
  const { query, status } = catalogFilters;
  const items = filterCatalogItems(data.catalogItems, priceOnly ? { query } : catalogFilters)
    .filter(item => !status || String(item.active) === status);
  return table(['품목 코드', '품목명', '분류', '판매 단위', '기본 판매 단가', '상태', '이력'], items.map(item => [
    escapeHtml(item.code), priceOnly ? escapeHtml(item.name) : recordLink('edit-catalog-item', item.id, item.name), escapeHtml(item.category || '—'), escapeHtml(item.unit),
    priceOnly ? `${krw(item.unitPrice)} ${action('edit-catalog-price', '단가 수정', 'text', item.id)}` : krw(item.unitPrice),
    workflowBadge(item.active ? '사용 중' : '사용 중지'), recordLink('show-catalog-history', item.id, '변경 이력'),
  ]), '조건에 맞는 품목이 없습니다.');
}

function filterCatalogHistory(history, { query, changeType, actor, from, to }) {
  const search = normalizeSearch(query?.trim() || '');
  return history.flatMap(event => {
    const day = event.changedAt.slice(0, 10);
    if ((actor && actor !== event.actorId) || (from && day < from) || (to && day > to)) return [];
    if (search && ![event.code, event.name].some(value => normalizeSearch(value || '').includes(search))) return [];
    return Object.entries(catalogHistoryFields).flatMap(([key, label]) => {
      const before = event[`${key}Before`];
      const after = event[`${key}After`];
      if ((changeType && key !== changeType) || before === after) return [];
      return [{ code: event.code, name: event.name, changedAt: event.changedAt, actor: event.actorName, source: event.source === 'excel' ? '엑셀 일괄 변경' : '개별 수정',
        key, label, before, after }];
    });
  });
}

function catalogHistoryValue(key, value) {
  if (key === 'unitPrice') return krw(value);
  return value ? '사용 중' : '사용 중지';
}

function catalogHistoryColumns(item) {
  return item ? catalogHistoryHeaders : ['품목 코드', '품목명', ...catalogHistoryHeaders];
}

function exportCatalogHistory(id, item, filters, actorLabel, rows) {
  const value = (key, amount) => key === 'unitPrice' ? xlsxWon(amount) : catalogHistoryValue(key, amount);
  const scope = item ? [['품목 코드', item.code], ['품목명', item.name]]
    : [['조회 범위', '전체 품목'], ['품목 코드·품목명 검색', filters.query?.trim() || '제한 없음']];
  const file = makeXlsx([
    { name: '조회 정보', headers: ['항목', '내용'], widths: [30, 55], wrap: [1], filter: false, rows: [
      ...scope,
      ['변경 항목', catalogHistoryFields[filters.changeType] || '전체 변경 항목'], ['변경자', actorLabel],
      ['조회 시작일 (한국 시간)', xlsxDate(filters.from) || '제한 없음'], ['조회 종료일 (한국 시간)', xlsxDate(filters.to) || '제한 없음'],
    ] },
    { name: '품목 변경 이력', headers: catalogHistoryColumns(item), widths: [...(item ? [] : [20, 38]), 27, 25, 20, 19, 19, 19],
      rows: rows.map(row => [...(item ? [] : [row.code, row.name]), xlsxDate(row.changedAt), row.actor, row.source, row.label,
        value(row.key, row.before), value(row.key, row.after)]) },
  ]);
  downloadXlsx(file, `salesinfo-item-history-${id || 'all'}.xlsx`);
}

function renderCatalogHistory(view, id, item, history) {
  const output = view.querySelector('[data-catalog-history-results]');
  const filters = Object.fromEntries(Array.from(view.querySelectorAll('input, select'), control => [control.name, control.value]));
  if (filters.from && filters.to && filters.from > filters.to) {
    output.innerHTML = '<p class="form-error">종료일은 시작일과 같거나 그 이후로 선택해 주세요.</p>';
    return;
  }
  const rows = filterCatalogHistory(history, filters);
  if (!rows.length) {
    output.innerHTML = `<p class="empty">${history.length ? '선택한 조건에 해당하는 변경 이력이 없습니다.' : '기록된 단가 또는 사용 상태 변경이 없습니다.'}</p>`;
    return;
  }
  const cells = rows.map(row => [
    ...(item ? [] : [escapeHtml(row.code), escapeHtml(row.name)]),
    `<time datetime="${escapeHtml(row.changedAt)}+09:00">${escapeHtml(fullDate(row.changedAt.slice(0, 10)))} ${escapeHtml(row.changedAt.slice(11))}</time>`,
    escapeHtml(row.actor), row.source, row.label, catalogHistoryValue(row.key, row.before), catalogHistoryValue(row.key, row.after),
  ]);
  output.innerHTML = `<div class="followup-history-toolbar"><p class="followup-history-count">조회 결과 ${number.format(rows.length)}건</p>
    <button type="button" class="button" data-catalog-history-export>엑셀 내려받기</button></div>${table(catalogHistoryColumns(item), cells)}`;
  const actorLabel = view.querySelector('[name="actor"]').selectedOptions[0].label;
  output.querySelector('[data-catalog-history-export]').addEventListener('click', () => exportCatalogHistory(id, item, filters, actorLabel, rows));
}

function catalogHistoryLoading() {
  return '<div data-catalog-history><p class="panel-caption" role="status">변경 이력을 불러오는 중입니다.</p></div>';
}

async function loadCatalogHistory(view, id = '') {
  if (!view) return;
  const path = id ? `/api/admin/catalog-history?id=${encodeURIComponent(id)}` : '/api/admin/catalog-history/all';
  try {
    const { item, history } = await api(path);
    if (!view.isConnected || (id && !dialog.open)) return;
    const fields = Object.entries(catalogHistoryFields).map(([value, label]) => ({ value, label }));
    view.innerHTML = `<div class="followup-history-filters">
      ${id ? '' : field('품목 코드·품목명 검색', input('query', '', 'type="search"'), true)}
      ${field('변경 항목', select('changeType', fields, '', '', '전체 변경 항목'))}
      ${field('변경자', select('actor', historyActorOptions(history), '', '', '전체 변경자'))}
      <fieldset class="followup-history-period"><legend>조회 기간 (한국 시간)</legend>
        ${field('시작일', input('from', '', 'type="date"'))}${field('종료일', input('to', '', 'type="date"'))}
      </fieldset>
    </div><div class="section-stack" data-catalog-history-results aria-live="polite"></div>`;
    const render = () => renderCatalogHistory(view, id, item, history);
    view.addEventListener('change', event => {
      if (event.target.tagName === 'SELECT') render();
    });
    view.addEventListener('input', event => {
      if (event.target.tagName === 'INPUT') render();
    });
    render();
  } catch (error) {
    if (view.isConnected && (!id || dialog.open)) view.textContent = error.message;
  }
}

function showCatalogHistory(id) {
  const item = data.catalogItems.find(entry => entry.id === id);
  if (!item) return;
  openDialog('품목 변경 이력', `${item.code} · ${item.name}`, catalogHistoryLoading());
  loadCatalogHistory(dialog.querySelector('[data-catalog-history]'), id);
}

function catalogHistoryPage() {
  if (data.user.role !== 'admin') return heading('전체 품목 변경 이력', '관리자 권한이 필요합니다.');
  return heading('전체 품목 변경 이력', '품목별 기본 판매 단가와 사용 상태가 어떻게 바뀌었는지 한곳에서 확인하세요.',
    '<a class="button" href="#catalog-items">품목 마스터</a>') +
    `<section class="panel catalog-history-overview"><div class="operation-body">${catalogHistoryLoading()}</div></section>`;
}

function catalogItemsPage(priceOnly = false) {
  const title = priceOnly ? '단가 관리' : '품목 마스터';
  if (data.user.role !== 'admin') return heading(title, '관리자 권한이 필요합니다.');
  const states = [{ value: '1', label: '사용 중' }, { value: '0', label: '사용 중지' }];
  const navigation = priceOnly ? '<a class="button" href="#catalog-items">품목 마스터</a>'
    : '<a class="button" href="#quotes">견적·승인</a><a class="button" href="#catalog-prices">단가 관리</a>';
  const registration = priceOnly ? '' : action('add-catalog-item', '+ 품목 등록', 'primary');
  const excelActions = (priceOnly ? '' : `<a class="button" href="${crmPath('/api/admin/catalog-template')}" download>엑셀 양식 받기</a>` + action('open-catalog-import', '엑셀 일괄 등록')) +
    action('open-catalog-update', '엑셀 일괄 변경') + `<a class="button" href="${crmPath('/api/admin/catalog-export')}" download>품목 엑셀 다운로드</a>`;
  const classification = priceOnly ? '' : `
      ${select('catalogCategory', catalogFilterChoices('category'), catalogFilters.categoryId, 'data-catalog-filter="categoryId" aria-label="품목 분류"', '전체 분류')}
      ${select('catalogUnit', catalogFilterChoices('unit'), catalogFilters.unitId, 'data-catalog-filter="unitId" aria-label="판매 단위"', '전체 판매 단위')}`;
  return heading(title, priceOnly ? '견적에 불러올 품목별 기본 판매 단가를 개별 또는 엑셀로 변경하세요.'
    : '견적에서 불러올 품목과 사용 상태를 관리하세요.', navigation + '<a class="button" href="#catalog-history">전체 변경 이력</a>' + registration) +
    `<section class="panel"><details class="catalog-excel"><summary>엑셀 작업</summary><div class="filters">${excelActions}</div></details><div class="view-top"><div class="filters catalog-filters">
      ${input('catalogQuery', catalogFilters.query, 'type="search" class="filter-search" data-catalog-query aria-label="품목 검색" placeholder="품목 코드, 품목명 또는 분류"')}
      ${classification}
      ${select('catalogStatus', states, catalogFilters.status, 'data-catalog-filter="status" aria-label="품목 상태"', '전체 상태')}
    </div></div><div data-catalog-results>${catalogItemsTable(priceOnly)}</div></section>`;
}

function catalogImportDialog(update = false) {
  const templateLink = update ? '/api/admin/catalog-export' : '/api/admin/catalog-template';
  const label = update ? '품목 엑셀 다운로드' : '엑셀 양식 받기';
  const help = update
    ? '다운로드한 ‘품목 변경’ 시트에서 색이 표시된 기본 판매 단가와 사용 상태를 수정하세요. 미리보기에서 현재 값과 변경할 값을 확인할 수 있습니다.'
    : '양식의 ‘품목 등록’ 시트에 최대 100개를 입력하세요. 품목 분류와 판매 단위는 기준정보에서 사용 중인 이름을 입력하세요.';
  openDialog(update ? '품목 엑셀 일괄 변경' : '품목 엑셀 일괄 등록', '', `<form id="catalog-import-form"${update ? ' data-catalog-update' : ''}>
    <p class="panel-caption">${help}</p>
    <div class="form-grid">${field('엑셀 파일', '<input type="file" name="workbook" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required>', true)}</div>
    <p class="form-error" role="alert"></p>
    <div class="form-end"><a class="button" href="${crmPath(templateLink)}" download>${label}</a>
      <button class="button primary" type="submit">미리보기</button></div>
    <div data-catalog-import-results aria-live="polite"></div>
  </form>`);
}

function renderCatalogImport(form, result) {
  const rows = result.rows.map(item => [
    `${item.line}행`, escapeHtml(item.code || '—'), escapeHtml(item.name || '—'), escapeHtml(item.unit || '—'),
    item.unitPrice === null ? '—' : krw(item.unitPrice),
    `${workflowBadge(item.status)}${item.notes.map(note => `<span class="row-sub">${escapeHtml(note)}</span>`).join('')}`,
  ]);
  const complete = result.eligible === result.rows.length;
  form.querySelector('[data-catalog-import-results]').innerHTML = `<section class="section-stack"><h3 class="subhead">등록 미리보기</h3>
    <p class="panel-caption">등록 가능 ${result.eligible}건 · 중복 ${result.duplicates}행 · 입력 오류 ${result.errors}행</p>
    ${table(['엑셀 행', '품목 코드', '품목명', '판매 단위', '기본 판매 단가', '확인 결과'], rows)}
    ${complete ? `<div class="form-end">${action('apply-catalog-import', `${result.eligible}건 일괄 등록`, 'primary')}</div>` : ''}</section>`;
}

function renderCatalogChanges(form, result) {
  const price = value => Number.isInteger(value) ? krw(value) : '—';
  const status = value => value === null ? '—' : value ? '사용 중' : '사용 중지';
  const rows = result.rows.map(item => [
    `${item.line}행`, escapeHtml(item.code || '—'), escapeHtml(item.name || '—'),
    price(item.beforePrice), price(item.afterPrice), status(item.beforeActive), status(item.afterActive),
    item.errors.length ? `${workflowBadge('오류')}${item.errors.map(error => `<span class="row-sub">${escapeHtml(error)}</span>`).join('')}` : '변경 가능',
  ]);
  form.querySelector('[data-catalog-import-results]').innerHTML = `<section class="section-stack"><h3 class="subhead">변경 미리보기</h3>
    <p class="panel-caption">변경 예정 ${result.changed}건 · 변경 없음 ${result.unchanged}건 · 오류 ${result.errors}행</p>
    ${table(['엑셀 행', '품목 코드', '품목명', '현재 단가', '변경 단가', '현재 사용 상태', '변경 사용 상태', '확인 결과'], rows, '반영할 변경 사항이 없습니다.')}
    ${result.changed && !result.errors ? `<div class="form-end">${action('apply-catalog-import', `${result.changed}건 일괄 반영`, 'primary')}</div>` : ''}</section>`;
}

async function applyCatalogImport(control) {
  const form = control.form;
  const preview = catalogImportPreviews.get(form);
  if (!preview || control.disabled || preview.file !== form.elements.workbook.files[0]) return;
  const update = form.hasAttribute('data-catalog-update');
  const finish = beginPendingAction(control, update ? '반영 중…' : '등록 중…');
  const submit = form.querySelector('[type="submit"]');
  const errorSlot = form.querySelector('.form-error');
  submit.disabled = true;
  form.elements.workbook.disabled = true;
  errorSlot.textContent = '';
  try {
    const result = await api(update ? '/api/admin/catalog-update' : '/api/admin/catalog-import', { mode: 'apply', rows: preview.rows });
    if (form.isConnected) dialog.close();
    const refreshed = await refreshWorkspace();
    const message = update ? result.updated ? `품목 ${result.updated}건의 변경 내용을 반영했습니다.` : '반영할 변경 사항이 없습니다.'
      : `품목 ${result.created}건을 등록했습니다.`;
    notify(refreshed ? message : `${message} 화면을 새로고침해 최신 목록을 확인해 주세요.`, 'success', feedback);
  } catch (error) {
    catalogImportPreviews.delete(form);
    form.querySelector('[data-catalog-import-results]').replaceChildren();
    showActionError(errorSlot, error);
  } finally {
    form.elements.workbook.disabled = false;
    submit.disabled = false;
    finish();
  }
}

function catalogReferenceSelect(kind, item, required = false) {
  const { label, records } = referenceMasterViews[kind];
  const key = `${kind}Id`;
  const selected = item?.[key] ?? '';
  const options = data[records].filter(entry => entry.active || entry.id === selected)
    .map(entry => ({ value: entry.id, label: entry.active ? entry.name : `${entry.name} (사용 중지)` }));
  const choice = select(key, options, selected, required ? 'required' : '',
    options.length ? (required ? `${label} 선택` : '미지정') : `사용 중인 ${label} 없음`);
  return field(label, choice);
}

function catalogItemEditor(item) {
  const fields = [
    field('품목 코드', input('code', item?.code, 'required maxlength="40"')),
    field('품목명', input('name', item?.name, 'required maxlength="80"')),
    catalogReferenceSelect('category', item),
    catalogReferenceSelect('unit', item, true),
    field('기본 판매 단가 (원)', input('unitPrice', item?.unitPrice ?? '', 'type="number" required min="0" max="100000000" step="1"')),
    item ? field('사용 상태', select('active', [{ value: 'yes', label: '사용 중' }, { value: 'no', label: '사용 중지' }], item.active ? 'yes' : 'no')) : '',
    field('품목 설명', '<textarea name="description" rows="4" maxlength="500"></textarea>', true),
  ].join('');
  const unitHelp = item?.unitId || data.catalogUnits.some(unit => unit.active) ? '' :
    '<p class="panel-caption">품목을 등록하려면 <a href="#catalog-units">판매 단위 마스터</a>에서 사용할 단위를 먼저 등록해 주세요.</p>';
  openDialog(item ? '품목 수정' : '품목 등록', item?.code || '',
    `<form data-catalog-item="${item?.id || ''}" data-version="${item?.version ?? 0}">
      ${item ? action('pack-part', '용기 규격·샘플 설정', '', item.id) : ''}<div class="form-grid">${fields}</div>${unitHelp}<p class="form-error" role="alert"></p>
      <div class="form-end">${action('close', '닫기')}<button class="button primary" type="submit">${item ? '저장' : '등록'}</button></div>
    </form>`);
  const description = dialog.querySelector('[name="description"]');
  description.value = item?.description || '';
}

function catalogPriceEditor(item) {
  openDialog('기본 판매 단가 수정', `${item.code} · ${item.name}`,
    `<form data-catalog-item="${escapeHtml(item.id)}" data-version="${item.version}" data-price-only>
      <div class="form-grid">${field('기본 판매 단가 (원)', input('unitPrice', item.unitPrice,
    'type="number" required min="0" max="100000000" step="1"'), true)}</div><p class="form-error" role="alert"></p>
      <div class="form-end">${action('close', '닫기')}<button class="button primary" type="submit">저장</button></div>
    </form>`);
}

async function refreshAdminStatus() {
  const view = document.querySelector('#admin-status');
  if (!view) return;
  try {
    const status = await api('/api/admin/state');
    view.innerHTML = `<div class="view-top"><span class="muted">최근 백업 ${status.backupLastAt ? titleDate(status.backupLastAt) : '기록 없음'}</span><span class="muted">최근 티켓 알림 점검 ${status.alertsLastJob ? titleDate(status.alertsLastJob) : '기록 없음'}</span></div>${table(['시각', '관리자', '작업', '결과'], status.audit.map(row => [titleDate(row.date), escapeHtml(row.actor), escapeHtml(row.action), escapeHtml(row.detail || '—')]), '아직 관리자 작업 기록이 없습니다.')}`;
  } catch (error) { view.textContent = error.message; }
}

function renderImportPreview(view, result) {
  const rows = result.rows.map(item => [`${item.line}행`, escapeHtml(item.label || '—'), workflowBadge(item.status), escapeHtml(item.message || '—')]);
  view.innerHTML = `<section class="section-stack"><h3 class="subhead">가져오기 결과 미리보기</h3><p class="panel-caption">추가 ${result.eligible}건 · 중복 ${result.duplicates}건 · 오류 ${result.errors}건</p>${table(['행', '기록', '상태', '설명'], rows)}${result.eligible && !result.errors ? `<div class="form-end">${action('csv-apply', `${result.eligible}건 가져오기`, 'primary')}</div>` : ''}</section>`;
}

function downloadCsvTemplate() {
  const kind = document.querySelector('#admin-import-form').elements.kind.value;
  const blob = new Blob(['\uFEFF', csvTemplates[kind]], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `salesinfo-${kind}-template.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function applyAdminPreview() {
  const preview = adminPreview;
  const button = main.querySelector('[data-action="csv-apply"]');
  if (!preview || !button || button.disabled) return;
  const finish = beginPendingAction(button, '가져오는 중…');
  const errorSlot = main.querySelector('#admin-import-form .form-error');
  errorSlot.textContent = '';
  try {
    const totals = await api('/api/admin/import', { ...preview, mode: 'apply' });
    adminPreview = null;
    await refreshWorkspace();
    notify(`추가 ${totals.created}건 · 중복으로 건너뜀 ${totals.duplicates}건`, 'success', feedback);
  } catch (error) { showActionError(errorSlot, error); }
  finally { finish(); }
}

function handleAdministrationClick(command, id, control) {
  switch (command) {
    case 'csv-template': downloadCsvTemplate(); break;
    case 'csv-apply': applyAdminPreview(); break;
    case 'admin-refresh': refreshAdminStatus(); break;
    case 'add-reference-master': referenceMasterEditor(id); break;
    case 'add-shared-quote-template': sharedQuoteTemplateEditor(); break;
    case 'set-default-quote-template': changeDefaultQuoteTemplate(control, id, true); break;
    case 'clear-default-quote-template': changeDefaultQuoteTemplate(control, id, false); break;
    case 'edit-shared-quote-template': {
      const item = sharedQuoteTemplates.find(entry => entry.id === id);
      if (item) sharedQuoteTemplateEditor(item);
      break;
    }
    case 'add-catalog-item': catalogItemEditor(); break;
    case 'show-catalog-history': showCatalogHistory(id); break;
    case 'open-catalog-import': catalogImportDialog(); break;
    case 'open-catalog-update': catalogImportDialog(true); break;
    case 'apply-catalog-import': applyCatalogImport(control); break;
    case 'edit-catalog-item': {
      const item = data.catalogItems.find(entry => entry.id === id);
      if (item) catalogItemEditor(item);
      break;
    }
    case 'edit-catalog-price': {
      const item = data.catalogItems.find(entry => entry.id === id);
      if (item) catalogPriceEditor(item);
      break;
    }
    case 'edit-reference-duty':
    case 'edit-reference-position':
    case 'edit-reference-category':
    case 'edit-reference-unit': {
      const kind = command.slice('edit-reference-'.length);
      const item = data[referenceMasterViews[kind].records].find(entry => entry.id === id);
      if (item) referenceMasterEditor(kind, item);
      break;
    }
    default: return false;
  }
  return true;
}

document.addEventListener('change', event => {
  const catalogForm = event.target.closest('#catalog-import-form');
  if (catalogForm && event.target.name === 'workbook') {
    catalogImportPreviews.delete(catalogForm);
    catalogForm.querySelector('[data-catalog-import-results]').replaceChildren();
    catalogForm.querySelector('.form-error').textContent = '';
  }
  const filter = event.target.dataset.catalogFilter;
  if (filter) {
    catalogFilters[filter] = event.target.value;
    main.querySelector('[data-catalog-results]').innerHTML = catalogItemsTable();
  }
  const form = event.target.closest('#admin-import-form');
  if (!form) return;
  adminPreview = null;
  document.querySelector('#admin-import-results').replaceChildren();
  form.querySelector('.form-error').textContent = '';
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (form.id !== 'catalog-import-form') return;
  event.preventDefault();
  const control = form.querySelector('[type="submit"]');
  const file = form.elements.workbook.files[0];
  if (!file || control.disabled) return;
  const errorSlot = form.querySelector('.form-error');
  catalogImportPreviews.delete(form);
  form.querySelector('[data-catalog-import-results]').replaceChildren();
  errorSlot.textContent = '';
  const finish = beginPendingAction(control, '확인 중…');
  try {
    const update = form.hasAttribute('data-catalog-update');
    const limitMb = update ? 16 : 1;
    if (!/\.xlsx$/i.test(file.name) || file.size > limitMb * 1024 * 1024) throw new Error(`${limitMb}MB 이하의 .xlsx 파일을 선택해 주세요.`);
    const { readCatalogImportWorkbook, readCatalogChangeWorkbook, readExcelFile } = await import('/catalog-import-xlsx.js');
    const readWorkbook = update ? readCatalogChangeWorkbook : readCatalogImportWorkbook;
    const rows = await readWorkbook(file, readExcelFile);
    const result = await api(update ? '/api/admin/catalog-update' : '/api/admin/catalog-import', { mode: 'preview', rows });
    if (!form.isConnected || !dialog.open || file !== form.elements.workbook.files[0]) return;
    const canApply = update ? result.changed && !result.errors : result.eligible === rows.length;
    if (canApply) catalogImportPreviews.set(form, { file, rows });
    if (update) renderCatalogChanges(form, result);
    else renderCatalogImport(form, result);
  } catch (error) {
    if (form.isConnected && dialog.open && file === form.elements.workbook.files[0]) showActionError(errorSlot, error);
  } finally { finish(); }
});

document.addEventListener('input', event => {
  if (!event.target.hasAttribute('data-catalog-query')) return;
  catalogFilters.query = event.target.value;
  main.querySelector('[data-catalog-results]').innerHTML = catalogItemsTable();
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form.hasAttribute('data-catalog-item')) return;
  event.preventDefault();
  const button = form.querySelector('[type="submit"]');
  if (button.disabled) return;
  const finish = beginPendingAction(button);
  const errorSlot = form.querySelector('.form-error');
  errorSlot.textContent = '';
  const payload = Object.fromEntries(new FormData(form));
  const id = form.dataset.catalogItem;
  const priceOnly = form.hasAttribute('data-price-only');
  if (id) Object.assign(payload, { id, version: Number(form.dataset.version) });
  if (id && !priceOnly) payload.active = payload.active === 'yes';
  try {
    await api(priceOnly ? '/api/admin/catalog-prices' : '/api/admin/catalog-items', payload);
    if (form.isConnected) dialog.close();
    const refreshed = await refreshWorkspace();
    const message = priceOnly ? '기본 판매 단가를 저장했습니다.' : '품목을 저장했습니다.';
    notify(refreshed ? message : `${message} 화면을 새로고침해 최신 내용을 확인해 주세요.`, 'success', feedback);
  } catch (error) { showActionError(errorSlot, error); }
  finally { finish(); }
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form.hasAttribute('data-reference-master')) return;
  event.preventDefault();
  const button = form.querySelector('[type="submit"]');
  if (button.disabled) return;
  const finish = beginPendingAction(button);
  const errorSlot = form.querySelector('.form-error');
  errorSlot.textContent = '';
  const id = form.dataset.id;
  const { route, label } = referenceMasterViews[form.dataset.referenceMaster];
  const payload = { name: form.elements.name.value };
  if (id) Object.assign(payload, { id, active: form.elements.active.value === 'yes', version: Number(form.dataset.version) });
  try {
    await api(`/api/admin/${route}`, payload);
    if (form.isConnected) dialog.close();
    const refreshed = await refreshWorkspace();
    const message = `${label} 항목을 저장했습니다.`;
    notify(refreshed ? message : `${message} 화면을 새로고침해 최신 내용을 확인해 주세요.`, 'success', feedback);
  } catch (error) {
    showActionError(errorSlot, error);
  } finally { finish(); }
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form.hasAttribute('data-shared-quote-template')) return;
  event.preventDefault();
  const button = form.querySelector('[type="submit"]');
  if (button.disabled) return;
  const finish = beginPendingAction(button);
  const errorSlot = form.querySelector('.form-error');
  errorSlot.textContent = '';
  const { name, subject, message, active } = Object.fromEntries(new FormData(form));
  const id = form.dataset.sharedQuoteTemplate;
  const values = { name, subject, message };
  if (id) Object.assign(values, { id, active: active === 'yes', version: Number(form.dataset.version) });
  try {
    await api(sharedQuoteTemplatesPath, values);
    if (form.isConnected && dialog.open) dialog.close();
    const refreshed = await refreshSharedQuoteTemplates();
    const status = '견적 이메일 템플릿을 저장했습니다.';
    notify(refreshed ? status : `${status} 목록을 새로고침해 주세요.`, 'success', feedback);
  } catch (error) {
    if (form.isConnected && dialog.open) showActionError(errorSlot, error);
  } finally { finish(); }
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (form.id !== 'admin-import-form') return;
  event.preventDefault();
  const button = form.querySelector('[type="submit"]');
  const errorSlot = form.querySelector('.form-error');
  const results = document.querySelector('#admin-import-results');
  const kind = form.elements.kind.value;
  const file = form.elements.csv.files[0];
  if (button.disabled || !file) return;
  const finish = beginPendingAction(button, '미리보기 중…');
  errorSlot.textContent = '';
  results.replaceChildren();
  adminPreview = null;
  try {
    if (file.size > 64000) throw new Error('64KB 이하의 UTF-8 CSV 파일을 선택해 주세요.');
    const bytes = await file.arrayBuffer();
    let csv;
    try { csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new Error('UTF-8 CSV 파일인지 확인해 주세요.'); }
    const preview = await api('/api/admin/import', { kind, csv, mode: 'preview' });
    if (form.elements.kind.value !== kind || form.elements.csv.files[0] !== file) return;
    adminPreview = { kind, csv };
    renderImportPreview(results, preview);
  } catch (error) { showActionError(errorSlot, error); }
  finally { finish(); }
});
