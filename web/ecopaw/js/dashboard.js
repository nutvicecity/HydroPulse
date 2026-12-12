/**
 * EcoPaw — แดชบอร์ด PC (สำนักงาน งานควบคุมโรค)
 *   #overview          ภาพรวมรอบรณรงค์: ตัวชี้วัด · แผนที่ความครอบคลุมรายหมู่ · ตารางรายหมู่ · เหตุไม่ได้ฉีด · เลยนัด · คอกไม่มีพิกัด
 *   #map               แผนที่เต็มจอ (ถนน/ดาวเทียม) + ชั้นข้อมูล + ค้นหาคอก
 *   #pick-<รหัส>       ปักหมุด/ย้ายพิกัดคอกจากหน้าคอม (แตะแผนที่ · ลากหมุด · วางพิกัดจาก Google Maps) — แบบ startGeoPick ของ TKT
 *   #farms[-กรอง]      ทะเบียนคอก (ตาราง + ส่งออก CSV ที่ไม่มีข้อมูลส่วนบุคคล)
 *   #farm-<รหัส>       รายละเอียดคอก + ประวัติวัคซีน
 *   #work              งานค้าง (เลยนัด / นัดซ้ำ)
 * PDPA: ไม่แสดงชื่อเจ้าของ/เบอร์โทรในแดชบอร์ดต้นแบบ — ของจริงแสดงตามสิทธิ์ผู้ใช้ + บันทึก audit log
 */
