/**
 * HydroPulse - ที่อยู่ฐานของระบบประปา (รองรับทั้ง water.thakhantho.com และ www.thakhantho.com/water/)
 *
 * ระบบประปาเปิดได้ 2 แบบพร้อมกัน — ตรวจจากที่อยู่ที่เปิดอยู่จริง ไม่ต้องตั้งค่า:
 *   https://water.thakhantho.com/collect.html          TKT_BASE = ""
 *   https://www.thakhantho.com/water/collect.html      TKT_BASE = "/water"   (เซิร์ฟเวอร์ตัดคำนำหน้า /water ออกเอง)
 *
 *   TKT_BASE        คำนำหน้าของหน้าที่เปิดอยู่ ("" หรือ "/water")
 *   TKT_WATER_BASE  คำนำหน้าของระบบประปาเมื่อลิงก์ไปจาก "แอปอื่น" (เช่น SmartWork ที่ www.thakhantho.com/smartwork/ → "/water")
 *   tktUrl(path)    path ขึ้นต้นด้วย "/" ของระบบประปา → ใส่คำนำหน้าให้ (ถ้ามีแล้วไม่ใส่ซ้ำ · "//" และลิงก์เต็มไม่แตะ)
 *
 * fetch ทุกคำขอที่ขึ้นต้นด้วย "/" (เช่น "/api/...") ถูกใส่คำนำหน้าให้เอง จึงไม่ต้องแก้ทีละจุด
 * ต้องโหลดเป็นสคริปต์แรกของทุกหน้า (ก่อน auth.js และสคริปต์อื่น)
 */
(() => {
  const m = /^\/water(?=\/|$)/.exec(location.pathname);
  const BASE = m ? "/water" : "";
  window.TKT_BASE = BASE;
  window.TKT_WATER_BASE = BASE || (location.hostname === "www.thakhantho.com" ? "/water" : "");
  // หน้าของแอปอื่นบนเซิร์ฟเวอร์เดียวกัน (SmartWork / Khanthonews) อยู่ที่ราก ไม่ใส่คำนำหน้า
  const OTHER_APP = /^\/(smartwork|toenews)(\/|$)/;
  const tktUrl = p => {
    if (!BASE || typeof p !== "string" || !p.startsWith("/") || p.startsWith("//")) return p;
    if (p === BASE || p.startsWith(BASE + "/") || p.startsWith(BASE + "?") || OTHER_APP.test(p)) return p;
    return BASE + p;
  };
  window.tktUrl = tktUrl;
  // เซิร์ฟเวอร์ที่ไม่ใช่ของจริง (TKT_ENV=test — เช่น HydroPulse บน DigitalOcean) = แถบเตือนติดล่างทุกหน้า + ชื่อแท็บขึ้นต้น [ทดสอบ] · ของจริงไม่แสดงอะไร
  const markTest = () => {
    if (window.top !== window) return;   // อยู่ใน iframe (เช่น แท็บจดมิเตอร์) — หน้าหลักมีแถบแล้ว
    if (!/^https?:$/.test(location.protocol) || typeof window.fetch !== "function") return;
    window.fetch(tktUrl("/api/health")).then(r => r.json()).then(j => {
      if (!j || j.env !== "test") return;
      document.title = "[ทดสอบ] " + document.title;
      const bar = document.createElement("div");
      bar.setAttribute("role", "status");
      bar.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:2147483000;background:#b42318;color:#fff;font:700 13px/1.3 system-ui,sans-serif;padding:5px 10px;text-align:center;pointer-events:none";
      bar.textContent = "เซิร์ฟเวอร์ทดสอบ — " + (j.name || "ไม่ใช่ระบบจริง") + " · ข้อมูลที่นี่ไม่ใช่ข้อมูลจริงของเทศบาล";
      (document.body || document.documentElement).appendChild(bar);
    }).catch(() => {});
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", markTest); else markTest();
  if (!BASE || typeof window.fetch !== "function") return;
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    if (typeof input === "string") return original(tktUrl(input), init);
    if (input && typeof input.url === "string") {
      try { const u = new URL(input.url, location.href); if (u.origin === location.origin) return original(new Request(tktUrl(u.pathname) + u.search, input), init); } catch (e) { /* ใช้ตามเดิม */ }
    }
    return original(input, init);
  };
})();
