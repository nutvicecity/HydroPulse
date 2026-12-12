/**
 * TKT Water Smart System - หมู่บ้านในเขตให้บริการ (ตัวช่วยกลาง ใช้ร่วมทุกหน้า)
 *
 * เทศบาลดูแล 13 หมู่บ้าน: ท่าคันโท 9 (ม.1–9) + นาตาล 4 (ม.1, 2, 3, 12) — เลขหมู่เดี่ยว ๆ ซ้ำกันข้ามตำบล (ม.1/2/3) จึงห้ามใช้เลขหมู่อย่างเดียวแยกหมู่บ้าน
 * รหัสหมู่บ้าน (villageKey) = รหัสตำบล + เลขหมู่ ตรงกับส่วนหน้าของเลขสมาชิก: TM1 = ท่าคันโท ม.1 · NM12 = นาตาล ม.12
 * ผู้ใช้น้ำแต่ละรายมี c.tambon + c.villageKey จากตัวนำเข้า (tools/import-customers.mjs) — ข้อมูลเก่าที่ไม่มี = ใช้เลขหมู่เดี่ยว ๆ ตามเดิม
 *
 *   keyOf(c)      รหัสหมู่บ้านของผู้ใช้น้ำ (ใช้กรอง/จัดกลุ่ม)      label(key)   "ม.2 นาตาล"
 *   labelOf(c)    ป้ายของผู้ใช้น้ำรายนั้น                          keys(items)  รหัสที่มีจริง เรียง ท่าคันโท → นาตาล ตามเลขหมู่
 *   sortKeys(a,b) ตัวเทียบเรียงรหัส                                 optionsHtml(items, esc) <option> สำหรับตัวเลือกหมู่บ้าน
 */
window.TKTVillages = (() => {
  const TAMBON = { TM: "ท่าคันโท", NM: "นาตาล" };
  const ORDER = { TM: 0, NM: 1 };
  const parse = key => {
    const m = /^([A-Z]{2})(\d+)$/.exec(String(key || ""));
    if (m) return { code: m[1], tambon: TAMBON[m[1]] || "", no: Number(m[2]) };
    const n = Number(key);
    return { code: "", tambon: "", no: Number.isFinite(n) ? n : 0 };
  };
  const keyOf = c => (c && (c.villageKey || (c.villageNo ? String(c.villageNo) : ""))) || "";
  const label = key => {
    if (!key) return "ไม่ระบุ";
    const p = parse(key);
    return p.tambon ? "ม." + p.no + " " + p.tambon : "ม." + p.no;
  };
  const sortKeys = (a, b) => {
    const x = parse(a), y = parse(b);
    return (ORDER[x.code] ?? 9) - (ORDER[y.code] ?? 9) || x.no - y.no;
  };
  const keys = items => [...new Set(items.map(keyOf).filter(Boolean))].sort(sortKeys);
  const optionsHtml = (items, esc = s => s) => keys(items).map(k => '<option value="' + esc(k) + '">' + esc(label(k)) + "</option>").join("");
  return { keyOf, label, labelOf: c => label(keyOf(c)), sortKeys, keys, optionsHtml, parse };
})();
