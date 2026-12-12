/**
 * TKT Water Smart System - โรงผลิตน้ำประปา 5 โรง และเลเยอร์เส้นท่อแยกตามโรง
 *
 *   โรงผลิต 1 นาตาล · 2 นาตาล · 3 นาตาล · 4 ท่าเมือง · 5 นาตาล (ผู้ใช้กำหนด 2026-11-12)
 *   เส้นท่อแต่ละเส้นมีฟิลด์ line.plant = รหัสโรง ("nt1" "nt2" "nt3" "tm"=โรง 4 ท่าเมือง "nt5") — เส้นเก่าที่ยังไม่ระบุ = "none" (แสดงเป็น "ยังไม่ระบุโรงผลิต")
 *
 * ใช้ร่วมกันโดย แอปสำรวจท่อ (เลือกโรงตอนสำรวจ), แถบวาดเส้นท่อบนแผนที่, แผนที่แดชบอร์ด (ปุ่มเลือกดูโรง + สวิตช์เลเยอร์) และแผนผังพิมพ์ PDF
 * สถานะการแสดง (โรงที่ซ่อน / ระบายสีตามอะไร) จำไว้ใน localStorage "tkt.map.plants.v1"
 * สีเส้นค่าเริ่มต้น = สีชนิดท่อ (ผู้ใช้สั่ง 2026-11-10) — เก็บในฟิลด์ "color" ไม่ใช้ "colorBy" เดิม
 * เพราะเวอร์ชันก่อนจำค่า "plant" ไว้ในเบราว์เซอร์ทุกเครื่องที่เคยเปิด (ค่าเริ่มต้นเดิม) ไม่งั้นจะยังเห็นสีเดียว
 */
window.TKTPlants = (() => {
  const PLANTS = [
    { id: "nt1", name: "โรงผลิต 1 นาตาล", short: "1 นาตาล", color: "#0ea5e9" },
    { id: "nt2", name: "โรงผลิต 2 นาตาล", short: "2 นาตาล", color: "#22c55e" },
    { id: "nt3", name: "โรงผลิต 3 นาตาล", short: "3 นาตาล", color: "#f59e0b" },
    { id: "tm", name: "โรงผลิต 4 ท่าเมือง", short: "4 ท่าเมือง", color: "#ef4444" },
    { id: "nt5", name: "โรงผลิต 5 นาตาล", short: "5 นาตาล", color: "#a855f7" }
  ];
  // รหัสในรุ่นก่อนหน้า (นาตาล 4 สีม่วง) → โรง 5 นาตาล · ข้อมูลเส้นท่อ/ค่าที่จำไว้ในเบราว์เซอร์ที่ใช้รหัสเก่าจึงยังแสดงถูกโรง
  const LEGACY = { nt4: "nt5" };
  const norm = id => LEGACY[id] || id;
  const NONE = { id: "none", name: "ยังไม่ระบุโรงผลิต", short: "ไม่ระบุ", color: "#64748b" };
  const ALL = [...PLANTS, NONE];
  const LS = "tkt.map.plants.v1", LS_LAST = "tkt.survey.plant.v1";
  const listeners = [];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let st = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(LS));
      return { hidden: Array.isArray(v && v.hidden) ? [...new Set(v.hidden.map(norm))].filter(id => ALL.some(p => p.id === id)) : [], colorBy: v && v.color === "plant" ? "plant" : "type" };
    } catch (e) { return { hidden: [], colorBy: "type" }; }
  })();
  const persist = () => { try { localStorage.setItem(LS, JSON.stringify({ hidden: st.hidden, color: st.colorBy })); } catch (e) { /* โหมดส่วนตัว */ } };
  const changed = () => { persist(); listeners.forEach(cb => cb()); };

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
