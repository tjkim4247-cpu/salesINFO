const loginTokenPattern = /^[a-f0-9]{64}$/;
const loginSessionCookie = '__Host-salesinfo-session';
const loginBrowserCookie = '__Host-salesinfo-request';
const emailLinkLifetime = 15 * 60;
const emailSessionLifetime = 12 * 60 * 60;
const emailOnly = env => env.SALESINFO_AUTH_MODE === 'email';
const emailReady = env => Boolean(env.RESEND_API_KEY && env.SALESINFO_MAIL_FROM);
const unixSeconds = () => Math.floor(Date.now() / 1000);

function randomLoginToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}

function loginCookie(name, value, age) {
  return `${name}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Lax`;
}

function requestCookie(request, name) {
  const prefix = `${name}=`;
  const value = (request.headers.get('Cookie') || '').split(';').map(piece => piece.trim()).find(piece => piece.startsWith(prefix))?.slice(prefix.length);
  return loginTokenPattern.test(value || '') ? value : null;
}

async function loginGrant(db, env, address) {
  return statement(db, `SELECT members.id AS memberId, members.name FROM members
      WHERE members.id = ? AND members.role = 'admin' AND members.verifiedEmail = ?
    UNION ALL
    SELECT access.memberId, COALESCE(members.name, application.displayName) FROM staff_access AS access
      LEFT JOIN members ON members.id = access.memberId
      LEFT JOIN signup_applications AS application ON application.email = access.email AND application.status = 'approved'
      WHERE access.email = ? AND access.enabled = 1 LIMIT 1`, [env.SALESINFO_OWNER_ID, address, address]).first();
}

async function sendLoginLink(env, address, link, purpose) {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        from: env.SALESINFO_MAIL_FROM, to: [address],
        subject: purpose === 'signup' ? 'salesINFO 가입 신청 이메일 확인' : 'salesINFO 이메일 로그인 링크',
        text: `salesINFO ${purpose === 'signup' ? '가입 신청' : '로그인'} 요청입니다.\n\n이메일을 요청한 브라우저에서 아래 링크를 열어 주세요. 링크는 15분 동안 한 번만 사용할 수 있습니다.\n\n${link}\n\n요청하지 않았다면 이 메일을 무시해 주세요.`,
      }),
    });
    if (!response.ok) console.error('salesINFO auth mail rejected', response.status);
  } catch {
    console.error('salesINFO auth mail request failed');
  }
}

async function emailLinkRequest(request, url, env, payload, context, purpose) {
  const address = email(payload).toLowerCase();
  if (!address) fail(422, '업무 이메일을 입력해 주세요.');
  const signup = purpose === 'signup';
  const domain = signup ? address.slice(address.lastIndexOf('@') + 1) : null;
  const name = signup ? field(payload, 'name', '이름', 65, true) : null;
  const browser = requestCookie(request, loginBrowserCookie) || randomLoginToken();
  const now = unixSeconds();
  const token = randomLoginToken();
  const canSend = signup
    ? `EXISTS (SELECT 1 FROM signup_domains WHERE domain = ? AND enabled = 1)
      AND NOT EXISTS (SELECT 1 FROM signup_applications WHERE email = ?)
      AND NOT EXISTS (SELECT 1 FROM staff_access WHERE email = ?)
      AND NOT EXISTS (SELECT 1 FROM members WHERE verifiedEmail = ? AND role = 'admin')
      AND (SELECT count(*) FROM email_login_requests WHERE purpose = 'signup' AND signupDomain = ? AND expiresAt > ?) < 20
      AND (SELECT count(*) FROM email_login_requests WHERE purpose = 'signup' AND expiresAt > ?) < 80`
    : `EXISTS (SELECT 1 FROM staff_access WHERE email = ? AND enabled = 1)
      OR EXISTS (SELECT 1 FROM members WHERE id = ? AND role = 'admin' AND verifiedEmail = ?)`;
  const eligibility = signup ? [domain, address, address, address, domain, now, now] : [address, env.SALESINFO_OWNER_ID, address];
  const stored = await statement(env.DB, `INSERT INTO email_login_requests
      (email, tokenHash, browserHash, expiresAt, resendAfter, purpose, signupDomain, applicantName)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${canSend}
      ON CONFLICT(email) DO UPDATE SET tokenHash = excluded.tokenHash,
        browserHash = excluded.browserHash, expiresAt = excluded.expiresAt, resendAfter = excluded.resendAfter,
        purpose = excluded.purpose, signupDomain = excluded.signupDomain, applicantName = excluded.applicantName
      WHERE email_login_requests.resendAfter <= ?`,
  [address, await digest(token), await digest(browser), now + emailLinkLifetime, now + 120,
    purpose, domain, name, ...eligibility, now]).run();
  if (stored.meta.changes === 1) {
    const delivery = sendLoginLink(env, address, `${url.origin}/#email-${purpose}=${token}`, purpose);
    if (context) context.waitUntil(delivery);
    else await delivery;
    if (signup) await statement(env.DB, 'DELETE FROM email_login_requests WHERE expiresAt <= ?', [now]).run();
  }
  return json({ accepted: true }, 202, { 'Set-Cookie': loginCookie(loginBrowserCookie, browser, emailLinkLifetime) });
}

