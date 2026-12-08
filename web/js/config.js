/**
 * TKT Water Smart System - ตั้งค่าที่อยู่เซิร์ฟเวอร์ (API base URL)
 *
 * ปัญหา: ในแอป Android (Capacitor) หน้าเว็บถูกโหลดจาก https://localhost
 * ดังนั้น path แบบ relative (/api/...) จะชี้ไปที่ตัวเครื่องเอง ไม่ใช่เซิร์ฟเวอร์จริง
 * โมดูลนี้จึงเลือก base URL ให้อัตโนมัติ และเปิดให้ผู้ใช้แก้ได้ผ่านปุ่ม "ตั้งค่าเซิร์ฟเวอร์"
 *
 * ลำดับการเลือก base URL:
 *   1) ค่าที่ผู้ใช้บันทึกไว้ (localStorage: tkt.server.base.v1)
 *   2) รันในแอป Capacitor (native)      → DEFAULT_LAN
 *   3) เปิดจากไฟล์ (file://)             → http://localhost:8787
 *   4) เสิร์ฟผ่าน http(s) อยู่แล้ว        → "" (ใช้ origin เดียวกัน)
 */
window.TKTConfig = (() => {
  const LS_KEY = "tkt.server.base.v1";
  // ค่าเริ่มต้นสำหรับแอปมือถือ — เซิร์ฟเวอร์ทดสอบบนคลาวด์ (DigitalOcean) · เปลี่ยนในแอปได้ (ปุ่มตั้งค่าเซิร์ฟเวอร์) หรือแก้ตรงนี้ก่อน build เมื่อมีเซิร์ฟเวอร์จริง
  const DEFAULT_LAN = "";   // แอปมือถือ: ยังไม่มีค่าเริ่มต้น — ผู้ใช้ใส่ที่อยู่เซิร์ฟเวอร์ของหน่วยงานตัวเองครั้งแรก (หรือกำหนดก่อน build)
  const LOCAL_FILE_BASE = "http://localhost:8787";
  // ทะเบียนเวอร์ชันแอป (ระบบอัปเดต) อยู่ที่ระบบล็อกอินกลางของเทศบาล — แอปเช็กรุ่นใหม่จากที่นี่ (js/app-update.js) · แก้ได้ที่ localStorage tkt.update.base.v1
  const DEFAULT_UPDATE_BASE = "";   // ระบบเช็กอัปเดตแอป: ว่าง = ปิด (ตั้งค่า localStorage tkt.update.base.v1 ถ้ามีทะเบียนเวอร์ชัน)

  const isNative = () => !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
  const isFile = () => location.protocol === "file:";

  const normalize = u => String(u == null ? "" : u).trim().replace(/\/+$/, "");

  function stored() {
    try { return normalize(localStorage.getItem(LS_KEY) || ""); } catch (e) { return ""; }
  }

  /** ที่อยู่ base ที่จะนำไปต่อกับ path ของ API (ไม่มี / ปิดท้าย) */
  function base() {
    const s = stored();
    if (s) return s;
    if (isNative()) return DEFAULT_LAN;
    if (isFile()) return LOCAL_FILE_BASE;
    return ""; // ตอบ relative กับ origin ที่เสิร์ฟหน้าเว็บอยู่
  }

  /** ตั้งค่า base ใหม่ (เว้นว่าง = ล้างค่าที่บันทึกไว้ กลับไปใช้ค่าเริ่มต้น) */
  function setBase(url) {
    const n = normalize(url);
    try { n ? localStorage.setItem(LS_KEY, n) : localStorage.removeItem(LS_KEY); } catch (e) {}
    return n;
  }

  /** เปิดกล่องให้ผู้ใช้แก้ที่อยู่เซิร์ฟเวอร์ แล้วโหลดหน้าใหม่ */
  function promptBase() {
    const cur = base();
    const v = window.prompt(
      "ที่อยู่เซิร์ฟเวอร์ (API)\nเช่น https://water.example.go.th\nเว้นว่าง = ใช้ค่าเริ่มต้น",
      cur
    );
    if (v === null) return;
    setBase(v);
    location.reload();
  }

  /** ปุ่มลอยสำหรับตั้งค่าเซิร์ฟเวอร์ — แสดงเฉพาะตอนที่ base เป็นที่อยู่เต็ม (native/file) */
  function mountSettingsButton() {
    if (!(isNative() || isFile())) return;
    if (document.getElementById("tktServerBtn")) return;
    const btn = document.createElement("button");
    btn.id = "tktServerBtn";
    btn.type = "button";
    btn.title = "ตั้งค่าที่อยู่เซิร์ฟเวอร์";
    btn.textContent = "⚙ เซิร์ฟเวอร์";
    btn.style.cssText = [
      "position:fixed", "right:10px", "bottom:12px", "z-index:2147483000",
      "display:flex", "align-items:center", "gap:6px",
      "padding:8px 12px", "border:none", "border-radius:999px",
      "background:rgba(13,59,102,.92)", "color:#fff",
      "font:600 12px/1 system-ui,'Prompt',sans-serif",
      "box-shadow:0 4px 14px rgba(0,0,0,.28)", "cursor:pointer", "opacity:.92"
    ].join(";");
    btn.addEventListener("click", promptBase);
    document.body.appendChild(btn);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountSettingsButton);
  } else {
    mountSettingsButton();
  }
  // แอปมือถือเปิดครั้งแรก ยังไม่มีที่อยู่เซิร์ฟเวอร์ → ถามเลย (ไม่งั้นแอปเรียก https://localhost ของตัวเอง)
  if (isNative() && !stored() && !DEFAULT_LAN) setTimeout(promptBase, 800);

  function updateBase() {
    try { const v = normalize(localStorage.getItem("tkt.update.base.v1") || ""); if (v) return v; } catch (e) { /* ใช้ค่าเริ่มต้น */ }
    return DEFAULT_UPDATE_BASE;
  }

  return { base, setBase, promptBase, stored, updateBase, DEFAULT_LAN, LOCAL_FILE_BASE, isNative, isFile };
})();
