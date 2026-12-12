/**
 * สร้างต้นไม้โค้ดของ HydroPulse (เครื่องทดสอบบน DigitalOcean) จากโค้ด TKT Water Smart System ปัจจุบัน — โคลนทั้งหมดยกเว้นส่วนที่ตกลงไว้
 *
 *   node tools/hydropulse/build.mjs <โฟลเดอร์ปลายทาง>        (ปลายทางต้องว่าง/ยังไม่มี — ไม่เขียนทับโฟลเดอร์ที่มีของ)
 *
 * ตัดออก (ผู้ใช้เลือก 2026-12-12): ปุ่มแอปอื่นของเทศบาล (SmartWork/Khanthonews/EcoPaw/OutSource/Infra) · แอปเจ้าหน้าที่ (/?app=staff)
 *   · ชื่อหมู่บ้าน 13 แห่ง + ชื่อโรงผลิต (เปลี่ยนเป็นชื่อกลาง) · ตราและชื่อเทศบาล (เปลี่ยนเป็น HydroPulse) · กุญแจ/สคริปต์/เอกสารของเครื่องจริง
 * คงไว้: แดชบอร์ด+แผนที่+พิกัดมิเตอร์, มอนิเตอร์, ระบบจัดเก็บ, แอปจดมิเตอร์ /meter/, ระบบปล่อย/อัปเดตแอป, ล็อกอินบัญชีของตัวเอง
 * จุดศูนย์กลางแผนที่ 16.124233, 104.117152
 */
import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const out = process.argv[2] && path.resolve(process.argv[2]);
if (!out) { console.error("ใช้: node tools/hydropulse/build.mjs <โฟลเดอร์ปลายทาง>"); process.exit(2); }
try { if ((await fs.readdir(out)).length) { console.error("โฟลเดอร์ปลายทางไม่ว่าง: " + out); process.exit(2); } } catch (e) { if (e.code !== "ENOENT") throw e; }

// ---------- 1) รายการไฟล์ (ติดตาม git) ที่ไม่เอา ----------
const SKIP = [
  /^(deploy|data|release|design|docs|login|apps\/deployer)\//, /^CLAUDE\.md$/, /\.apk$/,
  /^(SESSION_HANDOFF|ECOPAW_REAL_DATA|REMINDER_AT_SERVER|MOVE_LOGIN_TO_NATAL|SWITCH_TO_WWW|SERVER_FRESH_INSTALL|SERVER_SETUP|DEPLOY_DROPLET|DEPLOY_FROM_PHONE|PRINTER_GUIDE)\.md$/,
  /^USER_GUIDE_STAFF_COLLECT\.html$/, /^TKT_Staff_and_Collection_Guide\.pdf$/,
  /^web\/(smartwork|toenews|ecopaw|infra|outsource)\//, /^web\/(sw\.js|manifest\.webmanifest)$/,
  // สคริปต์ของเครื่องจริง (นาตาล) และเซิร์ฟเวอร์ทดสอบรุ่นเก่า — ไม่เกี่ยวกับ HydroPulse
  /^tools\/(deploy|deploy-key-install|deploy-key-create|server-run|server-update|setup-server-local|setup-server-autoupdate|setup-login-local|login-run|make-login-seed|sync-login|sync-ecopaw|sync-infra|sync-outsource|publish-app|servers|smoke-central|smoke-embedded-login|smoke-natal-login)\.(ps1|sh|cmd|mjs)$/,
  /^tools\/(droplet-.*|deploy-droplet\.ps1|set-droplet-secret\.ps1|server\.env\.example|infra-overlay\/.*|prapago\/.*|khanthonews\.mjs\.bak)$/,
  /^tools\/(import-prapago-.*|import-usage-history|google-sheet-backup\.gs)/
];
const files = execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(f => f && !SKIP.some(r => r.test(f)));
for (const f of files) {
  const dest = path.join(out, f);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.copyFile(path.join(ROOT, f), dest);
}
console.log(`คัดลอก ${files.length} ไฟล์`);

