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
 *   POST /api/members { op: add|edit|meter|cancel|restore, … } เพิ่ม/แก้/ยกเลิกผู้ใช้น้ำ (admin, collector) — tools/members.mjs
 *   GET  /api/members/history?code=                            ประวัติการแก้ของรายนั้น (admin, collector, director)
 *   GET /api/customers/export → ทะเบียนผู้ใช้น้ำทั้งหมด (admin, staff — เก็บบันทึกกิจกรรมทุกครั้ง) ให้แอปเจ้าหน้าที่ใช้ออฟไลน์
 *   POST /api/readings/sync { records:{…} } → { ok, records, accepted, rejected }   ซิงก์เลขมิเตอร์รวมทีละรายการ (admin, collector)
 *   GET /api/doc/<name>   → { ok, data, updatedAt }   เอกสาร JSON ที่ใช้ร่วมกันทุกเครื่อง (ชื่อตาม DOCS เท่านั้น)
 *   PUT /api/doc/<name>   body { data: {...} } → { ok, updatedAt }   → data/<name>.json (สิทธิ์ตาม DOCS)
 *   /api/auth/*, /api/admin/* ดู tools/auth.mjs
 *   GET  /api/collect                         ใบเสร็จ/ใบนำส่ง/ใบแจ้งหนี้ที่พิมพ์แล้ว (admin, collector, director) — tools/collect.mjs
 *   GET  /api/collect/arrears                  ยอดค้างยกมาจาก PrapaGo (ไม่มีชื่อ-ที่อยู่)
 *   POST /api/collect/import                   { arrears?, register? } อัปโหลดชุดซิงก์ PrapaGo (admin) → data/arrears.json, data/register.json
 *   POST /api/collect/receipts                { memberCode, period, method } ออกใบเสร็จ (admin, collector)
 *   POST /api/collect/receipts/cancel         { no, reason }  (admin, collector — ก่อนนำส่ง)
 *   POST /api/collect/remittances             { receipts:[no…], position } สร้างใบนำส่งเงิน (admin, collector)
 *   POST /api/collect/remittances/cancel      { no, reason }  (admin)
 *   POST /api/collect/printed                 { keys:["<member>|<period>"…] } บันทึกว่าพิมพ์ใบแจ้งหนี้แล้ว (admin, collector)
 *   POST /api/collect/settings                รหัสบัญชี/คำนำหน้าเลข/เลขถัดไป (admin)
 *   GET  /api/collect/export.csv?kind=receipts|remittances   ส่งออก CSV (ไม่มีชื่อ-ที่อยู่)
 *   POST /api/collect/google                  { url, token } ตั้งค่าสำรองขึ้น Google Sheet (admin) · { test:true } ส่งทันที
 *
 * สิทธิ์ของแต่ละบทบาท (ROLES ใน auth.mjs): admin = ผู้พัฒนาระบบ ทุกส่วน · collector = ฝ่ายจัดเก็บ แอปเจ้าหน้าที่ + จัดเก็บค่าน้ำ ·
 *   director = ผู้อำนวยการกองการประปา จัดเก็บค่าน้ำ + แดชบอร์ดแผนที่ + มอนิเตอร์ (ดูอย่างเดียว) — คุมที่ PAGE_ROLES + การเขียนแต่ละ API
 * สำรองข้อมูลทุกวัน: คัดลอกไฟล์ใน data/ ทั้งหมด → data/backup/daily/YYYY-MM-DD/ (เก็บ 90 วัน) + ส่งยอดจัดเก็บขึ้น Google Sheet ถ้าตั้งไว้
 */

import http from "node:http";
import https from "node:https";
import vm from "node:vm";
import { promises as fs, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createAuth } from "./auth.mjs";
import { createUsage } from "./usage.mjs";
import { createCentralAuth } from "./central-auth.mjs";
import { createCollect, METHODS } from "./collect.mjs";
import { createMembers } from "./members.mjs";
import { createKhn } from "./khanthonews.mjs";
import { hasApp, appOfPath, homeFor } from "./apps.mjs";
import { createAppStore } from "./appstore.mjs";
import { setupEmbeddedLogin } from "./embedded-login.mjs";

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
const khn = createKhn({ dataDir: DATA, log: (...a) => console.log(new Date().toLocaleTimeString("th-TH"), ...a) });   // Khanthonews: บอทไลน์ประชาสัมพันธ์ เก็บข้อมูลที่ data/khn/ (tools/khanthonews.mjs)
const STARTED_AT = new Date().toISOString();
// รุ่นของโค้ดที่รันอยู่ (บรรทัดแรกของไฟล์ VERSION ที่สคริปต์ deploy เขียนไว้ — เปลี่ยนทุกครั้งที่ deploy) · ไม่มีไฟล์ = เวลาเริ่มเซิร์ฟเวอร์
// หน้าเว็บเทียบค่านี้จาก GET /api/health (js/app-update.js) เพื่อแจ้งให้รีเฟรชเมื่อมีรุ่นใหม่
// ตัวตนของเซิร์ฟเวอร์ (กันทำงานผิดเครื่อง): ระบบเดียวมี 2 ชื่อ/2 เครื่อง — "TKT Water Smart System" จริงที่โรงนาตาล (Windows) และ "HydroPulse" ทดสอบบน DigitalOcean (Linux)
// TKT_ENV=prod|test ตั้งชัดเจนได้ · ไม่ตั้ง = Windows เป็น prod, อย่างอื่นเป็น test · เครื่องที่ไม่ใช่ prod จะมีแถบเตือน "ทดสอบ" ทุกหน้า (web/js/base.js)
const SERVER_ENV = ["prod", "test"].includes((process.env.TKT_ENV || "").toLowerCase()) ? process.env.TKT_ENV.toLowerCase() : "test";
const SERVER_NAME = (process.env.TKT_SERVER_NAME || (SERVER_ENV === "prod" ? "HydroPulse" : "HydroPulse (ทดสอบ)")).slice(0, 80);
const APP_VERSION = (() => { try { return readFileSync(path.join(ROOT, "VERSION"), "utf8").split("\n")[0].trim().slice(0, 120) || STARTED_AT; } catch (e) { return STARTED_AT; } })();
// ตั้งค่ารับชำระเงิน (เลข PromptPay / Biller ID) + บันทึกรับชำระ — ไม่เก็บใน git (data/ อยู่ใน .gitignore)
// readings = เลขมิเตอร์ที่เจ้าหน้าที่จด (js/readings.js)
// cash-claims = เงินสดที่เจ้าหน้าที่แจ้งว่าเก็บหน้างาน (js/cash-claims.js) — staff เพิ่มได้เฉพาะรายการ pending, ยืนยัน/ปฏิเสธได้เฉพาะ admin/finance (ดู claimsAllowed)
const DOCS = { "payment-settings": ["admin"], "payments": ["admin", "collector"], "readings": ["admin", "collector"], "cash-claims": ["admin", "collector"],
  "meter-geo": ["admin", "collector"],    // meter-geo = พิกัดมิเตอร์ที่เจ้าหน้าที่บันทึกตอนจด (js/meter-geo.js) ใช้ปักจุดบนแผนที่ประปา
  "meter-issues": ["admin", "collector"], // meter-issues = แจ้งมิเตอร์เสียจากแอปจดมิเตอร์ (web/meter/) → การ์ดในหน้าจัดเก็บ
  "village-areas": ["admin", "collector"], // village-areas = ขอบเขตหมู่บ้านที่วาดบนแผนที่แดชบอร์ด (js/village-areas.js)
  "valves": ["admin", "collector"],       // valves = พิกัดวาล์วน้ำบนเส้นท่อ (js/valves.js)
  "production": ["admin", "collector"] };  // production = มิเตอร์น้ำออกจากโรงผลิต (js/water-balance.js) ใช้คำนวณน้ำสูญเสียบนแดชบอร์ด

