/* ธีมสว่าง/มืด/ตามระบบ ของแอปเจ้าหน้าที่ — เก็บในเครื่อง (localStorage tkt.theme.v1) แล้วตั้ง html[data-theme]
   CSS ของธีมมืดมีผลเฉพาะ body.app-mode-staff (ดูท้าย css/styles.css) · โหลดใน <head> เพื่อไม่ให้หน้าวาบขาวตอนเปิด */
(function () {
  const KEY = "tkt.theme.v1";
  const media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const read = () => { try { const v = localStorage.getItem(KEY); return v === "dark" || v === "light" || v === "system" ? v : "system"; } catch (e) { return "system"; } };
  const effective = (pref) => (pref === "system" ? (media && media.matches ? "dark" : "light") : pref);
  function apply(pref) {
    const mode = effective(pref);
    document.documentElement.setAttribute("data-theme", mode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", mode === "dark" ? "#0b1220" : "#0d3b66");
  }
  function set(pref) {
    try { localStorage.setItem(KEY, pref); } catch (e) { /* โหมดส่วนตัว: ใช้ได้เฉพาะรอบนี้ */ }
    apply(pref); sync();
  }
  function sync() {
    const pref = read();
    document.querySelectorAll("[data-theme-choice]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.themeChoice === pref)));
  }
  apply(read());
  if (media && media.addEventListener) media.addEventListener("change", () => { if (read() === "system") apply("system"); });
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-theme-choice]").forEach((b) => b.addEventListener("click", () => set(b.dataset.themeChoice)));
    sync();
  });
  window.TKTTheme = { get: read, set, effective: () => effective(read()) };
})();
