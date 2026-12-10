/**
 * TKT Water Smart System - เซิร์ฟเวอร์ชั่วคราวบนเครื่องนี้ (ใช้ระหว่างยังไม่มี server จริงตาม CLAUDE.md หัวข้อ 4)
 *
 * - เสิร์ฟหน้าเว็บในโฟลเดอร์ web/  → http://localhost:8787 — ทุกหน้าต้องล็อกอิน (tools/auth.mjs) ยกเว้นหน้าล็อกอินและไฟล์ประกอบ
 * - เก็บเส้นท่อ (แอปสำรวจท่อ + วาดบนแผนที่) ลงไฟล์ data/pipe-lines.json แทน localStorage ของเบราว์เซอร์
 *   สำรองไฟล์เดิมวันละครั้งก่อนเขียนทับ → data/backup/pipe-lines-YYYY-MM-DD.json
 *
 * ใช้: node tools/local-server.mjs          (เฉพาะเครื่องนี้)
 *      node tools/local-server.mjs --lan    (ให้เครื่องอื่นในวง LAN เปิดได้ — ถ้าไม่ใช้ --https รหัสผ่านไม่ได้เข้ารหัสระหว่างทาง)
 *      node tools/local-server.mjs --https  (ใช้ใบรับรองจาก TKT_TLS_CERT / TKT_TLS_KEY หรือ data/tls/cert.pem + key.pem)
 *      --behind-proxy                       (อยู่หลัง proxy/tunnel ที่ทำ HTTPS ให้ — เชื่อ X-Forwarded-Proto ตอนเช็กที่มาของคำขอ + ตั้ง Secure ให้คุกกี้)
 * ไม่ต้องติดตั้งแพ็กเกจเพิ่ม (Node.js อย่างเดียว)
 *
 * API (ต้องล็อกอิน ยกเว้น /api/health และ /api/auth/*)
 *   GET /api/health       → { ok }
 *   GET /api/pipe-lines   → { ok, lines, updatedAt }
 *   PUT /api/pipe-lines   body { lines: [...] } → { ok, updatedAt }   (admin, staff)
 *   GET /api/customers/export → ทะเบียนผู้ใช้น้ำทั้งหมด (admin, staff — เก็บบันทึกกิจกรรมทุกครั้ง) ให้แอปเจ้าหน้าที่ใช้ออฟไลน์
 *   POST /api/readings/sync { records:{…} } → { ok, records, accepted, rejected }   ซิงก์เลขมิเตอร์รวมทีละรายการ (admin, collector)
 *   GET /api/doc/<name>   → { ok, data, updatedAt }   เอกสาร JSON ที่ใช้ร่วมกันทุกเครื่อง (ชื่อตาม DOCS เท่านั้น)
 *   PUT /api/doc/<name>   body { data: {...} } → { ok, updatedAt }   → data/<name>.json (สิทธิ์ตาม DOCS)
 *   /api/auth/*, /api/admin/* ดู tools/auth.mjs
 *   GET  /api/collect                         ใบเสร็จ/ใบนำส่ง/ใบแจ้งหนี้ที่พิมพ์แล้ว (admin, collector, director) — tools/collect.mjs
 *   POST /api/collect/receipts                { memberCode, period, method } ออกใบเสร็จ (admin, collector)
 *   POST /api/payments/notify                 { txnId, ref1, ref2, amount } ธนาคาร/ผู้ให้บริการแจ้งยอดโอน (Bill Payment) → ออกใบเสร็จ "โอน" ตัดยอดอัตโนมัติ — header X-Webhook-Secret = env TKT_PAY_WEBHOOK_SECRET (ไม่ตั้ง = ปิด)
 *   POST /api/collect/receipts/cancel         { no, reason }  (admin, collector — ก่อนนำส่ง)
 *   POST /api/collect/remittances             { receipts:[no…], position } สร้างใบนำส่งเงิน (admin, collector)
 *   POST /api/collect/remittances/cancel      { no, reason }  (admin)
 *   POST /api/collect/printed                 { keys:["<member>|<period>"…] } บันทึกว่าพิมพ์ใบแจ้งหนี้แล้ว (admin, collector)
 *   POST /api/collect/settings                รหัสบัญชี/คำนำหน้าเลข/เลขถัดไป (admin)
 *   GET  /api/collect/export.csv?kind=receipts|remittances   ส่งออก CSV (ไม่มีชื่อ-ที่อยู่)
 *   POST /api/collect/google                  { url, token } ตั้งค่าสำรองขึ้น Google Sheet (admin) · { test:true } ส่งทันที
 *
 * สิทธิ์ของแต่ละบทบาท (ROLES ด้านล่าง): admin = ผู้ดูแลระบบ ทุกส่วน · director = ผู้อำนวยการ ดูจัดเก็บ + แดชบอร์ดแผนที่ (ดูอย่างเดียว) ·
 *   collector = เจ้าหน้าที่จัดเก็บ แอปเจ้าหน้าที่ + แอปจดมิเตอร์ + จัดเก็บค่าน้ำ + รับชำระเงินในแอปจดมิเตอร์ ·
 *   staff = เจ้าหน้าที่ทั่วไป แอปเจ้าหน้าที่ + แอปจดมิเตอร์ (จดเลข/พิกัด/แจ้งมิเตอร์เสีย) — รับชำระเงินไม่ได้ · user = ผู้ใช้น้ำ แอปผู้ใช้น้ำเท่านั้น
 *   คุมที่ PAGE_ROLES + การเขียนแต่ละ API (รับเงิน = COLLECT_WRITERS)
 * สำรองข้อมูลทุกวัน: คัดลอกไฟล์ใน data/ ทั้งหมด → data/backup/daily/YYYY-MM-DD/ (เก็บ 90 วัน) + ส่งยอดจัดเก็บขึ้น Google Sheet ถ้าตั้งไว้
 */