// ---------- 2) แก้ข้อความ/ค่า ----------
const textExt = /\.(js|mjs|html|css|webmanifest|json|md)$/;
const walk = async d => {
  const es = await fs.readdir(d, { withFileTypes: true }), r = [];
  for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== "vendor" && e.name !== "node_modules") r.push(...await walk(p)); } else r.push(p); }
  return r;
};
const REPL = [   // [รูปแบบ, แทนที่] — เรียงจากเฉพาะเจาะจงไปทั่วไป
  [/images\/tkt_logo\.png/g, "images/hydropulse_logo.png"],
  [/ตราเทศบาลตำบลท่าคันโท/g, "โลโก้ HydroPulse"],
  [/TKT Water Smart System/g, "HydroPulse"],
  [/ศูนย์รวมระบบและแอปของทุกหน้วยงาน<br>จ\.กาฬสินธุ์|ศูนย์รวมระบบและแอปของทุกหน่วยงาน<br>จ\.กาฬสินธุ์/g, "ระบบบริหารจัดการน้ำประปาอัจฉริยะ"],
  [/กองการประปา เทศบาลตำบลท่าคันโท อำเภอท่าคันโท จังหวัดกาฬสินธุ์/g, "ฝ่ายประปา HydroPulse (ระบบตัวอย่าง)"],
  [/กองการประปา · อ\.ท่าคันโท จ\.กาฬสินธุ์/g, "ฝ่ายประปา · ระบบตัวอย่าง"],
  [/กองการประปา เทศบาลตำบลท่าคันโท/g, "ฝ่ายประปา HydroPulse"],
  [/กองคลัง เทศบาลตำบลท่าคันโท/g, "ฝ่ายการเงิน HydroPulse"],
  [/ระบบประปาอัจฉริยะ ?เทศบาลตำบลท่าคันโท( จ\.กาฬสินธุ์)?/g, "ระบบบริหารจัดการน้ำประปาอัจฉริยะ"],
  [/เทศบาลตำบลท่าคันโท/g, "HydroPulse"],
  [/ (จ|อ|ต)\.(กาฬสินธุ์|ท่าคันโท)|(จ|อ|ต)\.(กาฬสินธุ์|ท่าคันโท) ?|จังหวัดกาฬสินธุ์/g, ""],
  [/โรงผลิตน้ำประปาบ้านนาตาล/g, "โรงผลิตน้ำประปา 1"], [/โรงผลิตน้ำประปาบ้านท่าเมือง/g, "โรงผลิตน้ำประปา 2"],
  [/โรงประปาบ้านนาตาล/g, "โรงประปา 1"], [/โรงประปาบ้านท่าเมือง/g, "โรงประปา 2"],
  [/โรงผลิต(นาตาล|ท่าเมือง) (\d)/g, "โรงผลิต $2"], [/โรงผลิต (\d) (นาตาล|ท่าเมือง)/g, "โรงผลิต $1"],
  [/(\d) (นาตาล|ท่าเมือง)/g, "โรง $1"], [/โรงนาตาล/g, "โรงผลิต 1"], [/หนองนาตาล/g, "แหล่งน้ำดิบ"], [/ห้วยท่าเมือง \/ ลำน้ำพอง/g, "แหล่งน้ำดิบ 2"],
  [/บ้านนาตาล/g, "พื้นที่ 1"], [/บ้านท่าเมือง/g, "พื้นที่ 2"], [/ชุมชนท่าคันโทเหนือ|ท่าคันโทเหนือ/g, "เขตเหนือ"], [/ชุมชนท่าคันโทใต้|ท่าคันโทใต้/g, "เขตใต้"],
  [/ตลาดสดท่าคันโท/g, "ตลาดสด"], [/ตัวเมืองท่าคันโท/g, "ตัวเมืองตัวอย่าง"], [/ท่าคันโท/g, "ตัวอย่าง"]
];
let touched = 0;
for (const f of await walk(path.join(out, "web"))) {
  if (!textExt.test(f) || /[\\/]images[\\/]/.test(f)) continue;
  let s = await fs.readFile(f, "utf8"), n = s;
  for (const [re, to] of REPL) n = n.replace(re, to);
  if (n !== s) { await fs.writeFile(f, n); touched++; }
}
console.log(`แก้ชื่อ/ตรา ${touched} ไฟล์`);