// ขอบเขตหมู่บ้าน: areas["TM1"|"NM12"…] = { poly: [[lat,lng],…] 3–500 จุด, updatedAt }
function validVillageAreas(data) {
  const a = data && data.areas;
  if (!a || typeof a !== "object" || Array.isArray(a) || Object.keys(a).length > 50) return false;
  const point = p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Math.abs(p[0]) <= 90 && Number.isFinite(p[1]) && Math.abs(p[1]) <= 180;
  return Object.entries(a).every(([k, v]) => /^[A-Z]{2}\d{1,2}$/.test(k) && v && Array.isArray(v.poly) && v.poly.length >= 3 && v.poly.length <= 500 && v.poly.every(point) &&
    (v.updatedAt == null || (typeof v.updatedAt === "string" && v.updatedAt.length <= 40)));
}

// วาล์วน้ำ: valves["V-xxxx"] = { lat, lng, type, status, name, note, lineId, pipeType, plant, createdAt, updatedAt }
function validValves(data) {
  const a = data && data.valves;
  if (!a || typeof a !== "object" || Array.isArray(a) || Object.keys(a).length > 5000) return false;
  const str = (v, n) => v == null || (typeof v === "string" && v.length <= n);
  return Object.entries(a).every(([k, v]) => /^V-[a-z0-9]{1,20}$/.test(k) && v &&
    Number.isFinite(v.lat) && Math.abs(v.lat) <= 90 && Number.isFinite(v.lng) && Math.abs(v.lng) <= 180 &&
    ["gate", "blowoff", "air", "check", "other"].includes(v.type) && ["open", "closed", "broken"].includes(v.status) &&
    str(v.name, 80) && str(v.note, 200) && str(v.lineId, 40) && str(v.pipeType, 40) && str(v.plant, 8) && str(v.createdAt, 40) && str(v.updatedAt, 40));
}

// มิเตอร์โรงผลิต: meters = [{id, name}] · records["<id>|<YYYY-MM>"] = ปริมาณของรอบนั้น (จากเลขมิเตอร์ครั้งก่อน/ครั้งนี้ หรือกรอกปริมาณตรง)
function validProduction(data) {
  const { meters, records } = data || {};
  if (!Array.isArray(meters) || meters.length > 30 || !records || typeof records !== "object" || Array.isArray(records) || Object.keys(records).length > 5000) return false;
  const id = v => typeof v === "string" && /^[a-z0-9-]{1,24}$/.test(v);
  const num = v => v == null || (Number.isFinite(v) && v >= 0 && v <= 1e12);
  if (!meters.every(m => m && id(m.id) && typeof m.name === "string" && m.name.trim() && m.name.length <= 80)) return false;
  return Object.entries(records).every(([k, v]) => v && id(v.meterId) && /^\d{4}-\d{2}$/.test(v.period) && k === `${v.meterId}|${v.period}` &&
    num(v.prev) && num(v.cur) && Number.isFinite(v.volume) && num(v.volume) && (v.by == null || (typeof v.by === "string" && v.by.length <= 64)) &&
    (v.at == null || (typeof v.at === "string" && v.at.length <= 40)));
}

// พิกัดต้องเป็นตัวเลขจริงในช่วงโลก (กันข้อมูลขยะ/ฝัง HTML ในเอกสารที่หน้าแผนที่นำไปแสดง)
// แจ้งมิเตอร์เสีย: key = "<เลขสมาชิก>|<YYYY-MM>" · อาการจากรายการที่กำหนด · สถานะ open/fixed · ข้อความสั้น (หน้าเว็บแสดงด้วย esc)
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
const PIPE_WRITERS = ["admin", "collector"];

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
// manifest.webmanifest + sw.js = เว็บแอปเจ้าหน้าที่ (PWA): เบราว์เซอร์ดึงโดยไม่ส่งคุกกี้ ต้องเปิดได้ก่อนล็อกอิน (ไม่มีข้อมูลลับ)
// js/base.js = ตัวช่วยคำนำหน้า /water ที่หน้าล็อกอินใช้ก่อนล็อกอิน (ไม่มีข้อมูลลับ) — ถ้ากันไว้ หน้าล็อกอินจะขึ้น "ติดต่อเซิร์ฟเวอร์ไม่ได้"
// meter/(manifest|sw|ไอคอน) = แอปจดมิเตอร์ (PWA) ด้วยเหตุผลเดียวกัน · ecopaw/(sw|app/manifest|icons) = EcoPaw (PWA) เช่นกัน
const PUBLIC_FILE = /^\/(login\.html|js\/login\.js|js\/maintenance\.js|js\/base\.js|css\/login\.css|images\/|vendor\/|manifest\.webmanifest$|sw\.js$|meter\/(manifest\.webmanifest|sw\.js|icon(-\d+)?\.(svg|png))$|ecopaw\/(sw\.js|app\/manifest\.webmanifest|icons\/[a-z0-9-]+\.png)$)/;
const ADMIN_FILE = /^\/(admin\.html|js\/admin\.js|css\/admin\.css)$/;   // หน้าจัดการผู้ใช้ของโหมดล็อกอินในเครื่อง (เฉพาะแอดมิน)
// หน้าเว็บที่แต่ละบทบาทเปิดได้ (admin เปิดได้ทุกหน้า) — หน้า "/" (index.html) แยกตาม ?app=staff
const PAGE_ROLES = {
  "/collect.html": ["collector", "director"],
  "/wsp.html": ["director"],
  "/index.html": ["director"],          // แดชบอร์ดรวม + แผนที่
  "/index.html?staff": ["collector"],   // แอปเจ้าหน้าที่บนเว็บ (/?app=staff)
  "/meter/index.html": ["collector"]    // แอปจดมิเตอร์หน้าเดียว (web/meter/ — ตัวอักษรใหญ่ ใช้ง่าย)
};
// หน้าที่ต้องมีสิทธิ์ "ระบบ" ของตัวเองด้วย (ผู้ดูแลกำหนดรายคนที่ Log in by Toe — ดู tools/apps.mjs) · smartwork/ และ toenews/ ตรวจใน handleStatic
const PAGE_APP = { "/collect.html": "tkt-collect", "/wsp.html": "tkt-water", "/index.html": "tkt-water" };
// หน้าแรกของแต่ละบทบาท (เปิดหน้าที่ไม่มีสิทธิ์ = พาไปที่นี่)
const HOME = { admin: "/", collector: "/collect.html", director: "/collect.html", user: "/dist/user/" };
const COLLECT_WRITERS = ["admin", "collector"];
const COLLECT_READERS = ["admin", "collector", "director"];

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".geojson": "application/geo+json", ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".eot": "application/vnd.ms-fontobject",
  ".wasm": "application/wasm", ".otf": "font/otf", ".bin": "application/octet-stream", ".frag": "text/plain; charset=utf-8"   // ไฟล์ของเว็บแอป Flutter (Toe News)
};
// เว็บแอปที่ฝังใน iframe ใต้แถบสีน้ำเงินของ TKT (smartwork/, toenews/)
const EMBEDDED_APP = /^\/(smartwork|toenews)\//;
const SECURITY_HEADERS = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" };

