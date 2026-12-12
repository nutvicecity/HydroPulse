/**
 * TKT Water Smart System - ซิงก์จาก PrapaGo: ทะเบียนผู้ใช้น้ำ + ยอดค้างชำระทุกรอบ
 *
 *   node tools/prapago/pull-all.mjs <temp>/prapago.json
 *   node tools/import-prapago-sync.mjs <temp>/prapago.json [--dry]      แล้วลบ prapago.json (มีชื่อ-ที่อยู่)
 *
 * ผลลัพธ์ (ไม่ขึ้น git)
 *   web/js/customers.js, data/customers.json   ทะเบียน (ผ่าน import-prapago-export.mjs)
 *   data/arrears.json                          ใบแจ้งหนี้ที่ยังไม่ชำระ 1 รายการ = เลขสมาชิก × รอบ (ไม่มีชื่อ-ที่อยู่)
 *   data/prapago-check.csv                     รายการที่ควรให้เจ้าหน้าที่ตรวจก่อนทวงเงิน
 *
 * ซิงก์ซ้ำได้: ไฟล์ถูกเขียนทับทั้งชุด · ที่รับชำระในระบบเราแล้วยังถือว่าชำระ เพราะใบเสร็จอยู่ใน data/collect.json
 * รอบบิล: key "YYYY-MM" = เดือนที่จด = เดือนของรอบ + 1 (เช่น "ตุลาคม 2569" → 2026-11) · เดือนจาก bmonth
 *         ปีเลือกจากวันที่จดกลาง ๆ ของรอบ (ปีที่กรอกใน PrapaGo ผิดบางรอบ) — วิธีเดียวกับ import-usage-history.mjs
 */
import { promises as fs } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const input = args.find(a => !a.startsWith("--"));
if (!input) { console.error("ใช้งาน: node tools/import-prapago-sync.mjs <prapago.json> [--dry]"); process.exit(1); }
const d = JSON.parse(await fs.readFile(path.resolve(input), "utf8"));

