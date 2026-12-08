/**
 * HydroPulse - โรงผลิตน้ำประปาและเลเยอร์เส้นท่อแยกตามโรง
 *
 *   รายชื่อโรงผลิตตั้งที่หน้า ตั้งค่า > ข้อมูลหน่วยงาน (js/org.js, TKTOrg.get().plants) — ไม่ได้ตั้ง = ไม่มีโรงให้เลือก (เส้นท่อเป็น "ยังไม่ระบุโรงผลิต")
 *   เส้นท่อแต่ละเส้นมีฟิลด์ line.plant = รหัสโรง (p1, p2, …) — ไม่ตรงกับโรงใดเลย = "none"
 *
 * ใช้ร่วมกันโดย แอปสำรวจท่อ (เลือกโรงตอนสำรวจ), แถบวาดเส้นท่อบนแผนที่, แผนที่แดชบอร์ด (ปุ่มเลือกดูโรง + สวิตช์เลเยอร์) และแผนผังพิมพ์ PDF
 * สถานะการแสดง (โรงที่ซ่อน / ระบายสีตามอะไร) จำไว้ใน localStorage "tkt.map.plants.v1"
 * สีเส้นค่าเริ่มต้น = สีชนิดท่อ — เก็บในฟิลด์ "color"
 */
window.TKTPlants = (() => {
  // อาร์เรย์ชุดเดียวกันตลอด (แก้ในที่เดิม) เพราะโมดูลอื่นถือ TKTPlants.PLANTS ไว้ — เปลี่ยนรายชื่อโรงในการตั้งค่า = อัปเดตทันที
  const PLANTS = [];
  const norm = id => id;
  const NONE = { id: "none", name: "ยังไม่ระบุโรงผลิต", short: "ไม่ระบุ", color: "#64748b" };
  const ALL = [NONE];
  const LS = "tkt.map.plants.v1", LS_LAST = "tkt.survey.plant.v1";
  const listeners = [];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  syncFromOrg();   // ต้องมีรายชื่อโรงก่อนอ่านค่าที่จำไว้ (กรองรหัสโรงที่ไม่มีแล้วทิ้ง)
  let st = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(LS));
      return { hidden: Array.isArray(v && v.hidden) ? [...new Set(v.hidden.map(norm))].filter(id => ALL.some(p => p.id === id)) : [], colorBy: v && v.color === "plant" ? "plant" : "type" };
    } catch (e) { return { hidden: [], colorBy: "type" }; }
  })();
  const persist = () => { try { localStorage.setItem(LS, JSON.stringify({ hidden: st.hidden, color: st.colorBy })); } catch (e) { /* โหมดส่วนตัว */ } };
  const changed = () => { persist(); listeners.forEach(cb => cb()); };
  function syncFromOrg() {
    const list = (window.TKTOrg ? window.TKTOrg.get().plants : []).map(p => ({ id: p.id, name: p.name, short: p.short || p.name, color: p.color }));
    PLANTS.splice(0, PLANTS.length, ...list);
    ALL.splice(0, ALL.length, ...PLANTS, NONE);
  }
  if (window.TKTOrg) window.TKTOrg.onChange(() => { syncFromOrg(); changed(); });

  const get = id => ALL.find(p => p.id === id) || NONE;
  const idOf = line => (line && PLANTS.some(p => p.id === norm(line.plant)) ? norm(line.plant) : "none");
  const isHidden = id => st.hidden.includes(id);

  /** โหมดปัจจุบัน: "all" = แสดงทุกโรง · รหัสโรง = ดูโรงเดียว · "custom" = เลือกหลายโรงจากสวิตช์ */
  function mode() {
    const shown = ALL.filter(p => !isHidden(p.id));
    if (!st.hidden.length) return "all";
    return shown.length === 1 ? shown[0].id : "custom";
  }

  /** ความยาวและจำนวนเส้นของแต่ละโรง (lenFn(line) → เมตร) */
  function stats(lines, lenFn) {
    const out = {};
    ALL.forEach(p => { out[p.id] = { count: 0, length: 0 }; });
    lines.forEach(l => { const s = out[idOf(l)]; s.count++; s.length += lenFn ? lenFn(l) : 0; });
    return out;
  }

  return {
    PLANTS, NONE, all: () => ALL, get, idOf, isHidden, mode,
    nameOf: line => get(idOf(line)).name,
    visible: line => !isHidden(idOf(line)),
    visibleLines: lines => lines.filter(l => !isHidden(idOf(l))),
    colorBy: () => st.colorBy,
    /** สีของเส้น: ตามโรงผลิต หรือสีชนิดท่อเดิม */
    color: (line, typeColor) => (st.colorBy === "plant" ? get(idOf(line)).color : typeColor),
    setColorBy: m => { st.colorBy = m === "plant" ? "plant" : "type"; changed(); },
    toggle: id => { const i = st.hidden.indexOf(id); if (i >= 0) st.hidden.splice(i, 1); else st.hidden.push(id); changed(); },
    solo: id => { st.hidden = ALL.filter(p => p.id !== id).map(p => p.id); changed(); },
    showAll: () => { st.hidden = []; changed(); },
    stats,
    /** <option> ของรายการโรง (placeholder "— เลือกโรงผลิต —" ถ้ายังไม่เลือก) */
    optionsHtml: selected => (selected = norm(selected), `<option value="">— เลือกโรงผลิต —</option>` + PLANTS.map(p => `<option value="${p.id}" ${p.id === selected ? "selected" : ""}>${esc(p.name)}</option>`).join("")),
    lastChosen: () => { try { const v = norm(localStorage.getItem(LS_LAST)); return PLANTS.some(p => p.id === v) ? v : ""; } catch (e) { return ""; } },
    setLastChosen: id => { try { localStorage.setItem(LS_LAST, id || ""); } catch (e) { /* ไม่สำคัญ */ } },
    /** ป้ายเล็กสีของโรง (ใช้ในรายการเส้น) */
    tagHtml: line => { const p = get(idOf(line)); return `<span class="plant-tag" style="--c:${p.color}">${esc(p.short)}</span>`; },
    onChange: cb => listeners.push(cb)
  };
})();
