/**
 * TKT Water Smart System - พิมพ์ลงกระดาษ / บันทึกเป็น PDF
 *   open("map")    แผนผังท่อน้ำ 1 หน้า (แนวนอน/แนวตั้ง) เลือกขนาดได้ A0 A1 A2 A3 A4 A5 หรือกำหนดเอง (มม.) — ปุ่ม "ส่งออก PDF" บนแผนที่ GIS ของ Admin
 *                  ขนาดใหญ่: ตัวอักษร/ขอบ/คำอธิบายขยายตามสัดส่วน (--k) แผนที่ใช้พื้นที่จริงของกระดาษ จึงเห็นรายละเอียดมากขึ้น ไม่ใช่แค่ขยายภาพ
 *   open("report") รายงานสรุปสถานการณ์ แนวตั้ง (ภาพรวม · โรงผลิต · โครงข่ายท่อ · ข้อสังเกต · แผนผัง) เลือก A3 / A4 / A5
 *   open("doc", {...}) เอกสารอื่นที่ใช้หน้าตัวอย่าง/การพิมพ์เดียวกัน เช่น ใบแจ้งค่าน้ำ (js/billing.js)
 *
 * ใช้การพิมพ์ของเบราว์เซอร์ (ปลายทาง "บันทึกเป็น PDF") — ไม่ต้องใช้ไลบรารีเพิ่ม ภาพแผนที่คมตามเครื่องพิมพ์
 * หน้าตัวอย่างเป็นขนาดกระดาษจริง: ลาก/ซูมแผนที่ในกระดาษเพื่อจัดมุม และคลิกข้อความเพื่อแก้ก่อนพิมพ์
 * ข้อมูลส่วนที่ยังมาจาก data.js (ตัวอย่าง) ติดป้าย "ข้อมูลตัวอย่าง" ในรายงาน เพื่อไม่ให้เอกสารที่พิมพ์ออกไปเข้าใจผิด
 */

