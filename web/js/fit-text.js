/**
 * ตัวเลขห้ามล้นกรอบ (ผู้ใช้สั่ง 2026-12-10): ช่องไหนข้อความกว้างกว่ากรอบ → ลดขนาดตัวอักษรเฉพาะช่องนั้นจนพอดี
 * ช่องที่ไม่ล้นใช้ขนาดตาม CSS ตามเดิม · ปรับใหม่เมื่อข้อความเปลี่ยนหรือกรอบเปลี่ยนขนาด
 * ใช้กับ: การ์ด KPI หน้าจัดเก็บ (.col-kpi > b), แดชบอร์ด (.kpi-card .kpi-value), มอนิเตอร์ (.wsp-kpi-value) และ [data-fit]
 */
(function () {
  const SELECTOR = ".col-kpi > b, .kpi-card .kpi-value, .wsp-kpi-value, [data-fit]";
  const MIN_PX = 11;
  const css = document.createElement("style");
  css.textContent = SELECTOR.split(",").map(s => s.trim()).join(",") + "{white-space:nowrap;overflow:hidden;min-width:0;max-width:100%;}";
  document.head.appendChild(css);

  function fit(el) {
    el.style.fontSize = "";                       // เริ่มจากขนาดตาม CSS ทุกครั้ง (ข้อความสั้นลง = กลับมาใหญ่ได้)
    const avail = el.clientWidth;
    if (!avail) return;
    let need = el.scrollWidth;
    if (need <= avail + 0.5) return;
    let size = parseFloat(getComputedStyle(el).fontSize);
    for (let i = 0; i < 6 && need > avail + 0.5 && size > MIN_PX; i++) {
      size = Math.max(MIN_PX, Math.floor(size * (avail / need) * 0.98 * 10) / 10);
      el.style.fontSize = size + "px";
      need = el.scrollWidth;
    }
  }

  let queued = false;
  function fitAll() {
    queued = false;
    document.querySelectorAll(SELECTOR).forEach(fit);
  }
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(fitAll);
  }

  // ข้อความเปลี่ยน (เช่น โหลดยอดเสร็จ) → ปรับใหม่ · ไม่สนการเปลี่ยน style ที่เราทำเอง
  new MutationObserver(list => {
    if (list.some(m => m.type !== "attributes")) schedule();
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  window.addEventListener("resize", schedule);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", schedule); else schedule();
  window.TKTFitText = { refit: schedule };
})();
