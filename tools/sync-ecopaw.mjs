#!/usr/bin/env node
/**
 * คัดลอกหน้าเว็บ EcoPaw (repo nutvicecity/EcoPaw โฟลเดอร์ web/) มาไว้ที่ web/ecopaw/ ของระบบประปา
 * เพื่อให้เซิร์ฟเวอร์ประปาเสิร์ฟที่ /ecopaw/ (หรือ /water/ecopaw/) หลังหน้าล็อกอินเดิม + สิทธิ์ระบบ "ecopaw"
 *
 *   node tools/sync-ecopaw.mjs [โฟลเดอร์ EcoPaw/web]     (ค่าเริ่มต้น ../EcoPaw/web ข้าง repo นี้)
 *
 * - ลบ web/ecopaw/ เดิมทิ้งก่อนคัดลอก (ไฟล์ที่ EcoPaw ลบไปแล้วจะไม่ค้าง)
 * - ไม่คัดลอก download/ (ไฟล์ APK) และ README.md
 * - ด่าน PDPA: เจอไฟล์ตาราง (.xls/.xlsx/.csv/.ods) หรือตัวเลข 13 หลัก (รูปแบบเลขบัตรประชาชน) ในไฟล์ข้อความ = หยุด ไม่คัดลอกอะไร
 * - เขียน web/ecopaw/SOURCE.txt บอกว่ามาจาก commit ไหนของ EcoPaw
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.resolve(process.argv[2] || path.join(ROOT, "..", "EcoPaw", "web"));
const DEST = path.join(ROOT, "web", "ecopaw");
const SKIP = new Set(["download", "README.md"]);
const TEXT = /\.(html|js|mjs|css|json|webmanifest|txt|md|svg)$/i;
const SHEET = /\.(xls|xlsx|xlsm|csv|ods)$/i;
const NATIONAL_ID = /(?<!\d)\d{13}(?!\d)/;

async function walk(dir, rel = "") {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (!rel && SKIP.has(e.name)) continue;
    if (e.name.startsWith(".")) continue;
    if (e.isDirectory()) out.push(...await walk(path.join(dir, e.name), r));
    else if (e.isFile()) out.push(r);
  }
  return out;
}

try { await fs.access(path.join(SRC, "app", "index.html")); }
catch { console.error(`ไม่พบเว็บ EcoPaw ที่ ${SRC} (ต้องมี app/index.html) — clone repo EcoPaw ไว้ข้าง repo นี้ หรือระบุโฟลเดอร์`); process.exit(1); }

const files = await walk(SRC);
const bad = [];
for (const f of files) {
  if (SHEET.test(f)) { bad.push(`${f} (ไฟล์ตาราง)`); continue; }
  if (TEXT.test(f) && !f.startsWith("vendor/") && NATIONAL_ID.test(await fs.readFile(path.join(SRC, f), "utf8"))) bad.push(`${f} (มีตัวเลข 13 หลัก)`);
}
if (bad.length) { console.error("หยุด (PDPA) — พบไฟล์ที่อาจมีข้อมูลส่วนบุคคล:\n  " + bad.join("\n  ")); process.exit(2); }

await fs.rm(DEST, { recursive: true, force: true });
for (const f of files) {
  await fs.mkdir(path.dirname(path.join(DEST, f)), { recursive: true });
  await fs.copyFile(path.join(SRC, f), path.join(DEST, f));
}
let commit = "ไม่ทราบ (ไม่ใช่ git)";
try { commit = execFileSync("git", ["-C", SRC, "log", "-1", "--format=%h %cs %s"], { encoding: "utf8" }).trim(); } catch { /* ไม่มี git */ }
await fs.writeFile(path.join(DEST, "SOURCE.txt"),
  `คัดลอกจาก repo nutvicecity/EcoPaw โฟลเดอร์ web/ ด้วย tools/sync-ecopaw.mjs — ห้ามแก้ไฟล์ในโฟลเดอร์นี้ตรง ๆ (แก้ที่ EcoPaw แล้วคัดลอกใหม่)\ncommit: ${commit}\n`);
console.log(`คัดลอก ${files.length} ไฟล์ → web/ecopaw/  (EcoPaw ${commit})`);
