#!/usr/bin/env node
/**
 * คัดลอกหน้าเว็บ TKT Infra (repo nutvicecity/TKT-Service โฟลเดอร์ web/ — แดชบอร์ดกองช่าง) มาไว้ที่ web/infra/
 * เพื่อให้เซิร์ฟเวอร์ประปาเสิร์ฟที่ /infra/ (หรือ /water/infra/) หลังหน้าล็อกอินเดิม + สิทธิ์ระบบ "infra"
 *
 *   node tools/sync-infra.mjs <โฟลเดอร์ที่ clone TKT-Service>
 *
 * ห้ามแก้ไฟล์ใน web/infra/ ตรง ๆ — แก้ที่ repo ต้นทาง (หรือในสคริปต์นี้) แล้วรันใหม่
 * - Leaflet / Font Awesome ใช้ของในเซิร์ฟเวอร์ (web/vendor/) ไม่โหลดจาก CDN
 * - ด่าน PDPA: เจอไฟล์ตาราง หรือตัวเลข 13 หลัก (รูปแบบเลขบัตรประชาชน) = หยุด ไม่คัดลอกอะไร
 * - จุดที่ต้นทางเปลี่ยนจนหาไม่เจอ = หยุด ไม่เขียนไฟล์ครึ่ง ๆ กลาง ๆ
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = process.argv[2] && path.resolve(process.argv[2]);
if (!REPO) { console.error("ใช้: node tools/sync-infra.mjs <โฟลเดอร์ TKT-Service>"); process.exit(1); }
const SRC = path.join(REPO, "web");
const DEST = path.join(ROOT, "web", "infra");
const TEXT = /\.(html|js|mjs|css|json|webmanifest|txt|md|svg)$/i;
const SHEET = /\.(xls|xlsx|xlsm|csv|ods)$/i;
const NATIONAL_ID = /(?<!\d)\d{13}(?!\d)/;

async function walk(dir, rel = "") {
  const out = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...await walk(path.join(dir, e.name), r));
    else if (e.isFile()) out.push(r);
  }
  return out;
}

try { await fs.access(path.join(SRC, "index.html")); }
catch { console.error(`ไม่พบ ${SRC}/index.html — clone repo TKT-Service แล้วระบุโฟลเดอร์`); process.exit(1); }

const files = await walk(SRC);
const bad = [];
for (const f of files) {
  if (SHEET.test(f)) { bad.push(`${f} (ไฟล์ตาราง)`); continue; }
  if (TEXT.test(f) && NATIONAL_ID.test(await fs.readFile(path.join(SRC, f), "utf8"))) bad.push(`${f} (มีตัวเลข 13 หลัก)`);
}
if (bad.length) { console.error("หยุด (PDPA) — พบไฟล์ที่อาจมีข้อมูลส่วนบุคคล:\n  " + bad.join("\n  ")); process.exit(2); }

let html = (await fs.readFile(path.join(SRC, "index.html"), "utf8")).replace(/\r\n/g, "\n");
function swap(what, pattern, put) {
  if (!pattern.test(html)) { console.error(`ต้นทางเปลี่ยนไป หาไม่เจอ: ${what}`); process.exit(1); }
  html = html.replace(pattern, () => put);
}
swap("Font Awesome", /<link rel="stylesheet" href="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/font-awesome\/[^"]*">/,
  '<link rel="stylesheet" href="../vendor/fontawesome/css/all.min.css">');
swap("Leaflet css", /<link rel="stylesheet" href="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.css">/,
  '<link rel="stylesheet" href="../vendor/leaflet/leaflet.css">');
swap("Leaflet js", /<script src="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.js"><\/script>/,
  '<script src="../vendor/leaflet/leaflet.js"></script>');

await fs.rm(DEST, { recursive: true, force: true });
for (const f of files) {
  await fs.mkdir(path.dirname(path.join(DEST, f)), { recursive: true });
  if (f === "index.html") await fs.writeFile(path.join(DEST, f), html);
  else await fs.copyFile(path.join(SRC, f), path.join(DEST, f));
}
// ส่วนที่เพิ่มในเครื่องนี้ (ไม่อยู่ใน TKT-Service): คลิกขวาลบจุด/ลากแก้เส้น, ส่งออก CSV+PDF, ช่างที่แถบข้าง
//   tools/infra-overlay/files/** คัดลอกทับ · tools/infra-overlay/local.patch ใช้กับไฟล์ที่ต้นทางมีอยู่ — ใช้ไม่ได้ = หยุด ไม่ปล่อยครึ่ง ๆ กลาง ๆ
const OVERLAY = path.join(ROOT, "tools", "infra-overlay");
try {
  const extra = await walk(path.join(OVERLAY, "files"));
  for (const f of extra) { await fs.mkdir(path.dirname(path.join(DEST, f)), { recursive: true }); await fs.copyFile(path.join(OVERLAY, "files", f), path.join(DEST, f)); }
  execFileSync("git", ["-C", ROOT, "apply", "--whitespace=nowarn", path.join(OVERLAY, "local.patch")], { stdio: "inherit" });
  console.log(`ใส่ส่วนเสริมของเครื่องนี้แล้ว (${extra.length} ไฟล์ + local.patch)`);
} catch (e) {
  console.error("ใส่ส่วนเสริม tools/infra-overlay ไม่ได้ — ต้นทางเปลี่ยนจนแพตช์ไม่ตรง ต้องทำแพตช์ใหม่:", e.message);
  process.exit(3);
}
let commit = "ไม่ทราบ (ไม่ใช่ git)";
try { commit = execFileSync("git", ["-C", REPO, "log", "-1", "--format=%h %cs %s"], { encoding: "utf8" }).trim(); } catch { /* ไม่มี git */ }
await fs.writeFile(path.join(DEST, "SOURCE.txt"),
  `คัดลอกจาก repo nutvicecity/TKT-Service โฟลเดอร์ web/ ด้วย tools/sync-infra.mjs — ห้ามแก้ไฟล์ในโฟลเดอร์นี้ตรง ๆ (แก้ที่ต้นทางแล้วคัดลอกใหม่)\ncommit: ${commit}\n`);
console.log(`คัดลอก ${files.length} ไฟล์ → web/infra/  (TKT-Service ${commit})`);
