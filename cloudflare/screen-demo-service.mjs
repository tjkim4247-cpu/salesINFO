import initSqlJs from 'sql.js';
import { applyDemoMigrations } from './screen-demo-db.mjs';
import { demoRequest } from './screen-demo-request.mjs';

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

// Ask the originating document, including after the worker has been suspended.
// A shared "current user" would let switching tabs change the author of a save.
async function tabAccount(clientId, request, url) {
  // Preview windows have no originating client. They only need reader access.
  if (!clientId && request.method === 'GET' && (url.pathname.startsWith('/quotes/') ||
      /^\/api\/attachments\/F-[0-9A-F]{32}\/preview$/.test(url.pathname))) return null;
  const client = clientId && await self.clients.get(clientId);
  if (!client || new URL(client.url).origin !== url.origin) return undefined;
  if (request.method === 'POST') {
    const requestOrigin = request.headers.get('Origin');
    if (request.mode === 'navigate' || (requestOrigin && requestOrigin !== url.origin)) return undefined;
  }
  const { port1, port2 } = new MessageChannel();
  let timeout;
  try {
    return await new Promise(resolve => {
      timeout = setTimeout(resolve, 3000);
      port1.onmessage = event => resolve(event.data);
      client.postMessage('salesinfo:demo-account', [port2]);
    });
  } finally {
    clearTimeout(timeout);
    port1.close();
  }
}

async function runDemoRequest(request, account) {
  if (account === undefined) return errorResponse('시안 계정을 확인하지 못했습니다. 화면을 새로고침해 주세요.', 403);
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
    const response = await demoRequest(database, request, account);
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
  const account = tabAccount(event.clientId, event.request, url);
  const result = work.then(async () => runDemoRequest(event.request, await account)).catch(() =>
    errorResponse('이 브라우저의 시안 저장소를 열거나 저장하지 못했습니다. 사이트 저장을 허용한 뒤 다시 시도해 주세요.', 503));
  work = result.then(() => undefined);
  event.respondWith(result);
});
