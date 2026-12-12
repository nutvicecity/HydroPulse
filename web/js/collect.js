/**
 * TKT Water Smart System - หน้าจัดเก็บค่าน้ำประปา (web/collect.html)
 *
 *   แดชบอร์ด        ยอดแจ้งหนี้/เก็บได้/ค้างของรอบ แยกหมู่ วิธีชำระ ผู้รับเงิน + ยอดวันนี้ + 14 วันล่าสุด
 *   ใบแจ้งหนี้      พิมพ์ที่สำนักงาน (A4 แผ่นละ 6 ใบ ขาวดำ แบบเดียวกับใบแจ้งค่าน้ำในแอปผู้ใช้น้ำ) จากค่าที่เจ้าหน้าที่จดในแอป — ยังไม่มีเครื่องพิมพ์พกพา
 *   รับชำระเงิน     ค้นหาผู้ใช้น้ำ → ยืนยันรับเงิน (กด 2 ครั้ง) → เซิร์ฟเวอร์ออกเลขใบเสร็จ → พิมพ์ใบเสร็จ (ต้นฉบับ + สำเนา)
 *   นำส่งเงิน       รวมใบเสร็จของวันเป็นใบนำส่งเงิน (แบบฟอร์มเดียวกับที่ส่งกองคลัง) → พิมพ์
 *
 * บทบาท: admin ทุกอย่าง · collector ทุกอย่างยกเว้นตั้งค่า/ยกเลิกใบนำส่ง · director ดูอย่างเดียว
 * เซิร์ฟเวอร์ตรวจสิทธิ์ทุกคำขอ (tools/local-server.mjs + tools/collect.mjs) — ไฟล์นี้แค่ซ่อนปุ่ม
 */
