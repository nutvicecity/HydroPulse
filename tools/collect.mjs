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
 *   ยอดค้างยกมาจาก PrapaGo: data/arrears.json (tools/import-prapago-sync.mjs) อ่านอย่างเดียว · รอบเดียวกันมีทั้งสองที่ ยึดของ PrapaGo
 *
 *   ที่เก็บ: data/collect.json (ไม่อยู่ใน git) · สำรองรายวันโดย local-server.mjs
 */
import fs from "node:fs/promises";
import path from "node:path";

export const METHODS = {
  cash: "เงินสด", transfer: "เงินโอนผ่านธนาคาร/EDC", cheque: "เช็ค", cashier: "แคชเชียร์เช็ค", moneyorder: "ตั๋วแลกเงิน"
};
// เลขใบเสร็จรูปแบบเดียวกับ PrapaGo: <คำนำหน้า><ปี พ.ศ. 2 หลัก><เดือน 2 หลัก><ลำดับ 4 หลัก> นับใหม่ทุกเดือน เช่น TW-RT69120001 (ผู้ใช้สั่ง 2026-12-02)
// ใบนำส่งยังเป็นแบบเดิม <คำนำหน้า>-<ลำดับ 5 หลัก>/<ปีงบ 2 หลัก> นับใหม่ทุกปีงบ
const DEFAULT_SETTINGS = { accountCode: "4401090101.001", accountName: "รายได้จากประปา", receiptPrefix: "TW-RT", remitPrefix: "TR" };
const PREFIX_RE = /^[A-Za-z][A-Za-z-]{0,9}$/;
const WATER_RATE = 5;   // บาท/ลบ.ม. (อัตราเดียว ตรงกับ TKTData.tariff — ยืนยันจากบิล PrapaGo 2026-11-06)

