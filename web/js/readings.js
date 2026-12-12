/**
 * TKT Water Smart System - บันทึกเลขมิเตอร์ที่เจ้าหน้าที่จด (ใช้คำนวณบิล + พิมพ์ใบแจ้งค่าน้ำหน้างาน)
 *
 *   1 รายการ = 1 ผู้ใช้น้ำ × 1 รอบบิล (เดือน)  → { memberCode, period:"2026-11", prev, reading, usage, total, at, by, updatedAt }
 *   save(rec)        เก็บลงเครื่องทันที (ออฟไลน์ได้) แล้วลองส่งขึ้นเซิร์ฟเวอร์เบื้องหลัง
 *   prevFor(member)  เลขครั้งก่อนของรอบนี้ = รอบก่อนหน้าที่เคยจด → ไม่เคยจด ใช้ prevReading ในทะเบียน (ข้อมูลตัวอย่าง) → ไม่มีเลย = เจ้าหน้าที่กรอกเอง
 *   sync()           ดึงของเครื่องอื่นมารวม + ส่งที่ค้างขึ้น (รายการเดียวกันใช้ฉบับที่ updatedAt ใหม่กว่า)
 *
 * ที่เก็บ: localStorage "tkt.readings.v1" + เซิร์ฟเวอร์ /api/doc/readings → data/readings.json (admin/staff เขียนได้)
 * ซิงก์: POST /api/readings/sync (รวมทีละรายการที่เซิร์ฟเวอร์ ปลอดภัยเมื่อหลายเครื่องซิงก์พร้อมกัน) · เซิร์ฟเวอร์รุ่นเก่า = ใช้วิธีเดิม (legacySync) ซึ่งเขียนทับทั้งเอกสาร ถ้าสองเครื่องกดซิงก์พร้อมกันภายในเสี้ยววินาที รายการของเครื่องหนึ่งอาจหาย (เครื่องนั้นยังเก็บไว้และซิงก์ใหม่ได้)
 */

