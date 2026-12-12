/**
 * TKT Water Smart System - วาดเส้นท่อบนแผนที่ GIS (Admin Dashboard → ปุ่ม "วาดเส้นท่อ")
 * คลิกแผนที่ = ปักจุด · ลากจุด = ย้าย · ลากจุดเล็กกลางช่วง = แทรกจุด · คลิกขวาที่จุด = ลบ · คลิกเส้นช่วง = เปลี่ยนชนิดท่อ
 *
 * ใช้โครงสร้างข้อมูลและที่เก็บเดียวกับแอปสำรวจท่อ (TKTPipeSurvey) — จุดที่ปัก/ย้ายด้วยมือมี acc = null (ไม่ได้มาจาก GPS)
 * แก้เส้นเดิม (รวมเส้นที่สำรวจด้วย GPS) ได้จากปุ่ม "แก้ไขเส้นนี้" ใน popup ของเส้นท่อ
 */

window.TKTPipeDraw = (() => {
  const SNAP_PX = 12;   // ปักใกล้จุดของเส้นอื่นในระยะนี้ (พิกเซลบนจอ) → ดูดไปที่จุดนั้นเพื่อให้ท่อต่อกันจริง

  const $ = id => document.getElementById(id);
  const types = () => TKTData.gisNetwork.pipeTypes;
  const typeById = id => types().find(t => t.id === id) || types()[0];
  const fmtLen = m => (m >= 1000 ? `${(m / 1000).toFixed(2)} กม.` : `${Math.round(m)} ม.`);
  const dist = (a, b) => L.latLng(a.lat, a.lng).distanceTo([b.lat, b.lng]);

  let map, segLayer, midLayer, ptLayer;
  let draft = null;      // เส้นที่กำลังวาด/แก้ (โครงสร้างเดียวกับ TKTPipeSurvey)
  let editing = false;   // true = แก้เส้นที่บันทึกแล้ว
  let selectedType = types()[0].id;
  let onChange = () => {};

  function init(leafletMap, opts = {}) {
    map = leafletMap;
    onChange = opts.onChange || onChange;
    segLayer = L.layerGroup().addTo(map);
    midLayer = L.layerGroup().addTo(map);
    ptLayer = L.layerGroup().addTo(map);

    $("drawTypes").innerHTML = types().map(t => `
      <button type="button" class="pipe-type-chip" role="radio" data-type="${t.id}" aria-checked="false">
        <span class="pipe-type-swatch" style="background:${t.color}"></span>${t.label}
      </button>`).join("");
    $("drawTypes").addEventListener("click", e => {
      const chip = e.target.closest("[data-type]");
      if (chip) selectType(chip.dataset.type);
    });
    selectType(selectedType);

    $("drawToggle").addEventListener("click", () => open(null));
    $("drawUndo").addEventListener("click", () => { if (draft?.points.length) removePoint(draft.points.length - 1); });
    $("drawCancel").addEventListener("click", cancel);
    $("drawDelete").addEventListener("click", deleteLine);
    $("drawSave").addEventListener("click", save);

    map.on("click", e => { if (draft) addPoint(snap(e.latlng)); });
    // ปุ่ม "แก้ไขเส้นนี้" อยู่ใน popup ของเส้นท่อ (popup อยู่ใน container ของแผนที่)
    map.getContainer().addEventListener("click", e => {
      const btn = e.target.closest("[data-edit-line]");
      if (!btn) return;
      const line = TKTPipeSurvey.getLines().find(l => l.id === btn.dataset.editLine);
      if (line) open(line);
    });
  }

  // ---------------------------------------------------------------------------
  // เปิด/ปิดโหมดวาด
  // ---------------------------------------------------------------------------
  function open(line) {
    if (window.TKTAreas && TKTAreas.drawing()) { alert("ปิดโหมดวาดพื้นที่หมู่บ้านก่อน แล้วค่อยวาดเส้นท่อ"); return; }
    if (window.TKTValves && TKTValves.editing()) { alert("ปิดแถบวาล์วน้ำก่อน แล้วค่อยวาดเส้นท่อ"); return; }
    editing = !!line;
    draft = line
      ? JSON.parse(JSON.stringify(line))
      : { id: "SV-" + Date.now().toString(36), from: "", to: "", plant: TKTPlants.lastChosen(), createdAt: new Date().toISOString(), points: [], segments: [], source: "map_draw" };
    $("drawPlant").innerHTML = TKTPlants.optionsHtml(draft.plant || "");
    $("drawFrom").value = draft.from;
    $("drawTo").value = draft.to;
    $("drawTitle").textContent = editing ? "แก้ไขเส้นท่อ" : "วาดเส้นท่อใหม่";
    $("drawDelete").hidden = !editing;
    setOpen(true);
    if (editing) map.fitBounds(L.latLngBounds(draft.points.map(p => [p.lat, p.lng])), { padding: [40, 40], maxZoom: 18 });
    if (draft.segments.length) selectType(draft.segments[draft.segments.length - 1]);
    redraw();
    onChange();
  }

  function close() {
    draft = null;
    editing = false;
    resetConfirm($("drawCancel"));
    resetConfirm($("drawDelete"));
    setOpen(false);
    redraw();
    onChange();
  }

  function setOpen(on) {
    $("drawBar").hidden = !on;
    $("drawToggle").hidden = on;
    map.getContainer().classList.toggle("is-drawing", on);
    map.getContainer().closest(".map-card-wrapper").classList.toggle("is-drawing", on);
    if (on) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();
    map.closePopup();
    setTimeout(() => map.invalidateSize(), 0);
  }

  // กดครั้งแรกเปลี่ยนข้อความให้ยืนยัน กดซ้ำภายใน 3 วินาทีจึงทำจริง (แบบเดียวกับแอปสำรวจท่อ)
  function confirmed(btn, confirmLabel) {
    if (btn.dataset.confirm === "1") return true;
    btn.dataset.label = btn.innerHTML;
    btn.dataset.confirm = "1";
    btn.innerHTML = confirmLabel;
    setTimeout(() => resetConfirm(btn), 3000);
    return false;
  }
  function resetConfirm(btn) {
    if (btn.dataset.confirm !== "1") return;
    btn.dataset.confirm = "";
    btn.innerHTML = btn.dataset.label;
  }

  function cancel() {
    if (draft.points.length && !confirmed($("drawCancel"), '<i class="fas fa-times"></i> กดอีกครั้งเพื่อทิ้งการแก้ไข')) return;
    close();
  }

  function deleteLine() {
    if (!confirmed($("drawDelete"), '<i class="fas fa-trash"></i> กดอีกครั้งเพื่อลบเส้นนี้')) return;
    const id = draft.id;
    close();
    TKTPipeSurvey.deleteLine(id);
  }

  // แจ้งเตือนในแถบวาดเส้น (ไม่ใช้ alert() — กล่องของเบราว์เซอร์ทำให้หลุดจากโหมดเต็มจอ)
  let warnTimer;
  function warn(text, field) {
    let box = $("drawWarn");
    if (!box) {
      box = document.createElement("div");
      box.id = "drawWarn";
      box.className = "draw-warn";
      box.setAttribute("role", "alert");
      $("drawBar").appendChild(box);
    }
    box.innerHTML = `<i class="fas fa-triangle-exclamation" aria-hidden="true"></i> `;
    box.appendChild(document.createTextNode(text));
    box.hidden = false;
    document.querySelectorAll(".draw-invalid").forEach(el => el.classList.remove("draw-invalid"));
    if (field) {
      field.classList.add("draw-invalid");
      field.focus();
      field.addEventListener(field.tagName === "SELECT" ? "change" : "input", () => { field.classList.remove("draw-invalid"); box.hidden = true; }, { once: true });
    }
    clearTimeout(warnTimer);
    warnTimer = setTimeout(() => { box.hidden = true; }, 6000);
  }

  function save() {
    draft.from = $("drawFrom").value.trim();
    draft.to = $("drawTo").value.trim();
    draft.plant = $("drawPlant").value;
    if (!draft.plant) { warn("เลือกโรงผลิตของท่อเส้นนี้ก่อนบันทึก", $("drawPlant")); return; }
    TKTPlants.setLastChosen(draft.plant);
    if (!draft.from || !draft.to) {
      warn("กรอก \"จาก\" และ \"ถึง\" ก่อนบันทึกเส้น", draft.from ? $("drawTo") : $("drawFrom"));
      return;
    }
    if (draft.points.length < 2) { warn("ต้องปักอย่างน้อย 2 จุดจึงจะเป็นเส้นท่อ"); return; }
    if ($("drawWarn")) $("drawWarn").hidden = true;
    const line = draft;
    if (editing) line.editedAt = new Date().toISOString();
    close();
    TKTPipeSurvey.saveLine(line);
  }

  // ---------------------------------------------------------------------------
  // แก้จุด/ช่วง
  // ---------------------------------------------------------------------------
  function selectType(id) {
    selectedType = id;
    document.querySelectorAll("#drawTypes [data-type]").forEach(c => c.setAttribute("aria-checked", String(c.dataset.type === id)));
  }

  function snap(latlng) {
    const p = map.latLngToContainerPoint(latlng);
    let best = null, bestPx = SNAP_PX;
    TKTPipeSurvey.getLines().forEach(l => {
      if (l.id === draft.id) return;
      l.points.forEach(q => {
        const px = p.distanceTo(map.latLngToContainerPoint([q.lat, q.lng]));
        if (px < bestPx) { bestPx = px; best = q; }
      });
    });
    return best ? L.latLng(best.lat, best.lng) : latlng;
  }

  function setPoint(i, latlng) {
    const p = draft.points[i];
    p.lat = +latlng.lat.toFixed(7);
    p.lng = +latlng.lng.toFixed(7);
    p.acc = null;   // ย้ายด้วยมือแล้ว ค่าความแม่นยำ GPS เดิมไม่มีความหมาย
  }

  function addPoint(latlng) {
    if (draft.points.length) draft.segments.push(selectedType);
    draft.points.push({ lat: 0, lng: 0, acc: null, at: new Date().toISOString(), label: "" });
    setPoint(draft.points.length - 1, latlng);
    redraw();
  }

  function insertPoint(segIdx, latlng) {
    draft.points.splice(segIdx + 1, 0, { lat: 0, lng: 0, acc: null, at: new Date().toISOString(), label: "" });
    draft.segments.splice(segIdx, 0, draft.segments[segIdx]);   // ช่วงที่ถูกแบ่งได้ชนิดท่อเดิมทั้งสองฝั่ง
    setPoint(segIdx + 1, latlng);
  }

  function removePoint(i) {
    draft.points.splice(i, 1);
    // ลบจุดกลาง → ช่วงซ้ายยืดไปจุดถัดไป; ลบจุดปลาย → ช่วงสุดท้ายหายไป
    if (draft.segments.length) draft.segments.splice(i === draft.points.length ? i - 1 : i, 1);
    redraw();
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  function drawSegments() {
    segLayer.clearLayers();
    draft.segments.forEach((typeId, i) => {
      const t = typeById(typeId);
      const a = draft.points[i], b = draft.points[i + 1];
      L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: t.color, weight: t.weight + 3, opacity: 0.95 })
        .addTo(segLayer)
        .bindTooltip(`ช่วง ${i + 1}–${i + 2}: ${t.label} · ${fmtLen(dist(a, b))}`, { sticky: true, className: "survey-tip" })
        .on("click", e => {
          L.DomEvent.stopPropagation(e);
          draft.segments[i] = selectedType;
          redraw();
        });
    });
    const total = draft.points.slice(1).reduce((m, p, i) => m + dist(draft.points[i], p), 0);
    $("drawStat").textContent = `${draft.points.length} จุด · ${fmtLen(total)}`;
  }

  function redraw() {
    segLayer.clearLayers();
    midLayer.clearLayers();
    ptLayer.clearLayers();
    if (!draft) return;
    drawSegments();

    draft.segments.forEach((_, i) => {
      const a = draft.points[i], b = draft.points[i + 1];
      L.marker([(a.lat + b.lat) / 2, (a.lng + b.lng) / 2], {
        draggable: true, title: "ลากเพื่อแทรกจุด", zIndexOffset: 1000,
        icon: L.divIcon({ className: "draw-mid", iconSize: [12, 12] })
      }).addTo(midLayer)
        .on("dragstart", e => insertPoint(i, e.target.getLatLng()))
        .on("drag", e => { setPoint(i + 1, e.target.getLatLng()); drawSegments(); })
        .on("dragend", e => { setPoint(i + 1, snap(e.target.getLatLng())); redraw(); });
    });

    draft.points.forEach((p, i) => {
      L.marker([p.lat, p.lng], {
        draggable: true, title: `จุด ${i + 1}${p.label ? " · " + p.label : ""} — ลากเพื่อย้าย, คลิกขวาเพื่อลบ`, zIndexOffset: 2000,   // อยู่เหนือหมุดโรงประปา/มิเตอร์
        icon: L.divIcon({ className: "draw-vertex", html: `<span>${i + 1}</span>`, iconSize: [24, 24] })
      }).addTo(ptLayer)
        .on("drag", e => { setPoint(i, e.target.getLatLng()); drawSegments(); })
        .on("dragend", e => { setPoint(i, snap(e.target.getLatLng())); redraw(); })
        .on("contextmenu", e => { L.DomEvent.preventDefault(e.originalEvent); removePoint(i); });
    });
  }

  return {
    init,
    current: () => draft
  };
})();
