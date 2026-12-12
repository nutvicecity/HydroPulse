/**
 * TKT Water Smart System - กรอกเลขมิเตอร์ด้วยมือ (แท็บ "จดมิเตอร์" ใน web/collect.html)
 *
 * ไว้กรอกจากสมุดจด/ใบจดที่เจ้าหน้าที่ส่งมา หรือแก้เลขที่จดผิด — กติกาเดียวกับแอปเจ้าหน้าที่ (js/app.js):
 *   · เลขครั้งก่อนมาจากระบบ แก้ไม่ได้ (TKTReadings.prevFor) · เลขครั้งนี้ต้องเป็นจำนวนเต็มและไม่น้อยกว่าเลขครั้งก่อน
 *   · รอบนั้นจดไว้แล้ว = ถามก่อนทับ · ไม่มีเลขครั้งก่อนเลย = บันทึกเป็น "เลขตั้งต้น" (ไม่คิดเงิน)
 *   · เพิ่มเติม: เตือนเมื่อหน่วยที่ใช้สูง/ต่ำผิดปกติเทียบกับประวัติ (กรอกมือพิมพ์ผิดง่าย) — เป็นแค่คำเตือน ยืนยันแล้วบันทึกได้
 * บันทึกผ่าน TKTReadings.save() ที่เดียวกับแอป (เก็บในเครื่องก่อน แล้วซิงก์ POST /api/readings/sync) — เฉพาะ admin/collector
 */
