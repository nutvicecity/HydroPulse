/* Log in by Toe — ตัวช่วยร่วมของหน้า account / admin (ไม่ใช่ของหน้า login) */
window.LIT = (() => {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDate = iso => iso ? new Date(iso).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "—";

  async function api(method, path, body) {
    const res = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const out = await res.json().catch(() => ({ ok: false }));
    if (res.status === 401 && !path.startsWith("/api/auth/login")) { location.replace(litUrl(`/login.html?next=${encodeURIComponent(location.pathname)}`)); throw new Error("login required"); }
    if (!out.ok) throw new Error(out.error || "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง");
    return out;
  }

  let toastTimer;
  function toast(msg) {
    let t = document.getElementById("toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  async function logout() {
    try { await fetch("/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); } catch (e) { /* ออกจากหน้าอยู่ดี */ }
    location.replace(litUrl("/login.html"));
  }

  /** วาดแถบบนของหน้า · current = "account" | "admin" */
  function topbar(user, current) {
    const tabs = [["/portal.html", "ระบบของฉัน", "portal"], ["/account.html", "บัญชีของฉัน", "account"], ...(user.role === "admin" || user.role === "director" ? [["/admin.html", "จัดการผู้ใช้", "admin"]] : []), ["/store/", "ท่าคันโท สโตร์", "store"]];
    document.getElementById("topbar").innerHTML = `
      <div class="in">
        <a class="home-link" href="https://www.thakhantho.com/welcome/" title="กลับหน้าแรก ท่าคันโท" aria-label="กลับหน้าแรก ท่าคันโท"><div class="mark"><span>TKT</span></div><b>TKT Login</b></a>
        <nav class="tabs" aria-label="เมนู">${tabs.map(([h, l, k]) => `<a href="${litUrl(h)}"${k === current ? ' aria-current="page"' : ""}>${l}</a>`).join("")}</nav>
        <div class="sp"></div>
        <div class="who"><div class="nm">${esc(user.displayName)}<small>${esc(user.roleLabel)}</small></div>${LITAvatar.html(user, "m")}</div>
        <button class="btn btn-ghost sm" id="logoutBtn" type="button">ออกจากระบบ</button>
      </div>`;
    document.getElementById("logoutBtn").addEventListener("click", logout);
  }

  async function requireUser() {
    const s = await api("GET", "/api/auth/status");
    if (!s.user) { location.replace(litUrl(`/login.html?next=${encodeURIComponent(location.pathname)}`)); throw new Error("login required"); }
    return s.user;
  }

  /** ปุ่มแสดง/ซ่อนรหัสผ่านทุกช่องที่มี data-eye="<id ของ input>" */
  function wireEyes(root = document) {
    root.querySelectorAll("[data-eye]").forEach(btn => btn.addEventListener("click", () => {
      const input = document.getElementById(btn.dataset.eye);
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.setAttribute("aria-pressed", String(show));
      btn.textContent = show ? "ซ่อน" : "แสดง";
    }));
  }

  return { esc, fmtDate, api, toast, logout, topbar, requireUser, wireEyes };
})();