// หน้าเว็บที่บัญชีนี้ยังไม่ได้รับสิทธิ์ (ไม่มีหน้าอื่นให้พาไป) — แสดงคำอธิบายแทนข้อความดิบ
function noAccessPage(res, user) {
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const body = `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ยังไม่ได้รับสิทธิ์</title>
<body style="font-family:system-ui,sans-serif;background:#f3f5f8;display:grid;place-items:center;min-height:100vh;margin:0"><main style="background:#fff;border-radius:18px;padding:28px 26px;max-width:420px;box-shadow:0 8px 30px rgba(0,0,0,.12)">
<h1 style="font-size:1.3rem;margin:0 0 .6rem">บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้หน้านี้</h1>
<p style="line-height:1.6;margin:0 0 1rem">บัญชี <b>${esc(user.displayName || user.username)}</b> ยังไม่ได้เปิดสิทธิ์แอปที่ต้องใช้ ให้ผู้ดูแลระบบเปิดที่หน้าแอดมิน → ผู้ใช้งานระบบ → ติ๊กช่อง "แอปที่ใช้ได้" ของบัญชีนี้ แล้วลองเข้าใหม่</p>
<button onclick="fetch('/api/auth/logout',{method:'POST',credentials:'same-origin'}).finally(()=>location.replace('/login.html'))" style="padding:.6rem 1.1rem;border:0;border-radius:10px;background:#ea580c;color:#fff;font:inherit;font-weight:600;cursor:pointer">ออกจากระบบ</button></main></body></html>`;
  res.writeHead(403, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...SECURITY_HEADERS });
  res.end(body);
}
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