async function verifyEmailLink(request, env, payload) {
  const browser = requestCookie(request, loginBrowserCookie);
  const token = typeof payload.token === 'string' && loginTokenPattern.test(payload.token) ? payload.token : null;
  const invalid = '링크가 만료되었거나 이미 사용되었습니다. 링크를 요청한 브라우저에서 다시 시도해 주세요.';
  if (!browser || !token) fail(401, invalid);
  const now = unixSeconds();
  const record = await statement(env.DB, `DELETE FROM email_login_requests
    WHERE tokenHash = ? AND browserHash = ? AND expiresAt > ? RETURNING email, purpose, signupDomain, applicantName`,
  [await digest(token), await digest(browser), now]).first();
  if (!record) fail(401, invalid);
  if (record.purpose === 'signup') return verifiedSignup(env.DB, record);
  const grant = await loginGrant(env.DB, env, record.email);
  if (!grant) fail(401, invalid);
  const visitor = { id: grant.memberId || idFor('EM'), email: record.email, name: grant.name || record.email };
  await membership(env.DB, visitor, env);
  const session = randomLoginToken();
  const [saved] = await env.DB.batch([
    statement(env.DB, `INSERT INTO email_sessions (tokenHash, email, memberId, expiresAt)
      SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM members WHERE id = ? AND verifiedEmail = ? AND active = 1
        AND (id = ? OR EXISTS (SELECT 1 FROM staff_access WHERE email = ? AND memberId = ? AND enabled = 1)))`,
    [await digest(session), visitor.email, visitor.id, now + emailSessionLifetime, visitor.id, visitor.email,
      env.SALESINFO_OWNER_ID, visitor.email, visitor.id]),
    statement(env.DB, 'DELETE FROM email_sessions WHERE expiresAt <= ?', [now]),
    statement(env.DB, 'DELETE FROM email_login_requests WHERE expiresAt <= ?', [now]),
  ]);
  if (saved.meta.changes !== 1) fail(401, invalid);
  return json({ signedIn: true }, 200, { 'Set-Cookie': loginCookie(loginSessionCookie, session, emailSessionLifetime) });
}

async function authenticatedActor(request, env) {
  if (!env.DB) fail(503, 'CRM 저장소를 연결하는 중입니다.');
  const token = requestCookie(request, loginSessionCookie);
  if (token) {
    const actor = await statement(env.DB, `SELECT members.id, members.name, sessions.email
      FROM email_sessions AS sessions JOIN members ON members.id = sessions.memberId
      WHERE sessions.tokenHash = ? AND sessions.expiresAt > ? AND members.active = 1
        AND members.verifiedEmail = sessions.email`, [await digest(token), unixSeconds()]).first();
    if (actor) return { actor, user: { ...await membership(env.DB, actor, env), auth: 'email' } };
  }
  if (emailOnly(env)) fail(401, '이메일로 로그인해 주세요.');
  const actor = identity(request);
  return { actor, user: { ...await membership(env.DB, actor, env), auth: env.SALESINFO_AUTH_MODE === 'access' ? 'access' : 'chatgpt' } };
}

async function emailAuthenticationApi(request, url, env, context) {
  if (!url.pathname.startsWith('/api/auth/')) return null;
  const path = url.pathname;
  if (path === '/api/auth/mode' && request.method === 'GET') {
    const email = emailReady(env);
    const signup = email && Boolean(await env.DB?.prepare('SELECT 1 FROM signup_domains WHERE enabled = 1 LIMIT 1').first());
    return json({ email, emailOnly: emailOnly(env), signup });
  }
  if (!env.DB) fail(503, 'CRM 저장소를 연결하는 중입니다.');
  if (request.method !== 'POST') fail(405, '요청 방식을 확인해 주세요.');
  const payload = await readRequest(request, url.origin);
  if (path === '/api/auth/sign-out') {
    const token = requestCookie(request, loginSessionCookie);
    if (token) await statement(env.DB, 'DELETE FROM email_sessions WHERE tokenHash = ?', [await digest(token)]).run();
    return json({ signedOut: true }, 200, { 'Set-Cookie': loginCookie(loginSessionCookie, '', 0) });
  }
  if (!emailReady(env)) fail(503, '인증 메일 발송 설정이 필요합니다.');
  if (path === '/api/auth/request' || path === '/api/auth/signup') {
    if (env.SALESINFO_LOGIN_ORIGIN && env.SALESINFO_LOGIN_ORIGIN !== url.origin) fail(403, '이메일 로그인을 지원하는 salesINFO 주소를 열어 주세요.');
    return emailLinkRequest(request, url, env, payload, context, path.endsWith('/signup') ? 'signup' : 'login');
  }
  if (path === '/api/auth/verify') return verifyEmailLink(request, env, payload);
  fail(404, '요청 주소를 확인해 주세요.');
}