import http from "node:http";
import https from "node:https";
import vm from "node:vm";
import { promises as fs, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { createAuth } from "./auth.mjs";
import { createCentralAuth } from "./central-auth.mjs";
import { createCollect, METHODS } from "./collect.mjs";
import { hasApp, homeFor } from "./apps.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = path.join(ROOT, "web");
const DIST = path.join(ROOT, "dist");
const DATA = process.env.TKT_DATA_DIR ? path.resolve(process.env.TKT_DATA_DIR) : path.join(ROOT, "data");
const LINES_FILE = path.join(DATA, "pipe-lines.json");
const BACKUP = path.join(DATA, "backup");
const PORT = Number(process.env.PORT) || 8787;
const LAN = process.argv.includes("--lan");
const HTTPS = process.argv.includes("--https");
const BEHIND_PROXY = process.argv.includes("--behind-proxy");
const MAX_BODY = 5 * 1024 * 1024;
const STARTED_AT = new Date().toISOString();
// รุ่นของโค้ดที่รันอยู่ (บรรทัดแรกของไฟล์ VERSION ที่สคริปต์ deploy เขียนไว้ — เปลี่ยนทุกครั้งที่ deploy) · ไม่มีไฟล์ = เวลาเริ่มเซิร์ฟเวอร์
// หน้าเว็บเทียบค่านี้จาก GET /api/health (js/app-update.js) เพื่อแจ้งให้รีเฟรชเมื่อมีรุ่นใหม่
const APP_VERSION = (() => { try { return readFileSync(path.join(ROOT, "VERSION"), "utf8").split("\n")[0].trim().slice(0, 120) || STARTED_AT; } catch (e) { return STARTED_AT; } })();
// ตั้งค่ารับชำระเงิน (เลข PromptPay / Biller ID) + บันทึกรับชำระ — ไม่เก็บใน git (data/ อยู่ใน .gitignore)
// readings = เลขมิเตอร์ที่เจ้าหน้าที่จด (js/readings.js)
// cash-claims = เงินสดที่เจ้าหน้าที่แจ้งว่าเก็บหน้างาน (js/cash-claims.js) — staff เพิ่มได้เฉพาะรายการ pending, ยืนยัน/ปฏิเสธได้เฉพาะ admin/finance (ดู claimsAllowed)
const DOCS = { "payment-settings": ["admin"], "payments": ["admin", "collector"], "readings": ["admin", "collector", "staff"], "cash-claims": ["admin", "collector"],
  "org-settings": ["admin"],   // ข้อมูลหน่วยงานที่นำระบบไปใช้ (js/org.js) — ผู้ดูแลแก้ได้ ทุกคนที่ล็อกอินอ่านได้
  "meter-geo": ["admin", "collector", "staff"],     // meter-geo = พิกัดมิเตอร์ที่เจ้าหน้าที่บันทึกตอนจด (js/meter-geo.js) ใช้ปักจุดบนแผนที่ประปา
  "meter-issues": ["admin", "collector", "staff"] }; // meter-issues = แจ้งมิเตอร์เสียจากแอปจดมิเตอร์ (web/meter/)

// พิกัดต้องเป็นตัวเลขจริงในช่วงโลก (กันข้อมูลขยะ/ฝัง HTML ในเอกสารที่หน้าแผนที่นำไปแสดง)
function validMeterGeo(data) {
  const r = data && data.records;
  if (!r || typeof r !== "object" || Array.isArray(r)) return false;
  const keys = Object.keys(r);
  if (keys.length > 20000) return false;
  return keys.every(k => {
    const v = r[k];
    return k.length <= 40 && v && typeof v === "object" && v.memberCode === k &&
      Number.isFinite(v.lat) && v.lat >= -90 && v.lat <= 90 && Number.isFinite(v.lng) && v.lng >= -180 && v.lng <= 180 &&
      (v.acc == null || (Number.isFinite(v.acc) && v.acc >= 0 && v.acc < 100000));
  });
}

// แจ้งมิเตอร์เสีย (web/meter/meter.js) — key "<เลขสมาชิก>|<รอบ YYYY-MM>"
const ISSUE_REASONS = new Set(["broken_face", "stopped", "leak", "not_found", "other"]);
function validMeterIssues(data) {
  const r = data && data.records;
  if (!r || typeof r !== "object" || Array.isArray(r)) return false;
  const keys = Object.keys(r);
  if (keys.length > 20000) return false;
  const str = (v, n) => v == null || (typeof v === "string" && v.length <= n);
  return keys.every(k => {
    const v = r[k], m = /^([^|]{1,40})\|(\d{4}-\d{2})$/.exec(k);
    return m && v && typeof v === "object" && v.memberCode === m[1] && v.period === m[2] && ISSUE_REASONS.has(v.reason) &&
      ["open", "fixed"].includes(v.status) && str(v.note, 200) && str(v.memberName, 120) && str(v.meterNo, 40) && str(v.houseNo, 40) &&
      str(v.villageKey, 8) && str(v.by, 64) && str(v.fixedBy, 64) && typeof v.at === "string" && v.at.length <= 40 && Number.isFinite(Date.parse(v.at)) &&
      (v.lat == null || (Number.isFinite(v.lat) && Math.abs(v.lat) <= 90 && Number.isFinite(v.lng) && Math.abs(v.lng) <= 180));
  });
}

// staff ห้ามยืนยัน/ปฏิเสธ แก้รายการที่ตัดสินแล้ว หรือลบรายการ — กันเจ้าหน้าที่ "ยืนยันรับเงิน" ให้ตัวเอง
function claimsAllowed(role, existing, incoming) {
  if (role === "admin" || role === "collector") return true;
  const was = (existing && existing.claims) || {}, now = (incoming && incoming.claims) || {};
  if (typeof now !== "object" || Array.isArray(now)) return false;
  for (const k of Object.keys(was)) if (!Object.hasOwn(now, k)) return false;
  for (const [k, v] of Object.entries(now)) {
    if (JSON.stringify(was[k]) === JSON.stringify(v)) continue;
    if (!v || v.status !== "pending") return false;
    if (was[k] && was[k].status !== "pending") return false;
  }
  return true;
}
const PIPE_WRITERS = ["admin", "collector", "staff"];

// ---- ซิงก์เลขมิเตอร์: ตรวจรูปแบบรายการ + ต่อคิว read-merge-write (กันสองคำขอแย่งกันอ่าน-เขียนไฟล์เดียวกัน) ----
const READING_KEY = /^([^|]{1,40})\|(\d{4}-\d{2})$/;
const isNum = v => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e9;
const isIso = v => typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v));
const shortText = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
function cleanReading(key, r, user) {
  const m = READING_KEY.exec(key);
  if (!m || !r || typeof r !== "object" || Array.isArray(r)) return null;
  if (r.memberCode !== m[1] || r.period !== m[2]) return null;
  if (!isNum(r.prev) || !isNum(r.reading) || !isNum(r.usage) || !isNum(r.total) || !isIso(r.updatedAt) || !isIso(r.at)) return null;
  const baseline = r.baseline === true;
  if (!baseline && r.reading < r.prev) return null;   // เลขครั้งนี้น้อยกว่าครั้งก่อน (ยกเว้นเลขตั้งต้น) ไม่รับ
  return {
    memberCode: m[1], memberName: shortText(r.memberName, 120), meterNo: shortText(r.meterNo, 40), period: m[2],
    prev: r.prev, reading: r.reading, usage: r.usage, total: r.total, ...(baseline ? { baseline: true } : {}),
    at: r.at, updatedAt: r.updatedAt, by: shortText(r.by, 64) || user.username
  };
}
let readingsChain = Promise.resolve();
const readingsLock = fn => (readingsChain = readingsChain.catch(() => {}).then(fn));
// แอปมือถือ (Capacitor) เรียกจาก origin เหล่านี้ — รับเฉพาะคำขอที่ส่ง Authorization: Bearer (ไม่รับคุกกี้ข้ามที่มา)
const APP_ORIGINS = new Set(["https://localhost", "http://localhost", "capacitor://localhost"]);
const CUSTOMERS_FILE = path.join(WEB, "js", "customers.js");

