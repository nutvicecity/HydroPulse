/**
 * TKT Water Smart System - หน้าจัดเก็บค่าน้ำประปา (web/collect.html)
 *
 *   แดชบอร์ด        ยอดแจ้งหนี้/เก็บได้/ค้างของรอบ แยกหมู่ วิธีชำระ ผู้รับเงิน + ยอดวันนี้ + 14 วันล่าสุด
 *   ใบแจ้งหนี้      พิมพ์ที่สำนักงาน (A4 แผ่นละ 2 ใบ A5) จากค่าที่เจ้าหน้าที่จดในแอป — ยังไม่มีเครื่องพิมพ์พกพา
 *   รับชำระเงิน     ค้นหาผู้ใช้น้ำ → ยืนยันรับเงิน (กด 2 ครั้ง) → เซิร์ฟเวอร์ออกเลขใบเสร็จ → พิมพ์ใบเสร็จ (ต้นฉบับ + สำเนา)
 *   นำส่งเงิน       รวมใบเสร็จของวันเป็นใบนำส่งเงิน (แบบฟอร์มเดียวกับที่ส่งกองคลัง) → พิมพ์
 *
 * บทบาท: admin ทุกอย่าง · collector ทุกอย่างยกเว้นตั้งค่า/ยกเลิกใบนำส่ง · director ดูอย่างเดียว
 * เซิร์ฟเวอร์ตรวจสิทธิ์ทุกคำขอ (tools/local-server.mjs + tools/collect.mjs) — ไฟล์นี้แค่ซ่อนปุ่ม
 */
