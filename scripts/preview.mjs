import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import worker from '../dist/server/index.js';
import { createDemoPreview } from './demo-preview.mjs';
import { localDatabase } from './local-db.mjs';

const demoMode = process.argv.includes('--demo');
const directory = new URL('../.salesinfo-local/', import.meta.url);
const databaseFile = fileURLToPath(new URL(demoMode ? 'demo.sqlite' : 'crm.sqlite', directory));
if (demoMode && !existsSync(databaseFile)) {
  console.error('먼저 node scripts/seed-demo.mjs를 실행해 데모 데이터를 생성하세요.');
  process.exit(1);
}
mkdirSync(directory, { recursive: true });
const DB = localDatabase(databaseFile);
if (demoMode) {
  for (const file of ['seed-pack-demo.sql','seed-pack-journey.sql']) {
    const sql = readFileSync(new URL('../cloudflare/'+file,import.meta.url),'utf8');
    await DB.batch(sql.split(';').map(s=>s.trim()).filter(Boolean).map(s=>DB.prepare(s)));
  }
}
const port = demoMode ? 4182 : 4181;
const origin = `http://127.0.0.1:${port}`;
const demo = demoMode ? createDemoPreview(DB, origin) : null;

createServer(async (incoming, outgoing) => {
  try {
    const url = new URL(incoming.url, origin);
    if (demo && (incoming.headers.host !== url.host || url.origin !== origin)) {
      outgoing.writeHead(400).end('Invalid demo host');
      return;
    }
    if (demo && url.pathname === '/__demo') {
      await demo.handleSelection(incoming, outgoing);
      return;
    }
    const headers = new Headers(incoming.headers);
    // Loopback development identity. Hosted requests use the authenticated Sites identity.
    if (demo) {
      await demo.setIdentity(headers);
    } else {
      headers.set('oai-authenticated-user-id', 'local-owner');
      headers.set('oai-authenticated-user-full-name', encodeURIComponent('salesINFO 로컬 관리자'));
      headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf-8');
    }
    const hasBody = !['GET', 'HEAD'].includes(incoming.method);
    const request = new Request(url, {
      method: incoming.method, headers, ...(hasBody ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}),
    });
    let response = await worker.fetch(request, { DB, SALESINFO_OWNER_ID: 'local-owner', SALESINFO_LOCAL_QUOTE_MAIL: true,
      SALESINFO_GOOGLE_MAPS_EMBED_KEY: process.env.SALESINFO_GOOGLE_MAPS_EMBED_KEY });
    if (demo && incoming.method === 'GET' && url.pathname === '/') response = await demo.decorate(response);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch {
    outgoing.writeHead(500).end('Unable to serve salesINFO preview');
  }
}).listen(port, '127.0.0.1', () => console.log(origin));