// ---- SmartWork: ที่เก็บฐานข้อมูล (เขียนไฟล์ชั่วคราวแล้ว rename กันไฟล์เสียถ้าไฟดับ) ----
const SMARTWORK_FILE = path.join(DATA, "smartwork-db.json");
const SMARTWORK_MAX = 64 * 1024 * 1024;
const SMARTWORK_KEEP_BACKUPS = 30;
let smartworkChain = Promise.resolve();
const smartworkLock = fn => (smartworkChain = smartworkChain.catch(() => {}).then(fn));
async function smartworkRead() {
  try {
    const [text, st] = await Promise.all([fs.readFile(SMARTWORK_FILE, "utf8"), fs.stat(SMARTWORK_FILE)]);
    return { text, version: `${Math.round(st.mtimeMs)}-${st.size}` };
  } catch (e) {
    if (e.code === "ENOENT") return { text: null, version: null };
    throw e;
  }
}
async function smartworkWrite(text) {
  await fs.mkdir(BACKUP, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  try { await fs.copyFile(SMARTWORK_FILE, path.join(BACKUP, `smartwork-db-${day}.json`), fs.constants.COPYFILE_EXCL); } catch (e) { /* ยังไม่มีไฟล์ หรือสำรองของวันนี้แล้ว */ }
  try {
    const old = (await fs.readdir(BACKUP)).filter(n => /^smartwork-db-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
    while (old.length > SMARTWORK_KEEP_BACKUPS) await fs.unlink(path.join(BACKUP, old.shift()));
  } catch (e) { console.error("ล้างสำรอง SmartWork ไม่สำเร็จ:", e.message); }
  const tmp = SMARTWORK_FILE + ".tmp";
  await fs.writeFile(tmp, text, "utf8");
  await fs.rename(tmp, SMARTWORK_FILE);
  return { version: (await smartworkRead()).version, savedAt: new Date().toISOString() };
}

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
let registerBase = { items: [] };   // ทะเบียนนำเข้าตามไฟล์ ก่อนรวมการเพิ่ม/แก้/ยกเลิก (tools/members.mjs)
try {
  const sandbox = { window: {} };
  vm.runInNewContext(await fs.readFile(CUSTOMERS_FILE, "utf8"), sandbox, { timeout: 2000 });
  const c = sandbox.window.TKTCustomers;
  if (c && Array.isArray(c.items)) registerBase = c;
  if (c && Array.isArray(c.items)) Object.assign(customers, { items: [...c.items], total: c.total ?? c.items.length, importedAt: c.importedAt || null, system: c.source?.system || null });
} catch (e) {
  if (e.code !== "ENOENT") console.error("อ่านทะเบียนผู้ใช้น้ำไม่ได้:", e.message);
}
// ทะเบียนที่อัปโหลดผ่านหน้าตั้งค่า (data/register.json) ใช้แทนไฟล์ใน web/js เมื่อใหม่กว่า — ไม่ต้องเข้าไปคัดลอกที่เครื่องเซิร์ฟเวอร์
const REGISTER_FILE = path.join(DATA, "register.json");
try {
  const up = JSON.parse(await fs.readFile(REGISTER_FILE, "utf8"));
  if (Array.isArray(up.items) && String(up.importedAt || "") > String(customers.importedAt || "")) {
    registerBase = up;
    Object.assign(customers, { items: [...up.items], total: up.items.length, importedAt: up.importedAt, system: up.source?.system || null });
  }
} catch (e) {
  if (e.code !== "ENOENT") console.error("อ่านทะเบียนที่อัปโหลดไม่ได้:", e.message);
}
customers.items.forEach(c => customerByCode.set(c.memberCode, c));
// ประวัติการใช้น้ำ + ตรวจการใช้น้ำผิดปกติ (tools/usage.mjs) — หน่วยน้ำเท่านั้น ไม่มียอดเงิน
const usage = createUsage({ dataDir: DATA, getReadings: async () => { const d = (await readDoc("readings")).data; return d && d.records; } });

// บัญชีใช้โค้ดเดียวกับระบบล็อกอินกลาง (Log in by Toe): บทบาท admin/collector/director = เจ้าหน้าที่ · user = ผู้ใช้น้ำ (ผูกกับเลขสมาชิกด้วยรหัสสิทธิ์ที่ผู้ดูแลเจนให้)
// สมัครบัญชีเองปิดไว้ (เปิดได้ด้วย TKT_REGISTRATION=on เฉพาะเซิร์ฟเวอร์ทดสอบ) · รหัสสิทธิ์ผูกเลขสมาชิกต้องมีทะเบียน (member) ถึงจะเจนได้
const ROLES = { admin: "ผู้พัฒนาระบบ", collector: "ฝ่ายจัดเก็บ", director: "ผู้อำนวยการกองการประปา", user: "ผู้ใช้น้ำ" };
const SYSTEMS = { "tkt-water": "แดชบอร์ด + มอนิเตอร์", "tkt-collect": "ระบบจัดเก็บค่าน้ำ", "tkt-meter": "แอปจดมิเตอร์" };   // โหมด local: ผู้ดูแลติ๊กรายคนว่าใช้แอปไหนได้ (admin.html)
// โหมด local: 6 ตำแหน่งเท่าระบบล็อกอินกลาง — ผู้บริหาร/ผู้อำนวยการ = ดูอย่างเดียว · หัวหน้าฝ่าย/เจ้าหน้าที่ = ฝ่ายจัดเก็บ
const LOCAL_ROLES = { admin: "ผู้ดูแลระบบ", executive: "ผู้บริหาร", director: "ผู้อำนวยการ", head: "หัวหน้าฝ่าย", collector: "เจ้าหน้าที่", user: "ผู้ใช้" };
const LOCAL_ROLE_AS = { executive: "director", head: "collector" };   // ตำแหน่งที่ใช้สิทธิ์เดียวกับบทบาทหลัก
const effRole = u => (u && Object.hasOwn(LOCAL_ROLE_AS, u.role) ? { ...u, role: LOCAL_ROLE_AS[u.role], baseRole: u.role } : u);
const authLocal = () => createAuth({
  dataDir: DATA, writeJson, readBody, roles: LOCAL_ROLES,
  // ตอบ /api/auth/* ด้วยสิทธิ์ที่มีผลจริง (แปลงตำแหน่งเป็นบทบาทหลัก) ให้หน้าเว็บตัดสินเมนู/ปุ่มถูก
  send: (res, status, body, headers) => send(res, status, body && body.user && !body.users && Object.hasOwn(LOCAL_ROLE_AS, body.user.role) ? { ...body, user: effRole(body.user) } : body, headers), systems: SYSTEMS, legacyRoles: { finance: "collector", staff: "collector" },
  registration: { enabled: process.env.TKT_REGISTRATION === "on", role: process.env.TKT_REGISTRATION_ROLE || "user", approval: process.env.TKT_REGISTRATION_APPROVAL === "on" },   // สมัครเอง (ปิดไว้) · APPROVAL=on = รอผู้ดูแลอนุมัติก่อนใช้ได้ · ROLE = ตำแหน่งตั้งต้นของผู้สมัคร (ผู้ดูแลเปลี่ยนตอนอนุมัติ)
  member: code => customerByCode.get(code), trustProxy: BEHIND_PROXY,
  info: () => ({ server: { lan: LAN, https: HTTPS || BEHIND_PROXY, port: PORT, startedAt: STARTED_AT, node: process.version } })
});
// โหมดล็อกอิน: TKT_AUTH=central → ใช้ระบบล็อกอินกลางของเทศบาล (ไม่มีบัญชี/รหัสผ่านของตัวเอง — เทศบาลท่าคันโทใช้โหมดนี้)
//              ไม่ตั้ง หรือ TKT_AUTH=local → บัญชีของระบบเอง (tools/auth.mjs) สำหรับ อปท. อื่นที่นำเฉพาะระบบประปาไปใช้
const AUTH_MODE = (process.env.TKT_AUTH || "local").toLowerCase();
if (!["local", "central"].includes(AUTH_MODE)) { console.error(`TKT_AUTH ต้องเป็น local หรือ central (ได้ "${AUTH_MODE}")`); process.exit(1); }
// เทศบาลท่าคันโท: ระบบเดียวกันเปิดที่ www.thakhantho.com/water ด้วย (ตัวกลางบน www ส่งต่อมาที่นี่) — รู้จักชื่อนี้เองโดยไม่ต้องแก้ server.env
// มีผลเฉพาะเซิร์ฟเวอร์ที่ตั้งชื่อ water.thakhantho.com ไว้ (อปท. อื่นไม่กระทบ) · ชื่อแรกใน TKT_PUBLIC_URL ยังเป็นค่าเริ่มต้นเหมือนเดิม
function withWww(list) {
  const urls = String(list || "").split(",").map(x => x.trim()).filter(Boolean);
  const has = host => urls.some(u => u.replace(/\/+$/, "") === "https://" + host);
  if (has("water.thakhantho.com") && !has("www.thakhantho.com")) urls.push("https://www.thakhantho.com");
  return urls.join(",");
}
// เทศบาลท่าคันโท: เปิด TKT Login (login/) บนเครื่องนี้เอง แล้วชี้การแลกตั๋วไปที่ 127.0.0.1 (ดู tools/embedded-login.mjs)
const embeddedLogin = setupEmbeddedLogin({ repoRoot: ROOT, dataDir: DATA });
const auth = AUTH_MODE === "central"
  ? createCentralAuth({
      // บทบาทของระบบกลางที่ไม่มีในโหมด local (แปลงเป็น admin/collector ใน central-auth.mjs → ROLE_AS)
      dataDir: DATA, readBody, send, roles: { ...ROLES, executive: "ผู้บริหาร", head: "หัวหน้าฝ่าย" }, member: code => customerByCode.get(code), trustProxy: BEHIND_PROXY,
      centralInternal: process.env.TKT_CENTRAL_INTERNAL, centralPublic: process.env.TKT_CENTRAL_PUBLIC,
      publicUrl: withWww(process.env.TKT_PUBLIC_URL), secret: process.env.TKT_SSO_SECRET, ...(process.env.TKT_SSO_CLIENT ? { clientId: process.env.TKT_SSO_CLIENT } : {})
    })
  : authLocal();
if (AUTH_MODE !== "central") {
  // รายการแอปที่ผู้ดูแลติ๊กไว้ = สิทธิ์ตามนั้นจริง (ใส่ตัวบอก tkt-explicit กันกฎ "บัญชีรุ่นเก่า" ใน apps.mjs ที่ให้สิทธิ์ตามบทบาทเพิ่ม)
  const cu = auth.currentUser;
  auth.currentUser = req => { const u = effRole(cu(req)); return u && Array.isArray(u.systems) ? { ...u, systems: [...u.systems, "tkt-explicit"] } : u; };
  PAGE_APP["/meter/index.html"] = "tkt-meter";
}
const members = createMembers({ dataDir: DATA, writeJson, base: registerBase, items: customers.items, byCode: customerByCode, audit: auth.audit });
const collect = createCollect({ dataDir: DATA, writeJson, readDoc, member: code => customerByCode.get(code), audit: auth.audit });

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
  if (!COLLECT_READERS.includes(user.role) || !hasApp(user, "tkt-collect")) return send(res, 403, { ok: false, error: "forbidden" });
  if (req.method === "GET" && p === "/api/collect") {
    const g = await readGoogle();
    return send(res, 200, { ok: true, ...collect.view(), google: { configured: !!(g && g.url), last: lastGoogle } });
  }
  if (req.method === "GET" && p === "/api/collect/arrears") return send(res, 200, { ok: true, ...(await collect.arrears()) });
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
  const adminOnly = ["/api/collect/remittances/cancel", "/api/collect/settings", "/api/collect/google"];
  if (!COLLECT_WRITERS.includes(user.role) || !hasApp(user, "tkt-collect") || (adminOnly.includes(p) && user.role !== "admin")) return send(res, 403, { ok: false, error: "forbidden" });
  let r;
  if (p === "/api/collect/receipts") r = await collect.issueReceipt(body, user, req);
  else if (p === "/api/collect/receipts/cancel") r = await collect.cancelReceipt(String(body.no || ""), body, user, req);
  else if (p === "/api/collect/remittances") r = await collect.createRemittance(body, user, req);
  else if (p === "/api/collect/remittances/cancel") r = await collect.cancelRemittance(String(body.no || ""), body, user, req);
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

// รับชุดซิงก์ PrapaGo จากหน้าตั้งค่า (ผู้ดูแลเท่านั้น) — ตรวจรูปแบบทั้งหมดก่อนเขียน ผิดข้อใดไม่เขียนอะไรเลย
async function importPrapago(req, res, user) {
  if (user.role !== "admin") return send(res, 403, { ok: false, error: "forbidden" });
  const bad = error => send(res, 400, { ok: false, error });
  let body;
  try { body = JSON.parse(await readBody(req, 25 * 1024 * 1024)); } catch (e) { return bad("อ่านไฟล์ไม่ได้ หรือไฟล์ใหญ่เกินไป"); }
  const { register, arrears } = body || {};
  if (!register && !arrears) return bad("ยังไม่ได้เลือกไฟล์");
  const text = v => typeof v === "string";
  if (register) {
    if (!Array.isArray(register.items) || !register.items.every(c => c && text(c.memberCode) && c.memberCode && text(c.fullName)) || !text(register.importedAt)) return bad("ไฟล์ทะเบียนไม่ถูกต้อง (ต้องเป็น data/customers.json)");
    if (new Set(register.items.map(c => c.memberCode)).size !== register.items.length) return bad("ไฟล์ทะเบียนมีเลขสมาชิกซ้ำ");
    if (register.items.length < customers.items.length * 0.8) return bad(`ไฟล์ทะเบียนมี ${register.items.length} ราย น้อยกว่าที่ใช้อยู่มาก (${customers.items.length} ราย) — ตรวจว่าเลือกไฟล์ถูก`);
  }
  if (arrears) {
    const entries = arrears.items && typeof arrears.items === "object" ? Object.entries(arrears.items) : [];
    const ok = ([k, r]) => r && text(r.memberCode) && /^\d{4}-\d{2}$/.test(r.period) && k === `${r.memberCode}|${r.period}` &&
      [r.prev, r.reading, r.usage, r.total].every(Number.isFinite) && r.total > 0 && r.imported === "prapago";
    if (!entries.length || !entries.every(ok) || !text(arrears.pulledAt)) return bad("ไฟล์ยอดค้างไม่ถูกต้อง (ต้องเป็น data/arrears.json)");
  }
  if (register) {
    await writeJson(REGISTER_FILE, register);
    Object.assign(customers, { total: register.items.length, importedAt: register.importedAt, system: register.source?.system || null });
    members.setBase(register);
  }
  if (arrears) await writeJson(path.join(DATA, "arrears.json"), { source: "PrapaGo", pulledAt: arrears.pulledAt, items: arrears.items });
  // รอบเดียวกันที่จดในระบบนี้ด้วย: ระบบยึดยอดของ PrapaGo — รายงานให้ผู้ดูแลรู้ว่ามีกี่รายและยอดต่างกี่ราย
  const own = ((await readDoc("readings")).data || {}).records || {};
  const saved = (await collect.arrears()).items;
  const both = Object.keys(own).filter(k => saved[k] && !own[k].baseline);
  const differ = both.filter(k => Number(own[k].total) !== saved[k].total);
  const result = {
    members: register ? register.items.length : null, bills: arrears ? Object.keys(arrears.items).length : null,
    total: arrears ? Object.values(arrears.items).reduce((s, r) => s + r.total, 0) : null,
    unknown: Object.values(saved).filter(r => !customerByCode.has(r.memberCode)).length,
    overlap: both.length, differ: differ.length, differKeys: differ.slice(0, 100)
  };
  await auth.audit("prapago_import", req, { members: result.members, bills: result.bills, total: result.total }, user);
  return send(res, 200, { ok: true, ...result });
}

const appStore = createAppStore({ dataDir: DATA, send: (...a) => send(...a), audit: (...a) => auth.audit(...a) });   // ที่เก็บ APK + ระบบอัปเดตแอป (tools/appstore.mjs)
const autoPublishApps = () => appStore.autoPublish(ROOT).catch(e => console.error("[appstore]", e.message));
autoPublishApps(); setInterval(autoPublishApps, 60 * 60 * 1000).unref();   // APK ที่มากับ Deploy (release/) ลงทะเบียนเอง

async function handleApi(req, res, url) {
  if (url.pathname === "/api/health") return send(res, 200, { ok: true, version: APP_VERSION, env: SERVER_ENV, name: SERVER_NAME });
  // LINE webhook ของ Khanthonews: ไม่มีคุกกี้/ล็อกอิน ตรวจด้วยลายเซ็น X-Line-Signature (channel secret) แทน
  if (url.pathname === "/api/line/webhook") {
    if (req.method !== "POST") return send(res, 405, { ok: false, error: "method not allowed" });
    let raw; try { raw = Buffer.from(await readBody(req, 1024 * 1024), "utf8"); } catch (e) { return send(res, 413, { ok: false }); }
    const r = await khn.webhook(raw, req.headers["x-line-signature"]);
    return send(res, r.status, { ok: r.status === 200 });
  }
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

  const user = auth.currentUser(req);
  if (!user) return send(res, 401, { ok: false, error: "login required" });
  // ผู้ใช้น้ำ: อ่านบัญชีรับเงินเพื่อสร้าง QR ได้อย่างเดียว (เลขบัญชีนี้พิมพ์อยู่ใน QR ที่ทุกคนสแกนอยู่แล้ว) ที่เหลือปฏิเสธทั้งหมด
  if (user.role === "user" && !(req.method === "GET" && url.pathname === "/api/doc/payment-settings")) return send(res, 403, { ok: false, error: "forbidden" });

  if (url.pathname.startsWith("/api/appstore/") && await appStore.api(req, res, url, user)) return;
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

  // Khanthonews (แดชบอร์ดบอทไลน์ประชาสัมพันธ์, web/toenews/) — ข้อมูลอยู่ที่ data/khn/ · แอดมินเท่านั้น (action tkt* ของหน้ามอนิเตอร์: แอดมิน + ผู้บริหาร)
  if (url.pathname.startsWith("/api/khn/media/") && req.method === "GET") {
    if (!hasApp(user, "khanthonews")) return send(res, 403, { ok: false, error: "forbidden" });
    let f = null; try { f = await khn.mediaFile(decodeURIComponent(url.pathname.slice("/api/khn/media/".length))); } catch (e) { /* ไม่พบ */ }
    if (!f) return send(res, 404, { ok: false, error: "not found" });
    res.writeHead(200, { "Content-Type": f.mime, "Content-Disposition": `${f.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`, "Cache-Control": "private, max-age=3600", ...SECURITY_HEADERS });
    return res.end(f.data);
  }
  if (url.pathname === "/api/khn") {
    let body = {};
    if (req.method === "POST") { try { body = JSON.parse((await readBody(req, 256 * 1024)) || "{}"); } catch (e) { return send(res, 400, { ok: false, error: "bad request" }); } }
    // khanthonews = ใช้แอป Khanthonews ได้ทั้งหมด · tkt = เฉพาะส่วนไลน์กลุ่มประปาในหน้ามอนิเตอร์ (ต้องมีสิทธิ์ tkt-water และเป็นแอดมิน/ผู้บริหาร)
    const access = { khanthonews: hasApp(user, "khanthonews"), tkt: hasApp(user, "tkt-water") && ["admin", "director"].includes(user.role) };
    const r = await khn.api(req.method, Object.fromEntries(url.searchParams), body, access);
    return send(res, r.status || 200, r.json);
  }

  // SmartWork (เว็บแอปบันทึกเวลาเข้างาน, web/smartwork/) — ฐานข้อมูลทั้งก้อนเป็นไฟล์ JSON เดียว data/smartwork-db.json เฉพาะแอดมิน
  //   GET → { ok, db: <ข้อความ JSON | null>, version }   PUT { db: <ข้อความ JSON>, baseVersion } → { ok, version, savedAt }
  //   version = เวลาแก้ไข+ขนาดไฟล์ · baseVersion ไม่ตรงกับของจริง = 409 (อีกเครื่องบันทึกไปก่อน ไม่เขียนทับ) · สำรองวันละไฟล์ เก็บ 30 วัน
  if (url.pathname === "/api/smartwork/db") {
    if (!hasApp(user, "smartwork")) return send(res, 403, { ok: false, error: "forbidden" });
    if (req.method === "GET") {
      const cur = await smartworkRead();
      return send(res, 200, { ok: true, db: cur.text, version: cur.version });
    }
    if (req.method === "PUT") {
      let body;
      try { body = JSON.parse(await readBody(req, SMARTWORK_MAX)); } catch (e) { return send(res, 400, { ok: false, error: "bad request" }); }
      if (!body || typeof body.db !== "string" || !body.db.length || !(body.baseVersion === null || typeof body.baseVersion === "string")) return send(res, 400, { ok: false, error: "bad request" });
      let parsed;
      try { parsed = JSON.parse(body.db); } catch (e) { return send(res, 400, { ok: false, error: "bad db" }); }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.employees) || !Array.isArray(parsed.imports)) return send(res, 400, { ok: false, error: "bad db" });
      const out = await smartworkLock(async () => {
        const cur = await smartworkRead();
        if (cur.version !== body.baseVersion) return null;   // มีข้อมูลอยู่แล้วแต่ฝั่งผู้ส่งไม่ได้เริ่มจากรุ่นนั้น
        return smartworkWrite(body.db);
      });
      if (!out) return send(res, 409, { ok: false, error: "conflict" });
      console.log(`${new Date().toLocaleTimeString("th-TH")} ${user.username} บันทึก SmartWork (${parsed.employees.length} คน)`);
      return send(res, 200, { ok: true, ...out });
    }
    return send(res, 405, { ok: false, error: "method not allowed" });
  }

  if (url.pathname === "/api/customers/export" && req.method === "GET") {
    if (!["admin", "collector"].includes(user.role)) return send(res, 403, { ok: false, error: "forbidden" });
    const items = customers.items.filter(c => !c.cancelled);   // แอปภาคสนามไม่ต้องเห็นรายที่ยกเลิกแล้ว
    await auth.audit("customers_export", req, { count: items.length }, user);
    return send(res, 200, { ok: true, system: customers.system, importedAt: customers.importedAt, total: items.length, items });
  }


  // บันทึกว่ามีการพิมพ์/ส่งออกรายชื่อผู้ใช้น้ำ (ทำที่หน้าเว็บจากทะเบียนที่โหลดมาแล้ว — ข้อมูลส่วนบุคคลจึงต้องมีร่องรอยตรวจย้อนหลังได้)
  //   POST /api/registry/log { format: "print"|"csv", village: "all"|"<หมู่>", count } (admin, collector, director)
  if (url.pathname === "/api/registry/log" && req.method === "POST") {
    if (!["admin", "collector", "director"].includes(user.role)) return send(res, 403, { ok: false, error: "forbidden" });
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { ok: false, error: "bad request" }); }
    const format = body && body.format, village = String((body && body.village) ?? "all").slice(0, 8), count = Number(body && body.count);
    if (!["print", "csv"].includes(format) || !/^(all|[A-Z]{0,3}\d{1,3})$/.test(village) || !Number.isInteger(count) || count < 0 || count > 100000) return send(res, 400, { ok: false, error: "bad request" });
    await auth.audit("registry_export", req, { format, village, count }, user);
    return send(res, 200, { ok: true });
  }

  if (url.pathname === "/api/members/history" && req.method === "GET") {
    if (!["admin", "collector", "director"].includes(user.role) || !hasApp(user, "tkt-collect")) return send(res, 403, { ok: false, error: "forbidden" });
    return send(res, 200, { ok: true, history: members.history(String(url.searchParams.get("code") || "").slice(0, 40)) });
  }
  if (url.pathname === "/api/members" && req.method === "POST") {
    if (!COLLECT_WRITERS.includes(user.role) || !hasApp(user, "tkt-collect")) return send(res, 403, { ok: false, error: "forbidden" });
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { ok: false, error: "bad request" }); }
    if (!body || typeof body !== "object") return send(res, 400, { ok: false, error: "bad request" });
    const r = await members.apply(body, user, req);
    if (r.error) return send(res, r.status, { ok: false, error: r.error });
    return send(res, 200, { ok: true, member: r.member });
  }

  // การใช้น้ำผิดปกติ/ประวัติรายราย/ปริมาณจดรายหมู่ (อ่านอย่างเดียว) — ผลไม่มีชื่อ-ที่อยู่ ให้หน้าเว็บจับคู่กับทะเบียนเอง
  //   GET /api/usage/anomalies[?period=YYYY-MM] · GET /api/usage/history?code=<เลขสมาชิก> · GET /api/usage/summary   (admin, collector, director)
  if (url.pathname.startsWith("/api/usage/") && req.method === "GET") {
    if (!["admin", "collector", "director"].includes(user.role)) return send(res, 403, { ok: false, error: "forbidden" });
    try {
      if (url.pathname === "/api/usage/totals") {
        const registered = [...customerByCode.values()].filter(c => !c.cancelled).length;
        return send(res, 200, { ...(await usage.periodTotals()), registered });
      }
      if (url.pathname === "/api/usage/anomalies") return send(res, 200, await usage.anomalies(url.searchParams.get("period")));
      if (url.pathname === "/api/usage/history") return send(res, 200, await usage.memberHistory(String(url.searchParams.get("code") || "").slice(0, 40)));
      if (url.pathname === "/api/usage/summary") return send(res, 200, await usage.villageTotals(code => { const c = customerByCode.get(code); return c ? (c.villageKey || (c.villageNo ? String(c.villageNo) : null)) : null; }));
    } catch (e) {
      console.error("usage:", e.message);
      return send(res, 500, { ok: false, error: "usage failed" });
    }
    return send(res, 404, { ok: false, error: "not found" });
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
      if (doc[1] === "village-areas" && !validVillageAreas(body.data)) return send(res, 400, { ok: false, error: "bad areas" });
      if (doc[1] === "valves" && !validValves(body.data)) return send(res, 400, { ok: false, error: "bad valves" });
      if (doc[1] === "meter-geo" && !validMeterGeo(body.data)) return send(res, 400, { ok: false, error: "bad geo" });
      if (doc[1] === "meter-issues" && !validMeterIssues(body.data)) return send(res, 400, { ok: false, error: "bad issues" });
      if (doc[1] === "production" && !validProduction(body.data)) return send(res, 400, { ok: false, error: "bad production" });
      if (doc[1] === "cash-claims" && !claimsAllowed(user.role, (await readDoc("cash-claims")).data, body.data)) return send(res, 403, { ok: false, error: "forbidden" });
      const updatedAt = await writeJson(docFile(doc[1]), { data: body.data });
      console.log(`${new Date().toLocaleTimeString("th-TH")} ${user.username} บันทึก ${doc[1]}`);
      await auth.audit(`doc_update`, req, { target: doc[1] }, user);
      return send(res, 200, { ok: true, updatedAt });
    }
  }
  if (url.pathname === "/api/collect/import" && req.method === "POST") {
    if (!hasApp(user, "tkt-collect")) return send(res, 403, { ok: false, error: "forbidden" });
    return importPrapago(req, res, user);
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
  // ทางลัดที่จำง่ายของเว็บแอปเจ้าหน้าที่: /staff → /?app=staff (ยังไม่ล็อกอินก็พาไปล็อกอินแล้วกลับมาหน้าเดียวกัน)
  if (rel === "/staff" || rel === "/staff/") return redirect(res, "/");   // HydroPulse: ไม่มีแอปเจ้าหน้าที่บนเว็บ
  if ((rel === "/" || rel === "/index.html") && url.searchParams.get("app") === "staff") return redirect(res, "/");
  if (rel === "/meter") return redirect(res, "/meter/");   // แอปจดมิเตอร์ (ที่อยู่สั้นจำง่าย)
  if (rel === "/outsource") return redirect(res, "/outsource/");   // OutSource Pro
  if (rel === "/infra") return redirect(res, "/infra/");   // TKT Infra (กองช่าง)
  if (rel === "/ecopaw") return redirect(res, "/ecopaw/");   // EcoPaw (งานควบคุมโรค)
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
      // SmartWork ในโหมดล็อกอินกลาง: ไปที่ /sso/login ตรง ๆ (หน้า login.html ของแอปประปาไม่ได้ถูกส่งต่อมาที่ www.thakhantho.com)
      if (isPage && AUTH_MODE === "central" && EMBEDDED_APP.test(safe)) return redirect(res, `/sso/login?next=${encodeURIComponent(url.pathname + url.search)}`);
      if (isPage) return redirect(res, `/login.html?next=${encodeURIComponent(url.pathname + url.search)}`);
      return send(res, 401, { ok: false, error: "login required" });
    }
    if (ADMIN_FILE.test(safe) && user.role !== "admin") {
      if (isPage) return redirect(res, homeFor(user) || HOME[user.role] || "/");
      return send(res, 403, { ok: false, error: "forbidden" });
    }
    // เว็บแอป SmartWork / Khanthonews: ต้องมีสิทธิ์ระบบนั้น (ติ๊กรายคนที่ Log in by Toe) · ผู้ดูแลเข้าได้เสมอ
    const webApp = appOfPath(safe);
    if (webApp && !hasApp(user, webApp)) {
      const home = homeFor(user);
      return isPage && home ? redirect(res, home) : send(res, 403, { ok: false, error: "forbidden" });
    }
    // หน้าเว็บ: แต่ละบทบาทเข้าได้เฉพาะส่วนของตัวเอง (admin ได้ทุกหน้า) — หน้าที่ไม่มีสิทธิ์พาไปหน้าแรกของบทบาทนั้น
    if (isPage && !isDist && !webApp && user.role !== "admin") {
      const key = safe === "/index.html" && url.searchParams.get("app") === "staff" ? "/index.html?staff" : safe;
      if (!(PAGE_ROLES[key] || []).includes(user.role) || (PAGE_APP[key] && !hasApp(user, PAGE_APP[key]))) {
        const home = homeFor(user) || HOME[user.role] || "/login.html";
        return home === url.pathname + url.search ? noAccessPage(res, user) : redirect(res, home);
      }
    }
  }
  try {
    // ข้อมูลเริ่มต้นของ EcoPaw (ชื่อเกษตรกรจริง) วางไว้ในโฟลเดอร์ข้อมูลของเซิร์ฟเวอร์ ไม่อยู่ใน git — ผ่านด่านล็อกอิน+สิทธิ์ระบบ ecopaw ข้างบนแล้วเท่านั้น
    const data = safe.toLowerCase() === "/js/customers.js" ? members.script()   // ทะเบียนนำเข้า + การเพิ่ม/แก้/ยกเลิก
      : safe === "/ecopaw/data/seed.json" ? await fs.readFile(path.join(DATA, "ecopaw-seed.json")) : await fs.readFile(file);
    res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": isPublic ? "no-cache" : "no-store", ...SECURITY_HEADERS,
      // SmartWork แสดงใน iframe ใต้แถบ TKT (หน้าเดียวกันกับเซิร์ฟเวอร์นี้เท่านั้น) — ที่อื่นยังห้ามฝังหน้า
      ...(EMBEDDED_APP.test(safe) || /^\/meter\//.test(safe) ? { "X-Frame-Options": "SAMEORIGIN" } : {}) });
    res.end(data);
  } catch (e) {
    send(res, 404, { ok: false, error: "not found" });
  }
}

