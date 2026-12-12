/**
 * TKT Water Smart System - เพิ่ม / แก้ไข / เปลี่ยนมิเตอร์ / ยกเลิกผู้ใช้น้ำ (หน้าจัดเก็บ แท็บรายชื่อผู้ใช้น้ำ)
 * เซิร์ฟเวอร์ตรวจสิทธิ์และข้อมูลทุกคำสั่ง (POST /api/members — tools/members.mjs) · บันทึกสำเร็จแล้วโหลดหน้าใหม่ให้ได้ทะเบียนล่าสุด
 */
window.TKTMembers = (() => {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const VILLAGES = [["ท่าคันโท", [1, 2, 3, 4, 5, 6, 7, 8, 9]], ["นาตาล", [1, 2, 3, 12]]];
  const OP = { add: "เพิ่มรายใหม่", edit: "แก้ไข", meter: "เปลี่ยนมิเตอร์", cancel: "ยกเลิก", restore: "คืนสถานะ" };
  const DONE = "tkt.members.done";

  const field = (label, name, value = "", attrs = "") => `<label class="reg-field">${label}<input name="${name}" value="${esc(value)}" ${attrs} style="font-family:inherit;font-size:.95rem;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px"></label>`;
  const villageSelect = c => `<label class="reg-field">หมู่บ้าน<select name="village" required><option value="">— เลือกหมู่บ้าน —</option>${VILLAGES.map(([t, list]) =>
    list.map(n => `<option value="${t}|${n}"${c && c.tambon === t && Number(c.villageNo) === n ? " selected" : ""}>ม.${n} ${t}</option>`).join("")).join("")}</select></label>`;

  const memberFields = c => `
    ${field("ชื่อ (รวมคำนำหน้า)", "firstName", c ? (c.firstName === "-" ? "" : c.firstName) : "", 'required maxlength="80"')}
    ${field("นามสกุล", "lastName", c && c.lastName, 'maxlength="80"')}
    ${villageSelect(c)}
    ${field("บ้านเลขที่", "houseNo", c && c.houseNo, 'maxlength="30"')}
    ${field("เส้นทาง", "route", c && c.route, 'maxlength="60" placeholder="ว่าง = ตามหมู่"')}
    ${field("เลขมาตร", "meterNo", c && c.meterNo, 'maxlength="30"')}
    ${field("ประเภทผู้ใช้น้ำ", "userType", c ? c.userType : "ทั่วไป", 'maxlength="40"')}
    ${field("ขนาดมิเตอร์ (นิ้ว)", "meterSize", c ? c.meterSize : "1/2", 'maxlength="20"')}
    ${field("ค่ารักษามาตร (บาท/เดือน)", "meterFee", c ? c.meterFee : 5, 'type="number" min="0" max="1000" step="0.5"')}`;

  function values(form) {
    const o = Object.fromEntries(new FormData(form));
    const [tambon, villageNo] = String(o.village || "|").split("|");
    delete o.village;
    if (tambon) Object.assign(o, { tambon, villageNo: Number(villageNo) });
    return o;
  }

  async function send(body, doneText, errorEl, button) {
    button.disabled = true;
    errorEl.textContent = "";
    try {
      const res = await fetch("/api/members", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
      if (!out.ok) throw new Error(out.error || "บันทึกไม่สำเร็จ");
      try { sessionStorage.setItem(DONE, `${doneText} ${out.member.memberCode} ${out.member.fullName}`); } catch (e) { /* ไม่เป็นไร */ }
      location.reload();
    } catch (e) {
      errorEl.textContent = e.message;
      button.disabled = false;
    }
  }

  const errorLine = '<p class="reg-note" data-error role="alert" style="color:#b91c1c;font-weight:600"></p>';

  function formDialog(title, body, okText, onSubmit) {
    const m = TKTRegistry.modal(title, `<form data-form>${body}${errorLine}<button type="submit" hidden></button></form>`,
      `<button type="button" class="reg-btn" data-no>ยกเลิก</button><button type="button" class="reg-btn pri" data-ok>${okText}</button>`);
    const form = m.ov.querySelector("[data-form]"), ok = m.ov.querySelector("[data-ok]");
    ok.addEventListener("click", () => form.requestSubmit());
    m.ov.querySelector("[data-no]").addEventListener("click", m.close);
    form.addEventListener("submit", e => { e.preventDefault(); onSubmit(form, m.ov.querySelector("[data-error]"), ok); });
    form.querySelector("input,select")?.focus();
    return m;
  }

  function openAdd() {
    formDialog("เพิ่มผู้ใช้น้ำรายใหม่",
      memberFields(null) + field("เลขบนหน้าปัดมิเตอร์ตอนติดตั้ง", "prevReading", 0, 'type="number" min="0" step="1"') +
      '<p class="reg-note">ระบบออกเลขสมาชิกให้เอง (รหัสหมู่บ้าน + เลขตั้งแต่ 9001)</p>',
      "บันทึกรายใหม่",
      (form, err, ok) => send({ op: "add", fields: values(form) }, "เพิ่มแล้ว", err, ok));
  }

  function openMeter(c) {
    formDialog(`เปลี่ยนมิเตอร์<small>${esc(c.memberCode)} ${esc(c.fullName)}</small>`,
      `<p class="reg-note">มาตรเดิม ${esc(c.meterNo || "-")} · จดและคิดเงินน้ำของมาตรเดิมให้เรียบร้อยก่อนเปลี่ยน รอบถัดไปจะนับจากเลขของมาตรใหม่</p>` +
      field("เลขมาตรใหม่", "meterNo", "", 'required maxlength="30"') +
      field("เลขบนหน้าปัดมาตรใหม่", "start", 0, 'required type="number" min="0" step="1"') +
      field("หมายเหตุ", "note", "", 'maxlength="200" placeholder="เช่น มาตรเดิมเสีย"'),
      "บันทึกการเปลี่ยน",
      (form, err, ok) => send({ op: "meter", memberCode: c.memberCode, ...Object.fromEntries(new FormData(form)) }, "เปลี่ยนมิเตอร์แล้ว", err, ok));
  }

  function openCancel(c) {
    const owe = window.TKTCollectData ? TKTCollectData.owing(c.memberCode) : { count: 0 };
    formDialog(`ยกเลิกผู้ใช้น้ำ<small>${esc(c.memberCode)} ${esc(c.fullName)}</small>`,
      (owe.count ? `<p class="reg-note" style="border-left:4px solid #dc2626"><b>ยังค้างชำระ ${owe.count} รอบ ฿${Number(owe.total).toLocaleString("th-TH")}</b> — ยกเลิกแล้วยอดค้างยังอยู่และรับชำระได้</p>` : "") +
      '<p class="reg-note">รายนี้จะไม่ขึ้นในรายการจดมิเตอร์ ประวัติและใบเสร็จยังอยู่ และคืนสถานะได้</p>' +
      field("เหตุผล", "reason", "", 'required minlength="3" maxlength="200" placeholder="เช่น ขอเลิกใช้น้ำ / ตัดมาตร"'),
      "ยืนยันยกเลิก",
      (form, err, ok) => send({ op: "cancel", memberCode: c.memberCode, reason: new FormData(form).get("reason") }, "ยกเลิกแล้ว", err, ok));
  }

  function openEdit(code) {
    const c = TKTRegistry.byCode(code);
    if (!c) return;
    const m = formDialog(`แก้ไขข้อมูล<small>${esc(c.memberCode)} ${esc(c.fullName)}</small>`,
      memberFields(c) +
      `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0">${c.cancelled
        ? '<button type="button" class="reg-btn" data-restore>คืนสถานะใช้งาน</button>'
        : '<button type="button" class="reg-btn" data-meter>เปลี่ยนมิเตอร์</button><button type="button" class="reg-btn" data-cancel style="color:#b91c1c">ยกเลิกผู้ใช้น้ำ</button>'}</div><div data-history></div>`,
      "บันทึกการแก้ไข",
      (form, err, ok) => {
        const before = { firstName: c.firstName === "-" ? "" : c.firstName, lastName: c.lastName, houseNo: c.houseNo, route: c.route, meterNo: c.meterNo, userType: c.userType, meterSize: c.meterSize, meterFee: c.meterFee, tambon: c.tambon, villageNo: c.villageNo };
        const changed = Object.fromEntries(Object.entries(values(form)).filter(([k, v]) => String(v) !== String(before[k] ?? "")));
        if (!Object.keys(changed).length) { err.textContent = "ยังไม่ได้แก้อะไร"; return; }
        send({ op: "edit", memberCode: code, fields: changed }, "บันทึกแล้ว", err, ok);
      });
    const on = (sel, fn) => m.ov.querySelector(sel)?.addEventListener("click", e => fn(e.currentTarget));
    on("[data-meter]", () => { m.close(); openMeter(c); });
    on("[data-cancel]", () => { m.close(); openCancel(c); });
    on("[data-restore]", b => send({ op: "restore", memberCode: code }, "คืนสถานะแล้ว", m.ov.querySelector("[data-error]"), b));
    history(code, m.ov.querySelector("[data-history]"));
  }

  async function history(code, el) {
    try {
      const out = await (await fetch("/api/members/history?code=" + encodeURIComponent(code), { cache: "no-store" })).json();
      if (!out.ok || !out.history.length) return;
      el.innerHTML = '<div class="reg-sec">ประวัติการเปลี่ยนแปลง</div><table class="reg-tbl"><tbody>' + out.history.map(h =>
        `<tr><td>${esc(new Date(h.at).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }))}<br><small>${esc(h.byName || h.by)}</small></td><td><b>${esc(OP[h.op] || h.op)}</b> ${
          Object.entries(h.changes || {}).map(([k, [a, b]]) => esc(`${k}: ${a === "" ? "–" : a} → ${b === "" ? "–" : b}`)).join("<br>")}${h.note ? "<br>" + esc(h.note) : ""}</td></tr>`).join("") + "</tbody></table>";
    } catch (e) { /* ไม่มีประวัติก็ใช้ส่วนอื่นได้ */ }
  }

  // ข้อความยืนยันหลังโหลดหน้าใหม่
  try {
    const done = sessionStorage.getItem(DONE);
    if (done) {
      sessionStorage.removeItem(DONE);
      setTimeout(() => { if (window.TKTCollectData) TKTCollectData.msg(done); }, 800);
    }
  } catch (e) { /* ไม่เป็นไร */ }

  return { openAdd, openEdit };
})();
