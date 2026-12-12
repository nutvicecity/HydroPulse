/**
 * TKT Water Smart System - แยก build เป็น 2 แอปมือถือ
 *
 *   node tools/build-app.mjs user    → dist/user   (แอปผู้ใช้น้ำ  — ไม่มีแดชบอร์ด/หลังบ้าน)
 *   node tools/build-app.mjs staff   → dist/staff  (แอปเจ้าหน้าที่ — ไม่มีแดชบอร์ด/หลังบ้าน)
 *   node tools/build-app.mjs list    → ดูรายการแอปที่ build ได้
 *
 * หลักการ: ต้นแบบเว็บ `web/index.html` มี 4 view (citizen / staff / admin / line) ใช้ดูในเบราว์เซอร์
 * สคริปต์นี้ "ตัด" เอาเฉพาะ view ของแอปนั้น + ตัดส่วนตกแต่งเดสก์ท็อป (หัวเว็บ, แผงโฆษณาด้านข้าง,
 * หน้า Admin Dashboard & GIS, LINE OA Simulator) ออก แล้วเขียนเป็นแอปใหม่ใน dist/<app>/
 * พร้อมเขียน capacitor.config.json ให้ชี้ webDir = dist/<app>
 *
 * ทำไมต้องตัดที่ build ไม่ตัดตอน runtime: แอปที่ส่งให้ผู้ใช้จริงจะไม่มีโค้ด/โครงหลังบ้านติดไปเลย
 * (ไฟล์เล็กลง และไม่มีข้อมูลผู้ใช้น้ำ/บิลของคนอื่นฝังอยู่ในเครื่อง)
 *
 * ข้อมูลส่วนบุคคลผู้ใช้น้ำ (web/js/customers.js) ไม่ถูกคัดลอกเข้าแอป และ build จะล้มถ้าชื่อผู้ใช้น้ำจริงหลุดเข้าไป —
 * แอปเจ้าหน้าที่โหลดทะเบียนจากเซิร์ฟเวอร์หลังล็อกอิน แอปผู้ใช้น้ำได้เฉพาะข้อมูลของตัวเอง (js/auth.js)
 * แอปถูกแจกออกไปนอกองค์กร ไฟล์ที่ฝังในแอปทุกไฟล์ใครก็แกะดูได้
 *
 * ตัวเลือก
 *   --no-config     ไม่ต้องเขียน capacitor.config.json (ใช้กับ preview/npm run web:serve)
 *   --keep-header   เก็บหัวเว็บ (top-navbar) ไว้ (ปกติตัดออก เพราะแอปมือถือมีหัวของตัวเอง)
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = path.join(ROOT, "web");
const DIST = path.join(ROOT, "dist");

/** โฟลเดอร์ asset ที่คัดลอกไป dist ด้วย */
const COPY_DIRS = ["css", "images", "js", "vendor"];

/** ไฟล์ที่ห้ามอยู่ในแอป: ทะเบียนผู้ใช้น้ำจริง (ข้อมูลส่วนบุคคล) และหน้าหลังบ้านที่แอปไม่ใช้ */
const EXCLUDE = new Set(["js/customers.js", "js/admin.js", "js/login.js", "css/admin.css", "css/login.css", "js/collect.js", "js/collect-reports.js", "js/collect-entry.js", "js/members-edit.js", "css/collect.css", "sw.js", "manifest.webmanifest"]);

/**
 * นิยามของแต่ละแอป
 * - view        : id ของ <section> ที่เก็บไว้ (view อื่นถูกตัดออก)
 * - dropModals  : id ของ modal ที่ไม่ต้องใช้ในแอปนี้
 * - androidPath : ชื่อโฟลเดอร์ native project (แยกกันเพื่อ build 2 แอปบนเครื่องเดียวได้)
 */
const APPS = {
  user: {
    id: "th.tkt.watersmart.user",
    name: "TKT น้ำประปา (ผู้ใช้น้ำ)",
    title: "TKT น้ำประปาอัจฉริยะ | แอปผู้ใช้น้ำ",
    view: "view-citizen",
    dropModals: ["payAdminModal", "wbModal"],
    androidPath: "android-user"
  },
  staff: {
    id: "th.tkt.watersmart.staff",
    name: "ประปาสมาร์ท",   // ชื่อใต้ไอคอน = ชื่อใน App Store (ผู้ใช้สั่ง 2026-11-13)
    title: "TKT น้ำประปาอัจฉริยะ | แอปเจ้าหน้าที่",
    view: "view-staff",
    dropModals: ["paymentModal", "payAdminModal", "wbModal"],
    androidPath: "android-staff"
  }
};