(() => {
  const { $, $$, esc, fmt, thDate, vName, age, REASON, STATUS_TH, COLOR, badge, IN_ARTIFACT, toast } = UI;
  const view = $("#view");
  let refresh = null;
  const todayLong = () => new Date().toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" });

  function pageHead(title, sub, extra = "") {
    return `<div class="phead"><div><h1>${esc(title)}</h1><div class="sub">${sub}</div></div><div class="tools">${extra}</div></div>`;
  }
  const baseBtnHtml = () => IN_ARTIFACT ? "" : '<button class="btn line sm" id="baseBtn" type="button"></button>';
  function wireBase(mc) {
    const b = $("#baseBtn"); if (!b) return;
    const paint = () => { b.textContent = mc.base() === "sat" ? "แผนที่ถนน" : "ภาพดาวเทียม"; };
    b.onclick = () => { mc.toggleBase(); paint(); }; paint();
  }

  // ---------------------------------------------------------------- #overview
  function viewOverview() {
    const o = Store.overview(), c = Store.db.campaign, daysLeft = Math.ceil((new Date(c.end) - Date.now()) / 864e5);
    const vs = Store.db.villages.map(v => ({ v, s: Store.villageStats(v.id) }));
    const fus = Store.followups(), late = fus.filter(f => f.overdue);
    const nogeo = Store.db.premises.filter(p => p.lat == null);
    const kpi = (lab, val, sub, cls = "", href = "") => `<${href ? `a href="${href}"` : "div"} class="kpi ${cls}"><div class="lab">${lab}</div><div class="val num">${val}</div><div class="sub">${sub}</div></${href ? "a" : "div"}>`;
    view.innerHTML = `<div class="page">
      ${pageHead("รายงานภาพรวมการฉีดวัคซีน", `รอบ ${esc(c.name)} · วัคซีนล็อต ${esc(c.lot)} · ข้อมูล ณ วันที่ ${todayLong()}`, '<button class="btn line sm" type="button" onclick="print()">พิมพ์รายงาน</button>')}
      <div class="kpis">
        ${kpi("ความครอบคลุม", o.pct.toFixed(1) + "%", `เป้าหมายร้อยละ ${c.targetPct} · ${o.pct >= c.targetPct ? "ผ่านเป้า" : "ยังไม่ถึงเป้า"}`, o.pct >= c.targetPct ? "good" : "warn")}
        ${kpi("ฉีดแล้ว (ตัว)", fmt(o.given), `จากโค/กระบือในรอบ ${fmt(o.eligible)} ตัว`)}
        ${kpi("นัดฉีดซ้ำ (ตัว)", fmt(o.followups), "ยังไม่ได้ฉีด มีวันนัดแล้ว", "", "#work")}
        ${kpi("เลยวันนัด (ตัว)", fmt(o.overdue), "ต้องติดตามโดยเร็ว", o.overdue ? "bad" : "", "#work")}
        ${kpi("เคสโรคที่ยังไม่ปิด", fmt(o.cases), "สงสัย/ยืนยัน", o.cases ? "bad" : "", "#map")}
        ${kpi("คอกที่ยังไม่มีพิกัด", fmt(o.unpinned), `จาก ${fmt(o.premises)} คอก`, o.unpinned ? "warn" : "", "#farms-nogeo")}
      </div>
      <div class="grid2">
        <section class="panel"><h2>แผนที่ความครอบคลุมรายหมู่บ้าน <small>ไม่แสดงชื่อเจ้าของ</small></h2>
          <div class="mapwrap"><div id="dmap" class="dmap"></div>${IN_ARTIFACT ? '<span class="map-note">หน้าทดลอง: ไม่แสดงภาพแผนที่</span>' : ""}</div>
          <div class="legend pad"><span><i class="sq" style="background:${COLOR.done}"></i>≥ ${c.targetPct}%</span><span><i class="sq" style="background:${COLOR.partial}"></i>60–${c.targetPct - 1}%</span><span><i class="sq" style="background:${COLOR.hot}"></i>ต่ำกว่า 60%</span><span style="color:${COLOR.hot}">- - - รัศมีเคสโรค</span><span class="cnt">${Store.db.villages.some(v => v.poly) ? "คลิกหมู่บ้านเพื่อดูรายชื่อคอก" : `ยังไม่ได้วาดขอบเขตหมู่บ้าน — <a href="#draw">สร้างพื้นที่หมู่บ้าน</a>`}</span></div></section>
        <section class="panel"><h2>ผลรายหมู่บ้าน <small>คงเหลือวัคซีน ${fmt(c.dosesLeft)} โด๊ส · เหลือ ${daysLeft} วัน</small></h2>
          <table class="tbl"><thead><tr><th>หมู่บ้าน</th><th class="n">ในรอบ</th><th class="n">ฉีดแล้ว</th><th>ร้อยละ</th><th>ผล</th></tr></thead>
          <tbody>${vs.map(({ v, s }) => { const cv = UI.coverage(s.pct); return `<tr class="click" data-href="#farms-${v.id}"><td>${esc(vName(v))}</td><td class="n num">${s.eligible}</td><td class="n num">${s.given}</td>
            <td><div class="mbar"><i style="width:${Math.min(100, s.pct)}%;background:${cv.c}"></i><s style="left:${c.targetPct}%"></s></div><span class="num">${s.pct.toFixed(1)}</span></td>
            <td><span class="st ${s.pct >= c.targetPct ? "done" : s.pct >= 60 ? "partial" : "hot"}">${cv.t}</span></td></tr>`; }).join("")}</tbody>
          <tfoot><tr><td>รวม</td><td class="n num">${fmt(o.eligible)}</td><td class="n num">${fmt(o.given)}</td><td class="num">${o.pct.toFixed(1)}</td><td></td></tr></tfoot></table></section>
      </div>
      <div class="grid3">
        <section class="panel"><h2>เหตุที่ไม่ได้ฉีด</h2><table class="tbl"><tbody>${Object.entries(REASON).map(([k, t]) => `<tr><td>${t}</td><td class="n num">${o.reasons[k]} ตัว</td></tr>`).join("")}</tbody></table></section>
        <section class="panel"><h2>เลยวันนัด <small>${late.length} ตัว</small></h2><table class="tbl"><thead><tr><th>คอก</th><th>สัตว์</th><th>เหตุ</th><th>นัด</th></tr></thead>
          <tbody>${late.slice(0, 8).map(f => `<tr class="click" data-href="#farm-${f.premise.id}"><td class="num">${esc(f.premise.id)}</td><td>${Store.sp(f.animal.species).th} ${esc(f.animal.tag || "")}</td><td>${REASON[f.reason]}</td><td class="red">${thDate(f.due)}</td></tr>`).join("") || '<tr><td colspan="4" class="muted">ไม่มี</td></tr>'}</tbody></table>
          ${late.length > 8 ? '<a class="more" href="#work">ดูทั้งหมด ›</a>' : ""}</section>
        <section class="panel"><h2>คอกที่ยังไม่มีพิกัด <small>${nogeo.length} คอก</small></h2><table class="tbl"><tbody>${nogeo.slice(0, 8).map(p => `<tr><td class="num">${esc(p.id)}</td><td>${esc(vName(Store.village(p.villageId)))}</td><td class="r"><a class="btn sm" href="#pick-${p.id}">ปักหมุด</a></td></tr>`).join("") || '<tr><td class="muted">ครบทุกคอกแล้ว</td></tr>'}</tbody></table>
          ${nogeo.length > 8 ? '<a class="more" href="#farms-nogeo">ดูทั้งหมด ›</a>' : ""}</section>
      </div></div>`;
    $$("tr[data-href]").forEach(r => r.onclick = () => { location.hash = r.dataset.href; });
    const mc = MapCore.create($("#dmap"), { tiles: !IN_ARTIFACT, zoomControl: true }), map = mc.map, g = L.layerGroup().addTo(map);
    UI.drawVillages(g, { fillOpacity: 0.4, onClick: v => { location.hash = `#farms-${v.id}`; } });
    UI.drawCases(g);
    UI.fitVillages(map, 12);
    UI.onCleanup(() => map.remove());
    refresh = () => { UI.teardown(); viewOverview(); };
  }

  // ---------------------------------------------------------------- #map / #pick-<id>
  function viewMap(pickId, drawParam) {
    view.innerHTML = `<div class="mapfull">
      <div class="mtool">
        <div class="seg" id="layers"><button data-l="villages" class="on" type="button">หมู่บ้าน</button><button data-l="premises" class="on" type="button">จุดเลี้ยง</button><button data-l="cases" class="on" type="button">เคสโรค</button></div>
        ${baseBtnHtml()}
        ${IN_ARTIFACT ? "" : '<button class="btn line sm" id="pdfBtn" type="button" title="ส่งออกแผนที่เป็น PDF เลือกขนาดกระดาษ A0–A5 ได้">ส่งออก PDF</button>'}
        <button class="btn sm" id="drawBtn" type="button" title="วาดขอบเขตหมู่บ้านเอง เพราะแต่ละหมู่ไม่ได้เป็นสี่เหลี่ยม">สร้างพื้นที่หมู่บ้าน</button>
        <form class="msearch" id="msearch"><input id="mq" list="plistDl" placeholder="รหัสคอก เช่น TK01-0003" autocomplete="off"><datalist id="plistDl">${Store.db.premises.map(p => `<option value="${p.id}">${esc(p.name)} · ${esc(vName(Store.village(p.villageId)))}</option>`).join("")}</datalist><button class="btn sm" type="submit">ค้นหา</button></form>
        <div class="legend">${["todo", "partial", "done", "followup", "hot"].map(s => `<span><i class="dot" style="background:${COLOR[s]}"></i>${STATUS_TH[s]}</span>`).join("")}</div>
      </div>
      <div class="mbody"><div class="mapwrap"><div id="fmap"></div>${IN_ARTIFACT ? '<span class="map-note">หน้าทดลอง: ไม่แสดงภาพแผนที่</span>' : ""}</div>
        <aside class="mside" id="mside"></aside></div></div>`;
    const mc = MapCore.create($("#fmap"), { tiles: !IN_ARTIFACT }), map = mc.map;
    wireBase(mc);
    const layers = { villages: L.layerGroup().addTo(map), premises: L.layerGroup().addTo(map), cases: L.layerGroup().addTo(map) };
    let markers = {}, stopPick = null, stopDraw = null, drawVid = null;
    const popup = p => UI.premisePopup(p, [{ href: `#farm-${p.id}`, label: "เปิดทะเบียนคอก" }, { href: `#pick-${p.id}`, label: "ย้ายพิกัดบนแผนที่", cls: "line" }]);
    function draw() {
      Object.values(layers).forEach(g => g.clearLayers());
      UI.drawVillages(layers.villages, { fillOpacity: 0.12, except: stopDraw ? drawVid : null });
      markers = UI.drawPremises(layers.premises, popup, 7);
      UI.drawCases(layers.cases);
    }
    function side() {
      if (stopPick || stopDraw) return;
      const nogeo = Store.db.premises.filter(p => p.lat == null), o = Store.overview();
      $("#mside").innerHTML = `<h2>พิกัดคอกสัตว์</h2>
        <p class="muted">มีพิกัด ${fmt(o.premises - o.unpinned)} จาก ${fmt(o.premises)} คอก — เจ้าหน้าที่ภาคสนามบันทึกพิกัดเองตอนบันทึกวัคซีน (แอป APK/เว็บแอป) หรือปักจากหน้านี้</p>
        <h3>ยังไม่มีพิกัด (${nogeo.length})</h3>
        <div class="slist">${nogeo.map(p => `<a href="#pick-${p.id}"><b class="num">${esc(p.id)}</b> ${esc(p.name)}<small>${esc(vName(Store.village(p.villageId)))}</small><span>ปักหมุด ›</span></a>`).join("") || '<p class="muted">ครบทุกคอกแล้ว</p>'}</div>`;
    }
    function startPick(id) {
      stopPick && stopPick();
      const p = Store.premise(id); if (!p) return toast("ไม่พบคอก " + id);
      if (p.lat == null) { const vb = UI.villageBounds(Store.village(p.villageId)); if (vb) map.fitBounds(vb, { padding: [20, 20] }); }
      $("#mside").innerHTML = `<h2>ปักหมุด / ย้ายพิกัด</h2><div id="pickHost"></div>
        <p class="muted tip">วิธีหาพิกัดจาก Google Maps: คลิกขวาที่ตำแหน่งคอก → คลิกตัวเลขพิกัดบรรทัดแรกเพื่อคัดลอก → วางในช่องด้านบน</p>`;
      stopPick = UI.startGeoPick(map, $("#pickHost"), id, { gps: false, onDone: () => { stopPick = null; history.replaceState(null, "", "#map"); side(); } });
    }
    function startDraw(villageId) {
      stopPick && stopPick(); stopPick = null;
      stopDraw && stopDraw();
      drawVid = villageId || null;
      map.getContainer().classList.add("drawing");
      if (!map.hasLayer(layers.villages)) { map.addLayer(layers.villages); $('#layers [data-l="villages"]').classList.add("on"); }
      $("#drawBtn").hidden = true;
      $("#mside").innerHTML = `<h2>สร้างพื้นที่หมู่บ้าน</h2><div id="drawHost"></div>
        <p class="muted tip">ขอบเขตที่วาดเก็บไว้ในเครื่อง และใช้คิดความครอบคลุมการฉีดวัคซีนรายหมู่บ้านบนแผนที่ · วาดเฉพาะหมู่ที่ต้องการก่อนก็ได้ ไม่ต้องครบ 13 หมู่ในครั้งเดียว</p>`;
      stopDraw = DrawArea.start(map, $("#drawHost"), {
        villageId: villageId || null,
        onPick: id => { drawVid = id; draw(); },
        onDone: () => { endDraw(); }
      });
      draw();
    }
    function endDraw() {
      stopDraw && stopDraw(); stopDraw = null; drawVid = null;
      map.getContainer().classList.remove("drawing");
      const b = $("#drawBtn"); if (b) b.hidden = false;
      draw(); side();
    }
    $("#drawBtn").onclick = () => startDraw();
    const pdf = $("#pdfBtn"); if (pdf) pdf.onclick = () => EcoPrint.open(map);
    $("#layers").onclick = e => { const k = e.target.dataset.l; if (!k) return; const on = !e.target.classList.contains("on"); e.target.classList.toggle("on", on); on ? map.addLayer(layers[k]) : map.removeLayer(layers[k]); };
    $("#msearch").onsubmit = e => {
      e.preventDefault();
      const q = $("#mq").value.trim().toUpperCase(), p = Store.premise(q) || Store.db.premises.find(x => x.id.includes(q));
      if (!p) return toast("ไม่พบคอก " + q);
      if (p.lat == null) { location.hash = `#pick-${p.id}`; return; }
      map.setView([p.lat, p.lng], 18); markers[p.id]?.setPopupContent(popup(p)); markers[p.id]?.openPopup();
    };
    draw(); UI.fitVillages(map, 20);
    if (pickId) startPick(pickId); else if (drawParam) startDraw(drawParam === "1" ? null : drawParam); else side();
    UI.onCleanup(() => { stopPick && stopPick(); stopDraw && stopDraw(); EcoPrint.close(); map.remove(); });
    refresh = () => { draw(); side(); };
  }

  // ---------------------------------------------------------------- #farms[-กรอง]
  function viewFarms(filter) {
    const isV = /^(TK|NT)\d\d$/.test(filter);
    let vf = isV ? filter : "", sf = isV ? "" : filter, q = "";
    view.innerHTML = `<div class="page">
      ${pageHead("ทะเบียนคอก / จุดเลี้ยงสัตว์", `${fmt(Store.db.premises.length)} คอก · ${Store.db.villages.length} หมู่บ้าน`, '<button class="btn line sm" id="csvBtn" type="button">ส่งออก CSV (ไม่มีข้อมูลส่วนบุคคล)</button>')}
      <div class="filters"><label>หมู่บ้าน<select id="vsel"><option value="">ทุกหมู่บ้าน</option>${Store.db.villages.map(v => `<option value="${v.id}">${esc(vName(v))}</option>`).join("")}</select></label>
        <label>สถานะ<select id="ssel"><option value="">ทุกสถานะ</option>${Object.entries(STATUS_TH).map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}<option value="nogeo">ยังไม่มีพิกัด</option></select></label>
        <label class="grow">ค้นหา<input id="q" placeholder="รหัสคอก / ชื่อคอก / บ้านเลขที่"></label><span class="count" id="count"></span></div>
      <section class="panel"><table class="tbl"><thead><tr><th>รหัสคอก</th><th>ชื่อคอก</th><th>หมู่บ้าน</th><th>บ้านเลขที่</th><th>ประเภท</th><th class="n">โค/กระบือ</th><th class="n">ฉีดแล้ว</th><th>สถานะ</th><th>พิกัด</th></tr></thead><tbody id="tb"></tbody></table></section></div>`;
    $("#vsel").value = vf; $("#ssel").value = sf;
    const rows = () => Store.db.premises.filter(p => {
      if (vf && p.villageId !== vf) return false;
      if (sf === "nogeo" ? p.lat != null : sf && Store.premiseStatus(p.id) !== sf) return false;
      if (q) { const o = Store.owner(p.ownerId); if (![p.id, p.name, o?.houseNo].some(x => String(x).toLowerCase().includes(q))) return false; }
      return true;
    });
    function draw() {
      const rs = rows();
      $("#count").textContent = `${rs.length} รายการ`;
      $("#tb").innerHTML = rs.map(p => {
        const st = Store.premiseStatus(p.id), s = Store.statsFor(Store.animalsAt(p.id)), o = Store.owner(p.ownerId);
        return `<tr class="click" data-href="#farm-${p.id}"><td class="num"><b>${esc(p.id)}</b></td><td>${esc(p.name)}</td><td>${esc(vName(Store.village(p.villageId)))}</td><td>${esc(o?.houseNo)}</td><td>${esc(p.kind)}</td>
          <td class="n num">${s.eligible}</td><td class="n num">${s.given}</td><td>${badge(st)}</td>
          <td>${p.lat != null ? `<span class="muted">${p.geoSource === "map_pick" ? "ปักบนแผนที่" : `GPS ±${p.acc ?? "?"} ม.`}</span>` : `<a class="btn sm" href="#pick-${p.id}">ปักหมุด</a>`}</td></tr>`;
      }).join("") || '<tr><td colspan="9" class="muted">ไม่พบข้อมูล</td></tr>';
      $$("#tb tr[data-href]").forEach(r => r.onclick = e => { if (!e.target.closest("a")) location.hash = r.dataset.href; });
    }
    $("#vsel").onchange = e => { vf = e.target.value; draw(); };
    $("#ssel").onchange = e => { sf = e.target.value; draw(); };
    $("#q").oninput = e => { q = e.target.value.trim().toLowerCase(); draw(); };
    $("#csvBtn").onclick = () => {
      const head = ["premise_id", "premise_name", "village", "kind", "lat", "lng", "acc_m", "geo_source", "eligible", "vaccinated", "status"];
      const lines = rows().map(p => { const s = Store.statsFor(Store.animalsAt(p.id)); return [p.id, p.name, vName(Store.village(p.villageId)), p.kind, p.lat ?? "", p.lng ?? "", p.acc ?? "", p.geoSource || "", s.eligible, s.given, STATUS_TH[Store.premiseStatus(p.id)]]; });
      const csv = "﻿" + [head, ...lines].map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\r\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `ecopaw-premises-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    draw(); refresh = draw;
  }

  // ---------------------------------------------------------------- #farm-<id>
  function viewFarm(id) {
    const p = Store.premise(id);
    if (!p) { view.innerHTML = `<div class="page"><div class="empty">ไม่พบคอก ${esc(id)}</div></div>`; return; }
    const v = Store.village(p.villageId), o = Store.owner(p.ownerId), c = Store.db.campaign;
    const animals = Store.animalsAt(id), ids = new Set(animals.map(a => a.id));
    const hist = Store.db.vaccinations.filter(x => ids.has(x.animalId)).sort((a, b) => b.at.localeCompare(a.at));
    const aById = Object.fromEntries(animals.map(a => [a.id, a]));
    const st = Store.premiseStatus(id), s = Store.statsFor(animals);
    view.innerHTML = `<div class="page">
      ${pageHead(`คอก ${p.id} — ${p.name}`, `${esc(vName(v))} · บ้านเลขที่ ${esc(o?.houseNo)} · ${esc(p.kind)}`, `<a class="btn line sm" href="#farms-${v.id}">‹ ทะเบียนคอก ${esc(vName(v))}</a><a class="btn sm" href="#pick-${p.id}">${p.lat != null ? "ย้ายพิกัด" : "ปักหมุดพิกัด"}</a>`)}
      <div class="grid2">
        <section class="panel"><h2>ข้อมูลคอก</h2><dl class="kv">
          <dt>สถานะรอบ ${esc(c.name)}</dt><dd>${badge(st)} ฉีดแล้ว <span class="num">${s.given}/${s.eligible}</span> ตัว</dd>
          <dt>สัตว์ในทะเบียน</dt><dd>${esc(UI.premiseSummary(p))}</dd>
          <dt>พิกัด</dt><dd>${p.lat != null ? `<span class="num">${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}</span> <span class="muted">(${p.geoSource === "map_pick" ? "ปักบนแผนที่" : `GPS ±${p.acc ?? "?"} ม.`}${p.geoAt ? " · " + thDate(p.geoAt) : ""})</span>` : '<span class="red">ยังไม่มีพิกัด</span>'}${p.prev ? `<br><small class="muted">พิกัดเดิม ${p.prev.lat.toFixed(6)}, ${p.prev.lng.toFixed(6)}</small>` : ""}</dd>
          <dt>เจ้าของ</dt><dd class="muted">แสดงตามสิทธิ์ผู้ใช้ (PDPA) — ต้นแบบไม่แสดง</dd></dl></section>
        <section class="panel"><h2>ตำแหน่ง</h2><div class="mapwrap"><div id="pmap" class="pmap"></div>${IN_ARTIFACT ? '<span class="map-note">หน้าทดลอง: ไม่แสดงภาพแผนที่</span>' : ""}</div></section>
      </div>
      <section class="panel"><h2>ทะเบียนสัตว์รายตัว</h2><table class="tbl"><thead><tr><th>ป้ายหู/ชื่อ</th><th>ชนิด</th><th>เพศ</th><th>อายุ</th><th>ผลล่าสุดรอบนี้</th><th>วันที่</th><th>ผู้บันทึก</th></tr></thead>
        <tbody>${animals.map(a => { const lv = Store.lastVax(a.id), fu = Store.followupOf(a); return `<tr><td class="num"><b>${esc(a.tag || a.name || "—")}</b></td><td>${Store.sp(a.species).th}</td><td>${esc(UI.sexTh(a.sex))}</td><td>${age(a.ageMonths)}</td>
          <td>${!Store.inCampaign(a) ? '<span class="muted">ไม่อยู่ในรอบ</span>' : !lv ? badge("todo") : lv.result === "given" ? '<span class="st done">ฉีดแล้ว</span>' : `<span class="st ${fu?.overdue ? "hot" : "followup"}">${REASON[lv.result]} · นัด ${thDate(fu.due)}</span>`}</td>
          <td>${lv ? thDate(lv.at) : ""}</td><td>${lv ? esc(lv.staff) + (lv.synced ? "" : ' <span class="st partial">รอส่ง</span>') : ""}</td></tr>`; }).join("")}</tbody></table></section>
      <section class="panel"><h2>ประวัติการบันทึก</h2><table class="tbl"><thead><tr><th>วันที่</th><th>สัตว์</th><th>ผล</th><th>ผู้บันทึก</th></tr></thead>
        <tbody>${hist.slice(0, 40).map(x => { const a = aById[x.animalId]; return `<tr><td>${thDate(x.at)}</td><td>${a ? Store.sp(a.species).th + " " + esc(a.tag || a.name || "") : "-"}</td><td>${x.result === "given" ? "ฉีดแล้ว" : "ไม่ได้ฉีด: " + REASON[x.result]}</td><td>${esc(x.staff)}</td></tr>`; }).join("") || '<tr><td colspan="4" class="muted">ยังไม่มี</td></tr>'}</tbody></table></section></div>`;
    const mc = MapCore.create($("#pmap"), { tiles: !IN_ARTIFACT, zoom: 17 }), map = mc.map, g = L.layerGroup().addTo(map);
    UI.drawVillages(g, { fillOpacity: 0.06 });
    UI.drawPremises(g, null, 6);
    if (p.lat != null) { L.circleMarker([p.lat, p.lng], { radius: 12, color: "#fff", weight: 3, fillColor: COLOR[st], fillOpacity: 1 }).addTo(map); setTimeout(() => { if (!map._mapPane) return; map.invalidateSize(); map.setView([p.lat, p.lng], 17); }, 30); }
    else setTimeout(() => { if (!map._mapPane) return; map.invalidateSize(); const vb = UI.villageBounds(v); if (vb) map.fitBounds(vb); }, 30);
    UI.onCleanup(() => map.remove());
    refresh = () => { UI.teardown(); viewFarm(id); };
  }

  // ---------------------------------------------------------------- #work
  function viewWork() {
    const fus = Store.followups();
    view.innerHTML = `<div class="page">${pageHead("งานค้าง — นัดฉีดซ้ำ", `ทั้งหมด ${fus.length} ตัว · เลยวันนัด ${fus.filter(f => f.overdue).length} ตัว`, '<button class="btn line sm" type="button" onclick="print()">พิมพ์รายการ</button>')}
      <section class="panel"><table class="tbl"><thead><tr><th>วันนัด</th><th>คอก</th><th>หมู่บ้าน</th><th>สัตว์</th><th>เหตุที่ไม่ได้ฉีด</th><th>สถานะ</th></tr></thead>
      <tbody>${fus.map(f => `<tr class="click" data-href="#farm-${f.premise.id}"><td class="${f.overdue ? "red" : ""}">${thDate(f.due)}</td><td class="num"><b>${esc(f.premise.id)}</b> ${esc(f.premise.name)}</td><td>${esc(vName(Store.village(f.premise.villageId)))}</td>
        <td>${Store.sp(f.animal.species).th} ${esc(f.animal.tag || "")}</td><td>${REASON[f.reason]}</td><td>${f.overdue ? '<span class="st hot">เลยวันนัด</span>' : '<span class="st followup">รอถึงวันนัด</span>'}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">ไม่มีงานค้าง</td></tr>'}</tbody></table></section></div>`;
    $$("tr[data-href]").forEach(r => r.onclick = () => { location.hash = r.dataset.href; });
    refresh = () => { UI.teardown(); viewWork(); };
  }

  // ---------------------------------------------------------------- router
  function route() {
    UI.teardown(); refresh = null;
    const h = location.hash.slice(1);
    window.scrollTo(0, 0);
    document.body.classList.toggle("mapmode", h === "map" || h.startsWith("pick-") || h === "draw" || h.startsWith("draw-"));
    if (h === "map") viewMap();
    else if (h.startsWith("pick-")) viewMap(h.slice(5));
    else if (h === "draw" || h.startsWith("draw-")) viewMap(null, h.slice(5) || "1");
    else if (h === "farms" || h.startsWith("farms-")) viewFarms(h.slice(6));
    else if (h.startsWith("farm-")) viewFarm(h.slice(5));
    else if (h === "work") viewWork();
    else viewOverview();
    UI.renderChrome();
  }
  UI.initChrome({ navOf: h => h === "map" || h.startsWith("pick") || h.startsWith("draw") ? "map" : h.startsWith("farm") ? "farms" : h === "work" ? "work" : "overview", onReset: route });
  Store.subscribe(() => refresh && refresh());
  window.addEventListener("hashchange", route);
  route();
})();
