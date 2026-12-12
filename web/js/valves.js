/**
 * TKT Water Smart System - วาล์วน้ำบนแผนที่แดชบอร์ด
 *
 *   กด "เพิ่มวาล์ว" → คลิกใกล้แนวท่อ จุดจะดูดไปอยู่บนเส้นท่อ (ลากหมุดปรับได้ ก็ยังเกาะท่อ) → เลือกชนิด/สถานะ → บันทึก
 *   กดสัญลักษณ์วาล์ว → ดูข้อมูล / แก้ไข / ลบ · เก็บที่เซิร์ฟเวอร์ /api/doc/valves (admin/collector แก้ ทุกบทบาทดูได้)
 *
 *   TKTValves.init(map, { busy, onChange })   busy() = ข้อความเหตุผลถ้าตอนนี้เพิ่มวาล์วไม่ได้
 *   TKTValves.editing()                       true ระหว่างเปิดแถบวาล์ว (ส่วนอื่นของแผนที่ใช้กันการคลิกชนกัน)
 *   TKTValves.render()                        วาดใหม่ตามตัวกรองโรงผลิต · TKTValves.count() = จำนวนวาล์ว
 */
window.TKTValves = (() => {
  const SNAP_PX = 25;     // คลิกห่างแนวท่อไม่เกินนี้ (พิกเซลบนจอ) จึงวางวาล์วได้
  const REF_ZOOM = 20;    // คำนวณจุดบนเส้นที่ซูมละเอียด กันความคลาดเคลื่อนจากการปัดเป็นพิกเซล
  const TYPES = { gate: "ประตูน้ำ (เปิด/ปิด)", blowoff: "วาล์วระบายตะกอน", air: "วาล์วระบายอากาศ", check: "เช็ควาล์ว (กันน้ำย้อน)", other: "อื่น ๆ" };
  const STATUS = { open: { label: "เปิดอยู่", color: "#16a34a" }, closed: { label: "ปิดอยู่", color: "#dc2626" }, broken: { label: "ชำรุด", color: "#d97706" } };
  const LS_SHOW = "tkt.map.valves.v1";
  const DOC = "/api/doc/valves";
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let map = null, opts = {}, group = null, valves = {}, draft = null;
  let show = true;
  try { show = localStorage.getItem(LS_SHOW) !== "off"; } catch (e) { /* โหมดส่วนตัว */ }
  const changed = () => (opts.onChange ? opts.onChange() : render());

  // ---------- เก็บ/โหลด ----------
  async function fetchDoc() {
    const res = await fetch(DOC, { cache: "no-store" });
    const out = await res.json();
    if (!res.ok || !out.ok) throw new Error(out.error || `HTTP ${res.status}`);
    return (out.data && out.data.valves) || {};
  }
  async function load() {
    try { valves = await fetchDoc(); changed(); } catch (e) { /* ออฟไลน์ = ใช้ชุดที่มีอยู่ */ }
  }
  // อ่านชุดล่าสุดก่อนเขียน เพื่อไม่ทับวาล์วที่เครื่องอื่นเพิ่งเพิ่ม · value = null คือลบ
  async function put(id, value) {
    const next = await fetchDoc();
    if (value) next[id] = value; else delete next[id];
    const res = await fetch(DOC, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: { valves: next } }) });
    const out = await res.json().catch(() => ({ ok: false }));
    if (!res.ok || !out.ok) throw new Error(res.status === 403 ? "บัญชีนี้ไม่มีสิทธิ์แก้ข้อมูลวาล์ว" : out.error || `HTTP ${res.status}`);
    valves = next;
  }

  // ---------- เกาะแนวท่อ ----------
  // จุดบนเส้นท่อ (ที่แสดงอยู่) ที่ใกล้ตำแหน่งที่คลิกที่สุด — null ถ้าห่างเกิน SNAP_PX
  function snap(latlng) {
    const p = map.project(latlng, REF_ZOOM), scale = Math.pow(2, map.getZoom() - REF_ZOOM);
    const hidden = new Set(opts.hiddenTypes ? opts.hiddenTypes() : []);
    let best = null, bestPx = SNAP_PX;
    TKTPipeSurvey.getLines().filter(l => TKTPlants.visible(l)).forEach(line => {
      line.segments.forEach((typeId, i) => {
        if (hidden.has(typeId)) return;
        const a = line.points[i], b = line.points[i + 1];
        const q = L.LineUtil.closestPointOnSegment(p, map.project([a.lat, a.lng], REF_ZOOM), map.project([b.lat, b.lng], REF_ZOOM));
        const px = p.distanceTo(q) * scale;
        if (px <= bestPx) { bestPx = px; best = { q, line, typeId }; }
      });
    });
    if (!best) return null;
    const at = map.unproject(best.q, REF_ZOOM);
    return { lat: +at.lat.toFixed(7), lng: +at.lng.toFixed(7), lineId: best.line.id, pipeType: best.typeId, plant: best.line.plant || "" };
  }

  // ---------- แสดงบนแผนที่ ----------
  const lineOf = v => TKTPipeSurvey.getLines().find(l => l.id === v.lineId);
  const typeLabel = id => (TKTData.gisNetwork.pipeTypes.find(t => t.id === id) || {}).label || "";
  const icon = (status, editingPin) => L.divIcon({
    className: "valve-icon" + (editingPin ? " is-editing" : ""), iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -10],
    html: `<span style="background:${(STATUS[status] || STATUS.open).color}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4.5 L8 8 L2 11.5 Z M14 4.5 L8 8 L14 11.5 Z" fill="#fff"/></svg></span>`
  });
  const popup = (id, v) => {
    const line = lineOf(v);
    return `<div style="font-family:Prompt; font-size:12px; min-width:180px">
      <b>${esc(v.name || TYPES[v.type] || "วาล์วน้ำ")}</b><br>
      ${esc(TYPES[v.type] || "")}<br>
      <span style="color:${(STATUS[v.status] || STATUS.open).color}">●</span> ${esc((STATUS[v.status] || STATUS.open).label)}<br>
      ${line ? `${esc(typeLabel(v.pipeType))}<br>${esc(line.from || "")} → ${esc(line.to || "")}<br>${esc(TKTPlants.nameOf(line))}<br>` : "ไม่พบเส้นท่อที่เคยเกาะ (ถูกลบแล้ว)<br>"}
      ${v.note ? esc(v.note) + "<br>" : ""}
      <a href="https://www.google.com/maps?q=${Number(v.lat)},${Number(v.lng)}" target="_blank" rel="noopener">เปิดใน Google Maps</a><br>
      <button type="button" class="layer-btn popup-edit valve-edit-btn" data-edit-valve="${esc(id)}"><i class="fas fa-pen"></i> แก้ไขวาล์วนี้</button></div>`;
  };

  function render() {
    if (!group) return;
    group.clearLayers();
    const btn = $("valveToggle");
    if (btn) { btn.classList.toggle("active", show); btn.setAttribute("aria-pressed", String(show)); }
    if (!show && !draft) return;
    const quiet = opts.quiet && opts.quiet();   // ระหว่างวาดท่อ/พื้นที่/ปักหมุด: ไม่ให้สัญลักษณ์วาล์วแย่งคลิก
    Object.entries(valves).forEach(([id, v]) => {
      if (draft && draft.id === id) return;
      const line = lineOf(v);
      if (!TKTPlants.visible(line || { plant: v.plant })) return;
      const m = L.marker([v.lat, v.lng], { icon: icon(v.status), interactive: !quiet && !draft, keyboard: !quiet && !draft, title: v.name || TYPES[v.type] || "วาล์วน้ำ" }).addTo(group);
      if (!quiet && !draft) m.bindPopup(popup(id, v));
    });
  }

  // ---------- เพิ่ม/แก้ ----------
  function hint(text, bad) {
    $("valveHint").textContent = text;
    $("valveHint").classList.toggle("is-bad", !!bad);
  }
  function placePin() {
    const at = [draft.data.lat, draft.data.lng];
    if (!draft.pin) {
      draft.pin = L.marker(at, { draggable: true, icon: icon($("valveStatus").value, true), zIndexOffset: 3000 }).addTo(map);
      draft.pin.on("dragend", () => {
        if (!apply(draft.pin.getLatLng())) draft.pin.setLatLng([draft.data.lat, draft.data.lng]);
      });
    } else draft.pin.setLatLng(at).setIcon(icon($("valveStatus").value, true));
  }
  function apply(latlng) {
    const s = snap(latlng);
    if (!s) { hint("ตรงนั้นไม่มีท่อ — คลิกให้ใกล้แนวเส้นท่อ (ซูมเข้าจะวางได้แม่นขึ้น)", true); return false; }
    Object.assign(draft.data, s);
    placePin();
    $("valveSave").disabled = false;
    hint(`เกาะบน${typeLabel(s.pipeType) || "เส้นท่อ"} แล้ว — ลากหมุดเพื่อเลื่อนตามท่อ แล้วกด "บันทึกวาล์ว"`);
    return true;
  }
  const onClick = e => apply(e.latlng);

  function open(id) {
    const why = opts.busy && opts.busy();
    if (why) return window.alert(why);
    if (draft) close();
    const old = id ? valves[id] : null;
    draft = { id: old ? id : "V-" + Date.now().toString(36), isNew: !old, data: old ? { ...old } : {}, pin: null };
    $("valveTitle").textContent = old ? "แก้ไขวาล์วน้ำ" : "เพิ่มวาล์วน้ำ";
    $("valveName").value = old ? old.name || "" : "";
    $("valveType").value = old && TYPES[old.type] ? old.type : "gate";
    $("valveStatus").value = old && STATUS[old.status] ? old.status : "open";
    $("valveNote").value = old ? old.note || "" : "";
    $("valveDelete").hidden = !old;
    $("valveDelete").dataset.confirm = "";
    $("valveDelete").innerHTML = '<i class="fas fa-trash"></i> ลบวาล์ว';
    $("valveSave").disabled = !old;
    $("valveBar").hidden = false;
    $("valveAdd").classList.add("active");
    map.closePopup();
    map.getContainer().style.cursor = "crosshair";
    map.doubleClickZoom.disable();
    map.on("click", onClick);
    hint(old ? "แก้ข้อมูล หรือคลิก/ลากเพื่อย้ายตำแหน่งตามแนวท่อ" : "คลิกใกล้แนวเส้นท่อตรงจุดที่มีวาล์ว — จุดจะดูดเกาะท่อให้เอง");
    if (old) { placePin(); map.setView([old.lat, old.lng], Math.max(map.getZoom(), 17)); }
    changed();
    setTimeout(() => map.invalidateSize(), 50);
  }
  function close() {
    if (!draft) return;
    map.off("click", onClick);
    if (draft.pin) map.removeLayer(draft.pin);
    draft = null;
    $("valveBar").hidden = true;
    $("valveAdd").classList.remove("active");
    map.getContainer().style.cursor = "";
    map.doubleClickZoom.enable();
    changed();
    setTimeout(() => map.invalidateSize(), 50);
  }
  async function save() {
    if (!draft || draft.data.lat == null) return;
    const now = new Date().toISOString(), d = draft.data;
    const value = { lat: d.lat, lng: d.lng, lineId: d.lineId, pipeType: d.pipeType, plant: d.plant,
      type: $("valveType").value, status: $("valveStatus").value, name: $("valveName").value.trim(), note: $("valveNote").value.trim(),
      createdAt: d.createdAt || now, updatedAt: now };
    $("valveSave").disabled = true;
    try { await put(draft.id, value); close(); }
    catch (e) { hint("บันทึกไม่สำเร็จ: " + e.message, true); $("valveSave").disabled = false; }
  }
  async function remove() {
    const btn = $("valveDelete");
    if (btn.dataset.confirm !== "1") {   // กดซ้ำเพื่อยืนยัน (ไม่ใช้ confirm() ที่ทำให้หลุดโหมดเต็มจอ)
      btn.dataset.confirm = "1";
      btn.innerHTML = '<i class="fas fa-trash"></i> กดอีกครั้งเพื่อลบ';
      return;
    }
    try { await put(draft.id, null); close(); }
    catch (e) { hint("ลบไม่สำเร็จ: " + e.message, true); }
  }

  function init(leafletMap, options = {}) {
    if (!$("valveBar")) return;
    map = leafletMap;
    opts = options;
    group = L.layerGroup().addTo(map);
    $("valveType").innerHTML = Object.entries(TYPES).map(([k, v]) => `<option value="${k}">${v}</option>`).join("");
    $("valveStatus").innerHTML = Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("");
    $("valveToggle").addEventListener("click", () => {
      show = !show;
      try { localStorage.setItem(LS_SHOW, show ? "on" : "off"); } catch (e) { /* โหมดส่วนตัว */ }
      render();
    });
    $("valveAdd").addEventListener("click", () => (draft ? close() : open(null)));
    $("valveCancel").addEventListener("click", close);
    $("valveSave").addEventListener("click", save);
    $("valveDelete").addEventListener("click", remove);
    $("valveStatus").addEventListener("change", () => { if (draft && draft.pin) draft.pin.setIcon(icon($("valveStatus").value, true)); });
    // ปุ่มใน popup — ผูกที่กรอบแผนที่ เพราะ Leaflet เขียนเนื้อหา popup ใหม่ได้
    map.getContainer().addEventListener("click", e => {
      const b = e.target.closest("[data-edit-valve]");
      if (b && valves[b.dataset.editValve]) { e.stopPropagation(); open(b.dataset.editValve); }
    }, true);
    render();
    load();
    window.addEventListener("focus", () => { if (!draft) load(); });
  }

  return {
    init, render,
    editing: () => !!draft,
    count: () => Object.keys(valves).length,
    STATUS
  };
})();
