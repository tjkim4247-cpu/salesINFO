import { createRemoteJWKSet, jwtVerify } from 'jose';
import crm from '../dist/server/workers.js';
import { demoResponse } from './demo.mjs';

const accessKeys = new Map();
const ownerId = 'workers-owner';
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const privateHeaders = { ...headers, 'X-Robots-Tag': 'noindex, nofollow' };
const retiredServiceWorker = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.registration.unregister()));`;

async function accessIdentity(token, issuer, audience) {
  if (!accessKeys.has(issuer)) {
    accessKeys.set(issuer, createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer)));
  }
  const { payload } = await jwtVerify(token, accessKeys.get(issuer), {
    issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'email', 'sub'],
  });
  return payload;
}

function reject(error, status) {
  return Response.json({ error }, { status, headers: privateHeaders });
}

function redirect(location, status = 302) {
  return new Response(null, { status, headers: { ...privateHeaders, Location: location } });
}

async function hasDatabasePurpose(db, purpose) {
  if (!db) return false;
  try {
    const row = await db.prepare('SELECT purpose FROM salesinfo_data_scope WHERE id = 1').first();
    return row?.purpose === purpose;
  } catch {
    return false;
  }
}

async function serveCrm(request, url, env, context, verifyIdentity) {
  const issuer = env.SALESINFO_ACCESS_ISSUER?.trim().replace(/\/$/, '');
  const audience = env.SALESINFO_ACCESS_AUDIENCE?.trim();
  const ownerEmail = env.SALESINFO_OWNER_EMAIL?.trim().toLowerCase();
  if (!issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !audience || !ownerEmail) {
    return reject('내부 CRM의 로그인 설정을 확인해 주세요.', 503);
  }

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return reject('Cloudflare Access로 로그인해 주세요.', 401);
  let actor;
  try {
    actor = await verifyIdentity(token, issuer, audience);
  } catch {
    return reject('Cloudflare Access로 다시 로그인해 주세요.', 401);
  }
  const email = typeof actor.email === 'string' ? actor.email.trim().toLowerCase() : '';
  if (!/^[!-~]+@[!-~]+$/.test(email) || typeof actor.sub !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(actor.sub)) {
    return reject('로그인 계정 정보를 확인해 주세요.', 401);
  }

  url.pathname = url.pathname.slice('/crm'.length);
  if (url.pathname === '/logout' && request.method === 'GET') {
    return redirect('/cdn-cgi/access/logout');
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/quotes/')) {
    if (!await hasDatabasePurpose(env.WORK_DB, 'work')) {
      return reject('업무용 D1 연결을 확인해 주세요.', 503);
    }
  }

  const runningRequest = new Request(url, request);
  runningRequest.headers.delete('Cookie');
  runningRequest.headers.delete('Cf-Access-Jwt-Assertion');
  runningRequest.headers.delete('X-Salesinfo-Intake-Key');
  runningRequest.headers.set('oai-authenticated-user-id', email === ownerEmail ? ownerId : `access:${actor.sub}`);
  runningRequest.headers.set('oai-authenticated-user-email', email);
  runningRequest.headers.set('oai-authenticated-user-full-name', encodeURIComponent(email));
  runningRequest.headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf-8');
  const response = await crm.fetch(runningRequest, {
    DB: env.WORK_DB, PDF_ASSETS: env.PDF_ASSETS, SALESINFO_OWNER_ID: ownerId, SALESINFO_AUTH_MODE: 'access',
    SALESINFO_GOOGLE_MAPS_EMBED_KEY: env.SALESINFO_GOOGLE_MAPS_EMBED_KEY,
  }, context);
  const responseHeaders = new Headers(response.headers);
  responseHeaders.set('X-Robots-Tag', privateHeaders['X-Robots-Tag']);
  const csp = responseHeaders.get('Content-Security-Policy');
  if (csp) responseHeaders.set('Content-Security-Policy', csp.replace(/frame-ancestors [^;]+/, "frame-ancestors 'none'"));
  if (url.pathname === '/' || url.pathname === '/index.html') {
    if (response.ok && request.method === 'GET') {
      const html = (await response.text()).replace('<head>', '<head><meta name="salesinfo-base" content="/crm">');
      return new Response(html, { headers: responseHeaders });
    }
  }
  return new Response(response.body, { status: response.status, headers: responseHeaders });
}

export function createWorker(verifyIdentity = accessIdentity) {
  return {
    async fetch(request, env, context) {
      const url = new URL(request.url);
      const path = url.pathname;
      const reading = request.method === 'GET' || request.method === 'HEAD';
      if (reading && (path === '/' || path === '/index.html' || path === '/demo')) return redirect('/demo/');
      if (reading && path === '/crm') return redirect(`/crm/${url.search}`);
      if (reading && path === '/screen-demo-service.js') {
        return new Response(request.method === 'HEAD' ? null : retiredServiceWorker, {
          headers: { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' },
        });
      }
      if (path.startsWith('/crm/')) return serveCrm(request, url, env, context, verifyIdentity);
      if (path === '/demo' || path.startsWith('/demo/')) {
        if (!reading) return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
        if (path === '/demo/style.css') {
          return crm.fetch(new Request(new URL('/style.css', url), { method: request.method }), {}, context);
        }
        if (path === '/demo/') {
          if (!await hasDatabasePurpose(env.DEMO_DB, 'demo')) return reject('외부 시연용 D1 연결을 확인해 주세요.', 503);
          return demoResponse(request, url, env.DEMO_DB);
        }
      }
      return new Response(null, { status: 404, headers });
    },
  };
}

export default createWorker();