window.TKTPrint = (() => {
  const orgText = () => [TKTOrg.full(), TKTOrg.place()].filter(Boolean).join(" ");   // หัวเอกสาร: ชื่อหน่วยงาน + อำเภอ จังหวัด (ตั้งที่ ตั้งค่า > ข้อมูลหน่วยงาน)
  const NRW_TARGET = 15;   // เป้าหมายน้ำสูญเสีย (%) ตามการ์ด KPI
  const BASES = { street: "osm", hybrid: "hybrid", none: null };
  // ขนาดกระดาษ (กว้าง × ยาว มม. แนวตั้ง) ตามมาตรฐาน ISO 216
  const PAPERS = { A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420], A4: [210, 297], A5: [148, 210] };
  const CUSTOM_LIMIT = [50, 2000];   // ช่วงที่รับได้ของขนาดกำหนดเอง (มม.)

  const S = () => TKTPipeSurvey;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = n => Number(n).toLocaleString("th-TH");
  const thaiDate = d => d.toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" });

  let root = null, map = null, base = null, lineLayer = null, labelLayer = null, pageStyle = null, opts = null, opener = null;

  // โรงผลิตที่แสดงอยู่ในแผนผัง (เมื่อระบายสีตามโรง): สี + ความยาวท่อของแต่ละโรง
  function plantLegend(lines) {
    if (TKTPlants.colorBy() !== "plant") return "";
    const st = TKTPlants.stats(lines, l => S().lengthM(l.points));
    const rows = TKTPlants.all().filter(p => !TKTPlants.isHidden(p.id) && st[p.id].count).map(p =>
      `<li><span class="lg-line" style="background:${p.color}; height:5px"></span><span>${esc(p.name)}</span><b>${S().fmtLen(st[p.id].length)}</b></li>`).join("");
    return rows ? `<div class="print-legend-sub">โรงผลิต (สีเส้น = สีโรง)</div><ul class="lg-list">${rows}</ul>` : "";
  }

  // ---------------------------------------------------------------------------
  // คำอธิบายสัญลักษณ์เส้นท่อ (ใช้ทั้งบนแผนที่ Admin และในกระดาษ)
  // allTypes: แสดงทุกชนิดตามบอร์ดผังท่อเมน (ชนิดที่ยังไม่มีเส้นแสดงจาง) · ไม่ใส่ = เฉพาะชนิดที่มีในแผนผัง
  // ---------------------------------------------------------------------------
  function pipeLegend(lines, { allTypes = false } = {}) {
    const len = S().lengthByType(lines);
    const total = Object.values(len).reduce((a, b) => a + b, 0);
    const rows = TKTData.gisNetwork.pipeTypes.filter(t => allTypes || len[t.id]).map(t => `
      <li class="${len[t.id] ? "" : "is-unused"}">
        <span class="lg-line" style="background:${t.color}; height:${Math.max(3, t.weight)}px"></span>
        <span>${t.label}</span><b>${len[t.id] ? S().fmtLen(len[t.id]) : "–"}</b>
      </li>`).join("");
    if (!rows) return `<p class="lg-empty">ยังไม่มีเส้นท่อที่บันทึก</p>`;
    return `<ul class="lg-list">${rows}
      <li><span class="lg-node"></span><span>จุดต้นทาง / ปลายทาง / จุดต่อ</span><b></b></li>
      ${total ? `<li class="lg-total"><span></span><span>รวมทั้งหมด</span><b>${S().fmtLen(total)}</b></li>` : ""}
    </ul>`;
  }

  // ---------------------------------------------------------------------------
  // เปิด / ปิดหน้าตัวอย่าง
  // ---------------------------------------------------------------------------
  // mode "doc" = เอกสารอื่นที่ไม่มีแผนที่ (เช่น ใบแจ้งค่าน้ำ js/billing.js)
  //   doc: { label, icon, html, page: "@page {...}", after(root) — วาด QR ฯลฯ หลังใส่ลงหน้า }
  function open(mode, doc = null) {
    if (root) close();
    opener = document.activeElement;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});   // ในโหมดเต็มจอ เบราว์เซอร์แสดงเฉพาะกรอบแผนที่
    opts = { mode, doc, orient: mode === "map" ? "landscape" : "portrait", base: "street", labels: true, paper: "A4", cw: 420, ch: 297 };

    root = document.createElement("div");
    root.className = "print-overlay";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", doc ? doc.label : mode === "map" ? "ส่งออกแผนผังท่อ PDF" : "รายงานสรุปสถานการณ์");
    root.innerHTML = toolbar() + `<div class="print-stage">${doc ? doc.html : mode === "map" ? mapSheet() : reportDoc()}</div>`;
    document.body.appendChild(root);
    document.body.classList.add("print-open");
    if (window.TKTBack) TKTBack.pushLayer("print", () => close(true));   // ปุ่มย้อนกลับของมือถือ = ปิดหน้าตัวอย่าง

    pageStyle = document.createElement("style");
    document.head.appendChild(pageStyle);
    applyPaper();

    root.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
    document.addEventListener("keydown", onKey);
    if (doc) doc.after?.(root);
    else buildMap();
    root.querySelector('[data-act="print"]').focus();
  }

  function close(fromBack) {
    if (!root) return;
    if (!fromBack && window.TKTBack) TKTBack.releaseLayer("print");
    document.removeEventListener("keydown", onKey);
    map?.remove();
    root.remove();
    pageStyle.remove();
    document.body.classList.remove("print-open");
    root = map = base = null;
    opener?.focus?.();
  }

  function onKey(e) {
    if (e.key === "Escape" && !e.target.isContentEditable) close();
  }

  function onClick(e) {
    const btn = e.target.closest("button");
    if (!btn) return;
    if (btn.dataset.opt) {
      opts[btn.dataset.opt] = btn.dataset.val;
      btn.parentElement.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", String(b === btn)));
      if (btn.dataset.opt === "orient") setOrient();
      if (btn.dataset.opt === "base") setBase();
    } else if (btn.dataset.act === "fit") fit();
    else if (btn.dataset.act === "print") doPrint();
    else if (btn.dataset.act === "close") close();
  }

  // ขนาดกระดาษของแผนผัง (มม.) ตามแนวที่เลือก
  function paperMm() {
    const [a, b] = opts.paper === "custom" ? [opts.cw, opts.ch] : PAPERS[opts.paper];
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return opts.orient === "landscape" ? [hi, lo] : [lo, hi];
  }
  const paperName = () => (opts.paper === "custom" ? `${opts.cw}×${opts.ch} มม.` : opts.paper);

  // ขนาดกระดาษตอนพิมพ์ — แผนผัง: ชิดขอบ (ระยะขอบอยู่ในแผ่นเอง) · รายงาน: ให้เบราว์เซอร์แบ่งหน้าเองภายในระยะขอบ
  function applyPage() {
    if (opts.doc) { pageStyle.textContent = opts.doc.page; return; }
    if (opts.mode === "map") { const [w, h] = paperMm(); pageStyle.textContent = `@page { size: ${w}mm ${h}mm; margin: 0; }`; return; }
    pageStyle.textContent = `@page { size: ${PAPERS[opts.paper] ? opts.paper : "A4"} portrait; margin: 12mm 14mm; }`;
  }

  // ตั้งขนาดแผ่นแผนผัง: ตัวหนังสือ/ขอบขยายตามกระดาษ (--k = ด้านยาว ÷ 297 มม.) และย่อภาพตัวอย่างบนจอให้พอดีหน้าจอ (ตอนพิมพ์ย่อส่วนนี้ถูกยกเลิก)
  function applyPaper() {
    applyPage();
    const title = root.querySelector("[data-title]");
    if (title) title.textContent = `${opts.mode === "map" ? "ส่งออกแผนผังท่อน้ำ" : "รายงานสรุปสถานการณ์"} (${opts.mode === "map" ? paperName() : opts.paper})`;
    const sheet = root.querySelector("[data-sheet]");
    if (opts.mode !== "map" || !sheet) return;
    const [w, h] = paperMm(), k = Math.max(w, h) / 297;
    sheet.style.setProperty("--pw", w); sheet.style.setProperty("--ph", h); sheet.style.setProperty("--k", k.toFixed(4));
    sheet.classList.toggle("is-portrait", opts.orient === "portrait");
    const mmPx = 96 / 25.4, avail = Math.max(260, root.clientWidth - 48), z = Math.min(1, avail / (w * mmPx));
    const holder = sheet.parentElement;
    sheet.style.transformOrigin = "top left";
    sheet.style.transform = z < 1 ? `scale(${z})` : "";
    holder.style.width = `${w * mmPx * z}px`; holder.style.height = `${h * mmPx * z}px`;
    root.querySelector("[data-zoom]") && (root.querySelector("[data-zoom]").textContent = z < 1 ? `ตัวอย่างย่อ ${Math.round(z * 100)}% (พิมพ์จริง 100%)` : "");
    if (map) { map.invalidateSize({ pan: false }); }
  }

  // เปลี่ยนแนวหรือขนาดกระดาษ = กรอบแผนที่เปลี่ยนรูป จึงจัดให้เห็นทุกเส้นใหม่ (คงมุมเดิมไว้เส้นจะล้นขอบกระดาษ)
  function setOrient() {
    applyPaper();
    if (map) { map.removeControl(map._tktScale); map._tktScale = L.control.scale({ metric: true, imperial: false, position: "bottomleft", maxWidth: Math.round(160 * kFactor()) }).addTo(map); }
    drawPipes();
    fit();
  }

  function onChange(e) {
    const o = e.target.dataset.opt;
    if (o === "labels") { opts.labels = e.target.checked; drawPipes(); }
    else if (o === "paper") {
      opts.paper = e.target.value;
      root.querySelector("[data-custom]")?.toggleAttribute("hidden", opts.paper !== "custom");
      if (opts.mode === "map") setOrient(); else applyPaper();
    } else if (o === "cw" || o === "ch") {
      const v = Math.round(Number(e.target.value));
      if (!(v >= CUSTOM_LIMIT[0] && v <= CUSTOM_LIMIT[1])) { e.target.setCustomValidity(`${CUSTOM_LIMIT[0]}–${CUSTOM_LIMIT[1]} มม.`); e.target.reportValidity(); return; }
      e.target.setCustomValidity("");
      opts[o] = v;
      if (opts.paper === "custom") setOrient();
    }
  }

  // ---------------------------------------------------------------------------
  // แผนที่ในกระดาษ
  // ---------------------------------------------------------------------------
  function buildMap() {
    map = L.map(root.querySelector("[data-map]"), { zoomSnap: 0.25, zoomDelta: 0.5 });
    map.attributionControl.setPrefix(false);
    map._tktScale = L.control.scale({ metric: true, imperial: false, position: "bottomleft", maxWidth: Math.round(160 * kFactor()) }).addTo(map);
    lineLayer = L.layerGroup().addTo(map);
    labelLayer = L.layerGroup().addTo(map);
    setBase();
    drawPipes();
    fit();
  }

  function setBase() {
    if (base) map.removeLayer(base);
    base = null;
    const key = BASES[opts.base];
    if (key) base = L.layerGroup(TKTData.gisNetwork.baseMaps[key].layers.map(([u, o]) => L.tileLayer(u, o))).addTo(map);
    map.getContainer().dataset.base = opts.base;
  }

  const kFactor = () => parseFloat(root && root.querySelector("[data-sheet]")?.style.getPropertyValue("--k")) || 1;
  // ขยายความหนาเส้น/จุดตามขนาดกระดาษ (เส้นท่อบน A0 ต้องหนาตามกระดาษ ไม่ใช่เส้นบางเท่า A4)
  function scaleStyle(group, k) {
    if (k === 1) return;
    group.eachLayer(l => {
      if (l.eachLayer) return scaleStyle(l, k);
      if (l.setRadius && l.getRadius) l.setRadius(l.getRadius() * k);
      if (l.setStyle && l.options && l.options.weight) l.setStyle({ weight: l.options.weight * k });
    });
  }

  function drawPipes() {
    const lines = S().getLines();
    lineLayer.clearLayers();
    labelLayer.clearLayers();
    S().drawLines(lineLayer, lines, { interactive: false, endsOnly: true, lineFilter: l => TKTPlants.visible(l), lineColor: (l, c) => TKTPlants.color(l, c) });
    const k = kFactor();
    scaleStyle(lineLayer, k);
    if (!opts.labels) return;
    // ชื่อต้นทาง/ปลายทาง — เส้นที่ต่อกันใช้จุดเดียวกัน จึงรวมชื่อที่ตำแหน่งเดียวกันเป็นป้ายเดียว
    const at = new Map();
    lines.forEach(l => [[l.points[0], l.from], [l.points[l.points.length - 1], l.to]].forEach(([p, name]) => {
      if (!p || !name) return;
      const key = `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
      if (!at.has(key)) at.set(key, { p, names: new Set() });
      at.get(key).names.add(name);
    }));
    at.forEach(({ p, names }) => {
      L.tooltip({ permanent: true, direction: "top", offset: [0, -6 * k], className: "print-label", interactive: false })
        .setLatLng([p.lat, p.lng]).setContent(esc([...names].join(" / "))).addTo(labelLayer);
    });
  }

  function fit() {
    const pts = S().getLines().flatMap(l => l.points.map(p => [p.lat, p.lng]));
    if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 18, animate: false });
    else { const v = TKTData.gisNetwork.defaultView; map.setView(v.center, v.zoom, { animate: false }); }
  }

  // รอภาพแผนที่ฐานโหลดครบก่อนเปิดหน้าต่างพิมพ์ (ไม่อย่างนั้นได้กระดาษที่แผนที่ขาดเป็นช่อง)
  function tilesReady(ms) {
    const layers = [];
    base?.eachLayer(l => layers.push(l));
    const t0 = Date.now();
    return new Promise(resolve => (function poll() {
      if (!layers.some(l => l.isLoading()) || Date.now() - t0 > ms) resolve();
      else setTimeout(poll, 150);
    })());
  }

  async function doPrint() {
    const btn = root.querySelector('[data-act="print"]');
    const html = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> กำลังโหลดแผนที่…';
    await tilesReady(10000);
    btn.disabled = false;
    btn.innerHTML = html;
    window.print();
  }

  // ---------------------------------------------------------------------------
  // HTML
  // ---------------------------------------------------------------------------
  const seg = (opt, label, items) => `
    <div class="print-seg" role="radiogroup" aria-label="${label}">${items.map(([val, text]) =>
      `<button type="button" role="radio" data-opt="${opt}" data-val="${val}" aria-checked="${opts[opt] === val}">${text}</button>`).join("")}
    </div>`;

  function toolbar() {
    if (opts.doc) return `<div class="print-bar">
      <strong class="print-bar-title"><i class="fas ${opts.doc.icon}"></i> ${opts.doc.label}</strong>
      <span class="print-spacer"></span>
      <button type="button" class="layer-btn active" data-act="print"><i class="fas fa-file-pdf"></i> พิมพ์ / บันทึก PDF</button>
      <button type="button" class="layer-btn" data-act="close" aria-label="ปิด"><i class="fas fa-times"></i> ปิด</button>
      <p class="print-hint">ในหน้าต่างพิมพ์เลือกปลายทาง <b>"บันทึกเป็น PDF"</b> หรือเลือกเครื่องพิมพ์${opts.doc.hint ? " · " + opts.doc.hint : ""}</p>
    </div>`;
    return `<div class="print-bar">
      <strong class="print-bar-title"><i class="fas ${opts.mode === "map" ? "fa-file-pdf" : "fa-print"}"></i>
        <span data-title></span></strong>
      <span class="print-opt-label">ขนาดกระดาษ</span>
      <select class="print-select" data-opt="paper" aria-label="ขนาดกระดาษ">
        ${(opts.mode === "map" ? ["A0", "A1", "A2", "A3", "A4", "A5"] : ["A3", "A4", "A5"]).map(p => `<option value="${p}" ${p === opts.paper ? "selected" : ""}>${p} (${PAPERS[p][0]}×${PAPERS[p][1]} มม.)</option>`).join("")}
        ${opts.mode === "map" ? `<option value="custom">กำหนดเอง…</option>` : ""}
      </select>
      ${opts.mode === "map" ? `<span class="print-custom" data-custom hidden>
        <input type="number" class="print-num" data-opt="cw" value="${opts.cw}" min="${CUSTOM_LIMIT[0]}" max="${CUSTOM_LIMIT[1]}" aria-label="กว้าง มม."> ×
        <input type="number" class="print-num" data-opt="ch" value="${opts.ch}" min="${CUSTOM_LIMIT[0]}" max="${CUSTOM_LIMIT[1]}" aria-label="ยาว มม."> มม.</span>
      <span class="print-opt-label">แนว</span>` + seg("orient", "แนวกระดาษ", [
        ["landscape", '<i class="fas fa-file fa-rotate-90"></i> แนวนอน'], ["portrait", '<i class="fas fa-file"></i> แนวตั้ง']]) : ""}
      <span class="print-opt-label">พื้นหลัง</span>
      ${seg("base", "พื้นหลังแผนที่", [["street", "แผนที่ถนน"], ["hybrid", "ดาวเทียม"], ["none", "ไม่มีพื้นหลัง"]])}
      <label class="print-check"><input type="checkbox" data-opt="labels" checked> ชื่อต้นทาง/ปลายทาง</label>
      <button type="button" class="layer-btn" data-act="fit"><i class="fas fa-expand-arrows-alt"></i> ให้เห็นทุกเส้น</button>
      <span class="print-spacer"></span>
      <button type="button" class="layer-btn active" data-act="print"><i class="fas fa-file-pdf"></i> พิมพ์ / บันทึก PDF</button>
      <button type="button" class="layer-btn" data-act="close" aria-label="ปิด"><i class="fas fa-times"></i> ปิด</button>
      <p class="print-hint">ลาก/ซูมแผนที่บนกระดาษเพื่อจัดมุม · คลิกข้อความในกระดาษเพื่อแก้ไข · ในหน้าต่างพิมพ์เลือกปลายทาง <b>"บันทึกเป็น PDF"</b> หรือเลือกเครื่องพิมพ์ <span data-zoom class="print-zoom"></span></p>
    </div>`;
  }

  const header = title => `
    <header class="print-head">
      <img src="${esc(TKTOrg.logoSrc())}" alt="">
      <div class="print-head-text">
        <h1 contenteditable="true" spellcheck="false">${title}</h1>
        <p>${esc(orgText())}</p>
      </div>
      <div class="print-date">ข้อมูล ณ วันที่<br><b>${thaiDate(new Date())}</b></div>
    </header>`;

  const NORTH = `<div class="print-north" aria-label="ทิศเหนือ">
    <svg viewBox="0 0 24 36" width="22" height="33" aria-hidden="true"><path d="M12 2 L21 30 L12 24 L3 30 Z" fill="#0d3b66"/><path d="M12 2 L12 24 L3 30 Z" fill="#fff" stroke="#0d3b66" stroke-width="1"/></svg>
    <b>N</b></div>`;

  const signs = labels => `<div class="print-sign">${labels.map(l => `
    <div><span class="print-sign-line"></span>${l}<br>(<span class="print-sign-name" contenteditable="true" spellcheck="false">..............................................</span>)</div>`).join("")}
  </div>`;

  function mapSheet() {
    return `<div class="print-fit"><div class="print-sheet" data-sheet>
      ${header("ผังโครงข่ายท่อประปา")}
      <div class="print-map-wrap"><div class="print-map" data-map></div>${NORTH}</div>
      <div class="print-foot">
        <div class="print-legend"><div class="print-legend-title">คำอธิบายสัญลักษณ์</div>${plantLegend(S().getLines())}${pipeLegend(TKTPlants.visibleLines(S().getLines()))}</div>
        ${signs(["ผู้จัดทำ", "ผู้ตรวจ"])}
      </div>
      <p class="print-source">แนวท่อจากการสำรวจภาคสนามและการวาดบนแผนที่ในระบบ TKT Smart Water · ตำแหน่งเป็นค่าโดยประมาณ ควรตรวจสอบหน้างานก่อนขุด</p>
    </div></div>`;
  }

  function reportDoc() {
    const a = TKTData.analytics;
    const lines = S().getLines();
    const len = S().lengthByType(lines);
    const total = Object.values(len).reduce((x, y) => x + y, 0);
    const plants = TKTData.gisNetwork.waterPlants;
    const sample = '<span class="print-tag is-sample">ข้อมูลตัวอย่าง</span>';
    const real = '<span class="print-tag is-real">ข้อมูลจากการสำรวจ</span>';
    const leaks = TKTData.features.sampleAlerts ? TKTData.leakReports : null;
    let n = 0;
    const h2 = (text, tag = "") => `<h2>${++n}. ${text} ${tag}</h2>`;

    const typeRows = TKTData.gisNetwork.pipeTypes.filter(t => len[t.id]).map(t => `
      <tr><td><span class="lg-line" style="background:${t.color}"></span> ${t.label}</td><td class="r">${t.diameterMm}</td>
      <td class="r">${num(Math.round(len[t.id]))}</td><td class="r">${(len[t.id] / total * 100).toFixed(1)}%</td></tr>`).join("");
    const lineRows = lines.map((l, i) => {
      const used = [...new Set(l.segments)].map(id => S().typeById(id).label).join(", ");
      return `<tr><td class="r">${i + 1}</td><td>${esc(S().lineName(l))}</td><td class="r">${num(Math.round(S().lengthM(l.points)))}</td>
        <td>${used}</td><td>${l.createdAt ? new Date(l.createdAt).toLocaleDateString("th-TH", { dateStyle: "medium" }) : "–"}</td>
        <td>${l.source === "map_draw" ? "วาดบนแผนที่" : "สำรวจ GPS"}</td></tr>`;
    }).join("");

    return `<div class="print-doc" data-sheet>
      ${header("รายงานสรุปสถานการณ์ระบบประปา")}

      <section>
        ${h2("ภาพรวมการผลิตและการจัดเก็บรายได้ (ประจำเดือน)", sample)}
        <table class="print-kv">
          <tr><th>ปริมาณน้ำผลิต</th><td>${num(a.waterProducedM3)} ลบ.ม.</td><th>รายได้ที่ต้องจัดเก็บ</th><td>${num(a.monthlyRevenue)} บาท</td></tr>
          <tr><th>ปริมาณน้ำที่จำหน่ายได้</th><td>${num(a.waterBilledM3)} ลบ.ม.</td><th>จัดเก็บได้แล้ว</th><td>${num(a.collectedRevenue)} บาท (${a.collectionPct}%)</td></tr>
          <tr><th>น้ำสูญเสีย (NRW)</th><td class="${a.nrwPct > NRW_TARGET ? "is-bad" : ""}">${num(a.waterLossM3)} ลบ.ม. (${a.nrwPct}%) · เป้าหมาย &lt; ${NRW_TARGET}%</td>
            <th>ค้างชำระ</th><td>${num(a.uncollectedRevenue)} บาท</td></tr>
        </table>
      </section>

      <section>
        ${h2("โรงผลิตน้ำประปา", sample)}
        <table class="print-table">
          <thead><tr><th>โรงผลิต</th><th>กำลังผลิต</th><th class="r">ผลิตจริง (ลบ.ม./วัน)</th><th>แหล่งน้ำดิบ</th><th>พื้นที่จ่ายน้ำ</th></tr></thead>
          <tbody>${plants.map(p => `<tr><td>${esc(p.name)}</td><td>${esc(p.capacity)}</td><td class="r">${num(p.dailyProduction)}</td>
            <td>${esc(p.rawWaterSource)}</td><td>${esc(p.zonesServed)}</td></tr>`).join("")}</tbody>
        </table>
      </section>

      ${leaks ? `<section>
        ${h2("เหตุท่อแตก/ท่อรั่ว", sample)}
        <table class="print-table">
          <thead><tr><th>เลขที่</th><th>สถานที่</th><th>ความรุนแรง</th><th>ผู้รับผิดชอบ</th><th>สถานะ</th></tr></thead>
          <tbody>${leaks.map(r => `<tr><td>${esc(r.id)}</td><td>${esc(r.locationName)}</td><td>${esc(r.severityTitle)}</td>
            <td>${esc(r.assignedStaffName || "–")}</td><td>${esc(r.status)}</td></tr>`).join("")}</tbody>
        </table>
      </section>` : ""}

      <section>
        ${h2("โครงข่ายท่อประปา", real)}
        <p>บันทึกแนวท่อในระบบแล้ว <b>${lines.length} เส้น</b> ความยาวรวม <b>${S().fmtLen(total)}</b></p>
        ${typeRows ? `<table class="print-table">
          <thead><tr><th>ชนิดท่อ</th><th class="r">ขนาด (มม.)</th><th class="r">ความยาว (ม.)</th><th class="r">สัดส่วน</th></tr></thead>
          <tbody>${typeRows}</tbody>
          <tfoot><tr><th>รวม</th><th></th><th class="r">${num(Math.round(total))}</th><th class="r">100%</th></tr></tfoot>
        </table>
        <table class="print-table">
          <thead><tr><th class="r">#</th><th>เส้นทาง</th><th class="r">ยาว (ม.)</th><th>ชนิดท่อ</th><th>บันทึกเมื่อ</th><th>ที่มา</th></tr></thead>
          <tbody>${lineRows}</tbody>
        </table>` : ""}
      </section>

      <section>
        ${h2("ข้อสังเกตและสิ่งที่ควรดำเนินการ")}
        <ul class="print-notes">${observations(a, lines, len, total).map(t => `<li>${t}</li>`).join("")}</ul>
        <div class="print-memo-label">หมายเหตุเพิ่มเติม</div>
        <div class="print-memo" contenteditable="true" spellcheck="false"></div>
      </section>

      <section class="print-map-page">
        ${h2("แผนผังโครงข่ายท่อประปา", real)}
        <div class="print-map-wrap"><div class="print-map" data-map></div>${NORTH}</div>
        <div class="print-legend"><div class="print-legend-title">คำอธิบายสัญลักษณ์</div>${pipeLegend(lines)}</div>
      </section>

      ${signs(["ผู้รายงาน", "ผู้อำนวยการกองการประปา"])}
    </div>`;
  }

  // ข้อสังเกตอัตโนมัติจากตัวเลข — แก้/เพิ่มได้ในช่อง "หมายเหตุเพิ่มเติม"
  function observations(a, lines, len, total) {
    const out = [];
    if (a.nrwPct > NRW_TARGET) out.push(`น้ำสูญเสีย ${a.nrwPct}% สูงกว่าเป้าหมาย ${NRW_TARGET}% (ประมาณ ${num(a.waterLossM3)} ลบ.ม./เดือน) ควรสำรวจหาจุดรั่วในโซนที่น้ำสูญเสียสูง`);
    else out.push(`น้ำสูญเสีย ${a.nrwPct}% อยู่ในเป้าหมาย (&lt; ${NRW_TARGET}%)`);
    if (a.collectionPct < 100) out.push(`จัดเก็บรายได้ได้ ${a.collectionPct}% ยังค้างชำระ ${num(a.uncollectedRevenue)} บาท ควรติดตามทวงถาม`);
    if (!lines.length) out.push("ยังไม่มีข้อมูลแนวท่อในระบบ ควรสำรวจและบันทึกแนวท่อเมนก่อน เพื่อใช้วางแผนซ่อมบำรุงและหาจุดรั่ว");
    else {
      out.push(`บันทึกแนวท่อแล้ว ${lines.length} เส้น รวม ${S().fmtLen(total)}`);
      const unnamed = lines.filter(l => !l.from || !l.to).length;
      if (unnamed) out.push(`มี ${unnamed} เส้นที่ยังไม่ระบุต้นทาง/ปลายทาง ควรเพิ่มชื่อเพื่อให้อ่านแผนผังได้ง่าย`);
      const ac = TKTData.gisNetwork.pipeTypes.filter(t => t.material === "AC").reduce((m, t) => m + (len[t.id] || 0), 0);
      if (ac) out.push(`พบท่อใยหิน (AC) ${S().fmtLen(ac)} เป็นท่อรุ่นเก่า แตกง่ายและมีแร่ใยหิน ควรจัดลำดับเปลี่ยนเป็นท่อ PVC/PE`);
    }
    return out;
  }

  return { open, close, pipeLegend };
})();
