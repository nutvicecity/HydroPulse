// ประกอบ www/ ของแอป APK จาก web/meter/ + ไฟล์กลางที่หน้าจดมิเตอร์ใช้ (ไฟล์อยู่ในแอป เปิดได้แม้ไม่มีเน็ต)
// ไม่ใส่ทะเบียนผู้ใช้น้ำ (js/customers.js) — แอปโหลดจากเซิร์ฟเวอร์หลังล็อกอิน แล้วเก็บสำเนาในเครื่องเอง
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, readdirSync, statSync, cpSync } from "node:fs";
import path from "node:path";
const APP = new URL("..", import.meta.url).pathname, WEB = path.join(APP, "../../web"), OUT = path.join(APP, "www");
const cfg = JSON.parse(readFileSync(path.join(APP, "app.json"), "utf8"));
// เลขรุ่นอยู่ที่ app-release.json (meter) ที่เดียว — ใช้ร่วมกับ publish-app.ps1 และระบบแจ้งอัปเดต
const rel = JSON.parse(readFileSync(path.join(APP, "../../app-release.json"), "utf8")).meter;
if (!rel || !rel.releaseId || !Number.isInteger(rel.versionCode)) throw new Error("build-www: ไม่พบรายการ meter ใน app-release.json");
const SHARED = ["org.js", "data.js", "billing.js", "readings.js", "meter-geo.js", "thai-qr.js", "app-update.js"];
rmSync(OUT, { recursive: true, force: true });
mkdirSync(path.join(OUT, "js"), { recursive: true });
for (const f of ["meter.js", "native.js", "icon.svg", "icon-192.png", "icon-512.png"]) copyFileSync(path.join(WEB, "meter", f), path.join(OUT, f));
for (const f of SHARED) copyFileSync(path.join(WEB, "js", f), path.join(OUT, "js", f));
cpSync(path.join(WEB, "vendor/leaflet"), path.join(OUT, "vendor/leaflet"), { recursive: true });
cpSync(path.join(WEB, "vendor/qrcodejs"), path.join(OUT, "vendor/qrcodejs"), { recursive: true });
cpSync(path.join(WEB, "vendor/jsqr"), path.join(OUT, "vendor/jsqr"), { recursive: true });   // อ่าน QR ด้วยกล้อง (เครื่องที่ไม่มี BarcodeDetector)   // PromptPay QR   // แผนที่หน้าแรก
let html = readFileSync(path.join(WEB, "meter/index.html"), "utf8");
const cut = (re, what) => { if (!re.test(html)) throw new Error("build-www: ไม่พบ " + what); html = html.replace(re, ""); };
cut(/<link rel="manifest"[^>]*>\s*/, "manifest");
cut(/<link rel="preconnect"[^>]*>\s*/, "preconnect");
cut(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>\s*/, "google font");   // ออฟไลน์โหลดไม่ได้ ใช้ฟอนต์ไทยของเครื่อง
cut(/<script src="\.\.\/js\/customers\.js"[^>]*><\/script>\s*/, "customers.js");
cut(/<script src="meter\.js"><\/script>\s*/, "meter.js");   // native.js โหลด meter.js เองหลังเตรียมบัญชี/รายชื่อ
html = html.replace(/src="\.\.\/js\//g, 'src="js/').replace(/(src|href)="\.\.\/vendor\//g, '$1="vendor/');
const meta = `<meta name="tkt-app-build" content="${rel.releaseId}|${rel.versionName}|${rel.versionCode}">\n<script>window.TKT_METER_SERVER = ${JSON.stringify(cfg.server)};</script>\n`;
html = html.replace("</head>", meta + "</head>").replace("</body>", '<script src="js/app-update.js"></script>\n<script src="native.js"></script>\n</body>');
if (/\.\.\//.test(html)) throw new Error("build-www: ยังมีลิงก์ ../ เหลือ");
writeFileSync(path.join(OUT, "index.html"), html);
// ด่านกันข้อมูลส่วนบุคคลหลุดเข้า APK — รูปแบบระเบียนเดียวกับ tools/build-app.mjs ({"memberCode":"01-0001", …})
const MEMBER_RECORD = /["']memberCode["']\s*:\s*["'][A-Za-z0-9]{1,4}-?\d{2,}["']|\bmemberCode\s*:\s*["'][A-Z]{1,3}\d?-\d{3,}["']/;
const walk = d => readdirSync(d).flatMap(f => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const f of walk(OUT)) if (/customers/i.test(path.basename(f)) || MEMBER_RECORD.test(readFileSync(f, "utf8"))) throw new Error("build-www: พบข้อมูลผู้ใช้น้ำใน " + f);
console.log("www OK:", walk(OUT).map(f => path.relative(OUT, f)).join(", "));
