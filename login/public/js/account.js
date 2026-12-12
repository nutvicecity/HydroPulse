/* หน้าบัญชีของฉัน: ข้อมูลบัญชี · รูปโปรไฟล์ (อวตาร์ 20 แบบ / อัปโหลดแล้วตัดเป็นวงกลม) · ชื่อที่แสดง · เปลี่ยนรหัสผ่าน */
(async () => {
  const { api, esc, fmtDate, topbar, requireUser, toast, wireEyes } = LIT;
  const $ = id => document.getElementById(id);
  let user = await requireUser();
  // ?next= ส่งมาจากหน้าล็อกอิน/SSO เมื่อติดรหัสชั่วคราว — รับเฉพาะ path ในเว็บนี้ หรือเว็บของเทศบาลที่อนุญาต (เหมือน login.js กัน open redirect)
  const RETURN_SITES = [["nutvicecity.github.io", "/App-sToe-Tessaban/"], ["www.thakhantho.com", "/"]];
  function nextUrl() {
    const n = new URLSearchParams(location.search).get("next") || "";
    if (/^\/(?![/\\])/.test(n) && !/^(\/login)?\/account\.html/.test(n)) return n;
    try {
      const u = new URL(n);
      if (u.protocol === "https:" && RETURN_SITES.some(([host, base]) => u.host === host && u.pathname.startsWith(base))) return u.href;
    } catch (e) { /* ไม่ใช่ URL เต็ม */ }
    return "";
  }
  let mustChangeBefore = !!user.mustChange;

  function paint() {
    topbar(user, "account");
    $("avatarNow").innerHTML = LITAvatar.html(user, "l");
    $("h-profile").textContent = user.displayName;
    $("roleLine").textContent = user.roleLabel;
    $("displayName").value = user.displayName;
    $("mustChange").hidden = !user.mustChange;
    $("kv").innerHTML = [["ชื่อผู้ใช้", user.username], ["สิทธิ์", user.roleLabel], ["สร้างเมื่อ", fmtDate(user.createdAt)], ["เข้าสู่ระบบล่าสุด", fmtDate(user.lastLoginAt)]]
      .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  }
  paint();
  wireEyes();

  /* ---------------- สิทธิ์เข้าถึงระบบ ---------------- */
  let codeEntry = false;
  function paintSystems() {
    const keys = user.systems || [];
    $("sysChips").innerHTML = keys.map(k => `<span class="chip">${esc(user.systemNames?.[k] || k)}</span>`).join("");
    $("sysLead").textContent = keys.length ? "ระบบที่บัญชีนี้เข้าใช้งานได้" : "ตอนนี้เป็นผู้ใช้ทั่วไป ยังไม่มีสิทธิ์เข้าระบบใดเป็นพิเศษ";
    $("codeForm").hidden = !codeEntry;
  }
  try { codeEntry = !!(await api("GET", "/api/auth/status")).codeEntry; } catch (e) { /* ไม่เห็นช่องใส่รหัสก็ไม่เป็นไร */ }
  paintSystems();
  $("codeForm").addEventListener("submit", async e => {
    e.preventDefault();
    const msg = $("codeMsg"); msg.textContent = "";
    if (!$("codeInput").value.trim()) { msg.textContent = "กรอกรหัสสิทธิ์"; return; }
    try {
      user = (await api("POST", "/api/auth/redeem", { code: $("codeInput").value })).user;
      $("codeInput").value = ""; paintSystems(); toast("เพิ่มสิทธิ์เข้าระบบแล้ว");
    } catch (err) { msg.textContent = err.message; }
  });
  if (new URLSearchParams(location.search).get("welcome") === "1") {
    $("welcome").hidden = false;
    history.replaceState(null, "", location.pathname + location.hash);   // รีเฟรชแล้วไม่ต้องแสดงซ้ำ
    requestAnimationFrame(() => $("welcome").scrollIntoView({ block: "start" }));   // เห็นทั้งข้อความต้อนรับและการ์ดรูปโปรไฟล์
  }

  /* ---------------- รูปโปรไฟล์ ---------------- */
  const SZ = 240;
  let draft = null;   // null = ยังไม่ได้เปลี่ยน · { preset: "a05" } | { photo: "data:image/jpeg;…" }

  $("avPresets").innerHTML = LITAvatar.AVATARS.map(a => `<button type="button" class="av-opt" data-av="${a.id}" title="${esc(a.name)}" aria-label="${esc(a.name)}" aria-pressed="false">${LITAvatar.presetHtml(a.id, "xl")}<span class="tick" aria-hidden="true">✓</span></button>`).join("");

  const previewUser = () => draft && draft.preset ? { ...user, avatar: { type: "preset", id: draft.preset } } : user;
  function syncAvatar() {
    $("avPreview").innerHTML = draft && draft.photo ? `<span class="avatar av-xl"><img src="${draft.photo}" alt="" draggable="false"></span>` : LITAvatar.html(previewUser(), "xl");
    const cur = draft ? draft.preset : user.avatar && user.avatar.type === "preset" ? user.avatar.id : null;
    document.querySelectorAll(".av-opt").forEach(b => { const on = b.dataset.av === cur; b.classList.toggle("sel", on); b.setAttribute("aria-pressed", String(on)); });
    $("avSave").disabled = !draft;
    $("avClear").hidden = !user.avatar;
    $("avState").textContent = draft ? "ยังไม่ได้บันทึก — กด “บันทึกรูปโปรไฟล์” เพื่อยืนยัน" : user.avatar ? (user.avatar.type === "photo" ? "ตอนนี้ใช้รูปที่อัปโหลด" : "ตอนนี้ใช้อวตาร์") : "ยังไม่ได้ตั้งรูป (แสดงตัวอักษรแรกของชื่อ)";
  }
  const avErr = m => { $("avMsg").textContent = m || ""; };
  function setTab(t) {
    document.querySelectorAll("[data-avtab]").forEach(b => { const on = b.dataset.avtab === t; b.setAttribute("aria-selected", String(on)); });
    $("avPresets").hidden = t !== "presets"; $("avUpload").hidden = t !== "upload"; avErr("");
  }
  document.querySelectorAll("[data-avtab]").forEach(b => b.addEventListener("click", () => setTab(b.dataset.avtab)));
  $("avPresets").addEventListener("click", e => { const b = e.target.closest("[data-av]"); if (!b) return; draft = { preset: b.dataset.av }; avErr(""); syncAvatar(); });

  // ตัดและย่อรูป: ลากเพื่อจัดตำแหน่ง ซูมด้วยแถบเลื่อน แล้วส่งเป็น JPEG 256×256 (ผ่านแคนวาส จึงไม่ส่งไฟล์ต้นฉบับขึ้นเซิร์ฟเวอร์)
  const cv = $("avCanvas"), cx = cv.getContext("2d"), zoom = $("avZoom");
  const crop = { img: null, s: 1, min: 1, x: 0, y: 0, drag: null };
  const clamp = () => { const w = crop.img.width * crop.s, h = crop.img.height * crop.s; crop.x = Math.min(0, Math.max(SZ - w, crop.x)); crop.y = Math.min(0, Math.max(SZ - h, crop.y)); };
  function paintCrop() {
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, SZ, SZ);
    cx.drawImage(crop.img, crop.x, crop.y, crop.img.width * crop.s, crop.img.height * crop.s);
    cx.save(); cx.fillStyle = "rgba(0,0,0,.5)"; cx.beginPath(); cx.rect(0, 0, SZ, SZ); cx.arc(SZ / 2, SZ / 2, SZ / 2 - 6, 0, Math.PI * 2, true); cx.fill("evenodd"); cx.restore();
    cx.strokeStyle = "rgba(255,255,255,.95)"; cx.lineWidth = 2; cx.beginPath(); cx.arc(SZ / 2, SZ / 2, SZ / 2 - 6, 0, Math.PI * 2); cx.stroke();
  }
  function resetCrop() { crop.img = null; $("avCropWrap").hidden = true; $("avDrop").hidden = false; }
  function startCrop(img) {
    crop.img = img; crop.min = Math.max(SZ / img.width, SZ / img.height); crop.s = crop.min; zoom.value = 100;
    crop.x = (SZ - img.width * crop.s) / 2; crop.y = (SZ - img.height * crop.s) / 2;
    $("avCropWrap").hidden = false; $("avDrop").hidden = true; avErr(""); paintCrop();
  }
  // อ่านรูปโดยไม่สร้างลิงก์ blob: (นโยบาย CSP ของเซิร์ฟเวอร์อนุญาตเฉพาะ 'self' และ data:) — ใช้ createImageBitmap ถ้ามี ไม่งั้นอ่านเป็น data URL
  async function loadFile(f) {
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return avErr("รองรับเฉพาะไฟล์ PNG, JPG หรือ WebP");
    if (f.size > 15 * 1024 * 1024) return avErr("ไฟล์ใหญ่เกิน 15 MB");
    try {
      const img = window.createImageBitmap ? await createImageBitmap(f) : await new Promise((ok, no) => {
        const r = new FileReader();
        r.onload = () => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = r.result; };
        r.onerror = no; r.readAsDataURL(f);
      });
      if (!img.width || !img.height) throw new Error("empty");
      startCrop(img);
    } catch (e) { avErr("เปิดรูปนี้ไม่ได้ ลองไฟล์อื่น"); }
  }
  $("avFile").addEventListener("change", e => { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) loadFile(f); });
  const drop = $("avDrop");
  ["dragenter", "dragover"].forEach(n => drop.addEventListener(n, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(n => drop.addEventListener(n, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) loadFile(f); });
  zoom.addEventListener("input", () => {
    if (!crop.img) return;
    const ns = crop.min * zoom.value / 100, ix = (SZ / 2 - crop.x) / crop.s, iy = (SZ / 2 - crop.y) / crop.s;
    crop.s = ns; crop.x = SZ / 2 - ix * ns; crop.y = SZ / 2 - iy * ns; clamp(); paintCrop();
  });
  cv.addEventListener("pointerdown", e => { if (!crop.img) return; cv.setPointerCapture(e.pointerId); crop.drag = { x: e.clientX, y: e.clientY, cx: crop.x, cy: crop.y }; cv.classList.add("grab"); });
  cv.addEventListener("pointermove", e => {
    if (!crop.drag) return;
    const k = SZ / cv.getBoundingClientRect().width;
    crop.x = crop.drag.cx + (e.clientX - crop.drag.x) * k; crop.y = crop.drag.cy + (e.clientY - crop.drag.y) * k; clamp(); paintCrop();
  });
  ["pointerup", "pointercancel"].forEach(n => cv.addEventListener(n, () => { crop.drag = null; cv.classList.remove("grab"); }));
  $("avCropCancel").addEventListener("click", resetCrop);
  $("avCropApply").addEventListener("click", () => {
    if (!crop.img) return;
    const out = document.createElement("canvas"); out.width = out.height = 256;
    const o = out.getContext("2d"), k = 256 / SZ;
    o.fillStyle = "#fff"; o.fillRect(0, 0, 256, 256);
    o.drawImage(crop.img, crop.x * k, crop.y * k, crop.img.width * crop.s * k, crop.img.height * crop.s * k);
    draft = { photo: out.toDataURL("image/jpeg", 0.88) };
    resetCrop(); avErr(""); syncAvatar();
  });

  $("avSave").addEventListener("click", async () => {
    if (!draft) return;
    avErr(""); $("avSave").disabled = true;
    try {
      user = (await api("POST", "/api/auth/avatar", draft)).user;
      draft = null; paint(); syncAvatar(); toast("บันทึกรูปโปรไฟล์แล้ว");
    } catch (err) { avErr(err.message); $("avSave").disabled = false; }
  });
  $("avClear").addEventListener("click", async () => {
    avErr("");
    try { user = (await api("POST", "/api/auth/avatar", { clear: true })).user; draft = null; paint(); syncAvatar(); toast("ลบรูปโปรไฟล์แล้ว"); }
    catch (err) { avErr(err.message); }
  });
  setTab("presets"); syncAvatar();

  /* ---------------- ชื่อที่แสดง / รหัสผ่าน ---------------- */
  $("nameForm").addEventListener("submit", async e => {
    e.preventDefault();
    $("nameMsg").className = "err"; $("nameMsg").textContent = "";
    try { user = (await api("POST", "/api/auth/profile", { displayName: $("displayName").value })).user; paint(); syncAvatar(); toast("บันทึกชื่อแล้ว"); }
    catch (err) { $("nameMsg").textContent = err.message; }
  });

  $("pwForm").addEventListener("submit", async e => {
    e.preventDefault();
    const msg = $("pwMsg"); msg.className = "err"; msg.textContent = "";
    if ($("pwNext").value !== $("pwNext2").value) { msg.textContent = "รหัสผ่านใหม่สองช่องไม่ตรงกัน"; return; }
    try {
      user = (await api("POST", "/api/auth/password", { current: $("pwCurrent").value, next: $("pwNext").value })).user;
      const wasTemp = mustChangeBefore; mustChangeBefore = !!user.mustChange;
      e.target.reset(); paint(); toast("เปลี่ยนรหัสผ่านแล้ว");
      // มาจากระบบอื่น/หน้าเดิมเพราะติดรหัสชั่วคราว → เปลี่ยนเสร็จพากลับไปต่อเลย
      if (wasTemp && !user.mustChange) setTimeout(() => location.replace(litUrl(nextUrl() || "/portal.html")), 800);
    } catch (err) { msg.textContent = err.message; }
  });
})();