const dates = new Map();
for (const x of d.invoices.concat(d.receipts)) {
  const t = Date.parse(x.recorddate);
  if (Number.isFinite(t)) (dates.get(x.period) || dates.set(x.period, []).get(x.period)).push(t);
}
const periodKey = new Map(), periodName = new Map();
for (const p of d.periods) {
  const month = Number(p.bmonth), times = dates.get(p.id);
  if (!(month >= 1 && month <= 12) || !times) continue;
  times.sort((a, b) => a - b);
  const t = times[Math.floor(times.length / 2)], ty = new Date(t).getUTCFullYear();
  let year = ty, best = Infinity;
  for (const y of [ty - 1, ty, ty + 1]) { const gap = Math.abs(Date.UTC(y, month - 1, 15) - t); if (gap < best) { best = gap; year = y; } }
  periodKey.set(p.id, month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`);
  periodName.set(p.id, String(p.no).trim());
}
const used = [...new Set(d.invoices.concat(d.receipts).map(x => x.period))];
if (used.some(id => !periodKey.has(id))) { console.error("มีรอบที่ไม่รู้เดือน/ปี — หยุด"); process.exit(1); }
if (new Set(used.map(id => periodKey.get(id))).size !== used.length) { console.error("สองรอบได้เดือนเดียวกัน (กรอกปี/เดือนของรอบผิดใน PrapaGo) — หยุด"); process.exit(1); }

// ---------- ทะเบียน ----------
const latest = new Map();   // memberId → { pk, value, name }
for (const x of d.invoices.concat(d.receipts)) {
  if (x.current === null || x.current === "" || x.current === undefined) continue;
  const pk = periodKey.get(x.period), cur = latest.get(x.memberId);
  if (!cur || pk > cur.pk) latest.set(x.memberId, { pk, value: Number(x.current), name: periodName.get(x.period) });
}
const members = d.members.map(m => ({
  member_id: m.id, member_no: m.no, first_name: m.name, last_name: m.lname, house_no: m.homeno, moo: m.moono, tambon: m.tambon,
  route: m.route_name, meter_id: m.meterId, member_type: m.tmm_name, meter_size: m.tm_name, water_formula: m.formular_name,
  service_fee: m.feeOfuse, meter_maint_fee: m.feeofmeter, status: "ปกติ",
  latest_reading: latest.get(m.id)?.value ?? "", latest_reading_period: latest.get(m.id)?.name ?? ""
}));

const tmp = await fs.mkdtemp(path.join(tmpdir(), "tkt-sync-"));
let codeOf;
try {
  await fs.writeFile(path.join(tmp, "members.json"), JSON.stringify(members), "utf8");
  const mapFile = path.join(tmp, "map.json");
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools", "import-prapago-export.mjs"), tmp, `--map=${mapFile}`, ...(dry ? ["--dry"] : [])], { stdio: "inherit", cwd: ROOT });
  if (r.status) process.exit(r.status);
  codeOf = new Map(Object.entries(JSON.parse(await fs.readFile(mapFile, "utf8"))));
} finally {
  await fs.rm(tmp, { recursive: true, force: true });   // มีชื่อ-ที่อยู่ ลบทุกครั้ง
}

// ---------- ยอดค้าง ----------
const num = v => Number(v) || 0;
const totalOf = x => Math.round((num(x.amount) + num(x.metermafee) + num(x.trashfee) + num(x.penalty_fee)) * 100) / 100;
const lastPaid = new Map();
for (const x of d.receipts) { const pk = periodKey.get(x.period); if (pk > (lastPaid.get(x.memberId) || "")) lastPaid.set(x.memberId, pk); }

const items = {}, check = [];
const note = (code, x, total, why) => check.push([code, periodName.get(x.period), x.ivno, total, why]);
let zero = 0, orphanSum = 0, orphanN = 0;
for (const x of d.invoices) {
  const total = totalOf(x);
  if (!(total > 0)) {
    zero++;
    if (total < 0) note(codeOf.get(x.memberId) || x.no, x, total, "ยอดติดลบ (ไม่ได้นำเข้า)");
    continue;
  }
  const code = codeOf.get(x.memberId), pk = periodKey.get(x.period);
  if (!code) { orphanN++; orphanSum += total; note(x.no, x, total, "ไม่อยู่ในทะเบียนปัจจุบัน (ไม่ได้นำเข้า)"); continue; }
  if (num(x.amount) >= 2000) note(code, x, total, `ยอดสูงผิดปกติ ${num(x.unit)} หน่วย`);
  if ((lastPaid.get(x.memberId) || "") > pk) note(code, x, total, "ค้างรอบเก่า แต่ชำระรอบหลังแล้ว");
  const key = `${code}|${pk}`, prev = items[key];
  if (prev) {   // PrapaGo ออกใบซ้ำในรอบเดียวกัน: รวมยอดไว้ในรายการเดียว แล้วให้เจ้าหน้าที่ตรวจ
    prev.usage += num(x.unit); prev.total += total; prev.ivno += ` ${x.ivno}`;
    prev.reading = Math.max(prev.reading, num(x.current));
    note(code, x, total, "ใบแจ้งหนี้ซ้ำรอบเดียวกัน (รวมยอดแล้ว)");
    continue;
  }
  items[key] = { memberCode: code, period: pk, prev: num(x.last), reading: num(x.current), usage: num(x.unit), total, at: x.ivdate || x.recorddate, ivno: x.ivno, imported: "prapago" };
}
const list = Object.values(items);
const sum = list.reduce((s, r) => s + r.total, 0);
const baht = n => n.toLocaleString("th-TH");
console.log(`\nยอดค้างชำระ: ${baht(list.length)} ใบ · ${baht(new Set(list.map(r => r.memberCode)).size)} ราย · ${baht(sum)} บาท (รอบ ${list.map(r => r.period).sort()[0]} ถึง ${list.map(r => r.period).sort().pop()})`);
console.log(`ไม่ได้นำเข้า: ยอดศูนย์/ติดลบ ${zero} ใบ · ผู้ใช้น้ำไม่อยู่ในทะเบียน ${orphanN} ใบ ${baht(orphanSum)} บาท`);
console.log(`ควรตรวจ ${check.length} รายการ: ` + Object.entries(check.reduce((o, c) => { const k = c[4].replace(/ \d+ หน่วย/, ""); o[k] = (o[k] || 0) + 1; return o; }, {})).map(([k, v]) => `${k} ${v}`).join(" · "));

if (dry) { console.log("(--dry) ไม่ได้เขียนไฟล์"); process.exit(0); }
await fs.mkdir(path.join(ROOT, "data"), { recursive: true });
await fs.writeFile(path.join(ROOT, "data", "arrears.json"), JSON.stringify({ source: "PrapaGo", pulledAt: d.pulledAt, items }) + "\n", "utf8");
const cell = v => `"${String(v ?? "").replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
await fs.writeFile(path.join(ROOT, "data", "prapago-check.csv"), "﻿" + [["เลขสมาชิก", "รอบ", "เลขใบแจ้งหนี้", "ยอด (บาท)", "ข้อสังเกต"], ...check].map(r => r.map(cell).join(",")).join("\r\n") + "\r\n", "utf8");
console.log("เขียนแล้ว: data/arrears.json · data/prapago-check.csv");
