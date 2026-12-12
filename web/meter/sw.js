/**
 * TKT Water Smart System - Service Worker ของแอปจดมิเตอร์ (web/meter/) — เปิดแอปได้แม้ไม่มีสัญญาณ
 *
 * เก็บเฉพาะ "ตัวแอป": ไฟล์ในโฟลเดอร์ meter/ + ไฟล์กลางที่แอปใช้ (../js/base|villages|data|billing|readings|meter-geo.js)
 * เครือข่ายก่อนเสมอ (ออนไลน์ได้รุ่นล่าสุด) · ล้มเหลว/ช้า = ใช้ที่เก็บไว้
 * ไม่เก็บ/ไม่แตะ (เหมือน web/sw.js): /api/* · /sso/* · หน้าล็อกอิน · ทะเบียนผู้ใช้น้ำ js/customers.js (ข้อมูลส่วนบุคคล)
 *   — แอปเก็บสำเนารายชื่อแบบย่อใน localStorage เอง และล้างเมื่อพบว่าไม่ได้ล็อกอิน
 * เลขที่จดตอนออฟไลน์อยู่ใน localStorage (js/readings.js) ไม่เกี่ยวกับไฟล์นี้
 */
const CACHE = 'tkt-meter-v9';
const NETWORK_TIMEOUT_MS = 4000;
// scope = ".../meter/" (ที่ราก หรือใต้ /water/) → ราก = โฟลเดอร์แม่ของ meter/
const SCOPE = new URL(self.registration.scope).pathname;          // "/meter/" หรือ "/water/meter/"
const ROOT = SCOPE.replace(/meter\/$/, '');                         // "/" หรือ "/water/"
const SHARED = /^(js\/(base|villages|data|billing|readings|meter-geo)\.js|vendor\/leaflet\/.+)$/;
const NEVER = /^(api\/|sso\/|login\.html|js\/customers\.js)/i;

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('tkt-meter-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const fromNetwork = async (req, timeoutMs) => {
  const ctl = new AbortController();
  const timer = timeoutMs ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try { return await fetch(req, { signal: ctl.signal }); } finally { if (timer) clearTimeout(timer); }
};

self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(ROOT)) return;
  const rel = url.pathname.slice(ROOT.length);
  if (NEVER.test(rel)) return;
  const own = url.pathname.startsWith(SCOPE);
  if (!own && !SHARED.test(rel)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    try {
      const res = await fromNetwork(req, cached ? NETWORK_TIMEOUT_MS : 0);
      // เก็บเฉพาะที่สำเร็จจริง (ไม่ใช่ redirect ไปหน้าล็อกอิน)
      if (res.ok && res.status === 200 && !res.redirected && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (e) {
      if (cached) return cached;
      if (req.mode === 'navigate') { const shell = await cache.match(SCOPE, { ignoreSearch: true }) || await cache.match(SCOPE + 'index.html'); if (shell) return shell; }
      return new Response('ออฟไลน์ — เปิดแอปตอนมีสัญญาณอย่างน้อยหนึ่งครั้งก่อน', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});
