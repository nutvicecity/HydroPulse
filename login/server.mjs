/**
 * Log in by Toe — เซิร์ฟเวอร์ระบบบัญชีผู้ใช้ (Node ล้วน ไม่มี dependency)
 *
 *   node server.mjs [--lan] [--behind-proxy] [--port 8790]
 *
 * ตัวแปรสภาพแวดล้อม (ทุกตัวไม่บังคับ)
 *   PORT              พอร์ต (ค่าเริ่มต้น 8790)
 *   DATA_DIR          โฟลเดอร์ข้อมูล users.json / audit-log.jsonl / backup (ค่าเริ่มต้น ./data — ไม่ขึ้น git)
 *   ALLOWED_ORIGINS   Origin ที่เรียก API ข้ามโดเมนได้ (คั่นด้วยจุลภาค) · รับเฉพาะคำขอที่ส่ง Authorization: Bearer
 *   BEHIND_PROXY=1    เหมือน --behind-proxy: เชื่อ X-Forwarded-Proto / CF-Connecting-IP (ใช้เมื่อมี tunnel/proxy ทำ HTTPS ให้)
 *
 * หน้าเว็บ (public/)
 *   /login.html    เปิดได้ไม่ต้องล็อกอิน (ฟอร์มล็อกอิน + สร้างบัญชีผู้ดูแลคนแรก)
 *   /account.html  บัญชีของฉัน (เปลี่ยนชื่อ/รหัสผ่าน/ออกจากระบบ)
 *   /admin.html    จัดการผู้ใช้ + บันทึกกิจกรรม (เฉพาะ admin)
 *   /              หน้าแรก = เว็บสโตร์แอปของเทศบาล (เปิดดูได้ไม่ต้องล็อกอิน · ไฟล์อยู่ public/home/)
 */

import http from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAuth, DEFAULT_ROLES } from "./src/auth.mjs";
import { createSso } from "./src/sso.mjs";
import { createReleases } from "./src/releases.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const argv = process.argv.slice(2);
const flag = name => argv.includes(`--${name}`);
const opt = name => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };

const PORT = Number(opt("port") || process.env.PORT) || 8790;
const LAN = flag("lan");
const BEHIND_PROXY = flag("behind-proxy") || process.env.BEHIND_PROXY === "1";
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const BACKUP = path.join(DATA, "backup");
const MAX_BODY = 64 * 1024;

if (LAN && BEHIND_PROXY) {
  // คนในวงเดียวกันต่อตรงแล้วปลอมหัวข้อความ CF-Connecting-IP เพื่อเลี่ยงการล็อกได้
  console.error("ห้ามใช้ --behind-proxy ร่วมกับ --lan (ปลอมที่อยู่ผู้ใช้เลี่ยงการล็อกบัญชีได้) ให้ proxy/tunnel ต่อเข้ามาทาง localhost");
  process.exit(1);
}

// Origin ที่แอปมือถือ (Capacitor) ใช้ + ที่ตั้งเพิ่มเอง — รับเฉพาะ Bearer ไม่รับคุกกี้ข้ามที่มา
const APP_ORIGINS = new Set(["https://localhost", "http://localhost", "capacitor://localhost",
  ...String(process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean)]);

async function loadRoles() {
  try {
    const r = JSON.parse(await fs.readFile(path.join(ROOT, "config", "roles.json"), "utf8"));
    if (r && typeof r === "object" && !Array.isArray(r) && Object.values(r).every(v => typeof v === "string")) return r;
    throw new Error("รูปแบบต้องเป็น { \"คีย์บทบาท\": \"ชื่อไทย\" }");
  } catch (e) {
    if (e.code === "ENOENT") return DEFAULT_ROLES;
    throw new Error(`อ่าน config/roles.json ไม่ได้: ${e.message}`);
  }
}

// รายการ "ระบบที่ให้สิทธิ์เข้าถึงได้": config/systems.json  { "คีย์": "ชื่อไทย" } (ไม่มีไฟล์ = ยังไม่มีระบบให้กำหนดสิทธิ์)
async function loadSystems() {
  try {
    const r = JSON.parse(await fs.readFile(path.join(ROOT, "config", "systems.json"), "utf8"));
    const ok = r && typeof r === "object" && !Array.isArray(r) && Object.entries(r).every(([k, v]) => /^[a-z0-9][a-z0-9_-]{0,31}$/.test(k) && typeof v === "string");
    if (!ok) throw new Error("รูปแบบต้องเป็น { \"คีย์ระบบ\": \"ชื่อไทย\" } คีย์เป็น a-z 0-9 _ - ยาวไม่เกิน 32");
    return r;
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw new Error(`อ่าน config/systems.json ไม่ได้: ${e.message}`);
  }
}