(() => {
  // ข้อมูลหน่วยงานมาจากหน้า ตั้งค่า > ข้อมูลหน่วยงาน (js/org.js) — ค่าดิบ ใส่ในเอกสารต้อง esc() ทุกครั้ง
  const ORG = {
    get name() { return TKTOrg.get().name || "(ยังไม่ได้ตั้งค่าหน่วยงาน)"; },
    get division() { return TKTOrg.get().division; },
    get district() { return TKTOrg.get().district; },
    get province() { return TKTOrg.get().province; }
  };
  // อัตราค่าน้ำ/วันครบกำหนดตั้งที่ ตั้งค่า > ข้อมูลหน่วยงาน (js/org.js) เริ่มที่ 0
  const WATER_RATE_NOW = () => TKTOrg.get().waterRate;
  const DUE_DAYS_NOW = () => TKTOrg.get().dueDays;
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
  const villageText = v => (v ? `ม.${v}` : "-");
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
  let loadedAt = null;

  async function api(path, body) {
    const res = await fetch(path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
    if (!out.ok) throw new Error(out.error || "เกิดข้อผิดพลาด");
    return out;
  }
  async function load() {
    const [r, c] = await Promise.all([api("/api/doc/readings"), api("/api/collect")]);
    readings = (r.data && r.data.records) || {};
    col = c;
    loadedAt = new Date();
  }

  const canWrite = () => me && (me.role === "admin" || me.role === "collector");
  const activeReceipts = () => Object.values(col.receipts).filter(r => r.status === "active");
  const memberOf = rec => byCode.get(rec.memberCode) || { memberCode: rec.memberCode, fullName: rec.memberName || rec.memberCode };
  const bills = () => Object.values(readings).filter(r => !r.baseline && Number(r.total) > 0);
  const paidKey = new Set();
  function indexPaid() {
    paidKey.clear();
    activeReceipts().forEach(r => paidKey.add(`${r.memberCode}|${r.period}`));
  }
  const isPaid = rec => paidKey.has(`${rec.memberCode}|${rec.period}`);
  const periods = () => [...new Set(Object.values(readings).map(r => r.period))].sort().reverse();
  // ค้างชำระรอบก่อนหน้ารอบนี้ (ยังไม่มีใบเสร็จ)
  const arrearsOf = (memberCode, period) => bills().filter(r => r.memberCode === memberCode && r.period < period && !isPaid(r)).sort((a, b) => (a.period < b.period ? -1 : 1));
  const dueOf = rec => new Date(new Date(rec.at).getTime() + DUE_DAYS_NOW() * 86_400_000);
  function splitAmount(rec) {
    const total = round2(Number(rec.total) || 0), water = Math.min(total, (Number(rec.usage) || 0) * WATER_RATE_NOW());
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
    else if (name === "paysum") renderPaySum();
    else if (name === "reports") { if (window.TKTReports) TKTReports.render(); }
    else if (name === "settings") renderSettings();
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
      kpi("fa-users", "ผู้ใช้น้ำในทะเบียน", int(customers.length), `จดมิเตอร์แล้ว ${int(recs.length)} ราย`),
      kpi("fa-file-invoice", "ยอดแจ้งหนี้", `฿${baht(billedSum)}`, `${int(billed.length)} ใบ · พิมพ์แล้ว ${int(printed)}`),
      kpi("fa-hand-holding-dollar", "เก็บได้", `฿${baht(paidSum)}`, `${int(rc.length)} ใบเสร็จ`, "good"),
      kpi("fa-hourglass-half", "ค้างชำระ", `฿${baht(billedSum - paidSum)}`, `${int(billed.length - rc.length)} ราย`, "warn"),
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
    customers.forEach(c => { v(c.villageNo || "").members++; });
    recs.forEach(r => { const x = v(memberOf(r).villageNo || ""); x.read++; if (!r.baseline) x.billed += Number(r.total) || 0; });
    rc.forEach(r => { v(memberOf(r).villageNo || r.villageNo || "").paid += r.amount; });
    const rows = [...vill.entries()].sort((a, b) => (Number(a[0]) || 999) - (Number(b[0]) || 999));
    $("dashVillage").innerHTML = rows.map(([k, x]) => `<tr><td>${villageText(k)}</td><td class="r">${int(x.members)}</td><td class="r">${int(x.read)}</td>
      <td class="r">${baht(x.billed)}</td><td class="r">${baht(x.paid)}</td><td class="r">${baht(x.billed - x.paid)}</td><td>${bar(x.billed ? (x.paid / x.billed) * 100 : 0)}</td></tr>`).join("") ||
      `<tr><td colspan="7" class="col-empty">ยังไม่มีข้อมูล</td></tr>`;

    const group = (list, key, label) => {
      const m = new Map();
      list.forEach(r => { const k = key(r); const x = m.get(k) || { n: 0, sum: 0 }; x.n++; x.sum += r.amount; m.set(k, x); });
      return [...m.entries()].sort((a, b) => b[1].sum - a[1].sum).map(([k, x]) => `<div class="col-row"><span>${esc(label(k))}</span><b>฿${baht(x.sum)}</b><small>${int(x.n)} ใบ</small></div>`).join("") || `<p class="col-empty">ยังไม่มีใบเสร็จในรอบนี้</p>`;
    };
    $("dashMethod").innerHTML = group(rc, r => r.method, k => col.methods[k] || k);
    $("dashCollector").innerHTML = group(rc, r => r.byName || r.by, k => k);
  }

  // ---------------------------------------------------------------------------
  // สรุปรับชำระ
  // ---------------------------------------------------------------------------
  const CHANNELS = { meter: "แอปจดมิเตอร์ (เจ้าหน้าที่ภาคสนาม)", desk: "หน้างานจัดเก็บ (เคาน์เตอร์)", bank: "ธนาคาร — ตัดยอดอัตโนมัติ", manual: "ผู้ดูแลออกให้จากรายการโอนไม่ตรง" };
  const chOf = r => r.channel || (r.by === "bank" ? "bank" : "desk");
  function psRange() {
    const today = col.today, base = new Date(today + "T12:00:00"), iso = d => d.toISOString().slice(0, 10), preset = $("psPreset").value;
    if (preset === "custom") return;
    const fyStart = (Number(col.fy) - 543 - 1) + "-10-01";
    const from = { today, week: iso(new Date(base.getTime() - 6 * 86_400_000)), month: today.slice(0, 8) + "01", fy: fyStart }[preset];
    $("psFrom").value = from; $("psTo").value = today;
  }
  function renderPaySum() {
    if (!$("psFrom").value) psRange();
    const from = $("psFrom").value, to = $("psTo").value || col.today;
    $("psTitle").textContent = `ช่วงวันที่ ${thaiDate(from + "T12:00:00")} – ${thaiDate(to + "T12:00:00")}`;
    const all = Object.values(col.receipts).filter(r => r.date >= from && r.date <= to);
    const act = all.filter(r => r.status === "active"), canc = all.filter(r => r.status !== "active");
    const sum = l => l.reduce((s, r) => s + r.amount, 0);
    const pend = act.filter(r => !r.remitNo), bankAuto = act.filter(r => chOf(r) === "bank");
    const kpi = (icon, label, value, sub, cls = "") => `<div class="col-kpi ${cls}"><i class="fas ${icon}"></i><span>${label}</span><b>${value}</b><small>${sub}</small></div>`;
    const days = new Set(act.map(r => r.date)).size;
    $("psKpis").innerHTML = [
      kpi("fa-hand-holding-dollar", "ยอดรับชำระรวม", `฿${baht(sum(act))}`, `${int(act.length)} ใบเสร็จ · ${int(days)} วันที่มีการรับเงิน`, "good"),
      kpi("fa-money-bill-wave", "เงินสด", `฿${baht(sum(act.filter(r => r.method === "cash")))}`, `${int(act.filter(r => r.method === "cash").length)} ใบ`),
      kpi("fa-mobile-screen", "โอน / อื่น ๆ", `฿${baht(sum(act.filter(r => r.method !== "cash")))}`, `${int(act.filter(r => r.method !== "cash").length)} ใบ`),
      kpi("fa-building-columns", "ธนาคารตัดยอดอัตโนมัติ", `฿${baht(sum(bankAuto))}`, `${int(bankAuto.length)} ใบ`),
      kpi("fa-file-signature", "รอนำส่งเงิน", `฿${baht(sum(pend))}`, `${int(pend.length)} ใบ`, pend.length ? "warn" : ""),
      kpi("fa-ban", "ยกเลิก", `฿${baht(sum(canc))}`, `${int(canc.length)} ใบ`)
    ].join("");
    const um = (col.unmatched || []).filter(x => x.status !== "done");
    $("psAlert").hidden = !um.length;
    if (um.length) $("psAlert").innerHTML = `<i class="fas fa-triangle-exclamation"></i> มียอดโอนจากธนาคารที่ระบบตัดยอดไม่ได้ <b>${int(um.length)} รายการ (฿${baht(um.reduce((s, x) => s + Number(x.amount), 0))})</b> รอผู้ดูแลตรวจ — ยังไม่รวมในสรุปนี้ ${me && me.role === "admin" ? `<a href="admin.html#unmatched">ไปหน้าตรวจรายการ</a>` : ""}`;
    const group = (list, key, label) => {
      const m = new Map();
      list.forEach(r => { const k = key(r); const x = m.get(k) || { n: 0, sum: 0 }; x.n++; x.sum += r.amount; m.set(k, x); });
      return [...m.entries()].sort((a, b) => b[1].sum - a[1].sum).map(([k, x]) => `<div class="col-row"><span>${esc(label(k))}</span><b>฿${baht(x.sum)}</b><small>${int(x.n)} ใบ</small></div>`).join("") || `<p class="col-empty">ไม่มีรายการ</p>`;
    };
    $("psMethod").innerHTML = group(act, r => r.method, k => col.methods[k] || k);
    $("psChannel").innerHTML = group(act, chOf, k => CHANNELS[k] || k);
    $("psCollector").innerHTML = group(act, r => r.byName || r.by, k => k);
    // รายวัน (แสดงสูงสุด 31 วันล่าสุดของช่วง)
    const ds = []; for (let d = new Date(to + "T12:00:00"); ds.length < 31 && d.toISOString().slice(0, 10) >= from; d = new Date(d.getTime() - 86_400_000)) ds.unshift(d.toISOString().slice(0, 10));
    const sums = ds.map(d => sum(act.filter(r => r.date === d))), max = Math.max(1, ...sums);
    $("psDailyNote").textContent = ds.length >= 31 ? "(31 วันล่าสุดของช่วง)" : "";
    $("psDaily").innerHTML = ds.map((d, i) => `<div class="col-bar" title="${thaiDate(d + "T12:00:00")}: ฿${baht(sums[i])}"><span style="height:${(sums[i] / max) * 100}%"></span><small>${new Date(d + "T12:00:00").getDate()}</small></div>`).join("");
    const vm = new Map();
    act.forEach(r => { const k = memberOf(r).villageNo || r.villageNo || ""; const x = vm.get(k) || { n: 0, sum: 0 }; x.n++; x.sum += r.amount; vm.set(k, x); });
    const tot = sum(act);
    $("psVillage").innerHTML = [...vm.entries()].sort((a, b) => (Number(a[0]) || 999) - (Number(b[0]) || 999)).map(([k, x]) => `<tr><td>${villageText(k)}</td><td class="r">${int(x.n)}</td><td class="r">${baht(x.sum)}</td><td>${bar(tot ? (x.sum / tot) * 100 : 0)}</td></tr>`).join("") || `<tr><td colspan="4" class="col-empty">ไม่มีรายการ</td></tr>`;
    $("psList").dataset.rpSet = `dateFrom=${from};dateTo=${to}`;
  }
  $("psPreset").addEventListener("change", () => { psRange(); renderPaySum(); });
  ["psFrom", "psTo"].forEach(id => $(id).addEventListener("change", () => { $("psPreset").value = "custom"; renderPaySum(); }));
  $("psPrint").addEventListener("click", () => { document.body.classList.add("print-paysum"); window.addEventListener("afterprint", () => document.body.classList.remove("print-paysum"), { once: true }); window.print(); });

  // ---------------------------------------------------------------------------
  // ใบแจ้งหนี้
  // ---------------------------------------------------------------------------
  const invSelected = new Set();
  function invList() {
    const period = $("invPeriod").value, village = $("invVillage").value, filter = $("invFilter").value;
    const q = norm($("invSearch").value).split(" ").filter(Boolean);
    return bills().filter(r => r.period === period).filter(r => {
      const m = memberOf(r);
      if (village && String(m.villageNo || "") !== village) return false;
      if (filter === "unprinted" && col.printed[`${r.memberCode}|${r.period}`]) return false;
      if (filter === "unpaid" && isPaid(r)) return false;
      const hay = norm(`${r.memberCode} ${m.fullName} ${m.houseNo} ม.${m.villageNo} ${m.meterNo}`);
      return q.every(w => hay.includes(w));
    }).sort((a, b) => {
      const ma = memberOf(a), mb = memberOf(b);
      return (Number(ma.villageNo) || 0) - (Number(mb.villageNo) || 0) || String(ma.route || "").localeCompare(String(mb.route || ""), "th") ||
        String(ma.houseNo || "").localeCompare(String(mb.houseNo || ""), "th", { numeric: true }) || a.memberCode.localeCompare(b.memberCode);
    });
  }
  function renderInvoices() {
    fillPeriodSelect($("invPeriod"));
    const vs = $("invVillage"), keep = vs.value;
    const villages = [...new Set(customers.map(c => String(c.villageNo || "")).filter(Boolean))].sort((a, b) => a - b);
    vs.innerHTML = `<option value="">ทุกหมู่</option>` + villages.map(v => `<option value="${esc(v)}">ม.${esc(v)}</option>`).join("");
    vs.value = villages.includes(keep) ? keep : "";
    const list = invList(), shown = new Set(list.map(r => `${r.memberCode}|${r.period}`));
    [...invSelected].forEach(k => { if (!shown.has(k)) invSelected.delete(k); });
    const write = canWrite();
    $("invRows").innerHTML = list.slice(0, 500).map(r => {
      const k = `${r.memberCode}|${r.period}`, m = memberOf(r), p = col.printed[k], arr = arrearsOf(r.memberCode, r.period);
      const st = isPaid(r) ? `<span class="col-badge good">ชำระแล้ว</span>` : p ? `<span class="col-badge">พิมพ์แล้ว ${p.count > 1 ? `×${p.count}` : ""}</span>` : `<span class="col-badge warn">ยังไม่พิมพ์</span>`;
      return `<tr>${write ? `<td><input type="checkbox" data-k="${esc(k)}"${invSelected.has(k) ? " checked" : ""} aria-label="เลือก ${esc(r.memberCode)}"></td>` : ""}
        <td>${esc(r.memberCode)}</td><td>${esc(m.fullName)}</td><td>${esc(m.houseNo || "-")} ${villageText(m.villageNo)}</td>
        <td class="r">${int(r.usage)}</td><td class="r">${baht(r.total)}</td><td class="r">${arr.length ? `<span class="col-warn">${baht(arr.reduce((s, x) => s + Number(x.total), 0))}</span>` : "-"}</td><td>${st}</td></tr>`;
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
  $("invPrint").addEventListener("click", async () => {
    const keys = [...invSelected], recs = keys.map(k => readings[k]).filter(Boolean);
    const pages = [];
    for (let i = 0; i < recs.length; i += 2) pages.push(`<div class="pr-page pr-half2">${recs.slice(i, i + 2).map(invoiceHtml).join(`<div class="pr-cut">✂ ตัดตามเส้น</div>`)}</div>`);
    await printPages(pages.join(""), "invoice");
    try { await api("/api/collect/printed", { keys }); await refresh(); msg(`บันทึกว่าพิมพ์ใบแจ้งหนี้แล้ว ${int(keys.length)} ใบ`); }
    catch (e) { msg("พิมพ์แล้ว แต่บันทึกสถานะไม่สำเร็จ: " + e.message, true); }
  });

  function header(title, right) {
    return `<div class="pr-head"><img src="${esc(TKTOrg.logoSrc())}" alt=""><div><b>${esc(ORG.name)}</b><span>${esc([ORG.division, TKTOrg.place()].filter(Boolean).join(" · "))}</span></div>
      <div class="pr-title">${title}${right ? `<small>${right}</small>` : ""}</div></div>`;
  }
  function memberBlock(m, code) {
    return `<table class="pr-kv"><tr><th>ชื่อผู้ใช้น้ำ</th><td>${esc(m.fullName || "-")}</td><th>เลขสมาชิก</th><td>${esc(code)}</td></tr>
      <tr><th>ที่อยู่</th><td>บ้านเลขที่ ${esc(m.houseNo || "-")} หมู่ ${esc(m.villageNo || "-")}${m.route ? ` (${esc(m.route)})` : ""}</td><th>เลขมาตร</th><td>${esc(m.meterNo || "-")}</td></tr></table>`;
  }
  function invoiceHtml(rec) {
    const m = memberOf(rec), a = splitAmount(rec), arr = arrearsOf(rec.memberCode, rec.period);
    const arrSum = arr.reduce((s, x) => s + Number(x.total), 0), grand = round2(a.total + arrSum);
    return `<div class="pr-doc">
      ${header("ใบแจ้งหนี้ค่าน้ำประปา", `รอบเดือน ${periodLong(rec.period)}`)}
      ${memberBlock(m, rec.memberCode)}
      <table class="pr-grid"><thead><tr><th>วันที่จด</th><th>เลขครั้งก่อน</th><th>เลขครั้งนี้</th><th>ใช้น้ำ (ลบ.ม.)</th><th>กำหนดชำระ</th></tr></thead>
        <tbody><tr><td>${thaiDateShort(rec.at)}</td><td>${int(rec.prev)}</td><td>${int(rec.reading)}</td><td><b>${int(rec.usage)}</b></td><td><b>${thaiDateShort(dueOf(rec))}</b></td></tr></tbody></table>
      <table class="pr-money">
        <tr><td>ค่าน้ำประปา ${int(rec.usage)} ลบ.ม. × ${WATER_RATE_NOW()} บาท</td><td>${baht(a.water)}</td></tr>
        ${a.meterFee ? `<tr><td>ค่ารักษามาตร</td><td>${baht(a.meterFee)}</td></tr>` : ""}
        <tr class="sub"><td>รวมรอบนี้</td><td>${baht(a.total)}</td></tr>
        ${arr.map(x => `<tr class="arr"><td>ค้างชำระ รอบ ${periodLabel(x.period)}</td><td>${baht(x.total)}</td></tr>`).join("")}
        <tr class="grand"><td>รวมที่ต้องชำระ <small>(${bahtText(grand)})</small></td><td>${baht(grand)}</td></tr>
      </table>
      <div class="pr-foot"><span>ชำระได้ที่ฝ่ายจัดเก็บ ${esc(TKTOrg.full())} ในวันและเวลาราชการ · กรุณานำใบนี้มาด้วย</span>
        <span>${arr.length ? "<b>มียอดค้างชำระ</b> โปรดชำระภายในกำหนดเพื่อหลีกเลี่ยงการงดจ่ายน้ำ · " : ""}เอกสารนี้ไม่ใช่ใบเสร็จรับเงิน</span></div>
    </div>`;
  }

  // ---------------------------------------------------------------------------
  // รับชำระเงิน
  // ---------------------------------------------------------------------------
  let payMember = null;
  $("paySearch").addEventListener("input", () => {
    const q = norm($("paySearch").value).split(" ").filter(Boolean);
    if (!q.length) { $("payResults").innerHTML = ""; return; }
    const owing = new Set(bills().filter(r => !isPaid(r)).map(r => r.memberCode));
    const found = customers.filter(c => { const hay = norm(`${c.memberCode} ${c.fullName} ${c.houseNo} ม.${c.villageNo} ${c.meterNo}`); return q.every(w => hay.includes(w)); }).slice(0, 30);
    $("payResults").innerHTML = found.map(c => `<button type="button" data-code="${esc(c.memberCode)}" class="${payMember && payMember.memberCode === c.memberCode ? "on" : ""}">
      <b>${esc(c.memberCode)}</b> ${esc(c.fullName)} <small>${esc(c.houseNo || "-")} ${villageText(c.villageNo)}</small>${owing.has(c.memberCode) ? `<span class="col-badge warn">ค้างชำระ</span>` : ""}</button>`).join("") ||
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
    const unpaid = bills().filter(r => r.memberCode === m.memberCode && !isPaid(r)).sort((a, b) => (a.period < b.period ? -1 : 1));
    const paid = activeReceipts().filter(r => r.memberCode === m.memberCode).sort((a, b) => (a.issuedAt < b.issuedAt ? 1 : -1)).slice(0, 6);
    const methods = Object.entries(col.methods).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
    box.innerHTML = `<h3><i class="fas fa-user"></i> ${esc(m.fullName)} <small>${esc(m.memberCode)} · บ้านเลขที่ ${esc(m.houseNo || "-")} ${villageText(m.villageNo)} · มาตร ${esc(m.meterNo || "-")}</small></h3>
      ${unpaid.length ? `<table class="col-table"><thead><tr><th>รอบบิล</th><th class="r">ใช้น้ำ</th><th class="r">จำนวนเงิน</th><th>วิธีชำระ</th><th></th></tr></thead><tbody>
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
    const m = byCode.get(r.memberCode) || { fullName: r.memberName, houseNo: r.houseNo, villageNo: r.villageNo, meterNo: r.meterNo };
    return `<div class="pr-doc">
      ${header("ใบเสร็จรับเงิน", copy)}
      <div class="pr-no"><span>เลขที่ <b>${esc(r.no)}</b></span><span>วันที่ <b>${thaiDate(r.issuedAt)}</b> เวลา ${time(r.issuedAt)} น.</span></div>
      ${memberBlock(m, r.memberCode)}
      <table class="pr-grid"><thead><tr><th>รอบบิล</th><th>เลขครั้งก่อน</th><th>เลขครั้งนี้</th><th>ใช้น้ำ (ลบ.ม.)</th><th>วิธีชำระ</th></tr></thead>
        <tbody><tr><td>${periodLong(r.period)}</td><td>${int(r.prev)}</td><td>${int(r.reading)}</td><td>${int(r.usage)}</td><td>${esc(col.methods[r.method] || r.method)}</td></tr></tbody></table>
      <table class="pr-money">
        <tr><td>ค่าน้ำประปา ${int(r.usage)} ลบ.ม. × ${WATER_RATE_NOW()} บาท</td><td>${baht(r.water)}</td></tr>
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
    return activeReceipts().filter(r => !r.remitNo && (r.date === d || (older && r.date < d))).sort((a, b) => a.seq - b.seq);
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
    const top = page => `<div class="rm-top"><div>วันที่พิมพ์ : ${pd}<br>${esc(ORG.district)}<br>${esc(ORG.province)}</div>
      <div class="r">หน้า : ${page} / ${pageCount}<br><b>เลขที่</b> ${esc(t.no)}<br><b>วันที่</b> ${thaiDate(t.createdAt)}</div></div>
      <h1 class="rm-title">${esc(ORG.name)}<br>ใบนำส่งเงิน</h1>`;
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
    const g = col.google || {}, last = g.last || {};
    $("googleStatus").textContent = !g.configured ? "ยังไม่ได้ตั้งค่า" :
      `ตั้งค่าแล้ว · ส่งล่าสุด ${last.at ? new Date(last.at).toLocaleString("th-TH") : "–"} ${last.ok === false ? `✘ ${last.error}` : last.ok ? `✔ (${int(last.sent)} รายการ)` : ""}`;
  }
  // ---- ข้อมูลหน่วยงานที่นำระบบไปใช้ (js/org.js) ----
  let orgLogo = "", orgDirty = false;   // orgLogo = ตราที่เลือกในฟอร์ม ("" = ใช้โลโก้ HydroPulse)
  function fillOrgForm() {
    const f = $("orgForm"), o = TKTOrg.get();
    ["name", "division", "district", "province", "address", "phone", "emergency"].forEach(k => { f[k].value = o[k] || ""; });
    f.mapLat.value = o.mapLat ?? ""; f.mapLng.value = o.mapLng ?? ""; f.mapZoom.value = o.mapZoom || 15;
    f.waterRate.value = o.waterRate; f.serviceFee.value = o.serviceFee; f.minCharge.value = o.minCharge; f.dueDays.value = o.dueDays;
    f.plants.value = o.plants.map(p => p.name).join("\n");
    orgLogo = o.logo || ""; orgDirty = false;
    $("orgLogoPreview").src = orgLogo || TKTOrg.DEFAULT_LOGO;
  }
  $("orgForm").addEventListener("input", () => { orgDirty = true; });
  TKTOrg.onChange(() => { if (!orgDirty) fillOrgForm(); });
  $("orgLogoFile").addEventListener("change", async e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try { orgLogo = await TKTOrg.logoFromFile(file); orgDirty = true; $("orgLogoPreview").src = orgLogo; }
    catch (err) { msg(err.message, true); }
  });
  $("orgLogoClear").addEventListener("click", () => { orgLogo = ""; orgDirty = true; $("orgLogoPreview").src = TKTOrg.DEFAULT_LOGO; });
  $("orgForm").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, old = TKTOrg.get().plants;
    const lat = f.mapLat.value.trim(), lng = f.mapLng.value.trim();
    if ((lat === "") !== (lng === "")) return msg("ใส่ละติจูดและลองจิจูดให้ครบทั้งคู่ (หรือเว้นว่างทั้งคู่)", true);
    if (lat !== "" && (!(Math.abs(Number(lat)) <= 90) || !(Math.abs(Number(lng)) <= 180))) return msg("พิกัดไม่ถูกต้อง (ละติจูด −90..90, ลองจิจูด −180..180)", true);
    const names = f.plants.value.split("\n").map(s => s.trim()).filter(Boolean);
    const used = new Set(old.slice(0, names.length).map(p => p.id));
    let seq = 1;
    const plants = names.map((name, i) => {
      let id = old[i] && old[i].id;
      if (!id) { while (used.has("p" + seq)) seq++; id = "p" + seq; used.add(id); }
      return { id, name, short: name, color: (old[i] && old[i].color) || TKTOrg.PALETTE[i % TKTOrg.PALETTE.length] };
    });
    const out = await TKTOrg.save({
      name: f.name.value, division: f.division.value, district: f.district.value, province: f.province.value, address: f.address.value,
      phone: f.phone.value, emergency: f.emergency.value, mapLat: lat, mapLng: lng, mapZoom: f.mapZoom.value, waterRate: f.waterRate.value, serviceFee: f.serviceFee.value, minCharge: f.minCharge.value, dueDays: f.dueDays.value, logo: orgLogo, plants
    });
    if (!out.ok) return msg(out.error, true);
    fillOrgForm();
    msg("บันทึกข้อมูลหน่วยงานแล้ว — หน้าแผนที่/เอกสารที่เปิดอยู่ให้รีเฟรชเพื่อใช้ค่าใหม่");
  });
  $("setForm").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, body = Object.fromEntries(new FormData(f));
    ["nextReceipt", "nextRemit"].forEach(k => { body[k] = body[k] ? Number(body[k]) : undefined; });
    try {
      const out = await api("/api/collect/settings", body);
      f.nextReceipt.value = ""; f.nextRemit.value = "";
      await refresh();
      msg(`บันทึกแล้ว · ใบเสร็จเลขถัดไป ${out.next.receipt} · ใบนำส่งเลขถัดไป ${out.next.remit}`);
    } catch (err) { msg(err.message, true); }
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
    fillOrgForm();
    TKTOrg.load().then(() => {
      if (user.role === "admin" && !TKTOrg.configured()) msg("ยังไม่ได้ตั้งค่าข้อมูลหน่วยงาน — ไปที่แท็บ \"ตั้งค่า\" เพื่อใส่ชื่อหน่วยงาน ที่อยู่ โรงผลิตน้ำ และที่ตั้งแผนที่");
    });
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
    ORG, msg, showTab, printPages
  };
  window.TKTCollect = { bahtText };   // ใช้ทดสอบ
})();
