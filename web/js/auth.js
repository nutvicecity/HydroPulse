/**
 * HydroPulse - ผู้ใช้ที่ล็อกอินอยู่ (โหลดใน index.html, wsp.html, admin.html และแอปมือถือที่ build จาก tools/build-app.mjs)
 *
 * เว็บ     — ตรวจสถานะกับเซิร์ฟเวอร์ (คุกกี้) · เมนูผู้ใช้บนหัวเว็บ, เปลี่ยนรหัสผ่าน, ออกจากระบบ, แจ้งเมื่อเซสชันหมดอายุ
 * แอปมือถือ (Capacitor) — ล็อกอินก่อนเข้าแอป ด้วย token (คุกกี้ข้ามที่มาไม่ได้)
 *     แอปเจ้าหน้าที่ : ชื่อผู้ใช้ + รหัสผ่าน → โหลดทะเบียนผู้ใช้น้ำทั้งหมดมาเก็บในเครื่อง (ใช้ออฟไลน์ได้ · ล้างเมื่อออกจากระบบ)
 *     แอปผู้ใช้น้ำ   : เลขสมาชิก + รหัสเชื่อมแอปที่เทศบาลออกให้ → ได้เฉพาะข้อมูลของตัวเอง
 *   แอปที่ build แล้วไม่มี js/customers.js และไม่โหลด js/app.js ตอนเปิดหน้า — ไฟล์นี้โหลด app.js ให้หลังได้ข้อมูลแล้ว
 *
 * การคุมสิทธิ์จริงอยู่ที่เซิร์ฟเวอร์ (tools/local-server.mjs) — ไฟล์นี้แค่ซ่อนปุ่มที่ใช้ไม่ได้ (body.role-*) ใน css/styles.css
 */