// ไฟล์ที่เปิดได้โดยไม่ล็อกอิน — ที่เหลือต้องล็อกอินทั้งหมด (เช่น js/customers.js มีชื่อ-ที่อยู่ผู้ใช้น้ำจริง)
// meter/(manifest|sw|ไอคอน) = แอปจดมิเตอร์ (PWA): เบราว์เซอร์ดึงโดยไม่ส่งคุกกี้ ต้องเปิดได้ก่อนล็อกอิน (ไม่มีข้อมูลลับ)
const PUBLIC_FILE = /^\/(login\.html|js\/login\.js|js\/maintenance\.js|css\/login\.css|images\/|vendor\/|meter\/(manifest\.webmanifest|sw\.js|icon(-\d+)?\.(svg|png))$)/;
const ADMIN_FILE = /^\/(admin\.html|js\/admin\.js|css\/admin\.css)$/;   // หน้าจัดการผู้ใช้ของโหมดล็อกอินในเครื่อง (เฉพาะแอดมิน)
// หน้าเว็บที่แต่ละบทบาทเปิดได้ (admin เปิดได้ทุกหน้า) — หน้า "/" (index.html) แยกตาม ?app=staff
const PAGE_ROLES = {
  "/collect.html": ["collector", "director"],
  "/index.html": ["director"],          // แดชบอร์ดรวม + แผนที่
  "/index.html?staff": ["collector", "staff"],   // แอปเจ้าหน้าที่บนเว็บ (/?app=staff)
  "/meter/index.html": ["collector", "staff"]    // แอปจดมิเตอร์หน้าเดียว (web/meter/ — ตัวอักษรใหญ่ ใช้ง่าย)
};
// หน้าที่ต้องมีสิทธิ์ "ระบบ" ของตัวเองด้วย (ผู้ดูแลกำหนดรายคนที่ Log in by Toe — ดู tools/apps.mjs) · smartwork/ และ toenews/ ตรวจใน handleStatic
const PAGE_APP = { "/collect.html": "tkt-collect", "/index.html": "tkt-water" };
// หน้าแรกของแต่ละบทบาท (เปิดหน้าที่ไม่มีสิทธิ์ = พาไปที่นี่)
const HOME = { admin: "/", collector: "/collect.html", director: "/collect.html", staff: "/meter/", user: "/dist/user/" };
const COLLECT_WRITERS = ["admin", "collector"];
// รับเงินได้ไหม: ผู้ดูแลได้เสมอ · ผู้ใช้น้ำไม่ได้ · นอกนั้นดูค่าที่ผู้ดูแลตั้งรายคน (user.canPay true/false) ถ้าไม่ได้ตั้ง = ตามบทบาท (จัดเก็บ)
const canPay = u => !!u && (u.role === "admin" || (u.role !== "user" && (u.canPay === true || (u.canPay !== false && COLLECT_WRITERS.includes(u.role) && hasApp(u, "tkt-collect")))));
const COLLECT_READERS = ["admin", "collector", "director"];

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".geojson": "application/geo+json",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".eot": "application/vnd.ms-fontobject",
  ".wasm": "application/wasm", ".otf": "font/otf", ".bin": "application/octet-stream", ".frag": "text/plain; charset=utf-8"   // ไฟล์ของเว็บแอป Flutter (Toe News)
};
const SECURITY_HEADERS = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" };

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SECURITY_HEADERS, ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

async function readLines() {
  try {
    const data = JSON.parse(await fs.readFile(LINES_FILE, "utf8"));
    return { lines: Array.isArray(data.lines) ? data.lines : [], updatedAt: data.updatedAt || null };
  } catch (e) {
    if (e.code === "ENOENT") return { lines: [], updatedAt: null };
    throw e;
  }
}

function validLines(lines) {
  return Array.isArray(lines) && lines.every(l =>
    l && typeof l.id === "string" && Array.isArray(l.points) && Array.isArray(l.segments) &&
    l.points.every(p => Number.isFinite(p.lat) && Number.isFinite(p.lng)));
}

