const pages = {
  overview: '영업 현황',
  accounts: '고객사',
  pipeline: '파이프라인',
  quotes: '견적·승인',
  orders: '고객 발주·재주문',
};
const htmlHeaders = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const number = new Intl.NumberFormat('ko-KR');
const won = value => number.format(value) + '원';
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

function demoLink(page, id) {
  return '/demo/?view=' + page + (id ? '&amp;id=' + encodeURIComponent(id) : '');
}

function listLink(page, id, label) {
  return '<a href="' + demoLink(page, id) + '">' + escape(label) + '</a>';
}

function table(title, headings, records) {
  const body = records.map(row => '<tr>' + row.map(cell => '<td>' + cell + '</td>').join('') + '</tr>').join('');
  return `<section class="panel">
    <div class="panel-head"><h2>${escape(title)}</h2></div>
    ${body ? `<div class="table-scroll"><table><thead><tr>
      ${headings.map(label => `<th scope="col">${escape(label)}</th>`).join('')}
      </tr></thead><tbody>${body}</tbody></table></div>` : '<p class="page-status muted">표시할 시연 기록이 없습니다.</p>'}
  </section>`;
}

const orders = `
  SELECT id, visitId, quoteId, orderedOn, deliveryOn, itemsJson, net, tax, total, '발주' AS kind FROM field_orders
  UNION ALL
  SELECT id, visitId, NULL, orderedOn, deliveryOn, itemsJson, net, tax, total, '재주문' FROM pack_reorders`;

async function renderList(db, page) {
  if (page === 'accounts') {
    const { results } = await db.prepare('SELECT name, industry FROM accounts ORDER BY nameKey LIMIT 50').run();
    return table('고객사 목록', ['업체명', '업종'], results.map(row => [escape(row.name), escape(row.industry)]));
  }
  if (page === 'pipeline') {
    const { results } = await db.prepare(`SELECT d.name, a.name AS customer, d.stage, d.amount, d.close,
      (SELECT id FROM quotes WHERE dealId = d.id ORDER BY createdAt DESC, id DESC LIMIT 1) AS quoteId
      FROM deals d JOIN accounts a ON a.id = d.accountId ORDER BY d.close, d.id LIMIT 50`).run();
    return table('파이프라인 목록', ['거래명', '고객사', '단계', '거래 금액', '목표일', '견적'],
      results.map(row => [escape(row.name), escape(row.customer), escape(row.stage), number.format(row.amount) + '만원',
        escape(row.close), row.quoteId ? listLink('quotes', row.quoteId, '견적 열기') : '—']));
  }
  if (page === 'quotes') {
    const { results } = await db.prepare('SELECT id, title, customerName, status, total FROM quotes ORDER BY createdAt DESC, id LIMIT 50').run();
    return table('견적 목록', ['견적명', '고객사', '상태', '총액'],
      results.map(row => [listLink('quotes', row.id, row.title), escape(row.customerName), escape(row.status), won(row.total)]));
  }
  if (page === 'orders') {
    const { results } = await db.prepare(`SELECT o.id, o.kind, o.orderedOn, o.total, a.name
      FROM (${orders}) o JOIN field_visits v ON v.id = o.visitId JOIN accounts a ON a.id = v.accountId
      ORDER BY o.orderedOn DESC, o.id LIMIT 50`).run();
    return table('발주·재주문 목록', ['고객사', '구분', '주문일', '총액'],
      results.map(row => [listLink('orders', row.id, row.name), escape(row.kind), escape(row.orderedOn), won(row.total)]));
  }
  const { results } = await db.prepare(`
    SELECT 'accounts' AS page, count(*) AS records FROM accounts
    UNION ALL SELECT 'pipeline', count(*) FROM deals
    UNION ALL SELECT 'quotes', count(*) FROM quotes
    UNION ALL SELECT 'orders', (SELECT count(*) FROM field_orders) + (SELECT count(*) FROM pack_reorders)`).run();
  return table('시연 데이터', ['업무', '건수'], results.map(row => [listLink(row.page, '', pages[row.page]), number.format(row.records)]));
}

