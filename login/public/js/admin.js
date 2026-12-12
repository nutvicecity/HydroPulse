/* หน้าจัดการผู้ใช้ (เฉพาะ admin — เซิร์ฟเวอร์ตรวจสิทธิ์จริงอีกชั้น) */
(async () => {
  const { api, esc, fmtDate, topbar, requireUser, toast, wireEyes } = LIT;
  const $ = id => document.getElementById(id);
  const me = await requireUser();
  const isAdmin = me.role === "admin";   // ผู้อำนวยการจัดการผู้ใช้ได้เหมือนกัน แต่แก้ไข/ลบบัญชีผู้ดูแลระบบไม่ได้ (เซิร์ฟเวอร์ตรวจอีกชั้น)
  if (!isAdmin && me.role !== "director") { location.replace(litUrl("/account.html")); return; }
  topbar(me, "admin");
  wireEyes();

  let roles = {}, users = [];
  const ACTION = {
    setup: "สร้างบัญชีแรก", register: "สมัครสมาชิกเอง", register_limited: "สมัครถี่เกิน (ถูกบล็อก)", login: "เข้าสู่ระบบ", login_app: "เข้าสู่ระบบ (แอป)", login_failed: "ล็อกอินผิด", logout: "ออกจากระบบ",
    password_change: "เปลี่ยนรหัสผ่านเอง", profile_update: "แก้ชื่อที่แสดง", user_create: "เพิ่มผู้ใช้", user_update: "แก้ผู้ใช้",
    user_password_reset: "ตั้งรหัสใหม่ให้ผู้ใช้", user_delete: "ลบผู้ใช้", avatar_update: "เปลี่ยนรูปโปรไฟล์",
    code_create: "เจนรหัสสิทธิ์", code_redeem: "ใช้รหัสสิทธิ์", code_redeem_failed: "ใช้รหัสสิทธิ์ผิด", code_revoke: "ยกเลิกรหัสสิทธิ์", code_entry_toggle: "เปิด/ปิดช่องใส่รหัส"
  };
  let systems = {}, access = { settings: { codeEntry: true }, codes: [] };
  const sysNames = keys => (keys || []).map(k => systems[k] || k);
  const boxes = (id, picked = []) => { $(id).innerHTML = Object.entries(systems).map(([k, v]) => `<label class="chk"><input type="checkbox" value="${esc(k)}"${picked.includes(k) ? " checked" : ""}><span>${esc(v)}</span></label>`).join("") || '<p class="center">ยังไม่มีระบบในรายการ (config/systems.json)</p>'; };
  const checked = id => [...$(id).querySelectorAll("input:checked")].map(i => i.value);

  async function load() {
    const [u, s] = await Promise.all([api("GET", "/api/admin/users"), api("GET", "/api/admin/summary")]);
    roles = u.roles; users = u.users; systems = u.systems || {};
    $("stats").innerHTML = [[s.users.total, "ผู้ใช้ทั้งหมด"], [s.users.active, "บัญชีที่ใช้งานอยู่"], [s.sessions, "เซสชันที่ออนไลน์"]]
      .map(([n, l]) => `<div class="stat"><b>${esc(n)}</b><span>${esc(l)}</span></div>`).join("");
    renderRows();
    if (!$("genSystems").children.length) boxes("genSystems");
    $("addRole").innerHTML = Object.entries(roles).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join("");
    $("addRole").value = roles.user ? "user" : Object.keys(roles).find(k => k !== "admin") || "admin";
    if (!isAdmin) [...$("addRole").options].forEach(o => { if (o.value === "admin") o.remove(); });   // ผู้อำนวยการสร้างผู้ดูแลระบบไม่ได้
  }

  function renderRows() {
    $("rows").innerHTML = users.map(u => { const locked = !isAdmin && u.role === "admin"; return `
      <tr data-id="${esc(u.id)}">
        <td><div class="u">${LITAvatar.html(u, "s")}
          <div>${esc(u.displayName)}${u.id === me.id ? " (คุณ)" : ""}<small>@${esc(u.username)}</small></div></div></td>
        <td><select data-role aria-label="สิทธิ์ของ ${esc(u.username)}"${locked ? " disabled" : ""}>${Object.entries(roles).filter(([k]) => isAdmin || k !== "admin" || u.role === "admin").map(([k, v]) => `<option value="${esc(k)}"${k === u.role ? " selected" : ""}>${esc(v)}</option>`).join("")}</select></td>
        <td><div class="chips">${(u.systems || []).map(k => `<span class="chip">${esc(systems[k] || k)}</span>`).join("") || '<small>ผู้ใช้ทั่วไป</small>'}</div></td>
        <td><span class="pill ${u.active ? "on" : "off"}">${u.active ? "ใช้งาน" : "ปิดใช้งาน"}</span>${u.mustChange ? '<span class="pill must">รอเปลี่ยนรหัส</span>' : ""}</td>
        <td>${esc(fmtDate(u.lastLoginAt))}</td>
        <td><div class="acts">${locked ? "<small>ผู้อำนวยการแก้ไขบัญชีนี้ไม่ได้</small>" : `
          <button class="btn btn-ghost sm" data-act="systems" type="button">กำหนดสิทธิ์ระบบ</button>
          <button class="btn btn-ghost sm" data-act="reset" type="button">ตั้งรหัสใหม่</button>
          ${u.id === me.id ? "" : `<button class="btn btn-ghost sm" data-act="toggle" type="button">${u.active ? "ปิดบัญชี" : "เปิดบัญชี"}</button><button class="btn btn-danger sm" data-act="delete" type="button">ลบ</button>`}`}
        </div></td>
      </tr>`; }).join("") || `<tr><td colspan="6" class="center">ยังไม่มีผู้ใช้</td></tr>`;
  }

  async function loadAudit() {
    const { items } = await api("GET", "/api/admin/audit?limit=100");
    $("auditRows").innerHTML = items.map(i => `
      <tr><td>${esc(fmtDate(i.at))}</td><td>${esc(ACTION[i.action] || i.action)}${i.role ? ` <small>(${esc(roles[i.role] || i.role)})</small>` : ""}</td>
      <td>${esc(i.actor || "—")}</td><td>${esc(i.target || "—")}</td><td class="mono">${esc(i.ip || "—")}</td></tr>`).join("") || `<tr><td colspan="5" class="center">ยังไม่มีกิจกรรม</td></tr>`;
  }

  const refresh = () => Promise.all([load(), loadAudit(), loadCodes()]);
  const byId = id => users.find(u => u.id === id);

  $("rows").addEventListener("change", async e => {
    if (!e.target.matches("[data-role]")) return;
    const u = byId(e.target.closest("tr").dataset.id);
    try { await api("PATCH", `/api/admin/users/${u.id}`, { role: e.target.value }); toast("เปลี่ยนสิทธิ์แล้ว"); }
    catch (err) { toast(err.message); }
    refresh();
  });

  let pwTarget = null, sysTarget = null;
  $("rows").addEventListener("click", async e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const u = byId(b.closest("tr").dataset.id);
    try {
      if (b.dataset.act === "toggle") {
        await api("PATCH", `/api/admin/users/${u.id}`, { active: !u.active }); toast(u.active ? "ปิดบัญชีแล้ว" : "เปิดบัญชีแล้ว");
      } else if (b.dataset.act === "delete") {
        if (!confirm(`ลบผู้ใช้ "${u.username}" ถาวร?\nการลบย้อนกลับไม่ได้`)) return;
        await api("DELETE", `/api/admin/users/${u.id}`); toast("ลบผู้ใช้แล้ว");
      } else if (b.dataset.act === "systems") {
        sysTarget = u; $("sysWho").textContent = `สำหรับ ${u.displayName} (@${u.username})`; boxes("sysBoxes", u.systems || []); $("sysMsg").textContent = ""; $("sysDlg").showModal(); return;
      } else if (b.dataset.act === "reset") {
        pwTarget = u; $("pwWho").textContent = `สำหรับ ${u.displayName} (@${u.username})`; $("pwNew").value = ""; $("pwMsg").textContent = ""; $("pwDlg").showModal(); $("pwNew").focus(); return;
      }
    } catch (err) { toast(err.message); }
    refresh();
  });

  document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => $(b.dataset.close).close()));

  $("addBtn").addEventListener("click", () => { $("addForm").reset(); $("addMsg").textContent = ""; $("addRole").value = roles.user ? "user" : $("addRole").value; $("addDlg").showModal(); $("addName").focus(); });
  $("addForm").addEventListener("submit", async e => {
    e.preventDefault();
    $("addMsg").textContent = ""; $("addSubmit").disabled = true;
    try {
      await api("POST", "/api/admin/users", { displayName: $("addName").value, username: $("addUser").value.trim(), role: $("addRole").value, password: $("addPass").value });
      $("addDlg").close(); toast("เพิ่มผู้ใช้แล้ว"); refresh();
    } catch (err) { $("addMsg").textContent = err.message; }
    finally { $("addSubmit").disabled = false; }
  });

  $("pwForm").addEventListener("submit", async e => {
    e.preventDefault();
    $("pwMsg").textContent = ""; $("pwSubmit").disabled = true;
    try { await api("POST", `/api/admin/users/${pwTarget.id}/password`, { password: $("pwNew").value }); $("pwDlg").close(); toast("ตั้งรหัสผ่านใหม่แล้ว"); refresh(); }
    catch (err) { $("pwMsg").textContent = err.message; }
    finally { $("pwSubmit").disabled = false; }
  });

  $("sysForm").addEventListener("submit", async e => {
    e.preventDefault();
    $("sysMsg").textContent = ""; $("sysSubmit").disabled = true;
    try { await api("PATCH", `/api/admin/users/${sysTarget.id}`, { systems: checked("sysBoxes") }); $("sysDlg").close(); toast("บันทึกสิทธิ์แล้ว"); refresh(); }
    catch (err) { $("sysMsg").textContent = err.message; }
    finally { $("sysSubmit").disabled = false; }
  });

  /* ---------------- รหัสสิทธิ์ ---------------- */
  const STATUS = { active: ["on", "ใช้ได้"], used: ["must", "ใช้แล้ว"], revoked: ["off", "ยกเลิกแล้ว"], expired: ["off", "หมดอายุ"] };
  async function loadCodes() {
    access = await api("GET", "/api/admin/access");
    $("entryBtn").textContent = access.settings.codeEntry ? "ช่องใส่รหัส: เปิดอยู่ (กดเพื่อปิด)" : "ช่องใส่รหัส: ปิดอยู่ (กดเพื่อเปิด)";
    $("entryBtn").setAttribute("aria-pressed", String(access.settings.codeEntry));
    $("codeRows").innerHTML = access.codes.map(c => {
      const [cls, label] = STATUS[c.status] || ["off", c.status];
      return `<tr data-id="${esc(c.id)}"><td>${esc(c.label)}<small>โดย ${esc(c.createdBy)}</small></td>
        <td><div class="chips">${sysNames(c.systems).map(n => `<span class="chip">${esc(n)}</span>`).join("")}</div></td>
        <td><span class="pill ${cls}">${label}</span>${c.usedBy ? `<small>โดย @${esc(c.usedBy)}</small>` : ""}</td>
        <td>${esc(fmtDate(c.createdAt))}</td><td>${c.expiresAt ? esc(fmtDate(c.expiresAt)) : "ไม่หมดอายุ"}</td>
        <td>${c.status === "active" ? '<button class="btn btn-danger sm" data-revoke type="button">ยกเลิกรหัส</button>' : "—"}</td></tr>`;
    }).join("") || `<tr><td colspan="6" class="center">ยังไม่เคยเจนรหัส</td></tr>`;
  }
  $("entryBtn").addEventListener("click", async () => {
    const next = !access.settings.codeEntry;
    if (!next && !confirm("ปิดช่องใส่รหัสสิทธิ์?\nผู้ใช้จะใส่รหัสไม่ได้ทั้งตอนสมัครและในหน้าบัญชี (รหัสที่เจนไว้ยังอยู่ เปิดกลับมาใช้ได้)")) return;
    try { await api("PATCH", "/api/admin/access/settings", { codeEntry: next }); toast(next ? "เปิดช่องใส่รหัสแล้ว" : "ปิดช่องใส่รหัสแล้ว"); } catch (err) { toast(err.message); }
    refresh();
  });
  $("codeGen").addEventListener("submit", async e => {
    e.preventDefault();
    $("genMsg").textContent = ""; $("genBtn").disabled = true;
    try {
      const out = await api("POST", "/api/admin/access/codes", { label: $("genLabel").value, systems: checked("genSystems"), expiresDays: Number($("genDays").value) });
      $("codeVal").textContent = out.code; $("codeBox").hidden = false; $("genLabel").value = "";
      toast("เจนรหัสแล้ว"); refresh();
    } catch (err) { $("genMsg").textContent = err.message; }
    finally { $("genBtn").disabled = false; }
  });
  $("codeCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("codeVal").textContent); toast("คัดลอกรหัสแล้ว"); }
    catch (e) { const r = document.createRange(); r.selectNodeContents($("codeVal")); getSelection().removeAllRanges(); getSelection().addRange(r); toast("เลือกรหัสแล้ว กด Ctrl+C เพื่อคัดลอก"); }
  });
  $("codeRows").addEventListener("click", async e => {
    const b = e.target.closest("[data-revoke]"); if (!b) return;
    if (!confirm("ยกเลิกรหัสนี้? ผู้ที่ยังไม่ได้ใช้จะใช้ไม่ได้อีก")) return;
    try { await api("DELETE", `/api/admin/access/codes/${b.closest("tr").dataset.id}`); toast("ยกเลิกรหัสแล้ว"); } catch (err) { toast(err.message); }
    refresh();
  });

  $("auditBtn").addEventListener("click", loadAudit);
  await refresh();
})();
