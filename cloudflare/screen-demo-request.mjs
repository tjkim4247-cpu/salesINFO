import crm from '../dist/server/index.js';
import { browserD1 } from './screen-demo-db.mjs';

const owner = 'local-owner';
const firstAccount = 'proposal-staff-5'; // Owns the sample draft quote.

function forbidden(error) {
  return Response.json({ error }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
}

export async function demoRequest(database, request, account) {
  const url = new URL(request.url);
  if ((url.pathname.startsWith('/api/auth/') && url.pathname !== '/api/auth/mode') ||
      ['/api/intake-key', '/api/admin/staff', '/api/admin/enrollment'].includes(url.pathname) || url.pathname.startsWith('/api/jobs/')) {
    return forbidden('시안에서는 외부 연동과 실제 로그인 설정을 사용하지 않습니다.');
  }
  const db = browserD1(database);
  const id = account === null ? firstAccount : account;
  const member = typeof id === 'string' && await db.prepare(`SELECT id, name, verifiedEmail FROM members
    WHERE id = ? AND active = 1 AND (id = ? OR EXISTS (
      SELECT 1 FROM staff_access WHERE memberId = members.id AND email = members.verifiedEmail AND enabled = 1
    ))`).bind(id, owner).first();
  if (!member) return forbidden('사용할 수 없는 시안 계정입니다. 기본 계정으로 다시 열어 주세요.');

  // Only the identity comes from the demo. CRM membership looks up the role for every request.
  const headers = new Headers(request.headers);
  headers.delete('Cookie');
  if (request.method === 'POST') headers.set('Origin', url.origin);
  headers.set('oai-authenticated-user-id', member.id);
  headers.set('oai-authenticated-user-email', member.verifiedEmail);
  headers.set('oai-authenticated-user-full-name', encodeURIComponent(member.name));
  headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf-8');
  return crm.fetch({ url: request.url, method: request.method, headers, body: request.body }, {
    DB: db, SALESINFO_OWNER_ID: owner, SALESINFO_LOCAL_QUOTE_MAIL: true,
  });
}
