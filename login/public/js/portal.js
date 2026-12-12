/* หน้า "ระบบของฉัน": หลังล็อกอินเห็นเฉพาะระบบที่ตัวเองมีสิทธิ์ (รายการมาจาก GET /api/auth/portal) */
(async () => {
  const { api, esc, topbar, requireUser } = LIT;
  const user = await requireUser();
  topbar(user, "portal");
  document.getElementById("lead").textContent = `สวัสดี ${user.displayName} — แอปและระบบของเทศบาลที่คุณมีสิทธิ์ใช้งาน`;
  const box = document.getElementById("apps");
  try {
    const { apps } = await api("GET", "/api/auth/portal");
    if (!apps.length) { box.hidden = true; document.getElementById("empty").hidden = false; return; }
    box.innerHTML = apps.map(a => `
      <a class="app" href="${esc(a.url)}">
        <span class="app-ic" aria-hidden="true">🔑</span>
        <span class="app-tx"><b>${esc(a.name)}</b>${a.desc ? `<small>${esc(a.desc)}</small>` : ""}</span>
      </a>`).join("");
  } catch (e) {
    box.innerHTML = `<p class="err">โหลดรายการระบบไม่สำเร็จ ลองรีเฟรชหน้านี้อีกครั้ง</p>`;
  }
})();
