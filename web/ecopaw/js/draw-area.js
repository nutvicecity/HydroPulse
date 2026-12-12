/**
 * EcoPaw — DrawArea: สร้าง/แก้ขอบเขตหมู่บ้านด้วยตัวเองบนแผนที่ (แดชบอร์ด PC → แผนที่ → "สร้างพื้นที่หมู่บ้าน")
 * เหตุผล: ขอบเขตหมู่บ้านจริงไม่เป็นสี่เหลี่ยม → ให้เจ้าหน้าที่วาดเอง แล้วเก็บใน Store (village.poly)
 *   - เลือกหมู่บ้าน (13 แห่ง) → คลิกแผนที่ปักมุมไปรอบพื้นที่ → ลากมุมเพื่อปรับ → คลิกขวา/ดับเบิลคลิกที่มุมเพื่อลบ
 *   - คลิกที่ "จุดกลางเส้น" (วงเล็ก) เพื่อแทรกมุม · ปุ่ม "ถอยหนึ่งจุด" / "ล้างทั้งหมด" / "ลบขอบเขตหมู่นี้"
 *   - บันทึกได้เมื่อมี ≥ 3 มุม และเส้นขอบไม่ตัดกันเอง
 * start(map, host, { villageId, onDone(saved), onPick(villageId) }) → คืนฟังก์ชันหยุด
 */
