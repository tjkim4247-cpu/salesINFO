const cookie = 'salesinfo_demo_user';
const roles = { admin: '관리자', manager: '영업관리자', member: '영업사원' };
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

export function createDemoPreview(db, origin) {
  const profiles = `SELECT m.id, m.name, m.verifiedEmail AS email,
      CASE WHEN m.id = 'local-owner' THEN 'admin' ELSE a.role END AS role,
      CASE WHEN m.id = 'local-owner' THEN m.active ELSE COALESCE(a.enabled, 0) * m.active END AS enabled
    FROM members m LEFT JOIN staff_access a ON a.memberId = m.id AND a.email = m.verifiedEmail
    WHERE (m.id = 'local-owner' OR m.id GLOB 'demo-staff-*')`;
  const selectedId = headers => headers.get('cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith(`${cookie}=`))?.slice(cookie.length + 1) || 'local-owner';

  async function setIdentity(headers) {
    const user = await db.prepare(`${profiles} AND m.id = ?`).bind(selectedId(headers)).first();
    for (const key of ['user-id', 'user-email', 'user-full-name', 'user-full-name-encoding']) {
      headers.delete(`oai-authenticated-${key}`);
    }
    if (!user || !user.enabled) return;
    headers.set('oai-authenticated-user-id', user.id);
    headers.set('oai-authenticated-user-email', user.email);
    headers.set('oai-authenticated-user-full-name', encodeURIComponent(user.name));
    headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf-8');
  }

  async function handleSelection(request, response) {
    const { results } = await db.prepare(`${profiles} ORDER BY (m.id = 'local-owner') DESC, m.id`).run();
    if (request.method === 'POST') {
      if (request.headers.origin !== origin || !request.headers['content-type']?.startsWith('application/x-www-form-urlencoded')) {
        response.writeHead(403).end();
        return;
      }
      let body = '';
      for await (const chunk of request) {
        body += chunk.toString('utf8');
        if (body.length > 512) {
          response.writeHead(413).end();
          return;
        }
      }
      const id = new URLSearchParams(body).get('user');
      if (!results.some(user => user.id === id && user.enabled)) {
        response.writeHead(400).end('사용 가능한 샘플 사용자를 선택하세요.');
        return;
      }
      response.writeHead(303, { 'Location': '/#overview', 'Set-Cookie': `${cookie}=${id}; Path=/; HttpOnly; SameSite=Lax`, 'Cache-Control': 'no-store' }).end();
      return;
    }
    if (request.method !== 'GET') {
      response.writeHead(405, { Allow: 'GET, POST' }).end();
      return;
    }
    const current = selectedId(new Headers(request.headers));
    const options = results.filter(user => user.enabled).map(user =>
      `<option value="${escapeHtml(user.id)}"${user.id === current ? ' selected' : ''}>${escapeHtml(user.name)} · ${roles[user.role]}</option>`).join('');
    const page = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>salesINFO 시안 사용자</title><link rel="stylesheet" href="/style.css"></head>
      <body class="auth-surface"><main><section class="auth-panel"><div class="auth-brand"><span class="brand-mark" aria-hidden="true"></span><strong>sales<span class="brand-accent">INFO</span></strong></div>
      <h1>salesINFO 시안 사용자</h1><p>역할을 바꿔 동일한 샘플 데이터에서 각 담당자의 업무와 권한을 확인할 수 있습니다.</p>
      <form method="post"><label for="user">샘플 사용자<select class="select" name="user" id="user">${options}</select></label><button class="button primary">선택한 사용자로 열기</button></form>
      <div class="auth-links"><a href="/">워크스페이스로 돌아가기</a></div></section></main></body></html>`;
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    }).end(page);
  }

  async function decorate(response) {
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return response;
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    const html = (await response.text()).replace('<div class="sidebar-foot" id="profile"',
      '<a class="profile-signout demo-profile-switch" href="/__demo" aria-label="시안 사용자 전환" title="시안 사용자 전환">시안 사용자 전환</a><div class="sidebar-foot" id="profile"');
    return new Response(html, { status: response.status, headers });
  }

  return { setIdentity, handleSelection, decorate };
}
