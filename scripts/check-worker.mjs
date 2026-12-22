import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import deployedWorker, { createWorker } from '../cloudflare/worker.mjs';
import { localDatabase, openLocalSqlite } from './local-db.mjs';

const origin = 'https://salesinfo.test';
const directory = mkdtempSync(join(tmpdir(), 'salesinfo-worker-'));
const workFile = join(directory, 'work.sqlite');
const workSqlite = openLocalSqlite(workFile);
const seed = readFileSync(new URL('../cloudflare/seed-workers-demo.sql', import.meta.url), 'utf8');
const demoFile = join(directory, 'demo.sqlite');
const demoSqlite = openLocalSqlite(demoFile);
const WORK_DB = localDatabase(workFile);
const DEMO_DB = localDatabase(demoFile);

try {
  workSqlite.exec("INSERT INTO salesinfo_data_scope VALUES (1, 'work')");
  demoSqlite.exec("INSERT INTO salesinfo_data_scope VALUES (1, 'demo')");
  workSqlite.exec(seed);
  demoSqlite.exec(seed);
  demoSqlite.exec(seed);
  assert.equal(workSqlite.prepare('SELECT count(*) AS count FROM accounts').get().count, 0);
  assert.equal(demoSqlite.prepare('SELECT count(*) AS count FROM accounts').get().count, 2);

  const env = {
    WORK_DB, DEMO_DB,
    PDF_ASSETS: {
      fetch: async url => {
        assert.equal(new URL(url).pathname, '/quote-font.gz');
        return new Response(readFileSync(new URL('../dist/server/pdf-assets/quote-font.gz', import.meta.url)));
      },
    },
    SALESINFO_ACCESS_ISSUER: 'https://salesinfo-test.cloudflareaccess.com',
    SALESINFO_ACCESS_AUDIENCE: 'crm-test',
    SALESINFO_OWNER_EMAIL: 'owner@salesinfo.example',
  };
  const worker = createWorker(async (token, issuer, audience) => {
    assert.equal(issuer, env.SALESINFO_ACCESS_ISSUER);
    assert.equal(audience, 'crm-test');
    if (token === 'owner-session') return { email: env.SALESINFO_OWNER_EMAIL, sub: 'owner-sub' };
    if (token === 'staff-session') return { email: 'staff@salesinfo.example', sub: 'staff-sub' };
    throw new Error('Invalid Access session');
  });

  const request = (path, options = {}, handler = worker, bindings = env) =>
    handler.fetch(new Request(origin + path, options), bindings, {});

  assert.equal((await request('/')).headers.get('Location'), '/demo/');
  assert.equal((await request('/crm')).headers.get('Location'), '/crm/');
  assert.equal((await request('/api/workspace')).status, 404);
  assert.equal((await request('/crm/api/workspace')).status, 401);
  assert.equal((await request('/crm/api/workspace', {
    headers: { 'oai-authenticated-user-id': 'workers-owner' },
  })).status, 401);
  assert.equal((await request('/crm/api/workspace', {
    headers: { 'Cf-Access-Jwt-Assertion': 'invalid' },
  }, deployedWorker)).status, 401);
  assert.equal((await request('/crm/api/workspace', {
    headers: { 'Cf-Access-Jwt-Assertion': 'staff-session', 'oai-authenticated-user-id': 'workers-owner' },
  })).status, 403);

  const owner = { 'Cf-Access-Jwt-Assertion': 'owner-session' };
  const home = await request('/crm/', { headers: owner });
  assert.equal(home.status, 200);
  assert.match(await home.text(), /name="salesinfo-base" content="\/crm"/);
  assert.equal((await request('/crm/app.js', { headers: owner })).status, 200);
  assert.equal((await request('/crm/logout', { headers: owner })).headers.get('Location'), '/cdn-cgi/access/logout');
  const snapshot = async () => {
    const response = await request('/crm/api/workspace', { headers: owner });
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const initial = await snapshot();
  assert.equal(initial.user.auth, 'access');
  assert.equal(initial.user.role, 'admin');
  assert.deepEqual(initial.accounts, []);
  const account = { name: '업무용 격리 검증', owner: initial.user.id, industry: 'CRM 검증', contact: '검증 담당자' };
  const saved = await request('/crm/api/records', {
    method: 'POST', headers: { ...owner, Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'create', kind: 'account', values: account }),
  });
  assert.equal(saved.status, 201, await saved.clone().text());
  const { id } = await saved.json();
  assert.equal((await snapshot()).accounts.find(row => row.id === id).name, account.name);
  assert.equal(workSqlite.prepare('SELECT name FROM accounts WHERE id = ?').get(id).name, account.name);
  assert.equal(demoSqlite.prepare('SELECT name FROM accounts WHERE id = ?').get(id), undefined);

  workSqlite.prepare(`INSERT INTO deals (id, name, accountId, owner, stage, amount, close, next, outcome, createdAt)
    VALUES ('D-71000000000000000000000000000001', '견적 PDF 검증', ?, ?, '제안', 10, '2027-01-15', '', '', '2026-12-22T11:00:00')`).run(id, initial.user.id);
  const workQuote = 'Q-71000000000000000000000000000001';
  workSqlite.prepare(`INSERT INTO quotes (id, dealId, owner, customerName, customerContact, title, validUntil, itemsJson,
    taxRate, net, tax, total, note, status, createdAt)
    VALUES (?, 'D-71000000000000000000000000000001', ?, '견적 PDF 검증', '', '시연 검증 견적', '2027-01-15',
    '[{"name":"검증 용기","quantity":10,"unitPrice":10000}]', 10, 100000, 10000, 110000, '', '승인', '2026-12-22T11:00:00')`).run(workQuote, initial.user.id);
  const pdf = await request('/crm/quotes/' + workQuote + '/pdf', { headers: owner });
  assert.equal(pdf.status, 200, await pdf.clone().text());
  assert.equal(pdf.headers.get('Content-Type'), 'application/pdf');
  assert.equal(new TextDecoder().decode(new Uint8Array(await pdf.arrayBuffer()).slice(0, 5)), '%PDF-');
  assert.equal((await request('/quote-font.gz')).status, 404);

  const quote = await request('/demo/?view=quotes&id=Q-70000000000000000000000000000001');
  assert.equal(quote.status, 200);
  const quoteHtml = await quote.text();
  assert.match(quoteHtml, /1,000/);
  assert.match(quoteHtml, /330원/);
  assert.match(quoteHtml, /495,000원/);
  assert.match(quoteHtml, /view=orders&amp;id=O-/);
  const order = await (await request('/demo/?view=orders&id=O-70000000000000000000000000000001')).text();
  assert.match(order, /495,000원/);
  assert.match(order, /view=quotes&amp;id=Q-/);
  const customers = await (await request('/demo/?view=accounts')).text();
  assert.match(customers, /라이트웨이브/);
  assert.doesNotMatch(customers, /업무용 격리 검증|@salesinfo\.example/);
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal((await request('/demo/', { method, headers: owner })).status, 405);
  }
  assert.equal((await request('/demo/api/workspace')).status, 404);
  assert.equal((await request('/demo/?view=quotes&id=missing')).status, 404);
  assert.equal((await request('/demo/', {}, worker, { ...env, DEMO_DB: env.WORK_DB })).status, 503);
  assert.equal((await request('/crm/api/workspace', { headers: owner }, worker, { ...env, WORK_DB: env.DEMO_DB })).status, 503);
  assert.equal(demoSqlite.prepare('SELECT count(*) AS count FROM accounts').get().count, 2);
  console.log('Workers: Access authorization, business save/reload, synthetic quote/order, read-only demo, and D1 binding isolation passed');
} finally {
  WORK_DB.close();
  DEMO_DB.close();
  workSqlite.close();
  demoSqlite.close();
  rmSync(directory, { recursive: true, force: true });
}
