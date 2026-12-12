/**
 * EcoPaw — ส่งออกแผนที่เป็น PDF / พิมพ์ลงกระดาษ (แบบเดียวกับ "ส่งออก PDF" แผนผังท่อของระบบประปา TKT: js/map-print.js)
 *   EcoPrint.open(map) — เปิดหน้าตัวอย่างขนาดกระดาษจริง: เลือก A0 A1 A2 A3 A4 A5 หรือกำหนดเอง (50–2000 มม.) × แนวนอน/ตั้ง
 *   พื้นหลังแผนที่ถนน/ดาวเทียม/ไม่มี · ป้ายชื่อหมู่บ้าน · รหัสคอก (ปิดเป็นค่าเริ่มต้น) · ลาก/ซูมแผนที่ในกระดาษเพื่อจัดมุม · คลิกข้อความในกระดาษเพื่อแก้
 *   ใช้การพิมพ์ของเบราว์เซอร์ (ปลายทาง "บันทึกเป็น PDF") — ไม่ต้องใช้ไลบรารีเพิ่ม · รอภาพแผนที่โหลดครบก่อนเปิดหน้าต่างพิมพ์
 * PDPA: ในแผ่นมีเฉพาะรหัสคอก/จุดสี/ความครอบคลุมรายหมู่ — ไม่มีชื่อเจ้าของ เบอร์โทร หรือบ้านเลขที่
 * ขนาดแผ่นตามตัวแปร CSS --pw/--ph (มม.) และ --k (= ด้านยาว ÷ 297) · ตัวอักษร/เส้น/จุดขยายตาม k แผนที่ใช้พื้นที่จริงของกระดาษ
 */
