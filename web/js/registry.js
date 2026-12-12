/**
 * TKT Water Smart System - ทะเบียนผู้ใช้น้ำ: ค้นหา · หน้ารายละเอียด · พิมพ์รายชื่อ · ส่งออก CSV
 * ใช้ร่วมกันหลายหน้า (แดชบอร์ดแผนที่ · admin.html · collect.html) — ไม่พึ่งไลบรารีอื่น ใส่ CSS ของตัวเอง
 *
 *   TKTRegistry.search(q, {village, limit})   ค้นหา ชื่อ/เลขสมาชิก/เลขมาตร/บ้านเลขที่/หมู่/เส้นทาง (หลายคำต้องตรงทุกคำ)
 *   TKTRegistry.openDetail(code, {actions})   หน้าต่างรายละเอียดผู้ใช้น้ำ (ข้อมูลทะเบียน + การจดมิเตอร์ + พิกัด)
 *   TKTRegistry.openList()                    หน้าต่างเลือกหมู่/เงื่อนไข → พิมพ์รายชื่อ (A4 แยกหน้าตามหมู่) หรือส่งออก CSV
 * ข้อมูลมาจาก window.TKTCustomers (เซิร์ฟเวอร์ให้เฉพาะผู้ที่ล็อกอินและมีสิทธิ์) · TKTReadings / TKTMeterGeo ใช้เมื่อหน้านั้นโหลดไว้
 * การพิมพ์/ส่งออกบันทึกลงบันทึกกิจกรรมของเซิร์ฟเวอร์ (POST /api/registry/log) — ข้อมูลส่วนบุคคล ต้องตรวจย้อนหลังได้
 */