window.TKTReadings = (() => {
  const LS = "tkt.readings.v1";
  const api = () => (window.TKTConfig ? window.TKTConfig.base() : "") + "/api/doc/readings";
  const listeners = [];

  let db = load();   // { records: { "<member>|<period>": rec }, pending: ["<member>|<period>", ...] }

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(LS));
      if (v && v.records) return { records: v.records, pending: Array.isArray(v.pending) ? v.pending : [] };
    } catch (e) { /* ใช้ค่าว่าง */ }
    return { records: {}, pending: [] };
  }
  function persist() {
    try { localStorage.setItem(LS, JSON.stringify(db)); } catch (e) { /* โควตาเต็ม/โหมดส่วนตัว: ใช้ต่อได้จนปิดหน้า */ }
  }
  const changed = () => listeners.forEach(cb => cb());
  const key = (memberCode, period) => `${memberCode}|${period}`;
  const byNewest = (a, b) => (a.at < b.at ? 1 : -1);
  const dateText = iso => new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });

  function mergeRecords(a, b) {
    const out = { ...a };
    Object.entries(b || {}).forEach(([k, v]) => { if (!out[k] || (v.updatedAt || "") > (out[k].updatedAt || "")) out[k] = v; });
    return out;
  }

  // ซิงก์ทีละรอบ: เรียกซ้อนระหว่างที่รอบก่อนยังไม่จบ = รวมเป็นอีกรอบหนึ่งหลังรอบนี้ (กันคำขอเขียนทับกันเอง)
  let inflight = null, again = false;
  function sync() {
    if (inflight) { again = true; return inflight; }
    inflight = doSync().finally(() => { inflight = null; if (again) { again = false; sync(); } });
    return inflight;
  }
  const syncApi = () => (window.TKTConfig ? window.TKTConfig.base() : "") + "/api/readings/sync";

  // ซิงก์แบบรวมทีละรายการที่เซิร์ฟเวอร์: ส่งเฉพาะที่ค้าง → ได้ข้อมูลทั้งหมดที่รวมแล้วกลับมา
  // ระหว่างรอ ถ้าผู้ใช้จดรายการนั้นซ้ำ (updatedAt เปลี่ยน) จะยังไม่ตัดออกจากคิวค้าง → ส่งในรอบถัดไป ไม่หาย
  async function doSync() {
    try {
      const sent = {};
      db.pending.forEach(k => { if (db.records[k]) sent[k] = db.records[k]; });
      const res = await fetch(syncApi(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ records: sent }) });
      if (res.status === 404) return legacySync();   // เซิร์ฟเวอร์รุ่นเก่าที่ยังไม่มีเส้นทางนี้
      const out = await res.json().catch(() => ({ ok: false }));
      if (!out.ok) throw new Error(out.error || "sync failed");
      const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
      const merged = mergeRecords(out.records || {}, db.records);   // ฉบับใหม่กว่าชนะ (รวมที่เพิ่งจดระหว่างรอ)
      const pulled = Object.keys(merged).filter(k => !same(merged[k], db.records[k])).length;
      db.records = merged;
      // เซิร์ฟเวอร์ตอบรับแล้ว: ตัดออกจากคิวเฉพาะรายการที่ไม่ถูกแก้ระหว่างรอ
      const bad = new Set(out.rejectedKeys || []);   // เซิร์ฟเวอร์ปฏิเสธเพราะรูปแบบผิด: ไม่ส่งซ้ำวนไม่รู้จบ (ยังเก็บในเครื่อง)
      db.pending = db.pending.filter(k => !bad.has(k) && (!sent[k] || !db.records[k] || db.records[k].updatedAt !== sent[k].updatedAt));
      persist();
      changed();
      return { ok: true, pushed: Object.keys(sent).length, pulled, rejected: out.rejected || 0 };
    } catch (e) {
      return { ok: false };
    }
  }

  async function legacySync() {
    try {
      const res = await fetch(api(), { cache: "no-store" });
      const out = await res.json();
      if (!out.ok) throw new Error(out.error);
      const server = (out.data && out.data.records) || {};
      const merged = mergeRecords(server, db.records);
      const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
      const pulled = Object.keys(merged).filter(k => !same(merged[k], db.records[k])).length;
      const toPush = Object.keys(merged).filter(k => !same(merged[k], server[k])).length;
      if (toPush) {
        const put = await fetch(api(), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: { records: merged } }) });
        const res2 = await put.json().catch(() => ({ ok: false }));
        if (!res2.ok) throw new Error(res2.error || "save failed");
      }
      db.records = merged;
      db.pending = [];
      persist();
      changed();
      return { ok: true, pushed: toPush, pulled };
    } catch (e) {
      return { ok: false };
    }
  }

  function save(rec) {
    const k = key(rec.memberCode, rec.period);
    const saved = { ...rec, by: rec.by || (window.TKTAuth && window.TKTAuth.getUser() ? window.TKTAuth.getUser().username : null), updatedAt: new Date().toISOString() };
    db.records[k] = saved;
    if (!db.pending.includes(k)) db.pending.push(k);
    persist();
    changed();
    sync();   // ส่งเบื้องหลัง — ออฟไลน์ก็ไม่เป็นไร ค้างไว้ในเครื่อง
    return saved;
  }

  function prevFor(member, periodKey) {
    const same = db.records[key(member.memberCode, periodKey)];
    if (same) return { prev: same.prev, current: same.reading, existing: true };
    let latest = null;
    const changed = member.meterChangedAt || "";   // เปลี่ยนมิเตอร์แล้ว: เลขที่จดก่อนหน้านั้นเป็นของมาตรเก่า ใช้ต่อไม่ได้
    for (const r of Object.values(db.records)) {
      if (r.memberCode === member.memberCode && r.period < periodKey && (r.at || "") >= changed && (!latest || r.period > latest.period)) latest = r;
    }
    if (latest) return { prev: latest.reading, dateText: dateText(latest.at) };
    if (changed && member.meterStart != null) return { prev: member.meterStart, dateText: "เปลี่ยนมิเตอร์ " + dateText(changed) };
    if (member.prevReading != null) return { prev: member.prevReading, dateText: member.prevReadingDate ? dateText(member.prevReadingDate) : "ข้อมูลตั้งต้น" };
    return null;
  }

  return {
    save, sync, prevFor,
    get: (memberCode, period) => db.records[key(memberCode, period)] || null,
    all: () => Object.values(db.records),
    isPending: rec => db.pending.includes(key(rec.memberCode, rec.period)),
    pendingCount: () => db.pending.length,
    recent: (n = 8) => Object.values(db.records).sort(byNewest).slice(0, n),
    onChange: cb => listeners.push(cb)
  };
})();