// ---------------------------------------------------------------------------
// ตัวช่วยตัด HTML แบบนับวงเล็บเปิด/ปิด (ไม่ใช้ regex เดา เพราะ HTML มี div ซ้อนหลายชั้น)
// ---------------------------------------------------------------------------

/** หา [start, end) ของ element ที่เริ่มที่ startIdx โดยนับ <tag ...> กับ </tag> ให้ครบ */
function outerRange(html, startIdx, tag) {
  const re = new RegExp(`<(/?)${tag}\\b`, "gi");
  re.lastIndex = startIdx;
  let depth = 0;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[1] === "/") {
      depth -= 1;
      if (depth === 0) {
        // re.lastIndex อยู่หลังชื่อแท็กปิด (</header) — ต้องรวม ">" ตัวท้ายด้วย ไม่งั้นทุกการตัดทิ้ง ">" ไว้เป็นข้อความหลุดบนหน้าจอแอป
        const gt = html.indexOf(">", re.lastIndex);
        return [startIdx, gt === -1 ? re.lastIndex : gt + 1];
      }
    } else {
      depth += 1;
    }
  }
  return null;
}

/** ตัดช่วง [start, end) หลายช่วงออกจาก html (ทำจากท้ายไปหัวเพื่อไม่ให้ index เพี้ยน) */
function cutRanges(html, ranges) {
  const sorted = [...ranges].sort((a, b) => b[0] - a[0]);
  let out = html;
  for (const [start, end] of sorted) out = out.slice(0, start) + out.slice(end);
  return out;
}

/** ตัดทุก element ที่เปิดด้วย openTag (เช่น '<div class="feature-info-sidepanel">') ออก */
function removeAllByOpenTag(html, openTag, tag) {
  const ranges = [];
  let from = 0;
  for (;;) {
    const idx = html.indexOf(openTag, from);
    if (idx === -1) break;
    const range = outerRange(html, idx, tag);
    if (!range) break;
    ranges.push(range);
    from = range[1];
  }
  return ranges.length ? cutRanges(html, ranges) : html;
}

/** เก็บเฉพาะ <section id="view-xxx"> ที่ต้องการ ตัด view อื่นออกทั้งหมด */
function keepOnlyView(html, keepView) {
  const re = /<section id="(view-[a-z]+)"[^>]*>/gi;
  const ranges = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[1] === keepView) continue;
    const range = outerRange(html, m.index, "section");
    if (range) ranges.push(range);
  }
  return cutRanges(html, ranges);
}

/** ตัด modal ที่อยู่ใน <body> ตรง ๆ (id=...) ออกทั้งก้อน */
function removeModal(html, modalId) {
  const re = new RegExp(`<div class="modal-backdrop" id="${modalId}"[^>]*>`);
  const m = re.exec(html);
  if (!m) return html;
  const range = outerRange(html, m.index, "div");
  return range ? cutRanges(html, [range]) : html;
}

/** ทำให้ section ที่เก็บไว้เป็น active (ในแอปมี view เดียว) */
function activateView(html, viewId) {
  return html.replace(
    new RegExp(`(<section id="${viewId}" class=")([^"]*)(")`),
    (all, head, cls, tail) => `${head}${cls.replace(/\bactive\b/g, "").trim()} active${tail}`
  );
}


// ---------------------------------------------------------------------------
// build
// ---------------------------------------------------------------------------

async function copyAssets(dest) {
  await fs.mkdir(dest, { recursive: true });
  for (const dir of COPY_DIRS) {
    const src = path.join(WEB, dir);
    try {
      await fs.access(src);
    } catch {
      continue;
    }
    await fs.cp(src, path.join(dest, dir), {
      recursive: true,
      filter: file => !EXCLUDE.has(path.relative(WEB, file).split(path.sep).join("/"))
    });
  }
}

// รูปแบบข้อมูลผู้ใช้น้ำ ({"memberCode":"NM1-0001", ...}) — ตรวจได้แม้เครื่องที่ build (เช่น CI บน GitHub) ไม่มีไฟล์ทะเบียน
const MEMBER_RECORD = /["']memberCode["']\s*:\s*["'][A-Za-z0-9]{1,4}-?\d{2,}["']|\bmemberCode\s*:\s*["'][A-Z]{1,3}\d?-\d{3,}["']/;