// สำรองไฟล์เดิมวันละครั้ง แล้วเขียนไฟล์ชั่วคราวก่อนเปลี่ยนชื่อ กันไฟล์เสียถ้าไฟดับกลางทาง
const writeChains = new Map();
function writeJson(file, content) {
  const run = (writeChains.get(file) || Promise.resolve()).catch(() => {}).then(() => writeJsonNow(file, content));
  writeChains.set(file, run);
  run.catch(() => {}).finally(() => { if (writeChains.get(file) === run) writeChains.delete(file); });
  return run;
}
async function writeJsonNow(file, content) {
  await fs.mkdir(BACKUP, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const backup = path.join(BACKUP, `${path.basename(file, ".json")}-${day}.json`);
  try { await fs.copyFile(file, backup, fs.constants.COPYFILE_EXCL); } catch (e) { /* ไม่มีไฟล์เดิม หรือสำรองของวันนี้แล้ว */ }
  const updatedAt = new Date().toISOString();
  const tmp = file + ".tmp";
  await fs.writeFile(tmp, JSON.stringify({ updatedAt, ...content }, null, 2));
  await fs.rename(tmp, file);
  return updatedAt;
}

const writeLines = lines => writeJson(LINES_FILE, { lines });
const docFile = name => path.join(DATA, `${name}.json`);

async function readDoc(name) {
  try {
    const d = JSON.parse(await fs.readFile(docFile(name), "utf8"));
    return { data: d.data ?? null, updatedAt: d.updatedAt || null };
  } catch (e) {
    if (e.code === "ENOENT") return { data: null, updatedAt: null };
    throw e;
  }
}

// ลำดับปุ่มแอปบนหัวเว็บของแต่ละผู้ใช้ (web/js/appbar.js) — ตามบัญชีข้ามเครื่อง · data/appbar-prefs.json { users: { <id ผู้ใช้>: { order:[คีย์แอป…], at } } }
// เก็บเฉพาะรายการคีย์สั้น ๆ (ไม่ใช่ข้อมูลส่วนบุคคลอื่น) · ผู้ใช้แก้ได้เฉพาะของตัวเอง
const PREFS_FILE = path.join(DATA, "appbar-prefs.json");
let prefsCache = null;
async function loadPrefs() {
  if (prefsCache) return prefsCache;
  try { prefsCache = JSON.parse(await fs.readFile(PREFS_FILE, "utf8")).users || {}; }
  catch (e) { if (e.code !== "ENOENT") console.error("อ่าน appbar-prefs.json ไม่ได้ (เริ่มใหม่):", e.message); prefsCache = {}; }
  return prefsCache;
}
const prefsKey = user => String(user.id || user.username);
const cleanOrder = v => (Array.isArray(v) && v.length <= 20 && v.every(k => typeof k === "string" && /^[a-z0-9_-]{1,32}$/.test(k)) ? [...new Set(v)] : null);

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", c => {
      size += c.length;
      if (size > limit) { reject(new Error("too large")); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

// ทะเบียนผู้ใช้น้ำจริง (web/js/customers.js เป็นออบเจ็กต์ JS ไม่ใช่ JSON จึงอ่านด้วย vm) — เสิร์ฟให้เฉพาะคนที่ล็อกอินแล้วผ่าน API
// แก้ทะเบียนแล้ว (รัน tools/import-customers.mjs) ต้องเปิดเซิร์ฟเวอร์ใหม่เพื่อโหลดชุดใหม่
const customers = { items: [], total: 0, importedAt: null, system: null };
const customerByCode = new Map();
try {
  const sandbox = { window: {} };
  vm.runInNewContext(await fs.readFile(CUSTOMERS_FILE, "utf8"), sandbox, { timeout: 2000 });
  const c = sandbox.window.TKTCustomers;
  if (c && Array.isArray(c.items)) Object.assign(customers, { items: c.items, total: c.total ?? c.items.length, importedAt: c.importedAt || null, system: c.source?.system || null });
} catch (e) {
  if (e.code !== "ENOENT") console.error("อ่านทะเบียนผู้ใช้น้ำไม่ได้:", e.message);
}
customers.items.forEach(c => customerByCode.set(c.memberCode, c));

// บัญชีใช้โค้ดเดียวกับระบบล็อกอินกลาง (Log in by Toe): บทบาท admin/collector/director = เจ้าหน้าที่ · user = ผู้ใช้น้ำ (ผูกกับเลขสมาชิกด้วยรหัสสิทธิ์ที่ผู้ดูแลเจนให้)
// สมัครบัญชีเองปิดไว้ (เปิดได้ด้วย TKT_REGISTRATION=on เฉพาะเซิร์ฟเวอร์ทดสอบ) · รหัสสิทธิ์ผูกเลขสมาชิกต้องมีทะเบียน (member) ถึงจะเจนได้
const ROLES = { staff: "เจ้าหน้าที่ทั่วไป", collector: "เจ้าหน้าที่จัดเก็บ", director: "ผู้อำนวยการ", admin: "ผู้ดูแลระบบ", user: "ผู้ใช้น้ำ" };
const SYSTEMS = { "tkt-water": "ระบบประปาอัจฉริยะ (TKT Water)" };
const authLocal = () => createAuth({
  dataDir: DATA, writeJson, readBody, send, roles: ROLES, systems: SYSTEMS, legacyRoles: { finance: "collector" }, canPay,
  registration: { enabled: process.env.TKT_REGISTRATION === "on", role: "user" },
  member: code => customerByCode.get(code), trustProxy: BEHIND_PROXY,
  info: () => ({ server: { lan: LAN, https: HTTPS || BEHIND_PROXY, port: PORT, startedAt: STARTED_AT, node: process.version } })
});
// โหมดล็อกอิน: TKT_AUTH=central → ใช้ระบบล็อกอินกลางของหน่วยงาน (ไม่มีบัญชี/รหัสผ่านของตัวเอง)
//              ไม่ตั้ง หรือ TKT_AUTH=local → บัญชีของระบบเอง (tools/auth.mjs) สำหรับ อปท. อื่นที่นำเฉพาะระบบประปาไปใช้
const AUTH_MODE = (process.env.TKT_AUTH || "local").toLowerCase();
if (!["local", "central"].includes(AUTH_MODE)) { console.error(`TKT_AUTH ต้องเป็น local หรือ central (ได้ "${AUTH_MODE}")`); process.exit(1); }
const auth = AUTH_MODE === "central"
  ? createCentralAuth({
      dataDir: DATA, readBody, send, roles: ROLES, member: code => customerByCode.get(code), trustProxy: BEHIND_PROXY,
      centralInternal: process.env.TKT_CENTRAL_INTERNAL, centralPublic: process.env.TKT_CENTRAL_PUBLIC,
      publicUrl: process.env.TKT_PUBLIC_URL, secret: process.env.TKT_SSO_SECRET, ...(process.env.TKT_SSO_CLIENT ? { clientId: process.env.TKT_SSO_CLIENT } : {})
    })
  : authLocal();
const refOf = c => String(c).toUpperCase().replace(/[^0-9A-Z]/g, "");
const customerByRef = new Map(customers.items.map(c => [refOf(c.memberCode), c]));
const collect = createCollect({ dataDir: DATA, writeJson, readDoc, member: code => customerByCode.get(code), memberByRef: ref => customerByRef.get(ref), audit: auth.audit });

// ---------------------------------------------------------------------------
// สำรองข้อมูลรายวัน + ส่งยอดจัดเก็บขึ้น Google Sheet
// ---------------------------------------------------------------------------
const DAILY = path.join(BACKUP, "daily");
const GOOGLE_FILE = path.join(DATA, "google-sheet.json");   // { url, token } ของ Apps Script (tools/google-sheet-backup.gs) — ไม่อยู่ใน git
const KEEP_DAYS = 90;

async function dailyBackup() {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
  const dir = path.join(DAILY, day);
  try { await fs.access(dir); return null; } catch (e) { /* วันนี้ยังไม่ได้สำรอง */ }
  const tmp = dir + ".tmp";
  await fs.rm(tmp, { recursive: true, force: true });
  await fs.mkdir(tmp, { recursive: true });
  let n = 0;
  for (const e of await fs.readdir(DATA, { withFileTypes: true })) {
    if (e.isFile() && /\.(json|jsonl)$/i.test(e.name)) { await fs.copyFile(path.join(DATA, e.name), path.join(tmp, e.name)); n++; }
  }
  await fs.rename(tmp, dir);   // ครบทั้งชุดแล้วค่อยใช้ชื่อจริง (ไฟดับกลางทาง = พรุ่งนี้ทำใหม่)
  const cutoff = Date.now() - KEEP_DAYS * 86_400_000;
  for (const d of await fs.readdir(DAILY)) {
    const t = Date.parse(d);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && t < cutoff) await fs.rm(path.join(DAILY, d), { recursive: true, force: true });
  }
  console.log(`สำรองข้อมูลประจำวัน ${n} ไฟล์ → ${dir}`);
  return { day, files: n };
}

async function readGoogle() {
  try { return JSON.parse(await fs.readFile(GOOGLE_FILE, "utf8")); } catch (e) { return null; }
}
let lastGoogle = { at: null, ok: null, error: null, sent: 0 };
let googleBusy = false;
async function pushGoogle(all = false) {
  const g = await readGoogle();
  if (!g || !g.url || googleBusy) return lastGoogle;
  googleBusy = true;
  try {
    const rows = collect.exportRows(!all);
    if (!rows.receipts.length && !rows.remittances.length) return (lastGoogle = { ...lastGoogle, at: new Date().toISOString(), ok: true, error: null, sent: 0 });
    const r = await fetch(g.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ token: g.token, ...rows }), redirect: "follow", signal: AbortSignal.timeout(30_000) });
    const out = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
    if (!out.ok) throw new Error(out.error || "ส่งไม่สำเร็จ");
    await collect.markSent(rows);
    lastGoogle = { at: new Date().toISOString(), ok: true, error: null, sent: rows.receipts.length + rows.remittances.length };
  } catch (e) {
    lastGoogle = { at: new Date().toISOString(), ok: false, error: String(e.message || e).slice(0, 200), sent: 0 };
    console.error("ส่งขึ้น Google Sheet ไม่สำเร็จ:", lastGoogle.error);
  } finally {
    googleBusy = false;
  }
  return lastGoogle;
}

