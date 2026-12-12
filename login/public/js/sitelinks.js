/**
 * ปุ่มคู่ "หน้าแรก | สโตร์" — ใส่ในทุกแอป/ระบบของเทศบาลตำบลท่าคันโท (ใช้ไฟล์เดียวกันทั้ง TKT และ Log in by Toe)
 *   หน้าแรก = หน้าต้อนรับ https://www.thakhantho.com/welcome/   สโตร์ = https://login.thakhantho.com/store/
 * วางตัวเองให้อัตโนมัติ: แถบสีน้ำเงินของ TKT (.top-navbar) · แถบบนของ Log in by Toe (.topbar .in) · หัวสโตร์ (.top .wrap)
 * ไม่พบที่วาง = ปุ่มลอยมุมขวาบน · ไฟล์ CSS (css/sitelinks.css) โหลดจากข้างไฟล์นี้ (ไม่ใช้ inline style เพราะ Log in by Toe ห้ามด้วย CSP)
 * แอปมือถือที่ build แล้ว (meta tkt-app-mode) ไม่ใช้
 * ⚠️ ไฟล์นี้มีสำเนาเหมือนกันสองที่ (TKT web/js/ และ Log in by Toe public/js/) — แก้ทั้งสองที่
 */
(() => {
  if (window.__tktSiteLinks || document.querySelector('meta[name="tkt-app-mode"]')) return;
  window.__tktSiteLinks = true;

  const HOME = "https://www.thakhantho.com/welcome/";
  const STORE = "https://www.thakhantho.com/login/store/";
  const script = document.currentScript;

  if (script && script.src) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = script.src.replace(/\/js\/sitelinks\.js(\?.*)?$/, "/css/sitelinks.css$1");
    document.head.appendChild(css);
  }

  const onHome = location.hostname === "www.thakhantho.com" && location.pathname.startsWith("/welcome");
  const onStore = location.hostname === "login.thakhantho.com" && /^\/(store|home)(\/|$)/.test(location.pathname);
  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const link = (href, label, icon, current) =>
    `<a href="${href}"${current ? ' aria-current="page"' : ""} title="${label}">${svg(icon)}<span>${label}</span></a>`;

  const nav = document.createElement("nav");
  nav.className = "tkt-sitelinks";
  nav.setAttribute("aria-label", "ลิงก์หลักของเทศบาล");
  nav.innerHTML =
    link(HOME, "หน้าแรก", '<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>', onHome) +
    link(STORE, "สโตร์", '<path d="M6 7h12l-1 13H7L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/>', onStore);

  const place = () => {
    const tkt = document.querySelector(".top-navbar");
    if (tkt) { const acct = tkt.querySelector(".auth-menu"); acct ? tkt.insertBefore(nav, acct) : tkt.appendChild(nav); return true; }
    const toe = document.querySelector(".topbar .in");
    if (toe) { nav.classList.add("on-light"); const sp = toe.querySelector(".sp"); sp ? sp.after(nav) : toe.appendChild(nav); return true; }
    const store = document.querySelector(".top .wrap");
    if (store) { nav.classList.add("on-light", "compact"); const theme = store.querySelector("#theme"); theme ? store.insertBefore(nav, theme) : store.appendChild(nav); return true; }
    return false;
  };
  const floating = () => { nav.classList.add("on-light", "floating"); document.body.appendChild(nav); };

  const start = () => {
    if (place()) return;
    const host = document.getElementById("topbar");   // Log in by Toe สร้างแถบบนทีหลังด้วย JS — รอสักครู่
    if (!host || !window.MutationObserver) return floating();
    const obs = new MutationObserver(() => { if (place()) { obs.disconnect(); clearTimeout(t); } });
    obs.observe(host, { childList: true, subtree: true });
    const t = setTimeout(() => { obs.disconnect(); if (!nav.isConnected) floating(); }, 5000);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
