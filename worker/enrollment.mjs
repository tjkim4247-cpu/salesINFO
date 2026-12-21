function companyDomain(values) {
  const domain = field(values, 'domain', '회사 이메일 도메인', 253, true).toLowerCase();
  const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
  if (!new RegExp(`^(?:${label}\\.)+${label}$`).test(domain) || !/[a-z]/.test(domain.split('.').at(-1))) {
    fail(422, '이메일 주소에서 @ 뒤에 있는 회사 도메인을 입력해 주세요.');
  }
  return domain;
}

async function enrollmentState(db, env) {
  const [domains, applications] = await db.batch([
    db.prepare('SELECT * FROM signup_domains ORDER BY enabled DESC, domain'),
    db.prepare(`SELECT application.*, domain.enabled AS domainEnabled, members.name AS reviewer
      FROM signup_applications AS application JOIN signup_domains AS domain ON domain.domain = application.domain
      LEFT JOIN members ON members.id = application.reviewedBy
      ORDER BY CASE WHEN application.status = 'pending' THEN 0 ELSE 1 END, application.submittedAt DESC, application.email`),
  ]);
  return { domains: domains.results, applications: applications.results, emailReady: emailReady(env) };
}

function enrollmentAudit(db, actor, action, detail, timestamp) {
  return statement(db, `INSERT INTO admin_events (id, actor, action, detail, date)
    SELECT ?, ?, ?, ?, ? WHERE changes() = 1`, [idFor('AE'), actor, action, detail, timestamp]);
}

async function changeSignupDomain(db, user, payload) {
  const domain = companyDomain(payload);
  const stamp = time();
  const updating = payload.action === 'update-domain';
  if (updating && (typeof payload.enabled !== 'boolean' || !Number.isSafeInteger(payload.version) || payload.version < 1)) {
    fail(422, '도메인 상태와 버전을 확인해 주세요.');
  }
  const change = updating
    ? statement(db, 'UPDATE signup_domains SET enabled = ?, updatedAt = ?, version = version + 1 WHERE domain = ? AND version = ?',
      [Number(payload.enabled), stamp, domain, payload.version])
    : statement(db, `INSERT INTO signup_domains (domain, createdAt, updatedAt) VALUES (?, ?, ?)
      ON CONFLICT(domain) DO NOTHING`, [domain, stamp, stamp]);
  const label = updating ? (payload.enabled ? '가입 도메인 재개' : '가입 도메인 중지') : '가입 도메인 등록';
  const [result] = await db.batch([change, enrollmentAudit(db, user.id, label, domain, stamp)]);
  if (result.meta.changes !== 1) fail(409, updating ? '도메인 목록을 새로고침한 뒤 다시 시도해 주세요.' : '이미 등록된 도메인입니다.');
}

async function reviewSignup(db, user, payload) {
  const address = email(payload).toLowerCase();
  const version = payload.version;
  if (!address || !Number.isSafeInteger(version) || version < 1) fail(422, '검토할 가입 신청을 확인해 주세요.');
  const approved = payload.action === 'approve';
  const stamp = time();
  const change = statement(db, `UPDATE signup_applications SET status = ?, reviewedAt = ?, reviewedBy = ?, version = version + 1
    WHERE email = ? AND version = ? AND status = 'pending'${approved ? `
      AND EXISTS (SELECT 1 FROM signup_domains WHERE domain = signup_applications.domain AND enabled = 1)
      AND NOT EXISTS (SELECT 1 FROM staff_access WHERE email = signup_applications.email)` : ''}`,
  [approved ? 'approved' : 'rejected', stamp, user.id, address, version]);
  const writes = [change];
  if (approved) {
    const role = choice(payload, 'role', '역할', ['member', 'manager']);
    writes.push(statement(db, `INSERT INTO staff_access (email, role, memberId, createdAt, updatedAt)
      SELECT ?, ?, (SELECT id FROM members WHERE verifiedEmail = ? AND role = 'member' ORDER BY active DESC, id LIMIT 1),
        ?, ? WHERE changes() = 1`, [address, role, address, stamp, stamp]));
    writes.push(enrollmentAudit(db, user.id, '가입 승인', `${address} · ${role === 'manager' ? '영업관리자' : '영업사원'}`, stamp));
  } else {
    writes.push(enrollmentAudit(db, user.id, '가입 거절', address, stamp));
  }
  const [result] = await db.batch(writes);
  if (result.meta.changes !== 1) {
    fail(409, approved ? '승인 가능한 신청인지, 도메인이 허용 중인지, 이메일이 이미 등록되어 있는지 확인해 주세요.'
      : '이미 처리한 신청입니다. 목록을 새로고침해 주세요.');
  }
}

async function verifiedSignup(db, record) {
  const [saved, existing] = await db.batch([
    statement(db, `INSERT INTO signup_applications (email, domain, displayName, status, submittedAt)
      SELECT ?, ?, ?, 'pending', ?
      WHERE EXISTS (SELECT 1 FROM signup_domains WHERE domain = ? AND enabled = 1)
        AND NOT EXISTS (SELECT 1 FROM staff_access WHERE email = ?)
        AND NOT EXISTS (SELECT 1 FROM members WHERE role = 'admin' AND verifiedEmail = ?)
      ON CONFLICT(email) DO NOTHING`, [record.email, record.signupDomain, record.applicantName, time(),
      record.signupDomain, record.email, record.email]),
    statement(db, `SELECT status FROM signup_applications WHERE email = ?`, [record.email]),
  ]);
  if (saved.meta.changes === 1 || existing.results[0]?.status === 'pending') return json({ signup: 'pending' });
  fail(409, '현재 가입 신청을 접수할 수 없습니다. 관리자에게 확인해 주세요.');
}

async function enrollmentAdminApi(request, url, env) {
  if (url.pathname !== '/api/admin/enrollment') return null;
  const { user } = await authenticatedActor(request, env);
  requireAdmin(user);
  if (request.method === 'GET') return json(await enrollmentState(env.DB, env));
  if (request.method !== 'POST') fail(405, '요청 방식을 확인해 주세요.');
  const payload = await readRequest(request, url.origin);
  if (payload.action === 'add-domain' || payload.action === 'update-domain') await changeSignupDomain(env.DB, user, payload);
  else if (payload.action === 'approve' || payload.action === 'reject') await reviewSignup(env.DB, user, payload);
  else fail(400, '가입 관리 작업을 확인해 주세요.');
  return json(await enrollmentState(env.DB, env), payload.action === 'add-domain' ? 201 : 200);
}
