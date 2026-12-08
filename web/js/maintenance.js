/**
 * TKT Water Smart System - แจ้งเวลาปิดเซิร์ฟเวอร์ประจำวัน (เครื่องเซิร์ฟเวอร์พักเครื่อง 00:30–04:00 น. เวลาไทย)
 *
 *  - ทุกหน้า: 60 นาทีก่อนปิด แสดงแถบเตือนสีเหลืองพร้อมนับถอยหลัง (ปิดแถบได้ จำไว้ถึงรอบถัดไป)
 *  - หน้าล็อกอิน: ข้อความประจำบอกช่วงเวลาปิด
 *  - TKTMaintenance.text / inWindow() ให้ส่วนอื่นใช้ เช่น เมนูบัญชี
 * เวลาปิด-เปิดจริงตั้งที่เครื่องเซิร์ฟเวอร์ (tools/setup-nightly-sleep.ps1) — ถ้าเปลี่ยนเวลา แก้ทั้งสองที่
 */
window.TKTMaintenance = (() => {
  const START = { h: 0, m: 30 };   // ปิด 00:30
  const END = { h: 4, m: 0 };      // เปิด 04:00
  const WARN_MIN = 60;             // เตือนล่วงหน้า (นาที)
  const pad = n => String(n).padStart(2, "0");
  const fmt = t => `${pad(t.h)}:${pad(t.m)}`;
  const text = `เซิร์ฟเวอร์ปิดทุกวัน ${fmt(START)}–${fmt(END)} น.`;

  // นาทีของวันตามเวลาไทย (ไม่ขึ้นกับเขตเวลาของเครื่องที่เปิดดู)
  function bkkMinutes(d = new Date()) {
    const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
    const get = t => Number(p.find(x => x.type === t).value);
    return get("hour") * 60 + get("minute");
  }
  const startMin = START.h * 60 + START.m, endMin = END.h * 60 + END.m;
  const inWindow = (m = bkkMinutes()) => m >= startMin && m < endMin;
  // นาทีที่เหลือก่อนปิด (ข้ามเที่ยงคืนได้) — null ถ้าเกินช่วงเตือน
  function minutesToClose(m = bkkMinutes()) {
    const left = (startMin - m + 1440) % 1440;
    return left > 0 && left <= WARN_MIN ? left : null;
  }

  function banner() {
    const left = minutesToClose();
    let el = document.getElementById("tktMaintBar");
    let dismissed = null;
    try { dismissed = sessionStorage.getItem("tkt.maint.dismissed"); } catch (e) { /* ไม่เป็นไร */ }
    const today = new Date().toDateString();
    if (left == null || dismissed === today) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement("div");
      el.id = "tktMaintBar";
      el.setAttribute("role", "status");
      el.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:9000;background:#fef3c7;color:#78350f;border-top:1px solid #f59e0b;" +
        "padding:8px 44px 8px 14px;font:14px/1.4 inherit;text-align:center;box-shadow:0 -2px 8px rgba(0,0,0,.12)";
      const close = document.createElement("button");
      close.type = "button";
      close.setAttribute("aria-label", "ปิดข้อความเตือน");
      close.textContent = "×";
      close.style.cssText = "position:absolute;right:8px;top:50%;transform:translateY(-50%);border:0;background:none;font-size:22px;line-height:1;color:inherit;cursor:pointer;padding:4px 8px";
      close.addEventListener("click", () => { try { sessionStorage.setItem("tkt.maint.dismissed", today); } catch (e) { /* ไม่เป็นไร */ } el.remove(); });
      el.appendChild(document.createElement("span"));
      el.appendChild(close);
      document.body.appendChild(el);
    }
    el.firstChild.textContent = `⚠ เซิร์ฟเวอร์จะปิดเวลา ${fmt(START)} น. (อีก ${left} นาที) และเปิดอีกครั้ง ${fmt(END)} น. — กรุณาบันทึกงานให้เรียบร้อย · แอปเจ้าหน้าที่จดมิเตอร์ต่อได้ จะซิงก์เองเมื่อเซิร์ฟเวอร์เปิด`;
  }

  // หน้าล็อกอิน: ข้อความประจำใต้แบบฟอร์ม
  function loginNote() {
    const panel = document.querySelector(".login-panel");
    if (!panel || document.getElementById("tktMaintNote")) return;
    const p = document.createElement("p");
    p.id = "tktMaintNote";
    p.className = "login-hint";
    p.style.cssText = "margin-top:14px;color:#92400e";
    p.textContent = `🕛 ${text} (พักเครื่องประจำวัน) · แอปเจ้าหน้าที่ยังจดมิเตอร์ได้แบบออฟไลน์`;
    panel.appendChild(p);
  }

  function start() {
    loginNote();
    banner();
    setInterval(banner, 60_000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  return { text, inWindow, minutesToClose, start: fmt(START), end: fmt(END) };
})();