window.DrawArea = (() => {
  const { esc, vName, toast, ask } = UI;
  const COLOR = "#C9A227";

  /** เส้นตรง (p1→p2) ตัดกับ (p3→p4) หรือไม่ — ใช้ตรวจเส้นขอบที่ตัดกันเอง (พิกัดเป็นองศา ใช้เป็นระนาบได้ในพื้นที่เล็ก) */
  function crosses(p1, p2, p3, p4) {
    const d = (a, b, c) => (c[1] - a[1]) * (b[0] - a[0]) - (b[1] - a[1]) * (c[0] - a[0]);
    const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  }
  function selfIntersects(pts) {
    const n = pts.length; if (n < 4) return false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;   // เส้นติดกันใช้จุดร่วมกัน ข้าม
      if (crosses(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
    return false;
  }
  /** พื้นที่ (ตร.กม.) ของรูปหลายเหลี่ยม — ประมาณบนระนาบท้องถิ่น */
  function areaKm2(pts) {
    if (pts.length < 3) return 0;
    const lat0 = pts.reduce((s, p) => s + p[0], 0) / pts.length, kx = 111.32 * Math.cos(lat0 * Math.PI / 180), ky = 110.57;
    let a = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; a += (p[1] * kx) * (q[0] * ky) - (q[1] * kx) * (p[0] * ky); });
    return Math.abs(a) / 2;
  }

  function start(map, host, opts = {}) {
    let vid = opts.villageId || null, pts = [], dirty = false, stopped = false;
    const bar = document.createElement("div");
    bar.className = "pickbar drawbar"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", "สร้างพื้นที่หมู่บ้าน");
    host.innerHTML = ""; host.appendChild(bar);

    const line = L.polyline([], { color: COLOR, weight: 3, dashArray: "6 5", interactive: false }).addTo(map);
    const fill = L.polygon([], { color: COLOR, weight: 2, fillColor: COLOR, fillOpacity: 0.15, interactive: false }).addTo(map);
    const vgroup = L.layerGroup().addTo(map);
    map.getContainer().style.cursor = "crosshair";
    map.doubleClickZoom.disable();

    const dot = () => L.divIcon({ className: "drawpt", html: "<i></i>", iconSize: [18, 18], iconAnchor: [9, 9] });
    const mid = () => L.divIcon({ className: "drawpt mid", html: "<i></i>", iconSize: [14, 14], iconAnchor: [7, 7] });

    function paintShape() {
      line.setLatLngs(pts.length < 3 ? pts : []);
      fill.setLatLngs(pts.length >= 3 ? pts : []);
      if (pts.length >= 3) fill.setStyle({ color: selfIntersects(pts) ? "#C0392B" : COLOR, fillColor: selfIntersects(pts) ? "#C0392B" : COLOR });
    }
    function paintHandles() {
      vgroup.clearLayers();
      pts.forEach((p, i) => {
        const m = L.marker(p, { draggable: true, icon: dot(), zIndexOffset: 1000 }).addTo(vgroup);
        m.on("drag", () => { const q = m.getLatLng(); pts[i] = [q.lat, q.lng]; dirty = true; paintShape(); status(); });
        m.on("dragend", () => { paintHandles(); });
        m.on("contextmenu", ev => { L.DomEvent.stop(ev); pts.splice(i, 1); dirty = true; refresh(); });
        m.on("dblclick", ev => { L.DomEvent.stop(ev); pts.splice(i, 1); dirty = true; refresh(); });
        m.on("click", ev => L.DomEvent.stopPropagation(ev));
      });
      if (pts.length >= 3) pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length], c = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const m = L.marker(c, { icon: mid(), zIndexOffset: 500 }).addTo(vgroup);
        m.on("click", ev => { L.DomEvent.stopPropagation(ev); pts.splice(i + 1, 0, c); dirty = true; refresh(); });
      });
    }
    const refresh = () => { paintShape(); paintHandles(); status(); };

    function render() {
      const vs = Store.db.villages;
      bar.innerHTML = `<div class="who"><b>สร้างพื้นที่หมู่บ้าน</b> — วาดขอบเขตตามจริงของแต่ละหมู่บ้าน</div>
        <label class="dr-sel">หมู่บ้านที่จะวาด<select class="dr-v"><option value="">— เลือกหมู่บ้าน —</option>${vs.map(v => `<option value="${v.id}"${v.id === vid ? " selected" : ""}>${esc(vName(v))}${v.poly ? " ✓ มีขอบเขตแล้ว" : ""}</option>`).join("")}</select></label>
        <div class="hint dr-hint" role="status"></div>
        <div class="row"><button class="btn line sm dr-undo" type="button">ถอยหนึ่งจุด</button><button class="btn line sm dr-clear" type="button">ล้างที่วาด</button><button class="btn line sm dr-del" type="button" style="color:var(--hot);border-color:var(--hot)">ลบขอบเขตหมู่นี้</button></div>
        <div class="row"><button class="btn green dr-save" type="button" disabled>บันทึกขอบเขต</button><button class="btn line dr-cancel" type="button">ปิด</button></div>`;
      bar.querySelector(".dr-v").onchange = e => pickVillage(e.target.value);
      bar.querySelector(".dr-undo").onclick = () => { pts.pop(); dirty = true; refresh(); };
      bar.querySelector(".dr-clear").onclick = () => { pts = []; dirty = true; refresh(); };
      bar.querySelector(".dr-del").onclick = removeBoundary;
      bar.querySelector(".dr-save").onclick = save;
      bar.querySelector(".dr-cancel").onclick = async () => {
        if (dirty && !(await ask("ยังไม่ได้บันทึกขอบเขตที่วาด — ปิดโดยไม่บันทึก?", "ปิดโดยไม่บันทึก"))) return;
        stop(); opts.onDone && opts.onDone(false);
      };
      status();
    }
    function status() {
      const hint = bar.querySelector(".dr-hint"), save = bar.querySelector(".dr-save"), del = bar.querySelector(".dr-del"), undo = bar.querySelector(".dr-undo"), clear = bar.querySelector(".dr-clear");
      if (!hint) return;
      const v = vid && Store.village(vid), bad = pts.length >= 3 && selfIntersects(pts);
      del.hidden = !(v && v.poly);
      undo.disabled = clear.disabled = !pts.length;
      if (!vid) hint.textContent = "เลือกหมู่บ้านก่อน แล้วคลิกบนแผนที่เพื่อปักมุมไปรอบพื้นที่หมู่บ้าน";
      else if (pts.length < 3) hint.textContent = `ปักแล้ว ${pts.length} จุด — ต้องมีอย่างน้อย 3 จุด คลิกบนแผนที่เพื่อปักเพิ่ม`;
      else if (bad) hint.textContent = "เส้นขอบตัดกันเอง (สีแดง) — ลากมุมให้เส้นไม่ไขว้กันก่อนบันทึก";
      else hint.textContent = `${pts.length} มุม · ประมาณ ${areaKm2(pts).toFixed(2)} ตร.กม. — ลากมุมเพื่อปรับ · คลิกจุดกลางเส้นเพื่อแทรกมุม · คลิกขวาที่มุมเพื่อลบ`;
      save.disabled = !vid || pts.length < 3 || bad || !dirty;
    }

    async function pickVillage(id) {
      if (dirty && !(await ask("ยังไม่ได้บันทึกขอบเขตที่วาด — เปลี่ยนหมู่บ้านโดยไม่บันทึก?", "เปลี่ยนหมู่บ้าน"))) { bar.querySelector(".dr-v").value = vid || ""; return; }
      vid = id || null; dirty = false;
      const v = vid && Store.village(vid);
      pts = v && v.poly ? v.poly.map(p => [p[0], p[1]]) : [];
      opts.onPick && opts.onPick(vid);                    // ให้หน้าแดชบอร์ดวาดชั้นหมู่บ้านใหม่ (ไม่วาดหมู่ที่กำลังแก้ซ้อน)
      refresh();
      if (pts.length) map.fitBounds(L.polygon(pts).getBounds(), { padding: [60, 60], maxZoom: 17 });
    }
    async function removeBoundary() {
      const v = Store.village(vid); if (!v || !v.poly) return;
      if (!(await ask(`ลบขอบเขตของ ${vName(v)}? (จุดคอกและข้อมูลวัคซีนไม่ถูกลบ)`, "ลบขอบเขต"))) return;
      Store.setBoundary(vid, null); pts = []; dirty = false;
      toast(`ลบขอบเขต ${vName(v)} แล้ว`); opts.onPick && opts.onPick(vid); render(); refresh();
    }
    async function save() {
      const v = Store.village(vid);
      if (!v || pts.length < 3 || selfIntersects(pts)) return;
      if (v.poly && !(await ask(`${vName(v)} มีขอบเขตอยู่แล้ว — บันทึกทับ?`, "บันทึกทับ"))) return;
      if (!Store.setBoundary(vid, pts)) return toast("บันทึกขอบเขตไม่สำเร็จ");
      dirty = false; toast(`บันทึกขอบเขต ${vName(v)} แล้ว · เก็บในเครื่อง รอส่ง`);
      opts.onPick && opts.onPick(vid); render(); refresh();
    }
    const onClick = e => {
      if (!vid) { toast("เลือกหมู่บ้านก่อน"); return; }
      pts.push([e.latlng.lat, e.latlng.lng]); dirty = true; refresh();
    };
    map.on("click", onClick);

    function stop() {
      if (stopped) return; stopped = true;
      map.off("click", onClick);
      [line, fill, vgroup].forEach(l => map.hasLayer(l) && map.removeLayer(l));
      map.getContainer().style.cursor = ""; map.doubleClickZoom.enable(); bar.remove();
    }
    render(); if (vid) pickVillage(vid); else refresh();
    return stop;
  }
  return { start, selfIntersects, areaKm2 };
})();
