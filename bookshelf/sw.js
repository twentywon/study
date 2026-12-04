/* 강의 서재(태블릿 앱) 서비스 워커
   - 앱 화면: 인터넷이 되면 늘 새로 받아(고친 내용이 바로 반영) 저장해 두고, 안 되면 저장해 둔 것을 쓴다.
   - '_blob/<id>': 이 기기 IndexedDB(study-local)에 넣어 둔 그림·PDF를 내준다.
   - pdf.js·글꼴 등 고정 주소 파일: 한 번 받아 두고 계속 쓴다. */
const APP = 'study-app-v2', LIB = 'study-lib-v1';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    await (await caches.open(APP)).addAll(SHELL).catch(() => {});
    await (await caches.open(LIB)).addAll([PDFJS + 'pdf.min.js', PDFJS + 'pdf.worker.min.js']).catch(() => {});
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => { for (const k of await caches.keys()) if (![APP, LIB].includes(k)) await caches.delete(k); await self.clients.claim(); })());
});
let dbp = null;
const openDb = () => (dbp ||= new Promise((res, rej) => { const r = indexedDB.open('study-local'); r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); }; }));
async function blobResponse(id, req) {
  const db = await openDb();
  if (!db.objectStoreNames.contains('blobs')) return new Response('없음', { status: 404 });
  const b = await new Promise((res, rej) => { const r = db.transaction('blobs').objectStore('blobs').get(id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  if (!b) return new Response('이 기기에 없는 파일입니다', { status: 404 });
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (range && (range[1] || range[2])) {
    const size = b.size; let s = range[1] ? +range[1] : size - +range[2]; let e = range[1] && range[2] ? +range[2] : size - 1; s = Math.max(0, s); e = Math.min(size - 1, e);
    return new Response(b.slice(s, e + 1), { status: 206, headers: { 'Content-Type': b.type, 'Content-Range': `bytes ${s}-${e}/${size}`, 'Content-Length': String(e - s + 1), 'Accept-Ranges': 'bytes' } });
  }
  return new Response(b, { headers: { 'Content-Type': b.type || 'application/octet-stream', 'Content-Length': String(b.size), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' } });
}
const SCOPE = new URL(self.registration.scope).pathname;
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin && url.pathname.startsWith(SCOPE + '_blob/')) { e.respondWith(blobResponse(decodeURIComponent(url.pathname.slice(SCOPE.length + 6)), req)); return; }
  if (url.href.startsWith(PDFJS) || url.host === 'fonts.gstatic.com' || url.host === 'fonts.googleapis.com') {
    e.respondWith(caches.open(LIB).then(async (l) => (await l.match(req)) || fetch(req).then((r) => { if (r.ok || r.type === 'opaque') l.put(req, r.clone()); return r; })));
    return;
  }
  if (url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(APP); const key = req.mode === 'navigate' ? 'index.html' : req;
    try { const r = await fetch(req, { cache: 'no-cache' }); if (r.ok) c.put(key, r.clone()); return r; }
    catch { return (await c.match(key, { ignoreSearch: true })) || (await c.match('index.html')) || Response.error(); }
  })());
});