// ลิงก์เข้าระบบต่าง ๆ ในหน้า "ระบบของฉัน": config/portal.json { "คีย์ระบบ": { "url": "https://…", "desc": "คำอธิบายสั้น" } } (ไม่มีไฟล์ = ไม่มีการ์ด)
async function loadPortal() {
  try {
    const r = JSON.parse(await fs.readFile(path.join(ROOT, "config", "portal.json"), "utf8"));
    if (!r || typeof r !== "object" || Array.isArray(r)) throw new Error("รูปแบบต้องเป็น { \"คีย์ระบบ\": { \"url\": \"https://…\", \"desc\": \"…\" } }");
    return r;
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw new Error(`อ่าน config/portal.json ไม่ได้: ${e.message}`);
  }
}

// ระบบปลายทางที่ใช้ล็อกอินกลาง (SSO): config/sso-clients.json { "รหัสระบบ": { "system": "คีย์ใน systems.json", "returnPrefixes": ["https://…/"], "secretEnv": "ชื่อตัวแปรเก็บรหัสลับ" } }
async function loadSsoClients() {
  try {
    const r = JSON.parse(await fs.readFile(path.join(ROOT, "config", "sso-clients.json"), "utf8"));
    if (!r || typeof r !== "object" || Array.isArray(r)) throw new Error("รูปแบบไม่ถูกต้อง");
    return r;
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw new Error(`อ่าน config/sso-clients.json ไม่ได้: ${e.message}`);
  }
}

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
};
// เว็บสโตร์ (หน้าแรก, ไฟล์ใต้ /home/) สร้างหน้าจอด้วย JS ที่ใส่ style แบบ inline จึงอนุญาต inline style เฉพาะที่นี่ — สคริปต์ยังต้องมาจากไฟล์ของเราเท่านั้น
const STORE_CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8"
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SECURITY_HEADERS, ...headers });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}
function redirect(res, location) {
  res.writeHead(302, { Location: location, "Cache-Control": "no-store", ...SECURITY_HEADERS });
  res.end();
}

function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", c => {
      size += c.length;
      if (size > max) { reject(new Error("too large")); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

// เขียนไฟล์ชั่วคราวก่อนเปลี่ยนชื่อ (กันไฟล์เสียถ้าไฟดับกลางทาง) + สำรองไฟล์เดิมวันละครั้ง + ต่อคิวต่อไฟล์ (กันเขียนซ้อน)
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
  try { await fs.copyFile(file, path.join(BACKUP, `${path.basename(file, ".json")}-${day}.json`), fs.constants.COPYFILE_EXCL); } catch (e) { /* ไม่มีไฟล์เดิม หรือสำรองของวันนี้แล้ว */ }
  const updatedAt = new Date().toISOString();
  const tmp = file + ".tmp";
  await fs.writeFile(tmp, JSON.stringify({ updatedAt, ...content }, null, 2), { mode: 0o600 });
  await fs.rename(tmp, file);
  return updatedAt;
}

// การสมัครสมาชิกเอง: config/settings.json (ไม่มีไฟล์ = ปิด) · ตัวแปรสภาพแวดล้อมทับได้: REGISTRATION=on|off, REGISTRATION_PER_IP_PER_HOUR=<n>
async function loadRegistration() {
  let reg = {};
  try {
    reg = JSON.parse(await fs.readFile(path.join(ROOT, "config", "settings.json"), "utf8")).registration || {};
  } catch (e) {
    if (e.code !== "ENOENT") throw new Error(`อ่าน config/settings.json ไม่ได้: ${e.message}`);
  }
  if (process.env.REGISTRATION === "on") reg.enabled = true;
  if (process.env.REGISTRATION === "off") reg.enabled = false;
  const perIp = Number(process.env.REGISTRATION_PER_IP_PER_HOUR);
  if (perIp > 0) reg.perIpPerHour = perIp;
  return reg;
}

// หน้าเว็บของเทศบาลที่ถามได้ว่า "ใครล็อกอินอยู่" (GET /api/auth/me-public — ได้แค่ชื่อ+รูป) · ตั้งทับด้วย PROFILE_ORIGINS=a,b · ว่าง = ปิดฟีเจอร์
const PROFILE_ORIGINS = (process.env.PROFILE_ORIGINS ?? "https://www.thakhantho.com").split(",").map(s => s.trim()).filter(Boolean);

