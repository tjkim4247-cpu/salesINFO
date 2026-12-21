import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pages from '../pages-dist/_worker.js';
import { localDatabase } from './local-db.mjs';

const origin = 'https://salesinfo-preview.example';
const reviewer = 'preview-reviewer@example.test';
const issuer = 'https://salesinfo-test.cloudflareaccess.com';
const audience = 'salesinfo-preview-test';
const DB = localDatabase();
const fixture = readFileSync(new URL('../cloudflare/seed-liftworks.sql', import.meta.url), 'utf8')
  .split(';').map(sql => sql.trim()).filter(Boolean);
const addSamples = () => DB.batch(fixture.map(sql => DB.prepare(sql)));
await addSamples();

const env = { DB, SALESINFO_ACCESS_ISSUER: issuer, SALESINFO_ACCESS_AUDIENCE: audience, SALESINFO_PAGES_REVIEWER_EMAIL: reviewer };
const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
const jwk = { ...await exportJWK(publicKey), kid: 'test-access-key', alg: 'RS256' };
const nativeFetch = globalThis.fetch;
globalThis.fetch = async input => {
  assert.equal(new URL(input).href, issuer + '/cdn-cgi/access/certs');
  return Response.json({ keys: [jwk] });
};

const sign = (email, aud = audience, expires = '5m') => new SignJWT({ email })
  .setProtectedHeader({ alg: 'RS256', kid: jwk.kid })
  .setIssuer(issuer).setAudience(aud).setIssuedAt().setExpirationTime(expires).sign(privateKey);

async function request(path, token, body, bindings = env) {
  const headers = new Headers();
  if (token) headers.set('Cf-Access-Jwt-Assertion', token);
  if (body) {
    headers.set('Origin', origin);
    headers.set('Content-Type', 'application/json');
  }
  return pages.fetch(new Request(origin + path, { headers, method: body ? 'POST' : 'GET',
    body: body && JSON.stringify(body) }), bindings);
}

try {
  assert.equal((await request('/', undefined, undefined, { DB })).status, 503);
  assert.equal((await request('/')).status, 401);
  assert.equal((await request('/api/workspace', await sign(reviewer, 'different-app'))).status, 401);
  assert.equal((await request('/api/workspace', await sign(reviewer, audience, 1))).status, 401);
  assert.equal((await request('/api/workspace', await sign('outside@example.test'))).status, 403);
  const token = await sign(reviewer);
  const home = await request('/', token);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /<title>salesINFO/);
  const initial = await (await request('/api/workspace', token)).json();
  assert.equal(initial.user.role, 'admin');
  assert.equal(initial.quoteMailMode, 'simulation');
  const quote = initial.quotes.find(item => item.title === '[샘플] 리프트웍스 공정 진단 견적');
  assert.equal(quote.total, 1320000);
  const note = 'Pages 견적 저장 통합 검증';
  const saved = await request('/api/quotes', token, {
    action: 'edit', id: quote.id, version: quote.version,
    values: { ...quote, recipient: 'saved', note },
  });
  assert.equal(saved.status, 200, await saved.clone().text());
  await addSamples();
  const updated = await (await request('/api/workspace', token)).json();
  assert.equal(updated.quotes.find(item => item.id === quote.id).note, note);
  assert.equal(updated.quotes.find(item => item.id === quote.id).version, quote.version + 1);
  const signedOut = await request('/signout-with-chatgpt', token);
  assert.equal(signedOut.headers.get('Location'), '/cdn-cgi/access/logout');
  console.log('Pages build: private Access gate and seeded Liftworks quote read, edit and persistence passed');
} finally {
  globalThis.fetch = nativeFetch;
}