// วันที่/ปีงบตามเวลาประเทศไทย (เซิร์ฟเวอร์อาจตั้งเขตเวลาอื่น)
export function bkkDate(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
export function fiscalYear(d = new Date()) {
  const [y, m] = bkkDate(d).split("-").map(Number);
  return y + 543 + (m >= 10 ? 1 : 0);
}
const pad5 = n => String(n).padStart(5, "0");
const pad4 = n => String(n).padStart(4, "0");
/** ปี พ.ศ. 2 หลัก + เดือน 2 หลัก ตามเวลาไทย เช่น 2026-12 → "6912" */
export function receiptMonth(d = new Date()) {
  const [y, m] = bkkDate(d).split("-");
  return String(Number(y) + 543).slice(-2) + m;
}

export function createCollect({ dataDir, writeJson, readDoc, member, audit }) {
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

  // อ่านซ้ำเองเมื่อไฟล์เปลี่ยน (ซิงก์ใหม่ไม่ต้องรีสตาร์ต)
  const arrearsFile = path.join(dataDir, "arrears.json");
  let arrearsCache = { mtime: 0, data: { pulledAt: null, items: {} } };
  async function arrears() {
    try {
      const { mtimeMs } = await fs.stat(arrearsFile);
      if (mtimeMs !== arrearsCache.mtime) {
        const d = JSON.parse(await fs.readFile(arrearsFile, "utf8"));
        arrearsCache = { mtime: mtimeMs, data: { pulledAt: d.pulledAt || null, items: d.items || {} } };
      }
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      arrearsCache = { mtime: 0, data: { pulledAt: null, items: {} } };
    }
    return arrearsCache.data;
  }

  // ลำดับใบเสร็จของเดือน (เก็บใน seq["m6912"]) — ตัวเลขที่ใช้ไปแล้ว
  const monthSeq = ym => db.seq["m" + ym] || (db.seq["m" + ym] = { receipt: 0 });

  function nextNo(kind, d) {
    const fy = fiscalYear(d);
    if (kind === "receipt") {
      const ym = receiptMonth(d), s = monthSeq(ym);
      s.receipt += 1;
      return { no: `${db.settings.receiptPrefix}${ym}${pad4(s.receipt)}`, fy, seq: s.receipt };
    }
    const s = db.seq[fy] || (db.seq[fy] = { receipt: 0, remit: 0 });
    s[kind] += 1;
    const prefix = kind === "receipt" ? db.settings.receiptPrefix : db.settings.remitPrefix;
    return { no: `${prefix}-${pad5(s[kind])}/${String(fy).slice(-2)}`, fy, seq: s[kind] };
  }

  const activeReceiptFor = (memberCode, period) =>
    Object.values(db.receipts).find(r => r.memberCode === memberCode && r.period === period && r.status === "active");

  // ข้อมูลที่ให้หน้าเว็บ (ไม่มีอะไรลับ — ทุกบทบาทที่เข้าหน้าจัดเก็บได้อ่านได้)
  // เลขที่จะออกครั้งถัดไป (ให้หน้าตั้งค่าแสดงตัวอย่าง)
  function nextView() {
    const ym = receiptMonth(), fy = fiscalYear(), seq = db.seq[fy] || { remit: 0 };
    return {
      receipt: monthSeq(ym).receipt + 1, receiptNo: `${db.settings.receiptPrefix}${ym}${pad4(monthSeq(ym).receipt + 1)}`,
      remit: seq.remit + 1, remitNo: `${db.settings.remitPrefix}-${pad5(seq.remit + 1)}/${String(fy).slice(-2)}`
    };
  }
  const view = () => ({ receipts: db.receipts, remittances: db.remittances, printed: db.printed, settings: db.settings, methods: METHODS, today: bkkDate(), fy: fiscalYear(), next: nextView() });

  async function issueReceipt(body, user, req) {
    const memberCode = String(body.memberCode || ""), period = String(body.period || "");
    if (!/^\d{4}-\d{2}$/.test(period)) return { status: 400, error: "รอบบิลไม่ถูกต้อง" };
    if (!METHODS[body.method]) return { status: 400, error: "วิธีชำระไม่ถูกต้อง" };
    const key = `${memberCode}|${period}`;
    const rec = (await arrears()).items[key] || (((await readDoc("readings")).data || {}).records || {})[key];
    if (!rec || rec.baseline || !(Number(rec.total) > 0)) return { status: 400, error: "ไม่พบยอดค่าน้ำของรอบนี้ (ยังไม่ได้จดมิเตอร์ หรือเป็นเลขตั้งต้น)" };
    if (activeReceiptFor(memberCode, period)) return { status: 409, error: "รายการนี้ออกใบเสร็จไปแล้ว" };
    const m = member(memberCode) || {};
    const now = new Date();
    const { no, fy, seq } = nextNo("receipt", now);
    const usage = Number(rec.usage) || 0, amount = Math.round(Number(rec.total) * 100) / 100;
    const water = Math.min(amount, usage * WATER_RATE);
    const r = {
      no, fy, seq, issuedAt: now.toISOString(), date: bkkDate(now),
      memberCode, memberName: m.fullName || rec.memberName || memberCode, houseNo: m.houseNo || "", villageNo: m.villageNo || "", tambon: m.tambon || "", villageKey: m.villageKey || "", meterNo: m.meterNo || rec.meterNo || "",
      period, prev: rec.prev, reading: rec.reading, usage, water, meterFee: Math.round((amount - water) * 100) / 100, amount,
      method: body.method, by: user.username, byName: user.displayName, status: "active", remitNo: null
    };
    db.receipts[no] = r;
    await save();
    await audit("receipt_issue", req, { no, amount, method: r.method }, user);
    return { status: 200, receipt: r };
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
    list.sort((a, b) => (a.issuedAt || "").localeCompare(b.issuedAt || "") || a.seq - b.seq).forEach(r => { totals[r.method] = Math.round((totals[r.method] + r.amount) * 100) / 100; });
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
    for (const k of ["receiptPrefix", "remitPrefix"]) if (typeof body[k] === "string" && PREFIX_RE.test(body[k].trim())) s[k] = body[k].trim().toUpperCase();
    // เลขถัดไป (ต่อจากเลขของระบบเดิม) — ลดลงไม่ได้ กันเลขซ้ำ · ใบเสร็จ = ลำดับของเดือนนี้ · ใบนำส่ง = ลำดับของปีงบนี้
    const fy = fiscalYear(), seq = db.seq[fy] || (db.seq[fy] = { receipt: 0, remit: 0 }), mseq = monthSeq(receiptMonth());
    const nr = Number(body.nextReceipt), nt = Number(body.nextRemit);
    if (Number.isInteger(nr) && nr > mseq.receipt + 1 && nr < 1e5) mseq.receipt = nr - 1;
    if (Number.isInteger(nt) && nt > seq.remit + 1 && nt < 1e6) seq.remit = nt - 1;
    await save();
    await audit("collect_settings", req, { ...s }, user);
    return { status: 200, settings: s, next: nextView() };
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

  return { load, view, arrears, issueReceipt, cancelReceipt, createRemittance, cancelRemittance, markPrinted, saveSettings, exportRows, markSent };
}
