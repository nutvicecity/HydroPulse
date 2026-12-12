/* หน้าเข้าสู่ระบบ / สร้างบัญชีใหม่ — ถามสถานะจากเซิร์ฟเวอร์ แล้วแสดงฟอร์มที่เหมาะสม
 *   ?tab=signup  เปิดแท็บ "สร้างบัญชีใหม่" ทันที · ?next=/path  กลับไปหน้านั้นหลังล็อกอิน (รับเฉพาะ path ในเว็บนี้) */
(() => {
  const $ = id => document.getElementById(id);
  const params = new URLSearchParams(location.search);

  function nextUrl() {
    const n = params.get("next") || "";
    if (/^\/(?![/\\])/.test(n)) return n;
    // เว็บอื่นของเทศบาลที่อนุญาตให้ส่งผู้ใช้กลับไปได้ (ต้องตรงทั้งโดเมนและโฟลเดอร์ — กัน open redirect)
    try {
      const u = new URL(n);
      if (u.protocol === "https:" && RETURN_SITES.some(([host, base]) => u.host === host && u.pathname.startsWith(base))) return u.href;
    } catch (e) { /* ไม่ใช่ URL เต็ม */ }
    return "";
  }
  const RETURN_SITES = [["nutvicecity.github.io", "/App-sToe-Tessaban/"], ["www.thakhantho.com", "/"]];
  // ล็อกอินเสร็จ: ติดรหัสชั่วคราวต้องไปเปลี่ยนรหัสก่อน · ไม่งั้นกลับหน้าเดิม/หน้าแรก (สโตร์)
  const HOME_URL = "https://www.thakhantho.com/welcome/";   // หน้าต้อนรับ — ปลายทางหลังล็อกอิน (ผู้ใช้สั่ง 2026-11-17)
  const goAfterLogin = user => location.replace(litUrl(user?.mustChange ? "/account.html" + (nextUrl() ? `?next=${encodeURIComponent(nextUrl())}` : "") : nextUrl() || HOME_URL));   // รหัสชั่วคราว: เปลี่ยนรหัสแล้วหน้าบัญชีพากลับไปที่ next ต่อ   // ไม่ได้ระบุหน้าเดิม = ไปหน้า "ระบบของฉัน"
  // สมัครใหม่/สร้างแอดมินคนแรก: ไปตั้งรูปโปรไฟล์ต่อทันที
  const goAfterSignup = () => location.replace(litUrl("/account.html?welcome=1#profile-picture"));

  const FORMS = ["loading", "loginForm", "signupForm", "setupForm", "setupRemote", "serverDown"];
  let canRegister = false, codeEntry = false;
  function show(id) {
    FORMS.forEach(x => { $(x).hidden = x !== id; });
    $("tabs").hidden = !(canRegister && (id === "loginForm" || id === "signupForm"));
    document.querySelectorAll("[data-tab]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab + "Form" === id)));
  }
  function showTab(t) {
    show(t === "signup" && canRegister ? "signupForm" : "loginForm");
    (t === "signup" && canRegister ? $("suName") : $("loginUser")).focus();
  }

  async function post(path, body) {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({ ok: false }));
    if (!out.ok) throw new Error(out.error || "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง");
    return out;
  }

  async function submit(btn, errorEl, label, action, done) {
    errorEl.textContent = "";
    btn.disabled = true; btn.textContent = "กำลังตรวจสอบ…";
    try {
      done((await action()).user);
    } catch (e) {
      errorEl.textContent = e instanceof TypeError ? "ติดต่อเซิร์ฟเวอร์ไม่ได้" : e.message;
      btn.disabled = false; btn.textContent = label;
    }
  }

  $("loginForm").addEventListener("submit", e => {
    e.preventDefault();
    const username = $("loginUser").value.trim(), password = $("loginPass").value;
    if (!username || !password) { $("loginError").textContent = "กรอกชื่อผู้ใช้และรหัสผ่าน"; return; }
    submit($("loginBtn"), $("loginError"), "เข้าสู่ระบบ", async () => {
      try { return await post("/api/auth/login", { username, password }); }
      catch (err) { $("loginPass").value = ""; $("loginPass").focus(); throw err; }
    }, goAfterLogin);
  });

  $("signupForm").addEventListener("submit", e => {
    e.preventDefault();
    const err = $("signupError");
    const displayName = $("suName").value.trim(), username = $("suUser").value.trim(), password = $("suPass").value;
    if (!displayName || !username || !password) { err.textContent = "กรอกข้อมูลให้ครบทุกช่อง"; return; }
    if (password !== $("suPass2").value) { err.textContent = "รหัสผ่านทั้งสองช่องไม่ตรงกัน"; $("suPass2").focus(); return; }
    const code = codeEntry ? $("suCode").value.trim() : "";
    submit($("signupBtn"), err, "สร้างบัญชี", () => post("/api/auth/register", { displayName, username, password, ...(code ? { code } : {}) }), goAfterSignup);
  });

  $("setupForm").addEventListener("submit", e => {
    e.preventDefault();
    const password = $("setupPass").value;
    if (password !== $("setupPass2").value) { $("setupError").textContent = "รหัสผ่านทั้งสองช่องไม่ตรงกัน"; $("setupPass2").focus(); return; }
    submit($("setupBtn"), $("setupError"), "สร้างบัญชีและเข้าสู่ระบบ", () =>
      post("/api/auth/setup", { username: $("setupUser").value.trim(), displayName: $("setupName").value.trim(), password }),
      () => location.replace(litUrl("/admin.html")));
  });

  // เริ่มพิมพ์ใหม่ = ล้างข้อความผิดพลาดเก่า
  [["loginForm", "loginError"], ["signupForm", "signupError"], ["setupForm", "setupError"]].forEach(([f, e]) => $(f).addEventListener("input", () => { $(e).textContent = ""; }));
  document.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));
  document.querySelectorAll("[data-eye]").forEach(btn => btn.addEventListener("click", () => {
    const input = $(btn.dataset.eye), reveal = input.type === "password";
    input.type = reveal ? "text" : "password";
    btn.setAttribute("aria-pressed", String(reveal));
    btn.textContent = reveal ? "ซ่อน" : "แสดง";
  }));

  $("insecure").hidden = location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

  (async () => {
    try {
      const s = await (await fetch("/api/auth/status", { cache: "no-store" })).json();
      if (s.user) return goAfterLogin(s.user);   // ล็อกอินอยู่แล้ว
      canRegister = !!s.registration;
      codeEntry = !!s.codeEntry; $("suCodeField").hidden = !codeEntry;   // ผู้ดูแลปิดช่องใส่รหัสแล้ว = ซ่อนช่อง
      if (s.needsSetup) { show(s.canSetup ? "setupForm" : "setupRemote"); if (s.canSetup) $("setupName").focus(); }
      else showTab(params.get("tab"));
    } catch (e) { show("serverDown"); }
  })();
})();
