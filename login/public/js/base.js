/* TKT Login เปิดได้ทั้งที่รากโดเมน และใต้ https://www.thakhantho.com/login/ — โหลดเป็นสคริปต์แรก
 *   fetch("/api/…") ถูกใส่คำนำหน้าให้เอง · ลิงก์/การย้ายหน้าที่ขึ้นต้น "/" ใช้ litUrl("/…") */
(() => {
  const base = /^\/login(\/|$)/.test(location.pathname) ? "/login" : "";
  window.LIT_BASE = base;
  // เฉพาะเส้นทางในเว็บนี้ ("/x" ไม่ใช่ "//host") และยังไม่มีคำนำหน้า — URL เต็มปล่อยตามเดิม
  window.litUrl = p => (base && typeof p === "string" && /^\/(?![/\\])/.test(p) && !p.startsWith(base + "/") ? base + p : p);
  const plain = window.fetch;
  window.fetch = (input, init) => plain.call(window, typeof input === "string" ? window.litUrl(input) : input, init);
})();