const csvCell = v => { const s = String(v ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function toCsv(rows) {
  if (!rows.length) return "﻿";
  const cols = Object.keys(rows[0]);
  return "﻿" + [cols.join(","), ...rows.map(r => cols.map(c => csvCell(r[c])).join(","))].join("\r\n");
}

async function handleCollect(req, res, url, user) {
  const p = url.pathname;
  const payOnly = req.method === "POST" && p === "/api/collect/receipts" && canPay(user);   // ออกใบเสร็จ: ตามสิทธิ์รับเงินรายคน (แอปจดมิเตอร์ใช้ทางนี้)
  if (!payOnly && (!COLLECT_READERS.includes(user.role) || !hasApp(user, "tkt-collect"))) return send(res, 403, { ok: false, error: "forbidden" });
  if (req.method === "GET" && p === "/api/collect") {
    const g = await readGoogle();
    return send(res, 200, { ok: true, ...collect.view(), google: { configured: !!(g && g.url), last: lastGoogle } });
  }
  if (req.method === "GET" && p === "/api/collect/export.csv") {
    const kind = url.searchParams.get("kind") === "remittances" ? "remittances" : "receipts";
    await auth.audit("collect_export", req, { kind }, user);
    return send(res, 200, toCsv(collect.exportRows(false)[kind]), {
      "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="tkt-${kind}-${new Date().toISOString().slice(0, 10)}.csv"`
    });
  }
  if (req.method !== "POST") return send(res, 405, { ok: false });
  let body;
  try { body = JSON.parse(await readBody(req)) || {}; } catch (e) { return send(res, 400, { ok: false, error: "bad request" }); }
  const adminOnly = ["/api/collect/unmatched/resolve", "/api/collect/unmatched/issue", "/api/collect/remittances/cancel", "/api/collect/settings", "/api/collect/google"];
  if (p === "/api/collect/receipts" ? !canPay(user) : (!COLLECT_WRITERS.includes(user.role) || !hasApp(user, "tkt-collect") || (adminOnly.includes(p) && user.role !== "admin"))) return send(res, 403, { ok: false, error: "forbidden" });
  let r;
  if (p === "/api/collect/receipts") r = await collect.issueReceipt(body, user, req);
  else if (p === "/api/collect/receipts/cancel") r = await collect.cancelReceipt(String(body.no || ""), body, user, req);
  else if (p === "/api/collect/remittances") r = await collect.createRemittance(body, user, req);
  else if (p === "/api/collect/remittances/cancel") r = await collect.cancelRemittance(String(body.no || ""), body, user, req);
  else if (p === "/api/collect/unmatched/issue") r = await collect.issueFromUnmatched(body, user, req);
  else if (p === "/api/collect/unmatched/resolve") r = await collect.resolveUnmatched(body, user, req);
  else if (p === "/api/collect/printed") r = await collect.markPrinted(body, user);
  else if (p === "/api/collect/settings") r = await collect.saveSettings(body, user, req);
  else if (p === "/api/collect/google") {
    if (body.url !== undefined) {
      const u = String(body.url || "").trim();
      if (u && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u)) return send(res, 400, { ok: false, error: "ต้องเป็นลิงก์ Web app ของ Apps Script (https://script.google.com/macros/s/…/exec)" });
      const token = String(body.token || "").trim();
      if (u && token.length < 16) return send(res, 400, { ok: false, error: "รหัสลับต้องยาวอย่างน้อย 16 ตัว" });
      if (u) await writeJson(GOOGLE_FILE, { url: u, token }); else await fs.rm(GOOGLE_FILE, { force: true });
      await auth.audit("google_sheet_settings", req, { configured: !!u }, user);   // ไม่บันทึกรหัสลับ
    }
    r = { status: 200, last: body.test ? await pushGoogle(!!body.all) : lastGoogle };
  }
  else return send(res, 404, { ok: false, error: "not found" });
  if (r.status !== 200) return send(res, r.status, { ok: false, error: r.error });
  if (p === "/api/collect/remittances") pushGoogle();   // ส่งยอดนำส่งขึ้น Google ทันที (ไม่รอ)
  const { status, ...rest } = r;
  return send(res, 200, { ok: true, ...rest });
}

async function handleApi(req, res, url) {
  if (url.pathname === "/api/health") return send(res, 200, { ok: true, version: APP_VERSION });
  // รับเฉพาะหน้าที่เปิดจากเซิร์ฟเวอร์นี้เอง กับแอปมือถือ — เว็บอื่น (รวมถึงพอร์ตอื่นบน localhost และหน้า file://) เรียก API ไม่ได้
  const origin = req.headers.origin;
  if (origin && !auth.sameOrigin(req)) {
    if (!APP_ORIGINS.has(origin)) return send(res, 403, { ok: false, error: "origin not allowed" });
    // ไม่ส่ง Allow-Credentials: แอปใช้ Bearer token ส่งเอง เบราว์เซอร์ไม่แนบคุกกี้ให้
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") return send(res, 204, "");
  if (await auth.handle(req, res, url)) return;

  // จุดรับแจ้งยอดโอนจากธนาคาร/ผู้ให้บริการชำระเงิน → ตัดยอดอัตโนมัติ — ยืนยันตัวตนด้วยรหัสลับ (TKT_PAY_WEBHOOK_SECRET) ไม่ใช้คุกกี้ล็อกอิน
  if (url.pathname === "/api/payments/notify") {
    const secret = process.env.TKT_PAY_WEBHOOK_SECRET || "";
    if (secret.length < 16) return send(res, 503, { ok: false, error: "ยังไม่ได้เปิดใช้ (ตั้ง TKT_PAY_WEBHOOK_SECRET อย่างน้อย 16 ตัวอักษร)" });
    if (req.method !== "POST") return send(res, 405, { ok: false });
    const given = Buffer.from(String(req.headers["x-webhook-secret"] || "")), want = Buffer.from(secret);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return send(res, 401, { ok: false, error: "unauthorized" });
    let body;
    try { body = JSON.parse(await readBody(req)) || {}; } catch (e) { return send(res, 400, { ok: false, error: "bad request" }); }
    const r = await collect.settleFromBank(body, req);
    return send(res, r.status, r.status === 200 ? { ok: true, duplicate: !!r.duplicate, receiptNo: r.receipt ? r.receipt.no : null } : { ok: false, error: r.error });
  }

  const user = auth.currentUser(req);
  if (!user) return send(res, 401, { ok: false, error: "login required" });
  // ผู้ใช้น้ำ: อ่านบัญชีรับเงินเพื่อสร้าง QR ได้อย่างเดียว (เลขบัญชีนี้พิมพ์อยู่ใน QR ที่ทุกคนสแกนอยู่แล้ว) ที่เหลือปฏิเสธทั้งหมด
  if (user.role === "user" && !(req.method === "GET" && url.pathname === "/api/doc/payment-settings")) return send(res, 403, { ok: false, error: "forbidden" });

  if (url.pathname === "/api/prefs/appbar") {
    const prefs = await loadPrefs();
    if (req.method === "GET") return send(res, 200, { ok: true, order: prefs[prefsKey(user)]?.order || null });
    if (req.method === "PUT") {
      let body = null;
      try { body = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { ok: false, error: "bad request" }); }
      const order = body && body.order === null ? [] : cleanOrder(body && body.order);
      if (!order) return send(res, 400, { ok: false, error: "bad order" });
      if (order.length) prefs[prefsKey(user)] = { order, at: new Date().toISOString() }; else delete prefs[prefsKey(user)];   // ว่าง = กลับไปลำดับเริ่มต้น
      await writeJson(PREFS_FILE, { users: prefs });
      return send(res, 200, { ok: true, order: order.length ? order : null });
    }
    return send(res, 405, { ok: false, error: "method not allowed" });
  }

  if (url.pathname === "/api/customers/export" && req.method === "GET") {
    if (!["admin", "collector", "staff"].includes(user.role)) return send(res, 403, { ok: false, error: "forbidden" });
    await auth.audit("customers_export", req, { count: customers.items.length }, user);
    return send(res, 200, { ok: true, system: customers.system, importedAt: customers.importedAt, total: customers.total, items: customers.items });
  }


  if (url.pathname === "/api/pipe-lines") {
    if (req.method === "GET") return send(res, 200, { ok: true, ...(await readLines()) });
    if (req.method === "PUT") {
      if (!PIPE_WRITERS.includes(user.role)) return send(res, 403, { ok: false, error: "forbidden" });
      let body;
      try { body = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { ok: false, error: "bad request" }); }
      if (!validLines(body.lines)) return send(res, 400, { ok: false, error: "bad lines" });
      const updatedAt = await writeLines(body.lines);
      console.log(`${new Date().toLocaleTimeString("th-TH")} ${user.username} บันทึกเส้นท่อ ${body.lines.length} เส้น`);
      return send(res, 200, { ok: true, updatedAt });
    }
  }
  // ซิงก์เลขมิเตอร์ "รวมทีละรายการ" ที่เซิร์ฟเวอร์ — ปลอดภัยเมื่อหลายเครื่องซิงก์พร้อมกัน/กลับมาออนไลน์พร้อมกัน (เดิมเขียนทับทั้งเอกสาร ข้อมูลของอีกเครื่องอาจหาย)
  //   POST /api/readings/sync  { records: { "<member>|<period>": rec } } → { ok, records: <ทั้งหมดหลังรวม>, accepted, rejected, updatedAt }
  //   กฎ: รายการเดียวกัน ฉบับที่ updatedAt ใหม่กว่าชนะ (เท่ากัน = ใช้ของเซิร์ฟเวอร์) · รายการที่รูปแบบไม่ถูกต้องถูกปฏิเสธเป็นรายการ ไม่ล้มทั้งชุด
  if (url.pathname === "/api/readings/sync") {
    if (req.method !== "POST") return send(res, 405, { ok: false, error: "method not allowed" });
    if (!DOCS.readings.includes(user.role)) return send(res, 403, { ok: false, error: "forbidden" });
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { ok: false, error: "bad request" }); }
    const incoming = body && body.records;
    if (!incoming || typeof incoming !== "object" || Array.isArray(incoming) || Object.keys(incoming).length > 20000) return send(res, 400, { ok: false, error: "bad records" });
    const out = await readingsLock(async () => {
      const cur = await readDoc("readings");
      const records = ((cur.data || {}).records) || {};
      let accepted = 0, rejected = 0;
      const rejectedKeys = [];
      for (const [k, v] of Object.entries(incoming)) {
        const c = cleanReading(k, v, user);
        if (!c) { rejected++; if (rejectedKeys.length < 50) rejectedKeys.push(k); continue; }
        const old = records[k];
        if (!old || c.updatedAt > (old.updatedAt || "")) { records[k] = c; accepted++; }
      }
      let updatedAt = cur.updatedAt;
      if (accepted) updatedAt = await writeJson(docFile("readings"), { data: { ...(cur.data || {}), records } });
      return { records, accepted, rejected, rejectedKeys, updatedAt };
    });
    if (out.accepted) await auth.audit("readings_sync", req, { accepted: out.accepted, rejected: out.rejected }, user);
    return send(res, 200, { ok: true, ...out });
  }
  const doc = url.pathname.match(/^\/api\/doc\/([a-z-]+)$/);
  if (doc && Object.hasOwn(DOCS, doc[1])) {
    if (req.method === "GET") return send(res, 200, { ok: true, ...(await readDoc(doc[1])) });
    if (req.method === "PUT") {
      if (!DOCS[doc[1]].includes(user.role)) return send(res, 403, { ok: false, error: "forbidden" });
      let body;
      try { body = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { ok: false, error: "bad request" }); }
      if (!body || typeof body.data !== "object" || body.data === null || Array.isArray(body.data)) return send(res, 400, { ok: false, error: "bad data" });
      if (doc[1] === "meter-geo" && !validMeterGeo(body.data)) return send(res, 400, { ok: false, error: "bad geo" });
      if (doc[1] === "meter-issues" && !validMeterIssues(body.data)) return send(res, 400, { ok: false, error: "bad issues" });
      if (doc[1] === "org-settings" && (JSON.stringify(body.data).length > 500000 || (body.data.plants !== undefined && !Array.isArray(body.data.plants)))) return send(res, 400, { ok: false, error: "bad org" });
      if (doc[1] === "cash-claims" && !claimsAllowed(user.role, (await readDoc("cash-claims")).data, body.data)) return send(res, 403, { ok: false, error: "forbidden" });
      const updatedAt = await writeJson(docFile(doc[1]), { data: body.data });
      console.log(`${new Date().toLocaleTimeString("th-TH")} ${user.username} บันทึก ${doc[1]}`);
      await auth.audit(`doc_update`, req, { target: doc[1] }, user);
      return send(res, 200, { ok: true, updatedAt });
    }
  }
  if (url.pathname === "/api/collect" || url.pathname.startsWith("/api/collect/")) return handleCollect(req, res, url, user);
  return send(res, 404, { ok: false, error: "not found" });
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, "Cache-Control": "no-store", ...SECURITY_HEADERS });
  res.end();
}