(() => {
  const D = window.TKTCollectData;
  if (!D || !window.TKTReadings || !window.TKTBilling || !window.TKTRegistry) return;
  const $ = id => document.getElementById(id);
  const { esc, baht, int, periodLabel, time } = D.fmt;
  const st = { member: null, typical: null, rounds: 0, hits: [], timer: null, inited: false, saving: false };

  const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  // เกณฑ์เดียวกับ tools/usage.mjs (พุ่ง ≥ max(15, 3×ปกติ) · ปกติที่ใช้อยู่แต่ได้ 0)
  const spikeLimit = typical => Math.max(15, 3 * Math.max(typical || 0, 3));

  function periodOptions() {
    const now = new Date(), out = [];
    // เฉพาะรอบปัจจุบันเหมือนแอปเจ้าหน้าที่: เลขครั้งก่อนของรอบเก่าจะถูกดึงจากทะเบียน (เลขล่าสุด) ทำให้หน่วยที่ใช้ผิดได้
    for (let i = 0; i < 1; i++) out.push(TKTBilling.periodOf(new Date(now.getFullYear(), now.getMonth() - i, 15)));
    return out;
  }
  const curPeriod = () => $("entPeriod").value;

  // ---------------------------------------------------------------------------
  // ค้นหา + เลือกผู้ใช้น้ำ
  // ---------------------------------------------------------------------------
  function paintResults() {
    const q = $("entSearch").value.trim(), box = $("entResults");
    if (!q) { box.innerHTML = ""; st.hits = []; return; }
    st.hits = TKTRegistry.search(q, { limit: 8 });
    const p = curPeriod();
    box.innerHTML = st.hits.map((c, i) => {
      const done = TKTReadings.get(c.memberCode, p);
      return `<button type="button" class="ent-hit" data-i="${i}"><span><b>${esc(c.fullName)}</b> · ${esc(c.memberCode)}<small>${esc(TKTRegistry.addressOf(c) || "–")} · มาตร ${esc(c.meterNo || "–")}</small></span>
        <span class="col-badge ${done ? "good" : ""}">${done ? "จดแล้ว " + int(done.reading) : "ยังไม่จด"}</span></button>`;
    }).join("") || `<p class="col-empty">ไม่พบผู้ใช้น้ำที่ตรงกับ "${esc(q)}"</p>`;
  }

  async function choose(code) {
    const m = TKTRegistry.byCode(code);
    if (!m) return;
    st.member = m; st.typical = null; st.rounds = 0;
    $("entResults").innerHTML = "";
    $("entForm").hidden = false;
    fillForm();
    $("entCurrent").focus();
    // ค่าปกติจากประวัติ (ประวัติ PrapaGo + ที่จดในระบบนี้) ไว้เตือนเลขที่ผิดปกติ — ไม่มี/ไม่มีสิทธิ์ก็กรอกได้ตามปกติ
    try {
      const res = await fetch((window.TKTConfig ? TKTConfig.base() : "") + "/api/usage/history?code=" + encodeURIComponent(code), { cache: "no-store" });
      const h = await res.json();
      if (h.ok && st.member && st.member.memberCode === code) {
        const units = (h.series || []).map(e => e.u).filter(u => u >= 0).slice(-6);
        st.rounds = units.length; st.typical = units.length >= 4 ? median(units) : null;
        hint();
      }
    } catch (e) { /* ไม่เป็นไร */ }
  }

  function fillForm() {
    const m = st.member; if (!m) return;
    const p = curPeriod(), known = TKTReadings.prevFor(m, p), ex = TKTReadings.get(m.memberCode, p);
    $("entWho").innerHTML = `<b>${esc(m.fullName)}</b> · ${esc(m.memberCode)}<small>${esc(TKTRegistry.addressOf(m) || "–")} · มาตร ${esc(m.meterNo || "–")} · ${esc(m.userType || "")}</small>`;
    $("entPrev").value = known ? String(Math.round(Number(known.prev))) : "";
    $("entPrev").placeholder = known ? "" : "ไม่มีเลขครั้งก่อน";
    $("entBaselineNote").hidden = !!known;
    $("entExisting").hidden = !ex;
    if (ex) $("entExisting").textContent = `รอบ ${periodLabel(p)} จดไว้แล้ว ${int(ex.reading)} ลบ.ม.${ex.baseline ? " (เลขตั้งต้น)" : ""}${ex.by ? " โดย " + ex.by : ""} — บันทึกใหม่จะทับค่าเดิม`;
    $("entCurrent").value = ex ? String(ex.reading) : "";
    hint();
  }

  // ---------------------------------------------------------------------------
  // ตรวจเลขที่กรอก
  // ---------------------------------------------------------------------------
  function inspect() {
    const m = st.member, raw = $("entCurrent").value.trim();
    if (!m) return { state: "none" };
    if (raw === "") return { state: "empty" };
    if (!/^\d{1,7}$/.test(raw)) return { state: "bad", text: "กรอกเป็นจำนวนเต็ม (ไม่มีจุดทศนิยม/ตัวอักษร)" };
    const reading = Number(raw), known = TKTReadings.prevFor(m, curPeriod());
    if (!known) return { state: "baseline", reading, text: `บันทึกเป็นเลขตั้งต้น ${int(reading)} ลบ.ม. — ไม่คิดเงิน รอบหน้าจะเริ่มคิดจากเลขนี้` };
    const prev = Math.round(Number(known.prev));
    if (reading < prev) return { state: "low", reading, prev, text: `เลขครั้งนี้ (${int(reading)}) น้อยกว่าครั้งก่อน (${int(prev)}) — ตรวจเลขอีกครั้ง (ยังไม่รองรับมิเตอร์ที่วนรอบ/เปลี่ยนมิเตอร์)` };
    const usage = reading - prev, calc = TKTBilling.calc(usage, m);
    let warn = "";
    if (st.typical != null) {
      if (usage >= spikeLimit(st.typical)) warn = `สูงกว่าปกติมาก (ปกติประมาณ ${int(st.typical)} ลบ.ม./รอบ) — ตรวจว่าพิมพ์เลขถูกก่อนบันทึก`;
      else if (usage === 0 && st.typical >= 8) warn = `ไม่ใช้น้ำเลย ทั้งที่ปกติประมาณ ${int(st.typical)} ลบ.ม./รอบ — ตรวจว่าเลขถูกหรือมิเตอร์หยุด`;
      else if (usage > 0 && st.typical >= 10 && usage <= 0.2 * st.typical) warn = `ต่ำกว่าปกติมาก (ปกติประมาณ ${int(st.typical)} ลบ.ม./รอบ) — ตรวจว่าเลขถูก`;
    }
    return { state: warn ? "warn" : "ok", reading, prev, usage, total: calc.total, warn, text: `ใช้น้ำ ${int(usage)} ลบ.ม. · ค่าน้ำรวม ฿${baht(calc.total)}${st.typical != null ? " (ปกติประมาณ " + int(st.typical) + " ลบ.ม.)" : ""}` };
  }
  function hint() {
    const r = inspect(), el = $("entHint");
    el.hidden = !r.text && !r.warn;
    el.className = "ent-hint " + (r.state === "low" || r.state === "bad" ? "bad" : r.state === "warn" ? "warn" : "");
    el.textContent = r.state === "warn" ? r.text + " · ⚠ " + r.warn : (r.text || "");
    $("entSave").disabled = !["ok", "warn", "baseline"].includes(r.state);
  }

  // ---------------------------------------------------------------------------
  // บันทึก
  // ---------------------------------------------------------------------------
  async function save() {
    if (st.saving) return;
    const m = st.member, r = inspect(), period = curPeriod();
    if (!m || !["ok", "warn", "baseline"].includes(r.state)) return;
    if (r.state === "warn" && !window.confirm(`${m.fullName}: ${r.text}\n\n⚠ ${r.warn}\n\nยืนยันบันทึกเลขนี้?`)) return;
    const ex = TKTReadings.get(m.memberCode, period);
    if (ex && !window.confirm(`รอบ ${periodLabel(period)} จดไว้แล้ว (${int(ex.reading)} ลบ.ม.) — บันทึกใหม่ทับค่าเดิม?`)) return;
    st.saving = true;
    try {
      const base = { memberCode: m.memberCode, memberName: m.fullName, meterNo: m.meterNo || "-", period, at: new Date().toISOString() };
      if (r.state === "baseline") TKTReadings.save({ ...base, prev: r.reading, reading: r.reading, usage: 0, total: 0, baseline: true });
      else TKTReadings.save({ ...base, prev: r.prev, reading: r.reading, usage: r.usage, total: r.total });
      D.msg(r.state === "baseline" ? `บันทึกเลขตั้งต้น ${int(r.reading)} ของ ${m.memberCode} แล้ว` : `บันทึกแล้ว: ${m.fullName} (${m.memberCode}) เลข ${int(r.reading)} · ใช้ ${int(r.usage)} ลบ.ม. · ฿${baht(r.total)}`);
      st.member = null; st.typical = null;
      $("entForm").hidden = true; $("entSearch").value = ""; $("entResults").innerHTML = "";
      paintRecent();
      $("entSearch").focus();   // ต่อรายถัดไปได้ทันที
      try { await TKTReadings.sync(); await D.refresh(); } catch (e) { /* ค้างในเครื่อง ซิงก์เองทีหลัง */ }
      paintRecent();
    } finally { st.saving = false; }
  }

  function paintRecent() {
    const me = D.get().me, today = new Date().toDateString();
    const mine = TKTReadings.all().filter(r => r.by === (me && me.username) && r.at && new Date(r.at).toDateString() === today)
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, 20);
    $("entRecent").innerHTML = mine.map(r => {
      const c = TKTRegistry.byCode(r.memberCode);
      return `<tr><td>${esc(time(r.updatedAt || r.at))}</td><td>${esc(c ? c.fullName : r.memberName || r.memberCode)}<br><small class="col-updated">${esc(r.memberCode)}</small></td><td>${esc(periodLabel(r.period))}</td>
        <td class="r">${int(r.reading)}</td><td class="r">${r.baseline ? "ตั้งต้น" : int(r.usage)}</td><td class="r">${r.baseline ? "–" : baht(r.total)}</td>
        <td>${TKTReadings.isPending(r) ? '<span class="col-badge warn">รอซิงก์</span>' : '<span class="col-badge good">ซิงก์แล้ว</span>'}</td>
        <td class="r"><button type="button" class="col-btn" data-redo="${esc(r.memberCode)}|${esc(r.period)}">แก้</button></td></tr>`;
    }).join("") || `<tr><td colspan="8" class="col-empty">ยังไม่ได้กรอกวันนี้</td></tr>`;
  }

  function init() {
    st.inited = true;
    const opts = periodOptions();
    $("entPeriod").innerHTML = opts.map(o => `<option value="${o.key}">${esc(o.label)}</option>`).join("");
    $("entSearch").addEventListener("input", () => { clearTimeout(st.timer); st.timer = setTimeout(paintResults, 150); });
    $("entSearch").addEventListener("keydown", e => { if (e.key === "Enter" && st.hits.length) { e.preventDefault(); choose(st.hits[0].memberCode); } });
    $("entResults").addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) choose(st.hits[Number(b.dataset.i)].memberCode); });
    $("entPeriod").addEventListener("change", () => { paintResults(); if (st.member) fillForm(); });
    $("entCurrent").addEventListener("input", hint);
    $("entForm").addEventListener("submit", e => { e.preventDefault(); save(); });
    $("entCancel").addEventListener("click", () => { st.member = null; $("entForm").hidden = true; $("entSearch").focus(); });
    $("entRecent").addEventListener("click", e => {
      const b = e.target.closest("[data-redo]"); if (!b) return;
      const [code, period] = b.dataset.redo.split("|");
      $("entPeriod").value = period; choose(code);
    });
    TKTReadings.onChange(paintRecent);
  }

  window.TKTEntry = {
    render() {
      if (!st.inited) init();
      paintRecent();
      $("entSearch").focus();
    }
  };
})();
