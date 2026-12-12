/**
 * EcoPaw — แอปภาคสนาม (เว็บแอป + APK ใช้โค้ดชุดเดียวกัน) · ออกแบบตามแอปจดมิเตอร์ของ TKT: ตัวใหญ่ ปุ่มใหญ่ GPS เปิดตลอด
 *   #home            แผนที่คอก (ถนน/ดาวเทียม) + ตำแหน่งฉัน + ค้นหา + คอกใกล้ฉันที่สุด
 *   #list[-กรอง]     รายชื่อคอก (กรอง = รหัสหมู่ เช่น TK01 · nogeo = ยังไม่มีพิกัด · hot = เลยนัด)
 *   #todo            งานค้าง: เลยวันนัด / นัดฉีดซ้ำ
 *   #farm-<รหัส>     บันทึกวัคซีนรายตัว + พิกัดคอก (บันทึกเองตอนกดบันทึก ถ้ายังไม่มีพิกัด — เหมือนพิกัดมิเตอร์)
 *   #pick-<รหัส>     ปักหมุดพิกัดคอกบนแผนที่ (แตะ/ลาก/ใช้ตำแหน่งฉัน/วางพิกัด)
 * ทำงานออฟไลน์: ทุกการบันทึกเก็บในเครื่องก่อน (outbox) แล้วส่งเองเมื่อมีสัญญาณ
 */
