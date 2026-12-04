/* 책장 오프라인 준비: 앱 화면은 인터넷이 되면 늘 새로 받아(고친 내용이 바로 반영) 저장해 두고, 안 되면 저장해 둔 것을 쓴다.
   PDF 도구(pdf.js)는 판이 고정된 주소라 한 번 받아 두고 계속 쓴다. 책 파일은 IndexedDB에 있으므로 여기서 다루지 않는다. */
const APP = 'bookshelf-app-v1', LIB = 'bookshelf-lib-v1';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(APP); await c.addAll(SHELL).catch(() => {});
    const l = await caches.open(LIB); await l.addAll([PDFJS + 'pdf.min.js', PDFJS + 'pdf.worker.min.js']).catch(() => {});
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (![APP, LIB].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.href.startsWith(PDFJS)) {
    e.respondWith(caches.open(LIB).then(async (l) => (await l.match(req)) || fetch(req).then((r) => { if (r.ok) l.put(req, r.clone()); return r; })));
    return;
  }
  if (url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(APP);
    try {
      const r = await fetch(req, { cache: 'no-cache' });
      if (r.ok) c.put(req.mode === 'navigate' ? 'index.html' : req, r.clone());
      return r;
    } catch {
      return (await c.match(req.mode === 'navigate' ? 'index.html' : req, { ignoreSearch: true })) || (await c.match('index.html')) || Response.error();
    }
  })());
});