(() => {
  const ORG = { name: "เทศบาลตำบลท่าคันโท", division: "กองการประปา", district: "อ.ท่าคันโท", province: "จ.กาฬสินธุ์" };
  const WATER_RATE = 5;
  const DUE_DAYS = 15;
  const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  const MONTHS_S = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const baht = n => Number(n || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const int = n => Number(n || 0).toLocaleString("th-TH");
  const round2 = n => Math.round(n * 100) / 100;
  const periodLabel = p => { const [y, m] = p.split("-").map(Number); return `${MONTHS_S[m - 1]} ${y + 543}`; };
  const periodLong = p => { const [y, m] = p.split("-").map(Number); return `${MONTHS[m - 1]} ${y + 543}`; };
  const thaiDate = d => { d = new Date(d); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear() + 543}`; };
  const thaiDateShort = d => { d = new Date(d); return `${d.getDate()} ${MONTHS_S[d.getMonth()]} ${String(d.getFullYear() + 543).slice(-2)}`; };
  const time = iso => new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
  const villageText = v => (v ? TKTVillages.label(String(v)) : "-");   // รับรหัสหมู่บ้าน (TM1, NM12) หรือเลขหมู่เดิม · ตำบลคู่กับหมู่เสมอ (ม.1 ซ้ำกันสองตำบล)
  const vkey = m => TKTVillages.keyOf(m);
  const norm = s => String(s ?? "").toLowerCase().replace(/[๐-๙]/g, c => "๐๑๒๓๔๕๖๗๘๙".indexOf(c)).replace(/\s+/g, " ").trim();

  // จำนวนเงินเป็นตัวอักษร (ระเบียบงานการเงิน): 4715 → "สี่พันเจ็ดร้อยสิบห้าบาทถ้วน"
  function bahtText(amount) {
    const DIG = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];
    const POS = ["", "สิบ", "ร้อย", "พัน", "หมื่น", "แสน"];
    const group = n => {   // 0..999999
      const s = String(n); let out = "";
      for (let i = 0; i < s.length; i++) {
        const d = +s[i], p = s.length - i - 1;
        if (!d) continue;
        if (p === 1 && d === 1) out += "สิบ";
        else if (p === 1 && d === 2) out += "ยี่สิบ";
        else if (p === 0 && d === 1 && s.length > 1) out += "เอ็ด";
        else out += DIG[d] + POS[p];
      }
      return out;
    };
    const words = n => {
      if (n === 0) return "ศูนย์";
      let out = "", millions = Math.floor(n / 1e6), rest = n % 1e6;
      if (millions) out += words(millions) + "ล้าน";
      return out + group(rest);
    };
    const total = Math.round(Number(amount) * 100);
    const b = Math.floor(total / 100), s = total % 100;
    return (b ? words(b) + "บาท" : (s ? "" : "ศูนย์บาท")) + (s ? words(s) + "สตางค์" : "ถ้วน");
  }

  // ---------------------------------------------------------------------------
  // ข้อมูล
  // ---------------------------------------------------------------------------
  const customers = (window.TKTCustomers && window.TKTCustomers.items) || [];
  const byCode = new Map(customers.map(c => [c.memberCode, c]));
  let me = null, readings = {}, col = { receipts: {}, remittances: {}, printed: {}, settings: {}, methods: {}, today: "" };
  let loadedAt = null, imported = null;   // imported = ยอดค้างยกมาจาก PrapaGo (โหลดครั้งเดียวต่อการเปิดหน้า)

  async function api(path, body) {
    const res = await fetch(path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!out.ok) throw new Error(out.error || "เกิดข้อผิดพลาด");
    return out;
  }
  async function load() {
    const [r, c, a] = await Promise.all([api("/api/doc/readings"), api("/api/collect"), imported || api("/api/collect/arrears")]);
    imported = a;
    // รอบเดียวกันมีทั้งจดในระบบนี้และใน PrapaGo ยึดของ PrapaGo (ตรงกับที่เซิร์ฟเวอร์ใช้ออกใบเสร็จ)
    readings = { ...((r.data && r.data.records) || {}), ...imported.items };
    col = c;
    // ใบเสร็จของรายการที่หายจากชุดนำเข้าแล้ว (ซิงก์รอบใหม่) ยังต้องนับเป็นยอดแจ้งหนี้ ไม่งั้นยอดเก็บได้จะมากกว่ายอดแจ้ง
    Object.values(col.receipts).filter(x => x.status === "active").forEach(x => {
      const k = `${x.memberCode}|${x.period}`;
      if (!readings[k]) readings[k] = { memberCode: x.memberCode, period: x.period, prev: x.prev, reading: x.reading, usage: x.usage, total: x.amount, at: x.issuedAt, imported: "receipt" };
    });
    loadedAt = new Date();
  }

  const canWrite = () => me && (me.role === "admin" || me.role === "collector");
  const activeReceipts = () => Object.values(col.receipts).filter(r => r.status === "active");
  const memberOf = rec => byCode.get(rec.memberCode) || { memberCode: rec.memberCode, fullName: rec.memberName || rec.memberCode };
  const bills = () => Object.values(readings).filter(r => !r.baseline && Number(r.total) > 0);
  const paidKey = new Set(), owingBy = new Map();   // owingBy: เลขสมาชิก → ใบค้างเรียงเก่า→ใหม่ (มีกว่า 2 หมื่นใบ ห้ามกรองใหม่ทีละแถว)
  function indexPaid() {
    paidKey.clear();
    activeReceipts().forEach(r => paidKey.add(`${r.memberCode}|${r.period}`));
    owingBy.clear();
    bills().filter(r => !isPaid(r)).sort((a, b) => (a.period < b.period ? -1 : 1))
      .forEach(r => (owingBy.get(r.memberCode) || owingBy.set(r.memberCode, []).get(r.memberCode)).push(r));
  }
  const owingOf = memberCode => owingBy.get(memberCode) || [];
  const sumTotal = list => round2(list.reduce((s, r) => s + Number(r.total), 0));
  const isPaid = rec => paidKey.has(`${rec.memberCode}|${rec.period}`);
  const periods = () => [...new Set(Object.values(readings).map(r => r.period))].sort().reverse();
  // ค้างชำระรอบก่อนหน้ารอบนี้ (ยังไม่มีใบเสร็จ)
  const arrearsOf = (memberCode, period) => owingOf(memberCode).filter(r => r.period < period);
  const dueOf = rec => new Date(new Date(rec.at).getTime() + DUE_DAYS * 86_400_000);
  function splitAmount(rec) {
    const total = round2(Number(rec.total) || 0), water = Math.min(total, (Number(rec.usage) || 0) * WATER_RATE);
    return { total, water, meterFee: round2(total - water) };
  }

  let msgTimer;
  function msg(text, bad) {
    const el = $("colMsg");
    el.textContent = text; el.hidden = !text; el.classList.toggle("bad", !!bad);
    clearTimeout(msgTimer);
    if (text) msgTimer = setTimeout(() => { el.hidden = true; }, bad ? 9000 : 5000);
  }

  // ---------------------------------------------------------------------------
  // แท็บ
  // ---------------------------------------------------------------------------
  const tabs = [...document.querySelectorAll(".col-tabs [role=tab]")];
  function showTab(name) {
    tabs.forEach(t => t.setAttribute("aria-selected", String(t.dataset.tab === name)));
    document.querySelectorAll(".col-panel").forEach(p => { p.hidden = p.dataset.panel !== name; });
    try { localStorage.setItem("tkt.collect.tab", name); } catch (e) { /* ไม่เป็นไร */ }
    render(name);
  }
  tabs.forEach(t => t.addEventListener("click", () => showTab(t.dataset.tab)));
  const goInv = document.getElementById("dashGoInvoice");
  if (goInv) goInv.addEventListener("click", () => showTab("invoice"));   // ทางลัดจากแดชบอร์ดไปหน้าพิมพ์ใบแจ้งหนี้

  function fillPeriodSelect(sel) {
    const keep = sel.value, list = periods();
    sel.innerHTML = list.length ? list.map(p => `<option value="${p}">${periodLabel(p)}</option>`).join("") : `<option value="">ยังไม่มีการจดมิเตอร์</option>`;
    if (list.includes(keep)) sel.value = keep;
  }

  function render(name = tabs.find(t => t.getAttribute("aria-selected") === "true").dataset.tab) {
    indexPaid();
    if (name === "dash") renderDash();
    else if (name === "invoice") renderInvoices();
    else if (name === "pay") { renderPayMember(); renderPayToday(); }
    else if (name === "remit") { renderRemit(); renderRemitHistory(); }
    else if (name === "entry") { if (window.TKTEntry) TKTEntry.render(); }
    else if (name === "members") renderMembers();
    else if (name === "reports") { if (window.TKTReports) TKTReports.render(); }
    else if (name === "settings") renderSettings();
  }

  // ---------------------------------------------------------------------------
  // รายชื่อผู้ใช้น้ำ (ค้นหา · รายละเอียด · พิมพ์/ส่งออก — js/registry.js)
  // ---------------------------------------------------------------------------
  const MEM_LIMIT = 50;
  let memInit = false;
  function renderMembers() {
    if (!window.TKTRegistry) return;
    if (!memInit) {
      memInit = true;
      $("memVillage").insertAdjacentHTML("beforeend", TKTVillages.optionsHtml(window.TKTCustomers?.items || [], esc));
      let t; $("memSearch").addEventListener("input", () => { clearTimeout(t); t = setTimeout(renderMembers, 150); });
      $("memVillage").addEventListener("change", renderMembers);
      $("memPrint").addEventListener("click", () => TKTRegistry.openList({ village: $("memVillage").value }));
      $("memRows").addEventListener("click", e => {
        const b = e.target.closest("[data-mem]"); if (b) return TKTRegistry.openDetail(b.dataset.mem);
        const x = e.target.closest("[data-memedit]"); if (x) TKTMembers.openEdit(x.dataset.memedit);
      });
      $("memOff").addEventListener("change", renderMembers);
      $("memAdd").addEventListener("click", () => TKTMembers.openAdd());
    }
    const q = $("memSearch").value.trim(), village = $("memVillage").value;
    const off = $("memOff").checked;   // ติ๊ก = ดูเฉพาะรายที่ยกเลิกแล้ว
    const found = TKTRegistry.search(q, { village, limit: q || village || off ? 100000 : MEM_LIMIT, cancelled: off });
    const all = off ? found.filter(c => c.cancelled) : found;
    const shown = all.slice(0, MEM_LIMIT);
    $("memRows").innerHTML = shown.map(c => `<tr><td>${esc(c.memberCode)}</td><td>${esc(c.fullName)}</td><td>${esc(TKTRegistry.addressOf(c) || "–")}</td><td>${esc(c.meterNo || "–")}</td><td class="r nowrap">${c.cancelled ? '<span class="col-badge bad">ยกเลิก</span> ' : ""}<button type="button" class="col-btn" data-mem="${esc(c.memberCode)}">รายละเอียด</button>${canWrite() ? ` <button type="button" class="col-btn" data-memedit="${esc(c.memberCode)}">แก้ไข</button>` : ""}</td></tr>`).join("")
      || `<tr><td colspan="5" class="col-empty">ไม่พบผู้ใช้น้ำที่ตรงกับเงื่อนไข</td></tr>`;
    $("memCount").textContent = all.length > MEM_LIMIT ? `แสดง ${MEM_LIMIT} จาก ${all.length.toLocaleString("th-TH")} ราย — พิมพ์คำค้นเพิ่มเพื่อกรอง` : `${all.length.toLocaleString("th-TH")} ราย`;
  }

  // ---------------------------------------------------------------------------
  // การใช้น้ำผิดปกติ (GET /api/usage/anomalies — เซิร์ฟเวอร์ไม่ส่งชื่อ จับคู่กับทะเบียนในหน้า)
  // ---------------------------------------------------------------------------
  const ANOMALY_PAGE = 15;
  let anomaly = { data: null, at: 0, shown: ANOMALY_PAGE, init: false, loading: false };
  const sevTag = s => (s === "high" ? "warn" : "");
  async function renderAnomalies() {
    const card = $("anomalyCard");
    if (!card || !window.TKTRegistry) return;
    if (!anomaly.init) {
      anomaly.init = true;
      Object.entries(TKTRegistry.TYPE_LABEL).forEach(([k, v]) => $("anomalyType").insertAdjacentHTML("beforeend", `<option value="${k}">${esc(v)}</option>`));
      $("anomalyVillage").insertAdjacentHTML("beforeend", TKTVillages.optionsHtml(customers, esc));
      const again = () => { anomaly.shown = ANOMALY_PAGE; paintAnomalies(); };
      $("anomalyType").addEventListener("change", again);
      $("anomalyVillage").addEventListener("change", again);
      $("anomalyMore").addEventListener("click", () => { anomaly.shown += ANOMALY_PAGE * 3; paintAnomalies(); });
      $("anomalyRows").addEventListener("click", e => { const b = e.target.closest("[data-an]"); if (b) TKTRegistry.openDetail(b.dataset.an); });
    }
    if (!anomaly.data || Date.now() - anomaly.at > 60000) {
      if (anomaly.loading) return;
      anomaly.loading = true;
      try { anomaly.data = await api("/api/usage/anomalies"); anomaly.at = Date.now(); }
      catch (e) { anomaly.data = null; }
      anomaly.loading = false;
    }
    paintAnomalies();
  }
  function paintAnomalies() {
    const card = $("anomalyCard"), d = anomaly.data;
    if (!d || !d.hasHistory) { card.hidden = true; return; }   // ยังไม่ได้นำเข้าประวัติ/ไม่มีสิทธิ์ → ไม่แสดงการ์ด
    card.hidden = false;
    const type = $("anomalyType").value, village = $("anomalyVillage").value;
    const list = d.items.map(x => ({ x, c: TKTRegistry.byCode(x.memberCode) })).filter(r => r.c && (!type || r.x.type === type) && (!village || vkey(r.c) === village));
    const shown = list.slice(0, anomaly.shown);
    $("anomalyNote").textContent = `รอบที่จด ${d.period} · พบ ${int(d.items.length)} ราย${d.items.length ? " (" + Object.entries(d.counts).map(([k, v]) => (TKTRegistry.TYPE_LABEL[k] || k) + " " + int(v)).join(" · ") + ")" : ""}`;
    $("anomalyRows").innerHTML = shown.map(({ x, c }) => `<tr><td>${esc(c.fullName)}<br><small class="col-updated">${esc(c.memberCode)}${c.houseNo ? " · " + esc(c.houseNo) : ""}</small></td><td>${vkey(c) ? esc(villageText(vkey(c))) : "–"}</td>
      <td><span class="col-badge ${sevTag(x.severity)}">${esc(TKTRegistry.TYPE_LABEL[x.type] || x.type)}</span>${x.streak ? " <small>" + x.streak + " รอบ</small>" : ""}</td>
      <td class="r">${int(x.current)}</td><td class="r">${x.baseline ? int(x.baseline) : "–"}</td><td class="r"><button type="button" class="col-btn" data-an="${esc(x.memberCode)}">ดู</button></td></tr>`).join("")
      || `<tr><td colspan="6" class="col-empty">${d.items.length ? "ไม่มีรายการที่ตรงตัวกรอง" : "ไม่พบความผิดปกติในรอบนี้"}</td></tr>`;
    $("anomalyCount").textContent = list.length > shown.length ? `แสดง ${shown.length} จาก ${int(list.length)} ราย` : `${int(list.length)} ราย`;
    $("anomalyMore").hidden = list.length <= shown.length;
  }

  // ---------------------------------------------------------------------------
  // แจ้งมิเตอร์เสีย (GET/PUT /api/doc/meter-issues — มาจากแอปจดมิเตอร์ web/meter/)
  // ---------------------------------------------------------------------------
  const ISSUE_REASON = { broken_face: "หน้าปัดแตก / อ่านเลขไม่ได้", stopped: "มิเตอร์ไม่หมุน / หยุดเดิน", leak: "น้ำรั่วที่มิเตอร์", not_found: "หามิเตอร์ไม่เจอ / ถูกบัง", other: "อื่น ๆ" };
  let issues = { init: false, at: 0, records: null, loading: false };
  async function renderIssues(force) {
    const card = $("issueCard");
    if (!card) return;
    if (!issues.init) {
      issues.init = true;
      $("issueRows").addEventListener("click", async e => {
        const v = e.target.closest("[data-iv]"); if (v && window.TKTRegistry) return TKTRegistry.openDetail(v.dataset.iv);
        const b = e.target.closest("[data-fix]"); if (!b || !canWrite()) return;
        const key = b.dataset.fix, x = issues.records && issues.records[key];
        if (!x || !window.confirm(`${x.memberName || x.memberCode}: ซ่อม/เปลี่ยนมิเตอร์เรียบร้อยแล้ว?`)) return;
        b.disabled = true;
        try {
          const cur = await api("/api/doc/meter-issues");
          const records = (cur.data && cur.data.records) || {};
          if (records[key]) {
            const now = new Date().toISOString();
            records[key] = { ...records[key], status: "fixed", fixedAt: now, fixedBy: me.username, updatedAt: now };
            const res = await fetch("/api/doc/meter-issues", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: { records } }) });
            const out = await res.json().catch(() => ({ ok: false }));
            if (!out.ok) throw new Error(out.error || "บันทึกไม่สำเร็จ");
          }
          renderIssues(true);
        } catch (err) { b.disabled = false; window.alert("บันทึกไม่สำเร็จ: " + err.message); }
      });
    }
    if (force || !issues.records || Date.now() - issues.at > 60000) {
      if (issues.loading) return;
      issues.loading = true;
      try { const d = await api("/api/doc/meter-issues"); issues.records = (d.data && d.data.records) || {}; issues.at = Date.now(); }
      catch (e) { issues.records = null; }
      issues.loading = false;
    }
    if (!issues.records) { card.hidden = true; return; }
    card.hidden = false;
    const open = Object.entries(issues.records).filter(([, x]) => x.status === "open").sort((a, b) => (a[1].at < b[1].at ? 1 : -1));
    $("issueNote").textContent = `รอซ่อม ${int(open.length)} ราย`;
    $("issueRows").innerHTML = open.map(([k, x]) => {
      const c = byCode.get(x.memberCode);
      return `<tr><td>${esc(x.memberName || (c && c.fullName) || "-")}<br><small class="col-updated">${esc(x.memberCode)}${x.houseNo ? " · " + esc(x.houseNo) : ""}${x.meterNo ? " · มาตร " + esc(x.meterNo) : ""}</small></td>
        <td>${x.villageKey ? esc(villageText(x.villageKey)) : "–"}</td><td><span class="col-badge warn">${esc(ISSUE_REASON[x.reason] || x.reason)}</span></td>
        <td>${esc(thaiDateShort(x.at))} ${esc(time(x.at))}${x.by ? "<br><small class=\"col-updated\">" + esc(x.by) + "</small>" : ""}</td>
        <td class="r"><button type="button" class="col-btn" data-iv="${esc(x.memberCode)}">ดู</button>${canWrite() ? ` <button type="button" class="col-btn primary" data-fix="${esc(k)}">ซ่อมแล้ว</button>` : ""}</td></tr>`;
    }).join("") || `<tr><td colspan="5" class="col-empty">ไม่มีมิเตอร์ที่รอซ่อม</td></tr>`;
  }

  // ---------------------------------------------------------------------------
  // แดชบอร์ด
  // ---------------------------------------------------------------------------
  function bar(pct) {
    const p = Math.max(0, Math.min(100, pct));
    return `<div class="col-meter" title="${p.toFixed(1)}%"><span style="width:${p}%"></span><b>${p.toFixed(1)}%</b></div>`;
  }
  function renderDash() {
    fillPeriodSelect($("dashPeriod"));
    const period = $("dashPeriod").value;
    $("dashUpdated").textContent = loadedAt ? `อัปเดต ${time(loadedAt)}` : "";
    const recs = Object.values(readings).filter(r => r.period === period);
    const billed = recs.filter(r => !r.baseline && Number(r.total) > 0);
    const rc = activeReceipts().filter(r => r.period === period);
    const billedSum = billed.reduce((s, r) => s + Number(r.total), 0);
    const paidSum = rc.reduce((s, r) => s + r.amount, 0);
    const printed = billed.filter(r => col.printed[`${r.memberCode}|${r.period}`]).length;
    const pct = billedSum ? (paidSum / billedSum) * 100 : 0;
    const kpi = (icon, label, value, sub, cls = "") => `<div class="col-kpi ${cls}"><i class="fas ${icon}"></i><span>${label}</span><b>${value}</b><small>${sub}</small></div>`;
    $("dashKpis").innerHTML = [
      kpi("fa-users", "ผู้ใช้น้ำในทะเบียน", int(customers.filter(c => !c.cancelled).length), `จดมิเตอร์ในระบบนี้ ${int(recs.filter(r => !r.imported).length)} ราย`),
      kpi("fa-file-invoice", "ยอดแจ้งหนี้", `฿${baht(billedSum)}`, `${int(billed.length)} ใบ · พิมพ์แล้ว ${int(printed)}`),
      kpi("fa-hand-holding-dollar", "เก็บได้", `฿${baht(paidSum)}`, `${int(rc.length)} ใบเสร็จ`, "good"),
      kpi("fa-clock-rotate-left", "ค้างสะสมทุกรอบ", `฿${baht(sumTotal([...owingBy.values()].flat()))}`, `${int(owingBy.size)} ราย${imported && imported.pulledAt ? ` · ซิงก์ PrapaGo ${thaiDateShort(imported.pulledAt)}` : ""}`, "warn"),
      kpi("fa-hourglass-half", "ค้างชำระรอบนี้", `฿${baht(billedSum - paidSum)}`, `${int(billed.length - rc.length)} ราย`, "warn"),
      `<div class="col-kpi"><i class="fas fa-percent"></i><span>อัตราจัดเก็บ</span>${bar(pct)}<small>${period ? periodLabel(period) : "ยังไม่มีรอบบิล"}</small></div>`
    ].join("");

    const today = col.today;
    const tr = activeReceipts().filter(r => r.date === today);
    const unremitted = activeReceipts().filter(r => !r.remitNo);
    const tRemit = Object.values(col.remittances).filter(t => t.status === "active" && t.date === today);
    $("dashToday").innerHTML = `<div class="col-mini">
      <div><span>ใบเสร็จวันนี้</span><b>${int(tr.length)} ใบ</b><small>฿${baht(tr.reduce((s, r) => s + r.amount, 0))}</small></div>
      <div class="${unremitted.length ? "warn" : ""}"><span>รอนำส่งเงิน</span><b>${int(unremitted.length)} ใบ</b><small>฿${baht(unremitted.reduce((s, r) => s + r.amount, 0))}</small></div>
      <div><span>ใบนำส่งวันนี้</span><b>${int(tRemit.length)} ใบ</b><small>฿${baht(tRemit.reduce((s, t) => s + t.total, 0))}</small></div>
    </div>`;

    // 14 วันล่าสุด
    const days = [];
    const base = new Date(today + "T12:00:00");
    for (let i = 13; i >= 0; i--) { const d = new Date(base.getTime() - i * 86_400_000); days.push(d.toISOString().slice(0, 10)); }
    const sums = days.map(d => activeReceipts().filter(r => r.date === d).reduce((s, r) => s + r.amount, 0));
    const max = Math.max(1, ...sums);
    $("dashDaily").innerHTML = days.map((d, i) => `<div class="col-bar" title="${thaiDate(d + "T12:00:00")}: ฿${baht(sums[i])}">
      <span style="height:${(sums[i] / max) * 100}%"></span><small>${new Date(d + "T12:00:00").getDate()}</small></div>`).join("");

    // แยกหมู่
    const vill = new Map();
    const v = k => vill.get(k) || vill.set(k, { members: 0, read: 0, billed: 0, paid: 0 }).get(k);
    customers.forEach(c => { if (!c.cancelled) v(vkey(c)).members++; });
    recs.forEach(r => { const x = v(vkey(memberOf(r))); if (!r.imported) x.read++; if (!r.baseline) x.billed += Number(r.total) || 0; });
    rc.forEach(r => { v(vkey(memberOf(r)) || String(r.villageKey || r.villageNo || "")).paid += r.amount; });
    const rows = [...vill.entries()].sort((a, b) => (a[0] ? 0 : 1) - (b[0] ? 0 : 1) || TKTVillages.sortKeys(a[0], b[0]));
    $("dashVillage").innerHTML = rows.map(([k, x]) => `<tr><td>${villageText(k)}</td><td class="r">${int(x.members)}</td><td class="r">${int(x.read)}</td>
      <td class="r">${baht(x.billed)}</td><td class="r">${baht(x.paid)}</td><td class="r">${baht(x.billed - x.paid)}</td><td>${bar(x.billed ? (x.paid / x.billed) * 100 : 0)}</td></tr>`).join("") ||
      `<tr><td colspan="7" class="col-empty">ยังไม่มีข้อมูล</td></tr>`;

    const group = (list, key, label) => {
      const m = new Map();
      list.forEach(r => { const k = key(r); const x = m.get(k) || { n: 0, sum: 0 }; x.n++; x.sum += r.amount; m.set(k, x); });
      return [...m.entries()].sort((a, b) => b[1].sum - a[1].sum).map(([k, x]) => `<div class="col-row"><span>${esc(label(k))}</span><b>฿${baht(x.sum)}</b><small>${int(x.n)} ใบ</small></div>`).join("") || `<p class="col-empty">ยังไม่มีใบเสร็จในรอบนี้</p>`;
    };
    renderAnomalies();
    renderIssues();
    $("dashMethod").innerHTML = group(rc, r => r.method, k => col.methods[k] || k);
    $("dashCollector").innerHTML = group(rc, r => r.byName || r.by, k => k);
  }

  // ---------------------------------------------------------------------------
  // ใบแจ้งหนี้
  // ---------------------------------------------------------------------------
  const invSelected = new Set();
  function invList() {
    const period = $("invPeriod").value, village = $("invVillage").value, filter = $("invFilter").value;
    const q = norm($("invSearch").value).split(" ").filter(Boolean);
    // "บิลค้างชำระทุกเดือน": ไม่สนรอบ เอาทุกบิลที่ยังไม่ชำระ เดือนละใบ (ผู้ใช้สั่ง: ให้จ่ายแยกบิลรายเดือน ไม่รวมยอด)
    const source = filter === "owing" ? [...owingBy.values()].flat() : bills().filter(r => r.period === period);
    return source.filter(r => {
      const m = memberOf(r);
      if (village && vkey(m) !== village) return false;
      if (filter === "unprinted" && col.printed[`${r.memberCode}|${r.period}`]) return false;
      if (filter === "unpaid" && isPaid(r)) return false;
      const hay = norm(`${r.memberCode} ${m.fullName} ${m.houseNo} ม.${m.villageNo} ${m.tambon || ""} ${m.villageKey || ""} ${m.meterNo}`);
      return q.every(w => hay.includes(w));
    }).sort((a, b) => {
      const ma = memberOf(a), mb = memberOf(b);
      return TKTVillages.sortKeys(vkey(ma), vkey(mb)) || String(ma.route || "").localeCompare(String(mb.route || ""), "th") ||
        String(ma.houseNo || "").localeCompare(String(mb.houseNo || ""), "th", { numeric: true }) || a.memberCode.localeCompare(b.memberCode) || a.period.localeCompare(b.period);
    });
  }
  function renderInvoices() {
    fillPeriodSelect($("invPeriod"));
    $("invPeriod").disabled = $("invFilter").value === "owing";
    const vs = $("invVillage"), keep = vs.value;
    const villages = TKTVillages.keys(customers);
    vs.innerHTML = `<option value="">ทุกหมู่</option>` + villages.map(v => `<option value="${esc(v)}">${esc(villageText(v))}</option>`).join("");
    vs.value = villages.includes(keep) ? keep : "";
    const list = invList(), shown = new Set(list.map(r => `${r.memberCode}|${r.period}`));
    [...invSelected].forEach(k => { if (!shown.has(k)) invSelected.delete(k); });
    const write = canWrite();
    $("invRows").innerHTML = list.slice(0, 500).map(r => {
      const k = `${r.memberCode}|${r.period}`, m = memberOf(r), p = col.printed[k], arr = arrearsOf(r.memberCode, r.period);
      const st = isPaid(r) ? `<span class="col-badge good">ชำระแล้ว</span>` : p ? `<span class="col-badge">พิมพ์แล้ว ${p.count > 1 ? `×${p.count}` : ""}</span>` : `<span class="col-badge warn">ยังไม่พิมพ์</span>`;
      return `<tr>${write ? `<td><input type="checkbox" data-k="${esc(k)}"${invSelected.has(k) ? " checked" : ""} aria-label="เลือก ${esc(r.memberCode)}"></td>` : ""}
        <td>${esc(r.memberCode)}</td><td><button type="button" class="col-link" data-person="${esc(r.memberCode)}" title="ดูรายละเอียดและใบแจ้งหนี้ย้อนหลัง">${esc(m.fullName)}</button></td><td>${esc(m.houseNo || "-")} ${villageText(vkey(m))}</td>
        <td class="r">${int(r.usage)}</td><td class="r">${baht(r.total)}${$("invFilter").value === "owing" ? `<br><small>${periodLabel(r.period)}</small>` : ""}</td><td class="r">${arr.length ? `<span class="col-warn">${baht(arr.reduce((s, x) => s + Number(x.total), 0))}</span>` : "-"}</td><td>${st}</td></tr>`;
    }).join("") || `<tr><td colspan="8" class="col-empty">ไม่มีรายการ${periods().length ? "" : " — ยังไม่มีการจดมิเตอร์ในแอปเจ้าหน้าที่"}</td></tr>`;
    $("invNote").textContent = list.length > 500 ? `แสดง 500 จาก ${int(list.length)} รายการ — "เลือกทั้งหมดที่แสดง" เลือกครบทุกรายการตามตัวกรอง` : `${int(list.length)} รายการ`;
    $("invAll").checked = list.length > 0 && list.every(r => invSelected.has(`${r.memberCode}|${r.period}`));
    $("invCount").textContent = invSelected.size;
    $("invPrint").disabled = !invSelected.size;
  }
  ["invPeriod", "invVillage", "invFilter"].forEach(id => $(id).addEventListener("change", () => { invSelected.clear(); renderInvoices(); }));
  $("invSearch").addEventListener("input", renderInvoices);
  $("invRows").addEventListener("change", e => {
    const k = e.target.dataset.k; if (!k) return;
    if (e.target.checked) invSelected.add(k); else invSelected.delete(k);
    $("invCount").textContent = invSelected.size; $("invPrint").disabled = !invSelected.size;
  });
  $("invAll").addEventListener("change", e => {
    invList().forEach(r => { const k = `${r.memberCode}|${r.period}`; if (e.target.checked) invSelected.add(k); else invSelected.delete(k); });
    renderInvoices();
  });
  $("invPrint").addEventListener("click", () => printInvoices([...invSelected]));
  async function printInvoices(keys) {
    const recs = keys.map(k => readings[k]).filter(Boolean);
    if (recs.length > 600 && !window.confirm(`จะพิมพ์ ${int(recs.length)} ใบ (กระดาษ A4 ประมาณ ${int(Math.ceil(recs.length / 6))} แผ่น) ต้องการพิมพ์ทั้งหมดหรือไม่?`)) return;
    const pages = [];
    // A4 แผ่นละ 6 ใบ (2 คอลัมน์ × 3 แถว ใบละ 105×99 มม.) แบบเดียวกับใบแจ้งค่าน้ำในแอปผู้ใช้น้ำ แต่พิมพ์หมึกดำสีเดียว
    for (let i = 0; i < recs.length; i += 6) pages.push(`<div class="pr-page pr-six">${recs.slice(i, i + 6).map(invoiceHtml).join("")}</div>`);
    await printPages(pages.join(""), "invoice");
    try { await api("/api/collect/printed", { keys }); await refresh(); msg(`บันทึกว่าพิมพ์ใบแจ้งหนี้แล้ว ${int(keys.length)} ใบ`); }
    catch (e) { msg("พิมพ์แล้ว แต่บันทึกสถานะไม่สำเร็จ: " + e.message, true); }
  }

  // รายละเอียดรายคน: ข้อมูลผู้ใช้น้ำ + ใบแจ้งหนี้ทุกรอบที่จดในระบบนี้ (เลือกพิมพ์ย้อนหลังได้)
  $("invRows").addEventListener("click", e => {
    const b = e.target.closest("[data-person]");
    if (b) openPerson(b.dataset.person);
  });
  function openPerson(code) {
    const m = byCode.get(code) || memberOf({ memberCode: code });
    const list = Object.values(readings).filter(r => r.memberCode === code).sort((a, b) => (a.period < b.period ? 1 : -1));
    const write = canWrite();
    const owing = owingOf(code);
    const rows = list.map(r => {
      const k = `${r.memberCode}|${r.period}`, bill = !r.baseline && Number(r.total) > 0, p = col.printed[k];
      const rc = activeReceipts().find(x => x.memberCode === code && x.period === r.period);
      const st = !bill ? "เลขตั้งต้น" : rc ? `<span class="reg-tag ok">ชำระแล้ว</span><br><small>${esc(rc.no)}</small>` : `<span class="reg-tag warn">ค้างชำระ</span>${p ? "<br><small>พิมพ์แล้ว</small>" : ""}`;
      return `<tr><td>${write && bill ? `<input type="checkbox" data-pk="${esc(k)}" aria-label="เลือกรอบ ${periodLabel(r.period)}">` : ""}</td><td>${periodLabel(r.period)}</td>
        <td class="r">${r.baseline ? "-" : int(r.prev)} → ${int(r.reading)}</td><td class="r">${r.baseline ? "-" : int(r.usage)}</td><td class="r">${bill ? baht(r.total) : "-"}</td><td>${st}</td></tr>`;
    }).join("");
    const body = `<dl class="reg-dl"><dt>ที่อยู่</dt><dd>บ้านเลขที่ ${esc(m.houseNo || "-")} ${esc(villageText(vkey(m)))}</dd>
        <dt>เลขมาตร</dt><dd>${esc(m.meterNo || "-")}</dd>
        <dt>ยอดค้างชำระรวม</dt><dd><b>฿${baht(owing.reduce((s, r) => s + Number(r.total), 0))}</b> (${int(owing.length)} รอบ)</dd></dl>
      <div class="reg-sec">ใบแจ้งหนี้ (ที่จดในระบบนี้ และที่ค้างจาก PrapaGo)</div>
      ${rows ? `<table class="reg-tbl"><thead><tr><th></th><th>รอบ</th><th class="r">เลขมิเตอร์</th><th class="r">ใช้น้ำ</th><th class="r">ยอด</th><th>สถานะ</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="reg-note">ยังไม่มีการจดมิเตอร์ของรายนี้</p>`}
      <p class="reg-note">รอบที่ชำระไปแล้วใน PrapaGo ไม่อยู่ในรายการนี้</p>`;
    const d = TKTRegistry.modal(`${esc(m.fullName)}<small>${esc(code)}</small>`, body,
      `<button type="button" class="reg-btn" data-info>ข้อมูลและกราฟการใช้น้ำ</button>${write ? `<button type="button" class="reg-btn pri" data-print disabled>พิมพ์ใบแจ้งหนี้ที่เลือก</button>` : ""}`);
    const picked = () => [...d.ov.querySelectorAll("[data-pk]:checked")].map(x => x.dataset.pk);
    const btn = d.ov.querySelector("[data-print]");
    d.ov.addEventListener("change", () => { if (btn) btn.disabled = !picked().length; });
    if (btn) btn.addEventListener("click", () => { const keys = picked(); d.close(); printInvoices(keys); });
    d.ov.querySelector("[data-info]").addEventListener("click", () => { d.close(); TKTRegistry.openDetail(code); });
  }

  function header(title, right) {
    return `<div class="pr-head"><img src="images/tkt_logo.png" alt=""><div><b>${ORG.name}</b><span>${ORG.division} · ${ORG.district} ${ORG.province}</span></div>
      <div class="pr-title">${title}${right ? `<small>${right}</small>` : ""}</div></div>`;
  }
  function memberBlock(m, code) {
    return `<table class="pr-kv"><tr><th>ชื่อผู้ใช้น้ำ</th><td>${esc(m.fullName || "-")}</td><th>เลขสมาชิก</th><td>${esc(code)}</td></tr>
      <tr><th>ที่อยู่</th><td>บ้านเลขที่ ${esc(m.houseNo || "-")} ${esc(villageText(vkey(m)))}${m.route ? ` (${esc(m.route)})` : ""}</td><th>เลขมาตร</th><td>${esc(m.meterNo || "-")}</td></tr></table>`;
  }
  // ใบแจ้งหนี้ = รูปแบบใบแจ้งค่าน้ำของแอปผู้ใช้น้ำ (js/billing.js billSheet) ย่อเหลือ 105×99 มม. และพิมพ์ขาวดำ (หมึกดำอย่างเดียว ไม่มีพื้นสี)
  function invoiceHtml(rec) {
    const m = memberOf(rec), a = splitAmount(rec);
    const rc = activeReceipts().find(x => x.memberCode === rec.memberCode && x.period === rec.period);
    // 1 ใบ = 1 เดือน: ยอดบนใบเป็นของรอบนี้เท่านั้น เดือนอื่นที่ค้างบอกแค่จำนวนเดือน (มีใบแยกของตัวเอง)
    const others = owingOf(rec.memberCode).filter(x => x.period !== rec.period).length;
    const grand = round2(a.total);
    const [y, mo] = String(rec.period).split("-").map(Number), ref2 = `${y + 543}${String(mo).padStart(2, "0")}`;
    const addr = `บ้านเลขที่ ${m.houseNo || "-"} ${villageText(vkey(m))}`;
    return `<article class="b6">
      <header class="b6-head">
        <img src="images/tkt_logo.png" alt="">
        <div class="b6-org"><b>${ORG.name}</b><span>${ORG.division} · ${ORG.district} ${ORG.province}</span></div>
        <div class="b6-title"><b>ใบแจ้งค่าน้ำประปา</b><span>WATER BILL</span><span>เลขที่ ${esc(ref2)}-${esc(rec.memberCode)}</span></div>
      </header>
      <section class="b6-tiles">
        <div class="b6-tile total"><span>${rc ? "ชำระแล้ว ไม่ต้องชำระซ้ำ" : "ยอดที่ต้องชำระ"}</span><b>฿${baht(grand)}</b></div>
        <div class="b6-tile"><span>ชำระภายใน</span><b>${!rc && dueOf(rec) < new Date() ? "เกินกำหนดแล้ว" : thaiDateShort(dueOf(rec))}</b></div>
        <div class="b6-tile"><span>รอบบิล</span><b>${periodLabel(rec.period)}</b></div>
      </section>
      <section class="b6-info">
        <div class="b6-card"><h3>ผู้ใช้น้ำ</h3><p class="b6-name">${esc(m.fullName || "-")}</p><p>${esc(addr)}</p>
          <p>เลขผู้ใช้น้ำ <b>${esc(rec.memberCode)}</b> · มาตร <b>${esc(m.meterNo || "-")}</b></p></div>
        <div class="b6-card b6-meter"><h3>การจดมาตร <small>${thaiDateShort(rec.at)}</small></h3>
          <div class="b6-read"><div><span>ครั้งก่อน</span><b>${int(rec.prev)}</b></div><i>→</i><div><span>ครั้งนี้</span><b>${int(rec.reading)}</b></div></div>
          <div class="b6-use">ใช้น้ำ <b>${int(rec.usage)}</b> ลบ.ม.</div></div>
      </section>
      <table class="b6-table">
        <thead><tr><th>รายการ</th><th class="r">จำนวนเงิน</th></tr></thead>
        <tbody>
          <tr><td>ค่าน้ำ ${int(rec.usage)} ลบ.ม. × ${WATER_RATE} บาท</td><td class="r">${baht(a.water)}</td></tr>
          ${a.meterFee ? `<tr><td>ค่ารักษามาตรวัดน้ำ</td><td class="r">${baht(a.meterFee)}</td></tr>` : ""}
        </tbody>
        <tfoot><tr><td>${rc ? `ชำระแล้ว · ใบเสร็จ ${esc(rc.no)}` : `ค่าน้ำประจำเดือน ${periodLabel(rec.period)}`} <small>(${bahtText(grand)})</small></td><td class="r">${baht(grand)}</td></tr></tfoot>
      </table>
      <footer class="b6-foot">
        <div class="b6-pay">${rc ? "<b>รอบนี้ชำระเงินแล้ว ไม่ต้องชำระซ้ำ</b>" : `<b>ชำระที่${ORG.division} ${ORG.name}</b> ในวันและเวลาราชการ · กรุณานำใบนี้มาด้วย`}</div>
        <div>${others ? `<b>ยังมีบิลเดือนอื่นค้างชำระอีก ${int(others)} เดือน</b> (แยกใบ ไม่รวมในยอดนี้) · ` : ""}เอกสารนี้เป็นใบแจ้งค่าน้ำ ไม่ใช่ใบเสร็จรับเงิน</div>
      </footer>
    </article>`;
  }

  // ---------------------------------------------------------------------------
  // รับชำระเงิน
  // ---------------------------------------------------------------------------
  let payMember = null;
  $("paySearch").addEventListener("input", () => {
    const q = norm($("paySearch").value).split(" ").filter(Boolean);
    if (!q.length) { $("payResults").innerHTML = ""; return; }
    const owing = owingBy;
    const found = customers.filter(c => { const hay = norm(`${c.memberCode} ${c.fullName} ${c.houseNo} ม.${c.villageNo} ${c.tambon || ""} ${c.villageKey || ""} ${c.meterNo}`); return q.every(w => hay.includes(w)); }).slice(0, 30);
    $("payResults").innerHTML = found.map(c => `<button type="button" data-code="${esc(c.memberCode)}" class="${payMember && payMember.memberCode === c.memberCode ? "on" : ""}">
      <b>${esc(c.memberCode)}</b> ${esc(c.fullName)} <small>${esc(c.houseNo || "-")} ${villageText(vkey(c))}</small>${c.cancelled ? '<span class="col-badge bad">ยกเลิก</span>' : ""}${owing.has(c.memberCode) ? `<span class="col-badge warn">ค้างชำระ</span>` : ""}</button>`).join("") ||
      `<p class="col-empty">ไม่พบ</p>`;
  });
  $("payResults").addEventListener("click", e => {
    const b = e.target.closest("button[data-code]"); if (!b) return;
    payMember = byCode.get(b.dataset.code);
    $("payResults").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    renderPayMember();
  });
  function renderPayMember() {
    const box = $("payMember");
    if (!payMember) { box.innerHTML = `<p class="col-empty">เลือกผู้ใช้น้ำจากช่องค้นหา</p>`; return; }
    const m = payMember;
    const unpaid = owingOf(m.memberCode);
    const paid = activeReceipts().filter(r => r.memberCode === m.memberCode).sort((a, b) => (a.issuedAt < b.issuedAt ? 1 : -1)).slice(0, 6);
    const methods = Object.entries(col.methods).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
    box.innerHTML = `<h3><i class="fas fa-user"></i> ${esc(m.fullName)} <small>${esc(m.memberCode)} · บ้านเลขที่ ${esc(m.houseNo || "-")} ${villageText(vkey(m))} · มาตร ${esc(m.meterNo || "-")}</small></h3>
      ${unpaid.length ? `<p class="col-hint"><b>ค้างรวม ${int(unpaid.length)} รอบ ฿${baht(sumTotal(unpaid))}</b></p><table class="col-table"><thead><tr><th>รอบบิล</th><th class="r">ใช้น้ำ</th><th class="r">จำนวนเงิน</th><th>วิธีชำระ</th><th></th></tr></thead><tbody>
        ${unpaid.map(r => `<tr><td>${periodLabel(r.period)}</td><td class="r">${int(r.usage)}</td><td class="r"><b>${baht(r.total)}</b></td>
          <td><select data-method="${r.period}" aria-label="วิธีชำระ รอบ ${periodLabel(r.period)}">${methods}</select></td>
          <td>${canWrite() ? `<button type="button" class="col-btn primary" data-pay="${r.period}">ยืนยันรับเงิน</button>` : ""}</td></tr>`).join("")}
        </tbody></table>
        <p class="col-hint">ชำระหลายรอบ = ออกใบเสร็จแยกรอบละ 1 ใบ · กด "ยืนยันรับเงิน" สองครั้งเพื่อยืนยัน แล้วใบเสร็จจะเปิดให้พิมพ์ทันที</p>`
        : `<p class="col-empty"><i class="fas fa-circle-check"></i> ไม่มียอดค้างชำระ${bills().some(r => r.memberCode === m.memberCode) ? "" : " (ยังไม่มีค่าที่จดมิเตอร์ในระบบ)"}</p>`}
      ${paid.length ? `<h4>ใบเสร็จล่าสุด</h4><div class="col-rows">${paid.map(r => `<div class="col-row"><span>${esc(r.no)} · ${periodLabel(r.period)}</span><b>฿${baht(r.amount)}</b>
        <button type="button" class="col-link" data-reprint="${esc(r.no)}">พิมพ์ซ้ำ</button></div>`).join("")}</div>` : ""}`;
  }
  $("payMember").addEventListener("click", async e => {
    const re = e.target.closest("[data-reprint]");
    if (re) return printReceipt(col.receipts[re.dataset.reprint]);
    const btn = e.target.closest("button[data-pay]"); if (!btn) return;
    if (btn.dataset.armed !== "1") {
      btn.dataset.armed = "1"; btn.textContent = "กดอีกครั้งเพื่อยืนยัน"; btn.classList.add("armed");
      setTimeout(() => { if (btn.isConnected && btn.dataset.armed === "1") { btn.dataset.armed = ""; btn.textContent = "ยืนยันรับเงิน"; btn.classList.remove("armed"); } }, 4000);
      return;
    }
    btn.disabled = true;
    const period = btn.dataset.pay, method = $("payMember").querySelector(`select[data-method="${period}"]`).value;
    try {
      const out = await api("/api/collect/receipts", { memberCode: payMember.memberCode, period, method });
      await refresh();
      msg(`ออกใบเสร็จ ${out.receipt.no} จำนวน ฿${baht(out.receipt.amount)} แล้ว`);
      printReceipt(out.receipt);
    } catch (err) { msg(err.message, true); btn.disabled = false; }
  });

  function renderPayToday() {
    const list = Object.values(col.receipts).filter(r => r.date === col.today).sort((a, b) => b.seq - a.seq);
    const act = list.filter(r => r.status === "active");
    $("payTodaySum").textContent = `${int(act.length)} ใบ · ฿${baht(act.reduce((s, r) => s + r.amount, 0))}`;
    $("payToday").innerHTML = list.map(r => `<tr class="${r.status !== "active" ? "off" : ""}"><td>${esc(r.no)}</td><td>${time(r.issuedAt)}</td><td>${esc(r.memberCode)} ${esc(r.memberName)}</td>
      <td>${periodLabel(r.period)}</td><td class="r">${baht(r.amount)}</td><td>${esc(col.methods[r.method] || r.method)}</td><td>${esc(r.byName || r.by)}</td>
      <td>${r.status !== "active" ? `<span class="col-badge bad" title="${esc(r.cancelReason)}">ยกเลิก</span>` : r.remitNo ? `<span class="col-badge good">นำส่งแล้ว</span>` : `<span class="col-badge">รอนำส่ง</span>`}</td>
      <td class="nowrap"><button type="button" class="col-link" data-reprint="${esc(r.no)}">พิมพ์ซ้ำ</button>
        ${canWrite() && r.status === "active" && !r.remitNo ? `<button type="button" class="col-link bad" data-cancel="${esc(r.no)}">ยกเลิก</button>` : ""}</td></tr>`).join("") ||
      `<tr><td colspan="9" class="col-empty">วันนี้ยังไม่มีใบเสร็จ</td></tr>`;
  }
  $("payToday").addEventListener("click", async e => {
    const re = e.target.closest("[data-reprint]");
    if (re) return printReceipt(col.receipts[re.dataset.reprint]);
    const c = e.target.closest("[data-cancel]"); if (!c) return;
    const reason = window.prompt(`ยกเลิกใบเสร็จ ${c.dataset.cancel}\nระบุเหตุผล (เช่น ออกผิดราย / ยอดผิด):`);
    if (!reason) return;
    try { await api("/api/collect/receipts/cancel", { no: c.dataset.cancel, reason }); await refresh(); msg(`ยกเลิกใบเสร็จ ${c.dataset.cancel} แล้ว`); }
    catch (err) { msg(err.message, true); }
  });

  function receiptHtml(r, copy) {
    const m = byCode.get(r.memberCode) || { fullName: r.memberName, houseNo: r.houseNo, villageNo: r.villageNo, villageKey: r.villageKey, meterNo: r.meterNo };
    return `<div class="pr-doc">
      ${header("ใบเสร็จรับเงิน", copy)}
      <div class="pr-no"><span>เลขที่ <b>${esc(r.no)}</b></span><span>วันที่ <b>${thaiDate(r.issuedAt)}</b> เวลา ${time(r.issuedAt)} น.</span></div>
      ${memberBlock(m, r.memberCode)}
      <table class="pr-grid"><thead><tr><th>รอบบิล</th><th>เลขครั้งก่อน</th><th>เลขครั้งนี้</th><th>ใช้น้ำ (ลบ.ม.)</th><th>วิธีชำระ</th></tr></thead>
        <tbody><tr><td>${periodLong(r.period)}</td><td>${int(r.prev)}</td><td>${int(r.reading)}</td><td>${int(r.usage)}</td><td>${esc(col.methods[r.method] || r.method)}</td></tr></tbody></table>
      <table class="pr-money">
        <tr><td>ค่าน้ำประปา ${int(r.usage)} ลบ.ม. × ${WATER_RATE} บาท</td><td>${baht(r.water)}</td></tr>
        ${r.meterFee ? `<tr><td>ค่ารักษามาตร</td><td>${baht(r.meterFee)}</td></tr>` : ""}
        <tr class="grand"><td>รวมเงิน <small>(${bahtText(r.amount)})</small></td><td>${baht(r.amount)}</td></tr>
      </table>
      ${r.status !== "active" ? `<div class="pr-void">ยกเลิก</div>` : ""}
      <div class="pr-sign"><div>(ลงชื่อ)..............................................ผู้รับเงิน<br>( ${esc(r.byName || r.by)} )</div></div>
    </div>`;
  }
  const printReceipt = r => r && printPages(`<div class="pr-page pr-half2">${receiptHtml(r, "ต้นฉบับ")}<div class="pr-cut">✂ ตัดตามเส้น</div>${receiptHtml(r, "สำเนา")}</div>`, "receipt");

  // ---------------------------------------------------------------------------
  // นำส่งเงินประจำวัน
  // ---------------------------------------------------------------------------
  const remitPick = new Set();
  let remitPickInit = "";
  function remitCandidates() {
    const d = $("remitDate").value || col.today, older = $("remitOlder").checked;
    return activeReceipts().filter(r => !r.remitNo && (r.date === d || (older && r.date < d))).sort((a, b) => (a.issuedAt || "").localeCompare(b.issuedAt || "") || a.seq - b.seq);
  }
  function renderRemit() {
    if (!$("remitDate").value) $("remitDate").value = col.today;
    try { if (!$("remitPosition").value) $("remitPosition").value = localStorage.getItem("tkt.collect.position") || ""; } catch (e) { /* ไม่เป็นไร */ }
    const list = remitCandidates();
    const sig = list.map(r => r.no).join(",") + $("remitDate").value + $("remitOlder").checked;
    if (sig !== remitPickInit) { remitPick.clear(); list.forEach(r => remitPick.add(r.no)); remitPickInit = sig; }
    $("remitRows").innerHTML = list.map(r => `<tr><td><input type="checkbox" data-no="${esc(r.no)}"${remitPick.has(r.no) ? " checked" : ""} aria-label="เลือก ${esc(r.no)}"></td>
      <td>${esc(r.no)}</td><td>${thaiDateShort(r.date + "T12:00:00")}</td><td>${esc(r.memberCode)} ${esc(r.memberName)}</td><td>${esc(col.methods[r.method])}</td><td>${esc(r.byName || r.by)}</td><td class="r">${baht(r.amount)}</td></tr>`).join("") ||
      `<tr><td colspan="7" class="col-empty">ไม่มีใบเสร็จที่รอนำส่ง${$("remitOlder").checked ? "" : "ของวันนี้"}</td></tr>`;
    const chosen = list.filter(r => remitPick.has(r.no));
    const totals = {};
    chosen.forEach(r => { totals[r.method] = (totals[r.method] || 0) + r.amount; });
    $("remitSum").innerHTML = chosen.length ? `<span>เลือก <b>${int(chosen.length)}</b> ใบ</span>` +
      Object.entries(totals).map(([k, v]) => `<span>${esc(col.methods[k])} <b>฿${baht(v)}</b></span>`).join("") +
      `<span class="grand">รวม <b>฿${baht(chosen.reduce((s, r) => s + r.amount, 0))}</b></span>` : "";
    $("remitAll").checked = list.length > 0 && chosen.length === list.length;
    $("remitCreate").disabled = !chosen.length;
  }
  ["remitDate", "remitOlder"].forEach(id => $(id).addEventListener("change", renderRemit));
  $("remitPosition").addEventListener("change", e => { try { localStorage.setItem("tkt.collect.position", e.target.value.trim()); } catch (x) { /* ไม่เป็นไร */ } });
  $("remitRows").addEventListener("change", e => { const n = e.target.dataset.no; if (!n) return; if (e.target.checked) remitPick.add(n); else remitPick.delete(n); renderRemit(); });
  $("remitAll").addEventListener("change", e => { remitCandidates().forEach(r => (e.target.checked ? remitPick.add(r.no) : remitPick.delete(r.no))); renderRemit(); });
  $("remitCreate").addEventListener("click", async () => {
    const nos = remitCandidates().filter(r => remitPick.has(r.no)).map(r => r.no);
    const total = nos.reduce((s, n) => s + col.receipts[n].amount, 0);
    if (!window.confirm(`สร้างใบนำส่งเงิน ${int(nos.length)} ใบเสร็จ รวม ${baht(total)} บาท?\nสร้างแล้วใบเสร็จเหล่านี้จะยกเลิกไม่ได้ (ต้องให้ผู้พัฒนาระบบยกเลิกใบนำส่งก่อน)`)) return;
    $("remitCreate").disabled = true;
    try {
      const out = await api("/api/collect/remittances", { receipts: nos, position: $("remitPosition").value });
      await refresh();
      msg(`สร้างใบนำส่ง ${out.remittance.no} รวม ฿${baht(out.remittance.total)} แล้ว`);
      printRemittance(out.remittance);
    } catch (err) { msg(err.message, true); renderRemit(); }
  });
  function renderRemitHistory() {
    const list = Object.values(col.remittances).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 60);
    $("remitHistory").innerHTML = list.map(t => `<tr class="${t.status !== "active" ? "off" : ""}"><td>${esc(t.no)}</td><td>${thaiDateShort(t.createdAt)} ${time(t.createdAt)}</td><td>${esc(t.byName || t.by)}</td>
      <td class="r">${int(t.receipts.length)}</td><td class="r">${baht(t.total)}</td>
      <td>${t.status === "active" ? `<span class="col-badge good">ใช้งาน</span>` : `<span class="col-badge bad" title="${esc(t.cancelReason)}">ยกเลิก</span>`}</td>
      <td class="nowrap"><button type="button" class="col-link" data-print="${esc(t.no)}">พิมพ์</button>
        ${me.role === "admin" && t.status === "active" ? `<button type="button" class="col-link bad" data-cancel="${esc(t.no)}">ยกเลิก</button>` : ""}</td></tr>`).join("") ||
      `<tr><td colspan="7" class="col-empty">ยังไม่มีใบนำส่ง</td></tr>`;
  }
  $("remitHistory").addEventListener("click", async e => {
    const p = e.target.closest("[data-print]");
    if (p) return printRemittance(col.remittances[p.dataset.print]);
    const c = e.target.closest("[data-cancel]"); if (!c) return;
    const reason = window.prompt(`ยกเลิกใบนำส่ง ${c.dataset.cancel} (ใบเสร็จในใบนี้จะกลับเป็น "รอนำส่ง")\nระบุเหตุผล:`);
    if (!reason) return;
    try { await api("/api/collect/remittances/cancel", { no: c.dataset.cancel, reason }); await refresh(); msg(`ยกเลิกใบนำส่ง ${c.dataset.cancel} แล้ว`); }
    catch (err) { msg(err.message, true); }
  });

  // แบบฟอร์มใบนำส่งเงิน (ตามแบบที่ส่งกองคลัง) — หน้าละ 20 รายการ ส่วนสรุป + ลงชื่ออยู่หน้าสุดท้าย
  function printRemittance(t) {
    if (!t) return;
    const rows = t.receipts.map(n => col.receipts[n]).filter(Boolean);
    const PER = 20, chunks = [];
    for (let i = 0; i < rows.length; i += PER) chunks.push(rows.slice(i, i + PER));
    if (!chunks.length) chunks.push([]);
    const summaryOwnPage = chunks[chunks.length - 1].length > 11;
    const pageCount = chunks.length + (summaryOwnPage ? 1 : 0);
    const printed = new Date();
    const pd = `${String(printed.getDate()).padStart(2, "0")}/${String(printed.getMonth() + 1).padStart(2, "0")}/${printed.getFullYear() + 543} ${time(printed)}`;
    const top = page => `<div class="rm-top"><div>วันที่พิมพ์ : ${pd}<br>${ORG.district}<br>${ORG.province}</div>
      <div class="r">หน้า : ${page} / ${pageCount}<br><b>เลขที่</b> ${esc(t.no)}<br><b>วันที่</b> ${thaiDate(t.createdAt)}</div></div>
      <h1 class="rm-title">${ORG.name}<br>ใบนำส่งเงิน</h1>`;
    const T = t.totals || {};
    const summary = `<div class="rm-total"><span>รวม</span><b>${baht(t.total)}</b></div>
      <table class="rm-sum">
        <tr><th>จำนวนใบเสร็จรับเงินทั้งหมด</th><td class="c">${int(rows.length)}</td><td class="c">ใบ</td><th>ยอดเงินสด</th><td class="r">${baht(T.cash)}</td><td></td></tr>
        <tr><th>จำนวนหลักฐานการรับเงินทั้งหมด</th><td class="c">0</td><td class="c">ใบ</td><th>ยอดเช็ค</th><td class="r">${baht(T.cheque)}</td><td></td></tr>
        <tr><th></th><td></td><td></td><th>ยอดเงินแคชเชียร์เช็ค</th><td class="r">${baht(T.cashier)}</td><td></td></tr>
        <tr><th colspan="4">ยอดตั๋วแลกเงิน</th><td class="r">${baht(T.moneyorder)}</td><td></td></tr>
        <tr><th colspan="4">ยอดเงินโอนผ่านธนาคาร/EDC</th><td class="r">${baht(T.transfer)}</td><td></td></tr>
        <tr><th colspan="4">รวมรับ</th><td class="r"><b>${baht(t.total)}</b></td><td></td></tr>
        <tr><th colspan="6" class="l">ตัวอักษร (${bahtText(t.total)})</th></tr>
      </table>
      <div class="rm-sign">
        <div><b>ผู้นำส่งเงิน</b><p>(ลงชื่อ)..................................................</p><p>( ${esc(t.byName || t.by)} )</p><p>${esc(t.position || "..................................................")}</p><p>หน่วยงาน ${ORG.division}</p></div>
        <div><b>ผู้รับเงิน</b><p>(ลงชื่อ)..................................................</p><p>(..................................................)</p><p>..................................................</p></div>
      </div>
      ${t.status !== "active" ? `<div class="pr-void">ยกเลิก</div>` : ""}`;
    const pages = chunks.map((list, i) => {
      const last = i === chunks.length - 1;
      return `<div class="pr-page rm">${top(i + 1)}
        ${i === 0 ? `<p class="rm-intro">ข้าพเจ้า ${esc(t.byName || t.by)} ขอนำส่งเงินพร้อมสำเนาใบเสร็จรับเงินตามรายการต่อไปนี้</p>` : ""}
        <table class="rm-list"><thead><tr><th>ลำดับ</th><th>ประเภทเงิน</th><th>รหัสบัญชี</th><th>เลขที่ใบเสร็จรับเงิน/<br>หลักฐานการรับเงิน</th><th>จำนวนเงิน<br>(บาท)</th><th>หมายเหตุ</th></tr></thead>
        <tbody>${list.map((r, j) => `<tr><td class="c">${i * PER + j + 1}</td><td>${esc(t.accountName || "รายได้จากประปา")}</td><td class="c">${esc(t.accountCode)}</td><td class="c">${esc(r.no)}</td><td class="r">${baht(r.amount)}</td><td>${r.method === "cash" ? "" : esc(col.methods[r.method])}</td></tr>`).join("")}</tbody></table>
        ${last && !summaryOwnPage ? summary : ""}</div>`;
    });
    if (summaryOwnPage) pages.push(`<div class="pr-page rm">${top(pageCount)}${summary}</div>`);
    printPages(pages.join(""), "remit");
  }

  // ---------------------------------------------------------------------------
  // พิมพ์: ใส่เนื้อหาใน #printArea แล้วใช้การพิมพ์ของเบราว์เซอร์ (เลือก "บันทึกเป็น PDF" ได้)
  // ---------------------------------------------------------------------------
  function printPages(html, kind) {
    const area = $("printArea");
    area.className = `print-${kind}`;
    area.innerHTML = html;
    document.body.classList.add("printing");
    return new Promise(resolve => {
      const imgs = [...area.querySelectorAll("img")].filter(i => !i.complete);
      Promise.all(imgs.map(i => new Promise(r => { i.onload = i.onerror = r; }))).then(() => {
        const done = () => { window.removeEventListener("afterprint", done); document.body.classList.remove("printing"); area.innerHTML = ""; resolve(); };
        window.addEventListener("afterprint", done);
        setTimeout(() => window.print(), 50);
      });
    });
  }

  // ---------------------------------------------------------------------------
  // ตั้งค่า (ผู้พัฒนาระบบ)
  // ---------------------------------------------------------------------------
  function renderSettings() {
    const f = $("setForm"), s = col.settings;
    ["accountCode", "accountName", "receiptPrefix", "remitPrefix"].forEach(k => { if (document.activeElement !== f[k]) f[k].value = s[k] || ""; });
    const nx = col.next;
    $("setNextHint").textContent = nx && nx.receiptNo ? `เลขที่จะออกถัดไป: ใบเสร็จ ${nx.receiptNo} · ใบนำส่ง ${nx.remitNo}` : "";
    const g = col.google || {}, last = g.last || {};
    $("googleStatus").textContent = !g.configured ? "ยังไม่ได้ตั้งค่า" :
      `ตั้งค่าแล้ว · ส่งล่าสุด ${last.at ? new Date(last.at).toLocaleString("th-TH") : "–"} ${last.ok === false ? `✘ ${last.error}` : last.ok ? `✔ (${int(last.sent)} รายการ)` : ""}`;
  }
  $("setForm").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, body = Object.fromEntries(new FormData(f));
    ["nextReceipt", "nextRemit"].forEach(k => { body[k] = body[k] ? Number(body[k]) : undefined; });
    try {
      const out = await api("/api/collect/settings", body);
      f.nextReceipt.value = ""; f.nextRemit.value = "";
      await refresh();
      msg(`บันทึกแล้ว · ใบเสร็จถัดไป ${out.next.receiptNo || out.next.receipt} · ใบนำส่งถัดไป ${out.next.remitNo || out.next.remit}`);
    } catch (err) { msg(err.message, true); }
  });
  $("importForm").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector("button"), status = $("importStatus"), body = {};
    btn.disabled = true;
    status.textContent = "กำลังส่งข้อมูล…";
    try {
      for (const name of ["register", "arrears"]) {
        const file = f[name].files[0];
        if (file) body[name] = JSON.parse(await file.text());
      }
      const out = await api("/api/collect/import", body);
      status.textContent = [
        out.members != null ? `ทะเบียน ${int(out.members)} ราย` : "",
        out.bills != null ? `ยอดค้าง ${int(out.bills)} ใบ ฿${baht(out.total)}` : "",
        out.unknown ? `⚠ ยอดค้าง ${int(out.unknown)} ใบไม่ตรงกับทะเบียน (นำเข้าทะเบียนชุดเดียวกันด้วย)` : "",
        out.overlap ? `จดในระบบนี้ซ้ำรอบกับ PrapaGo ${int(out.overlap)} ราย (ยอดต่างกัน ${int(out.differ)} ราย) ระบบใช้ยอดของ PrapaGo${out.differ ? ": " + out.differKeys.map(k => k.split("|")[0]).join(", ") : ""}` : ""
      ].filter(Boolean).join(" · ") + " — โหลดหน้าใหม่เพื่อดูข้อมูล";
      f.reset();
    } catch (err) {
      status.textContent = "นำเข้าไม่สำเร็จ: " + (err instanceof SyntaxError ? "ไฟล์ไม่ใช่ JSON" : err.message);
    }
    btn.disabled = false;
  });
  $("googleForm").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target;
    try {
      const out = await api("/api/collect/google", { url: f.url.value.trim(), token: f.token.value, test: true });
      f.token.value = "";
      await refresh();
      msg(out.last && out.last.ok === false ? `บันทึกแล้ว แต่ส่งไม่สำเร็จ: ${out.last.error}` : "บันทึกแล้ว ส่งข้อมูลขึ้น Google Sheet สำเร็จ", out.last && out.last.ok === false);
    } catch (err) { msg(err.message, true); }
  });
  $("googleResend").addEventListener("click", async () => {
    try { const out = await api("/api/collect/google", { test: true, all: true }); await refresh(); msg(out.last.ok ? `ส่งทั้งหมด ${int(out.last.sent)} รายการแล้ว` : `ส่งไม่สำเร็จ: ${out.last.error}`, !out.last.ok); }
    catch (err) { msg(err.message, true); }
  });

  // ---------------------------------------------------------------------------
  async function refresh() {
    await load();
    render();
  }

  window.TKTAuth.ready(async user => {
    me = user;
    document.body.classList.toggle("can-write", canWrite());
    document.body.classList.toggle("is-admin", user.role === "admin");
    $("dashPeriod").addEventListener("change", renderDash);
    try { await load(); } catch (e) { msg("โหลดข้อมูลไม่สำเร็จ: " + e.message, true); }
    let start = "dash";
    try { start = localStorage.getItem("tkt.collect.tab") || "dash"; } catch (e) { /* ไม่เป็นไร */ }
    const t = tabs.find(x => x.dataset.tab === start && getComputedStyle(x).display !== "none");
    showTab(t ? start : "dash");
    // อัปเดตแดชบอร์ดเองทุก 60 วินาที (ไม่รีเฟรชระหว่างกรอก/เลือกรายการ)
    setInterval(async () => {
      if (document.hidden || document.body.classList.contains("printing")) return;
      const tab = tabs.find(x => x.getAttribute("aria-selected") === "true").dataset.tab;
      if (tab !== "dash") return;
      try { await refresh(); } catch (e) { /* ลองใหม่รอบหน้า */ }
    }, 60_000);
  });

  // ให้รายงาน (js/collect-reports.js) ใช้ข้อมูลที่โหลดไว้แล้ว — อ่านอย่างเดียว
  window.TKTCollectData = {
    get: () => ({ readings, col, customers, byCode, me, loadedAt }),
    fmt: { esc, baht, int, periodLabel, thaiDateShort, time, villageText },
    ORG, msg, showTab, printPages, refresh,
    owing: code => { indexPaid(); const l = owingOf(code); return { count: l.length, total: sumTotal(l) }; }
  };
  window.TKTCollect = { bahtText };   // ใช้ทดสอบ
})();