window.TKTAuth = (() => {
  const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // แอปที่ build จาก tools/build-app.mjs มี <meta name="tkt-app-mode"> (user | staff)
  const MODE = (document.querySelector('meta[name="tkt-app-mode"]') || {}).content || "";
  const BUILT_APP = MODE === "user" || MODE === "staff";
  const KEY = { token: "tkt.app.token.v1", user: "tkt.app.user.v1", customers: "tkt.app.customers.v1" };
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* โควตาเต็ม/โหมดส่วนตัว: ใช้ต่อได้ แต่ออฟไลน์ไม่ได้ */ } },
    del: k => { try { localStorage.removeItem(k); } catch (e) { /* ไม่สำคัญ */ } }
  };
  const parse = s => { try { return JSON.parse(s); } catch (e) { return null; } };
  const base = () => (window.TKTConfig ? window.TKTConfig.base() : "");

  let user = null;
  let token = null;   // เฉพาะแอปมือถือ
  const readyCallbacks = [];

  const loginUrl = () => `${window.tktUrl("/login.html")}?next=${encodeURIComponent(location.pathname + location.search)}`;

  async function post(path, body) {
    const res = await fetch(base() + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    const out = await res.json().catch(() => ({ ok: false }));
    if (!out.ok) throw new Error(out.error || "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง");
    return out;
  }

  async function logout() {
    try { await post("/api/auth/logout"); } catch (e) { /* ปิดเซิร์ฟเวอร์ไปแล้วก็ยังออกได้ */ }
    if (isNative()) {
      // ล้างทุกอย่างที่ผูกกับบัญชีนี้ออกจากเครื่อง (ทะเบียนที่โหลดมา, ข้อมูลของผู้ใช้น้ำ)
      Object.values(KEY).forEach(store.del);
      token = null;
      location.reload();
      return;
    }
    // เว็บแอปที่ติดตั้งแล้ว (js/pwa.js): ล้างทะเบียนผู้ใช้น้ำ + บัญชีที่เก็บไว้ใช้ออฟไลน์ออกจากเครื่อง (ข้อมูลที่จดค้างซิงก์ไม่ถูกลบ)
    if (window.TKTPwa) window.TKTPwa.clearOffline();
    location.replace(window.tktUrl("/login.html"));
  }

  // ---------------------------------------------------------------------------
  // เว็บ: เซสชันหมดอายุระหว่างใช้งาน — แจ้งเฉย ๆ ไม่พาออกจากหน้า เพราะอาจมีเส้นท่อที่วาดค้างอยู่
  // ---------------------------------------------------------------------------
  function watchExpiry() {
    const original = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const res = await original(...args);
      const url = String(args[0]?.url || args[0]);
      if (res.status === 401 && url.includes("/api/") && !url.includes("/api/auth/")) showExpired();
      return res;
    };
  }

  function showExpired(onRelogin) {
    if (document.getElementById("authExpired")) return;
    const bar = document.createElement("div");
    bar.id = "authExpired";
    bar.className = "auth-expired";
    bar.setAttribute("role", "alert");
    bar.innerHTML = `<i class="fas fa-lock"></i> เซสชันหมดอายุ งานที่ทำค้างยังอยู่ในหน้านี้
      ${onRelogin ? `<button type="button" data-relogin>เข้าสู่ระบบใหม่</button>` : `<a href="${esc(loginUrl())}" target="_blank" rel="noopener">เข้าสู่ระบบใหม่ในแท็บใหม่</a>`}
      <button type="button" data-dismiss aria-label="ปิด"><i class="fas fa-times"></i></button>`;
    bar.querySelector("[data-dismiss]").addEventListener("click", () => bar.remove());
    bar.querySelector("[data-relogin]")?.addEventListener("click", async () => { await onRelogin(); bar.remove(); });
    document.body.appendChild(bar);
  }

  // ---------------------------------------------------------------------------
  // เว็บ: เมนูผู้ใช้ + เปลี่ยนรหัสผ่าน
  // ---------------------------------------------------------------------------
  // ส่วนที่แต่ละบทบาทเข้าได้ (ตรงกับ PAGE_ROLES ใน tools/local-server.mjs ซึ่งเป็นตัวคุมจริง)
  const SECTIONS = [
    { href: window.tktUrl("/"), icon: "fa-map-location-dot", label: "แดชบอร์ดรวม (แผนที่)", roles: ["admin", "director"] },
    { href: window.tktUrl("/collect.html"), icon: "fa-cash-register", label: "จัดเก็บค่าน้ำประปา", roles: ["admin", "collector", "director"] },
    { href: window.tktUrl("/?app=staff"), icon: "fa-mobile-screen-button", label: "แอปเจ้าหน้าที่", roles: ["admin", "collector"] },
    { href: window.tktUrl("/wsp.html"), icon: "fa-wave-square", label: "มอนิเตอร์ (WSP)", roles: ["admin", "director"] },
    { href: window.tktUrl("/admin.html"), icon: "fa-user-shield", label: "หน้าแอดมิน", roles: ["admin"] }
  ];
  function navLinks() {
    const here = location.pathname.replace(/\/index\.html$/, "/") + (new URLSearchParams(location.search).get("app") === "staff" ? "?app=staff" : "");
    return SECTIONS.filter(s => s.roles.includes(user.role) && s.href !== here)
      .map(s => `<a href="${s.href}"><i class="fas ${s.icon}"></i> ${s.label}</a>`).join("");
  }

  // รูปโปรไฟล์ในเมนู: อวตาร์สำเร็จรูป (วาดด้วย js/avatars.js) · รูปอัปโหลด · ไม่มี/โหลดไม่ได้ = ตัวอักษรแรกของชื่อ
  function avatarHtml(initial) {
    const a = user && user.avatar;
    if (a && a.type === "photo" && typeof a.url === "string" && /^(https:\/\/[^\s"'<>]+|\/api\/avatar\/[0-9a-f-]{36}\?v=\d+)$/.test(a.url)) return `<img src="${esc(a.url)}" alt="" draggable="false" data-initial="${esc(initial)}">`;
    if (a && a.type === "preset" && window.LITAvatar && window.LITAvatar.BY && window.LITAvatar.BY[a.id]) return window.LITAvatar.BY[a.id].svg;
    return esc(initial);
  }

  function mountMenu() {
    const host = document.querySelector(".top-navbar");
    if (!host || document.getElementById("authMenu")) return;
    const initial = (user.displayName || user.username).trim().charAt(0).toUpperCase();
    const wrap = document.createElement("div");
    wrap.className = "auth-menu";
    wrap.id = "authMenu";
    wrap.innerHTML = `
      <button type="button" class="auth-menu-btn" aria-label="บัญชี ${esc(user.displayName)}" aria-haspopup="true" aria-expanded="false" aria-controls="authMenuList">
        <span class="auth-avatar" aria-hidden="true">${avatarHtml(initial)}</span>
        <span class="auth-menu-name">${esc(user.displayName)}</span>
        <i class="fas fa-chevron-down" aria-hidden="true"></i>
      </button>
      <div class="auth-menu-list" id="authMenuList" hidden>
        <div class="auth-menu-who"><b>${esc(user.displayName)}</b><span>${esc(user.username)} · ${esc(user.roleLabel)}</span></div>
        ${navLinks()}
        ${window.TKTMaintenance ? `<div class="auth-menu-who"><span><i class="fas fa-moon"></i> ${esc(window.TKTMaintenance.text)}</span></div>` : ""}
        <button type="button" data-auth="password"><i class="fas fa-key"></i> เปลี่ยนรหัสผ่าน</button>
        <button type="button" data-auth="logout"><i class="fas fa-right-from-bracket"></i> ออกจากระบบ</button>
      </div>`;
    host.appendChild(wrap);
    wrap.querySelector(".auth-avatar img")?.addEventListener("error", e => { e.target.parentNode.textContent = e.target.dataset.initial || ""; });

    const btn = wrap.querySelector(".auth-menu-btn");
    const list = wrap.querySelector(".auth-menu-list");
    const toggle = open => { list.hidden = !open; btn.setAttribute("aria-expanded", String(open)); };
    btn.addEventListener("click", () => toggle(list.hidden));
    document.addEventListener("click", e => { if (!wrap.contains(e.target)) toggle(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !list.hidden) { toggle(false); btn.focus(); } });
    wrap.querySelector('[data-auth="password"]').addEventListener("click", () => { toggle(false); openPassword(false); });
    wrap.querySelector('[data-auth="logout"]').addEventListener("click", logout);
  }

  // forced = รหัสที่ผู้ดูแลตั้งให้ ต้องเปลี่ยนก่อนใช้งาน
  function openPassword(forced) {
    if (document.getElementById("authPwDialog")) return;
    const dlg = document.createElement("dialog");
    dlg.id = "authPwDialog";
    dlg.className = "auth-dialog";
    dlg.innerHTML = `<form method="dialog" novalidate>
      <h2>${forced ? "ตั้งรหัสผ่านของคุณ" : "เปลี่ยนรหัสผ่าน"}</h2>
      ${forced ? `<p class="auth-dialog-note">รหัสปัจจุบันเป็นรหัสที่ผู้ดูแลตั้งให้ กรุณาตั้งรหัสใหม่ที่มีแค่คุณรู้ก่อนใช้งาน</p>` : ""}
      <label>รหัสผ่านปัจจุบัน<input type="password" name="current" autocomplete="current-password" required></label>
      <label>รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)<input type="password" name="next" autocomplete="new-password" required></label>
      <label>ยืนยันรหัสผ่านใหม่<input type="password" name="next2" autocomplete="new-password" required></label>
      <p class="auth-dialog-error" role="alert"></p>
      <div class="auth-dialog-actions">
        ${forced ? `<button type="button" data-act="logout">ออกจากระบบ</button>` : `<button type="button" data-act="cancel">ยกเลิก</button>`}
        <button type="submit" class="is-primary">บันทึก</button>
      </div>
    </form>`;
    document.body.appendChild(dlg);
    const form = dlg.querySelector("form");
    const error = dlg.querySelector(".auth-dialog-error");
    const close = () => { dlg.close(); dlg.remove(); };
    dlg.addEventListener("cancel", e => { e.preventDefault(); if (!forced) close(); });
    dlg.querySelector('[data-act="cancel"]')?.addEventListener("click", close);
    dlg.querySelector('[data-act="logout"]')?.addEventListener("click", logout);
    form.addEventListener("submit", async e => {
      e.preventDefault();
      error.textContent = "";
      if (form.next.value !== form.next2.value) { error.textContent = "รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน"; form.next2.focus(); return; }
      const btn = form.querySelector('[type="submit"]');
      btn.disabled = true;
      try {
        const out = await post("/api/auth/password", { current: form.current.value, next: form.next.value });
        user = out.user;
        if (isNative()) store.set(KEY.user, JSON.stringify(user));
        close();
      } catch (err) {
        error.textContent = err.message;
        btn.disabled = false;
      }
    });
    dlg.showModal();
  }

  // ---------------------------------------------------------------------------
  // แอปที่ build แล้ว: เตรียมข้อมูลของผู้ใช้คนนี้ แล้วโหลด app.js (ที่ถูกตัดออกจาก index.html ตอน build)
  // ---------------------------------------------------------------------------
  function loadAppScript() {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "js/app.js";
      s.onload = resolve;
      s.onerror = () => reject(new Error("โหลด js/app.js ไม่ได้"));
      document.body.appendChild(s);
    });
  }

  // ทะเบียนทั้งหมด (เจ้าหน้าที่) — ออนไลน์: โหลดใหม่แล้วเก็บไว้ใช้ออฟไลน์ · ออฟไลน์/โหลดไม่ได้: ใช้ชุดที่เก็บไว้ครั้งก่อน
  async function loadRegister(offline) {
    if (!offline) {
      try {
        const res = await fetch(base() + "/api/customers/export", { cache: "no-store" });
        const out = await res.json();
        if (out.ok && Array.isArray(out.items)) {
          if (isNative()) store.set(KEY.customers, JSON.stringify({ importedAt: out.importedAt, total: out.total, items: out.items }));
          return { importedAt: out.importedAt, total: out.total, items: out.items };
        }
      } catch (e) { /* ใช้ชุดที่เก็บไว้ */ }
    }
    const cached = parse(store.get(KEY.customers));
    return cached && Array.isArray(cached.items) ? cached : { items: [], total: 0 };
  }

  async function bootstrapApp(who, offline) {
    if (who.role === "user") {
      // ผู้ใช้น้ำ: ยังไม่ผูกเลขสมาชิก → ขอรหัสผูกบัญชี (ผู้ดูแลเจนให้ ใช้ได้ครั้งเดียว) · ข้ามได้ แต่จะยังไม่เห็นข้อมูลบิล
      if (!who.memberCode && !offline) who = await promptLink(who);
      // ผู้ใช้น้ำเห็นได้แค่ของตัวเอง — เซิร์ฟเวอร์ไม่ส่งรายชื่อคนอื่นมาให้เลย
      window.TKTOwnRecord = who.member || null;
      window.TKTCustomers = { items: who.member ? [who.member] : [], total: who.member ? 1 : 0 };
      document.body.classList.add("own-record");
    } else {
      window.TKTCustomers = await loadRegister(offline);
    }
    await loadAppScript();
  }

  // ---------------------------------------------------------------------------
  // แอปมือถือ: ล็อกอินด้วย token
  // ---------------------------------------------------------------------------
  function installAppFetch() {
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : String(input?.url || input);
      const b = base();
      const mine = !!token && !!b && url.startsWith(b + "/");
      if (mine) {
        const headers = new Headers((init && init.headers) || (typeof input !== "string" ? input.headers : undefined));
        if (!headers.has("Authorization")) headers.set("Authorization", "Bearer " + token);
        init = { ...(init || {}), headers };
      }
      const res = await original(input, init);
      if (res.status === 401 && mine && !url.includes("/api/auth/")) appExpired();
      return res;
    };
  }

  function appExpired() {
    showExpired(async () => {
      const who = user;
      const next = await showLogin();
      user = next;
      if (!who || who.username !== next.username) location.reload();   // คนละบัญชี — ข้อมูลที่โหลดไว้ไม่ใช่ของคนนี้
    });
  }

  function showLogin() {
    return new Promise(resolve => {
      document.getElementById("appLogin")?.remove();
      const citizen = MODE === "user";
      const el = document.createElement("div");
      el.id = "appLogin";
      el.className = "app-login";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-modal", "true");
      el.setAttribute("aria-labelledby", "appLoginTitle");
      el.innerHTML = `<form class="app-login-card" novalidate>
        <img class="app-login-logo" src="images/hydropulse_logo.png" alt="">
        <h1 id="appLoginTitle">${citizen ? "เข้าสู่ระบบผู้ใช้น้ำ" : "เข้าสู่ระบบเจ้าหน้าที่"}</h1>
        <p class="app-login-sub">${citizen ? "ใช้บัญชีผู้ใช้เดียวกับระบบของเทศบาล" : "สำหรับเจ้าหน้าที่กองการประปา"}</p>
        <label data-signup hidden>ชื่อที่แสดง
          <input name="n" type="text" autocomplete="name" maxlength="80">
        </label>
        <label>ชื่อผู้ใช้
          <input name="a" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required>
        </label>
        <label>รหัสผ่าน
          <input name="b" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required>
        </label>
        <label data-signup hidden>รหัสผูกเลขสมาชิก (ถ้ามี)
          <input name="c" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX">
        </label>
        <p class="app-login-error" role="alert"></p>
        <button type="submit" class="app-login-submit">เข้าสู่ระบบ</button>
        ${citizen ? '<p class="app-login-server"><button type="button" data-toggle-signup>ยังไม่มีบัญชี? สมัครใหม่</button></p>' : ""}
        <p class="app-login-server">เซิร์ฟเวอร์: <span data-server></span> <button type="button" data-server-change>เปลี่ยน</button></p>
        <p class="app-login-insecure" data-insecure hidden><i class="fas fa-triangle-exclamation"></i> การเชื่อมต่อนี้ไม่ได้เข้ารหัส (http) ใช้เฉพาะในเครือข่ายที่เชื่อถือได้</p>
      </form>`;
      document.body.appendChild(el);

      const form = el.querySelector("form");
      const error = el.querySelector(".app-login-error");
      const btn = el.querySelector(".app-login-submit");
      el.querySelector("[data-server]").textContent = base() || "(ยังไม่ได้ตั้งค่า)";
      el.querySelector("[data-insecure]").hidden = !/^http:\/\/(?!localhost|127\.)/.test(base());
      el.querySelector("[data-server-change]").addEventListener("click", () => window.TKTConfig?.promptBase());
      form.a.focus();
      let signup = false;
      el.querySelector("[data-toggle-signup]")?.addEventListener("click", ev => {
        signup = !signup;
        el.querySelectorAll("[data-signup]").forEach(x => { x.hidden = !signup; });
        form.b.autocomplete = signup ? "new-password" : "current-password";
        btn.textContent = signup ? "สมัครบัญชี" : "เข้าสู่ระบบ";
        ev.target.textContent = signup ? "มีบัญชีแล้ว? เข้าสู่ระบบ" : "ยังไม่มีบัญชี? สมัครใหม่";
        error.textContent = "";
      });

      form.addEventListener("submit", async e => {
        e.preventDefault();
        const a = form.a.value.trim(), b = form.b.value;
        if (!a || !b) { error.textContent = "กรอกชื่อผู้ใช้และรหัสผ่าน"; return; }
        if (signup && !form.n.value.trim()) { error.textContent = "กรอกชื่อที่แสดง"; return; }
        error.textContent = "";
        btn.disabled = true;
        btn.textContent = "กำลังตรวจสอบ…";
        try {
          const code = signup ? form.c.value.trim() : "";
          const res = await fetch(base() + (signup ? "/api/auth/register" : "/api/auth/login"), {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify(signup ? { displayName: form.n.value.trim(), username: a, password: b, ...(code ? { code } : {}), client: "app" } : { username: a, password: b, client: "app" })
          });
          const out = await res.json().catch(() => ({ ok: false }));
          if (!out.ok || !out.token) throw new Error(out.error || "เข้าสู่ระบบไม่สำเร็จ");
          token = out.token;
          store.set(KEY.token, token);
          store.set(KEY.user, JSON.stringify(out.user));
          el.remove();
          resolve(out.user);
        } catch (err) {
          error.textContent = err instanceof TypeError ? "ติดต่อเซิร์ฟเวอร์ไม่ได้ ตรวจที่อยู่เซิร์ฟเวอร์และการเชื่อมต่ออินเทอร์เน็ต" : err.message;
          form.b.value = "";
          btn.disabled = false;
          btn.textContent = signup ? "สมัครบัญชี" : "เข้าสู่ระบบ";
        }
      });
    });
  }

  // ผู้ใช้น้ำที่ยังไม่ผูกเลขสมาชิก: ใส่รหัสผูกบัญชีที่เทศบาลให้ (POST /api/auth/redeem) — คืนข้อมูลผู้ใช้ล่าสุด
  function promptLink(who) {
    return new Promise(resolve => {
      const el = document.createElement("div");
      el.className = "app-login";
      el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true");
      el.innerHTML = `<form class="app-login-card" novalidate>
        <img class="app-login-logo" src="images/hydropulse_logo.png" alt="">
        <h1>ผูกบัญชีกับเลขสมาชิก</h1>
        <p class="app-login-sub">ใส่รหัสที่ได้รับจากเทศบาล เพื่อดูบิลและข้อมูลของคุณ</p>
        <label>รหัสผูกเลขสมาชิก
          <input name="c" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" required>
        </label>
        <p class="app-login-error" role="alert"></p>
        <button type="submit" class="app-login-submit">ผูกบัญชี</button>
        <p class="app-login-server"><button type="button" data-skip>ข้ามไปก่อน</button></p>
      </form>`;
      document.body.appendChild(el);
      const form = el.querySelector("form"), error = el.querySelector(".app-login-error"), btn = el.querySelector(".app-login-submit");
      form.c.focus();
      el.querySelector("[data-skip]").addEventListener("click", () => { el.remove(); resolve(who); });
      form.addEventListener("submit", async e => {
        e.preventDefault();
        if (!form.c.value.trim()) { error.textContent = "กรอกรหัสผูกเลขสมาชิก"; return; }
        error.textContent = ""; btn.disabled = true; btn.textContent = "กำลังตรวจสอบ…";
        try {
          const res = await fetch(base() + "/api/auth/redeem", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ code: form.c.value.trim() }) });
          const out = await res.json().catch(() => ({ ok: false }));
          if (!out.ok) throw new Error(out.error || "ผูกบัญชีไม่สำเร็จ");
          store.set(KEY.user, JSON.stringify(out.user));
          el.remove(); resolve(out.user);
        } catch (err) {
          error.textContent = err instanceof TypeError ? "ติดต่อเซิร์ฟเวอร์ไม่ได้" : err.message;
          btn.disabled = false; btn.textContent = "ผูกบัญชี";
        }
      });
    });
  }

  function mountAccountPill(offline) {
    if (document.getElementById("appAccountPill")) return;
    const b = document.createElement("button");
    b.type = "button";
    b.id = "appAccountPill";
    b.className = "app-account-pill";
    b.setAttribute("aria-label", `บัญชี ${user.displayName} — แตะเพื่อออกจากระบบ`);
    b.innerHTML = `<i class="fas fa-user-circle" aria-hidden="true"></i><span></span><i class="fas fa-right-from-bracket" aria-hidden="true"></i>`;
    b.querySelector("span").textContent = (offline ? "ออฟไลน์ · " : "") + user.displayName;
    b.addEventListener("click", () => { if (window.confirm("ออกจากระบบ? ข้อมูลที่โหลดมาเก็บไว้ในเครื่องจะถูกลบ")) logout(); });
    document.body.appendChild(b);
  }

  async function startApp() {
    installAppFetch();
    token = store.get(KEY.token);
    let offline = false;
    if (token) {
      try {
        const res = await fetch(base() + "/api/auth/status", { cache: "no-store" });
        user = (await res.json()).user;                 // null = token ใช้ไม่ได้แล้ว (หมดอายุ/บัญชีถูกปิด)
        if (!user) { token = null; store.del(KEY.token); }
      } catch (e) {
        const cached = parse(store.get(KEY.user));      // เซิร์ฟเวอร์ติดต่อไม่ได้ (นอกพื้นที่): ใช้ข้อมูลที่เก็บไว้ในเครื่องต่อได้
        if (cached) { user = cached; offline = true; }
      }
    }
    if (!user) user = await showLogin();
    else if (!offline) store.set(KEY.user, JSON.stringify(user));
    document.body.classList.add(`role-${user.role}`);
    await bootstrapApp(user, offline);
    mountAccountPill(offline);
    if (user.mustChange && !offline) openPassword(true);
    readyCallbacks.splice(0).forEach(cb => cb(user));
  }

  // ---------------------------------------------------------------------------
  async function init() {
    if (isNative()) { if (BUILT_APP) await startApp(); return; }
    if (location.protocol === "file:") {
      if (BUILT_APP) {   // เปิดแอปที่ build จากไฟล์ตรง ๆ เพื่อดูหน้าตา: ไม่มีทะเบียน ไม่มีข้อมูลจริงให้รั่ว
        window.TKTCustomers = { items: [], total: 0 };
        await loadAppScript();
        return;
      }
      // เปิดจากไฟล์ตรง ๆ: ถ้าเซิร์ฟเวอร์เปิดอยู่ พาไปหน้าที่ล็อกอินได้ · ถ้าไม่เปิด ใช้งานแบบออฟไลน์ตามเดิม
      const page = location.pathname.split("/").pop() || "index.html";
      try {
        await fetch("http://localhost:8787/api/health", { mode: "no-cors", cache: "no-store" });
        location.replace(`http://localhost:8787/${page}`);
      } catch (e) { /* เซิร์ฟเวอร์ไม่ได้เปิด */ }
      return;
    }
    watchExpiry();
    let status;
    try {
      status = await (await fetch("/api/auth/status", { cache: "no-store" })).json();
    } catch (e) {
      // ออฟไลน์ + ติดตั้งเป็นแอปแล้ว: ใช้บัญชีที่จำไว้ตอนออนไลน์ครั้งล่าสุด (เปิดแอปในที่ไม่มีสัญญาณได้) — การซิงก์จะยังต้องมีเซสชันที่ใช้ได้
      const cached = window.TKTPwa && window.TKTPwa.isStandalone() ? parse(store.get(KEY.user)) : null;
      if (cached && cached.role) {
        user = cached;
        document.body.classList.add(`role-${user.role}`);
        readyCallbacks.splice(0).forEach(cb => cb(user));
      }
      return;   // เซิร์ฟเวอร์เพิ่งปิด: หน้าที่เปิดอยู่ทำงานต่อด้วยข้อมูลในเบราว์เซอร์
    }
    if (!status.user) { location.replace(loginUrl()); return; }
    user = status.user;
    if (window.TKTPwa && window.TKTPwa.isStandalone()) store.set(KEY.user, JSON.stringify(user));   // ไว้เปิดแอปตอนออฟไลน์
    document.body.classList.add(`role-${user.role}`);
    mountMenu();
    if (user.mustChange) openPassword(true);
    if (BUILT_APP) await bootstrapApp(user, false);   // ดูตัวอย่างแอปที่ build แล้วผ่านเซิร์ฟเวอร์ (/dist/user/) ด้วยบัญชีเจ้าหน้าที่
    readyCallbacks.splice(0).forEach(cb => cb(user));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();

  return {
    logout,
    getUser: () => user,
    ready: cb => { if (user) cb(user); else readyCallbacks.push(cb); }
  };
})();
