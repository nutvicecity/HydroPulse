/**
 * TKT Water Smart System - การ์ดปริมาณน้ำบนแดชบอร์ด
 *
 *   1) น้ำที่จดจากมิเตอร์ผู้ใช้น้ำทุกราย  — GET /api/usage/totals (ประวัติ PrapaGo + ที่จดในระบบนี้)
 *   2) น้ำออกจากโรงผลิต (มิเตอร์กรมชลฯ)   — เจ้าหน้าที่กรอกเอง เก็บที่ /api/doc/production
 *   3) น้ำสูญเสีย = 2 − 1                 — คำนวณเมื่อมิเตอร์โรงผลิตครบทุกตัว และจดผู้ใช้น้ำได้ ≥ 80% ของทะเบียน
 *
 * รอบ "YYYY-MM" = เดือนที่จด (ตรงกับระบบจัดเก็บ)
 */
(() => {
  const $ = id => document.getElementById(id);
  if (!$("kpiWaterSold")) return;   // แอปมือถือที่ตัดแดชบอร์ดออกแล้ว

  const MIN_COVERAGE = 0.8;
  const TH_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const label = p => `${TH_MONTHS[Number(p.slice(5)) - 1]} ${Number(p.slice(0, 4)) + 543}`;
  const num = n => Number(n).toLocaleString("th-TH", { maximumFractionDigits: 2 });
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toNum = v => { const s = String(v).replace(/[,\s]/g, ""); return s === "" ? null : Number(s); };
  const shift = (p, by) => { const d = new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5)) - 1 + by, 1)); return d.toISOString().slice(0, 7); };

  // ค่าเริ่มต้น = โรงผลิต 5 โรง (เพิ่ม/ลบ/เปลี่ยนชื่อได้ตามมิเตอร์ที่มีจริง)
  const defaultMeters = () => (window.TKTPlants ? window.TKTPlants.PLANTS : []).map(p => ({ id: p.id, name: p.name }));

  let totals = null, doc = { meters: [], records: {} }, period = "", user = null, failed = false;

  const meters = () => (doc.meters.length ? doc.meters : defaultMeters());
  const recordOf = (meterId, p) => doc.records[`${meterId}|${p}`] || null;

  /** ตัวเลขของรอบที่เลือก — ใช้ทั้งการ์ดและรายงานพิมพ์ */
  function current() {
    if (!totals || !period) return null;
    const round = totals.rounds.find(r => r.period === period);
    const list = meters();
    const done = list.filter(m => recordOf(m.id, period));
    const partial = done.reduce((s, m) => s + recordOf(m.id, period).volume, 0);
    const out = {
      period, periodLabel: label(period), registered: totals.registered,
      sold: round ? round.units : null, members: round ? round.members : 0,
      meterCount: list.length, meterDone: done.length, partial,
      produced: list.length && done.length === list.length ? partial : null,
      loss: null, lossPct: null
    };
    out.covered = out.registered > 0 && out.members >= MIN_COVERAGE * out.registered;
    if (out.produced > 0 && out.covered) { out.loss = out.produced - out.sold; out.lossPct = out.loss / out.produced * 100; }
    return out;
  }

  function set(id, value, note, bad) {
    $(id).textContent = value;
    const n = $(id + "Note");
    n.textContent = note;
    n.classList.toggle("trend-down", !!bad);
  }

  function render() {
    const w = current();
    if (!w) {
      const msg = failed ? "โหลดข้อมูลไม่สำเร็จ ลองรีเฟรชหน้า" : "ยังไม่มีข้อมูลการจดมิเตอร์";
      ["kpiWaterSold", "kpiWaterProduced", "kpiWaterLoss"].forEach(id => set(id, "–", msg));
      return;
    }
    if (w.sold == null) set("kpiWaterSold", "–", "ยังไม่มีการจดในรอบนี้");
    else set("kpiWaterSold", `${num(w.sold)} ลบ.ม.`, `จดแล้ว ${num(w.members)} จาก ${num(w.registered)} ราย`, !w.covered);

    if (w.produced != null) set("kpiWaterProduced", `${num(w.produced)} ลบ.ม.`, `ครบ ${w.meterCount} มิเตอร์`);
    else if (w.meterDone) set("kpiWaterProduced", `${num(w.partial)} ลบ.ม.`, `ยังไม่ครบ: กรอกแล้ว ${w.meterDone} จาก ${w.meterCount} มิเตอร์`, true);
    else set("kpiWaterProduced", "–", "ยังไม่ได้กรอกเลขมิเตอร์ของรอบนี้");

    if (w.loss == null) {
      set("kpiWaterLoss", "–", w.produced == null ? "รอเลขมิเตอร์โรงผลิตให้ครบ"
        : !w.covered ? "จดมิเตอร์ผู้ใช้น้ำยังไม่ถึง 80% ของทะเบียน" : "ปริมาณน้ำออกจากโรงผลิตเป็น 0");
    } else if (w.loss < 0) {
      set("kpiWaterLoss", `${num(w.loss)} ลบ.ม.`, "น้ำที่จดได้มากกว่าน้ำออกจากโรง — ตรวจเลขมิเตอร์", true);
    } else {
      set("kpiWaterLoss", `${num(w.loss)} ลบ.ม.`, `${w.lossPct.toFixed(1)}% ของน้ำออกจากโรง (เป้าหมายต่ำกว่า 15%)`, w.lossPct > 15);
    }
  }

  function renderPeriods() {
    const sel = $("wbPeriod");
    if (!totals) { sel.disabled = true; return; }
    const set_ = new Set(totals.rounds.map(r => r.period));
    Object.values(doc.records).forEach(r => set_.add(r.period));
    const now = new Date();
    set_.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
    const list = [...set_].sort().reverse().slice(0, 24);
    if (!period || !list.includes(period)) period = list.includes(totals.defaultPeriod) ? totals.defaultPeriod : list[0];
    sel.innerHTML = list.map(p => `<option value="${p}" ${p === period ? "selected" : ""}>${label(p)}</option>`).join("");
    sel.disabled = false;
  }

  const getJson = async url => { const r = await fetch(url, { cache: "no-store" }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
  const readDoc = async () => { const d = (await getJson("/api/doc/production")).data || {}; return { meters: d.meters || [], records: d.records || {} }; };

  async function load() {
    try {
      const [t, d, s] = await Promise.all([getJson("/api/usage/totals"), readDoc(), getJson("/api/auth/status")]);
      totals = t; doc = d; user = s.user || null; failed = false;
    } catch (e) { failed = true; }
    $("wbEdit").hidden = !(user && ["admin", "collector"].includes(user.role));
    renderPeriods();
    render();
  }

  // ---------------- หน้าต่างกรอกมิเตอร์โรงผลิต ----------------
  function rowHtml(m, rec, before) {
    const prev = rec ? rec.prev : before && before.cur != null ? before.cur : null;
    const v = x => (x == null ? "" : x);
    return `<div class="wb-row" data-id="${esc(m.id)}">
      <label>ชื่อมิเตอร์ / โรงผลิต<input name="name" maxlength="80" value="${esc(m.name)}"></label>
      <label>เลขครั้งก่อน<input name="prev" inputmode="decimal" value="${v(prev)}"></label>
      <label>เลขครั้งนี้<input name="cur" inputmode="decimal" value="${v(rec && rec.cur)}"></label>
      <label>ปริมาณ (ลบ.ม.)<input name="volume" inputmode="decimal" value="${v(rec && rec.volume)}"></label>
      <button type="button" class="layer-btn" data-remove title="เอามิเตอร์นี้ออกจากรายการ" aria-label="เอามิเตอร์ ${esc(m.name)} ออกจากรายการ"><i class="fas fa-trash"></i></button>
    </div>`;
  }

  // กรอกเลขครั้งก่อน+ครั้งนี้ = คำนวณปริมาณให้ · ไม่มีเลขครั้งนี้ = พิมพ์ปริมาณเองได้
  function recalc(row) {
    const f = n => row.querySelector(`[name=${n}]`);
    const prev = toNum(f("prev").value), cur = toNum(f("cur").value);
    const auto = prev != null && cur != null;
    f("volume").readOnly = auto;
    if (auto) f("volume").value = cur >= prev ? Math.round((cur - prev) * 100) / 100 : "";
  }

  function openForm() {
    $("wbError").textContent = "";
    $("wbHint").textContent = `รอบจดเดือน ${label(period)} · จดมิเตอร์โรงผลิตช่วงเดียวกับที่จดมิเตอร์บ้าน · กรอกเลขครั้งก่อนและครั้งนี้ หรือกรอกเฉพาะปริมาณก็ได้`;
    $("wbRows").innerHTML = meters().map(m => rowHtml(m, recordOf(m.id, period), recordOf(m.id, shift(period, -1)))).join("");
    $("wbRows").querySelectorAll(".wb-row").forEach(recalc);
    $("wbModal").classList.add("active");
  }

  const closeForm = () => $("wbModal").classList.remove("active");

  async function save(e) {
    e.preventDefault();
    const error = $("wbError");
    error.textContent = "";
    const list = [], entries = [];
    for (const row of $("wbRows").querySelectorAll(".wb-row")) {
      const f = n => row.querySelector(`[name=${n}]`).value;
      const name = f("name").trim();
      if (!name) { error.textContent = "กรุณาใส่ชื่อมิเตอร์ให้ครบ"; return; }
      const prev = toNum(f("prev")), cur = toNum(f("cur")), volume = toNum(f("volume"));
      if ([prev, cur, volume].some(x => x != null && !(x >= 0))) { error.textContent = `${name}: ใส่เป็นตัวเลขตั้งแต่ 0 ขึ้นไป`; return; }
      if (prev != null && cur != null && cur < prev) { error.textContent = `${name}: เลขครั้งนี้น้อยกว่าครั้งก่อน (ถ้าเปลี่ยนมิเตอร์ ให้ลบเลขทั้งสองแล้วกรอกปริมาณ)`; return; }
      if (cur != null && prev == null && volume == null) { error.textContent = `${name}: ยังไม่มีเลขครั้งก่อน กรุณากรอก หรือกรอกปริมาณแทน`; return; }
      list.push({ id: row.dataset.id, name });
      entries.push({ id: row.dataset.id, prev, cur, volume });
    }
    if (!list.length) { error.textContent = "ต้องมีมิเตอร์อย่างน้อย 1 ตัว"; return; }
    const button = $("wbForm").querySelector("[type=submit]");
    button.disabled = true;
    try {
      const latest = await readDoc();   // อ่านล่าสุดก่อนเขียน กันทับรอบอื่นที่คนอื่นเพิ่งกรอก
      latest.meters = list;
      for (const x of entries) {
        const key = `${x.id}|${period}`;
        // ช่องปริมาณว่าง = ยังไม่มีค่าของรอบนี้ (เก็บเฉพาะที่มีปริมาณ)
        if (x.volume == null) { delete latest.records[key]; continue; }
        const old = latest.records[key];
        if (old && old.prev === x.prev && old.cur === x.cur && old.volume === x.volume) continue;
        latest.records[key] = { meterId: x.id, period, prev: x.prev, cur: x.cur, volume: x.volume, by: user ? user.username : "", at: new Date().toISOString() };
      }
      const res = await fetch("/api/doc/production", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: latest }) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      doc = latest;
      closeForm();
      render();
    } catch (err) {
      error.textContent = "บันทึกไม่สำเร็จ ข้อมูลยังอยู่ในช่องกรอก ลองกดบันทึกอีกครั้ง";
    } finally {
      button.disabled = false;
    }
  }

  $("wbPeriod").addEventListener("change", e => { period = e.target.value; render(); });
  $("wbEdit").addEventListener("click", openForm);
  $("wbClose").addEventListener("click", closeForm);
  $("wbForm").addEventListener("submit", save);
  $("wbRows").addEventListener("input", e => { const row = e.target.closest(".wb-row"); if (row && ["prev", "cur"].includes(e.target.name)) recalc(row); });
  $("wbRows").addEventListener("click", e => { const b = e.target.closest("[data-remove]"); if (b) b.closest(".wb-row").remove(); });
  $("wbAdd").addEventListener("click", () => {
    $("wbRows").insertAdjacentHTML("beforeend", rowHtml({ id: `m-${Date.now().toString(36)}`, name: "" }, null, null));
    $("wbRows").lastElementChild.querySelector("input").focus();
  });

  window.TKTWater = { current, reload: load };
  load();
})();
