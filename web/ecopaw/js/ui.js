/**
 * EcoPaw — ส่วนกลางของหน้าจอ ใช้ร่วมกันทั้ง เว็บแอป/APK (field.js) และ แดชบอร์ด PC (dashboard.js)
 *   ตัวช่วยข้อความ/วันที่ · toast/ask · แถบซิงก์ · ชั้นข้อมูลบนแผนที่ (หมู่บ้าน/คอก/เคสโรค)
 *   startGeoPick: ปักหมุดพิกัดคอกบนแผนที่ — ยกจาก TKT (web/js/app.js → startGeoPick):
 *     แตะตำแหน่งบนแผนที่ · ลากหมุดปรับ · วางพิกัด "ละติจูด, ลองจิจูด" (คัดลอกจาก Google Maps ได้) · หรือใช้ตำแหน่งฉัน (GPS) → "บันทึกพิกัด"
 * PDPA: แผนที่/ป๊อปอัป ไม่มีชื่อเจ้าของ (มีเฉพาะรหัสคอก ชื่อคอก หมู่)
 */
window.UI = (() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = n => Number(n).toLocaleString("th-TH");
  const thDate = d => new Date(d).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });
  const thTime = d => new Date(d).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
  const vName = v => v ? `${v.tambon === "นาตาล" ? "ต.นาตาล" : "ต.ท่าคันโท"} ม.${v.moo}` : "–";
  const age = m => m == null ? "ไม่ทราบอายุ" : m < 12 ? `${m} เดือน` : `${Math.floor(m / 12)} ปี`;   // null = นำเข้าจาก Excel (ไม่มีอายุ)
  const sexTh = s => s || "ไม่ระบุเพศ";
  const REASON = { skip_pregnant: "ตั้งท้อง", skip_young: "อายุน้อย", skip_uncatchable: "จับบังคับไม่ได้", skip_sick: "ป่วย" };
  const STATUS_TH = { done: "ฉีดครบ", partial: "ฉีดบางส่วน", todo: "ยังไม่ได้ฉีด", followup: "มีนัดฉีดซ้ำ", hot: "เลยวันนัด", none: "ไม่มีสัตว์ในรอบ" };
  const COLOR = { done: "#17763A", partial: "#B25E00", todo: "#0B5CAD", followup: "#6B3FA0", hot: "#B42318", none: "#8A94A0" };
  const badge = st => `<span class="st ${st}">${STATUS_TH[st]}</span>`;
  const IN_ARTIFACT = !!window.ECOPAW_ARTIFACT;   // หน้า Artifact: ไม่มีภาพแผนที่ภายนอก, GPS, service worker

  function toast(msg) {
    $$(".toast").forEach(t => t.remove());
    const t = document.createElement("div");
    t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => { t.style.opacity = 0; setTimeout(() => t.remove(), 300); }, 2600);
  }
  /** กล่องยืนยันในหน้า (แทน confirm() ซึ่งบางที่ถูกบล็อก) → Promise<boolean> */
  function ask(msg, okText = "ตกลง", title = "ยืนยัน") {
    return new Promise(res => {
      const d = document.createElement("dialog");
      d.innerHTML = `<h3>${esc(title)}</h3><p>${esc(msg)}</p><div class="row"><button class="btn line" data-v="0">ยกเลิก</button><button class="btn" data-v="1">${esc(okText)}</button></div>`;
      document.body.appendChild(d);
      const done = v => { d.close(); d.remove(); res(v); };
      d.addEventListener("click", e => { const v = e.target.dataset?.v; if (v !== undefined) done(v === "1"); });
      d.addEventListener("cancel", e => { e.preventDefault(); done(false); });
      d.showModal();
    });
  }
  window.EcoToast = toast;

  // ---------------------------------------------------------------- แถบซิงก์ + ปุ่มต้นแบบ (ทั้ง 2 หน้า)
  let renderNav = () => {};
  function renderChrome() {
    const db = Store.db, n = db.outbox.length, on = Net.online(), pill = $("#syncPill");
    if (pill) {
      pill.className = "pill" + (n || !on ? " warn" : "");
      pill.textContent = Store.syncing ? "กำลังส่งข้อมูล…" : `${on ? "ออนไลน์" : "ออฟไลน์"} · ${n ? `รอส่ง ${n} รายการ` : `ซิงก์ล่าสุด ${thTime(db.lastSyncAt)} น.`}`;
    }
    const sb = $("#syncBtn"); if (sb) sb.disabled = Store.syncing || !on;
    const sim = $("#simBtn"); if (sim) sim.textContent = Net.sim ? "จำลองไม่มีสัญญาณ: เปิดอยู่" : "จำลองไม่มีสัญญาณ";
    renderNav();
  }
  // ส่งอัตโนมัติ 3 วินาทีหลังบันทึกถ้ามีเน็ต (ไม่มีเน็ต = เก็บในคิว ส่งเมื่อสัญญาณกลับ)
  let autoTimer = null;
  function autoSync() {
    clearTimeout(autoTimer);
    if (!Net.online() || !Store.db.outbox.length || Store.syncing) return;
    autoTimer = setTimeout(() => Store.sync().then(r => r.ok && toast("ส่งข้อมูลเข้าระบบแล้ว · " + r.msg.replace("ส่งแล้ว ", ""))), 3000);
  }
  /** ผูกแถบบน: navOf(hash) → คีย์เมนูที่ต้องไฮไลต์, onReset → วาดหน้าใหม่ */
  function initChrome({ navOf, onReset }) {
    renderNav = () => { const cur = navOf(location.hash.slice(1)); $$("[data-nav]").forEach(a => a.classList.toggle("on", a.dataset.nav === cur)); };
    window.addEventListener("online", () => { renderChrome(); toast("กลับมาออนไลน์ — กำลังส่งรายการค้าง"); autoSync(); });
    window.addEventListener("offline", () => { renderChrome(); toast("ออฟไลน์ — บันทึกต่อได้ตามปกติ"); });
    $("#syncBtn")?.addEventListener("click", async () => toast((await Store.sync()).msg));
    $("#resetBtn")?.addEventListener("click", async () => { if (await ask("ล้างคอก เจ้าของ สัตว์ และประวัติฉีดทั้งหมดในเครื่องนี้ เพื่อเริ่มใส่ข้อมูลจริง? (ขอบเขตหมู่บ้านที่วาดไว้จะคงอยู่)", "ล้างข้อมูล")) { Store.reset(); onReset && onReset(); toast("ล้างแล้ว — เริ่มใส่ข้อมูลจริงได้"); } });
    const imp = $("#importBtn");
    if (imp) {
      const f = document.createElement("input"); f.type = "file"; f.accept = ".json,application/json"; f.hidden = true; document.body.appendChild(f);
      imp.addEventListener("click", () => f.click());
      f.addEventListener("change", async () => {
        const file = f.files[0]; f.value = ""; if (!file) return;
        let j; try { j = JSON.parse(await file.text()); } catch (e) { return toast("อ่านไฟล์ไม่ได้ — ต้องเป็นไฟล์ .json ที่แปลงจากตาราง"); }
        if (!(await ask("นำเข้าข้อมูลจริงจากไฟล์ \"" + file.name.slice(0, 40) + "\"? คอก เจ้าของ สัตว์ และประวัติฉีดเดิมในเครื่องนี้จะถูกแทนที่ (ข้อมูลเก็บในเครื่องนี้เท่านั้น)", "นำเข้า"))) return;
        const r = Store.importData(j); toast(r.msg); if (r.ok) onReset && onReset();
      });
    }
    $("#demoBtn")?.addEventListener("click", async () => { if (await ask("โหลดข้อมูลสมมติเพื่อสาธิต? ข้อมูลที่บันทึกไว้ในเครื่องนี้จะถูกแทนที่", "โหลดข้อมูลสมมติ")) { Store.reset(true); onReset && onReset(); toast("โหลดข้อมูลสมมติแล้ว"); } });
    $("#simBtn")?.addEventListener("click", () => {
      Net.sim = !Net.sim; renderChrome();
      toast(Net.sim ? "จำลองไม่มีสัญญาณ — ลองบันทึกแล้วดูคิว \"รอส่ง\"" : "สัญญาณกลับมา — กำลังส่งรายการค้าง");
      autoSync();
    });
    Store.subscribe(() => { renderChrome(); autoSync(); });
    renderChrome();
  }

  // ---------------------------------------------------------------- ชั้นข้อมูลบนแผนที่
  function coverage(pct) {
    const t = Store.db.campaign.targetPct;
    return pct >= t ? { c: COLOR.done, t: "ผ่านเป้า" } : pct >= 60 ? { c: COLOR.partial, t: "ต่ำกว่าเป้า" } : { c: COLOR.hot, t: "ต่ำกว่า 60%" };
  }
  function drawVillages(group, { onClick, fillOpacity = 0.22, labels = true, except = null } = {}) {
    Store.db.villages.filter(v => v.poly && v.poly.length >= 3 && v.id !== except).forEach(v => {
      const s = Store.villageStats(v.id), cv = coverage(s.pct);
      const poly = L.polygon(v.poly, { color: "#0D3B66", weight: 1.5, fillColor: cv.c, fillOpacity, interactive: !!onClick }).addTo(group);
      if (onClick) poly.on("click", () => onClick(v));
      if (labels) L.marker(poly.getBounds().getCenter(), { interactive: false, icon: L.divIcon({ className: "", html: `<span class="vlabel">ม.${v.moo} ${v.tambon === "นาตาล" ? "นต." : "ทค."}<br>${Math.round(s.pct)}%</span>`, iconSize: [64, 30], iconAnchor: [32, 15] }) }).addTo(group);
    });
  }
  /** จุดคอก = วงกลมขอบขาว สีตามสถานะ (แบบจุดมิเตอร์ของ TKT) — คืน { id: marker } */
  function drawPremises(group, popup, radius = 8) {
    const out = {};
    Store.db.premises.filter(p => p.lat != null).forEach(p => {
      const st = Store.premiseStatus(p.id);
      const mk = L.circleMarker([p.lat, p.lng], { radius, color: "#fff", weight: radius > 6 ? 3 : 2, fillColor: COLOR[st], fillOpacity: 1 }).addTo(group);
      if (popup) { mk.bindPopup("", { autoPanPadding: [20, 60], maxWidth: 270 }); mk.on("click", () => mk.setPopupContent(popup(p))); }
      out[p.id] = mk;
    });
    return out;
  }
  function premiseSummary(p) {
    const cnt = {};
    Store.animalsAt(p.id).forEach(a => { cnt[a.species] = (cnt[a.species] || 0) + 1; });
    return Object.entries(cnt).map(([k, n]) => `${Store.sp(k).th} ${n}`).join(" · ") || "ไม่มีสัตว์ในทะเบียน";
  }
  /** ป๊อปอัปคอก: actions = [{ href, label, cls }] */
  function premisePopup(p, actions, dist) {
    const st = Store.premiseStatus(p.id), s = Store.statsFor(Store.animalsAt(p.id));
    return `<div class="mp"><div class="mp-h">คอก ${esc(p.id)}${dist != null ? ` <span class="mp-d">${MapCore.fmtDist(dist)}</span>` : ""}</div>
      <div>${esc(p.name)} · ${esc(p.kind)}</div><div class="mp-m">${esc(vName(Store.village(p.villageId)))} · ${esc(premiseSummary(p))}</div>
      <div class="mp-s">${badge(st)} <span class="num">${s.given}/${s.eligible}</span></div>
      ${actions.map(a => `<a class="btn ${a.cls || ""}" href="${a.href}">${esc(a.label)}</a>`).join("")}</div>`;
  }
  function drawCases(group) {
    Store.db.cases.forEach(c => {
      L.circle([c.lat, c.lng], { radius: c.radiusM, color: COLOR.hot, weight: 2, dashArray: "6 6", fillColor: COLOR.hot, fillOpacity: 0.05, interactive: false }).addTo(group);
      const inside = Store.db.premises.filter(p => p.lat != null && MapCore.distM(p, c) <= c.radiusM);
      const ids = new Set(inside.map(p => p.id));
      const s = Store.statsFor(Store.db.animals.filter(a => ids.has(a.premiseId)));
      L.marker([c.lat, c.lng], { icon: L.divIcon({ className: "", html: `<span class="vlabel" style="border-color:${COLOR.hot};color:${COLOR.hot}">เคสโรค</span>`, iconSize: [52, 20], iconAnchor: [26, -16] }) }).addTo(group)
        .bindPopup(`<div class="mp"><div class="mp-h" style="color:${COLOR.hot}">เคสเปิด · ${thDate(c.openedAt)}</div><div><b>${esc(c.disease)}</b> · ${esc(vName(Store.village(c.villageId)))}</div>
          <div class="mp-m">รัศมีเฝ้าระวัง ${c.radiusM / 1000} กม. → ${inside.length} จุดเลี้ยง · โค/กระบือ ${s.eligible} ตัว · ฉีดแล้ว ${Math.round(s.pct)}%</div>
          <button class="btn red" onclick="EcoToast('ต้นแบบ: ของจริงจะสร้างงานฉีดให้ ${inside.length} จุดเลี้ยงในรัศมี แล้วมอบหมายเจ้าหน้าที่')">สร้างงานฉีดในรัศมี</button></div>`);
    });
  }
  /** ขอบเขตของหมู่บ้านที่วาดไว้ (L.LatLngBounds) — ยังไม่วาด = null */
  const villageBounds = v => (v && v.poly && v.poly.length >= 3 ? L.polygon(v.poly).getBounds() : null);
  /** เริ่มที่มุมมองมาตรฐาน (ตามภาพตัวอย่าง) เสมอ — ไม่ซูมตามขอบเขตหมู่บ้านแล้ว เพราะขอบเขตเป็นของที่วาดเอง + ซ่อนป้ายหมู่เมื่อซูมไกล */
  function fitVillages(map) {
    const go = () => { if (!map._mapPane) return; map.invalidateSize(); map.setView(MapCore.DEFAULT_VIEW.center, MapCore.DEFAULT_VIEW.zoom, { animate: false }); };
    go(); map._fitRaf = requestAnimationFrame(go);   // ยกเลิกได้ถ้าได้ตำแหน่ง GPS แล้วจะซูมไปที่ฉันแทน
    const lab = () => map.getContainer().classList.toggle("lowzoom", map.getZoom() < 13.5);
    map.on("zoomend", lab); lab();
  }

  // ---------------------------------------------------------------- ปักหมุดพิกัดคอก (startGeoPick)
  const PIN_SVG = '<svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor" stroke="#fff" stroke-width="1.2"><path d="M12 22s-7.5-6.6-7.5-12.2a7.5 7.5 0 0 1 15 0C19.5 15.4 12 22 12 22z"/><circle cx="12" cy="9.8" r="2.6" fill="#fff"/></svg>';
  /**
   * host = กล่องที่จะใส่แถบควบคุม · คืนฟังก์ชันหยุด
   * opts: { onDone(saved:boolean), gps: true = มีปุ่ม "ใช้ตำแหน่งฉัน" }
   */
  function startGeoPick(map, host, pid, opts = {}) {
    const p = Store.premise(pid); if (!p) return () => {};
    const v = Store.village(p.villageId), had = p.lat != null;
    const bar = document.createElement("div");
    bar.className = "pickbar"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", "ปักหมุดพิกัดคอก");
    bar.innerHTML = `<div class="who">ปักหมุดพิกัดคอก — <b>${esc(p.id)}</b> ${esc(p.name)} · ${esc(vName(v))}${had ? " · มีพิกัดเดิมอยู่แล้ว (ย้ายได้)" : ""}</div>
      <div class="hint" role="status">${IN_ARTIFACT ? "แตะตำแหน่งคอกบนแผนที่" : "แตะตำแหน่งคอกบนแผนที่ · ใช้ตำแหน่งฉัน · หรือวางพิกัดจาก Google Maps"}</div>
      <div class="row"><input type="text" class="pk-in" placeholder="วางพิกัด เช่น 16.8935, 103.2390" autocomplete="off" aria-label="พิกัด ละติจูด ลองจิจูด"><button class="btn line sm pk-go" type="button">ไปที่พิกัด</button></div>
      <div class="row">${opts.gps && !IN_ARTIFACT ? '<button class="btn line pk-me" type="button">ใช้ตำแหน่งฉัน</button>' : ""}<button class="btn green pk-save" type="button" disabled>บันทึกพิกัด</button><button class="btn line pk-cancel" type="button">ยกเลิก</button></div>`;
    host.innerHTML = ""; host.appendChild(bar);
    const hint = bar.querySelector(".hint"), saveBtn = bar.querySelector(".pk-save"), input = bar.querySelector(".pk-in");
    const pin = L.marker([0, 0], { draggable: true, zIndexOffset: 2000, icon: L.divIcon({ className: "geo-pin", html: PIN_SVG, iconSize: [34, 34], iconAnchor: [17, 33] }) });
    const cur = { lat: null, lng: null, acc: null, source: "map_pick" };
    function place(lat, lng, fly, acc = null, source = "map_pick") {
      Object.assign(cur, { lat, lng, acc, source });
      pin.setLatLng([lat, lng]); if (!map.hasLayer(pin)) pin.addTo(map);
      hint.textContent = `พิกัด ${lat.toFixed(6)}, ${lng.toFixed(6)}${acc ? ` (GPS ±${acc} ม.)` : ""} — ลากหมุดเพื่อปรับ แล้วกด "บันทึกพิกัด"`;
      saveBtn.disabled = false;
      if (fly) map.flyTo([lat, lng], Math.max(map.getZoom(), 18), { duration: 0.5 });
    }
    const go = () => {
      const q = MapCore.parseLatLng(input.value);
      if (!q) { hint.textContent = 'อ่านพิกัดไม่ได้ — พิมพ์เป็น "ละติจูด, ลองจิจูด" เช่น 16.8935, 103.2390'; return; }
      place(q.lat, q.lng, true); if (q.swapped) hint.textContent += " (สลับลำดับละติจูด/ลองจิจูดให้แล้ว)";
    };
    const onClick = e => place(e.latlng.lat, e.latlng.lng, false);
    map.on("click", onClick);
    map.getContainer().style.cursor = "crosshair";
    pin.on("dragend", () => { const q = pin.getLatLng(); place(q.lat, q.lng, false); });
    bar.querySelector(".pk-go").onclick = go;
    input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); go(); } });
    input.addEventListener("paste", () => setTimeout(go, 0));
    bar.querySelector(".pk-me")?.addEventListener("click", () => {
      const f = MapCore.gps.fix;
      if (!f) return toast("ยังหาตำแหน่งไม่ได้ — รอสักครู่ หรือแตะบนแผนที่แทน");
      place(f.lat, f.lng, true, f.acc, "gps");
      if (f.acc > MapCore.GPS_GOOD_M) hint.textContent += ` · GPS ยังไม่แม่น (เกิน ${MapCore.GPS_GOOD_M} ม.) ลากหมุดปรับได้`;
    });
    let stopped = false;
    function stop() {
      if (stopped) return; stopped = true;
      map.off("click", onClick); if (map.hasLayer(pin)) map.removeLayer(pin);
      map.getContainer().style.cursor = ""; bar.remove();
    }
    bar.querySelector(".pk-cancel").onclick = () => { stop(); opts.onDone && opts.onDone(false); };
    saveBtn.onclick = async () => {
      if (cur.lat == null) return;
      const c = MapCore.DEFAULT_VIEW.center;
      const far = MapCore.distM({ lat: c[0], lng: c[1] }, cur);
      if (far > 15000 && !(await ask(`จุดนี้ห่างจากพื้นที่เทศบาล ${MapCore.fmtDist(far)} — ยืนยันบันทึก?`, "บันทึก"))) return;
      Store.pinPremise(p.id, cur.lat, cur.lng, cur.acc, cur.source);
      toast(`${had ? "ย้าย" : "บันทึก"}พิกัดคอก ${p.id} แล้ว · เก็บในเครื่อง รอส่ง`);
      stop(); opts.onDone && opts.onDone(true);
    };
    if (had) place(p.lat, p.lng, true, p.acc, p.geoSource || "map_pick"), saveBtn.disabled = true;
    return stop;
  }

  // ---------------------------------------------------------------- router เล็ก ๆ
  let cleanup = [];
  const onCleanup = f => cleanup.push(f);
  function teardown() { cleanup.forEach(f => { try { f(); } catch (e) { /* หน้าเดิมถูกลบแล้ว */ } }); cleanup = []; }

  return {
    $, $$, esc, fmt, thDate, thTime, vName, age, sexTh, REASON, STATUS_TH, COLOR, badge, IN_ARTIFACT,
    toast, ask, initChrome, renderChrome, coverage, drawVillages, drawPremises, premisePopup, premiseSummary, drawCases, fitVillages, villageBounds,
    startGeoPick, onCleanup, teardown
  };
})();