async function handleStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch (e) { return send(res, 400, { ok: false }); }
  if (rel.includes("\0")) return send(res, 400, { ok: false });
  if (rel === "/meter") return redirect(res, "/meter/");   // แอปจดมิเตอร์ (ที่อยู่สั้นจำง่าย)
  if (rel.endsWith("/")) rel += "index.html";
  // /dist/<app>/ = แอปที่ build แล้วด้วย tools/build-app.mjs (ไว้ดูตัวอย่างก่อน build APK)
  const isDist = rel.startsWith("/dist/");
  const base = isDist ? DIST : WEB;
  const file = path.normalize(path.join(base, isDist ? rel.slice("/dist".length) : rel));
  if (!file.startsWith(base + path.sep)) return send(res, 403, { ok: false });

  // ตรวจสิทธิ์จาก path หลัง normalize และตัวพิมพ์เล็ก (Windows ไม่สนตัวพิมพ์ และ %2f รวมเป็น .. ได้หลังถอดรหัส)
  const safe = "/" + path.relative(WEB, file).replaceAll(path.sep, "/").toLowerCase();
  const isPublic = !isDist && PUBLIC_FILE.test(safe);
  if (!isPublic) {
    const user = auth.currentUser(req);
    const isPage = /\.html$/i.test(file);
    // ผู้ใช้น้ำเปิดได้เฉพาะแอปผู้ใช้น้ำที่ build แล้ว (/dist/user/ — ไม่มีทะเบียนผู้ใช้น้ำ ไม่มีหน้าหลังบ้าน) นอกนั้นห้าม; หน้าเว็บอื่นพากลับไปที่นั่น
    if (user && user.role === "user" && !(isDist && safe.startsWith("/../dist/user/"))) {
      return isPage ? redirect(res, "/dist/user/") : send(res, 403, { ok: false, error: "forbidden" });
    }
    if (!user) {
      if (isPage) return redirect(res, `/login.html?next=${encodeURIComponent(url.pathname + url.search)}`);
      return send(res, 401, { ok: false, error: "login required" });
    }
    if (ADMIN_FILE.test(safe) && user.role !== "admin") {
      if (isPage) return redirect(res, homeFor(user) || HOME[user.role] || "/");
      return send(res, 403, { ok: false, error: "forbidden" });
    }
    // หน้าเว็บ: แต่ละบทบาทเข้าได้เฉพาะส่วนของตัวเอง (admin ได้ทุกหน้า) — หน้าที่ไม่มีสิทธิ์พาไปหน้าแรกของบทบาทนั้น
    if (isPage && !isDist && user.role !== "admin") {
      const key = safe === "/index.html" && url.searchParams.get("app") === "staff" ? "/index.html?staff" : safe;
      if (!(PAGE_ROLES[key] || []).includes(user.role) || (PAGE_APP[key] && !hasApp(user, PAGE_APP[key]))) {
        const home = homeFor(user) || HOME[user.role] || "/login.html";
        return home === url.pathname + url.search ? send(res, 403, { ok: false, error: "forbidden" }) : redirect(res, home);
      }
    }
  }
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": isPublic ? "no-cache" : "no-store", ...SECURITY_HEADERS });
    res.end(data);
  } catch (e) {
    send(res, 404, { ok: false, error: "not found" });
  }
}

