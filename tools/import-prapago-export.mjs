/**
 * TKT Water Smart System - สร้างทะเบียนผู้ใช้น้ำจากโฟลเดอร์ส่งออกของ PrapaGo (CSV/members.json) — ขั้นตอนเดียวจบ
 *
 *   node tools/import-prapago-export.mjs CSV            ทะเบียน → web/js/customers.js + data/customers.json
 *   node tools/import-prapago-export.mjs CSV --dry      ดูสรุปก่อน ไม่เขียนไฟล์
 *
 * ทำอะไร: อ่าน members.json → ตารางหัวคอลัมน์ไทยชั่วคราว (ไม่มีเลขบัตร/เบอร์โทร/ยอดค้าง — ไม่นำเข้า) + เลขมิเตอร์ล่าสุดของแต่ละราย
 *          → เรียก tools/import-customers.mjs (ล้างอักขระ ตัดรหัสซ้ำ แยกตำบล/หมู่บ้าน) → ลบไฟล์ชั่วคราว (มีชื่อ-ที่อยู่)
 * ประวัติหน่วยน้ำย้อนหลังใช้ tools/import-usage-history.mjs (แยกกัน)
 */
import { promises as fs } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const dir = args.find(a => !a.startsWith("--"));
if (!dir) { console.error("ใช้งาน: node tools/import-prapago-export.mjs <โฟลเดอร์ที่มี members.json> [--dry]"); process.exit(1); }

const members = JSON.parse((await fs.readFile(path.resolve(dir, "members.json"), "utf8")).replace(/^﻿/, ""));
const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
const HEAD = ["เลขสมาชิก", "ชื่อ", "นามสกุล", "บ้านเลขที่", "หมู่ที่", "ตำบล", "เส้นทาง", "หมายเลขมาตร", "ประเภทผู้ใช้น้ำ", "ขนาดมิเตอร์", "สูตรคำนวณค่าน้ำ", "ค่าบริการรายเดือน", "ค่ารักษามาตรน้ำ", "สถานะ", "เลขมิเตอร์ล่าสุด", "รอบเลขล่าสุด", "รหัสอ้างอิง"];
const lines = [HEAD.map(q).join(",")];
for (const x of members) {
  lines.push([x.member_no, x.first_name, x.last_name, x.house_no, x.moo, x.tambon, x.route, x.meter_id, x.member_type || "ทั่วไป", x.meter_size, x.water_formula, x.service_fee, x.meter_maint_fee, x.status, x.latest_reading, x.latest_reading_period, x.member_id].map(q).join(","));
}

const tmp = await fs.mkdtemp(path.join(tmpdir(), "tkt-members-"));
try {
  const csv = path.join(tmp, "members-th.csv");
  await fs.writeFile(csv, "﻿" + lines.join("\r\n") + "\r\n", "utf8");
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools", "import-customers.mjs"), csv, ...(dry ? ["--dry"] : []), ...args.filter(a => a.startsWith("--map="))], { stdio: "inherit", cwd: ROOT });
  process.exitCode = r.status || 0;
} finally {
  await fs.rm(tmp, { recursive: true, force: true });   // ไฟล์ชั่วคราวมีชื่อ-ที่อยู่ ลบทุกครั้ง
}
