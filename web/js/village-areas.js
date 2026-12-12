/**
 * TKT Water Smart System - ขอบเขตหมู่บ้านบนแผนที่แดชบอร์ด (วาดเอง) — ยกวิธีวาดมาจาก EcoPaw (web/ecopaw/js/draw-area.js)
 *
 *   เลือกหมู่บ้าน (13 แห่ง) → คลิกแผนที่ปักมุมรอบพื้นที่ → ลากมุมปรับ · คลิกจุดเล็กกลางเส้นแทรกมุม · คลิกขวาที่มุมลบ
 *   บันทึกได้เมื่อมี ≥ 3 มุมและเส้นไม่ตัดกันเอง · เก็บที่เซิร์ฟเวอร์ /api/doc/village-areas (admin/collector วาด ทุกบทบาทดูได้)
 *
 *   TKTAreas.init(map, { busy })            busy() = ข้อความเหตุผลถ้าตอนนี้วาดไม่ได้ (เช่น กำลังวาดท่อ)
 *   TKTAreas.drawing()                      true ระหว่างเปิดแถบวาด (ส่วนอื่นของแผนที่ใช้กันการคลิกชนกัน)
 */
window.TKTAreas = (() => {
  const KEYS = ["TM1", "TM2", "TM3", "TM4", "TM5", "TM6", "TM7", "TM8", "TM9", "NM1", "NM2", "NM3", "NM12"];
  const COLORS = ["#e6194b", "#3cb44b", "#f58231", "#4363d8", "#911eb4", "#008080", "#f032e6", "#9a6324", "#808000", "#000075", "#e6a700", "#469990", "#800000"];
  const LS_SHOW = "tkt.map.areas.v1";
  const DOC = "/api/doc/village-areas";
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const label = key => TKTVillages.label(key);
  const colorOf = key => COLORS[KEYS.indexOf(key)] || "#475569";

  let map = null, opts = {}, group = null, areas = {}, draft = null;
  let show = true;
  try { show = localStorage.getItem(LS_SHOW) !== "off"; } catch (e) { /* โหมดส่วนตัว */ }

  // ---------- คำนวณรูปทรง (พิกัดองศา ใช้เป็นระนาบได้ในพื้นที่เล็ก) ----------
  function crosses(p1, p2, p3, p4) {
    const d = (a, b, c) => (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0]);
    return (d(p3, p4, p1) > 0) !== (d(p3, p4, p2) > 0) && (d(p1, p2, p3) > 0) !== (d(p1, p2, p4) > 0);
  }
  function selfIntersects(pts) {
    const n = pts.length;
    if (n < 4) return false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;   // เส้นติดกันใช้จุดร่วมกัน
      if (crosses(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
    return false;
  }
  function areaKm2(pts) {
    if (pts.length < 3) return 0;
    const lat0 = pts.reduce((s, p) => s + p[0], 0) / pts.length, kx = 111.32 * Math.cos(lat0 * Math.PI / 180), ky = 110.57;
    let a = 0;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; a += p[1] * kx * q[0] * ky - q[1] * kx * p[0] * ky; });
    return Math.abs(a) / 2;
  }

  // ---------- เก็บ/โหลด ----------
  async function fetchDoc() {
    const res = await fetch(DOC, { cache: "no-store" });
    const out = await res.json();
    if (!res.ok || !out.ok) throw new Error(out.error || `HTTP ${res.status}`);
    return (out.data && out.data.areas) || {};
  }
  async function load() {
    try { areas = await fetchDoc(); render(); } catch (e) { /* ออฟไลน์ = ใช้ชุดที่มีอยู่ */ }
  }
  // อ่านชุดล่าสุดก่อนเขียน เพื่อไม่ทับหมู่ที่เครื่องอื่นเพิ่งวาด · value = null คือลบ
  async function put(key, value) {
    const next = await fetchDoc();
    if (value) next[key] = value; else delete next[key];
    const res = await fetch(DOC, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: { areas: next } }) });
    const out = await res.json().catch(() => ({ ok: false }));
    if (!res.ok || !out.ok) throw new Error(res.status === 403 ? "บัญชีนี้ไม่มีสิทธิ์แก้ขอบเขต" : out.error || `HTTP ${res.status}`);
    areas = next;
  }

  // ---------- แสดงบนแผนที่ ----------
  function memberCounts() {
    const n = {};
    ((window.TKTCustomers && TKTCustomers.items) || []).forEach(c => { if (!c.cancelled) { const k = TKTVillages.keyOf(c); n[k] = (n[k] || 0) + 1; } });
    return n;
  }
  function render() {
    if (!group) return;
    group.clearLayers();
    const btn = $("areaToggle");
    if (btn) { btn.classList.toggle("active", show); btn.setAttribute("aria-pressed", String(show)); }
    if (!show && !draft) return;
    const counts = memberCounts();
    Object.entries(areas).forEach(([key, a]) => {
      if (!a || !Array.isArray(a.poly) || a.poly.length < 3 || (draft && draft.key === key)) return;
      const shape = L.polygon(a.poly, { pane: "villageAreas", color: colorOf(key), weight: 2, fillColor: colorOf(key), fillOpacity: 0.12, interactive: false }).addTo(group);
      L.marker(shape.getBounds().getCenter(), {
        interactive: false, keyboard: false,
        icon: L.divIcon({ className: "", iconSize: [110, 34], iconAnchor: [55, 17], html: `<span class="vlabel" style="border-color:${colorOf(key)}">${esc(label(key))}<br><small>${(counts[key] || 0).toLocaleString("th-TH")} ราย</small></span>` })
      }).addTo(group);
    });
  }
  const zoomClass = () => map.getContainer().classList.toggle("lowzoom", map.getZoom() < 13.5);

  // ---------- วาด ----------
  const dot = mid => L.divIcon({ className: "drawpt" + (mid ? " mid" : ""), html: "<i></i>", iconSize: [18, 18], iconAnchor: [9, 9] });
  function paintShape() {
    const { pts, line, fill } = draft, bad = selfIntersects(pts);
    line.setLatLngs(pts.length < 3 ? pts : []);
    fill.setLatLngs(pts.length >= 3 ? pts : []);
    fill.setStyle({ color: bad ? "#dc2626" : "#b45309", fillColor: bad ? "#dc2626" : "#f59e0b" });
  }
  function paintHandles() {
    const { pts, handles } = draft;
    handles.clearLayers();
    pts.forEach((p, i) => {
      const m = L.marker(p, { draggable: true, icon: dot(false), zIndexOffset: 1000 }).addTo(handles);
      m.on("drag", () => { const q = m.getLatLng(); pts[i] = [q.lat, q.lng]; draft.dirty = true; paintShape(); status(); });
      m.on("dragend", paintHandles);
      m.on("contextmenu dblclick", ev => { L.DomEvent.stop(ev); pts.splice(i, 1); draft.dirty = true; refresh(); });
      m.on("click", ev => L.DomEvent.stopPropagation(ev));
    });
    if (pts.length >= 3) pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length], c = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      L.marker(c, { icon: dot(true), zIndexOffset: 500 }).addTo(handles)
        .on("click", ev => { L.DomEvent.stopPropagation(ev); pts.splice(i + 1, 0, c); draft.dirty = true; refresh(); });
    });
  }
  function status(message) {
    const { key, pts, dirty } = draft, bad = pts.length >= 3 && selfIntersects(pts);
    $("areaHint").textContent = message ||
      (!key ? "เลือกหมู่บ้านก่อน แล้วคลิกบนแผนที่เพื่อปักมุมไปรอบพื้นที่หมู่บ้าน"
        : pts.length < 3 ? `ปักแล้ว ${pts.length} จุด — ต้องมีอย่างน้อย 3 จุด`
        : bad ? "เส้นขอบตัดกันเอง (สีแดง) — ลากมุมไม่ให้เส้นไขว้กันก่อนบันทึก"
        : `${pts.length} มุม · ประมาณ ${areaKm2(pts).toFixed(2)} ตร.กม. — ลากมุมเพื่อปรับ · คลิกจุดกลางเส้นเพื่อแทรกมุม · คลิกขวาที่มุมเพื่อลบ`);
    $("areaSave").disabled = !key || pts.length < 3 || bad || !dirty;
    $("areaUndo").disabled = $("areaClear").disabled = !pts.length;
    $("areaDelete").hidden = !(key && areas[key]);
  }
  const refresh = () => { paintShape(); paintHandles(); status(); };
  const options = () => {
    $("areaVillage").innerHTML = '<option value="">— เลือกหมู่บ้าน —</option>' + KEYS.map(k => `<option value="${k}">${esc(label(k))}${areas[k] ? " ✓ มีขอบเขตแล้ว" : ""}</option>`).join("");
    $("areaVillage").value = draft.key || "";
  };
  const discard = () => !draft.dirty || window.confirm("ยังไม่ได้บันทึกขอบเขตที่วาด — ทิ้งที่วาดไป?");

  function pick(key) {
    if (!discard()) { $("areaVillage").value = draft.key || ""; return; }
    draft.key = key || null;
    draft.dirty = false;
    draft.pts = key && areas[key] ? areas[key].poly.map(p => [p[0], p[1]]) : [];
    render();
    refresh();
    if (draft.pts.length) map.fitBounds(L.polygon(draft.pts).getBounds(), { padding: [60, 60], maxZoom: 17 });
  }
  async function save() {
    const { key, pts } = draft;
    if (!key || pts.length < 3 || selfIntersects(pts)) return;
    if (areas[key] && !window.confirm(`${label(key)} มีขอบเขตอยู่แล้ว — บันทึกทับ?`)) return;
    $("areaSave").disabled = true;
    try {
      await put(key, { poly: pts.map(p => [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))]), updatedAt: new Date().toISOString() });
      draft.dirty = false;
      options();
      render();
      status(`บันทึกขอบเขต ${label(key)} แล้ว`);
      $("areaSave").disabled = true;
    } catch (e) { status("บันทึกไม่สำเร็จ: " + e.message); $("areaSave").disabled = false; }
  }
  async function remove() {
    const { key } = draft;
    if (!key || !areas[key] || !window.confirm(`ลบขอบเขตของ ${label(key)}? (ข้อมูลผู้ใช้น้ำไม่ถูกลบ)`)) return;
    try {
      await put(key, null);
      draft.pts = [];
      draft.dirty = false;
      options();
      refresh();
      status(`ลบขอบเขต ${label(key)} แล้ว`);
    } catch (e) { status("ลบไม่สำเร็จ: " + e.message); }
  }
  const onClick = e => {
    if (!draft.key) return status("เลือกหมู่บ้านก่อน แล้วจึงคลิกปักมุม");
    draft.pts.push([e.latlng.lat, e.latlng.lng]);
    draft.dirty = true;
    refresh();
  };

  async function start() {
    const why = opts.busy && opts.busy();
    if (why) return window.alert(why);
    await load();
    draft = { key: null, pts: [], dirty: false, line: L.polyline([], { color: "#b45309", weight: 3, dashArray: "6 5", interactive: false }).addTo(map),
      fill: L.polygon([], { weight: 2, fillOpacity: 0.15, interactive: false }).addTo(map), handles: L.layerGroup().addTo(map) };
    $("areaBar").hidden = false;
    $("areaDraw").classList.add("active");
    map.getContainer().style.cursor = "crosshair";
    map.doubleClickZoom.disable();
    map.on("click", onClick);
    options();
    render();
    refresh();
    setTimeout(() => map.invalidateSize(), 50);
  }
  function stop() {
    if (!draft || !discard()) return;
    map.off("click", onClick);
    [draft.line, draft.fill, draft.handles].forEach(l => map.removeLayer(l));
    draft = null;
    $("areaBar").hidden = true;
    $("areaDraw").classList.remove("active");
    map.getContainer().style.cursor = "";
    map.doubleClickZoom.enable();
    render();
    setTimeout(() => map.invalidateSize(), 50);
  }

  function init(leafletMap, options_ = {}) {
    if (!$("areaBar")) return;
    map = leafletMap;
    opts = options_;
    map.createPane("villageAreas").style.zIndex = 350;   // ใต้เส้นท่อและจุดมิเตอร์ ไม่บังการคลิก
    group = L.layerGroup().addTo(map);
    map.on("zoomend", zoomClass);
    zoomClass();
    $("areaToggle").addEventListener("click", () => {
      show = !show;
      try { localStorage.setItem(LS_SHOW, show ? "on" : "off"); } catch (e) { /* โหมดส่วนตัว */ }
      render();
    });
    $("areaDraw").addEventListener("click", () => (draft ? stop() : start()));
    $("areaVillage").addEventListener("change", e => pick(e.target.value));
    $("areaUndo").addEventListener("click", () => { draft.pts.pop(); draft.dirty = true; refresh(); });
    $("areaClear").addEventListener("click", () => { draft.pts = []; draft.dirty = true; refresh(); });
    $("areaDelete").addEventListener("click", remove);
    $("areaSave").addEventListener("click", save);
    $("areaClose").addEventListener("click", stop);
    render();
    load();
    window.addEventListener("focus", () => { if (!draft) load(); });
  }

  return { init, drawing: () => !!draft, selfIntersects, areaKm2 };
})();
