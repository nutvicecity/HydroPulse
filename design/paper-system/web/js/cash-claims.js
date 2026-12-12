/**
 * TKT Water Smart System - เงินสดที่เจ้าหน้าที่เก็บหน้างาน (ขีดช่อง "เก็บเงินสดแล้ว" บนใบจดมือ) — รอฝ่ายการเงินยืนยัน
 *
 *   1 รายการ = ผู้ใช้น้ำ × ใบจดมือรอบหนึ่ง → { key, memberCode, memberName, period, amount, periods:[บิลที่ชำระ], sheet, by, at, status, updatedAt, decidedBy?, decidedAt? }
 *   status: pending (เจ้าหน้าที่แจ้ง รอตรวจ) → confirmed (การเงินยืนยันรับเงิน) | rejected (ไม่ตรง/ไม่ได้รับเงิน)
 *
 * เจ้าหน้าที่ (staff) เพิ่ม/แก้ได้เฉพาะรายการ pending ของตัวเอง — ยืนยัน/ปฏิเสธได้เฉพาะ admin และการเงิน (บังคับที่เซิร์ฟเวอร์ tools/local-server.mjs)
 * ที่เก็บ: localStorage "tkt.claims.v1" + เซิร์ฟเวอร์ /api/doc/cash-claims · ยอดค้างชำระของผู้ใช้น้ำ = บิลรอบก่อนหน้า (จาก TKTReadings) ที่ยังไม่มีรายการ pending/confirmed ครอบคลุม
 */
window.TKTClaims = (() => {
  const LS = "tkt.claims.v1";
  const api = () => (window.TKTConfig ? window.TKTConfig.base() : "") + "/api/doc/cash-claims";
  const listeners = [];
  let db = load();   // { claims: { key: claim }, pending: [key] }

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(LS));
      if (v && v.claims) return { claims: v.claims, pending: Array.isArray(v.pending) ? v.pending : [] };
    } catch (e) { /* ค่าว่าง */ }
    return { claims: {}, pending: [] };
  }
  const persist = () => { try { localStorage.setItem(LS, JSON.stringify(db)); } catch (e) { /* โควตาเต็ม */ } };
  const changed = () => listeners.forEach(cb => cb());
  const key = (memberCode, period) => `${memberCode}|${period}`;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function merge(a, b) {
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
  async function doSync() {
    try {
      const res = await fetch(api(), { cache: "no-store" });
      const out = await res.json();
      if (!out.ok) throw new Error(out.error);
      const server = (out.data && out.data.claims) || {};
      const merged = merge(server, db.claims);
      const toPush = Object.keys(merged).filter(k => !same(merged[k], server[k])).length;
      if (toPush) {
        const put = await fetch(api(), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: { claims: merged } }) });
        const r2 = await put.json().catch(() => ({ ok: false }));
        if (!r2.ok) throw new Error(r2.error || "save failed");
      }
      db.claims = merged; db.pending = [];
      persist(); changed();
      return { ok: true, pushed: toPush };
    } catch (e) { return { ok: false }; }
  }

  const who = () => (window.TKTAuth && window.TKTAuth.getUser() ? window.TKTAuth.getUser().username : null);

  /** เจ้าหน้าที่แจ้งว่าเก็บเงินสดแล้ว (pending) */
  function submit({ memberCode, memberName, period, amount, periods, sheet }) {
    const k = key(memberCode, period);
    const old = db.claims[k];
    if (old && old.status !== "pending") return old;   // ตัดสินแล้ว ไม่แก้ทับ
    const rec = { key: k, memberCode, memberName, period, amount: Math.round(amount), periods: periods || [], sheet: sheet || "", by: who(), at: new Date().toISOString(), status: "pending", updatedAt: new Date().toISOString() };
    db.claims[k] = rec; db.pending.push(k);
    persist(); changed(); sync();
    return rec;
  }

  /** การเงิน/แอดมิน ตัดสินรายการ: "confirmed" | "rejected" */
  async function decide(k, status) {
    const c = db.claims[k];
    if (!c || !["confirmed", "rejected"].includes(status)) return { ok: false };
    await sync();   // ดึงของล่าสุดก่อนตัดสิน
    const cur = db.claims[k] || c;
    db.claims[k] = { ...cur, status, decidedBy: who(), decidedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    persist(); changed();
    const r = await sync();
    return { ok: r.ok };
  }

  /** งวดบิลของผู้ใช้น้ำที่มีรายการเก็บเงินสด (รอตรวจ/ยืนยันแล้ว) ครอบคลุมอยู่ */
  function coveredPeriods(memberCode) {
    const s = new Set();
    Object.values(db.claims).forEach(c => { if (c.memberCode === memberCode && c.status !== "rejected") (c.periods || []).forEach(p => s.add(p)); });
    return s;
  }

  /** ยอดค้างชำระของผู้ใช้น้ำ ณ ก่อนรอบ beforePeriod: บิลที่ออกแล้ว (มีเลขที่จด และ total > 0) ที่ยังไม่มีเงินสดครอบคลุม */
  function owedFor(memberCode, beforePeriod) {
    const covered = coveredPeriods(memberCode);
    const bills = TKTReadings.all().filter(r => r.memberCode === memberCode && !r.baseline && r.total > 0 && r.period < beforePeriod && !covered.has(r.period));
    return { amount: Math.round(bills.reduce((s, r) => s + r.total, 0)), periods: bills.map(r => r.period).sort(), months: bills.length };
  }

  return {
    submit, decide, sync, coveredPeriods, owedFor,
    list: status => Object.values(db.claims).filter(c => !status || c.status === status).sort((a, b) => (a.at < b.at ? 1 : -1)),
    get: (m, p) => db.claims[key(m, p)] || null,
    onChange: cb => listeners.push(cb)
  };
})();
