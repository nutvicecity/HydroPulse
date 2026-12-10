/**
 * TKT Water Smart System - หน้าแอดมิน (web/admin.html)
 * ภาพรวม · จัดการผู้ใช้งาน · ทะเบียนผู้ใช้น้ำ (อ่านอย่างเดียว) · บันทึกกิจกรรม
 * เซิร์ฟเวอร์ตรวจสิทธิ์ผู้ดูแลทุกคำขอ (tools/auth.mjs) — ไฟล์นี้เป็นแค่ส่วนแสดงผล
 */
(() => {
  const PAGE_SIZE = 50;
  const ACTIONS = {
    setup: "สร้างบัญชีผู้ดูแลแรก", login: "เข้าสู่ระบบ", login_failed: "เข้าสู่ระบบไม่สำเร็จ", logout: "ออกจากระบบ",
    password_change: "เปลี่ยนรหัสผ่านตัวเอง", user_create: "เพิ่มผู้ใช้", user_update: "แก้ไขผู้ใช้",
    user_password_reset: "ตั้งรหัสผ่านใหม่ให้ผู้ใช้", user_delete: "ลบผู้ใช้", doc_update: "แก้ไขข้อมูล",
    login_app: "เข้าสู่ระบบจากแอปมือถือ", customers_export: "ดาวน์โหลดทะเบียนผู้ใช้น้ำ (แอปเจ้าหน้าที่)",
    code_create: "สร้างรหัสผูกบัญชี/สิทธิ์", code_redeem: "ผู้ใช้ใส่รหัสผูกบัญชี", code_redeem_failed: "ใส่รหัสผูกบัญชีผิด", register: "สมัครบัญชีใหม่", claim_create: "สร้างรหัสเชื่อมแอปผู้ใช้น้ำ (ระบบเก่า)", claim_used: "ผู้ใช้น้ำเชื่อมแอปสำเร็จ", claim_failed: "เชื่อมแอปไม่สำเร็จ",
    bank_unmatched: "ธนาคารแจ้งยอดโอนที่ตัดยอดไม่ได้", bank_duplicate_pay: "ผู้ใช้น้ำโอนซ้ำ (บิลชำระแล้ว)", bank_unmatched_resolve: "ตรวจรายการยอดโอนไม่ตรง", bank_unmatched_issue: "ออกใบเสร็จจากยอดโอนไม่ตรง",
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

  let users = [], roles = {}, me = null;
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
    if (tab.id === "tab-unmatched") loadUnmatched();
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
      stat("บัญชีรับเงิน", accountText || "ยังไม่ได้ตั้งค่า", accountText ? "" : "ตั้งที่ Admin Dashboard → รับชำระค่าน้ำ", true)
    ].join("");

    const byVillage = new Map();
    customers.forEach(c => { const v = String(c.villageNo || "ไม่ระบุ"); byVillage.set(v, (byVillage.get(v) || 0) + 1); });
    $("villageRows").innerHTML = [...byVillage].sort((a, b) => (Number(a[0]) || 999) - (Number(b[0]) || 999))
      .map(([v, n]) => `<tr><td>${v === "ไม่ระบุ" ? "ไม่ระบุ" : `หมู่ ${esc(v)}`}</td><td class="r">${num(n)}</td></tr>`).join("")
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
      renderUsers();
    } catch (e) {
      usersMsg(e.message, "error");
    }
  }

  // รับเงินในแอปจดมิเตอร์: ตามบทบาท (เจ้าหน้าที่จัดเก็บ/ผู้ดูแล) หรือเปิด/ปิดรายคน
  function payCell(u) {
    if (u.role === "admin") return `<span class="badge badge-success">รับได้เสมอ</span>`;
    if (u.role === "user") return `<span class="adm-muted">—</span>`;
    const v = u.payOverride === true ? "on" : u.payOverride === false ? "off" : "auto";
    const opt = (k, t) => `<option value="${k}"${k === v ? " selected" : ""}>${t}</option>`;
    return `<select data-act="pay" aria-label="สิทธิ์รับเงินของ ${esc(u.displayName)}">${opt("auto", "ตามบทบาท")}${opt("on", "อนุญาต")}${opt("off", "ไม่อนุญาต")}</select>
      <small>${u.canPay ? "ตอนนี้: รับเงินได้" : "ตอนนี้: รับเงินไม่ได้"}</small>`;
  }

  function renderUsers() {
    $("userRows").innerHTML = users.map(u => {
      const mine = u.id === me.id;
      const options = Object.entries(roles).map(([k, label]) => `<option value="${k}"${k === u.role ? " selected" : ""}>${esc(label)}</option>`).join("");
      return `<tr data-id="${esc(u.id)}">
        <td><b>${esc(u.displayName)}</b>${mine ? `<span class="adm-you">คุณ</span>` : ""}<small>${esc(u.username)}</small></td>
        <td><select data-act="role" aria-label="สิทธิ์ของ ${esc(u.displayName)}"${mine ? " disabled" : ""}>${options}</select></td>
        <td>${payCell(u)}</td>
        <td><span class="badge ${u.active ? "badge-success" : "badge-danger"}">${u.active ? "ใช้งานได้" : "ปิดใช้งาน"}</span>${u.mustChange ? `<small>รอเปลี่ยนรหัสผ่าน</small>` : ""}</td>
        <td class="nowrap">${esc(when(u.lastLoginAt))}</td>
        <td class="r"><span class="adm-actions">
          <button type="button" class="adm-btn" data-act="reset">ตั้งรหัสใหม่</button>
          <button type="button" class="adm-btn" data-act="toggle"${mine ? " disabled" : ""}>${u.active ? "ปิดใช้งาน" : "เปิดใช้งาน"}</button>
          <button type="button" class="adm-btn is-danger" data-act="delete"${mine ? " disabled" : ""}>ลบ</button>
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
    if (e.target.dataset.act === "pay") {
      const user = users.find(x => x.id === e.target.closest("tr").dataset.id);
      if (!user) return;
      const v = e.target.value;
      return patchUser(user, { canPay: v === "on" ? true : v === "off" ? false : null }, `ตั้งสิทธิ์รับเงินของ ${user.displayName} แล้ว`);
    }
    if (e.target.dataset.act !== "role") return;
    const user = rowUser(e.target);
    patchUser(user, { role: e.target.value }, `เปลี่ยนสิทธิ์ของ ${user.displayName} แล้ว`);
  });
  $("userRows").addEventListener("click", e => {
    const btn = e.target.closest("button[data-act]");
    if (!btn) return;
    const user = rowUser(btn);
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
      displayName: form.displayName.value, username: form.username.value, role: form.role.value, password: form.password.value
    });
    usersMsg(`เพิ่ม ${out.user.displayName} แล้ว แจ้งชื่อผู้ใช้ "${out.user.username}" และรหัสชั่วคราวให้เจ้าตัว`, "ok");
  });
  $("addUserBtn").addEventListener("click", () => {
    userDlg.form.reset();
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
      (!village || String(c.villageNo) === village) &&
      (!q || c.memberCode.toLowerCase().includes(q) || c.fullName.toLowerCase().includes(q) || (c.meterNo || "").toLowerCase().includes(q)));
    customerPage = 0;
    renderCustomers();
  }

  function renderCustomers() {
    const start = customerPage * PAGE_SIZE;
    const page = customerList.slice(start, start + PAGE_SIZE);
    $("customerRows").innerHTML = page.map(c => {
      const address = [c.houseNo, c.villageNo ? `ม.${c.villageNo}` : "", c.route].filter(Boolean).join(" ");
      return `<tr><td class="nowrap">${esc(c.memberCode)}</td><td>${esc(c.fullName)}</td><td>${esc(address || "–")}</td>
        <td class="nowrap">${esc(c.meterNo || "–")}</td><td>${esc(c.userType || "–")}</td><td class="nowrap">${esc(c.status || "–")}</td>
        <td class="r"><button type="button" class="adm-btn" data-claim="${esc(c.memberCode)}">สร้างรหัสผูกบัญชี</button></td></tr>`;
    }).join("") || `<tr><td colspan="7" class="adm-empty">ไม่พบผู้ใช้น้ำที่ตรงกับเงื่อนไข</td></tr>`;
    $("customerCount").textContent = customerList.length
      ? `แสดง ${num(start + 1)}–${num(start + page.length)} จาก ${num(customerList.length)} ราย`
      : "ไม่พบรายการ";
    $("prevPage").disabled = customerPage === 0;
    $("nextPage").disabled = start + PAGE_SIZE >= customerList.length;
  }

  [...new Set(customers.map(c => c.villageNo).filter(Boolean))].sort((a, b) => Number(a) - Number(b)).forEach(v => {
    const o = document.createElement("option");
    o.value = String(v);
    o.textContent = `หมู่ ${v}`;
    $("villageFilter").appendChild(o);
  });
  const src = window.TKTCustomers;
  if (src?.importedAt) $("customerSource").textContent = `นำเข้าจาก ${src.source?.system || "ไฟล์ทะเบียน"} เมื่อ ${when(src.importedAt)}`;
  let searchTimer;
  $("customerSearch").addEventListener("input", () => { clearTimeout(searchTimer); searchTimer = setTimeout(filterCustomers, 150); });
  $("villageFilter").addEventListener("change", filterCustomers);
  $("customerRows").addEventListener("click", e => {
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
    if (a.action === "user_update" && a.changes) {
      const parts = [];
      if (a.changes.role) parts.push(`สิทธิ์เป็น ${roles[a.changes.role] || a.changes.role}`);
      if (a.changes.canPay !== undefined) parts.push(a.changes.canPay === true ? "อนุญาตรับเงิน" : a.changes.canPay === false ? "ไม่อนุญาตรับเงิน" : "สิทธิ์รับเงินตามบทบาท");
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
  // ยอดโอนไม่ตรง (ธนาคารแจ้งผ่าน /api/payments/notify แต่ตัดยอดอัตโนมัติไม่ได้)
  // ---------------------------------------------------------------------------
  const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const refOf = c => String(c).toUpperCase().replace(/[^0-9A-Z]/g, "");
  const KIND = { mismatch: "ยอดไม่ตรง", no_member: "ไม่พบผู้ใช้น้ำ", no_bill: "ยังไม่จดมิเตอร์", duplicate: "โอนซ้ำ (ชำระแล้ว)", other: "อื่น ๆ" };
  const periodText = r2 => /^\d{6}$/.test(r2) ? `${MONTHS[+r2.slice(4) - 1] || r2.slice(4)} ${r2.slice(0, 4)}` : (r2 || "–");
  let unmatched = [];
  function paintUnmatchedCount() {
    const n = unmatched.filter(x => x.status !== "done").length, b = $("unmatchedCount");
    b.hidden = !n; b.textContent = n;
  }
  const canIssue = x => (x.kind === "mismatch" || (!x.kind || x.kind === "other")) && x.ref2 && customers.some(c => refOf(c.memberCode) === x.ref1);
  function renderUnmatched() {
    const all = $("unmatchedAll").checked, list = unmatched.filter(x => all || x.status !== "done");
    $("unmatchedRows").innerHTML = list.map(x => {
      const c = customers.find(c => refOf(c.memberCode) === x.ref1);
      const done = x.status === "done";
      return `<tr data-txn="${esc(x.txnId)}">
        <td class="nowrap">${esc(when(x.at))}</td>
        <td>${c ? `<b>${esc(c.fullName || c.memberCode)}</b><small>${esc(c.memberCode)}${c.houseNo ? " · " + esc(c.houseNo) : ""}</small>` : `<span class="is-bad">${esc(x.ref1 || "–")}</span><small>ไม่อยู่ในทะเบียน</small>`}</td>
        <td class="nowrap">${esc(periodText(x.ref2))}</td>
        <td class="r nowrap"><b>฿${Number(x.amount).toLocaleString("th-TH", { minimumFractionDigits: 2 })}</b></td>
        <td><span class="badge ${x.kind === "duplicate" ? "badge-info" : "badge-warning"}">${esc(KIND[x.kind] || KIND.other)}</span><small>${esc(x.reason)}</small></td>
        <td class="nowrap"><small>${esc(x.txnId)}</small></td>
        <td class="r">${done
          ? `<span class="badge badge-success">ตรวจแล้ว</span><small>${esc(x.note || "")} · ${esc(x.doneBy || "")} ${esc(when(x.doneAt))}</small><button type="button" class="adm-btn" data-act="reopen">เปิดใหม่</button>`
          : `${canIssue(x) ? `<button type="button" class="adm-btn is-primary" data-act="issue">ออกใบเสร็จ</button> ` : ""}<button type="button" class="adm-btn" data-act="done">ตรวจแล้ว</button>`}</td></tr>`;
    }).join("") || `<tr><td colspan="7" class="adm-empty">ไม่มีรายการค้างตรวจ</td></tr>`;
    paintUnmatchedCount();
  }
  async function loadUnmatched() {
    try { unmatched = (await api("/api/collect")).unmatched || []; renderUnmatched(); }
    catch (e) { $("unmatchedRows").innerHTML = `<tr><td colspan="7" class="adm-empty">${esc(e.message)}</td></tr>`; }
  }
  $("reloadUnmatched").addEventListener("click", loadUnmatched);
  $("unmatchedAll").addEventListener("change", renderUnmatched);
  $("unmatchedRows").addEventListener("click", async e => {
    const btn = e.target.closest("button[data-act]"); if (!btn) return;
    const txnId = btn.closest("tr").dataset.txn;
    let note = "";
    if (btn.dataset.act === "issue") {
      const x = unmatched.find(u => u.txnId === txnId);
      if (!window.confirm(`ออกใบเสร็จ "โอน" ตามยอดบิลในระบบ ให้บ้านนี้ (ธนาคารแจ้งโอน ฿${Number(x.amount).toLocaleString("th-TH", { minimumFractionDigits: 2 })})\n\nส่วนต่างระหว่างยอดบิลกับยอดที่โอนจริงต้องตามคืน/เรียกเก็บเอง — ดำเนินการต่อ?`)) return;
      try { const out = await send("/api/collect/unmatched/issue", "POST", { txnId }); $("unmatchedMsg").dataset.kind = "ok"; $("unmatchedMsg").textContent = `ออกใบเสร็จ ${out.receipt.no} แล้ว`; await loadUnmatched(); }
      catch (err) { $("unmatchedMsg").dataset.kind = "error"; $("unmatchedMsg").textContent = err.message; }
      return;
    }
    if (btn.dataset.act === "done") {
      note = (window.prompt("ดำเนินการอะไรไป? (เช่น คืนเงินแล้ว / ออกใบเสร็จมือเลขที่ …)") || "").trim();
      if (!note) return;
    }
    try {
      await send("/api/collect/unmatched/resolve", "POST", { txnId, action: btn.dataset.act, note });
      await loadUnmatched();
    } catch (err) { $("unmatchedMsg").textContent = err.message; $("unmatchedMsg").dataset.kind = "error"; }
  });

  // ---------------------------------------------------------------------------
  TKTAuth.ready(user => {
    me = user;
    const initial = tabs.find(t => t.id === `tab-${location.hash.slice(1)}`) || tabs[0];
    selectTab(initial);
    if (initial.id !== "tab-unmatched") api("/api/collect").then(o => { unmatched = o.unmatched || []; paintUnmatchedCount(); }, () => {});   // ตัวเลขค้างตรวจบนแท็บ
  });
})();
