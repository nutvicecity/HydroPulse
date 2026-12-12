/**
 * HydroPulse - หน้าเข้าสู่ระบบ (web/login.html)
 * ถามสถานะจากเซิร์ฟเวอร์ แล้วแสดงฟอร์มล็อกอิน / ฟอร์มสร้างบัญชีผู้ดูแลครั้งแรก
 */
(() => {
  const $ = id => document.getElementById(id);
  // js/base.js โหลดไม่ได้ (เช่น เซิร์ฟเวอร์รุ่นที่ยังกันไฟล์นี้) = ใช้ที่อยู่ตามเดิม — ไม่ให้หน้าล็อกอินล้มไปขึ้น "ติดต่อเซิร์ฟเวอร์ไม่ได้"
  if (typeof window.tktUrl !== "function") window.tktUrl = p => p;
  // เปิดผ่านโดเมนของเทศบาล (*.thakhantho.com) = แสดงทางลัดไปล็อกอินกลาง (บัญชีกลาง เห็นเฉพาะระบบที่มีสิทธิ์)

  // ไปหน้าเดิมหลังล็อกอิน — รับเฉพาะ path ในเว็บนี้ กันลิงก์หลอกส่งไปเว็บอื่น
  function nextUrl() {
    const n = new URLSearchParams(location.search).get("next") || "/";
    return window.tktUrl(/^\/(?![/\\])/.test(n) ? n : "/");   // ใต้ /water ใส่คำนำหน้าให้ (ถ้ายังไม่มี)
  }
  // ไปหน้าเดิม (ถ้ามี next — เซิร์ฟเวอร์พาไปหน้าแรกของบทบาทเองถ้าไม่มีสิทธิ์) · ไม่มี = หน้าแรกของบทบาทนั้น
  // ผู้ใช้น้ำ → แอปผู้ใช้น้ำ · ฝ่ายจัดเก็บ/ผู้อำนวยการ → จัดเก็บค่าน้ำ · ผู้พัฒนาระบบ → แดชบอร์ดรวม
  const HOME = { user: "/dist/user/", collector: "/collect.html", director: "/collect.html" };
  const goNext = role => {
    if (new URLSearchParams(location.search).get("next")) return location.replace(nextUrl());
    location.replace(window.tktUrl(HOME[role] || "/"));
  };

  function show(id) {
    ["loadingBox", "loginForm", "setupForm", "registerForm", "registerDone", "setupRemote", "serverDown", "centralNote"].forEach(x => { $(x).hidden = x !== id; });
  }

  async function post(path, body) {
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({ ok: false }));
    if (!out.ok) throw new Error(out.error || "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง");
    return out;
  }

  // สถานะกำลังส่ง + ข้อความผิดพลาด ใช้ร่วมกันทั้งสองฟอร์ม
  async function submit(btn, errorEl, label, action) {
    errorEl.textContent = "";
    btn.disabled = true;
    btn.textContent = "กำลังตรวจสอบ…";
    try {
      goNext((await action())?.user?.role);
    } catch (e) {
      errorEl.textContent = e instanceof TypeError ? "ติดต่อเซิร์ฟเวอร์ไม่ได้" : e.message;
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  $("loginForm").addEventListener("submit", e => {
    e.preventDefault();
    const username = $("loginUser").value.trim();
    const password = $("loginPass").value;
    if (!username || !password) { $("loginError").textContent = "กรอกชื่อผู้ใช้และรหัสผ่าน"; return; }
    submit($("loginBtn"), $("loginError"), "เข้าสู่ระบบ", async () => {
      try {
        return await post("/api/auth/login", { username, password });
      } catch (err) {
        $("loginPass").value = "";
        $("loginPass").focus();
        throw err;
      }
    });
  });

  $("setupForm").addEventListener("submit", e => {
    e.preventDefault();
    const password = $("setupPass").value;
    if (password !== $("setupPass2").value) { $("setupError").textContent = "รหัสผ่านทั้งสองช่องไม่ตรงกัน"; $("setupPass2").focus(); return; }
    submit($("setupBtn"), $("setupError"), "สร้างบัญชีและเข้าสู่ระบบ", () =>
      post("/api/auth/setup", { username: $("setupUser").value.trim(), displayName: $("setupName").value.trim(), password }));
  });


  // สมัครใช้งาน (เซิร์ฟเวอร์เปิดรับสมัคร + รออนุมัติ) — ส่งคำขอแล้วยังเข้าสู่ระบบไม่ได้จนกว่าผู้ดูแลอนุมัติ
  $("toRegister").addEventListener("click", () => { show("registerForm"); $("regName").focus(); });
  $("toLogin").addEventListener("click", () => { show("loginForm"); $("loginUser").focus(); });
  $("doneToLogin").addEventListener("click", () => { show("loginForm"); $("loginUser").focus(); });
  $("registerForm").addEventListener("submit", async e => {
    e.preventDefault();
    const err = $("regError"), btn = $("regBtn"), password = $("regPass").value;
    err.textContent = "";
    if (!$("regName").value.trim() || !$("regUser").value.trim()) { err.textContent = "กรอกชื่อที่แสดงและชื่อผู้ใช้"; return; }
    if (password !== $("regPass2").value) { err.textContent = "รหัสผ่านทั้งสองช่องไม่ตรงกัน"; return; }
    btn.disabled = true; btn.textContent = "กำลังส่ง…";
    try {
      await post("/api/auth/register", { username: $("regUser").value.trim(), displayName: $("regName").value.trim(), password });
      $("registerForm").reset();
      show("registerDone");
    } catch (ex) {
      err.textContent = ex instanceof TypeError ? "ติดต่อเซิร์ฟเวอร์ไม่ได้" : ex.message;
    }
    btn.disabled = false; btn.textContent = "ส่งคำขอสมัคร";
  });

  document.querySelectorAll("[data-switch]").forEach(b => b.addEventListener("click", () => {
    show(b.dataset.switch);
    $("loginUser").focus();
  }));

  document.querySelectorAll("[data-eye]").forEach(btn => btn.addEventListener("click", () => {
    const input = $(btn.dataset.eye);
    const reveal = input.type === "password";
    input.type = reveal ? "text" : "password";
    btn.setAttribute("aria-pressed", String(reveal));
    btn.setAttribute("aria-label", reveal ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน");
    btn.innerHTML = `<i class="fas ${reveal ? "fa-eye-slash" : "fa-eye"}"></i>`;
  }));

  $("insecureNote").hidden = location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

  (async () => {
    try {
      const res = await fetch("/api/auth/status", { cache: "no-store" });
      const s = await res.json();
      if (s.user) return goNext(s.user.role);
      // โหมดล็อกอินกลาง (TKT_AUTH=central): ไม่มีฟอร์มของตัวเอง — ส่งไปล็อกอินที่ระบบกลาง แล้วกลับมาหน้าเดิม
      // ถ้ากลับมาพร้อม ?error= (ไม่มีสิทธิ์/ติดต่อกลางไม่ได้) แสดงข้อความแทน ไม่วนส่งซ้ำ
      if (s.central) {
        const q = new URLSearchParams(location.search);
        if (!q.get("error")) return location.replace(`${window.tktUrl("/sso/login")}?next=${encodeURIComponent(q.get("next") || window.tktUrl("/"))}`);
        return show("centralNote");
      }
      if (s.needsSetup) {
        show(s.canSetup ? "setupForm" : "setupRemote");
        if (s.canSetup) $("setupName").focus();
      } else {
        show("loginForm");
        $("toRegister").hidden = !(s.registration && s.approval);
        $("loginUser").focus();
      }
    } catch (e) {
      show("serverDown");
    }
  })();
})();