window.TKTRegistry = (() => {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = n => Number(n).toLocaleString("th-TH");
  const items = () => (window.TKTCustomers && window.TKTCustomers.items) || [];
  const byCode = code => items().find(c => c.memberCode === code) || null;
  const vkey = c => TKTVillages.keyOf(c);   // รหัสหมู่บ้าน (TM1 = ท่าคันโท ม.1 · NM12 = นาตาล ม.12) — เลขหมู่เดี่ยวซ้ำกันข้ามตำบล
  const natural = (a, b) => String(a).localeCompare(String(b), "th", { numeric: true });
  const periodKey = () => (window.TKTBilling ? TKTBilling.periodOf().key : null);

  // ---------------------------------------------------------------------------
  // ค้นหา
  // ---------------------------------------------------------------------------
  const textCache = new WeakMap();
  const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";
  function norm(s) {
    return String(s ?? "").toLowerCase()
      .replace(/[๐-๙]/g, d => String(THAI_DIGITS.indexOf(d)))
      .replace(/หมู่\s*(?:ที่)?\s*/g, "ม.").replace(/ม\.\s+/g, "ม.");
  }
  function haystack(c) {
    let t = textCache.get(c);
    if (!t) {
      t = norm([c.memberCode, c.fullName, c.meterNo, c.houseNo, c.villageNo ? "ม." + c.villageNo : "", c.tambon, c.villageKey, c.route, c.userType].join(" "));
      textCache.set(c, t);
    }
    return t;
  }
  function search(q, { village = "", limit = 30, cancelled = false } = {}) {
    // "ม.1" ต้องตรงเลขหมู่ทั้งตัว (ไม่ไปจับ ม.12) — คำอื่นเทียบแบบมีอยู่ในข้อความ
    const tokens = norm(q).split(/\s+/).filter(Boolean).map(t => { const m = /^ม\.(\d+)$/.exec(t); return m ? { re: new RegExp("ม\\." + m[1] + "(?!\\d)") } : { s: t }; });
    const out = [];
    for (const c of items()) {
      if (village && vkey(c) !== String(village)) continue;
      if (c.cancelled && !cancelled) continue;
      const h = haystack(c);
      if (tokens.every(t => (t.re ? t.re.test(h) : h.includes(t.s)))) { out.push(c); if (out.length >= limit) break; }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // ข้อมูลประกอบ (ใช้เมื่อหน้านั้นมีโมดูลนั้น)
  // ---------------------------------------------------------------------------
  const geoOf = code => (window.TKTMeterGeo ? TKTMeterGeo.get(code) : null);
  const readingsOf = code => (window.TKTReadings ? TKTReadings.all().filter(r => r.memberCode === code && !r.baseline).sort((a, b) => (a.period < b.period ? 1 : -1)) : []);
  function prevOf(c) {
    const k = periodKey();
    if (window.TKTReadings && k) { const p = TKTReadings.prevFor(c, k); if (p && p.prev != null) return p.prev; }
    return c.prevReading != null ? c.prevReading : null;
  }
  const doneThisPeriod = code => !!(window.TKTReadings && periodKey() && TKTReadings.get(code, periodKey()));
  const periodLabel = key => { try { return TKTBilling.periodOf(new Date(key + "-15")).label; } catch (e) { return key; } };
  // เส้นทางที่แค่ซ้ำชื่อหมู่บ้าน (เช่น "หมู่ 5", "1 ท่าคันโท", "หมู่ 1 นาตาล") ไม่ใส่ซ้ำในที่อยู่ — ตำบลต้องคู่กับหมู่เสมอ (ม.1/2/3 มีทั้งสองตำบล)
  const routeIsVillage = r => /^(หมู่\s*)?\d+\s*(ท่าคันโท|นาตาล)?$/.test(String(r || "").trim());
  const addressOf = c => [c.houseNo, vkey(c) ? TKTVillages.label(vkey(c)) : "", routeIsVillage(c.route) ? "" : c.route].filter(Boolean).join(" ");

  // ---------------------------------------------------------------------------
  // สไตล์ + หน้าต่างพื้นฐาน
  // ---------------------------------------------------------------------------
  function ensureStyle() {
    if (document.getElementById("regStyle")) return;
    const st = document.createElement("style");
    st.id = "regStyle";
    st.textContent = `
.reg-ov{position:fixed;inset:0;z-index:10020;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit}
.reg-box{background:#fff;color:#0f172a;border-radius:14px;width:min(520px,100%);max-height:calc(100vh - 32px);overflow:auto;box-shadow:0 20px 50px rgba(0,0,0,.3)}
.reg-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:16px 18px 10px;border-bottom:1px solid #e2e8f0}
.reg-head h3{margin:0;font-size:1.05rem;color:#0d3b66}.reg-head small{display:block;color:#64748b;font-weight:400;margin-top:2px}
.reg-x{border:0;background:#f1f5f9;border-radius:8px;width:32px;height:32px;cursor:pointer;font-size:1rem;color:#475569;flex:0 0 auto}
.reg-body{padding:12px 18px 6px}
.reg-foot{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;padding:10px 18px 16px}
.reg-btn{font-family:inherit;border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:.9rem}
.reg-btn.pri{background:#0d3b66;border-color:#0d3b66;color:#fff}.reg-btn:disabled{opacity:.5;cursor:not-allowed}
.reg-dl{display:grid;grid-template-columns:130px 1fr;gap:6px 10px;margin:0 0 10px;font-size:.9rem}
.reg-dl dt{color:#64748b}.reg-dl dd{margin:0;word-break:break-word}
.reg-sec{margin:12px 0 6px;font-weight:600;color:#0d3b66;font-size:.9rem}
.reg-tbl{width:100%;border-collapse:collapse;font-size:.85rem}.reg-tbl th,.reg-tbl td{padding:5px 6px;border-bottom:1px solid #e2e8f0;text-align:left}.reg-tbl .r{text-align:right}
.reg-tag{display:inline-block;border-radius:99px;padding:1px 9px;font-size:.78rem}
.reg-tag.ok{background:#d1fae5;color:#047857}.reg-tag.no{background:#e0f2fe;color:#0369a1}.reg-tag.warn{background:#fef3c7;color:#b45309}
.reg-field{display:flex;flex-direction:column;gap:4px;margin-bottom:10px;font-size:.88rem}
.reg-field select,.reg-field input[type=search]{font-family:inherit;font-size:.95rem;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px}
.reg-chk{display:flex;gap:8px;align-items:center;margin:6px 0;font-size:.9rem}
.reg-note{background:#f8fafc;border-radius:8px;padding:8px 10px;color:#475569;font-size:.82rem;margin:8px 0}
.reg-pop-btn{font-family:inherit;margin-top:6px;border:0;background:#0d3b66;color:#fff;border-radius:6px;padding:5px 10px;cursor:pointer;font-size:12px;width:100%}
.reg-msearch{position:relative;padding:8px 12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.reg-msearch input{flex:1 1 220px;min-width:0;font-family:inherit;font-size:.92rem;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px}
.reg-results{position:absolute;left:12px;right:12px;top:100%;z-index:1200;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 12px 30px rgba(0,0,0,.2);max-height:min(360px,50vh);overflow:auto;margin-top:-2px}
.reg-results[hidden]{display:none}
.reg-res{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 10px;border-bottom:1px solid #f1f5f9;cursor:pointer}
.reg-res:hover,.reg-res.act{background:#f0f9ff}.reg-res b{color:#0d3b66}.reg-res small{display:block;color:#64748b}
.reg-res .reg-info{border:0;background:#f1f5f9;border-radius:6px;padding:4px 8px;cursor:pointer;font-family:inherit;font-size:.78rem;color:#0d3b66;flex:0 0 auto}
.reg-empty{padding:12px;color:#64748b;font-size:.88rem}
#regPrintRoot{display:none}
@media print{
 body.reg-printing>*:not(#regPrintRoot){display:none!important}
 body.reg-printing #regPrintRoot{display:block!important;position:static!important}
 #regPrintRoot{font-family:inherit;color:#000}
 #regPrintRoot .pr-sec{break-before:page}#regPrintRoot .pr-sec:first-child{break-before:auto}
 #regPrintRoot h2{font-size:14pt;margin:0 0 2pt}#regPrintRoot .pr-sub{font-size:9pt;color:#444;margin:0 0 6pt}
 #regPrintRoot table{width:100%;border-collapse:collapse;font-size:9pt}
 #regPrintRoot thead{display:table-header-group}#regPrintRoot tr{break-inside:avoid}
 #regPrintRoot th,#regPrintRoot td{border:.5pt solid #555;padding:2.5pt 4pt;text-align:left}
 #regPrintRoot th{background:#e5e7eb}#regPrintRoot .c{text-align:center}#regPrintRoot .r{text-align:right}
 #regPrintRoot .blank{min-width:26mm}#regPrintRoot .pr-foot{font-size:8pt;color:#555;margin-top:6pt}
}`;
    document.head.appendChild(st);
  }
  // เอกสารเต็มจอ (Fullscreen API) แสดงได้เฉพาะลูกของ element ที่ขยาย — ต่อหน้าต่างเข้าไปที่นั่นเพื่อไม่ให้หายไปหลังแผนที่
  const host = () => document.fullscreenElement || document.body;
  function modal(titleHtml, bodyHtml, footHtml, onClose) {
    ensureStyle();
    const ov = document.createElement("div");
    ov.className = "reg-ov";
    ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true");
    ov.innerHTML = `<div class="reg-box"><div class="reg-head"><h3>${titleHtml}</h3><button type="button" class="reg-x" aria-label="ปิด">✕</button></div>
      <div class="reg-body">${bodyHtml}</div><div class="reg-foot">${footHtml || ""}</div></div>`;
    const close = () => { document.removeEventListener("keydown", onKey, true); ov.remove(); if (onClose) onClose(); };
    const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    document.addEventListener("keydown", onKey, true);
    ov.addEventListener("click", e => { if (e.target === ov) close(); });
    ov.querySelector(".reg-x").addEventListener("click", close);
    host().appendChild(ov);
    ov.querySelector(".reg-x").focus();
    return { ov, close };
  }

  // ---------------------------------------------------------------------------
  // ประวัติการใช้น้ำ (GET /api/usage/history — ประวัติ PrapaGo + ที่จดในระบบนี้) + ป้ายความผิดปกติ
  // ---------------------------------------------------------------------------
  const TYPE_LABEL = { reading_back: "เลขมิเตอร์ย้อนกลับ", stopped: "ไม่ใช้น้ำติดกันหลายรอบ", spike: "ใช้น้ำพุ่งสูง", drop: "ใช้น้ำลดฮวบ" };
  const SEV_COLOR = { high: "#dc2626", medium: "#d97706" };
  const MONTH_TH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const shortPeriod = p => { const [y, m] = String(p).split("-").map(Number); return m ? MONTH_TH[m - 1] + " " + String((y + 543) % 100).padStart(2, "0") : p; };
  function histHtml(h) {
    const s = (h.series || []).slice(-24);
    if (!s.length) return "";
    const W = 460, H = 84, top = 12, max = Math.max(1, ...s.map(e => Math.max(0, e.u))), bw = W / s.length;
    const a = h.anomaly, last = s.length - 1;
    const bars = s.map((e, i) => {
      const hh = Math.max(e.u > 0 ? 2 : 1, (Math.max(0, e.u) / max) * (H - top));
      const color = i === last && a ? SEV_COLOR[a.severity] || "#d97706" : "#0ea5e9";
      return '<rect x="' + (i * bw + 1).toFixed(1) + '" y="' + (H - hh).toFixed(1) + '" width="' + Math.max(1, bw - 2).toFixed(1) + '" height="' + hh.toFixed(1) + '" fill="' + color + '" rx="1.5"><title>' + esc(shortPeriod(e.p)) + ": " + num(e.u) + " ลบ.ม.</title></rect>";
    }).join("");
    const note = a ? '<div class="reg-note" style="border-left:4px solid ' + (SEV_COLOR[a.severity] || "#d97706") + '"><b>' + esc(TYPE_LABEL[a.type] || a.type) + '</b> — รอบล่าสุด ' + num(a.current) + " ลบ.ม." + (a.baseline ? " (ปกติประมาณ " + num(a.baseline) + ")" : "") + (a.streak ? " · " + a.streak + " รอบติด" : "") + " · ควรตรวจสอบหน้างาน</div>" : "";
    return '<div class="reg-sec">การใช้น้ำย้อนหลัง ' + s.length + ' รอบ (ลบ.ม./รอบ)</div>' + note +
      '<svg viewBox="0 0 ' + W + " " + (H + 14) + '" width="100%" role="img" aria-label="กราฟการใช้น้ำย้อนหลัง"><text x="0" y="9" font-size="9" fill="#64748b">สูงสุด ' + num(max) + "</text>" + bars +
      '<text x="0" y="' + (H + 11) + '" font-size="9" fill="#64748b">' + esc(shortPeriod(s[0].p)) + '</text><text x="' + W + '" y="' + (H + 11) + '" font-size="9" fill="#64748b" text-anchor="end">' + esc(shortPeriod(s[last].p)) + "</text></svg>" +
      '<div class="reg-note">แท่งตามเดือนที่จดมิเตอร์ · ข้อมูลก่อนใช้ระบบนี้มาจาก PrapaGo (เฉพาะหน่วยน้ำ ไม่มียอดเงิน)</div>';
  }
  async function loadHistory(code, el) {
    try {
      const res = await fetch((window.TKTConfig ? TKTConfig.base() : "") + "/api/usage/history?code=" + encodeURIComponent(code), { cache: "no-store" });
      const h = await res.json();
      if (!h.ok) throw new Error(h.error);
      el.innerHTML = histHtml(h);
    } catch (e) { el.innerHTML = ""; }   // ไม่มีสิทธิ์/ไม่มีประวัติ/ออฟไลน์ → ไม่แสดงส่วนนี้ (ส่วนอื่นของหน้ารายละเอียดใช้ได้ปกติ)
  }

  // ---------------------------------------------------------------------------
  // หน้ารายละเอียดผู้ใช้น้ำ
  // ---------------------------------------------------------------------------
  function openDetail(code, { actions = [] } = {}) {
    const c = byCode(code);
    if (!c) return;
    const g = geoOf(code), rs = readingsOf(code), prev = prevOf(c), done = doneThisPeriod(code);
    const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
    const body = `<dl class="reg-dl">
        ${row("เลขสมาชิก", `<b>${esc(c.memberCode)}</b>`)}
        ${row("ที่อยู่", esc(addressOf(c) || "–"))}
        ${row("เลขมาตร", esc(c.meterNo || "–"))}
        ${row("ประเภท / ขนาด", esc([c.userType, c.meterSize ? c.meterSize + " นิ้ว" : ""].filter(Boolean).join(" · ") || "–"))}
        ${row("สถานะ", `<span class="reg-tag ${c.status === "ปกติ" ? "ok" : "warn"}">${esc(c.status || "–")}</span>`)}
        ${row("ค่ารักษามาตร", c.meterFee != null ? "฿" + num(c.meterFee) + "/เดือน" : "–")}
        ${row("เลขมิเตอร์ครั้งก่อน", prev != null ? `<b>${num(prev)}</b> ลบ.ม.${c.prevReadingPeriod && rs.length === 0 ? " (" + esc(c.prevReadingPeriod) + ")" : ""}` : "ยังไม่มี")}
        ${window.TKTReadings ? row("รอบนี้", done ? '<span class="reg-tag ok">จดแล้ว</span>' : '<span class="reg-tag no">ยังไม่จด</span>') : ""}
        ${window.TKTMeterGeo ? row("พิกัดมิเตอร์", g
          ? `${g.lat.toFixed(6)}, ${g.lng.toFixed(6)}${g.acc ? " (±" + esc(g.acc) + " ม.)" : ""}<br><small>บันทึก ${esc(new Date(g.at).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }))}${g.by ? " โดย " + esc(g.by) : ""}</small><br><a href="https://www.google.com/maps?q=${g.lat},${g.lng}" target="_blank" rel="noopener">เปิดใน Google Maps</a>`
          : '<span class="reg-tag no">ยังไม่มีพิกัด</span>') : ""}
      </dl>
      <div id="regHist"></div>
      ${rs.length ? `<div class="reg-sec">การจดมิเตอร์ในระบบนี้ (ล่าสุด ${Math.min(rs.length, 6)} รอบ)</div>
        <table class="reg-tbl"><thead><tr><th>รอบ</th><th class="r">เลขมิเตอร์</th><th class="r">ใช้น้ำ (ลบ.ม.)</th><th class="r">ยอด (บาท)</th></tr></thead><tbody>
        ${rs.slice(0, 6).map(r => `<tr><td>${esc(periodLabel(r.period))}</td><td class="r">${num(r.reading)}</td><td class="r">${num(r.usage)}</td><td class="r">${num(r.total)}</td></tr>`).join("")}
        </tbody></table>` : (window.TKTReadings ? '<div class="reg-note">ยังไม่มีบันทึกการจดมิเตอร์ของรายนี้ในระบบใหม่</div>' : "")}`;
    const foot = actions.map((a, i) => `<button type="button" class="reg-btn" data-act="${i}">${a.label}</button>`).join("") + '<button type="button" class="reg-btn pri" data-close>ปิด</button>';
    const m = modal(`${esc(c.fullName)}<small>${esc(c.memberCode)}</small>`, body, foot);
    m.ov.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", () => { m.close(); actions[Number(b.dataset.act)].run(c); }));
    m.ov.querySelector("[data-close]").addEventListener("click", m.close);
    loadHistory(code, m.ov.querySelector("#regHist"));
  }

  // ---------------------------------------------------------------------------
  // พิมพ์รายชื่อ / ส่งออก CSV
  // ---------------------------------------------------------------------------
  const villages = () => TKTVillages.keys(items());

  function select({ village, sort, onlyNoGeo, onlyNotRead }) {
    let list = items().filter(c => !c.cancelled && (!village || vkey(c) === String(village)));
    if (onlyNoGeo) list = list.filter(c => !geoOf(c.memberCode));
    if (onlyNotRead) list = list.filter(c => !doneThisPeriod(c.memberCode));
    const key = sort === "house" ? c => c.houseNo || "\uFFFF" : c => c.memberCode;
    return list.sort((a, b) => TKTVillages.sortKeys(vkey(a), vkey(b)) || natural(key(a), key(b)));
  }

  function logUse(format, village, count) {
    try {
      fetch((window.TKTConfig ? TKTConfig.base() : "") + "/api/registry/log", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ format, village: village || "all", count })
      }).catch(() => {});
    } catch (e) { /* บันทึกกิจกรรมไม่ได้ก็ไม่ขวางการใช้งาน */ }
  }

  function printSheets(list, opt) {
    ensureStyle();
    const user = window.TKTAuth && TKTAuth.getUser() ? TKTAuth.getUser().displayName : "";
    const when = new Date().toLocaleString("th-TH", { dateStyle: "long", timeStyle: "short" });
    const groups = new Map();
    list.forEach(c => { const k = vkey(c); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); });
    const showGeo = !!window.TKTMeterGeo;
    const html = [...groups.entries()].map(([v, arr]) => `<section class="pr-sec">
      <h2>รายชื่อผู้ใช้น้ำประปา ${v ? "หมู่ " + esc(TKTVillages.label(v).replace(/^ม\./, "")) : "(ไม่ระบุหมู่)"}</h2>
      <p class="pr-sub">กองการประปา เทศบาลตำบลท่าคันโท · ${num(arr.length)} ราย${opt.onlyNoGeo ? " · เฉพาะที่ยังไม่มีพิกัดมิเตอร์" : ""}${opt.onlyNotRead ? " · เฉพาะที่ยังไม่จดรอบนี้" : ""}</p>
      <table><thead><tr><th class="c">#</th><th>เลขสมาชิก</th><th>ชื่อ-นามสกุล</th><th>บ้านเลขที่</th><th>เลขมาตร</th><th class="r">เลขครั้งก่อน</th>${opt.blank ? '<th class="blank">เลขครั้งนี้</th>' : ""}${showGeo ? '<th class="c">พิกัด</th>' : ""}</tr></thead><tbody>
      ${arr.map((c, i) => { const p = prevOf(c); return `<tr><td class="c">${i + 1}</td><td>${esc(c.memberCode)}</td><td>${esc(c.fullName)}</td><td>${esc(c.houseNo || "–")}</td><td>${esc(c.meterNo || "–")}</td><td class="r">${p != null ? num(p) : ""}</td>${opt.blank ? '<td class="blank"></td>' : ""}${showGeo ? `<td class="c">${geoOf(c.memberCode) ? "✓" : ""}</td>` : ""}</tr>`; }).join("")}
      </tbody></table>
      <p class="pr-foot">พิมพ์เมื่อ ${esc(when)}${user ? " โดย " + esc(user) : ""} · เอกสารนี้มีข้อมูลส่วนบุคคลของผู้ใช้น้ำ ห้ามเผยแพร่ และเก็บ/ทำลายให้เหมาะสม</p>
    </section>`).join("");
    const root = document.createElement("div");
    root.id = "regPrintRoot";
    root.innerHTML = html;
    const pageStyle = document.createElement("style");
    pageStyle.textContent = "@page { size: A4 portrait; margin: 12mm 12mm; }";
    document.body.append(root, pageStyle);
    document.body.classList.add("reg-printing");
    const cleanup = () => { document.body.classList.remove("reg-printing"); root.remove(); pageStyle.remove(); window.removeEventListener("afterprint", cleanup); };
    window.addEventListener("afterprint", cleanup);
    setTimeout(() => window.print(), 50);
    setTimeout(() => { if (document.body.contains(root)) cleanup(); }, 120000);   // เผื่อเบราว์เซอร์ไม่ยิง afterprint
  }

  // เซลล์ที่ขึ้นต้นด้วย = + - @ ถูกเปิดใน Excel เป็นสูตรได้ → ใส่ ' นำหน้า
  const cell = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  function downloadCsv(list) {
    const H = ["เลขสมาชิก", "ชื่อ-นามสกุล", "บ้านเลขที่", "หมู่", "ตำบล", "เส้นทาง", "เลขมาตร", "ประเภท", "ขนาดมิเตอร์", "สถานะ", "เลขครั้งก่อน", "มีพิกัดมิเตอร์", "จดรอบนี้แล้ว"];
    const rows = list.map(c => { const p = prevOf(c); return [c.memberCode, c.fullName, c.houseNo, c.villageNo, c.tambon || "", c.route, c.meterNo, c.userType, c.meterSize, c.status, p != null ? p : "",
      window.TKTMeterGeo ? (geoOf(c.memberCode) ? "มี" : "ไม่มี") : "", window.TKTReadings ? (doneThisPeriod(c.memberCode) ? "จดแล้ว" : "ยังไม่จด") : ""].map(cell).join(","); });
    const blob = new Blob(["\uFEFF" + [H.map(cell).join(","), ...rows].join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `รายชื่อผู้ใช้น้ำ-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  function openList(preset = {}) {
    if (!items().length) { alert("ยังไม่มีทะเบียนผู้ใช้น้ำในหน้านี้"); return; }
    const vs = villages();
    const body = `<label class="reg-field">หมู่บ้าน<select id="regVillage"><option value="">ทุกหมู่บ้าน (หมู่บ้านละ 1 หน้ากระดาษขึ้นไป)</option>${vs.map(v => `<option value="${esc(v)}">${esc(TKTVillages.label(v))}</option>`).join("")}</select></label>
      <label class="reg-field">เรียงตาม<select id="regSort"><option value="code">เลขสมาชิก</option><option value="house">บ้านเลขที่</option></select></label>
      ${window.TKTMeterGeo ? '<label class="reg-chk"><input type="checkbox" id="regNoGeo"> เฉพาะที่ยังไม่มีพิกัดมิเตอร์</label>' : ""}
      ${window.TKTReadings ? '<label class="reg-chk"><input type="checkbox" id="regNotRead"> เฉพาะที่ยังไม่ได้จดรอบนี้</label>' : ""}
      <label class="reg-chk"><input type="checkbox" id="regBlank"> เพิ่มช่องว่างสำหรับเขียนเลขมิเตอร์ครั้งนี้ (ใช้จดมือ)</label>
      <p class="reg-note" id="regCount" role="status"></p>
      <p class="reg-note">รายชื่อมีข้อมูลส่วนบุคคล การพิมพ์และส่งออกถูกบันทึกในบันทึกกิจกรรม · ในหน้าต่างพิมพ์เลือก "บันทึกเป็น PDF" ได้</p>`;
    const m = modal('<i class="fas fa-print"></i> พิมพ์ / ส่งออกรายชื่อผู้ใช้น้ำ', body,
      '<button type="button" class="reg-btn" data-csv><i class="fas fa-file-csv"></i> ส่งออก CSV</button><button type="button" class="reg-btn pri" data-print><i class="fas fa-print"></i> พิมพ์ / PDF</button>');
    const $ = id => m.ov.querySelector("#" + id);
    if (preset.village) $("regVillage").value = String(preset.village);
    const cur = () => ({ village: $("regVillage").value, sort: $("regSort").value, onlyNoGeo: !!$("regNoGeo")?.checked, onlyNotRead: !!$("regNotRead")?.checked, blank: $("regBlank").checked });
    const refresh = () => {
      const n = select(cur()).length;
      $("regCount").textContent = `จะพิมพ์/ส่งออก ${num(n)} ราย`;
      m.ov.querySelectorAll("[data-csv],[data-print]").forEach(b => { b.disabled = n === 0; });
    };
    m.ov.querySelectorAll("select,input").forEach(el => el.addEventListener("change", refresh));
    refresh();
    m.ov.querySelector("[data-print]").addEventListener("click", () => { const o = cur(), list = select(o); logUse("print", o.village, list.length); m.close(); printSheets(list, o); });
    m.ov.querySelector("[data-csv]").addEventListener("click", () => { const o = cur(), list = select(o); logUse("csv", o.village, list.length); downloadCsv(list); });
  }

  return { search, modal, openDetail, openList, byCode, addressOf, geoOf, ensureStyle, TYPE_LABEL };
})();