const roles = await loadRoles();
const auth = createAuth({ dataDir: DATA, writeJson, readBody, send, roles, systems: await loadSystems(), trustProxy: BEHIND_PROXY, registration: await loadRegistration(), profileOrigins: PROFILE_ORIGINS, portal: await loadPortal() });

const releases = createReleases({ dataDir: DATA });   // ทะเบียนเวอร์ชันแอป (ระบบอัปเดตของทุกแอป) — สาธารณะ อ่านอย่างเดียว
const sso = createSso({ auth, clients: await loadSsoClients(), send, redirect, readBody, securityHeaders: SECURITY_HEADERS });

// ไฟล์ที่เปิดได้โดยไม่ล็อกอิน — ที่เหลือต้องล็อกอิน
// /home/** = ไฟล์ของเว็บสโตร์ (หน้าแรก) (ดูได้โดยไม่ล็อกอิน; ถ้าล็อกอินอยู่จะแสดงรูปโปรไฟล์/เมนูบัญชี)
const PUBLIC_FILE = /^\/(login\.html|css\/[\w.-]+\.css|js\/(?:base|login|theme|sitelinks)\.js|favicon\.svg|home\/[\w./-]+)$/;
const ADMIN_FILE = /^\/(admin\.html|js\/admin\.js)$/;

async function handleApi(req, res, url) {
  // คำขอข้ามที่มา: รับเฉพาะ origin ที่ตั้งไว้ (และใช้ Bearer เท่านั้น — tokenFrom ไม่นับคุกกี้ข้ามที่มา)
  const origin = req.headers.origin;
  // ทะเบียนเวอร์ชันแอป: สาธารณะ อ่านอย่างเดียว ไม่ใช้คุกกี้ → ตอบก่อนด่านตรวจ origin (แอปมือถือ/หน้าเว็บอื่นเช็กได้)
  if (url.pathname === "/api/apps/releases") { await releases.handle(req, res, url, send); return; }
  // ข้อยกเว้นเดียว: หน้าเว็บเทศบาลที่ตั้งไว้ใน PROFILE_ORIGINS อ่านโปรไฟล์ย่อของคนที่ล็อกอินอยู่ได้ (อ่านอย่างเดียว ใช้คุกกี้ได้ที่เส้นนี้เส้นเดียว)
  if (origin && !auth.sameOrigin(req) && url.pathname === "/api/auth/me-public" && auth.isProfileOrigin(origin)) {
    if (req.method !== "GET") return send(res, 405, { ok: false, error: "method not allowed" });
    return send(res, 200, { ok: true, user: auth.profileFor(req) },
      { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true", Vary: "Origin, Cookie" });
  }
  if (origin && !auth.sameOrigin(req)) {
    if (!APP_ORIGINS.has(origin)) return send(res, 403, { ok: false, error: "origin not allowed" });
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE");
    res.setHeader("Access-Control-Max-Age", "600");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  }
  // หน้าต้อนรับบน www ถามจากที่มาเดียวกัน (/login/api/…) — เบราว์เซอร์ไม่ส่ง Origin กับ GET แบบนี้
  if (url.pathname === "/api/auth/me-public" && req.method === "GET" && req.basePath) return send(res, 200, { ok: true, user: auth.profileFor(req) }, { Vary: "Cookie" });
  if (url.pathname === "/api/health" && req.method === "GET") return send(res, 200, { ok: true });
  if (url.pathname === "/api/sso/redeem") return sso.redeem(req, res);   // เซิร์ฟเวอร์ปลายทางแลกตั๋ว (ตรวจรหัสลับ + ห้ามมาจากอินเทอร์เน็ตในตัวฟังก์ชัน)
  if (await auth.handle(req, res, url)) return;
  send(res, 404, { ok: false, error: "not found" });
}

async function handleStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch (e) { return send(res, 400, { ok: false }); }
  if (rel.includes("\0")) return send(res, 400, { ok: false });
  const user = auth.currentUser(req);
  // หน้าแรก "/" = หน้าล็อกอิน (ผู้ใช้สั่ง 2026-11-17): ล็อกอินอยู่แล้ว → หน้าต้อนรับ (www.thakhantho.com/welcome/) · ยังไม่ล็อกอิน → /login.html
  if (["/", "/index.html"].includes(rel)) {
    if (user) return redirect(res, "https://www.thakhantho.com/welcome/");
    if (!req.basePath) return redirect(res, "/login.html");
    rel = "/login.html";   // www.thakhantho.com/login/ แสดงฟอร์มเลย ไม่ต้องเด้งไป /login/login.html
  }
  // สโตร์ (เปิดดูได้ทุกคน ไม่ต้องล็อกอิน) ย้ายมาอยู่ที่ /store/ · ไฟล์อยู่ที่ public/home/
  // ไฟล์ประกอบ (CSS/JS/ฟอนต์) อ้างจาก /home/ ไม่ใช่ /store/ เพื่อไม่ชนกับกฎ Caddy ที่อาจส่ง /store/* ไปที่อื่น
  if (["/home", "/home/", "/home/index.html"].includes(rel)) return redirect(res, "/store/" + url.search);
  if (["/store", "/store/", "/store/index.html"].includes(rel)) rel = "/home/index.html";
  else if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, { ok: false });
  // ตรวจสิทธิ์จาก path หลัง normalize และตัวพิมพ์เล็ก (กัน /ADMIN.HTML บน Windows/macOS และ %2f)
  const safe = "/" + path.relative(PUBLIC_DIR, file).replaceAll(path.sep, "/").toLowerCase();
  const isPage = /\.html$/i.test(file);
  const isPublic = PUBLIC_FILE.test(safe);
  if (!isPublic) {
    if (!user) return isPage ? redirect(res, `/login.html?next=${encodeURIComponent(url.pathname + url.search)}`) : send(res, 401, { ok: false, error: "login required" });
    if (ADMIN_FILE.test(safe) && (!["admin", "director"].includes(user.role) || user.mustChange)) return isPage ? redirect(res, "/account.html") : send(res, 403, { ok: false, error: "forbidden" });
  }
  try {
    const data = await fs.readFile(file);
    const inStore = safe.startsWith("/home/");
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Cache-Control": safe.startsWith("/home/fonts/") ? "public, max-age=86400" : isPublic ? "no-cache" : "no-store",
      ...SECURITY_HEADERS, ...(inStore ? { "Content-Security-Policy": STORE_CSP } : {})
    });
    res.end(data);
  } catch (e) {
    send(res, 404, { ok: false, error: "not found" });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  // เปิดใต้ www.thakhantho.com/login/… ได้ด้วย: ตัดคำนำหน้าออก แล้วใส่คืนใน Location ของการ redirect ภายในเว็บ · คุกกี้จำกัดอยู่ใต้ /login
  if (url.pathname === "/login") return redirect(res, "/login/" + url.search);
  if (url.pathname.startsWith("/login/")) {
    req.basePath = "/login";
    url.pathname = url.pathname.slice("/login".length);
    const writeHead = res.writeHead.bind(res);
    res.writeHead = (status, headers) => {
      const to = headers?.Location;
      if (to && /^\/(?![/\\])/.test(to) && !to.startsWith("/login/")) headers = { ...headers, Location: "/login" + to };
      return writeHead(status, headers);
    };
  }
  try {
    if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else if (req.method === "GET" && url.pathname === "/sso/authorize") sso.authorize(req, res, url);
    else if (req.method === "GET") await handleStatic(req, res, url);
    else send(res, 405, { ok: false });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, e.message === "too large" ? 413 : 500, { ok: false, error: e.message === "too large" ? "request too large" : "server error" });
  }
});

