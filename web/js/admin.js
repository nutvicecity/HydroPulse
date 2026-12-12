/**
 * HydroPulse - หน้าแอดมิน (web/admin.html)
 * ภาพรวม · จัดการผู้ใช้งาน · ทะเบียนผู้ใช้น้ำ (อ่านอย่างเดียว) · บันทึกกิจกรรม
 * เซิร์ฟเวอร์ตรวจสิทธิ์ผู้ดูแลทุกคำขอ (tools/auth.mjs) — ไฟล์นี้เป็นแค่ส่วนแสดงผล
 */
(() => {
  const PAGE_SIZE = 50;
  const ACTIONS = {
    setup: "สร้างบัญชีผู้ดูแลแรก", login: "เข้าสู่ระบบ", login_failed: "เข้าสู่ระบบไม่สำเร็จ", logout: "ออกจากระบบ",
    password_change: "เปลี่ยนรหัสผ่านตัวเอง", user_create: "เพิ่มผู้ใช้", user_update: "แก้ไขผู้ใช้",
    user_password_reset: "ตั้งรหัสผ่านใหม่ให้ผู้ใช้", user_delete: "ลบผู้ใช้", doc_update: "แก้ไขข้อมูล",
    login_app: "เข้าสู่ระบบจากแอปมือถือ", customers_export: "ดาวน์โหลดทะเบียนผู้ใช้น้ำ (แอปเจ้าหน้าที่)", registry_export: "พิมพ์/ส่งออกรายชื่อผู้ใช้น้ำ",
    code_create: "สร้างรหัสผูกบัญชี/สิทธิ์", code_redeem: "ผู้ใช้ใส่รหัสผูกบัญชี", code_redeem_failed: "ใส่รหัสผูกบัญชีผิด", register: "สมัครบัญชีใหม่", register_pending: "ส่งคำขอสมัคร (รออนุมัติ)", claim_create: "สร้างรหัสเชื่อมแอปผู้ใช้น้ำ (ระบบเก่า)", claim_used: "ผู้ใช้น้ำเชื่อมแอปสำเร็จ", claim_failed: "เชื่อมแอปไม่สำเร็จ",
    receipt_issue: "ออกใบเสร็จรับเงิน", receipt_cancel: "ยกเลิกใบเสร็จ", remit_create: "สร้างใบนำส่งเงิน", remit_cancel: "ยกเลิกใบนำส่งเงิน",
    collect_settings: "แก้ตั้งค่างานจัดเก็บ", collect_export: "ส่งออก CSV งานจัดเก็บ", google_sheet_settings: "ตั้งค่าสำรองขึ้น Google Sheet"
  };
  const BAD_ACTIONS = ["login_failed", "claim_failed", "code_redeem_failed"];
  const DOC_NAMES = { "payment-settings": "บัญชีรับเงิน", "payments": "บันทึกรับชำระ" };

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = n => Number(n).toLocaleString("th-TH");
  const when = iso => iso ? new Date(iso).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "–";
  const customers = window.TKTCustomers?.items || [];

  let users = [], roles = {}, systems = {}, me = null;
  // แอปที่ติ๊กให้อัตโนมัติตามตำแหน่ง (ผู้ดูแลแก้รายคนได้)
  const DEFAULT_APPS = { admin: null, executive: ["tkt-water", "tkt-collect"], director: ["tkt-water", "tkt-collect"], head: ["tkt-collect", "tkt-meter"], collector: ["tkt-collect", "tkt-meter"], user: [] };
  const defaultApps = role => (DEFAULT_APPS[role] === null ? Object.keys(systems) : (DEFAULT_APPS[role] || []).filter(k => Object.hasOwn(systems, k)));
  const appChips = (picked, attrs = "") => Object.entries(systems).map(([k, label]) => `<label class="adm-chip"><input type="checkbox" data-key="${esc(k)}"${picked.includes(k) ? " checked" : ""}${attrs}> ${esc(label)}</label>`).join("");
  let customerPage = 0, customerList = customers;

  async function api(path, options = {}) {
    const res = await fetch(path, {
      cache: "no-store", ...options,
      headers: options.body ? { "Content-Type": "application/json" } : undefined
    });
    const out = await res.json().catch(() => ({ ok: false }));
    if (!out.ok) throw new Error(out.error || "เกิดข้อผิดพลาด ลองใหม่อีกครั้ง");
    return out;
  }
  const send = (path, method, body) => api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

  // ---------------------------------------------------------------------------
  // แท็บ
  // ---------------------------------------------------------------------------
  const tabs = [...document.querySelectorAll('.adm-nav [role="tab"]')];
  function selectTab(tab, focus) {
    tabs.forEach(t => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focus) tab.focus();
    if (tab.id === "tab-audit") loadAudit();
    if (tab.id === "tab-users") loadUsers();
    if (tab.id === "tab-overview") loadOverview();
    try { history.replaceState(null, "", `#${tab.id.slice(4)}`); } catch (e) { /* ไม่สำคัญ */ }
  }
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => selectTab(t));
    t.addEventListener("keydown", e => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      selectTab(tabs[(i + step + tabs.length) % tabs.length], true);
    });
  });

  // ---------------------------------------------------------------------------
  // ภาพรวม
  // ---------------------------------------------------------------------------
  function metersBetween(a, b) {
    const rad = d => d * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  const pipeKm = lines => lines.reduce((sum, l) => sum + l.points.slice(1).reduce((m, p, i) => m + metersBetween(l.points[i], p), 0), 0) / 1000;

  function maskAccount(s) {
    if (!s) return null;
    if (s.mode === "biller") return s.billerId ? `Biller ID …${String(s.billerId).slice(-4)}` : null;
    const d = String(s.promptpayId || "").replace(/\D/g, "");
    return d ? `PromptPay ทดสอบ …${d.slice(-4)}` : null;
  }

  const stat = (label, value, note = "", small = false) =>
    `<div class="adm-stat"><span>${esc(label)}</span><b class="${small ? "is-small" : ""}">${esc(value)}</b>${note ? `<small>${esc(note)}</small>` : ""}</div>`;

  async function loadOverview() {
    const settled = await Promise.allSettled([
      api("/api/admin/summary"), api("/api/pipe-lines"), api("/api/doc/payments"), api("/api/doc/payment-settings"), api("/api/admin/audit?limit=8")
    ]);
    const [summary, pipes, payments, account, audit] = settled.map(r => r.status === "fulfilled" ? r.value : null);

    $("lanNotice").hidden = !summary?.server?.lan;
    const entries = Object.values(payments?.data || {});
    const count = s => entries.filter(e => e.status === s).length;
    const accountText = maskAccount(account?.data);
    $("statGrid").innerHTML = [
      stat("ผู้ใช้งานระบบ", summary ? `${num(summary.users.active)} / ${num(summary.users.total)}` : "–", "ใช้งานได้ / ทั้งหมด"),
      stat("ผู้ใช้น้ำในทะเบียน", num(customers.length), "ราย"),
      stat("เส้นท่อที่บันทึก", pipes ? `${pipeKm(pipes.lines).toFixed(2)} กม.` : "–", pipes ? `${num(pipes.lines.length)} เส้น` : ""),
      stat("รอตรวจรับชำระ", payments ? num(count("notified")) : "–", payments ? `ยืนยันแล้ว ${num(count("paid"))} รายการ` : ""),
      stat("บัญชีรับเงิน", accountText || "ยังไม่ได้ตั้งค่า", "", true)
    ].join("");

    const byVillage = new Map();
    customers.forEach(c => { const v = TKTVillages.keyOf(c) || "ไม่ระบุ"; byVillage.set(v, (byVillage.get(v) || 0) + 1); });
    $("villageRows").innerHTML = [...byVillage].sort((a, b) => (a[0] === "ไม่ระบุ") - (b[0] === "ไม่ระบุ") || TKTVillages.sortKeys(a[0], b[0]))
      .map(([v, n]) => `<tr><td>${v === "ไม่ระบุ" ? "ไม่ระบุ" : esc(TKTVillages.label(v))}</td><td class="r">${num(n)}</td></tr>`).join("")
      || `<tr><td colspan="2" class="adm-empty">ยังไม่มีข้อมูลทะเบียน</td></tr>`;

    $("recentActivity").innerHTML = (audit?.items || []).map(a => `<li>
      <span class="${BAD_ACTIONS.includes(a.action) ? "is-bad" : ""}">${esc(actionText(a))}${a.actor || a.target ? ` · ${esc(a.actor || a.target)}` : ""}</span>
      <time>${esc(when(a.at))}</time></li>`).join("") || `<li class="adm-muted">ยังไม่มีกิจกรรม</li>`;
  }
  const actionText = a => ACTIONS[a.action] || a.action;
  $("seeAllAudit").addEventListener("click", () => selectTab($("tab-audit"), true));

  // ---------------------------------------------------------------------------
  // ผู้ใช้งานระบบ
  // ---------------------------------------------------------------------------
  function usersMsg(text, kind) {
    $("usersMsg").textContent = text;
    $("usersMsg").dataset.kind = kind || "";
  }

  async function loadUsers() {
    try {
      const out = await api("/api/admin/users");
      users = out.users;
      roles = out.roles;
      systems = out.systems || {};
      renderUsers();
      const waiting = users.filter(u => u.pending).length;
      if (waiting) usersMsg(`มี ${waiting} คำขอสมัครรออนุมัติ — ตั้งตำแหน่ง/ติ๊กแอปที่ใช้ได้ในแถวนั้น แล้วกด "อนุมัติ" (หรือ "ปฏิเสธ")`, "ok");
    } catch (e) {
      usersMsg(e.message, "error");
    }
  }

  function renderUsers() {
    $("userRows").innerHTML = users.map(u => {
      const mine = u.id === me.id;
      const options = Object.entries(roles).map(([k, label]) => `<option value="${k}"${k === u.role ? " selected" : ""}>${esc(label)}</option>`).join("");
      return `<tr data-id="${esc(u.id)}">
        <td><b>${esc(u.displayName)}</b>${mine ? `<span class="adm-you">คุณ</span>` : ""}<small>${esc(u.username)}</small></td>
        <td><select data-act="role" aria-label="สิทธิ์ของ ${esc(u.displayName)}"${mine ? " disabled" : ""}>${options}</select></td>
        <td class="adm-apps-cell">${u.role === "admin" ? `<small>ทุกแอป</small>` : u.role === "user" ? `<small>แอปผู้ใช้น้ำ</small>` : appChips(Array.isArray(u.systems) ? u.systems : [], mine ? " disabled" : "")}</td>
        <td><span class="badge ${u.pending ? "badge-warning" : u.active ? "badge-success" : "badge-danger"}">${u.pending ? "รออนุมัติ" : u.active ? "ใช้งานได้" : "ปิดใช้งาน"}</span>${u.mustChange ? `<small>รอเปลี่ยนรหัสผ่าน</small>` : ""}</td>
        <td class="nowrap">${esc(when(u.lastLoginAt))}</td>
        <td class="r"><span class="adm-actions">
          <button type="button" class="adm-btn" data-act="reset">ตั้งรหัสใหม่</button>
          ${u.pending ? `<button type="button" class="adm-btn is-primary" data-act="approve">อนุมัติ</button>` : `<button type="button" class="adm-btn" data-act="toggle"${mine ? " disabled" : ""}>${u.active ? "ปิดใช้งาน" : "เปิดใช้งาน"}</button>`}
          <button type="button" class="adm-btn is-danger" data-act="delete"${mine ? " disabled" : ""}>${u.pending ? "ปฏิเสธ" : "ลบ"}</button>
        </span></td>
      </tr>`;
    }).join("") || `<tr><td colspan="6" class="adm-empty">ยังไม่มีผู้ใช้</td></tr>`;
  }

  async function patchUser(user, changes, doneText) {
    try {
      await send(`/api/admin/users/${encodeURIComponent(user.id)}`, "PATCH", changes);
      usersMsg(doneText, "ok");
    } catch (e) {
      usersMsg(e.message, "error");
    }
    await loadUsers();
  }

  const rowUser = el => users.find(u => u.id === el.closest("tr")?.dataset.id);
  $("userRows").addEventListener("change", e => {
    if (e.target.dataset.key) {   // ติ๊กแอปที่ใช้ได้
      const user = rowUser(e.target);
      const keys = [...e.target.closest("td").querySelectorAll("input[data-key]:checked")].map(i => i.dataset.key);
      patchUser(user, { systems: keys }, `ปรับแอปที่ ${user.displayName} ใช้ได้แล้ว`);
      return;
    }
    if (e.target.dataset.act !== "role") return;
    const user = rowUser(e.target);
    patchUser(user, { role: e.target.value }, `เปลี่ยนสิทธิ์ของ ${user.displayName} แล้ว`);
  });
  $("userRows").addEventListener("click", e => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const user = rowUser(btn);
    if (btn.dataset.act === "approve") patchUser(user, { active: true }, `อนุมัติ ${user.displayName} แล้ว — เข้าสู่ระบบได้ (ตรวจตำแหน่งและแอปที่ใช้ได้ในแถวนี้อีกครั้ง)`);
    if (btn.dataset.act === "toggle") patchUser(user, { active: !user.active }, `${user.active ? "ปิด" : "เปิด"}ใช้งาน ${user.displayName} แล้ว`);
    if (btn.dataset.act === "reset") openReset(user);
    if (btn.dataset.act === "delete") openDelete(user);
  });

  // ---------------------------------------------------------------------------
  // กล่องโต้ตอบ
  // ---------------------------------------------------------------------------
  // สุ่มรหัส 12 ตัว ตัดตัวที่อ่านสับสน (0/O, 1/l/I) เพราะต้องบอกต่อด้วยปาก/จดให้
  function randomPassword() {
    const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const limit = 256 - (256 % chars.length);
    let out = "";
    while (out.length < 12) {
      const [b] = crypto.getRandomValues(new Uint8Array(1));
      if (b < limit) out += chars[b % chars.length];
    }
    return out;
  }

  function wireDialog(dlg, onSubmit) {
    const form = dlg.querySelector("form");
    const error = dlg.querySelector(".auth-dialog-error");
    dlg.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => dlg.close()));
    dlg.querySelectorAll("[data-generate]").forEach(b => b.addEventListener("click", () => { form.password.value = randomPassword(); }));
    form.addEventListener("submit", async e => {
      e.preventDefault();
      error.textContent = "";
      const btn = form.querySelector('[type="submit"]');
      btn.disabled = true;
      try {
        await onSubmit(form);
        dlg.close();
        await loadUsers();
      } catch (err) {
        error.textContent = err.message;
      }
      btn.disabled = false;
    });
    return { form, error };
  }

  const userDlg = wireDialog($("userDialog"), async form => {
    const out = await send("/api/admin/users", "POST", {
      displayName: form.displayName.value, username: form.username.value, role: form.role.value, password: form.password.value,
      systems: [...$("userAppsBox").querySelectorAll("input[data-key]:checked")].map(i => i.dataset.key)   // ไม่ติ๊ก = เข้าแอปไม่ได้เลย
    });
    usersMsg(`เพิ่ม ${out.user.displayName} แล้ว แจ้งชื่อผู้ใช้ "${out.user.username}" และรหัสชั่วคราวให้เจ้าตัว`, "ok");
  });
  $("addUserBtn").addEventListener("click", () => {
    userDlg.form.reset();
    // รายการสิทธิ์มาจากเซิร์ฟเวอร์ (ไม่ฝังไว้ในหน้า) — ตรงกับสิทธิ์ที่เซิร์ฟเวอร์รับจริง
    if (Object.keys(roles).length) userDlg.form.role.innerHTML = Object.entries(roles).map(([k, label]) => `<option value="${k}">${esc(label)}</option>`).join("");
    const fillApps = () => { $("userAppsBox").innerHTML = appChips(defaultApps(userDlg.form.role.value)); };
    fillApps();
    userDlg.form.role.onchange = fillApps;
    userDlg.error.textContent = "";
    userDlg.form.password.value = randomPassword();
    $("userDialog").showModal();
  });

  let targetUser = null;
  const resetDlg = wireDialog($("resetDialog"), async form => {
    await send(`/api/admin/users/${encodeURIComponent(targetUser.id)}/password`, "POST", { password: form.password.value });
    usersMsg(`ตั้งรหัสใหม่ให้ ${targetUser.displayName} แล้ว`, "ok");
  });
  function openReset(user) {
    targetUser = user;
    resetDlg.error.textContent = "";
    resetDlg.form.password.value = randomPassword();
    $("resetWho").textContent = `ผู้ใช้: ${user.displayName} (${user.username})`;
    $("resetDialog").showModal();
  }

  const deleteDlg = wireDialog($("deleteDialog"), async () => {
    await send(`/api/admin/users/${encodeURIComponent(targetUser.id)}`, "DELETE");
    usersMsg(`ลบ ${targetUser.displayName} แล้ว`, "ok");
  });
  function openDelete(user) {
    targetUser = user;
    deleteDlg.error.textContent = "";
    $("deleteWho").textContent = `ลบ ${user.displayName} (${user.username}) ออกจากระบบ ผู้ใช้นี้จะเข้าระบบไม่ได้อีก ถ้าแค่พักการใช้งาน ใช้ "ปิดใช้งาน" แทน`;
    $("deleteDialog").showModal();
  }

  // ---------------------------------------------------------------------------
  // ทะเบียนผู้ใช้น้ำ
  // ---------------------------------------------------------------------------
  function filterCustomers() {
    const q = $("customerSearch").value.trim().toLowerCase();
    const village = $("villageFilter").value;
    customerList = customers.filter(c =>
      (!village || TKTVillages.keyOf(c) === village) &&
      (!q || c.memberCode.toLowerCase().includes(q) || c.fullName.toLowerCase().includes(q) || (c.meterNo || "").toLowerCase().includes(q)));
    customerPage = 0;
    renderCustomers();
  }

  function renderCustomers() {
    const start = customerPage * PAGE_SIZE;
    const page = customerList.slice(start, start + PAGE_SIZE);
    $("customerRows").innerHTML = page.map(c => {
      const address = TKTRegistry.addressOf(c);
      return `<tr><td class="nowrap">${esc(c.memberCode)}</td><td>${esc(c.fullName)}</td><td>${esc(address || "–")}</td>
        <td class="nowrap">${esc(c.meterNo || "–")}</td><td>${esc(c.userType || "–")}</td><td class="nowrap">${esc(c.status || "–")}</td>
        <td class="r"><button type="button" class="adm-btn" data-detail="${esc(c.memberCode)}">รายละเอียด</button> <button type="button" class="adm-btn" data-claim="${esc(c.memberCode)}">สร้างรหัสผูกบัญชี</button></td></tr>`;
    }).join("") || `<tr><td colspan="7" class="adm-empty">ไม่พบผู้ใช้น้ำที่ตรงกับเงื่อนไข</td></tr>`;
    $("customerCount").textContent = customerList.length
      ? `แสดง ${num(start + 1)}–${num(start + page.length)} จาก ${num(customerList.length)} ราย`
      : "ไม่พบรายการ";
    $("prevPage").disabled = customerPage === 0;
    $("nextPage").disabled = start + PAGE_SIZE >= customerList.length;
  }

  TKTVillages.keys(customers).forEach(v => {
    const o = document.createElement("option");
    o.value = String(v);
    o.textContent = TKTVillages.label(v);
    $("villageFilter").appendChild(o);
  });
  const src = window.TKTCustomers;
  if (src?.importedAt) $("customerSource").textContent = `นำเข้าจาก ${src.source?.system || "ไฟล์ทะเบียน"} เมื่อ ${when(src.importedAt)}`;
  let searchTimer;
  $("customerSearch").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(filterCustomers, 150); });
  $("villageFilter").addEventListener("change", filterCustomers);
  $("regListBtn").addEventListener("click", () => TKTRegistry.openList({ village: $("villageFilter").value }));
  $("customerRows").addEventListener("click", e => {
    const det = e.target.closest("[data-detail]");
    if (det) { TKTRegistry.openDetail(det.dataset.detail); return; }
    const btn = e.target.closest("[data-claim]");
    const member = btn && customers.find(c => c.memberCode === btn.dataset.claim);
    if (member) openClaim(member);
  });
  $("prevPage").addEventListener("click", () => { customerPage--; renderCustomers(); });
  $("nextPage").addEventListener("click", () => { customerPage++; renderCustomers(); });
  renderCustomers();

  // ---------------------------------------------------------------------------
  // รหัสเชื่อมแอปผู้ใช้น้ำ — ผู้ใช้น้ำเข้าแอปด้วยเลขสมาชิก + รหัสนี้ (ใช้ครั้งเดียว) · ตัวรหัสแสดงครั้งเดียวแล้วถูกล้างออกจากหน้าจอ
  // ---------------------------------------------------------------------------
  const claimDlg = $("claimDialog");
  const claimError = claimDlg.querySelector(".auth-dialog-error");
  let claimTarget = null;

  function openClaim(member) {
    claimTarget = member;
    $("claimWho").textContent = `${String(member.fullName).trim()} · ${member.memberCode}`;
    claimError.textContent = "";
    $("claimConfirm").hidden = false;
    $("claimResult").hidden = true;
    $("claimGo").hidden = false;
    $("claimGo").disabled = false;
    $("claimCopy").hidden = true;
    claimDlg.showModal();
  }

  claimDlg.querySelector("form").addEventListener("submit", async e => {
    e.preventDefault();
    $("claimGo").disabled = true;
    claimError.textContent = "";
    try {
      const out = await send("/api/admin/access/codes", "POST", { memberCode: claimTarget.memberCode, label: String(claimTarget.fullName || claimTarget.memberCode).trim().slice(0, 60), expiresDays: 14 });
      $("claimCode").textContent = out.code;
      $("claimNote").textContent = `ใช้ได้ครั้งเดียว หมดอายุ ${when(out.item.expiresAt)} · รหัสนี้แสดงครั้งเดียว ปิดหน้าต่างแล้วดูอีกไม่ได้ ถ้าทำหายให้สร้างใหม่ — แจ้งให้ผู้ใช้น้ำรายนี้เท่านั้น`;
      $("claimConfirm").hidden = true;
      $("claimResult").hidden = false;
      $("claimGo").hidden = true;
      $("claimCopy").hidden = false;
    } catch (err) {
      claimError.textContent = err.message;
      $("claimGo").disabled = false;
    }
  });
  $("claimCopy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("claimCode").textContent);
      claimError.textContent = "";
      $("claimCopy").textContent = "คัดลอกแล้ว";
    } catch (e) {
      claimError.textContent = "คัดลอกอัตโนมัติไม่ได้ในการเชื่อมต่อนี้ — เลือกข้อความรหัสแล้วคัดลอกเอง";
    }
  });
  claimDlg.querySelector("[data-close]").addEventListener("click", () => claimDlg.close());
  claimDlg.addEventListener("close", () => { $("claimCode").textContent = ""; $("claimCopy").textContent = "คัดลอกรหัส"; });   // ล้างรหัสออกจากหน้าจอทุกทางที่ปิด (รวมปุ่ม Esc)

  // ---------------------------------------------------------------------------
  // บันทึกกิจกรรม
  // ---------------------------------------------------------------------------
  function auditDetail(a) {
    if (a.action === "doc_update") return DOC_NAMES[a.target] || a.target;
    if (a.action === "customers_export") return `${num(a.count)} ราย`;
    if (a.action === "registry_export") return `${a.format === "csv" ? "CSV" : "พิมพ์"} ${num(a.count)} ราย (${a.village === "all" ? "ทุกหมู่" : "หมู่ " + a.village})`;
    if (a.action === "user_update" && a.changes) {
      const parts = [];
      if (a.changes.role) parts.push(`สิทธิ์เป็น ${roles[a.changes.role] || a.changes.role}`);
      if (a.changes.active !== undefined) parts.push(a.changes.active ? "เปิดใช้งาน" : "ปิดใช้งาน");
      if (a.changes.displayName) parts.push(`ชื่อเป็น ${a.changes.displayName}`);
      return `${a.target}: ${parts.join(", ") || "ไม่มีการเปลี่ยนแปลง"}`;
    }
    return a.target || "";
  }

  async function loadAudit() {
    try {
      if (!Object.keys(roles).length) roles = (await api("/api/admin/users")).roles;
      const { items } = await api("/api/admin/audit?limit=300");
      $("auditRows").innerHTML = items.map(a => `<tr>
        <td class="nowrap">${esc(when(a.at))}</td><td>${esc(a.actor || "–")}</td>
        <td class="${BAD_ACTIONS.includes(a.action) ? "is-bad" : ""}">${esc(actionText(a))}</td>
        <td>${esc(auditDetail(a))}</td><td class="nowrap">${esc(String(a.ip || "").replace(/^::ffff:/, ""))}</td></tr>`).join("")
        || `<tr><td colspan="5" class="adm-empty">ยังไม่มีกิจกรรม</td></tr>`;
    } catch (e) {
      $("auditRows").innerHTML = `<tr><td colspan="5" class="adm-empty">${esc(e.message)}</td></tr>`;
    }
  }
  $("reloadAudit").addEventListener("click", loadAudit);

  // ---------------------------------------------------------------------------
  TKTAuth.ready(user => {
    me = user;
    const initial = tabs.find(t => t.id === `tab-${location.hash.slice(1)}`) || tabs[0];
    selectTab(initial);
  });
})();
