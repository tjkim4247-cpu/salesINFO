const teamEditor = user => user.role === 'admin' || user.role === 'manager';
const staffEmails = env => (env.SALESINFO_STAFF_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);

const managedStaffAllowed = `EXISTS (SELECT 1 FROM staff_access
  WHERE email = ? AND enabled = 1 AND (memberId IS NULL OR memberId = ?))`;
const memberUpdate = `ON CONFLICT(id) DO UPDATE SET name = excluded.name, role = excluded.role, active = 1, verifiedEmail = excluded.verifiedEmail
  WHERE name <> excluded.name OR role <> excluded.role OR active <> 1 OR verifiedEmail <> excluded.verifiedEmail`;

async function reconcileAssignments(db, env) {
  if (!env.SALESINFO_OWNER_ID) fail(503, '워크스페이스 관리자 설정이 필요합니다.');
  return statement(db, `UPDATE members SET active = 0 WHERE active = 1 AND id <> ?
    AND NOT EXISTS (SELECT 1 FROM staff_access WHERE email = members.verifiedEmail AND memberId = members.id AND enabled = 1)
    AND (EXISTS (SELECT 1 FROM staff_access WHERE email = members.verifiedEmail)
      OR verifiedEmail NOT IN (SELECT value FROM json_each(?)))`, [env.SALESINFO_OWNER_ID, JSON.stringify(staffEmails(env))]).run();
}

async function membership(db, user, env) {
  if (!env.SALESINFO_OWNER_ID) fail(503, '워크스페이스 관리자 설정이 필요합니다.');
  const { id, name, email } = user;
  if (id === env.SALESINFO_OWNER_ID) {
    await statement(db, `INSERT INTO members (id, name, role, active, verifiedEmail) VALUES (?, ?, 'admin', 1, ?) ${memberUpdate}`,
      [id, name, email]).run();
    await reconcileAssignments(db, env);
    return { id, name, role: 'admin' };
  }
  if (!email) fail(403, '등록된 이메일로 로그인해 주세요.');
  const legacy = Number(staffEmails(env).includes(email));
  const stamp = time();
  const recent = time(new Date(Date.now() - 15 * 60000));
  const [, , result] = await db.batch([
    statement(db, `INSERT INTO members (id, name, role, active, verifiedEmail)
      SELECT ?, ?, 'member', 1, ? WHERE ${managedStaffAllowed}
        OR (? = 1 AND NOT EXISTS (SELECT 1 FROM staff_access WHERE email = ?)) ${memberUpdate}`,
    [id, name, email, email, id, legacy, email]),
    statement(db, `UPDATE staff_access SET memberId = ?, lastSeenAt = ? WHERE email = ? AND enabled = 1
      AND (memberId IS NULL OR memberId = ?) AND (memberId IS NULL OR lastSeenAt IS NULL OR lastSeenAt < ?)`,
    [id, stamp, email, id, recent]),
    statement(db, `SELECT COALESCE((SELECT CASE WHEN enabled = 1 AND memberId = ? THEN role ELSE 'denied' END FROM staff_access WHERE email = ?),
      CASE WHEN ? = 1 THEN 'member' ELSE 'denied' END) AS role`, [id, email, legacy]),
  ]);
  const role = result.results[0].role;
  if (role === 'denied') fail(403, '등록된 이메일로 로그인해 주세요. 접근 권한은 관리자에게 문의하세요.');
  return { id, name, role };
}

async function staffDirectory(db, env) {
  const result = await db.prepare(`SELECT access.email, access.role, access.enabled, access.lastSeenAt, access.version,
    CASE WHEN members.verifiedEmail = access.email THEN members.name ELSE '' END AS name,
    CASE WHEN members.verifiedEmail = access.email THEN 1 ELSE 0 END AS linked
    FROM staff_access AS access LEFT JOIN members ON members.id = access.memberId ORDER BY access.email`).run();
  return { people: result.results, legacyCount: staffEmails(env).filter(address => !result.results.some(person => person.email === address)).length,
    emailLogin: { ready: emailReady(env), only: emailOnly(env) } };
}

async function saveStaffAccess(db, user, actorEmail, payload) {
  const address = email(payload).toLowerCase();
  if (!address || address === actorEmail) fail(422, '영업사원의 로그인 이메일을 입력해 주세요.');
  const role = choice(payload, 'role', '역할', ['member', 'manager']);
  const updating = payload.action === 'update';
  if (!updating && payload.action !== 'create') fail(400, '사용자 관리 작업을 확인해 주세요.');
  if (updating && (!Number.isSafeInteger(payload.version) || payload.version < 1 || typeof payload.enabled !== 'boolean')) {
    fail(422, '사용자 상태와 버전을 확인해 주세요.');
  }
  const enabled = !updating || payload.enabled;
  const stamp = time();
  const write = updating
    ? statement(db, `UPDATE staff_access SET role = ?, enabled = ?, updatedAt = ?, version = version + 1
        WHERE email = ? AND version = ?`, [role, Number(enabled), stamp, address, payload.version])
    : statement(db, `INSERT INTO staff_access (email, role, memberId, createdAt, updatedAt)
        VALUES (?, ?, (SELECT id FROM members WHERE verifiedEmail = ? AND role = 'member' ORDER BY active DESC, id LIMIT 1), ?, ?)
        ON CONFLICT(email) DO NOTHING`, [address, role, address, stamp, stamp]);
  const label = updating ? '사용자 권한 변경' : '사용자 등록';
  const details = `${address} · ${role === 'manager' ? '영업관리자' : '영업사원'} · ${enabled ? '사용 허용' : '사용 중지'}`;
  const [saved] = await db.batch([
    write,
    statement(db, `INSERT INTO admin_events (id, actor, action, detail, date)
      SELECT ?, ?, ?, ?, ? WHERE changes() = 1`, [idFor('AE'), user.id, label, details, stamp]),
    statement(db, `UPDATE members SET active = (SELECT enabled FROM staff_access WHERE email = ?)
      WHERE verifiedEmail = ? AND id = (SELECT memberId FROM staff_access WHERE email = ?) AND role = 'member'`, [address, address, address]),
    statement(db, `DELETE FROM email_sessions WHERE email = ? AND EXISTS
      (SELECT 1 FROM staff_access WHERE email = ? AND enabled = 0)`, [address, address]),
    statement(db, `DELETE FROM email_login_requests WHERE email = ? AND EXISTS
      (SELECT 1 FROM staff_access WHERE email = ? AND enabled = 0)`, [address, address]),
  ]);
  if (saved.meta.changes !== 1) fail(409, updating ? '다른 관리자가 변경했습니다. 사용자 목록을 다시 열어 주세요.' : '이미 등록된 이메일입니다. 목록에서 권한을 수정해 주세요.');
}

async function staffAccessApi(request, url, env) {
  if (url.pathname !== '/api/admin/staff') return null;
  if (!env.DB) fail(503, 'CRM 저장소를 연결하는 중입니다.');
  const { actor, user } = await authenticatedActor(request, env);
  requireAdmin(user);
  if (request.method === 'GET') return json(await staffDirectory(env.DB, env));
  if (request.method !== 'POST') fail(405, '요청 방식을 확인해 주세요.');
  const payload = await readRequest(request, url.origin);
  await saveStaffAccess(env.DB, user, actor.email, payload);
  return json(await staffDirectory(env.DB, env), payload.action === 'create' ? 201 : 200);
}
