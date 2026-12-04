/* 태블릿 앱용 바꿔 끼우개: claude.ai 아티팩트가 쓰는 window.claude.use('db'|'assets'|'user'|'downloads')를
   이 기기의 IndexedDB로 흉내 낸다. 강의 서재 코드는 고치지 않고 그대로 돈다. 그림·PDF는 서비스 워커가 '_blob/<id>' 주소로 내준다. */
(() => {
  'use strict';
  const DBN = 'study-local';
  const openIdb = () => new Promise((res, rej) => {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('docs', { keyPath: 'path' }); d.createObjectStore('blobs'); d.createObjectStore('ameta', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('다른 창에서 앱이 열려 있습니다. 그 창을 닫고 다시 열어 주세요.'));
  });
  const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const txDone = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error || new Error('저장하지 못했습니다.')); });
  const clone = (v) => (v == null ? v : structuredClone(v));

  let idb = null; const docs = new Map(); const ameta = new Map();
  const ready = (async () => {
    idb = await openIdb();
    const t = idb.transaction(['docs', 'ameta'], 'readonly');
    const [ds, ms] = await Promise.all([reqP(t.objectStore('docs').getAll()), reqP(t.objectStore('ameta').getAll())]);
    ds.forEach((d) => docs.set(d.path, d.data)); ms.forEach((m) => ameta.set(m.id, m));
  })();

  /* ----- 실시간 목록(onSnapshot) ----- */
  const subs = new Map(); // 모음 경로 → Set(구독)
  const collOf = (path) => path.split('/').slice(0, -1).join('/');
  const idOf = (path) => path.split('/').pop();
  const docSnap = (path) => { const v = docs.get(path); return { id: idOf(path), exists: v !== undefined, data: () => clone(v) }; };
  function emit(sub) {
    const items = [...docs.keys()].filter((p) => collOf(p) === sub.coll).sort();
    const cur = new Map(items.map((p) => [p, docs.get(p)])); const changes = [];
    for (const [p, v] of cur) { if (!sub.prev.has(p)) changes.push({ type: 'added', doc: docSnap(p) }); else if (sub.prev.get(p) !== v) changes.push({ type: 'modified', doc: docSnap(p) }); }
    for (const p of sub.prev.keys()) if (!cur.has(p)) changes.push({ type: 'removed', doc: { id: idOf(p), exists: false, data: () => undefined } });
    if (sub.started && !changes.length) return;
    sub.prev = cur; sub.started = true;
    const snap = { docs: items.map(docSnap), size: items.length, empty: !items.length, metadata: { fromCache: false, hasPendingWrites: false }, docChanges: () => changes };
    try { sub.cb(snap); } catch (e) { console.error(e); }
  }
  const dirty = new Set(); let flushT = 0;
  function touch(coll) { dirty.add(coll); if (!flushT) flushT = setTimeout(() => { flushT = 0; const cs = [...dirty]; dirty.clear(); cs.forEach((c) => subs.get(c)?.forEach(emit)); }, 30); }

  async function putDoc(path, data) {
    const t = idb.transaction('docs', 'readwrite'); if (data === undefined) t.objectStore('docs').delete(path); else t.objectStore('docs').put({ path, data });
    await txDone(t); if (data === undefined) docs.delete(path); else docs.set(path, data); touch(collOf(path));
  }
  const err = (code, message) => Object.assign(new Error(message), { code });
  function docRef(path) {
    path = String(path).replace(/^\/+|\/+$/g, '');
    return {
      id: idOf(path), path,
      async get() { await ready; return docSnap(path); },
      async set(data, opts) { await ready; const base = opts?.merge ? docs.get(path) || {} : {}; await putDoc(path, { ...base, ...clone(data) }); },
      async update(patch) { await ready; const v = docs.get(path); if (v === undefined) throw err('not_found', '문서가 없습니다: ' + path); await putDoc(path, { ...v, ...clone(patch) }); },
      async delete() { await ready; await putDoc(path, undefined); },
      onSnapshot(cb) { let live = true; ready.then(() => live && cb(docSnap(path))); return () => { live = false; }; },
    };
  }
  function collRef(path) {
    path = String(path).replace(/^\/+|\/+$/g, '');
    return {
      id: idOf(path), path,
      doc: (id) => docRef(`${path}/${id ?? Math.random().toString(36).slice(2, 12)}`),
      async get() { await ready; const items = [...docs.keys()].filter((p) => collOf(p) === path).sort(); return { docs: items.map(docSnap), size: items.length, empty: !items.length, metadata: { fromCache: false } }; },
      onSnapshot(cb, onErr) {
        const sub = { coll: path, cb, prev: new Map(), started: false };
        ready.then(() => { if (!subs.has(path)) subs.set(path, new Set()); subs.get(path).add(sub); emit(sub); }).catch((e) => onErr?.(e));
        return () => subs.get(path)?.delete(sub);
      },
    };
  }
  const db = { doc: docRef, collection: collRef };

  /* ----- 파일 저장소(assets) ----- */
  const newAssetId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  async function putAsset(id, blob, type) {
    await ready; type = type || blob.type || 'application/octet-stream';
    const b = blob.type === type ? blob : new Blob([blob], { type });
    const m = { id, contentType: type, sizeBytes: b.size, createdAt: new Date().toISOString() };
    const t = idb.transaction(['blobs', 'ameta'], 'readwrite'); t.objectStore('blobs').put(b, id); t.objectStore('ameta').put(m); await txDone(t);
    ameta.set(id, m); return m;
  }
  async function quota() { try { const e = await navigator.storage?.estimate?.(); return e?.quota || 0; } catch { return 0; } }
  const assets = {
    async upload(blob, opts = {}) {
      if (!(blob instanceof Blob) || !blob.size) throw err('invalid_request', '빈 파일입니다.');
      try { navigator.storage?.persist?.(); } catch {}
      const m = await putAsset(newAssetId(), blob, opts.type);
      return { id: m.id, url: '_blob/' + m.id, sizeBytes: m.sizeBytes, contentType: m.contentType };
    },
    async list() {
      await ready; const as = [...ameta.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((m) => ({ ...m, url: '_blob/' + m.id }));
      return { assets: as, usage: { files: as.length, bytes: as.reduce((t, a) => t + a.sizeBytes, 0), maxFiles: 0, maxBytes: await quota() } };
    },
    async delete(id) {
      await ready; id = String(id).replace(/^.*_blob\//, ''); const had = ameta.has(id);
      const t = idb.transaction(['blobs', 'ameta'], 'readwrite'); t.objectStore('blobs').delete(id); t.objectStore('ameta').delete(id); await txDone(t);
      ameta.delete(id); return { deleted: had };
    },
  };
  const user = { id: async () => 'local', canEdit: async () => true, name: async () => '나', isSignedIn: async () => true };
  const apk = window.AndroidApp || null; // 안드로이드 앱(APK) 안에서 열렸으면 기기 쪽 저장 다리
  async function apkSave(filename, blob) {
    const ok = (r, what) => { if (!String(r).startsWith('ok')) throw err('unavailable', `${what}: ${String(r).replace(/^error:/, '')}`); };
    ok(apk.saveStart(String(filename || 'file'), blob.type || 'application/octet-stream'), '저장 시작');
    const CH = 3 * 1024 * 1024;
    for (let off = 0; off < blob.size; off += CH) {
      const u8 = new Uint8Array(await blob.slice(off, off + CH).arrayBuffer()); let s = '';
      for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
      ok(apk.saveChunk(btoa(s)), '저장 중');
    }
    ok(apk.saveEnd(), '저장 마무리'); return { saved: true };
  }
  const downloads = {
    async save({ filename, data }) {
      if (apk) return apkSave(filename, data instanceof Blob ? data : new Blob([data]));
      const blob = data instanceof Blob ? data : new Blob([data]); const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = String(filename || 'file').replace(/[\\/:*?"<>|]+/g, '_');
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 120000); return { saved: true };
    },
  };

  /* ----- 서비스 워커: '_blob/<id>' 주소를 이 기기 저장소에서 내주려면 화면이 서비스 워커의 손에 있어야 한다 ----- */
  const swReady = (async () => {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    try {
      await navigator.serviceWorker.register('sw.js');
      if (navigator.serviceWorker.controller) return;
      await new Promise((res) => { navigator.serviceWorker.addEventListener('controllerchange', res, { once: true }); setTimeout(res, 6000); });
    } catch (e) { console.warn('서비스 워커를 켜지 못했습니다', e); }
  })();

  if (apk) {
    document.documentElement.classList.add('in-apk');
    const st = document.createElement('style'); st.textContent = '.in-apk label:has(#ib-dir){display:none!important}'; document.head.append(st);
    // 그림·PDF 주소를 새 탭으로 여는 링크는 앱 안에서 열 수 없으므로 다운로드 폴더에 저장한다
    document.addEventListener('click', async (e) => {
      const a = e.target.closest?.('a[href*="_blob/"]'); if (!a) return; e.preventDefault(); e.stopPropagation();
      try { const b = await (await fetch(a.href)).blob(); const base = (document.title.split(' · ')[0] || '파일').replace(/[\\/:*?"<>|]+/g, '_').trim();
        await apkSave(base + (b.type === 'application/pdf' ? '.pdf' : b.type.startsWith('image/') ? '.' + b.type.slice(6).replace('jpeg', 'jpg') : ''), b); }
      catch (x) { console.error(x); alert('저장하지 못했습니다. ' + (x.message || x)); }
    }, true);
  }
  const caps = { db, assets, user, downloads };
  window.__localApp = { putAsset, async putDocs(list) { await ready; const t = idb.transaction('docs', 'readwrite'); const st = t.objectStore('docs'); for (const [p, d] of list) st.put({ path: p, data: d }); await txDone(t); for (const [p, d] of list) { docs.set(p, d); touch(collOf(p)); } }, ready };
  window.claude = Object.freeze({ use: async (name) => { await Promise.all([ready, swReady]); return caps[name] || null; } });
})();
