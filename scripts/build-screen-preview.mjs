import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import initSqlJs from 'sql.js';
import crm from '../dist/server/index.js';
import { applyDemoMigrations } from '../cloudflare/screen-demo-db.mjs';
import { createDemoBaseline } from './screen-demo-baseline.mjs';
import { reportSampleMigration, reportQuoteMigration, acceptedExampleMigration } from './report-samples.mjs';

const root = new URL('../', import.meta.url);
const output = new URL('.salesinfo-local/browser-demo/', root);
const {database, migrations} = await createDemoBaseline(await initSqlJs());
assert.equal(database.exec('PRAGMA foreign_key_check').length, 0);
assert.deepEqual(database.exec(`SELECT (SELECT count(DISTINCT nameKey) FROM accounts),
  (SELECT count(*) FROM members WHERE active=1), (SELECT count(*) FROM deals)`)[0].values, [[20, 10, 10]]);
assert.deepEqual(database.exec(`SELECT count(*) FROM quotes q, json_each(q.itemsJson) i
  LEFT JOIN catalog_items item ON item.id=json_extract(i.value, '$.catalogId')
  WHERE item.id IS NULL OR item.unitPrice<>json_extract(i.value, '$.unitPrice')`)[0].values, [[0]]);
assert.deepEqual(database.exec(`SELECT count(*) FROM field_orders o JOIN quotes q ON q.id=o.quoteId
  WHERE q.status='승인' AND o.total=q.total`)[0].values, [[2]]);
assert.equal(database.exec('SELECT id FROM catalog_items WHERE codeKey <> lower(code)').length, 0);

async function readAsset(path) {
  const response = await crm.fetch(new Request(`https://salesinfo-screen.example${path}`), { SALESINFO_GOOGLE_MAPS_EMBED_KEY: process.env.SALESINFO_GOOGLE_MAPS_EMBED_KEY }, {});
  assert.equal(response.status, 200, `Could not export ${path}`);
  return response.text();
}

const page = await readAsset('/');
const banner = `<div class="screen-preview-banner">
          <div class="demo-notice"><strong>고객 제안용 시안</strong><span>샘플·테스트 입력은 이 브라우저에 저장됩니다.</span></div>
          <span id="demo-permissions"></span>
          <label for="demo-account">계정 전환</label>
          <select class="select" id="demo-account" aria-describedby="demo-permissions" disabled>
            <option>계정 확인 중…</option>
          </select>
        </div>`;
const html = page.replace('<script src="app.js" defer></script>', '<script src="screen-preview.js" defer></script>')
  .replace('<meta name="theme-color"', '<meta name="robots" content="noindex, nofollow">\n  <meta name="salesinfo-mode" content="proposal">\n  <meta name="theme-color"')
  .replace('<header class="workspace-header">', `<header class="workspace-header">\n        ${banner}`)
  .replaceAll('서버에서 새로고침', '시안 새로고침');
assert.match(html, /screen-preview\.js/);
assert.match(html, /screen-preview-banner/);

const assets = [...html.matchAll(/(?:href|src)="([a-z-]+\.(?:js|css))"/g)].map(match => match[1]);
assets.push('app.js', 'catalog-import-xlsx.js');
await mkdir(output, { recursive: true });
// Seed fresh browsers and deliver exactly the same additions to existing snapshots.
const examples = [reportSampleMigration(database), reportQuoteMigration(database), acceptedExampleMigration(database)];
migrations.push(...examples);
applyDemoMigrations(database, examples);
assert.deepEqual(database.exec('PRAGMA foreign_key_check'), []);
assert.deepEqual(database.exec(`SELECT (SELECT count(*) FROM accounts), (SELECT count(*) FROM deals),
  (SELECT count(*) FROM field_orders), (SELECT count(*) FROM pack_reorders), (SELECT count(*) FROM quotes)`)[0].values,
  [[31,48,10,17,27]]);
const sampleBytes = database.export();
await writeFile(new URL('screen-demo-samples.sqlite', output), sampleBytes);
database.close();
await copyFile(new URL('cloudflare/screen-preview.js', root), new URL('screen-preview.js', output));
await copyFile(new URL('node_modules/sql.js/dist/sql-wasm-browser.wasm', root), new URL('sql-wasm-browser.wasm', output));
await copyFile(new URL('node_modules/sql.js/LICENSE', root), new URL('sql-js-LICENSE.txt', output));
const uiHash = createHash('sha256');
for (const filename of assets.filter(filename => filename !== 'screen-preview.js')) {
  let contents = await readAsset(`/${filename}`);
  if (filename === 'style.css') {
    contents += '\n' + await readFile(new URL('cloudflare/screen-preview.css', root), 'utf8');
  }
  uiHash.update(filename).update(contents);
  await writeFile(new URL(filename, output), contents);
}

await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['cloudflare/screen-demo-service.mjs'],
  outfile: fileURLToPath(new URL('screen-demo-service.js', output)),
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  define: { DEMO_MIGRATIONS: JSON.stringify(migrations) },
});

const serviceVersion = createHash('sha256').update(await readFile(new URL('screen-demo-service.js', output)))
  .update(await readFile(new URL('screen-preview.js', output)))
  .update(sampleBytes).digest('hex').slice(0, 16);
// Keep the demo picker, its dialog hooks and styles on the same cache version.
const uiVersion = uiHash.update(serviceVersion).digest('hex').slice(0, 16);
const versionedPage = html.replace('src="screen-preview.js"', `src="screen-preview.js" data-worker="/screen-demo-service.js?v=${serviceVersion}"`)
  .replace(/(href|src)="([a-z-]+\.(?:js|css))"/g, `$1="$2?v=${uiVersion}"`);
await writeFile(new URL('index.html', output), versionedPage);

await writeFile(new URL('_headers', output), `/*\n  Cache-Control: no-cache\n  X-Robots-Tag: noindex, nofollow\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js; frame-src 'self' https://postcode.map.kakao.com https://www.google.com/maps/embed/ https://www.google.com/maps; upgrade-insecure-requests; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\n`);
await writeFile(new URL('robots.txt', output), 'User-agent: *\nDisallow: /\n');
await writeFile(new URL('404.html', output), '<!doctype html><html lang="ko"><meta charset="utf-8"><title>salesINFO 체험 시안</title><p>이 주소는 체험 시안에서 사용할 수 없습니다.</p><a href="/">영업 현황으로 이동</a></html>');
console.log(`Browser demo built at ${fileURLToPath(output)}`);