window.EcoPrint = (() => {
  const { esc, fmt, thDate, vName, COLOR, STATUS_TH } = UI;
  const ORG = "งานควบคุมโรค กองสาธารณสุขและสิ่งแวดล้อม เทศบาลตำบลท่าคันโท อำเภอท่าคันโท จังหวัดกาฬสินธุ์";
  const PAPERS = { A0: [841, 1189], A1: [594, 841], A2: [420, 594], A3: [297, 420], A4: [210, 297], A5: [148, 210] };   // กว้าง×ยาว มม. แนวตั้ง (ISO 216)
  const CUSTOM_LIMIT = [50, 2000];
  const BASE_NAME = { street: "แผนที่ถนน", sat: "ดาวเทียม", none: "ไม่มีพื้นหลัง" };

  let root = null, map = null, tiles = null, shapes = null, pageStyle = null, opts = null, opener = null, src = null;

  const kFactor = () => parseFloat(root && root.querySelector("[data-sheet]")?.style.getPropertyValue("--k")) || 1;
  function paperMm() {
    const [a, b] = opts.paper === "custom" ? [opts.cw, opts.ch] : PAPERS[opts.paper];
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return opts.orient === "landscape" ? [hi, lo] : [lo, hi];
  }
  const paperName = () => (opts.paper === "custom" ? `${opts.cw}×${opts.ch} มม.` : opts.paper);

  /** src = { center, zoom } ของแผนที่หลัก — ใช้เป็นมุมมองเริ่มต้นในกระดาษ */
  function open(srcMap) {
    if (root) close();
    opener = document.activeElement;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    src = srcMap ? { center: srcMap.getCenter(), zoom: srcMap.getZoom(), base: null } : null;
    opts = { orient: "landscape", base: (window.localStorage && localStorage.getItem("ecopaw.basemap.v1") === "sat") ? "sat" : "street", labels: true, ids: false, paper: "A4", cw: 420, ch: 297 };

    root = document.createElement("div");
    root.className = "print-overlay";
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "ส่งออกแผนที่ PDF");
    root.innerHTML = toolbar() + `<div class="print-stage">${sheet()}</div>`;
    document.body.appendChild(root);
    document.body.classList.add("print-open");
    pageStyle = document.createElement("style"); document.head.appendChild(pageStyle);
    applyPaper();
    root.addEventListener("click", onClick);
    root.addEventListener("change", onChange);
    document.addEventListener("keydown", onKey);
    buildMap();
    root.querySelector('[data-act="print"]').focus();
  }
  function close() {
    if (!root) return;
    document.removeEventListener("keydown", onKey);
    map && map.remove();
    root.remove(); pageStyle.remove();
    document.body.classList.remove("print-open");
    root = map = tiles = shapes = null;
    opener && opener.focus && opener.focus();
  }
  const onKey = e => { if (e.key === "Escape" && !e.target.isContentEditable) close(); };

  function onClick(e) {
    const btn = e.target.closest("button"); if (!btn) return;
    if (btn.dataset.opt) {
      opts[btn.dataset.opt] = btn.dataset.val;
      btn.parentElement.querySelectorAll("button").forEach(b => b.setAttribute("aria-checked", String(b === btn)));
      if (btn.dataset.opt === "orient") setOrient();
      if (btn.dataset.opt === "base") setBase();
    } else if (btn.dataset.act === "fit") fit();
    else if (btn.dataset.act === "print") doPrint();
    else if (btn.dataset.act === "close") close();
  }
  function onChange(e) {
    const o = e.target.dataset.opt;
    if (o === "labels" || o === "ids") { opts[o] = e.target.checked; drawShapes(); }
    else if (o === "paper") { opts.paper = e.target.value; root.querySelector("[data-custom]").toggleAttribute("hidden", opts.paper !== "custom"); setOrient(); }
    else if (o === "cw" || o === "ch") {
      const v = Math.round(Number(e.target.value));
      if (!(v >= CUSTOM_LIMIT[0] && v <= CUSTOM_LIMIT[1])) { e.target.setCustomValidity(`${CUSTOM_LIMIT[0]}–${CUSTOM_LIMIT[1]} มม.`); e.target.reportValidity(); return; }
      e.target.setCustomValidity(""); opts[o] = v;
      if (opts.paper === "custom") setOrient();
    }
  }

  // ขนาดกระดาษตอนพิมพ์ + ย่อภาพตัวอย่างบนจอให้พอดี (ตอนพิมพ์ย่อส่วนนี้ถูกยกเลิก)
  function applyPaper() {
    const [w, h] = paperMm(), k = Math.max(w, h) / 297;
    pageStyle.textContent = `@page { size: ${w}mm ${h}mm; margin: 0; }`;
    root.querySelector("[data-title]").textContent = `ส่งออกแผนที่ (${paperName()})`;
    const sh = root.querySelector("[data-sheet]");
    sh.style.setProperty("--pw", w); sh.style.setProperty("--ph", h); sh.style.setProperty("--k", k.toFixed(4));
    sh.classList.toggle("is-portrait", opts.orient === "portrait");
    const mmPx = 96 / 25.4, avail = Math.max(260, root.clientWidth - 48), z = Math.min(1, avail / (w * mmPx));
    const holder = sh.parentElement;
    sh.style.transformOrigin = "top left"; sh.style.transform = z < 1 ? `scale(${z})` : "";
    holder.style.width = `${w * mmPx * z}px`; holder.style.height = `${h * mmPx * z}px`;
    root.querySelector("[data-zoom]").textContent = z < 1 ? `ตัวอย่างย่อ ${Math.round(z * 100)}% (พิมพ์จริง 100%)` : "";
    map && map.invalidateSize({ pan: false });
  }
  function setOrient() {
    applyPaper();
    if (map) { map.removeControl(map._ecoScale); map._ecoScale = L.control.scale({ metric: true, imperial: false, position: "bottomleft", maxWidth: Math.round(160 * kFactor()) }).addTo(map); }
    drawShapes(); fit();
  }

  // ---------------------------------------------------------------- แผนที่ในกระดาษ
  function buildMap() {
    map = L.map(root.querySelector("[data-map]"), { zoomSnap: 0.25, zoomDelta: 0.5, zoomControl: true });
    map.attributionControl.setPrefix(false);
    map._ecoScale = L.control.scale({ metric: true, imperial: false, position: "bottomleft", maxWidth: Math.round(160 * kFactor()) }).addTo(map);
    shapes = L.layerGroup().addTo(map);
    setBase(); drawShapes();
    fit();
  }
  function setBase() {
    if (tiles) map.removeLayer(tiles); tiles = null;
    if (opts.base !== "none" && !UI.IN_ARTIFACT) { const b = MapCore.BASES[opts.base]; tiles = L.tileLayer(b.url, b.opt).addTo(map); tiles.bringToBack(); }
    map.getContainer().dataset.base = opts.base;
  }
  function drawShapes() {
    shapes.clearLayers();
    const k = kFactor(), db = Store.db;
    // ขอบเขตหมู่บ้านที่วาดไว้ ระบายสีตามความครอบคลุมการฉีด
    db.villages.filter(v => v.poly && v.poly.length >= 3).forEach(v => {
      const s = Store.villageStats(v.id), cv = UI.coverage(s.pct);
      const pg = L.polygon(v.poly, { color: "#0D3B66", weight: 2 * k, fillColor: cv.c, fillOpacity: 0.28, interactive: false }).addTo(shapes);
      if (opts.labels) L.tooltip({ permanent: true, direction: "center", className: "print-label", interactive: false })
        .setLatLng(pg.getBounds().getCenter()).setContent(`ม.${v.moo} ${v.tambon === "นาตาล" ? "นาตาล" : "ท่าคันโท"}<br>${Math.round(s.pct)}%`).addTo(shapes);
    });
    // รัศมีเคสโรค
    db.cases.forEach(c => {
      L.circle([c.lat, c.lng], { radius: c.radiusM, color: COLOR.hot, weight: 2 * k, dashArray: `${6 * k} ${6 * k}`, fillColor: COLOR.hot, fillOpacity: 0.05, interactive: false }).addTo(shapes);
    });
    // จุดคอก (ไม่มีชื่อเจ้าของ)
    db.premises.filter(p => p.lat != null).forEach(p => {
      const st = Store.premiseStatus(p.id);
      L.circleMarker([p.lat, p.lng], { radius: 5 * k, color: "#fff", weight: 1.6 * k, fillColor: COLOR[st], fillOpacity: 1, interactive: false }).addTo(shapes);
      if (opts.ids) L.tooltip({ permanent: true, direction: "top", offset: [0, -5 * k], className: "print-label pid", interactive: false }).setLatLng([p.lat, p.lng]).setContent(esc(p.id)).addTo(shapes);
    });
  }
  /** ให้เห็นทุกจุดคอกและขอบเขตหมู่บ้าน — ไม่มีเลย = มุมมองมาตรฐาน */
  function fit() {
    const pts = [];
    Store.db.premises.forEach(p => p.lat != null && pts.push([p.lat, p.lng]));
    Store.db.villages.forEach(v => v.poly && v.poly.forEach(q => pts.push(q)));
    if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 18, animate: false });
    else map.setView(MapCore.DEFAULT_VIEW.center, MapCore.DEFAULT_VIEW.zoom, { animate: false });
  }
  // รอภาพแผนที่ฐานโหลดครบก่อนเปิดหน้าต่างพิมพ์ (ไม่อย่างนั้นแผนที่ขาดเป็นช่อง)
  function tilesReady(ms) {
    const t0 = Date.now();
    return new Promise(res => (function poll() { if (!tiles || !tiles.isLoading() || Date.now() - t0 > ms) res(); else setTimeout(poll, 150); })());
  }
  async function doPrint() {
    const btn = root.querySelector('[data-act="print"]'), html = btn.innerHTML;
    btn.disabled = true; btn.textContent = "กำลังโหลดแผนที่…";
    await tilesReady(10000);
    btn.disabled = false; btn.innerHTML = html;
    window.print();
  }

  // ---------------------------------------------------------------- HTML
  const seg = (opt, label, items) => `<div class="print-seg" role="radiogroup" aria-label="${label}">${items.map(([val, text]) =>
    `<button type="button" role="radio" data-opt="${opt}" data-val="${val}" aria-checked="${opts[opt] === val}">${text}</button>`).join("")}</div>`;
  function toolbar() {
    return `<div class="print-bar">
      <strong class="print-bar-title"><span data-title></span></strong>
      <span class="print-opt-label">ขนาดกระดาษ</span>
      <select class="print-select" data-opt="paper" aria-label="ขนาดกระดาษ">${Object.keys(PAPERS).map(p => `<option value="${p}"${p === opts.paper ? " selected" : ""}>${p} (${PAPERS[p][0]}×${PAPERS[p][1]} มม.)</option>`).join("")}<option value="custom">กำหนดเอง…</option></select>
      <span class="print-custom" data-custom hidden>
        <input type="number" class="print-num" data-opt="cw" value="${opts.cw}" min="${CUSTOM_LIMIT[0]}" max="${CUSTOM_LIMIT[1]}" aria-label="กว้าง มม."> ×
        <input type="number" class="print-num" data-opt="ch" value="${opts.ch}" min="${CUSTOM_LIMIT[0]}" max="${CUSTOM_LIMIT[1]}" aria-label="ยาว มม."> มม.</span>
      <span class="print-opt-label">แนว</span>${seg("orient", "แนวกระดาษ", [["landscape", "แนวนอน"], ["portrait", "แนวตั้ง"]])}
      <span class="print-opt-label">พื้นหลัง</span>${seg("base", "พื้นหลังแผนที่", [["street", "แผนที่ถนน"], ["sat", "ดาวเทียม"], ["none", "ไม่มีพื้นหลัง"]])}
      <label class="print-check"><input type="checkbox" data-opt="labels" checked> ชื่อหมู่บ้าน</label>
      <label class="print-check"><input type="checkbox" data-opt="ids"> รหัสคอก</label>
      <button type="button" class="btn line sm" data-act="fit">ให้เห็นทุกจุด</button>
      <span class="print-spacer"></span>
      <button type="button" class="btn sm" data-act="print">พิมพ์ / บันทึก PDF</button>
      <button type="button" class="btn line sm" data-act="close" aria-label="ปิด">ปิด</button>
      <p class="print-hint">ลาก/ซูมแผนที่บนกระดาษเพื่อจัดมุม · คลิกข้อความในกระดาษเพื่อแก้ไข · ในหน้าต่างพิมพ์เลือกปลายทาง <b>"บันทึกเป็น PDF"</b> หรือเลือกเครื่องพิมพ์ <span data-zoom class="print-zoom"></span></p>
    </div>`;
  }
  function legend() {
    const c = Store.db.campaign, db = Store.db;
    const cnt = {}; db.premises.forEach(p => { if (p.lat != null) { const s = Store.premiseStatus(p.id); cnt[s] = (cnt[s] || 0) + 1; } });
    const pins = db.premises.filter(p => p.lat != null).length;
    const dots = ["todo", "partial", "done", "followup", "hot", "none"].filter(s => cnt[s]).map(s => `<li><span class="lg-dot" style="background:${COLOR[s]}"></span><span>${STATUS_TH[s]}</span><b>${fmt(cnt[s])}</b></li>`).join("");
    const drawn = db.villages.some(v => v.poly);
    return `<div class="print-legend"><div class="print-legend-title">คำอธิบายสัญลักษณ์</div>
      <ul class="lg-list">
        ${dots}
        ${drawn ? `<li><span class="lg-sq" style="background:${COLOR.done}"></span><span>พื้นที่หมู่บ้าน ≥ ${c.targetPct}%</span><b></b></li>
        <li><span class="lg-sq" style="background:${COLOR.partial}"></span><span>พื้นที่หมู่บ้าน 60–${c.targetPct - 1}%</span><b></b></li>
        <li><span class="lg-sq" style="background:${COLOR.hot}"></span><span>พื้นที่หมู่บ้านต่ำกว่า 60%</span><b></b></li>` : ""}
        ${db.cases.length ? `<li><span class="lg-ring"></span><span>รัศมีเฝ้าระวังเคสโรค</span><b></b></li>` : ""}
        <li class="lg-total"><span></span><span>จุดเลี้ยงที่มีพิกัด</span><b>${fmt(pins)} / ${fmt(db.premises.length)}</b></li>
      </ul></div>`;
  }
  const NORTH = `<div class="print-north" aria-label="ทิศเหนือ"><svg viewBox="0 0 24 36" width="22" height="33" aria-hidden="true"><path d="M12 2 L21 30 L12 24 L3 30 Z" fill="#0d3b66"/><path d="M12 2 L12 24 L3 30 Z" fill="#fff" stroke="#0d3b66" stroke-width="1"/></svg><b>N</b></div>`;
  function sheet() {
    const c = Store.db.campaign;
    return `<div class="print-fit"><div class="print-sheet" data-sheet>
      <header class="print-head"><img src="../images/tkt_logo.png" alt="">
        <div class="print-head-text"><h1 contenteditable="true" spellcheck="false">แผนที่สถานะการฉีดวัคซีนและจุดเลี้ยงสัตว์</h1><p>${ORG}</p><p contenteditable="true" spellcheck="false">${esc(c.name)} · วัคซีน ${esc(c.vaccine)} ล็อต ${esc(c.lot)}</p></div>
        <div class="print-date">ข้อมูล ณ วันที่<br><b>${thDate(new Date().toISOString())}</b></div></header>
      <div class="print-map-wrap"><div class="print-map" data-map></div>${NORTH}</div>
      <div class="print-foot">${legend()}
        <div class="print-sign">${["ผู้จัดทำ", "หัวหน้างานควบคุมโรค"].map(l => `<div><span class="print-sign-line"></span>${l}<br>(<span contenteditable="true" spellcheck="false">..............................................</span>)</div>`).join("")}</div></div>
      <p class="print-source">ต้นแบบ — ข้อมูลทั้งหมดเป็นข้อมูลสมมติ ไม่ใช่ข้อมูลจริง · ไม่แสดงชื่อเจ้าของสัตว์ตามหลัก PDPA · ตำแหน่งเป็นค่าโดยประมาณ (GPS/ปักหมุดด้วยมือ)</p>
    </div></div>`;
  }
  return { open, close };
})();
