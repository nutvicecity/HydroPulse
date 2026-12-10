/**
 * TKT Water Smart System - งานจัดเก็บค่าน้ำ (ฝั่งเซิร์ฟเวอร์): ใบเสร็จรับเงิน + ใบนำส่งเงินประจำวัน + บันทึกพิมพ์ใบแจ้งหนี้
 *
 *   ขั้นตอน: เจ้าหน้าที่จดมิเตอร์ (data/readings.json) → พิมพ์ใบแจ้งหนี้ที่สำนักงาน → ผู้ใช้น้ำมาจ่าย
 *            → ฝ่ายจัดเก็บกดยืนยันรับเงิน = ออกเลขใบเสร็จ (RCPT-00001/70) → พิมพ์ใบเสร็จ
 *            → สิ้นวัน รวมใบเสร็จของวันเป็นใบนำส่งเงิน (TR-00001/70) ส่งกองคลัง
 *
 *   เลขที่ออกที่เซิร์ฟเวอร์เท่านั้น (ไม่ซ้ำ เรียงต่อเนื่อง) นับใหม่ทุกปีงบประมาณ (1 ต.ค.) · /70 = ปีงบ 2570
 *   ยอดเงินในใบเสร็จมาจากรายการจดมิเตอร์บนเซิร์ฟเวอร์ ไม่เชื่อยอดที่หน้าเว็บส่งมา
 *   ไม่ลบใบเสร็จ: ยกเลิกได้ (ต้องมีเหตุผล) ก่อนนำส่งเท่านั้น · ใบนำส่งยกเลิกได้เฉพาะผู้พัฒนาระบบ
 *
 *   ที่เก็บ: data/collect.json (ไม่อยู่ใน git) · สำรองรายวันโดย local-server.mjs
 */
import fs from "node:fs/promises";
import path from "node:path";

export const METHODS = {
  cash: "เงินสด", transfer: "เงินโอนผ่านธนาคาร/EDC", cheque: "เช็ค", cashier: "แคชเชียร์เช็ค", moneyorder: "ตั๋วแลกเงิน"
};
const DEFAULT_SETTINGS = { accountCode: "4401090101.001", accountName: "รายได้จากประปา", receiptPrefix: "RCPT", remitPrefix: "TR" };
// อัตราค่าน้ำ (บาท/ลบ.ม.) อ่านจากข้อมูลหน่วยงาน (data/org-settings.json ตั้งที่หน้าตั้งค่า) — ยังไม่ตั้ง = 0

