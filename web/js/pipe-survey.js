/**
 * TKT Water Smart System - แอปสำรวจแนวท่อ (แอปเจ้าหน้าที่ → สำรวจท่อ)
 * เจ้าหน้าที่ยืนบนแนวท่อแล้วกด "มาร์กจุดตรงนี้" → ระบบลากเส้นต่อกันตามลำดับจุด
 * แต่ละช่วงระหว่าง 2 จุดระบุชนิด/ขนาดท่อได้ (8 แบบตามบอร์ดผังท่อเมน กองการประปา)
 *
 * โครงสร้างข้อมูล 1 เส้นสำรวจ:
 *   { id, from, to, createdAt, points: [{lat, lng, acc, at, label}], segments: [typeId, ...] }
 *   segments[i] = ชนิดท่อช่วงจาก points[i] ไป points[i+1]
 *
 * ข้อมูลเก็บใน localStorage และส่งไปเก็บถาวรที่เซิร์ฟเวอร์ชั่วคราวบนเครื่อง (tools/local-server.mjs → data/pipe-lines.json)
 * เมื่อเซิร์ฟเวอร์เปิดอยู่ — ถ้าไม่ได้เปิด เก็บในเบราว์เซอร์ไว้ก่อนแล้วส่งขึ้นภายหลัง · ส่งออก GeoJSON เข้า PostGIS
 */

