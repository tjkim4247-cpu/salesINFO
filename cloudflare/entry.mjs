import { createRemoteJWKSet, jwtVerify } from 'jose';
import crm from '../dist/server/index.js';

const keysByIssuer = new Map();
const protectedHeaders = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

function signingKeys(issuer) {
  if (!keysByIssuer.has(issuer)) {
    keysByIssuer.set(issuer, createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer)));
  }
  return keysByIssuer.get(issuer);
}

function reject(message, status) {
  return Response.json({ error: message }, { status, headers: protectedHeaders });
}

export default {
  async fetch(request, env, context) {
    const issuer = env.SALESINFO_ACCESS_ISSUER?.trim().replace(/\/$/, '');
    const audiences = env.SALESINFO_ACCESS_AUDIENCE?.split(',').map(value => value.trim()).filter(Boolean);
    const reviewer = env.SALESINFO_PAGES_REVIEWER_EMAIL?.trim().toLowerCase();
    if (!issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !audiences?.length || !reviewer) {
      return reject('비공개 시안의 Cloudflare Access 설정이 필요합니다.', 503);
    }

    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token) return reject('Cloudflare Access로 로그인해 주세요.', 401);
    let email;
    try {
      const { payload } = await jwtVerify(token, signingKeys(issuer), {
        issuer, audience: audiences, algorithms: ['RS256'], requiredClaims: ['exp', 'email'],
      });
      email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    } catch {
      return reject('Cloudflare Access로 다시 로그인해 주세요.', 401);
    }
    if (!email || email !== reviewer) return reject('이 시안에 등록된 검토자만 접속할 수 있습니다.', 403);

    const url = new URL(request.url);
    if (url.pathname === '/signout-with-chatgpt' && request.method === 'GET') {
      return new Response(null, { status: 302, headers: { ...protectedHeaders, Location: '/cdn-cgi/access/logout' } });
    }
    const headers = new Headers(request.headers);
    headers.delete('Cookie');
    headers.delete('Cf-Access-Jwt-Assertion');
    headers.set('oai-authenticated-user-id', 'local-owner');
    headers.set('oai-authenticated-user-email', email);
    headers.set('oai-authenticated-user-full-name', encodeURIComponent('시안 운영 관리자'));
    headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf-8');
    const previewEnv = { DB: env.DB, SALESINFO_OWNER_ID: 'local-owner', SALESINFO_LOCAL_QUOTE_MAIL: true,
      SALESINFO_GOOGLE_MAPS_EMBED_KEY: env.SALESINFO_GOOGLE_MAPS_EMBED_KEY };
    return crm.fetch(new Request(request, { headers }), previewEnv, context);
  },
};