// วันที่/ปีงบตามเวลาประเทศไทย (เซิร์ฟเวอร์อาจตั้งเขตเวลาอื่น)
export function bkkDate(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
export function fiscalYear(d = new Date()) {
  const [y, m] = bkkDate(d).split("-").map(Number);
  return y + 543 + (m >= 10 ? 1 : 0);
}
const pad5 = n => String(n).padStart(5, "0");

export function createCollect({ dataDir, writeJson, readDoc, member, memberByRef = () => null, audit }) {
  const file = path.join(dataDir, "collect.json");
  let db = { receipts: {}, remittances: {}, printed: {}, seq: {}, settings: { ...DEFAULT_SETTINGS }, sent: {} };

  async function load() {
    try {
      const d = JSON.parse(await fs.readFile(file, "utf8"));
      db = { ...db, ...d.data, settings: { ...DEFAULT_SETTINGS, ...(d.data && d.data.settings) } };
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  const save = () => writeJson(file, { data: db });

  function nextNo(kind, d) {
    const fy = fiscalYear(d);
    const s = db.seq[fy] || (db.seq[fy] = { receipt: 0, remit: 0 });
    s[kind] += 1;
    const prefix = kind === "receipt" ? db.settings.receiptPrefix : db.settings.remitPrefix;
    return { no: `${prefix}-${pad5(s[kind])}/${String(fy).slice(-2)}`, fy, seq: s[kind] };
  }

  const activeReceiptFor = (memberCode, period) =>
    Object.values(db.receipts).find(r => r.memberCode === memberCode && r.period === period && r.status === "active");

  // ข้อมูลที่ให้หน้าเว็บ (ไม่มีอะไรลับ — ทุกบทบาทที่เข้าหน้าจัดเก็บได้อ่านได้)
  const view = () => ({ receipts: db.receipts, remittances: db.remittances, printed: db.printed, unmatched: db.unmatched || [], settings: db.settings, methods: METHODS, today: bkkDate(), fy: fiscalYear() });

  async function issueReceipt(body, user, req, extra = null) {
    const memberCode = String(body.memberCode || ""), period = String(body.period || "");
    if (!/^\d{4}-\d{2}$/.test(period)) return { status: 400, error: "รอบบิลไม่ถูกต้อง" };
    if (!METHODS[body.method]) return { status: 400, error: "วิธีชำระไม่ถูกต้อง" };
    const rec = (((await readDoc("readings")).data || {}).records || {})[`${memberCode}|${period}`];
    if (!rec || rec.baseline || !(Number(rec.total) > 0)) return { status: 400, error: "ไม่พบยอดค่าน้ำของรอบนี้ (ยังไม่ได้จดมิเตอร์ หรือเป็นเลขตั้งต้น)" };
    if (activeReceiptFor(memberCode, period)) return { status: 409, error: "รายการนี้ออกใบเสร็จไปแล้ว" };
    const m = member(memberCode) || {};
    const now = new Date();
    const { no, fy, seq } = nextNo("receipt", now);
    const usage = Number(rec.usage) || 0, amount = Math.round(Number(rec.total) * 100) / 100;
    const rate = Number((((await readDoc("org-settings")).data) || {}).waterRate) || 0;
    const water = Math.min(amount, usage * rate);
    const r = {
      no, fy, seq, issuedAt: now.toISOString(), date: bkkDate(now),
      memberCode, memberName: m.fullName || rec.memberName || memberCode, houseNo: m.houseNo || "", villageNo: m.villageNo || "", meterNo: m.meterNo || rec.meterNo || "",
      period, prev: rec.prev, reading: rec.reading, usage, water, meterFee: Math.round((amount - water) * 100) / 100, amount,
      method: body.method, by: user.username, byName: user.displayName, status: "active", remitNo: null,
      // ช่องทางที่ออกใบเสร็จ (ใช้ในสรุปรับชำระ): meter = แอปจดมิเตอร์ · desk = หน้างานจัดเก็บ · bank = ธนาคารตัดยอดอัตโนมัติ · manual = ผู้ดูแลออกจากรายการโอนไม่ตรง
      channel: extra && extra.channel ? extra.channel : (body.channel === "meter" ? "meter" : "desk")
    };
    if (extra) Object.assign(r, extra);
    db.receipts[no] = r;
    await save();
    await audit("receipt_issue", req, { no, amount, method: r.method, ...(extra || {}) }, user);
    return { status: 200, receipt: r };
  }

  // ตัดยอดอัตโนมัติจากธนาคาร/ผู้ให้บริการชำระเงิน (Bill Payment: Ref1 = เลขสมาชิก, Ref2 = รอบบิล พ.ศ.+เดือน เช่น 256912)
  // ซ้ำ (txnId เดิม) = ตอบสำเร็จซ้ำโดยไม่ออกใบเสร็จใหม่ · ยอดไม่ตรง/ไม่พบรายการ = เก็บไว้ให้ผู้ดูแลตรวจ (db.unmatched)
  // เก็บรายการที่ตัดยอดไม่ได้ให้ผู้ดูแลตรวจ — txnId เดิมส่งมาซ้ำ = ทับรายการเดิม (ไม่งอก) แต่คงสถานะ "ตรวจแล้ว" ไว้
  const addUnmatched = (e) => {
    const old = (db.unmatched || []).find(x => x.txnId === e.txnId);
    db.unmatched = [{ ...e, at: new Date().toISOString(), status: old ? old.status : "open", ...(old && old.status === "done" ? { doneAt: old.doneAt, doneBy: old.doneBy, note: old.note } : {}) },
      ...(db.unmatched || []).filter(x => x.txnId !== e.txnId)].slice(0, 500);
  };
  async function resolveUnmatched(body, user, req) {
    const e = (db.unmatched || []).find(x => x.txnId === String(body.txnId || ""));
    if (!e) return { status: 404, error: "ไม่พบรายการนี้" };
    const note = String(body.note || "").trim().slice(0, 200);
    if (body.action === "reopen") { Object.assign(e, { status: "open" }); delete e.doneAt; delete e.doneBy; delete e.note; }
    else { if (note.length < 3) return { status: 400, error: "ระบุสิ่งที่ดำเนินการ (เช่น คืนเงินแล้ว / ออกใบเสร็จมือ)" }; Object.assign(e, { status: "done", doneAt: new Date().toISOString(), doneBy: user.username, note }); }
    await save();
    await audit("bank_unmatched_resolve", req, { txnId: e.txnId, action: body.action === "reopen" ? "reopen" : "done", note }, user);
    return { status: 200, entry: e };
  }

  // ผู้ดูแลออกใบเสร็จ "โอน" ให้รายการที่ธนาคารแจ้งแต่ยอดไม่ตรง — ใบเสร็จใช้ยอดค่าน้ำตามระบบ (ส่วนต่างกับยอดโอนจริงบันทึกไว้ในใบเสร็จ + หมายเหตุ ให้ตามคืนเงิน/เรียกเก็บเอง)
  async function issueFromUnmatched(body, user, req) {
    const e = (db.unmatched || []).find(x => x.txnId === String(body.txnId || ""));
    if (!e) return { status: 404, error: "ไม่พบรายการนี้" };
    if (e.status === "done") return { status: 409, error: "รายการนี้ตรวจแล้ว" };
    if (!["mismatch", "other"].includes(e.kind || "other")) return { status: 400, error: "รายการประเภทนี้ออกใบเสร็จจากหน้านี้ไม่ได้" };
    const m = memberByRef(e.ref1);
    if (!m || !/^\d{6}$/.test(e.ref2 || "")) return { status: 400, error: "ไม่พบผู้ใช้น้ำ/รอบบิลของรายการนี้" };
    const period = `${+e.ref2.slice(0, 4) - 543}-${e.ref2.slice(4)}`;
    const r = await issueReceipt({ memberCode: m.memberCode, period, method: "transfer" }, user, req, { bankTxn: e.txnId, bankAmount: e.amount, fromUnmatched: true, channel: "manual" });
    if (r.status !== 200) return r;
    db.bankTxns = db.bankTxns || {}; db.bankTxns[e.txnId] = r.receipt.no;
    const diff = Math.round((e.amount - r.receipt.amount) * 100) / 100;
    Object.assign(e, { status: "done", doneAt: new Date().toISOString(), doneBy: user.username, receiptNo: r.receipt.no,
      note: `ออกใบเสร็จ ${r.receipt.no} (ยอดบิล ${r.receipt.amount} · โอนมา ${e.amount}${diff ? ` · ${diff > 0 ? "เกิน" : "ขาด"} ${Math.abs(diff)}` : ""})` });
    await save();
    await audit("bank_unmatched_issue", req, { txnId: e.txnId, receipt: r.receipt.no, billed: r.receipt.amount, paid: e.amount }, user);
    return { status: 200, receipt: r.receipt, entry: e };
  }

  async function settleFromBank(body, req) {
    const txnId = String(body.txnId || "").trim().slice(0, 60);
    const ref1 = String(body.ref1 || "").toUpperCase().replace(/[^0-9A-Z]/g, ""), ref2 = String(body.ref2 || "").replace(/\D/g, "");
    const amount = Math.round(Number(body.amount) * 100) / 100;
    if (!txnId || !ref1 || !/^\d{6}$/.test(ref2) || !(amount > 0)) return { status: 400, error: "ข้อมูลไม่ครบ (txnId, ref1, ref2 เป็น พ.ศ.+เดือน 6 หลัก, amount)" };
    db.bankTxns = db.bankTxns || {};
    if (db.bankTxns[txnId]) return { status: 200, duplicate: true, receipt: db.receipts[db.bankTxns[txnId]] || null };
    const unmatched = async (reason, kind = "other") => {
      addUnmatched({ txnId, ref1, ref2, amount, reason, kind });
      await save(); await audit("bank_unmatched", req, { txnId, ref1, ref2, amount, reason }, { username: "bank", role: "system" });
      return { status: 422, error: reason };
    };
    const m = memberByRef(ref1);
    if (!m) return unmatched("ไม่พบเลขผู้ใช้น้ำตาม Ref1", "no_member");
    const period = `${+ref2.slice(0, 4) - 543}-${ref2.slice(4)}`;
    const rec = (((await readDoc("readings")).data || {}).records || {})[`${m.memberCode}|${period}`];
    if (!rec || rec.baseline || !(Number(rec.total) > 0)) return unmatched("ยังไม่มียอดค่าน้ำของรอบนี้", "no_bill");
    if (Math.abs(Math.round(Number(rec.total) * 100) / 100 - amount) > 0.005) return unmatched(`ยอดไม่ตรง (ระบบ ${rec.total} · ธนาคาร ${amount})`, "mismatch");
    const user = { username: "bank", displayName: "ธนาคาร (ตัดยอดอัตโนมัติ)" };
    const r = await issueReceipt({ memberCode: m.memberCode, period, method: "transfer" }, user, req, { bankTxn: txnId, channel: "bank" });
    if (r.status === 409) {   // บิลนี้ออกใบเสร็จไปแล้ว (เช่นรับเงินสดไปก่อน) แต่ผู้ใช้น้ำโอนซ้ำ → ตอบธนาคารว่ารับแล้ว แต่ลงรายการให้ผู้ดูแลตรวจ/คืนเงิน
      const had = activeReceiptFor(m.memberCode, period);
      db.bankTxns[txnId] = (had || {}).no || "";
      addUnmatched({ txnId, ref1, ref2, amount, kind: "duplicate", receiptNo: (had || {}).no || "", reason: `ชำระซ้ำ — บิลนี้มีใบเสร็จ ${(had || {}).no || ""} แล้ว (อาจต้องคืนเงิน)` });
      await save(); await audit("bank_duplicate_pay", req, { txnId, ref1, ref2, amount }, user);
      return { status: 200, duplicate: true, receipt: had || null };
    }
    if (r.status !== 200) return unmatched(r.error);
    db.bankTxns[txnId] = r.receipt.no; await save();
    return { status: 200, receipt: r.receipt };
  }

  async function cancelReceipt(no, body, user, req) {
    const r = db.receipts[no];
    if (!r) return { status: 404, error: "ไม่พบใบเสร็จ" };
    if (r.status !== "active") return { status: 400, error: "ใบเสร็จนี้ยกเลิกแล้ว" };
    if (r.remitNo) return { status: 400, error: `นำส่งเงินแล้ว (${r.remitNo}) — ยกเลิกใบนำส่งก่อน` };
    const reason = String(body.reason || "").trim().slice(0, 200);
    if (reason.length < 3) return { status: 400, error: "ระบุเหตุผลที่ยกเลิก" };
    Object.assign(r, { status: "cancelled", cancelledAt: new Date().toISOString(), cancelledBy: user.username, cancelReason: reason });
    await save();
    await audit("receipt_cancel", req, { no, reason }, user);
    return { status: 200, receipt: r };
  }

  async function createRemittance(body, user, req) {
    const nos = Array.isArray(body.receipts) ? [...new Set(body.receipts.map(String))] : [];
    if (!nos.length) return { status: 400, error: "ยังไม่ได้เลือกใบเสร็จ" };
    const list = nos.map(n => db.receipts[n]);
    if (list.some(r => !r || r.status !== "active" || r.remitNo)) return { status: 409, error: "มีใบเสร็จที่ยกเลิกแล้วหรือนำส่งไปแล้ว — โหลดหน้าใหม่" };
    const now = new Date();
    const { no, fy, seq } = nextNo("remit", now);
    const totals = Object.fromEntries(Object.keys(METHODS).map(k => [k, 0]));
    list.sort((a, b) => a.seq - b.seq).forEach(r => { totals[r.method] = Math.round((totals[r.method] + r.amount) * 100) / 100; });
    const t = {
      no, fy, seq, createdAt: now.toISOString(), date: bkkDate(now), by: user.username, byName: user.displayName,
      position: String(body.position || "").trim().slice(0, 80),
      receipts: list.map(r => r.no), totals, total: Math.round(list.reduce((s, r) => s + r.amount, 0) * 100) / 100,
      accountCode: db.settings.accountCode, accountName: db.settings.accountName, status: "active"
    };
    list.forEach(r => { r.remitNo = no; });
    db.remittances[no] = t;
    await save();
    await audit("remit_create", req, { no, count: list.length, total: t.total }, user);
    return { status: 200, remittance: t };
  }

  async function cancelRemittance(no, body, user, req) {
    const t = db.remittances[no];
    if (!t || t.status !== "active") return { status: 404, error: "ไม่พบใบนำส่งที่ใช้งานอยู่" };
    const reason = String(body.reason || "").trim().slice(0, 200);
    if (reason.length < 3) return { status: 400, error: "ระบุเหตุผลที่ยกเลิก" };
    Object.assign(t, { status: "cancelled", cancelledAt: new Date().toISOString(), cancelledBy: user.username, cancelReason: reason });
    t.receipts.forEach(n => { if (db.receipts[n] && db.receipts[n].remitNo === no) db.receipts[n].remitNo = null; });
    await save();
    await audit("remit_cancel", req, { no, reason }, user);
    return { status: 200, remittance: t };
  }

  async function markPrinted(body, user) {
    const keys = Array.isArray(body.keys) ? body.keys.filter(k => typeof k === "string" && /^[^|]{1,40}\|\d{4}-\d{2}$/.test(k)).slice(0, 5000) : [];
    const at = new Date().toISOString();
    keys.forEach(k => { const p = db.printed[k]; db.printed[k] = { at, by: user.username, count: ((p && p.count) || 0) + 1 }; });
    await save();
    return { status: 200, count: keys.length };
  }

  async function saveSettings(body, user, req) {
    const s = db.settings;
    if (typeof body.accountCode === "string" && /^[0-9.]{3,30}$/.test(body.accountCode.trim())) s.accountCode = body.accountCode.trim();
    if (typeof body.accountName === "string" && body.accountName.trim()) s.accountName = body.accountName.trim().slice(0, 60);
    for (const k of ["receiptPrefix", "remitPrefix"]) if (typeof body[k] === "string" && /^[A-Za-z]{1,8}$/.test(body[k])) s[k] = body[k].toUpperCase();
    // เลขถัดไปของปีงบนี้ (ต่อจากเลขของระบบเดิม) — ลดลงไม่ได้ กันเลขซ้ำ
    const fy = fiscalYear(), seq = db.seq[fy] || (db.seq[fy] = { receipt: 0, remit: 0 });
    for (const [k, f] of [["nextReceipt", "receipt"], ["nextRemit", "remit"]]) {
      const n = Number(body[k]);
      if (Number.isInteger(n) && n > seq[f] + 1 && n < 1e6) seq[f] = n - 1;
    }
    await save();
    await audit("collect_settings", req, { ...s }, user);
    return { status: 200, settings: s, next: { receipt: seq.receipt + 1, remit: seq.remit + 1 } };
  }

  // แถวสำหรับส่งออก (Google Sheet / CSV) — ไม่มีชื่อ-ที่อยู่ผู้ใช้น้ำ
  function exportRows(onlyUnsent) {
    const sent = db.sent || (db.sent = {});
    const changed = (kind, x) => !onlyUnsent || sent[`${kind}:${x.no}`] !== (x.cancelledAt || x.remitNo || x.issuedAt || x.createdAt);
    const receipts = Object.values(db.receipts).filter(r => changed("r", r)).map(r => ({
      no: r.no, date: r.date, issuedAt: r.issuedAt, memberCode: r.memberCode, period: r.period, usage: r.usage, amount: r.amount,
      method: METHODS[r.method], by: r.by, status: r.status === "active" ? "ใช้งาน" : "ยกเลิก", remitNo: r.remitNo || "", cancelReason: r.cancelReason || ""
    }));
    const remittances = Object.values(db.remittances).filter(t => changed("t", t)).map(t => ({
      no: t.no, date: t.date, createdAt: t.createdAt, by: t.by, count: t.receipts.length, total: t.total,
      ...Object.fromEntries(Object.entries(t.totals).map(([k, v]) => [k, v])), status: t.status === "active" ? "ใช้งาน" : "ยกเลิก", receipts: t.receipts.join(" ")
    }));
    return { receipts, remittances };
  }
  async function markSent(rows) {
    const sent = db.sent || (db.sent = {});
    rows.receipts.forEach(x => { const r = db.receipts[x.no]; sent[`r:${x.no}`] = r.cancelledAt || r.remitNo || r.issuedAt; });
    rows.remittances.forEach(x => { const t = db.remittances[x.no]; sent[`t:${x.no}`] = t.cancelledAt || t.createdAt; });
    await save();
  }

  return { load, view, issueReceipt, settleFromBank, resolveUnmatched, issueFromUnmatched, cancelReceipt, createRemittance, cancelRemittance, markPrinted, saveSettings, exportRows, markSent };
}
