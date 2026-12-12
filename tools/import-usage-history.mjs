/**
 * TKT Water Smart System - นำเข้า "ประวัติหน่วยน้ำที่ใช้" จาก export ของ PrapaGo (ไม่นำเงิน/ยอดค้าง/ใบเสร็จเข้ามาเลย)
 *
 *   node tools/import-usage-history.mjs <invoices.csv> <members.json> [--out <ไฟล์>] [--dry]
 *
 * อ่านเฉพาะ 4 อย่างจากแต่ละใบแจ้งหนี้: ผู้ใช้น้ำ (member_id → เลขสมาชิก), รอบ, เลขมิเตอร์, หน่วยที่ใช้
 * ไม่อ่าน/ไม่เก็บ: ชื่อ, ยอดเงิน, ค่าปรับ, สถานะชำระ, เลขที่ใบแจ้งหนี้/ใบเสร็จ
 * ผลลัพธ์ data/usage-history.json (ในโฟลเดอร์ข้อมูลของเซิร์ฟเวอร์ ไม่ขึ้น git) — ใช้ตรวจการใช้น้ำผิดปกติ (tools/usage.mjs)
 *
 * รอบบิล: ใช้ period_id เป็นกุญแจ (ชื่อรอบใน PrapaGo พิมพ์ไม่สม่ำเสมอ และ period_year_be เป็นปีงบประมาณที่เริ่ม ต.ค. + บางรอบกรอกผิดปี)
 * แล้วหาเดือนจาก "วันที่จดมิเตอร์ที่พบบ่อยที่สุด" ของรอบนั้น → key "YYYY-MM" = เดือนที่จด ตรงกับวิธีนับรอบของระบบนี้ (TKTBilling.periodOf)
 * ผู้ใช้น้ำที่เลขสมาชิกซ้ำ: ใช้แถวแรกเหมือน import-customers.mjs ส่วนแถวที่ซ้ำและ member_id ที่ไม่อยู่ในทะเบียนปัจจุบัน → ข้าม (นับในสรุป)
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const outArg = args.find(a => a.startsWith("--out="));
const files = args.filter(a => !a.startsWith("--"));
if (files.length < 2) { console.error("ใช้งาน: node tools/import-usage-history.mjs <invoices.csv> <members.json> [--out=<ไฟล์>] [--dry]"); process.exit(1); }
const OUT = outArg ? path.resolve(outArg.slice(6)) : path.join(ROOT, "data", "usage-history.json");

// เหมือน cleanCode ใน import-customers.mjs (ต้องได้เลขสมาชิกรูปแบบเดียวกับทะเบียน)
const MARKS = /[ัิ-ฺ็-๎​-‍﻿]/g;
const cleanCode = v => String(v ?? "").replace(MARKS, "").replace(/\s+/g, " ").trim().replace(/[^0-9A-Za-z\-/.]/g, "").toUpperCase();

function parseCsv(text) {
  const rows = []; let row = [], f = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(f); f = ""; }
    else if (ch === "\n") { row.push(f.replace(/\r$/, "")); rows.push(row); row = []; f = ""; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}

// ผู้ใช้น้ำปัจจุบัน: member_id → เลขสมาชิก (เฉพาะแถวแรกของแต่ละเลขสมาชิก)
const members = JSON.parse((await fs.readFile(path.resolve(files[1]), "utf8")).replace(/^﻿/, ""));
const idToCode = new Map(), seenCode = new Set();
let dupMembers = 0;
for (const m of members) {
  const code = cleanCode(m.member_no);
  if (!code || !m.member_id) continue;
  if (seenCode.has(code)) { dupMembers++; continue; }
  seenCode.add(code);
  idToCode.set(m.member_id, code);
}

const rows = parseCsv((await fs.readFile(path.resolve(files[0]), "utf8")).replace(/^﻿/, ""));
const H = rows.shift();
const ix = Object.fromEntries(H.map((h, i) => [h, i]));
for (const need of ["member_id", "period_id", "curr_reading", "units", "reading_date"]) if (!(need in ix)) { console.error(`ไม่พบคอลัมน์ ${need} ในไฟล์`); process.exit(1); }

// เดือนของแต่ละรอบ: ใช้ period_month (เชื่อถือได้) เป็นเดือนที่ใช้น้ำ แล้วใช้ "วันที่จดกลาง ๆ" (median) ของรอบนั้นเลือกปี ค.ศ. ที่ใกล้ที่สุด
// (ไม่ใช้ปีใน period_year_be เพราะเป็นปีงบประมาณและบางรอบกรอกผิด · ไม่ใช้เดือนของวันที่จดตรง ๆ เพราะบางรอบจดล่าช้าข้ามเดือน ทำให้สองรอบชนกัน)
// key = เดือนที่จด = เดือนที่ใช้น้ำ + 1 (เช่นรอบ "ตุลาคม 2569" จดเดือน พ.ย. 2026 → "2026-11") ตรงกับ TKTBilling.periodOf
const votes = new Map();
for (const r of rows) {
  const m = /^(20[2-3]\d)-(\d\d)-(\d\d)/.exec(r[ix.reading_date] || "");
  const month = Number(r[ix.period_month]);
  if (!m || !(month >= 1 && month <= 12)) continue;
  const o = votes.get(r[ix.period_id]) || { month, times: [] };
  o.times.push(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  votes.set(r[ix.period_id], o);
}
const periodKey = new Map();
for (const [id, o] of votes) {
  o.times.sort((x, y) => x - y);
  const t = o.times[Math.floor(o.times.length / 2)], ty = new Date(t).getUTCFullYear();
  let best = ty, bestD = Infinity;
  for (const y of [ty - 1, ty, ty + 1]) { const d = Math.abs(Date.UTC(y, o.month - 1, 15) - t); if (d < bestD) { bestD = d; best = y; } }
  const readMonth = o.month === 12 ? { y: best + 1, m: 1 } : { y: best, m: o.month + 1 };
  periodKey.set(id, `${readMonth.y}-${String(readMonth.m).padStart(2, "0")}`);
}
const keys = [...periodKey.values()];
const collisions = keys.length - new Set(keys).size;

const periods = [...new Set(keys)].sort();
const pIdx = new Map(periods.map((k, i) => [k, i]));
const out = {};
const seen = new Set();
const stat = { rows: rows.length, kept: 0, notInRegister: 0, noPeriod: 0, badNumber: 0, duplicate: 0, negative: 0 };
for (const r of rows) {
  const code = idToCode.get(r[ix.member_id]);
  if (!code) { stat.notInRegister++; continue; }
  const pk = periodKey.get(r[ix.period_id]);
  if (!pk) { stat.noPeriod++; continue; }
  const units = Number(r[ix.units]), reading = Number(r[ix.curr_reading]);
  if (!Number.isFinite(units) || !Number.isFinite(reading) || r[ix.curr_reading] === "") { stat.badNumber++; continue; }
  const dk = code + "|" + pk;
  if (seen.has(dk)) { stat.duplicate++; continue; }
  seen.add(dk);
  if (units < 0) stat.negative++;
  (out[code] || (out[code] = [])).push([pIdx.get(pk), units, reading]);
  stat.kept++;
}
for (const code of Object.keys(out)) out[code].sort((a, b) => a[0] - b[0]);

const dataset = {
  source: { system: "PrapaGo (PSU-SDE)", file: path.basename(files[0]), note: "หน่วยน้ำเท่านั้น ไม่มียอดเงิน/ยอดค้าง" },
  importedAt: new Date().toISOString(),
  periods,      // key "YYYY-MM" = เดือนที่จด เรียงเก่า→ใหม่
  members: out  // { เลขสมาชิก: [[ดัชนีใน periods, หน่วยที่ใช้, เลขมิเตอร์], ...] }
};
console.log(`ใบแจ้งหนี้ ${stat.rows.toLocaleString("th-TH")} แถว → เก็บประวัติ ${stat.kept.toLocaleString("th-TH")} รายการ ของ ${Object.keys(out).length.toLocaleString("th-TH")} ราย · ${periods.length} รอบ (${periods[0]} ถึง ${periods[periods.length - 1]})`);
console.log(`ข้าม: ไม่อยู่ในทะเบียนปัจจุบัน/เลขสมาชิกซ้ำ ${stat.notInRegister} · ซ้ำรอบเดียวกัน ${stat.duplicate} · ตัวเลขใช้ไม่ได้ ${stat.badNumber} · ไม่รู้รอบ ${stat.noPeriod} | หน่วยติดลบที่เก็บไว้ ${stat.negative}`);
if (collisions) console.log(`⚠️ มี ${collisions} รอบที่ได้เดือนซ้ำกัน — ตรวจ period_id ในไฟล์`);
if (dry) { console.log("(--dry) ไม่ได้เขียนไฟล์"); process.exit(0); }
await fs.mkdir(path.dirname(OUT), { recursive: true });
await fs.writeFile(OUT, JSON.stringify(dataset) + "\n", "utf8");
console.log(`เขียนแล้ว: ${OUT} (${((await fs.stat(OUT)).size / 1024).toFixed(0)} KB)`);
