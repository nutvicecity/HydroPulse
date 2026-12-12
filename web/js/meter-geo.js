/**
 * TKT Water Smart System - พิกัดมิเตอร์ของผู้ใช้น้ำ (เจ้าหน้าที่เปิดสวิตช์ "บันทึกพิกัด" ตอนจดมิเตอร์ → ปักจุดบนแผนที่ประปา)
 *
 *   1 รายการ = 1 ผู้ใช้น้ำ → { memberCode, memberName, meterNo, houseNo, villageNo, lat, lng, acc (ความคลาดเคลื่อน ม.), by, at, updatedAt, prev?: {lat,lng,at,by} }
 *   save(member, fix)   เก็บลงเครื่องทันที (ออฟไลน์ได้) แล้วส่งขึ้นเซิร์ฟเวอร์เบื้องหลัง · ทับของเดิม = เก็บพิกัดเดิมไว้ใน prev (ย้อนดูได้)
 *   get(code) / has(code) / all() / distanceM(a, b) / pendingCount() / sync() / onChange(cb)
 *
 * ที่เก็บ: localStorage "tkt.metergeo.v1" + เซิร์ฟเวอร์ /api/doc/meter-geo → data/meter-geo.json (admin/staff เขียนได้ · ตรวจรูปแบบพิกัดที่เซิร์ฟเวอร์)
 * รวมข้อมูลของหลายเครื่องด้วย updatedAt ที่ใหม่กว่า (เหมือน js/readings.js)
 */
window.TKTMeterGeo = (() => {
  const LS = "tkt.metergeo.v1";
  const api = () => (window.TKTConfig ? window.TKTConfig.base() : "") + "/api/doc/meter-geo";
  const listeners = [];
  let db = load();   // { records: { code: rec }, pending: [code] }

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(LS));
      if (v && v.records) return { records: v.records, pending: Array.isArray(v.pending) ? v.pending : [] };
    } catch (e) { /* ค่าว่าง */ }
    return { records: {}, pending: [] };
  }
  const persist = () => { try { localStorage.setItem(LS, JSON.stringify(db)); } catch (e) { /* โควตาเต็ม/โหมดส่วนตัว */ } };
  const changed = () => listeners.forEach(cb => cb());
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const who = () => (window.TKTAuth && window.TKTAuth.getUser() ? window.TKTAuth.getUser().username : null);

  function merge(a, b) {
    const out = { ...a };
    Object.entries(b || {}).forEach(([k, v]) => { if (!out[k] || (v.updatedAt || "") > (out[k].updatedAt || "")) out[k] = v; });
    return out;
  }

  // ซิงก์ทีละรอบ: เรียกซ้อนระหว่างรอบก่อนยังไม่จบ = รวมเป็นอีกรอบหลังรอบนี้
  let inflight = null, again = false;
  function sync() {
    if (inflight) { again = true; return inflight; }
    inflight = doSync().finally(() => { inflight = null; if (again) { again = false; sync(); } });
    return inflight;
  }
  async function doSync() {
    try {
      const res = await fetch(api(), { cache: "no-store" });
      const out = await res.json();
      if (!out.ok) throw new Error(out.error);
      const server = (out.data && out.data.records) || {};
      const merged = merge(server, db.records);
      const toPush = Object.keys(merged).filter(k => !same(merged[k], server[k])).length;
      if (toPush) {
        const put = await fetch(api(), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: { records: merged } }) });
        const r2 = await put.json().catch(() => ({ ok: false }));
        if (!r2.ok) throw new Error(r2.error || "save failed");
      }
      const pulled = Object.keys(merged).filter(k => !same(merged[k], db.records[k])).length;
      db.records = merged; db.pending = [];
      persist(); changed();
      return { ok: true, pushed: toPush, pulled };
    } catch (e) { return { ok: false }; }
  }

  /** ระยะระหว่างสองจุด (เมตร) */
  function distanceM(a, b) {
    const R = 6371000, rad = x => x * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /** บันทึกพิกัดมิเตอร์ของผู้ใช้น้ำ (fix = { lat, lng, acc }) */
  function save(member, fix) {
    const code = member.memberCode, old = db.records[code], now = new Date().toISOString();
    const rec = {
      memberCode: code, memberName: member.fullName || "", meterNo: member.meterNo || "", houseNo: member.houseNo || "", villageNo: member.villageNo || null,
      lat: Number(fix.lat.toFixed(6)), lng: Number(fix.lng.toFixed(6)), acc: Math.round(fix.acc || 0),
      source: fix.source || "gps",   // "gps" = ยืนที่มิเตอร์จริง · "map_pick" = ปักหมุด/วางพิกัดบนแผนที่ที่หน้าจอคอม
      by: who(), at: now, updatedAt: now
    };
    if (old) rec.prev = { lat: old.lat, lng: old.lng, at: old.at, by: old.by };   // ทับของเดิม: เก็บตำแหน่งเดิมไว้
    db.records[code] = rec;
    if (!db.pending.includes(code)) db.pending.push(code);
    persist(); changed();
    sync();
    return rec;
  }

  return {
    save, sync, distanceM,
    get: code => db.records[code] || null,
    has: code => Boolean(db.records[code]),
    all: () => Object.values(db.records),
    pendingCount: () => db.pending.length,
    onChange: cb => listeners.push(cb)
  };
})();
