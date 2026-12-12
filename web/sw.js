/**
 * TKT Water Smart System - Service Worker ของเว็บแอปเจ้าหน้าที่ (ติดตั้งลงหน้าจอหลักได้ + เปิดได้แม้ไม่มีสัญญาณ)
 *
 * เก็บเฉพาะ "ตัวแอป" (หน้า HTML, JS, CSS, รูป, ฟอนต์) ไว้เปิดตอนออฟไลน์ — เครือข่ายก่อนเสมอ (ออนไลน์ได้รุ่นล่าสุดทุกครั้ง) ล้มเหลว/ช้า = ใช้ที่เก็บไว้
 * ไม่เก็บ/ไม่แตะ: /api/* · /sso/* · ทะเบียนผู้ใช้น้ำ (js/customers.js — ข้อมูลส่วนบุคคล เก็บแยกในแอปเมื่อติดตั้งแล้วเท่านั้น และล้างตอนออกจากระบบ)
 *   หน้าล็อกอิน · หน้าที่ redirect (เช่นเซสชันหมดอายุ) ไม่ถูกเก็บ
 * ข้อมูลที่จดไว้ตอนออฟไลน์อยู่ใน localStorage ของแอป (js/readings.js) ไม่เกี่ยวกับไฟล์นี้
 */
const CACHE = "tkt-shell-v1";
const NETWORK_TIMEOUT_MS = 4000;   // เครือข่ายช้ากว่านี้ + มีที่เก็บไว้ = ใช้ที่เก็บไว้ก่อน (หน้างานสัญญาณอ่อน)
const NEVER = /^\/(api\/|sso\/|login\.html|js\/customers\.js|dist\/|manifest\.webmanifest|sw\.js|smartwork\/|toenews\/|ecopaw\/|outsource\/|infra\/)/i;   // smartwork/toenews/ecopaw = แอปอื่น (ไฟล์ใหญ่ ไม่เกี่ยวกับแอปเจ้าหน้าที่)
// เปิดที่รากบน water.thakhantho.com (BASE = "") หรือใต้คำนำหน้า www.thakhantho.com/water/ (BASE = "/water") — เอามาจาก scope ที่ลงทะเบียน
const BASE = new URL(self.registration.scope).pathname.replace(/\/$/, "");
const inApp = p => (BASE && p.startsWith(BASE + "/") ? p.slice(BASE.length) : p);

self.addEventListener("install", e => { self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const fromNetwork = async (req, timeoutMs) => {
  const ctl = new AbortController();
  const timer = timeoutMs ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try { return await fetch(req, { signal: ctl.signal }); } finally { if (timer) clearTimeout(timer); }
};

self.addEventListener("fetch", event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || NEVER.test(inApp(url.pathname))) return;
  const isNav = req.mode === "navigate";
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req);
    try {
      const res = await fromNetwork(req, cached ? NETWORK_TIMEOUT_MS : 0);
      // เก็บเฉพาะที่สำเร็จจริง (200, ไม่ใช่ redirect ไปหน้าล็อกอิน)
      if (res.ok && res.status === 200 && !res.redirected && res.type === "basic") cache.put(req, res.clone());
      return res;
    } catch (e) {
      if (cached) return cached;
      if (isNav) { const shell = await cache.match(BASE + "/?app=staff"); if (shell) return shell; }
      return new Response("ออฟไลน์ — ยังไม่มีข้อมูลหน้านี้ในเครื่อง (เปิดแอปตอนมีสัญญาณอย่างน้อยหนึ่งครั้งก่อน)", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
  })());
});