async function onRequest(req, res) {
  const url = new URL(req.url, "http://localhost");
  try {
    if (auth.handlePage && await auth.handlePage(req, res, url)) return;   // โหมดล็อกอินกลาง: /sso/login, /sso/callback
    if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else if (req.method === "GET") await handleStatic(req, res, url);
    else send(res, 405, { ok: false });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { ok: false, error: "server error" });
  }
}

async function tlsOptions() {
  const cert = process.env.TKT_TLS_CERT || path.join(DATA, "tls", "cert.pem");
  const key = process.env.TKT_TLS_KEY || path.join(DATA, "tls", "key.pem");
  try {
    return { cert: await fs.readFile(cert), key: await fs.readFile(key) };
  } catch (e) {
    console.error(`--https ต้องมีใบรับรอง: ไม่พบ ${cert} / ${key}\nวางไฟล์ cert.pem และ key.pem ไว้ที่ data/tls/ หรือตั้ง TKT_TLS_CERT / TKT_TLS_KEY (ดู CLAUDE.md หัวข้อ HTTPS)`);
    process.exit(1);
  }
}

const server = HTTPS ? https.createServer(await tlsOptions(), onRequest) : http.createServer(onRequest);

try {
  await auth.load();
  await collect.load();
} catch (e) {
  console.error(`อ่าน ${path.join(DATA, "users.json")} ไม่ได้ — ตรวจไฟล์หรือกู้จาก data/backup ก่อนเปิดเซิร์ฟเวอร์:`, e.message);
  process.exit(1);
}