window.TKTPipeSurvey = (() => {
  const STORE = "tkt.survey.lines.v1";
  const STORE_DRAFT = "tkt.survey.draft.v1";
  const STORE_SYNC = "tkt.survey.sync.v1";   // { synced: เคยรวมกับเซิร์ฟเวอร์แล้ว, pending: มีการแก้ที่ยังไม่ได้ส่งขึ้น }
  // หน้าที่เปิดจากไฟล์ (file://) ส่งไปเซิร์ฟเวอร์บนเครื่องนี้ · หน้าที่เปิดผ่านเซิร์ฟเวอร์ใช้ที่อยู่เดียวกัน
  const API = (window.TKTConfig ? TKTConfig.base() : (location.protocol === "file:" ? "http://localhost:8787" : "")) + "/api/pipe-lines";
  const GOOD_ACCURACY_M = 10;   // แม่นพอสำหรับแนวท่อ
  const FAIR_ACCURACY_M = 25;   // พอใช้ — มาร์กได้แต่เตือน

  const $ = id => document.getElementById(id);
  const types = () => TKTData.gisNetwork.pipeTypes;
  const typeById = id => types().find(t => t.id === id) || types()[0];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let lines = load(STORE, []);
  let draft = load(STORE_DRAFT, null);
  let selectedType = types()[0].id;
  let map = null, savedLayer, draftLayer, meMarker, meCircle;
  let watchId = null, fix = null, followMe = true;
  const listeners = [];

  function load(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function persist() {
    try {
      localStorage.setItem(STORE, JSON.stringify(lines));
      if (draft) localStorage.setItem(STORE_DRAFT, JSON.stringify(draft)); else localStorage.removeItem(STORE_DRAFT);
    } catch (e) { /* โหมดส่วนตัว: ใช้งานต่อได้แต่ไม่บันทึกข้ามรอบ */ }
  }
  function changed() {
    persist();
    listeners.forEach(cb => cb(lines));
  }

  // ---------------------------------------------------------------------------
  // เก็บถาวรที่เซิร์ฟเวอร์ชั่วคราว (เขียนทับทั้งชุด — ใช้คนเดียว)
  // ---------------------------------------------------------------------------
  // sync = { synced: เคยรวมกับเซิร์ฟเวอร์นี้แล้ว, pending: มีการแก้ที่ยังไม่ได้ส่งขึ้น, base: เซิร์ฟเวอร์ที่ข้อมูลในเครื่องมาจาก,
  //          known: id เส้นที่เซิร์ฟเวอร์มีตอนซิงก์ครั้งล่าสุด (ไว้แยก "ลบในเครื่อง/ลบที่เซิร์ฟเวอร์" ออกจาก "เส้นใหม่"), at: เวลาซิงก์ล่าสุด }
  let sync = load(STORE_SYNC, { synced: false, pending: false });
  let syncState = "checking";   // checking | saving | saved | offline
  let pushTimer = null;
  let pulling = false;

  function saveSync() {
    try { localStorage.setItem(STORE_SYNC, JSON.stringify(sync)); } catch (e) { /* โหมดส่วนตัว */ }
  }

  function savedText() {
    const t = sync.at ? " · " + new Date(sync.at).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }) : "";
    return `<i class="fas fa-hard-drive"></i> ตรงกับเซิร์ฟเวอร์ · ${lines.length} เส้น${t}`;
  }

  function setSyncState(s) {
    syncState = s;
    const text = {
      checking: '<i class="fas fa-circle-notch fa-spin"></i> กำลังเชื่อมเซิร์ฟเวอร์…',
      saving: '<i class="fas fa-circle-notch fa-spin"></i> กำลังบันทึก…',
      saved: savedText(),
      offline: '<i class="fas fa-triangle-exclamation"></i> เชื่อมเซิร์ฟเวอร์ไม่ได้ — แสดงเส้นที่เก็บไว้ในเครื่อง ยังไม่ใช่ข้อมูลล่าสุดของเซิร์ฟเวอร์'
    }[s];
    const title = s === "offline"
      ? "ยังเชื่อมเซิร์ฟเวอร์ไม่ได้ เส้นที่วาดจะถูกส่งขึ้นเองเมื่อเชื่อมต่อได้"
      : "เส้นท่อเก็บถาวรที่เซิร์ฟเวอร์ (data/pipe-lines.json สำรองรายวัน)";
    document.querySelectorAll("[data-pipe-sync]").forEach(el => {
      el.innerHTML = text;
      el.dataset.state = s;
      el.title = title;
    });
  }

  const stamp = l => l.editedAt || l.createdAt || "";
  const byCreated = (x, y) => (x.createdAt < y.createdAt ? -1 : 1);
  function mergeNewest(a, b) {
    const byId = new Map(a.map(l => [l.id, l]));
    b.forEach(l => { const o = byId.get(l.id); if (!o || stamp(l) > stamp(o)) byId.set(l.id, l); });
    return [...byId.values()].sort(byCreated);
  }
  // รวม 3 ทาง: เส้นที่เซิร์ฟเวอร์เคยมีแต่หายไปฝั่งใดฝั่งหนึ่ง = ถูกลบ (ไม่ฟื้นกลับ) · เส้นที่ไม่เคยรู้จัก = เส้นใหม่ · เส้นเดียวกันใช้ฉบับที่แก้ล่าสุด
  function mergeThreeWay(server, local, known) {
    const sById = new Map(server.map(l => [l.id, l])), lById = new Map(local.map(l => [l.id, l]));
    const out = [];
    sById.forEach((s, id) => {
      const l = lById.get(id);
      if (l) out.push(stamp(l) > stamp(s) ? l : s);
      else if (!known.has(id)) out.push(s);          // เส้นใหม่จากเครื่องอื่น
    });
    lById.forEach((l, id) => { if (!sById.has(id) && !known.has(id)) out.push(l); });   // เส้นใหม่ที่วาดในเครื่องนี้
    return out.sort(byCreated);
  }
  function markKnown(list) { sync.known = list.map(l => l.id); sync.at = new Date().toISOString(); }

  async function pullFromServer() {
    if (pulling) return;
    pulling = true;
    try { await pullOnce(); } finally { pulling = false; }
  }

  async function pullOnce() {
    setSyncState("checking");
    let server;
    try {
      const res = await fetch(API, { cache: "no-store" });
      server = await res.json();
      if (!server.ok) throw new Error(server.error);
    } catch (e) {
      setSyncState("offline");
      return;
    }
    // ข้อมูลในเครื่องมาจากเซิร์ฟเวอร์อื่น (เช่นสลับจากเซิร์ฟเวอร์ทดสอบมาเซิร์ฟเวอร์จริง) → ไม่เอามาปนกัน เก็บสำเนาไว้แล้วใช้ของเซิร์ฟเวอร์นี้
    if (sync.base && sync.base !== API && lines.length) {
      try { localStorage.setItem("tkt.survey.lines.backup.v1", JSON.stringify({ savedAt: new Date().toISOString(), base: sync.base, lines })); } catch (e) { /* ไม่มีที่เก็บ */ }
      lines = []; sync = { synced: false, pending: false };
    }
    sync.base = API;
    // เซิร์ฟเวอร์เป็นตัวจริง ยกเว้นครั้งแรกของเครื่องนี้ หรือมีเส้นที่วาดตอนออฟไลน์ (รอส่ง) → รวมสองฝั่ง
    const needMerge = !sync.synced || sync.pending;
    const next = !needMerge ? server.lines
      : (sync.synced && Array.isArray(sync.known) ? mergeThreeWay(server.lines, lines, new Set(sync.known)) : mergeNewest(server.lines, lines));
    const differs = JSON.stringify(next) !== JSON.stringify(lines);
    lines = next;
    sync.synced = true;
    if (differs) { changed(); renderSaved(); }
    if (needMerge && JSON.stringify(next) !== JSON.stringify(server.lines)) { saveSync(); await pushToServer(); }
    else { sync.pending = false; markKnown(server.lines); saveSync(); setSyncState("saved"); }
  }

  async function pushToServer() {
    setSyncState("saving");
    try {
      const res = await fetch(API, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines }) });
      const out = await res.json();
      if (!out.ok) throw new Error(out.error);
      sync.pending = false;
      sync.base = API;
      markKnown(lines);
      setSyncState("saved");
    } catch (e) {
      sync.pending = true;
      setSyncState("offline");
    }
    saveSync();
  }

  // เส้นท่อเปลี่ยน → ส่งขึ้นเซิร์ฟเวอร์ (รวมการแก้ที่ติดกันเป็นครั้งเดียว เช่นตอนลากจุด)
  function linesChanged() {
    sync.pending = true;
    saveSync();
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { pushTimer = null; pushToServer(); }, 400);
  }

  function lengthM(points) {
    let m = 0;
    for (let i = 1; i < points.length; i++) m += L.latLng(points[i - 1]).distanceTo(points[i]);
    return m;
  }
  const fmtLen = m => (m >= 1000 ? `${(m / 1000).toFixed(2)} กม.` : `${Math.round(m)} ม.`);
  const lineName = l => `${l.from || "ไม่ระบุต้นทาง"} → ${l.to || "ไม่ระบุปลายทาง"}`;

  // ความยาวรวมแยกตามชนิดท่อ { typeId: เมตร } — ใช้กับคำอธิบายสัญลักษณ์บนแผนที่และรายงาน A4
  function lengthByType(list = lines) {
    const out = {};
    list.forEach(l => l.segments.forEach((id, i) => {
      const t = typeById(id).id;
      out[t] = (out[t] || 0) + L.latLng(l.points[i].lat, l.points[i].lng).distanceTo([l.points[i + 1].lat, l.points[i + 1].lng]);
    }));
    return out;
  }

  // ---------------------------------------------------------------------------
  // วาดเส้นสำรวจลงบน layer group (ใช้ร่วมกับแผนที่ GIS ของ Admin)
  // ---------------------------------------------------------------------------
  function drawLines(group, list, opts = {}) {
    const hidden = opts.hiddenTypes || null;
    if (opts.lineFilter) list = list.filter(opts.lineFilter);          // กรองทั้งเส้น (เช่น ซ่อนโรงผลิตที่ไม่ได้เลือก)   // Set ของรหัสชนิดท่อที่ปิดการแสดง (สวิตช์ในคำอธิบายสัญลักษณ์บนแผนที่)
    const shown = (line, i) => !hidden || !hidden.has(typeById(line.segments[i]).id);
    list.forEach(line => {
      for (let i = 0; i < line.segments.length; i++) {
        if (!shown(line, i)) continue;
        const a = line.points[i], b = line.points[i + 1];
        const t = typeById(line.segments[i]);
        const seg = L.polyline([[a.lat, a.lng], [b.lat, b.lng]], {
          color: opts.lineColor ? opts.lineColor(line, t.color) : t.color, weight: t.weight + 1, opacity: 0.95, dashArray: opts.dashed ? "8 6" : null, interactive: opts.interactive !== false
        }).addTo(group);
        seg.bindPopup(`<div style="font-family:Prompt; font-size:12px">
          <b>${esc(lineName(line))}</b><br>
          ${window.TKTPlants ? `<span style="color:${TKTPlants.get(TKTPlants.idOf(line)).color}">●</span> ${esc(TKTPlants.nameOf(line))}<br>` : ""}
          ช่วงที่ ${i + 1}: จุด ${i + 1} → ${i + 2}<br>
          <b>${t.label}</b> (${t.diameterMm} มม.)<br>
          ยาว ${fmtLen(L.latLng(a.lat, a.lng).distanceTo([b.lat, b.lng]))}
          ${opts.popupExtra ? opts.popupExtra(line) : ""}</div>`);
      }
      if (!opts.noPoints) line.points.forEach((p, i) => {
        if (opts.endsOnly && i > 0 && i < line.points.length - 1) return;   // แผนผังพิมพ์: แสดงเฉพาะต้นทาง/ปลายทาง
        if (hidden && !((i > 0 && shown(line, i - 1)) || (i < line.segments.length && shown(line, i)))) return;   // จุดที่ท่อรอบข้างถูกซ่อนหมด ไม่ต้องแสดง
        L.circleMarker([p.lat, p.lng], {
          radius: opts.numbered ? 7 : 4, color: "#ffffff", weight: 2, fillColor: "#0d3b66", fillOpacity: 1, interactive: opts.interactive !== false
        }).addTo(group).bindTooltip(opts.numbered ? `${i + 1}${p.label ? " · " + esc(p.label) : ""}` : (p.label ? esc(p.label) : `จุด ${i + 1}`),
          { permanent: !!opts.numbered, direction: "top", offset: [0, -6], className: "survey-tip" });
      });
    });
  }

  // ---------------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------------
  function init() {
    $("svTypes").innerHTML = types().map(t => `
      <button type="button" class="pipe-type-chip" role="radio" data-type="${t.id}" aria-checked="false">
        <span class="pipe-type-swatch" style="background:${t.color}"></span>${t.label}
      </button>`).join("");
    $("svTypes").addEventListener("click", e => {
      const chip = e.target.closest("[data-type]");
      if (chip) selectType(chip.dataset.type);
    });

    $("svPlant").innerHTML = TKTPlants.optionsHtml(draft?.plant || TKTPlants.lastChosen());
    $("svPlant").addEventListener("change", () => {
      TKTPlants.setLastChosen($("svPlant").value);
      if (draft && $("svPlant").value) { draft.plant = $("svPlant").value; persist(); changed(); renderPanels(); }   // เปลี่ยนโรงระหว่างสำรวจ = เปลี่ยนที่เส้นที่กำลังสำรวจ
    });
    $("svStart").addEventListener("click", startLine);
    $("svMark").addEventListener("click", markHere);
    $("svUndo").addEventListener("click", undoPoint);
    $("svCancel").addEventListener("click", cancelLine);
    $("svFinish").addEventListener("click", finishLine);
    $("svExport").addEventListener("click", exportGeoJSON);
    $("svLocate").addEventListener("click", () => {
      followMe = true;
      if (fix) map.setView([fix.lat, fix.lng], Math.max(map.getZoom(), 18));
      else toast("ยังไม่ได้ตำแหน่ง GPS");
    });

    $("svPoints").addEventListener("change", e => {
      if (!draft) return;
      const seg = e.target.closest("[data-seg]");
      const pt = e.target.closest("[data-pt]");
      if (seg) draft.segments[+seg.dataset.seg] = e.target.value;
      if (pt) draft.points[+pt.dataset.pt].label = e.target.value.trim();
      changed();
      renderDraft();
    });
    $("svLines").addEventListener("click", e => {
      const btn = e.target.closest("button[data-act]");
      if (!btn) return;
      const line = lines.find(l => l.id === btn.dataset.id);
      if (!line) return;
      if (btn.dataset.act === "zoom") {
        map.fitBounds(L.latLngBounds(line.points.map(p => [p.lat, p.lng])), { padding: [24, 24], maxZoom: 19 });
        followMe = false;
      } else if (btn.dataset.act === "del") {
        if (btn.dataset.confirm !== "1") {
          btn.dataset.confirm = "1";
          btn.innerHTML = '<i class="fas fa-trash"></i> กดอีกครั้งเพื่อลบ';
          setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = ""; btn.innerHTML = '<i class="fas fa-trash"></i>'; } }, 3000);
          return;
        }
        deleteLine(line.id);
      }
    });

    selectType(draft?.nextType || selectedType);
    renderPanels();

    pullFromServer();
    // กลับมาที่หน้าต่างนี้ → โหลดเส้นล่าสุด (อาจแก้จากอีกหน้าต่าง/อีกเครื่อง) หรือส่งที่ค้างขึ้นถ้าเพิ่งเปิดเซิร์ฟเวอร์
    window.addEventListener("focus", () => {
      if (syncState !== "saving" && syncState !== "checking" && !pushTimer) pullFromServer();
    });
  }

  function ensureMap() {
    if (map) return;
    const view = TKTData.gisNetwork.defaultView;
    map = L.map("surveyMap", { zoomControl: true }).setView(view.center, view.zoom);
    const baseMaps = TKTData.gisNetwork.baseMaps;
    const base = {};
    Object.values(baseMaps).forEach(b => { base[b.label] = L.layerGroup(b.layers.map(([u, o]) => L.tileLayer(u, o))); });
    base[baseMaps.hybrid.label].addTo(map);
    L.control.layers(base, null, { position: "topright" }).addTo(map);

    savedLayer = L.layerGroup().addTo(map);
    draftLayer = L.layerGroup().addTo(map);
    map.on("dragstart", () => { followMe = false; });
    map.on("click", e => {
      if (draft && $("svTapMode").checked) addPoint({ lat: e.latlng.lat, lng: e.latlng.lng, acc: null });
    });
    renderSaved();
    renderDraft();
  }

  function show() {
    ensureMap();
    setTimeout(() => map.invalidateSize(), 50);
    startGps();
    if (!pushTimer) (sync.pending ? pushToServer() : pullFromServer());   // เปิดหน้าสำรวจท่อ = ดึงเส้นล่าสุดจากเซิร์ฟเวอร์ทันที
  }

  function hide() {
    stopGps();
  }

  // ---------------------------------------------------------------------------
  // GPS
  // ---------------------------------------------------------------------------
  function startGps() {
    if (watchId !== null) return;
    if (!("geolocation" in navigator)) { setGps("error", "อุปกรณ์นี้ไม่มี GPS"); return; }
    setGps("wait", "กำลังหาตำแหน่ง…");
    try {
      watchId = navigator.geolocation.watchPosition(onFix, onGpsError, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    } catch (e) {
      onGpsError({ code: 1 });
    }
  }

  function stopGps() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  function onFix(pos) {
    fix = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy) };
    const ll = [fix.lat, fix.lng];
    if (!meMarker) {
      meCircle = L.circle(ll, { radius: fix.acc, color: "#2f80ed", weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
      meMarker = L.circleMarker(ll, { radius: 8, color: "#ffffff", weight: 3, fillColor: "#2f80ed", fillOpacity: 1, interactive: false }).addTo(map);
      map.setView(ll, 18);
    } else {
      meMarker.setLatLng(ll);
      meCircle.setLatLng(ll).setRadius(fix.acc);
      if (followMe) map.panTo(ll, { animate: true });
    }
    const level = fix.acc <= GOOD_ACCURACY_M ? "good" : fix.acc <= FAIR_ACCURACY_M ? "fair" : "poor";
    setGps(level, `GPS ±${fix.acc} ม.`);
    renderMarkButton();
  }

  function onGpsError(err) {
    const msg = err.code === 1 ? "ไม่ได้รับอนุญาตใช้ GPS" : err.code === 3 ? "หาตำแหน่งไม่ทัน" : "หาตำแหน่งไม่ได้";
    setGps("error", msg);
    if (err.code === 1) {
      stopGps();
      if (draft && !$("svTapMode").checked) {
        $("svTapMode").checked = true;
        toast("ใช้ GPS ไม่ได้ — เปลี่ยนเป็นปักจุดด้วยการแตะบนแผนที่");
      }
    }
    renderMarkButton();
  }

  function setGps(state, text) {
    $("svGps").dataset.state = state;
    $("svGpsText").textContent = text;
  }

  // ---------------------------------------------------------------------------
  // เส้นสำรวจ
  // ---------------------------------------------------------------------------
  function selectType(id) {
    selectedType = id;
    if (draft) { draft.nextType = id; persist(); }
    document.querySelectorAll("#svTypes [data-type]").forEach(c => c.setAttribute("aria-checked", String(c.dataset.type === id)));
  }

  function startLine() {
    const from = $("svFrom").value.trim();
    const to = $("svTo").value.trim();
    if (!from || !to) {
      toast("กรอก \"จาก\" และ \"ถึง\" ก่อนเริ่มสำรวจ");
      (from ? $("svTo") : $("svFrom")).focus();
      return;
    }
    const plant = $("svPlant") ? $("svPlant").value : "";
    if (!plant) { toast("เลือก \"ท่อของโรงผลิต\" ก่อนเริ่มสำรวจ"); $("svPlant").focus(); return; }
    TKTPlants.setLastChosen(plant);
    draft = { id: "SV-" + Date.now().toString(36), from, to, plant, createdAt: new Date().toISOString(), points: [], segments: [], nextType: selectedType };
    if (watchId === null && !fix) $("svTapMode").checked = true;
    changed();
    renderPanels();
  }

  function markHere() {
    if (!draft) return;
    if (!fix) { toast("ยังไม่ได้ตำแหน่ง GPS — รอสักครู่ หรือเลือกปักจุดด้วยการแตะบนแผนที่"); return; }
    if (fix.acc > FAIR_ACCURACY_M) toast(`GPS คลาดเคลื่อน ±${fix.acc} ม. — บันทึกแล้ว แต่ควรยืนที่โล่งแล้วมาร์กใหม่`);
    addPoint({ ...fix });
  }

  function addPoint(p) {
    const point = { lat: +p.lat.toFixed(7), lng: +p.lng.toFixed(7), acc: p.acc, at: new Date().toISOString(), label: "" };
    if (draft.points.length) draft.segments.push(selectedType);
    draft.points.push(point);
    changed();
    renderDraft();
  }

  function undoPoint() {
    if (!draft || !draft.points.length) return;
    draft.points.pop();
    draft.segments.length = Math.max(0, draft.points.length - 1);
    changed();
    renderDraft();
  }

  function cancelLine() {
    const btn = $("svCancel");
    if (draft.points.length && btn.dataset.confirm !== "1") {
      btn.dataset.confirm = "1";
      btn.innerHTML = '<i class="fas fa-times"></i> กดอีกครั้งเพื่อทิ้งเส้นนี้';
      setTimeout(() => { btn.dataset.confirm = ""; btn.innerHTML = '<i class="fas fa-times"></i> ยกเลิกเส้น'; }, 3000);
      return;
    }
    btn.dataset.confirm = "";
    btn.innerHTML = '<i class="fas fa-times"></i> ยกเลิกเส้น';
    draft = null;
    changed();
    renderPanels();
  }

  function finishLine() {
    if (draft.points.length < 2) { toast("ต้องมาร์กอย่างน้อย 2 จุดจึงจะเป็นเส้นท่อ"); return; }
    const { nextType, ...line } = draft;
    lines.push(line);
    draft = null;
    $("svFrom").value = line.to;   // เส้นต่อไปมักเริ่มจากปลายเส้นนี้
    $("svTo").value = "";
    changed();
    linesChanged();
    renderPanels();
    toast(`บันทึกเส้น ${lineName(line)} แล้ว (${fmtLen(lengthM(line.points))})`);
  }

  // ใช้จากหน้าวาดเส้นท่อของ Admin (js/pipe-draw.js): เพิ่มเส้นใหม่ หรือแทนที่เส้นเดิมที่ id ตรงกัน
  function saveLine(line) {
    const i = lines.findIndex(l => l.id === line.id);
    if (i >= 0) lines[i] = line; else lines.push(line);
    changed();
    renderSaved();
    linesChanged();
  }

  function deleteLine(id) {
    lines = lines.filter(l => l.id !== id);
    changed();
    renderSaved();
    linesChanged();
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  function renderPanels() {
    $("svStartCard").hidden = !!draft;
    $("svActiveCard").hidden = !draft;
    if (draft) selectType(draft.nextType || selectedType);
    renderDraft();
    renderSaved();
  }

  function renderMarkButton() {
    const btn = $("svMark");
    if (!btn) return;
    btn.disabled = !fix;
    btn.classList.toggle("is-poor", !!fix && fix.acc > FAIR_ACCURACY_M);
  }

  function renderDraft() {
    renderMarkButton();
    if (draftLayer) draftLayer.clearLayers();
    if (!draft) return;
    $("svActiveName").textContent = lineName(draft);
    $("svActiveStat").textContent = `${draft.points.length} จุด · ${fmtLen(lengthM(draft.points))}`;
    if (map) drawLines(draftLayer, [draft], { numbered: true, dashed: false });

    const opts = sel => types().map(t => `<option value="${t.id}"${t.id === sel ? " selected" : ""}>${t.label}</option>`).join("");
    $("svPoints").innerHTML = draft.points.map((p, i) => `
      <li data-pt="${i}">
        <span class="sv-num">${i + 1}</span>
        <input type="text" aria-label="ชื่อจุดที่ ${i + 1}" placeholder="ชื่อจุด (ไม่บังคับ) เช่น หน้าวัด" value="${esc(p.label)}">
        <span class="sv-acc">${p.acc == null ? "แตะแผนที่" : "±" + p.acc + " ม."}</span>
      </li>
      ${i < draft.segments.length ? `
      <li class="sv-seg" data-seg="${i}">
        <span class="pipe-type-swatch" style="background:${typeById(draft.segments[i]).color}"></span>
        <select aria-label="ชนิดท่อช่วงจุด ${i + 1} ถึง ${i + 2}">${opts(draft.segments[i])}</select>
        <span class="sv-acc">${fmtLen(L.latLng(p.lat, p.lng).distanceTo([draft.points[i + 1].lat, draft.points[i + 1].lng]))}</span>
      </li>` : ""}`).join("") || `<li class="sv-empty">ยังไม่มีจุด — กด "มาร์กจุดตรงนี้" ที่ต้นทาง (${esc(draft.from)})</li>`;
  }

  function renderSaved() {
    if (savedLayer) { savedLayer.clearLayers(); drawLines(savedLayer, lines); }
    $("svLines").innerHTML = lines.slice().reverse().map(l => {
      const used = [...new Set(l.segments)].map(id => `<span class="pipe-type-swatch" title="${typeById(id).label}" style="background:${typeById(id).color}"></span>`).join("");
      return `<li>
        <div class="sv-line-main">
          <b>${esc(lineName(l))}</b> ${window.TKTPlants ? TKTPlants.tagHtml(l) : ""}
          <span>${l.points.length} จุด · ${fmtLen(lengthM(l.points))} ${used}</span>
        </div>
        <button class="layer-btn" data-act="zoom" data-id="${l.id}" aria-label="ดูบนแผนที่"><i class="fas fa-search-location"></i></button>
        <button class="layer-btn" data-act="del" data-id="${l.id}" aria-label="ลบเส้น"><i class="fas fa-trash"></i></button>
      </li>`;
    }).join("") || `<li class="sv-empty">ยังไม่มีเส้นที่บันทึก</li>`;
  }

  function toast(msg) {
    alert(msg);
  }

  // ---------------------------------------------------------------------------
  // GeoJSON: 1 feature ต่อ "ช่วงท่อชนิดเดียวกันที่ต่อกัน" ของแต่ละเส้นสำรวจ
  // ---------------------------------------------------------------------------
  function toGeoJSON() {
    const features = [];
    lines.forEach(line => {
      let run = null;
      line.segments.forEach((typeId, i) => {
        if (!run || run.type !== typeId) {
          run = { type: typeId, pts: [line.points[i]], fromIdx: i };
          features.push(run);
          run.line = line;
        }
        run.pts.push(line.points[i + 1]);
        run.toIdx = i + 1;
      });
    });
    return {
      type: "FeatureCollection",
      features: features.map((r, n) => {
        const t = typeById(r.type);
        return {
          type: "Feature",
          properties: {
            survey_id: r.line.id, route_from: r.line.from, route_to: r.line.to, plant: r.line.plant || "", plant_name: window.TKTPlants ? TKTPlants.nameOf(r.line) : "",
            from_point: r.line.points[r.fromIdx].label || `จุด ${r.fromIdx + 1}`,
            to_point: r.line.points[r.toIdx].label || `จุด ${r.toIdx + 1}`,
            material: t.material, diameter_in: t.diameterIn, diameter_mm: t.diameterMm, label: t.label,
            length_m: Math.round(lengthM(r.pts)), surveyed_at: r.line.createdAt, source: r.line.source || "gps_survey"
          },
          geometry: { type: "LineString", coordinates: r.pts.map(p => [p.lng, p.lat]) }
        };
      })
    };
  }

  function exportGeoJSON() {
    if (!lines.length) { toast("ยังไม่มีเส้นที่บันทึก"); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(toGeoJSON(), null, 2)], { type: "application/geo+json" }));
    a.download = `tkt-pipe-survey-${new Date().toISOString().slice(0, 10)}.geojson`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return {
    init, show, hide, drawLines, toGeoJSON, saveLine, deleteLine,
    lengthM, lengthByType, fmtLen, lineName, typeById,
    getLines: () => lines,
    hasPending: () => Boolean(sync.pending),     // มีการแก้เส้นท่อที่ยังไม่ได้ส่งขึ้นเซิร์ฟเวอร์
    syncNow: () => (sync.pending ? pushToServer() : pullFromServer()),
    onChange: cb => listeners.push(cb)
  };
})();