// ระบบประปาเปิดได้ 2 แบบพร้อมกัน: ที่ราก (water.thakhantho.com/collect.html) และใต้คำนำหน้า /water (www.thakhantho.com/water/collect.html)
// ตัวกลางส่งเส้นทางมาทั้งคำนำหน้า → ตัด "/water" ออกแล้วทำงานเหมือนเดิม · redirect ที่เป็นเส้นทางของระบบประปาใส่ "/water" คืนให้เอง
// (แอปอื่นบนเซิร์ฟเวอร์นี้ — /smartwork/ /toenews/ — อยู่ที่รากเสมอ ไม่ใส่คำนำหน้า) · หน้าเว็บตรวจคำนำหน้าเองจาก URL (web/js/base.js)
const WATER_PREFIX = "/water";
const OTHER_APP_PATH = /^\/(smartwork|toenews)(\/|$)/;
function withBasePath(res, base) {
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (status, ...rest) => {
    const h = rest.find(x => x && typeof x === "object" && !Array.isArray(x));
    const loc = h && h.Location;
    if (typeof loc === "string" && loc.startsWith("/") && !loc.startsWith("//") && loc !== base && !loc.startsWith(base + "/") && !loc.startsWith(base + "?") && !OTHER_APP_PATH.test(loc)) h.Location = base + loc;
    return writeHead(status, ...rest);
  };
}