/**
 * ด่านสุดท้ายก่อนส่งมอบ: หาข้อมูลผู้ใช้น้ำจริงในทุกไฟล์ข้อความของแอป เจอแม้แต่รายเดียว build ล้ม
 *   1) รูปแบบระเบียน (memberCode: "NM…") ทุกไฟล์
 *   2) ชื่อ-นามสกุลจริง "ทุกราย" จาก web/js/customers.js (ถ้ามีในเครื่องนี้) — ข้าม vendor/ ที่เป็นไลบรารีสำเร็จรูป
 * (กันกรณีมีคนเพิ่มไฟล์ข้อมูลใหม่ หรือแก้ COPY_DIRS/EXCLUDE พลาด — สุ่มตรวจแค่บางรายอาจพลาดไฟล์ที่รั่วแค่บางส่วน)
 */
async function assertNoMemberData(dest) {
  let names = [];
  try {
    const sandbox = { window: {} };
    vm.runInNewContext(await fs.readFile(path.join(WEB, "js", "customers.js"), "utf8"), sandbox, { timeout: 2000 });
    names = [...new Set((sandbox.window.TKTCustomers?.items || []).map(c => String(c.fullName || "").trim()).filter(n => n.length >= 6))];
  } catch { /* ไม่มีทะเบียนในเครื่องนี้ — ยังมีข้อ 1 */ }
  const walk = async dir => {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { await walk(p); continue; }
      if (!/\.(js|html|json|css|map|txt)$/i.test(e.name)) continue;
      const rel = path.relative(dest, p).split(path.sep).join("/");
      const text = await fs.readFile(p, "utf8");
      if (MEMBER_RECORD.test(text) || (!rel.startsWith("vendor/") && names.some(n => text.includes(n)))) {
        throw new Error(`พบข้อมูลผู้ใช้น้ำจริงในแอป (${rel}) — ห้ามแจกแอปนี้`);
      }
    }
  };
  await walk(dest);
}