(() => {
  const { $, $$, esc, fmt, thDate, vName, age, sexTh, REASON, STATUS_TH, COLOR, badge, IN_ARTIFACT, toast, ask } = UI;
  const view = $("#view");
  let refresh = null;
  const NEAR_LIMIT = 4;

  // ---------------------------------------------------------------- ป้าย GPS (มุมขวาบน)
  function renderGps() {
    const g = MapCore.gps, txt = IN_ARTIFACT ? "ไม่มี GPS" : MapCore.GPS_TEXT[g.state];
    $$("[data-gps]").forEach(b => {
      b.className = "gps " + (IN_ARTIFACT ? "off" : g.state);
      b.querySelector("[data-gps-text]").textContent = txt;
      b.title = IN_ARTIFACT ? "หน้าทดลองบนเว็บใช้ GPS ไม่ได้ — ใช้แตะบนแผนที่แทน" : "สถานะตำแหน่ง: " + txt + (g.fix ? ` แม่นยำประมาณ ${g.fix.acc} เมตร` : "");
    });
  }
  $$("[data-gps]").forEach(b => b.addEventListener("click", () => {
    const g = MapCore.gps;
    toast(IN_ARTIFACT ? "หน้าทดลองบนเว็บใช้ GPS ไม่ได้ — ติดตั้ง APK หรือเปิดจากเซิร์ฟเวอร์ (HTTPS)" : g.fix ? `ตำแหน่งแม่นยำประมาณ ±${g.fix.acc} ม.` : g.state === "off" ? "เปิด GPS และอนุญาตตำแหน่งให้แอปนี้" : "กำลังหาตำแหน่ง… ออกไปที่โล่งจะเร็วขึ้น");
  }));

  // ---------------------------------------------------------------- หน้าแรก: แผนที่ + ค้นหา + ใกล้ฉัน
  function viewHome() {
    const o = Store.overview(), c = Store.db.campaign;
    view.innerHTML = `
      <section class="screen">
        <div class="top-row"><div><div class="h-title">บันทึกวัคซีน</div><div class="h-sub">${esc(c.name)} · ล็อต ${esc(c.lot)}</div></div></div>
        <div class="progress"><div class="t"><span>ฉีดแล้ว <b class="num">${fmt(o.given)}</b> / ${fmt(o.eligible)} ตัว</span><span class="pct num">${o.pct.toFixed(1)}%</span></div>
          <div class="bar"><i style="width:${Math.min(100, o.pct)}%"></i><s style="left:${c.targetPct}%" title="เป้า ${c.targetPct}%"></s></div>
          <div class="sub">เป้าหมายร้อยละ ${c.targetPct} · คงเหลือวัคซีน ${fmt(c.dosesLeft)} โด๊ส</div></div>
        <div class="mapbox" id="mapBox"><div id="map" role="region" aria-label="แผนที่คอกสัตว์และตำแหน่งฉัน"></div>
          <button class="map-btn me" id="mapMe" type="button">ตำแหน่งฉัน</button>
          ${IN_ARTIFACT ? '<span class="map-note">หน้าทดลอง: ไม่แสดงภาพแผนที่</span>' : '<button class="map-btn base" id="mapBase" type="button"></button>'}
          <button class="map-btn big" id="mapBig" type="button">ขยายแผนที่</button></div>
        <div class="legend">${["todo", "partial", "done", "followup", "hot"].map(s => `<span><i class="dot" style="background:${COLOR[s]}"></i>${STATUS_TH[s]}</span>`).join("")}<span><i class="dot" style="background:#1A73E8"></i>ฉัน</span><span class="cnt" id="mapCount"></span></div>
        <label class="search" for="q"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#4B5560" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>
          <input id="q" type="search" autocomplete="off" placeholder="ค้นหา รหัสคอก / ชื่อคอก / บ้านเลขที่"></label>
        <div class="list" id="near"></div>
        ${o.unpinned ? `<a class="notice" href="#list-nogeo">ยังไม่มีพิกัด <b>${o.unpinned}</b> คอก — แตะเพื่อดูรายชื่อแล้วปักหมุด ›</a>` : ""}
      </section>`;
    // ---- แผนที่ (แบบแอปจดมิเตอร์)
    const mc = MapCore.create($("#map"), { tiles: !IN_ARTIFACT, zoom: 14 });
    const map = mc.map, layer = L.layerGroup().addTo(map), me = MapCore.meMarker(map);
    let markers = {}, autoCode = null, followed = false;
    const baseBtn = $("#mapBase");
    const paintBase = () => { if (baseBtn) baseBtn.textContent = mc.base() === "sat" ? "แผนที่" : "ดาวเทียม"; };
    if (baseBtn) baseBtn.onclick = () => { mc.toggleBase(); paintBase(); };
    paintBase();
    const popup = p => UI.premisePopup(p, [{ href: `#farm-${p.id}`, label: "บันทึกวัคซีนคอกนี้ ›" }], MapCore.gps.fix ? MapCore.distM(MapCore.gps.fix, p) : null);
    function draw() {
      layer.clearLayers();
      UI.drawVillages(layer, { fillOpacity: 0.06, labels: false });
      markers = UI.drawPremises(layer, popup, 10);
      UI.drawCases(layer);
      const n = Object.keys(markers).length;
      $("#mapCount").textContent = `มีพิกัด ${fmt(n)} คอก`;
    }
    function autoPopup() {   // เดินเข้าใกล้คอก ≤ 40 ม. → ป๊อปอัปเปิดเอง (ครั้งเดียวต่อคอก)
      const f = MapCore.gps.fix; if (!f) return;
      let best = null, bd = Infinity;
      Store.db.premises.forEach(p => { if (p.lat == null) return; const d = MapCore.distM(f, p); if (d < bd) { bd = d; best = p; } });
      if (best && bd <= MapCore.NEAR_POPUP_M && best.id !== autoCode && markers[best.id]) { autoCode = best.id; markers[best.id].setPopupContent(popup(best)); markers[best.id].openPopup(); }
    }
    function onFix() {
      const f = MapCore.gps.fix; if (!f) return;
      me.update(f);
      if (!followed) { followed = true; cancelAnimationFrame(map._fitRaf); map.invalidateSize(); map.setView([f.lat, f.lng], 17, { animate: false }); }
      autoPopup(); renderNear();
    }
    $("#mapMe").onclick = () => { const f = MapCore.gps.fix; if (f) map.setView([f.lat, f.lng], Math.max(map.getZoom(), 18)); else toast(IN_ARTIFACT ? "หน้าทดลองบนเว็บใช้ GPS ไม่ได้" : "ยังหาตำแหน่งไม่ได้ — รอสักครู่"); };
    $("#mapBig").onclick = () => { const big = !$("#mapBox").classList.contains("big"); $("#mapBox").classList.toggle("big", big); $("#mapBig").textContent = big ? "ย่อแผนที่" : "ขยายแผนที่"; setTimeout(() => map._mapPane && map.invalidateSize(), 60); };
    draw();
    if (MapCore.gps.fix) { onFix(); } else UI.fitVillages(map, 16);
    const unsub = MapCore.onGps(onFix);

    // ---- ค้นหา / ใกล้ฉัน
    let lastNear = null;
    function renderNear(force) {
      const q = $("#q").value.trim().toLowerCase(), box = $("#near");
      if (q) {
        const hits = Store.db.premises.filter(p => { const o = Store.owner(p.ownerId); return [p.id, p.name, o?.houseNo, vName(Store.village(p.villageId))].some(x => String(x ?? "").toLowerCase().includes(q)); }).slice(0, 30);
        box.innerHTML = `<div class="section-label">ผลการค้นหา ${hits.length} คอก</div>` + (hits.map(p => card(p)).join("") || '<div class="empty">ไม่พบคอก</div>');
        return;
      }
      const f = MapCore.gps.fix;
      if (!f) { box.innerHTML = ""; return; }
      if (!force && lastNear && MapCore.distM(lastNear, f) < 8) return;
      lastNear = { lat: f.lat, lng: f.lng };
      const list = Store.db.premises.filter(p => p.lat != null).map(p => ({ p, d: MapCore.distM(f, p) })).sort((a, b) => a.d - b.d).slice(0, NEAR_LIMIT);
      box.innerHTML = `<div class="section-label">ใกล้ฉันที่สุด</div>` + list.map(x => card(x.p, x.d)).join("");
    }
    $("#q").oninput = () => renderNear(true);
    renderNear(true);
    UI.onCleanup(() => { unsub(); map.remove(); });
    refresh = () => { draw(); renderNear(true); };
  }

  /** การ์ดคอก (แบบการ์ดบ้านของแอปจดมิเตอร์) */
  function card(p, dist) {
    const st = Store.premiseStatus(p.id), s = Store.statsFor(Store.animalsAt(p.id)), o = Store.owner(p.ownerId);
    return `<a class="hcard ${st}" href="#farm-${p.id}"><div class="hrow"><span class="no">${esc(p.id)}</span>${dist != null ? `<span class="dist">${MapCore.fmtDist(dist)}</span>` : ""}</div>
      <div class="nm">${esc(p.name)} <span class="muted">· บ้านเลขที่ ${esc(o?.houseNo)}</span></div>
      <div class="meta">${badge(st)} <span class="num">ฉีด ${s.given}/${s.eligible}</span>${p.lat == null ? ' <span class="st nogeo">ยังไม่มีพิกัด</span>' : ""}</div></a>`;
  }

  // ---------------------------------------------------------------- รายชื่อคอก
  function viewList(filter) {
    const isV = /^(TK|NT)\d\d$/.test(filter);
    let vf = isV ? filter : "", sf = isV ? "" : filter;
    view.innerHTML = `<section class="screen">
      <div class="top-row"><div><div class="h-title">รายชื่อคอก</div><div class="h-sub">${fmt(Store.db.premises.length)} คอก · ${Store.db.villages.length} หมู่บ้าน</div></div><a class="btn" href="#new${vf ? "-" + vf : ""}" style="margin-left:auto">+ เพิ่มคอก</a></div>
      <label class="field">หมู่บ้าน<select id="vsel"><option value="">ทุกหมู่บ้าน</option>${Store.db.villages.map(v => `<option value="${v.id}">${esc(vName(v))}</option>`).join("")}</select></label>
      <div class="chips" id="chips"></div><div class="list" id="plist"></div></section>`;
    $("#vsel").value = vf;
    const F = { "": "ทั้งหมด", todo: "ยังไม่ได้ฉีด", partial: "บางส่วน", hot: "เลยนัด", followup: "นัดซ้ำ", done: "ครบ", nogeo: "ยังไม่มีพิกัด" };
    function draw() {
      $("#chips").innerHTML = Object.entries(F).map(([k, t]) => `<button data-f="${k}" class="${k === sf ? "on" : ""}">${t}</button>`).join("");
      const rows = Store.db.premises.filter(p => (!vf || p.villageId === vf) && (sf === "nogeo" ? p.lat == null : !sf || Store.premiseStatus(p.id) === sf));
      $("#plist").innerHTML = `<div class="section-label">${rows.length} คอก</div>` + (rows.map(p => card(p)).join("") || `<div class="empty">${Store.db.premises.length ? "ไม่พบคอก" : "ยังไม่มีข้อมูลคอก — แตะ “+ เพิ่มคอก” เพื่อเริ่มบันทึกข้อมูลจริง"}</div>`);
    }
    $("#vsel").onchange = e => { vf = e.target.value; draw(); };
    $("#chips").onclick = e => { const f = e.target.dataset.f; if (f === undefined) return; sf = f; draw(); };
    draw(); refresh = draw;
  }

  // ---------------------------------------------------------------- งานค้าง
  function viewTodo() {
    function draw() {
      const fus = Store.followups(), soon = Date.now() + 7 * 864e5;
      const late = fus.filter(f => f.overdue), next = fus.filter(f => !f.overdue && f.due <= soon), later = fus.filter(f => !f.overdue && f.due > soon);
      const row = f => `<a class="hcard ${f.overdue ? "hot" : "followup"}" href="#farm-${f.premise.id}"><div class="hrow"><span class="no">${esc(f.animal.tag || Store.sp(f.animal.species).th)}</span><span class="dist">${f.overdue ? "เลยนัด" : "นัด"} ${thDate(f.due)}</span></div>
        <div class="nm">${Store.sp(f.animal.species).th} · คอก ${esc(f.premise.id)} ${esc(f.premise.name)}</div><div class="meta"><span class="st ${f.overdue ? "hot" : "followup"}">${REASON[f.reason]}</span> <span class="muted">${esc(vName(Store.village(f.premise.villageId)))}</span></div></a>`;
      view.innerHTML = `<section class="screen">
        <div class="top-row"><div><div class="h-title">งานค้าง</div><div class="h-sub">สัตว์ที่ยังไม่ได้ฉีดและมีวันนัดซ้ำ</div></div></div>
        <div class="section-label red">เลยวันนัด (${late.length})</div><div class="list">${late.map(row).join("") || '<div class="empty">ไม่มี</div>'}</div>
        <div class="section-label">ครบนัดภายใน 7 วัน (${next.length})</div><div class="list">${next.map(row).join("") || '<div class="empty">ไม่มี</div>'}</div>
        <div class="section-label">นัดถัดไป (${later.length})</div><div class="list">${later.slice(0, 30).map(row).join("") || '<div class="empty">ไม่มี</div>'}</div></section>`;
    }
    draw(); refresh = draw;
  }

  // ---------------------------------------------------------------- หน้าคอก: บันทึกวัคซีน + พิกัด
  // พิกัดคอก (ยกจากพิกัดมิเตอร์ของ TKT): บันทึกเองตอนกดบันทึกเฉพาะคอกที่ยังไม่มีพิกัด — มีพิกัดแล้วไม่ทับ
  // ยกเว้นกดปุ่ม "พิกัด" ก่อน (ปิดเป็นค่าเริ่มต้น ต้องกดเองทุกครั้ง) = บันทึกตำแหน่งตอนนี้แทนพิกัดเดิม (ของเดิมเก็บใน prev)
  // GPS ยังไม่แม่นตอนกดบันทึก = รอต่อได้ถึง 90 วินาทีขณะยังอยู่หน้าคอกนี้
  const GEO_WAIT_MS = 90000;
  let pendingGeo = null;
  function saveGeo(p, force) {
    const had = p.lat != null;
    if (had && !force) return { state: "kept" };
    if (IN_ARTIFACT) return { state: "nogps" };
    if (!MapCore.gpsReady()) { pendingGeo = { id: p.id, force, until: Date.now() + GEO_WAIT_MS }; return { state: "waiting" }; }
    const f = MapCore.gps.fix; Store.pinPremise(p.id, f.lat, f.lng, f.acc, "gps");
    return { state: had ? "moved" : "saved", acc: f.acc };
  }
  const GEO_MSG = {
    saved: g => `บันทึกพิกัดคอกแล้ว (±${g.acc} ม.)`, moved: g => `บันทึกพิกัดใหม่แทนของเดิมแล้ว (±${g.acc} ม.)`,
    kept: () => "คอกนี้มีพิกัดอยู่แล้ว", waiting: () => "กำลังหาตำแหน่งเพื่อบันทึกพิกัด… ยืนที่คอกสักครู่",
    none: () => "ยังไม่ได้พิกัด — กด \"ปักบนแผนที่\" หรือจะบันทึกเองครั้งหน้า", nogps: () => "หน้าทดลองไม่มี GPS — ใช้ปุ่ม \"ปักบนแผนที่\" แทน"
  };

  function viewFarm(id) {
    const p = Store.premise(id);
    if (!p) { view.innerHTML = `<div class="empty">ไม่พบคอก ${esc(id)}</div>`; return; }
    const v = Store.village(p.villageId), o = Store.owner(p.ownerId), c = Store.db.campaign;
    let sel = new Set(), geoForce = false, lastGeo = null;
    view.innerHTML = `
      <section class="screen farm">
        <div class="top-row"><button class="back" type="button" onclick="history.length > 1 ? history.back() : (location.hash = '#home')">‹ กลับ</button></div>
        <div class="hcard head"><div class="hrow"><span class="no">${esc(p.id)}</span>
            <span class="hbtns"><button class="geo-btn" id="geoBtn" type="button" aria-pressed="false" title="กดก่อนบันทึก = บันทึกตำแหน่งตอนนี้เป็นพิกัดคอก">พิกัด</button><a class="geo-btn" href="#pick-${p.id}">ปักบนแผนที่</a></span></div>
          <div class="nm">${esc(p.name)} <span class="muted">· ${esc(p.kind)}</span></div>
          <div class="meta">${esc(vName(v))} · บ้านเลขที่ ${esc(o?.houseNo)}</div>
          <div class="geo-line" id="geoLine"></div></div>
        <div class="result" id="result" hidden></div>
        <div class="sub-head"><h2>สัตว์ในรอบ ${esc(c.name)}</h2><button class="link" id="selAll" type="button">เลือกตัวที่ยังไม่ฉีดทั้งหมด</button></div>
        <div class="alist" id="alist"></div>
        <button class="btn line wide" id="addA" type="button">+ เพิ่มสัตว์ลงทะเบียน</button>
        <div class="sub-head"><h2>สัตว์อื่นในคอก</h2></div><div class="others" id="others"></div>
        <dl class="owner">
          <dt>เจ้าของ</dt><dd>${esc(o?.name)} <span class="st none">ข้อมูลสมมติ</span></dd>
          <dt>โทร</dt><dd>08x-xxx-${esc(o?.phoneLast4)} <button class="btn line sm" type="button" onclick="EcoToast('ต้นแบบ: ของจริงจะโทรออกโดยไม่แสดงเลขเต็ม')">โทร</button></dd>
          <dt>เลขบัตรประชาชน</dt><dd class="muted">ไม่เก็บในเครื่อง (PDPA)</dd>
        </dl>
      </section>
      <div class="actbar"><div class="in">
        <div class="why"><span class="lab">ไม่ได้ฉีด เพราะ (ระบบนัดซ้ำให้)</span>${Object.entries(REASON).map(([k, t]) => `<button type="button" data-r="${k}">${t}</button>`).join("")}</div>
        <button class="btn green go" id="go" type="button">บันทึก ฉีดแล้ว <span id="goN">0 ตัว</span></button>
      </div></div>
      <dialog id="addDlg"><form method="dialog" id="addForm">
        <h3>เพิ่มสัตว์ลงทะเบียน</h3>
        <label>ชนิด<select name="species">${Object.entries(Store.db.species).map(([k, s]) => `<option value="${k}">${s.th}</option>`).join("")}</select></label>
        <label>เบอร์ป้ายหู / ไมโครชิป / ชื่อ<input name="tag" placeholder="เช่น 0512 (เว้นว่างได้ถ้ายังไม่มี)"></label>
        <label>เพศ<select name="sex"><option>เมีย</option><option>ผู้</option></select></label>
        <label>อายุ (เดือน)<input name="age" type="number" min="0" max="300" value="12" inputmode="numeric"></label>
        <div class="row"><button class="btn line" value="cancel" formnovalidate>ยกเลิก</button><button class="btn" value="ok">เพิ่ม</button></div>
      </form></dialog>`;
    document.body.classList.add("has-actbar");
    UI.onCleanup(() => { document.body.classList.remove("has-actbar"); pendingGeo = null; });

    function paintGeo() {
      const q = Store.premise(id), line = $("#geoLine"); if (!line) return;
      line.innerHTML = q.lat != null
        ? `<b>พิกัด</b> <span class="num">${q.lat.toFixed(6)}, ${q.lng.toFixed(6)}</span> <span class="muted">(${q.acc ? `±${q.acc} ม.` : "ปักบนแผนที่"})</span>`
        : `<b class="red">ยังไม่มีพิกัด</b> <span class="muted">— ยืนที่คอกแล้วกดบันทึก ระบบจะเก็บพิกัดให้เอง</span>`;
      const b = $("#geoBtn"); b.setAttribute("aria-pressed", geoForce ? "true" : "false"); b.textContent = geoForce ? "พิกัดใหม่ ✓" : "พิกัด";
    }
    function paintResult(n, label) {
      const r = $("#result"); if (!lastGeo) return;
      r.hidden = false;
      r.innerHTML = `<div class="ok">✓ ${label}</div><div class="loc">${GEO_MSG[lastGeo.state](lastGeo)}</div>`;
    }
    function draw() {
      const animals = Store.animalsAt(id), camp = animals.filter(Store.inCampaign), other = animals.filter(a => !Store.inCampaign(a));
      $("#alist").innerHTML = camp.map(a => {
        const lv = Store.lastVax(a.id), fu = Store.followupOf(a), warn = !lv && (a.pregnantMonths >= 6 || (a.ageMonths != null && a.ageMonths < 4));
        let cls = "", box = sel.has(a.id) ? "☑" : "☐", note = "";
        if (lv?.result === "given") { cls = "given"; box = "✓"; note = `ฉีดแล้ว ${thDate(lv.at)}`; }
        else if (lv) { cls = "skip"; box = "✕"; note = `${REASON[lv.result]} → นัด ${thDate(fu.due)}${fu.overdue ? " (เลยนัด)" : ""}`; }
        else if (warn) { cls = "warn"; note = a.pregnantMonths >= 6 ? `ตั้งท้อง ${a.pregnantMonths} เดือน — ควรเว้น` : `อายุ ${age(a.ageMonths)} — ยังเล็ก`; }
        if (sel.has(a.id)) cls += " sel";
        return `<button type="button" class="arow ${cls}" data-a="${a.id}" aria-pressed="${sel.has(a.id)}"><span class="ck">${box}</span>
          <span class="tg num">${esc(a.tag || "—")}</span><span class="inf">${Store.sp(a.species).th} · ${esc(sexTh(a.sex))} · ${age(a.ageMonths)}${note ? `<small>${note}</small>` : ""}</span>${lv && !lv.synced ? '<span class="q">รอส่ง</span>' : ""}</button>`;
      }).join("") || '<div class="empty">ไม่มีสัตว์ในรอบนี้</div>';
      $("#others").innerHTML = other.length ? other.map(a => `<span>${Store.sp(a.species).th}${a.name ? " “" + esc(a.name) + "”" : a.tag ? " " + esc(a.tag) : ""} · ${age(a.ageMonths)}</span>`).join("") : '<span class="muted">—</span>';
      $("#goN").textContent = `${sel.size} ตัว`;
      $("#go").disabled = !sel.size;
      $$(".why button").forEach(b => b.disabled = !sel.size);
      paintGeo();
    }
    $("#geoBtn").onclick = () => { geoForce = !geoForce; paintGeo(); if (geoForce) toast("กดบันทึกครั้งถัดไป = เก็บตำแหน่งตอนนี้เป็นพิกัดคอก"); };
    $("#addA").onclick = () => $("#addDlg").showModal();
    $("#alist").onclick = async e => {
      const t = e.target.closest("[data-a]"); if (!t) return;
      const aid = t.dataset.a, lv = Store.lastVax(aid);
      if (lv) {
        if (lv.synced) toast("ส่งเข้าระบบแล้ว — แก้ไขต้องให้หัวหน้างานอนุมัติ");
        else if (await ask("ยกเลิกรายการนี้? (ยังไม่ได้ส่งเข้าระบบ)", "ยกเลิกรายการ")) { Store.undoVaccination(aid); toast("ยกเลิกแล้ว"); }
        return;
      }
      sel.has(aid) ? sel.delete(aid) : sel.add(aid); draw();
    };
    $("#selAll").onclick = () => { Store.animalsAt(id).filter(a => Store.inCampaign(a) && !Store.lastVax(a.id) && (a.ageMonths == null || a.ageMonths >= 4) && !(a.pregnantMonths >= 6)).forEach(a => sel.add(a.id)); draw(); };
    let lastLabel = "";
    function save(result) {
      const ids = [...sel], n = ids.length; if (!n) return;
      sel = new Set();
      const force = geoForce; geoForce = false;
      lastGeo = saveGeo(Store.premise(id), force);            // พิกัดก่อน แล้วค่อยบันทึกวัคซีน (ใช้ตำแหน่งเดียวกัน)
      Store.recordVaccination(id, ids, result, MapCore.gps.fix);
      lastLabel = `บันทึก${result === "given" ? "ฉีดแล้ว" : "ไม่ได้ฉีด (" + REASON[result] + ")"} ${n} ตัว${Net.online() ? "" : " · เก็บในเครื่อง (ออฟไลน์)"}`;
      paintResult(n, lastLabel);
      $("#result").scrollIntoView({ block: "center", behavior: "smooth" });
      toast(lastLabel);
    }
    $("#go").onclick = () => save("given");
    document.querySelector(".why").onclick = e => { const r = e.target.dataset.r; if (r) save(r); };
    $("#addForm").onsubmit = e => {
      if (e.submitter?.value !== "ok") return;
      const f = new FormData(e.target), spc = f.get("species"), tag = String(f.get("tag") || "").trim();
      const a = { species: spc, sex: f.get("sex"), ageMonths: Math.max(0, parseInt(f.get("age"), 10) || 0) };
      if (spc === "dog" || spc === "cat") a.name = tag || null; else a.tag = tag || null;
      Store.addAnimal(id, a); toast("เพิ่มสัตว์แล้ว · รอส่ง");
    };
    function tryPendingGeo() {
      if (!pendingGeo || pendingGeo.id !== id) return;
      if (Date.now() > pendingGeo.until) { pendingGeo = null; lastGeo = { state: "none" }; paintResult(0, lastLabel); return; }
      const q = Store.premise(id);
      if (!MapCore.gpsReady() || (q.lat != null && !pendingGeo.force)) return;
      const had = q.lat != null, f = MapCore.gps.fix;
      Store.pinPremise(id, f.lat, f.lng, f.acc, "gps");
      lastGeo = { state: had ? "moved" : "saved", acc: f.acc }; pendingGeo = null; paintResult(0, lastLabel);
    }
    const unsub = MapCore.onGps(tryPendingGeo), iv = setInterval(tryPendingGeo, 3000);
    UI.onCleanup(() => { unsub(); clearInterval(iv); });
    draw(); refresh = () => { draw(); if (lastGeo) paintResult(0, lastLabel); };
  }

  // ---------------------------------------------------------------- เพิ่มคอกใหม่
  function viewNew(vid) {
    const kinds = ["คอกถาวร", "ปล่อยทุ่ง", "โรงเรือน", "บ้าน"];
    view.innerHTML = `<section class="screen">
      <div class="top-row"><button class="back" type="button" onclick="location.hash='#list'">‹ กลับ</button><div class="h-title sm">เพิ่มคอก</div></div>
      <form id="newForm" class="form" autocomplete="off">
        <label class="field">หมู่บ้าน<select id="nV" required>${Store.db.villages.map(v => `<option value="${v.id}">${esc(vName(v))}</option>`).join("")}</select></label>
        <label class="field">ชื่อเจ้าของ<input id="nO" required maxlength="80" placeholder="เช่น นายสมชาย ใจดี"></label>
        <label class="field">บ้านเลขที่<input id="nH" maxlength="20" placeholder="เช่น 12/3"></label>
        <label class="field">ชื่อคอก<input id="nN" maxlength="60" placeholder="เช่น คอกหลังบ้าน"></label>
        <label class="field">ลักษณะ<select id="nK">${kinds.map(k => `<option>${k}</option>`).join("")}</select></label>
        <p class="h-sub">ต้นแบบเก็บเฉพาะชื่อและบ้านเลขที่ — ยังไม่เก็บเบอร์โทร/เลขบัตรประชาชน จนกว่าระบบจริงพร้อม (PDPA)</p>
        <button class="btn" type="submit">บันทึกคอก แล้วเพิ่มสัตว์</button>
      </form></section>`;
    if (vid && Store.village(vid)) $("#nV").value = vid;
    $("#newForm").onsubmit = e => {
      e.preventDefault();
      const p = Store.addPremise({ villageId: $("#nV").value, ownerName: $("#nO").value, houseNo: $("#nH").value, name: $("#nN").value, kind: $("#nK").value });
      if (!p) return toast("กรอกชื่อเจ้าของก่อน");
      toast("เพิ่มคอกแล้ว · รอส่ง"); location.hash = `#farm-${p.id}`;
    };
    refresh = null;
  }

  // ---------------------------------------------------------------- ปักหมุดพิกัดคอกบนแผนที่
  function viewPick(id) {
    const p = Store.premise(id);
    if (!p) { view.innerHTML = `<div class="empty">ไม่พบคอก ${esc(id)}</div>`; return; }
    view.innerHTML = `<section class="screen">
      <div class="top-row"><button class="back" type="button" onclick="location.hash='#farm-${p.id}'">‹ กลับ</button><div class="h-title sm">ปักหมุดคอก</div></div>
      <div class="mapbox pick"><div id="map" role="region" aria-label="แผนที่ปักหมุดคอก"></div>
        ${IN_ARTIFACT ? '<span class="map-note">หน้าทดลอง: ไม่แสดงภาพแผนที่</span>' : '<button class="map-btn base" id="mapBase" type="button"></button>'}</div>
      <div id="pickHost"></div></section>`;
    const mc = MapCore.create($("#map"), { tiles: !IN_ARTIFACT, zoom: 17 }), map = mc.map, layer = L.layerGroup().addTo(map), me = MapCore.meMarker(map);
    const baseBtn = $("#mapBase"), paintBase = () => { if (baseBtn) baseBtn.textContent = mc.base() === "sat" ? "แผนที่" : "ดาวเทียม"; };
    if (baseBtn) baseBtn.onclick = () => { mc.toggleBase(); paintBase(); };
    paintBase();
    UI.drawVillages(layer, { fillOpacity: 0.05 });
    UI.drawPremises(layer, null, 7);
    const f0 = MapCore.gps.fix;
    if (p.lat != null) map.setView([p.lat, p.lng], 18);
    else if (f0) map.setView([f0.lat, f0.lng], 18);
    else { const vb = UI.villageBounds(Store.village(p.villageId)); if (vb) map.fitBounds(vb); }
    if (f0) me.update(f0);
    const unsub = MapCore.onGps(g => g.fix && me.update(g.fix));
    const stop = UI.startGeoPick(map, $("#pickHost"), id, { gps: true, onDone: () => { location.hash = `#farm-${id}`; } });
    UI.onCleanup(() => { unsub(); stop(); map.remove(); });
    setTimeout(() => map._mapPane && map.invalidateSize(), 60);
    refresh = null;
  }

  // ---------------------------------------------------------------- router
  function route() {
    UI.teardown(); refresh = null;
    const h = location.hash.slice(1);
    window.scrollTo(0, 0);
    if (h === "list" || h.startsWith("list-")) viewList(h.slice(5));
    else if (h === "new" || h.startsWith("new-")) viewNew(h.slice(4));
    else if (h === "todo") viewTodo();
    else if (h.startsWith("farm-")) viewFarm(h.slice(5));
    else if (h.startsWith("pick-")) viewPick(h.slice(5));
    else viewHome();
    UI.renderChrome(); renderGps();
  }
  UI.initChrome({ navOf: h => h.startsWith("list") || h.startsWith("new") || h.startsWith("farm") || h.startsWith("pick") ? "list" : h === "todo" ? "todo" : "home", onReset: route });
  Store.subscribe(() => refresh && refresh());
  MapCore.onGps(renderGps);
  window.addEventListener("hashchange", route);
  if (!IN_ARTIFACT) MapCore.startGps();
  route();
  if (!IN_ARTIFACT && !window.Capacitor && "serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("../sw.js", { scope: "../" }).catch(() => {});
})();