// www.thakhantho.com / thakhantho.com มาทาง Cloudflare Tunnel ของเครื่องนี้ (เดิม Caddy บนเซิร์ฟเวอร์คลาวด์ทำหน้าที่นี้ — ลบไปแล้ว 2026-12-10)
// tunnel ส่ง www/login/* ไปที่ TKT Login (พอร์ต 8790) โดยตรง ที่เหลือมาที่นี่: เปิดเฉพาะเส้นทางที่เคยส่งต่อ + หน้าต้อนรับ /welcome/
// อื่น ๆ → หน้าล็อกอิน · มีผลเฉพาะ Host สองชื่อนี้ (อปท. อื่น/ชื่อ water.thakhantho.com ไม่กระทบ)
const WWW_HOSTS = new Set(["www.thakhantho.com", "thakhantho.com"]);
const WWW_PASS = /^\/(water|smartwork|toenews|sso|api|css|js|vendor|images)(\/|$|\?)/;
const WELCOME_DIR = path.join(ROOT, "login", "sites", "www");
async function wwwGate(req, res) {
  const host = String(req.headers.host || "").toLowerCase().replace(/:\d+$/, "");
  if (!WWW_HOSTS.has(host)) return false;
  const go = to => { res.writeHead(302, { Location: to, "Cache-Control": "no-store", ...SECURITY_HEADERS }); res.end(); return true; };
  if (host !== "www.thakhantho.com") return go("https://www.thakhantho.com/login/");
  const p = req.url.split("?")[0];
  if (/^\/login(\/|$)/.test(p)) {   // ควรถูก tunnel ส่งไปที่ 8790 — มาถึงนี่ = ตั้ง route ไม่ครบ (กันวนซ้ำไม่รู้จบ)
    send(res, 502, { ok: false, error: "www.thakhantho.com/login ยังไม่ได้ส่งต่อไปที่ระบบล็อกอินกลาง (Cloudflare Tunnel: path ^/login → http://localhost:8790)" });
    return true;
  }
  if (p === "/welcome") return go("/welcome/");
  if (p.startsWith("/welcome/")) {
    if (req.method !== "GET" && req.method !== "HEAD") { send(res, 405, { ok: false }); return true; }
    let rel;
    try { rel = decodeURIComponent(p.slice("/welcome".length)); } catch { send(res, 400, { ok: false }); return true; }
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.normalize(path.join(WELCOME_DIR, rel));
    if (rel.includes("\0") || !file.startsWith(WELCOME_DIR + path.sep) || /readme\.md$/i.test(file)) { send(res, 404, { ok: false, error: "not found" }); return true; }
    try {
      const data = await fs.readFile(file);
      res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache", ...SECURITY_HEADERS });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch { send(res, 404, { ok: false, error: "not found" }); }
    return true;
  }
  if (WWW_PASS.test(p)) return false;
  return go("/login/");
}

async function onRequest(req, res) {
  if (await wwwGate(req, res)) return;
  if (req.url === WATER_PREFIX || req.url.startsWith(WATER_PREFIX + "?")) {
    res.writeHead(302, { Location: WATER_PREFIX + "/" + req.url.slice(WATER_PREFIX.length), "Cache-Control": "no-store", ...SECURITY_HEADERS });
    return res.end();
  }
  if (req.url.startsWith(WATER_PREFIX + "/")) {
    req.url = req.url.slice(WATER_PREFIX.length);   // "/water/collect.html?x=1" → "/collect.html?x=1"
    req.basePath = WATER_PREFIX;
    withBasePath(res, WATER_PREFIX);
  }
  const url = new URL(req.url, "http://localhost");
  try {
    if (auth.handlePage && await auth.handlePage(req, res, url)) return;   // โหมดล็อกอินกลาง: /sso/login, /sso/callback
    if (url.pathname.startsWith("/downloads/apps/") && await appStore.download(req, res, url.pathname)) return;   // APK ดาวน์โหลดสาธารณะ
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
  await members.load();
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
