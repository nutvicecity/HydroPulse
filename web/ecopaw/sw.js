/* EcoPaw service worker — แคชตัวแอปทั้งหมดไว้ในเครื่อง → เปิดได้แม้ไม่มีเน็ต (docs/OFFLINE.md ข้อ 2)
 * tile แผนที่ถนน/ดาวเทียม "ไม่แคช" ตามเงื่อนไขผู้ให้บริการ — ออฟไลน์: ภาพแผนที่ไม่แสดง แต่จุดคอก/ตำแหน่งฉันยังแสดงบนพื้นตาราง */
const CACHE = "ecopaw-shell-v8";
const SHELL = [
  "./", "index.html", "app/", "app/index.html", "app/manifest.webmanifest", "dashboard/", "dashboard/index.html",
  "css/fonts.css", "css/base.css", "css/app.css", "css/dashboard.css",
  "js/map-core.js", "js/mock-data.js", "js/store.js", "js/ui.js", "js/draw-area.js", "js/map-print.js", "js/field.js", "js/dashboard.js",
  "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css",
  "images/tkt_logo.png", "icons/icon-192.png", "icons/icon-512.png",
  "fonts/sarabun-latin-400-normal.woff2",
  "fonts/sarabun-latin-600-normal.woff2",
  "fonts/sarabun-latin-700-normal.woff2",
  "fonts/sarabun-thai-400-normal.woff2",
  "fonts/sarabun-thai-600-normal.woff2",
  "fonts/sarabun-thai-700-normal.woff2"
];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;   // tile ภายนอก: ไม่ยุ่ง
  // ตัวแอป: ใช้ของในแคชก่อน แล้วอัปเดตเบื้องหลังเมื่อมีเน็ต
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    // ไม่เก็บคำตอบที่ถูกพาไปหน้าอื่น (เช่น เซสชันหมดอายุ → หน้าล็อกอินของเซิร์ฟเวอร์)
    const net = fetch(e.request).then(r => { if (r.ok && !r.redirected && r.type === "basic") c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