const edit = async (rel, fn) => {
  const f = path.join(out, rel); const s = await fs.readFile(f, "utf8"); const n = fn(s);
  if (n === s) throw new Error("แก้ไม่สำเร็จ (รูปแบบไม่ตรง): " + rel);
  await fs.writeFile(f, n);
};
// หมู่บ้าน: รหัส HPn ป้าย "ม.n"
await edit("web/js/villages.js", s => s.replace(/const TAMBON = \{[^}]*\};/, "const TAMBON = {};").replace(/const ORDER = \{[^}]*\};/, "const ORDER = { HP: 0 };"));
await edit("web/js/members-edit.js", s => s.replace(/const VILLAGES = \[\[.*?\]\];/, 'const VILLAGES = [["", [1, 2, 3, 4, 5, 6]]];'));
// โรงผลิต: ชื่อกลางมาจากตาราง REPL ด้านบนแล้ว (รหัสภายใน nt1..nt5/tm คงเดิม)
// จุดศูนย์กลางแผนที่
await edit("web/js/data.js", s => s.replace(/defaultView: \{ center: \[[\d.]+, [\d.]+\], zoom: 15 \}/, "defaultView: { center: [16.124233, 104.117152], zoom: 16 }"));
await edit("web/meter/meter.js", s => s.replace("center: [16.9367, 103.2390], zoom: 15", "center: [16.124233, 104.117152], zoom: 16"));
// แถบแอปบนหัวเว็บ: เหลือ แดชบอร์ด / มอนิเตอร์ / ระบบจัดเก็บ
await edit("web/js/appbar.js", s => s.split("\n").filter(l => !/^\s*\{ key: "(staff|smartwork|toenews|ecopaw|outsource|infra)"/.test(l)).join("\n").replace(/system: "tkt-collect" \}\s*,?\s*\n\s*\];/, 'system: "tkt-collect" }\n  ];'));
// เซิร์ฟเวอร์: ปิดทางเข้าแอปเจ้าหน้าที่บนเว็บ (/staff และ /?app=staff) + ค่าเริ่มต้นเป็นเครื่องทดสอบ
await edit("tools/local-server.mjs", s => s
  .replace('if (rel === "/staff" || rel === "/staff/") return redirect(res, "/?app=staff");', 'if (rel === "/staff" || rel === "/staff/") return redirect(res, "/");   // HydroPulse: ไม่มีแอปเจ้าหน้าที่บนเว็บ\n  if ((rel === "/" || rel === "/index.html") && url.searchParams.get("app") === "staff") return redirect(res, "/");')
  .replace('(process.platform === "win32" ? "prod" : "test")', '"test"')
  .replace('"TKT Water Smart System (นาตาล)"', '"HydroPulse"'));

// ลิงก์ที่ยังชี้ไปเครื่อง/ระบบกลางของเทศบาล -> ใช้เครื่องทดสอบ HydroPulse เอง
const HPURL = "https://167-172-66-22.sslip.io";
await edit("web/js/config.js", s => s.replace(/const DEFAULT_LAN = "[^"]*";/, `const DEFAULT_LAN = "${HPURL}";`).replace(/const DEFAULT_UPDATE_BASE = "[^"]*";/, `const DEFAULT_UPDATE_BASE = "${HPURL}";`));
await edit("web/meter/native.js", s => s.replace(/https:\/\/water\.thakhantho\.com/g, HPURL).replace(/https:\/\/login\.thakhantho\.com/g, HPURL));
await edit("web/js/login.js", s => s.replace(/^.*centralLogin.*\r?\n/m, ""));
await edit("web/login.html", s => s.replace(/<a id="centralLogin"[^>]*>[\s\S]*?<\/a>\s*/, ""));
for (const h of ["admin", "collect", "index", "wsp"]) await edit(`web/${h}.html`, s => s.replace(/\s*<script src="js\/sitelinks\.js"><\/script>/, ""));

// แท็บ "จดมิเตอร์" ในระบบจัดเก็บ = แอปจดมิเตอร์ (/meter/) ตัวเดียวกับที่เจ้าหน้าที่ใช้บนมือถือ (ใส่ใน iframe — ใช้ข้อมูล/บัญชีเดียวกัน)
await edit("web/collect.html", s => s
  .replace(/<section class="col-panel" data-panel="entry" hidden>[\s\S]*?<\/section>/, `<section class="col-panel" data-panel="entry" hidden><div class="col-card" style="padding:0;overflow:hidden"><iframe src="meter/" title="แอปจดมิเตอร์" loading="lazy" allow="geolocation" style="display:block;width:100%;height:max(640px,calc(100vh - 230px));border:0"></iframe></div><p class="col-updated" style="margin:.5rem .25rem"><a href="meter/" target="_blank" rel="noopener">เปิดแอปจดมิเตอร์เต็มหน้าจอ</a> · ใช้ข้อมูลชุดเดียวกับแอปบนมือถือ</p></section>`)
  .replace(/\s*<script src="js\/collect-entry\.js"><\/script>/, ""));

// เมนูบัญชี: ไม่มีแอปเจ้าหน้าที่ (HydroPulse ใช้แอปจดมิเตอร์ /meter/ แทน)
await edit("web/js/auth.js", s => s.split("\n").filter(l => !l.includes("/?app=staff")).join("\n"));

// ---------- 3) ไฟล์ของ HydroPulse เอง ----------
await fs.mkdir(path.join(out, "tools", "droplet"), { recursive: true });
for (const f of ["sample-data.mjs", "setup.sh"]) await fs.copyFile(path.join(ROOT, "tools", "hydropulse", f), path.join(out, "tools", "droplet", f));
await fs.copyFile(path.join(ROOT, "tools", "hydropulse", "README.md"), path.join(out, "README.md"));
console.log("เสร็จ: " + out);
