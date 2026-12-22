import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import initSqlJs from 'sql.js';
import crm from '../dist/server/index.js';
import { applyDemoMigrations } from '../cloudflare/screen-demo-db.mjs';

const root = new URL('../', import.meta.url);
const output = new URL('.salesinfo-local/browser-demo/', root);
const migrationDirectory = new URL('drizzle/', root);
const migrations = await Promise.all((await readdir(migrationDirectory)).filter(name => name.endsWith('.sql')).sort()
  .map(async filename => ({ filename, sql: await readFile(new URL(filename, migrationDirectory), 'utf8') })));
migrations.push({ filename: 'demo:normalize-sample-item-codes', sql: `
  UPDATE catalog_items AS sample SET codeKey = lower(sample.code)
  WHERE sample.id IN ('CI-10000000000000000000000000000001', 'CI-10000000000000000000000000000002')
    AND sample.codeKey = sample.code AND sample.codeKey <> lower(sample.code)
    AND NOT EXISTS (SELECT 1 FROM catalog_items AS other WHERE other.codeKey = lower(sample.code));` });
migrations.push({ filename: 'demo:field-sample-parts', sql: await readFile(new URL('cloudflare/seed-pack-demo.sql', root), 'utf8') });
const SQL = await initSqlJs();
const database = new SQL.Database();
applyDemoMigrations(database, migrations);
for (const filename of ['seed-liftworks.sql', 'seed-screen-preview.sql']) {
  database.exec(await readFile(new URL(`cloudflare/${filename}`, root), 'utf8'));
}
const packJourney = {filename:'demo:pack-journey',sql:await readFile(new URL('cloudflare/seed-pack-journey.sql',root),'utf8')};
migrations.push(packJourney);
applyDemoMigrations(database,[packJourney]);
assert.equal(database.exec('PRAGMA foreign_key_check').length, 0);
assert.deepEqual(database.exec("SELECT total FROM quotes WHERE id='Q-10000000000000000000000000000001'")[0].values, [[1320000]]);
assert.equal(database.exec('SELECT id FROM catalog_items WHERE codeKey <> lower(code)').length, 0);

async function readAsset(path) {
  const response = await crm.fetch(new Request(`https://salesinfo-screen.example${path}`), {
    SALESINFO_GOOGLE_MAPS_EMBED_KEY: process.env.SALESINFO_GOOGLE_MAPS_EMBED_KEY,
  }, {});
  assert.equal(response.status, 200, `Could not export ${path}`);
  return response.text();
}

const page = await readAsset('/');
const html = page.replace('<script src="app.js" defer></script>', '<script src="screen-preview.js" defer></script>')
  .replace('<meta name="theme-color"', '<meta name="robots" content="noindex, nofollow">\n  <meta name="theme-color"')
  .replace('<header class="workspace-header">', '<header class="workspace-header">\n        <div class="screen-preview-banner"><strong>체험 시안</strong><span>샘플 데이터 · 이 브라우저에 저장됩니다</span></div>')
  .replaceAll('서버에서 새로고침', '시안 새로고침');
assert.match(html, /screen-preview\.js/);
assert.match(html, /screen-preview-banner/);

const assets = [...html.matchAll(/(?:href|src)="([a-z-]+\.(?:js|css))"/g)].map(match => match[1]);
assets.push('app.js', 'catalog-import-xlsx.js');
await mkdir(output, { recursive: true });
await writeFile(new URL('screen-demo-samples.sqlite', output), database.export());
database.close();
await copyFile(new URL('cloudflare/screen-preview.js', root), new URL('screen-preview.js', output));
await copyFile(new URL('node_modules/sql.js/dist/sql-wasm-browser.wasm', root), new URL('sql-wasm-browser.wasm', output));
await copyFile(new URL('node_modules/sql.js/LICENSE', root), new URL('sql-js-LICENSE.txt', output));
for (const filename of assets.filter(filename => filename !== 'screen-preview.js')) {
  let contents = await readAsset(`/${filename}`);
  if (filename === 'style.css') {
    contents += '\n.screen-preview-banner { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; padding: 5px clamp(12px, 3vw, 36px); background: #e9f1ff; color: #223f72; font-size: .8rem; }\n.profile-signout, main .operation-panel:has([data-action="intake-key"], a[href="#enrollment"]) { display: none; }\n';
  }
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

const serviceVersion = createHash('sha256').update(await readFile(new URL('screen-demo-service.js', output))).digest('hex').slice(0, 16);
await writeFile(new URL('index.html', output), html.replace('src="screen-preview.js"', `src="screen-preview.js?v=${serviceVersion}" data-worker="/screen-demo-service.js?v=${serviceVersion}"`));

await writeFile(new URL('_headers', output), `/*\n  X-Robots-Tag: noindex, nofollow\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js; frame-src 'self' https://postcode.map.kakao.com https://www.google.com/maps/embed/; upgrade-insecure-requests; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\n/screen-demo-service.js\n  Cache-Control: no-cache\n`);
await writeFile(new URL('robots.txt', output), 'User-agent: *\nDisallow: /\n');
await writeFile(new URL('404.html', output), '<!doctype html><html lang="ko"><meta charset="utf-8"><title>salesINFO 체험 시안</title><p>이 주소는 체험 시안에서 사용할 수 없습니다.</p><a href="/">영업 현황으로 이동</a></html>');
console.log(`Browser demo built at ${fileURLToPath(output)}`);