// ทุกชั่วโมง: สำรองข้อมูลของวันนี้ (ถ้ายังไม่ได้ทำ) แล้วส่งรายการจัดเก็บที่ยังไม่ได้ส่งขึ้น Google Sheet
const housekeeping = () => dailyBackup().catch(e => console.error("สำรองข้อมูลประจำวันไม่สำเร็จ:", e.message)).then(() => pushGoogle());
setTimeout(housekeeping, 5_000);
setInterval(housekeeping, 3_600_000);

server.listen(PORT, LAN ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`TKT local server: ${HTTPS ? "https" : "http"}://localhost:${PORT}  (${LAN ? "เปิดให้เครื่องใน LAN" : "เฉพาะเครื่องนี้"}${HTTPS ? ", HTTPS" : ""})`);
  console.log(`ข้อมูลเก็บที่ ${DATA}`);
  if (!auth.hasUsers()) console.log(`ยังไม่มีบัญชีผู้ใช้ — เปิด ${HTTPS ? "https" : "http"}://localhost:${PORT} บนเครื่องนี้เพื่อสร้างบัญชีผู้ดูแลระบบ`);
  if (LAN && !HTTPS && !BEHIND_PROXY) console.log("โหมด LAN เป็น http: รหัสผ่านไม่ได้เข้ารหัสระหว่างทาง — ใช้ในวงที่เชื่อถือได้เท่านั้น");
  console.log(`ทะเบียนผู้ใช้น้ำ ${customers.items.length.toLocaleString("th-TH")} ราย${customers.items.length ? "" : " (ไม่พบ web/js/customers.js)"}`);
  console.log("ปิดหน้าต่างนี้ = หยุดเซิร์ฟเวอร์ (เส้นที่วาดตอนปิดจะเก็บในเบราว์เซอร์ก่อน แล้วส่งขึ้นเมื่อเปิดใหม่)");
  // --open: เปิดเบราว์เซอร์หลังเซิร์ฟเวอร์พร้อมแล้ว (ใช้กับ start-local-server.cmd)
  if (process.argv.includes("--open") && process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", `${HTTPS ? "https" : "http"}://localhost:${PORT}/`], { detached: true, stdio: "ignore" }).unref();
  }
});
server.on("error", e => {
  if (e.code === "EADDRINUSE") console.error(`พอร์ต ${PORT} ถูกใช้อยู่ — เซิร์ฟเวอร์อาจเปิดอยู่แล้วในหน้าต่างอื่น`);
  else console.error(e);
  process.exitCode = 1;
});