async function renderDetail(db, page, id) {
  const quote = page === 'quotes';
  const record = quote
    ? await db.prepare(`SELECT q.title, q.customerName AS customer, q.status, q.validUntil AS due,
        q.itemsJson, q.net, q.tax, q.total, o.id AS relatedId
        FROM quotes q LEFT JOIN field_orders o ON o.quoteId = q.id WHERE q.id = ?`).bind(id).first()
    : await db.prepare(`SELECT a.name AS customer, o.kind AS title, o.orderedOn AS status, o.deliveryOn AS due,
        o.itemsJson, o.net, o.tax, o.total, o.quoteId AS relatedId
        FROM (${orders}) o JOIN field_visits v ON v.id = o.visitId JOIN accounts a ON a.id = v.accountId WHERE o.id = ?`).bind(id).first();
  if (!record) return null;
  const items = JSON.parse(record.itemsJson).map(item => [
    escape(item.name), number.format(item.quantity), escape(item.unit || '—'),
    won(item.unitPrice), won(item.quantity * item.unitPrice),
  ]);
  const related = record.relatedId ? listLink(quote ? 'orders' : 'quotes', record.relatedId, quote ? '연결된 발주 열기' : '연결된 견적 열기') : '';
  return `<div class="demo-detail">
    <div class="panel"><div class="panel-head">
      <div><h2>${escape(record.title)}</h2><p class="panel-caption">${escape(record.customer)} · ${escape(record.status)}</p>
      <p class="panel-caption">${quote ? '견적 유효일' : '납품일'} ${escape(record.due || '미정')}</p></div>
      <a class="button" href="${demoLink(page)}">목록으로</a>
    </div></div>
    ${table('품목별 수량·단가', ['품목', '수량', '단위', '단가', '공급가액'], items)}
    ${table('금액 합계', ['공급가액', '부가세', '총액'], [[won(record.net), won(record.tax), won(record.total)]])}
    ${related}
  </div>`;
}

function pageHtml(page, body) {
  const nav = Object.entries(pages).map(([key, label]) =>
    `<a href="${demoLink(key)}"${page === key ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  return `<!doctype html><html lang="ko">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${pages[page]} | salesINFO 공개 시연</title><link rel="stylesheet" href="/demo/style.css">
<style>
  .demo-detail { display: grid; gap: 16px; }
  .demo-description { margin-inline-start: auto; }
  @media (max-width: 820px) {
    .demo .sidebar { position: static; display: flex; width: auto; border-right: 0; box-shadow: none; }
    .demo .sidebar nav { display: flex; flex-wrap: wrap; gap: 3px; }
    .demo .brand { min-height: 52px; }
    .demo .sidebar nav a { padding-inline: 9px; }
    .demo .work-area { margin-left: 0; }
  }
</style></head>
<body><a class="skip" href="#main-content">본문으로 건너뛰기</a>
<div class="shell demo">
  <aside class="sidebar">
    <a class="brand" href="/demo/"><span class="brand-mark" aria-hidden="true"></span><span>sales<span class="brand-accent">INFO</span></span></a>
    <nav aria-label="공개 시연 메뉴">${nav}</nav>
  </aside>
  <div class="work-area">
    <header class="topbar"><strong>공개 시연</strong><a class="button demo-description" href="/crm/">내부 CRM 로그인</a></header>
    <main id="main-content" class="main">
      <div class="page-heading"><div><h1>${pages[page]}</h1><p>시연 데이터 · 읽기 전용</p></div></div>
      ${body}
    </main>
  </div>
</div></body></html>`;
}

export async function demoResponse(request, url, db) {
  const choice = url.searchParams.get('view');
  const page = Object.hasOwn(pages, choice) ? choice : 'overview';
  const id = url.searchParams.get('id');
  const detail = id && (page === 'quotes' || page === 'orders');
  const content = detail ? await renderDetail(db, page, id) : await renderList(db, page);
  const body = content ?? '<p class="page-status panel">시연 기록을 찾을 수 없습니다.</p>';
  return new Response(request.method === 'HEAD' ? null : pageHtml(page, body), {
    status: content ? 200 : 404, headers: htmlHeaders,
  });
}