try {
  await auth.load();
} catch (e) {
  console.error(`อ่าน ${path.join(DATA, "users.json")} ไม่ได้ — ตรวจไฟล์หรือกู้จาก ${BACKUP} ก่อนเปิดเซิร์ฟเวอร์:`, e.message);
  process.exit(1);
}

server.listen(PORT, LAN ? "0.0.0.0" : "127.0.0.1", () => {
  console.log(`TKT Login: http://localhost:${PORT}  (${LAN ? "เปิดให้เครื่องใน LAN" : "เฉพาะเครื่องนี้"}${BEHIND_PROXY ? ", หลัง proxy" : ""})`);
  console.log(`ข้อมูลเก็บที่ ${DATA}`);
  if (!auth.hasUsers()) console.log(`ยังไม่มีบัญชีผู้ใช้ — เปิด http://localhost:${PORT} บนเครื่องนี้เพื่อสร้างบัญชีผู้ดูแลระบบ`);
  if (LAN && !BEHIND_PROXY) console.log("โหมด LAN เป็น http: รหัสผ่านไม่ได้เข้ารหัสระหว่างทาง — ใช้ในวงที่เชื่อถือได้เท่านั้น");
});
server.on("error", e => {
  if (e.code === "EADDRINUSE") console.error(`พอร์ต ${PORT} ถูกใช้อยู่ — เซิร์ฟเวอร์อาจเปิดอยู่แล้ว`);
  else console.error(e);
  process.exitCode = 1;
});
