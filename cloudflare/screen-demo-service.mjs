import initSqlJs from 'sql.js';
import crm from '../dist/server/index.js';
import { applyDemoMigrations, browserD1 } from './screen-demo-db.mjs';

const owner = 'local-owner';
const ownerName = '시연 운영 관리자';
const ownerEmail = 'demo-admin@salesinfo.example';
const store = 'workspace';
// The proposal has its own baseline while older browser demo records remain in IndexedDB.
const key = 'proposal-workspace';
const scope = self.registration.scope;
let storage;
let sqlite;
let samples;
let work = Promise.resolve();

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

function errorResponse(error, status) {
  return Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

function openStorage() {
  storage ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('salesinfo-browser-demo', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    storage = undefined;
    throw error;
  });
  return storage;
}

function readSnapshot(storageDb) {
  return new Promise((resolve, reject) => {
    const request = storageDb.transaction(store).objectStore(store).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function saveSnapshot(storageDb, expected, bytes) {
  return new Promise((resolve, reject) => {
    const transaction = storageDb.transaction(store, 'readwrite');
    const table = transaction.objectStore(store);
    const latest = table.get(key);
    let saved = false;
    latest.onsuccess = () => {
      if ((latest.result?.revision ?? 0) !== expected) return;
      table.put({ revision: expected + 1, bytes }, key);
      saved = true;
    };
    transaction.oncomplete = () => resolve(saved);
    transaction.onabort = () => reject(transaction.error);
  });
}

function sampleData() {
  samples ??= fetch(new URL('screen-demo-samples.sqlite', scope), { cache: 'no-cache' }).then(async response => {
    if (!response.ok) throw new Error('Sample database unavailable');
    return new Uint8Array(await response.arrayBuffer());
  }).catch(error => {
    samples = undefined;
    throw error;
  });
  return samples;
}

async function runDemoRequest(request, url, clientId) {
  if (request.method === 'POST') {
    const client = await self.clients.get(clientId);
    const requestOrigin = request.headers.get('Origin');
    if (!client || new URL(client.url).origin !== url.origin || request.mode === 'navigate' ||
        (requestOrigin && requestOrigin !== url.origin)) {
      return errorResponse('체험 시안 화면에서 요청을 다시 실행해 주세요.', 403);
    }
  }
  if ((url.pathname.startsWith('/api/auth/') && url.pathname !== '/api/auth/mode') ||
      ['/api/intake-key', '/api/admin/staff', '/api/admin/enrollment'].includes(url.pathname) || url.pathname.startsWith('/api/jobs/')) {
    return errorResponse('시안에서는 외부 연동과 실제 로그인 설정을 사용하지 않습니다.', 403);
  }
  sqlite ??= initSqlJs({ locateFile: filename => new URL(filename, scope).href }).catch(error => {
    sqlite = undefined;
    throw error;
  });
  const [SQL, storageDb] = await Promise.all([sqlite, openStorage()]);
  const snapshot = await readSnapshot(storageDb);
  const database = new SQL.Database(snapshot?.bytes ?? await sampleData());
  try {
    const migrated = applyDemoMigrations(database, DEMO_MIGRATIONS);
    const before = database.exec('SELECT total_changes()')[0].values[0][0];
    const headers = new Headers(request.headers);
    headers.delete('Cookie');
    // Fetch can omit Origin for same-origin browser requests; the client is checked above.
    if (request.method === 'POST') headers.set('Origin', url.origin);
    headers.set('oai-authenticated-user-id', owner);
    headers.set('oai-authenticated-user-email', ownerEmail);
    headers.set('oai-authenticated-user-full-name', encodeURIComponent(ownerName));
    headers.set('oai-authenticated-user-full-name-encoding', 'percent-encoded-utf-8');
    const response = await crm.fetch({ url: request.url, method: request.method, headers, body: request.body }, {
      DB: browserD1(database), SALESINFO_OWNER_ID: owner, SALESINFO_LOCAL_QUOTE_MAIL: true,
    });
    const changed = database.exec('SELECT total_changes()')[0].values[0][0] !== before;
    if (response.ok && (migrated || changed)) {
      if (!await saveSnapshot(storageDb, snapshot?.revision ?? 0, database.export())) {
        return errorResponse('다른 탭에서 먼저 변경했습니다. 최신 내용을 불러온 뒤 다시 저장해 주세요.', 409);
      }
    }
    return response;
  } finally {
    database.close();
  }
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin ||
      !(url.pathname.startsWith('/api/') || /^\/quotes\/Q-[A-F0-9]{32}\/(print|pdf)$/.test(url.pathname))) return;
  const result = work.then(() => runDemoRequest(event.request, url, event.clientId)).catch(() =>
    errorResponse('이 브라우저의 시안 저장소를 열거나 저장하지 못했습니다. 사이트 저장을 허용한 뒤 다시 시도해 주세요.', 503));
  work = result.then(() => undefined);
  event.respondWith(result);
});