async function writeCapacitorConfig(key, app) {
  const cfg = {
    appId: app.id,
    appName: app.name,
    webDir: `dist/${key}`,
    server: {
      androidScheme: "https",
      cleartext: true
    },
    android: {
      allowMixedContent: true,
      // แยกโฟลเดอร์ native ต่อแอป → build ทั้งสองแอปบนเครื่องเดียวได้โดยไม่ทับกัน
      path: app.androidPath
    }
  };
  const file = path.join(ROOT, "capacitor.config.json");
  await fs.writeFile(file, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  return file;
}

async function build(key, opts) {
  const app = APPS[key];
  if (!app) throw new Error(`ไม่รู้จักแอป "${key}" — เลือกได้: ${Object.keys(APPS).join(", ")}`);

  const src = path.join(WEB, "index.html");
  let html = await fs.readFile(src, "utf8");
  const before = html.length;

  // 1) ตัดหัวเว็บ (โลโก้ + ปุ่มสลับ view + LINE OA / WSP Monitor) — แอปมือถือมีหัวของตัวเอง
  if (!opts.keepHeader) {
    const headIdx = html.indexOf('<header class="top-navbar">');
    if (headIdx !== -1) {
      const range = outerRange(html, headIdx, "header");
      if (range) html = cutRanges(html, [range]);
    }
  }

  // 2) เก็บเฉพาะ view ของแอปนี้ (ตัด Admin Dashboard & GIS, LINE OA Simulator, และอีกแอป)
  html = keepOnlyView(html, app.view);
  html = activateView(html, app.view);

  // 3) ตัดแผงโฆษณา/คำอธิบายสำหรับเดสก์ท็อป (feature-info-sidepanel) ของ view ที่เก็บไว้
  html = removeAllByOpenTag(html, '<div class="feature-info-sidepanel">', "div");

  // 4) ตัด modal ที่แอปนี้ไม่ใช้
  for (const modalId of app.dropModals) html = removeModal(html, modalId);

  // 4.1) ไม่ฝังทะเบียน และไม่โหลด app.js ตอนเปิดหน้า — js/auth.js ล็อกอินก่อน โหลดข้อมูลของผู้ใช้คนนี้จากเซิร์ฟเวอร์ แล้วค่อยโหลด app.js
  html = html.replace(/[ \t]*<script src="js\/(?:customers|app)\.js"><\/script>\r?\n?/g, "");
  // เว็บแอป (PWA) ใช้เฉพาะบนเว็บ — แอป Android ไม่ใช้ manifest/service worker (ไฟล์ทั้งสองไม่ถูกคัดลอกเข้าแอป)
  html = html.replace(/[ \t]*<link rel="manifest"[^>]*>\r?\n?/g, "");

  // รุ่นของแอป (app-release.json): แอปเทียบกับทะเบียนเวอร์ชันบนเซิร์ฟเวอร์เพื่อแจ้งอัปเดต — รูปแบบ "รหัสแอป|versionName|versionCode"
  const rel = JSON.parse(await fs.readFile(path.join(ROOT, "app-release.json"), "utf8"))[key];
  if (!rel || !Number.isInteger(rel.versionCode)) throw new Error(`ไม่พบรุ่นของแอป "${key}" ใน app-release.json`);

  // 5) ใส่ marker ให้ app.js รู้ว่ากำลังรันอยู่ในแอปไหน (ใช้จัด CSS/layout แบบเต็มจอ)
  html = html.replace(
    /<meta name="viewport" content="[^"]*">/,
    (m) => `${m}\n  <meta name="tkt-app-mode" content="${key}">\n  <meta name="tkt-app-build" content="${rel.releaseId}|${rel.versionName}|${rel.versionCode}">\n  <meta name="theme-color" content="#0d3b66">`
  );
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${app.title}</title>`);

  // 6) เขียนผลลัพธ์
  const dest = path.join(DIST, key);
  await fs.rm(dest, { recursive: true, force: true });
  await fs.mkdir(dest, { recursive: true });
  await copyAssets(dest);
  await fs.writeFile(path.join(dest, "index.html"), html, "utf8");
  try {
    await assertNoMemberData(dest);
  } catch (err) {
    await fs.rm(dest, { recursive: true, force: true });   // ไม่ทิ้งแอปที่มีข้อมูลรั่วไว้ให้ใครหยิบไปใช้
    throw err;
  }
  await fs.writeFile(
    path.join(dest, "build-info.json"),
    JSON.stringify(
      { app: key, appId: app.id, appName: app.name, keptView: app.view, releaseId: rel.releaseId, versionName: rel.versionName, versionCode: rel.versionCode, builtAt: new Date().toISOString() },
      null,
      2
    ) + "\n",
    "utf8"
  );

  const cfgFile = opts.noConfig ? null : await writeCapacitorConfig(key, app);

  const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
  console.log(`✅ build "${key}" → ${path.relative(ROOT, dest)}`);
  console.log(`   index.html: ${kb(before)} → ${kb(html.length)} (view ที่เก็บ: ${app.view})`);
  console.log(`   appId: ${app.id}  |  appName: ${app.name}`);
  if (cfgFile) {
    console.log(`   เขียน ${path.relative(ROOT, cfgFile)} (webDir=dist/${key}, android.path=${app.androidPath})`);
  }
  console.log("");
  console.log("ขั้นต่อไป:");
  console.log("   npx cap add android        # ครั้งแรกของแต่ละแอป");
  console.log("   npx cap sync android");
  console.log(`   cd ${app.androidPath} && gradlew assembleDebug`);
}

function listApps() {
  console.log("แอปที่ build ได้:\n");
  for (const [key, app] of Object.entries(APPS)) {
    console.log(`  ${key.padEnd(6)} ${app.name}`);
    console.log(`         appId   : ${app.id}`);
    console.log(`         view    : ${app.view}`);
    console.log(`         android : ${app.androidPath}`);
    console.log(`         webDir  : dist/${key}`);
  }
}

const key = process.argv[2];
const opts = {
  noConfig: process.argv.includes("--no-config"),
  keepHeader: process.argv.includes("--keep-header")
};

if (!key || key.startsWith("-")) {
  console.log("ใช้: node tools/build-app.mjs <user|staff|list> [--no-config] [--keep-header]");
  console.log("");
  listApps();
  process.exit(key ? 0 : 1);
}

if (key === "list") {
  listApps();
} else {
  build(key, opts).catch((err) => {
    console.error(`❌ build ไม่สำเร็จ: ${err.message}`);
    process.exit(1);
  });
}
