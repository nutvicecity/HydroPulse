/**
 * Log in by Toe — โมดูลบัญชีผู้ใช้ (ล็อกอิน / เซสชัน / บทบาท / จัดการผู้ใช้ / บันทึกกิจกรรม)
 *
 * แยกมาจาก tools/auth.mjs ของ tkt-water-smart-system โดยตัดส่วนที่ผูกกับระบบประปาออก
 * (ทะเบียนผู้ใช้น้ำ, รหัสเชื่อมแอป, เซสชัน "citizen") เหลือเฉพาะบัญชีเจ้าหน้าที่/ผู้ใช้ระบบ
 *
 * หลักการ
 *   รหัสผ่าน  — scrypt + salt เก็บใน <DATA_DIR>/users.json (ไม่ขึ้น git) · ไม่มีรหัสเริ่มต้น
 *   บัญชีแรก  — สร้างได้จากเครื่องเซิร์ฟเวอร์เท่านั้น (loopback + Host เป็น localhost) กันคนในเครือข่ายชิงสร้างก่อน
 *   เว็บ      — คุกกี้ HttpOnly + SameSite=Strict (ใช้ได้เฉพาะคำขอจากหน้าเว็บของเซิร์ฟเวอร์นี้เอง)
 *   แอป/ระบบอื่น — Authorization: Bearer <token> (login ส่ง client:"app" เพื่อรับ token) · คุกกี้ไม่นับเมื่อคำขอมาจากต่างที่มา กัน CSRF
 *   เซสชัน    — เก็บในหน่วยความจำ (เก็บแค่ hash ของ token) เปิดเซิร์ฟเวอร์ใหม่ = ล็อกอินใหม่
 *   ล็อกอินผิดติดกัน 5 ครั้ง ล็อก 5 นาที · บันทึกกิจกรรมที่ <DATA_DIR>/audit-log.jsonl (ไม่บันทึกรหัสผ่าน)
 *
 * API
 *   GET  /api/auth/status                  → { needsSetup, canSetup, user }   (ระบบอื่นใช้ตรวจ Bearer token ได้ด้วยเส้นนี้)
 *   POST /api/auth/setup | login | register | logout | password | profile
 *   POST /api/auth/register  { username, displayName, password }  สมัครสมาชิกเอง (เปิด/ปิด + กำหนดสิทธิ์ที่ config/settings.json)
 *   POST /api/auth/avatar   { preset:"a05" } | { photo:"data:image/jpeg;base64,…" } | { clear:true }
 *   GET  /api/avatar/<userId>   รูปโปรไฟล์ที่อัปโหลด (ต้องล็อกอิน)
 *   GET|POST /api/admin/users              (admin)
 *   PATCH|DELETE /api/admin/users/<id>     (admin)
 *   POST /api/admin/users/<id>/password    (admin)
 *   GET  /api/admin/audit | summary        (admin)
 *
 * รหัสสิทธิ์ (เข้าถึงระบบอื่น) — config/systems.json กำหนดรายการระบบ · ผู้ดูแลเจนรหัส "ใช้ได้ครั้งเดียว" ผูกกับชุดระบบที่เลือก
 *   สมัครแล้วใส่รหัสตอนสมัคร (ช่อง code) หรือใส่ทีหลังที่หน้า "บัญชีของฉัน" (POST /api/auth/redeem { code }) · ไม่ใส่ = ผู้ใช้ทั่วไป (ไม่มีสิทธิ์ระบบใด)
 *   ผู้ดูแลกำหนดสิทธิ์ให้ผู้ใช้เองได้ (PATCH users/<id> { systems:[…] }) และสั่งปิดช่องใส่รหัสได้ (PATCH /api/admin/access/settings { codeEntry:false })
 *   เก็บเฉพาะ hash ของรหัสใน <DATA_DIR>/access.json — เห็นรหัสจริงครั้งเดียวตอนเจน · ผู้ใช้มี user.systems = ["คีย์ระบบ", …] ให้ระบบอื่นตรวจจาก /api/auth/status
 *   GET /api/admin/access · POST /api/admin/access/codes { systems, label, expiresDays } · DELETE /api/admin/access/codes/<id> · PATCH /api/admin/access/settings
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LEN = 32;

const COOKIE = "lit_session";
const HOUR = 3600 * 1000, DAY = 24 * HOUR;
const IDLE_MS = 12 * HOUR;
const ABSOLUTE_MS = 7 * DAY;
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;
const AUDIT_LIMIT = 300;
const MAX_TRACKED_FAILS = 5000;

// รูปโปรไฟล์: อวตาร์สำเร็จรูป 20 แบบ (ภาพวาดอยู่ที่ public/js/avatars.js) หรือรูปที่ผู้ใช้อัปโหลด
// รูปอัปโหลดต้องเป็น JPEG จัตุรัส 64–512 พิกเซล ≤ 200 KB (หน้าเว็บตัด/ย่อเป็น 256×256 ให้ก่อนส่ง) เก็บเป็นไฟล์ <DATA_DIR>/avatars/<userId>.jpg
const PRESET_IDS = new Set(Array.from({ length: 20 }, (_, i) => `a${String(i + 1).padStart(2, "0")}`));
const AVATAR_BODY_MAX = 400 * 1024;
const AVATAR_MAX_BYTES = 200 * 1024;
const AVATAR_PX = [64, 512];
const AVATAR_PER_MIN = 10;
// สมัครเอง: ชื่อที่สงวน (กันแอบอ้างเป็นผู้ดูแล/ระบบ) — ผู้ดูแลระบบยังสร้างชื่อเหล่านี้เองได้ที่หน้าแอดมิน
const RESERVED_USERNAMES = new Set(["admin", "administrator", "root", "system", "support", "superuser", "webmaster", "official", "staff", "tkt"]);
const DEFAULT_REGISTRATION = { enabled: false, role: "user", perIpPerHour: 10, globalPerHour: 100 };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** อ่านขนาดภาพจากส่วนหัว JPEG (ไม่ถอดรหัสภาพ) — คืน null ถ้าไม่ใช่ JPEG ที่รูปแบบถูกต้อง */
function jpegSize(buf) {
  if (buf.length < 12 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    let m = buf[i + 1];
    while (m === 0xff && i + 2 < buf.length) { i++; m = buf[i + 1]; }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    if (m === 0xda) return null;   // เจอข้อมูลภาพก่อนส่วนหัวขนาด
    i += 2 + len;
  }
  return null;
}

/** บทบาทเริ่มต้น (แก้ได้ที่ config/roles.json) — ต้องมี admin เสมอ */
export const DEFAULT_ROLES = { admin: "ผู้ดูแลระบบ", user: "ผู้ใช้ทั่วไป" };

// รหัสสิทธิ์: 12 ตัวจากตัวอักษรที่ไม่สับสน (ไม่มี I O 0 1) แสดงเป็น XXXX-XXXX-XXXX (≈60 บิต)
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LEN = 12;
const newCode = () => Array.from({ length: CODE_LEN }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join("").replace(/(.{4})(?=.)/g, "$1-");
const normCode = c => (typeof c === "string" ? c.toUpperCase().replace(/[^A-Z0-9]/g, "") : "");
const SYSTEM_KEY_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const sha256 = s => crypto.createHash("sha256").update(s).digest("hex");
const validUsername = u => typeof u === "string" && /^[a-z0-9._-]{3,32}$/.test(u);
const cleanName = n => (typeof n === "string" ? n.trim().replace(/\s+/g, " ").slice(0, 80) : "");

function passwordError(password, username) {
  if (typeof password !== "string" || password.length < 8) return "รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร";
  if (password.length > 128) return "รหัสผ่านยาวเกิน 128 ตัวอักษร";
  if (username && password.toLowerCase() === username) return "รหัสผ่านต้องไม่เหมือนชื่อผู้ใช้";
  return null;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEY_LEN, SCRYPT);
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64"), key.toString("base64")].join("$");
}

async function verifyPassword(password, stored) {
  const [kind, N, r, p, salt, hash] = String(stored).split("$");
  if (kind !== "scrypt" || typeof password !== "string") return false;
  const expected = Buffer.from(hash, "base64");
  const key = await scrypt(password, Buffer.from(salt, "base64"), expected.length, { N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem });
  return crypto.timingSafeEqual(key, expected);
}

const isLoopback = req => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
// เช็ก Host ด้วย กันเว็บอื่นใช้ DNS rebinding ชี้ชื่อตัวเองมาที่ 127.0.0.1 แล้วสร้างบัญชีแรก
const isLocalHost = req => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "");

/**
 * @param {object} o
 * @param {string} o.dataDir     โฟลเดอร์เก็บ users.json / audit-log.jsonl
 * @param {Function} o.writeJson (file, content) → เขียนไฟล์ JSON แบบปลอดภัย
 * @param {Function} o.readBody  (req) → Promise<string>
 * @param {Function} o.send      (res, status, body, headers) → ตอบ JSON
 * @param {Record<string,string>} [o.roles]  คีย์บทบาท → ชื่อไทย (ต้องมี admin)
 * @param {(code:string)=>object|undefined} [o.member] ค้นระเบียนที่บัญชีผูกอยู่ด้วยเลขสมาชิก (ระบบประปา) — ไม่ส่ง = ไม่มีฟีเจอร์ผูกเลขสมาชิก
 * @param {() => object} [o.info] ข้อมูลเพิ่มที่แนบใน /api/admin/summary (เช่น สถานะเซิร์ฟเวอร์)
 * @param {Record<string,string>} [o.legacyRoles] บทบาทรุ่นเก่า → บทบาทใหม่ แปลงตอนโหลด users.json แล้วบันทึกกลับ (ใช้ย้ายบัญชีจากระบบเดิม)
 * @param {boolean} [o.trustProxy] เชื่อ X-Forwarded-Proto / CF-Connecting-IP เมื่อมี proxy/tunnel หน้าเซิร์ฟเวอร์
 * @param {{enabled:boolean, role:string, perIpPerHour:number, globalPerHour:number}} [o.registration] ตั้งค่าการสมัครสมาชิกเอง (ค่าเริ่มต้น: ปิด)
 */
export function createAuth({ dataDir, writeJson, readBody, send, roles = DEFAULT_ROLES, systems = {}, member = null, info = () => ({}), legacyRoles = {}, trustProxy = false, registration = {}, profileOrigins = [], portal = {} }) {
  if (!roles.admin) throw new Error('roles ต้องมีบทบาท "admin"');
  const reg = { ...DEFAULT_REGISTRATION, ...registration };
  // สมัครเองห้ามได้สิทธิ์ admin เด็ดขาด และสิทธิ์ที่ให้ต้องมีอยู่จริงในรายการบทบาท
  if (reg.enabled && (reg.role === "admin" || !Object.hasOwn(roles, reg.role))) throw new Error(`registration.role "${reg.role}" ต้องเป็นบทบาทที่มีอยู่ใน roles และไม่ใช่ admin`);
  const regHits = { ip: new Map(), all: [] };   // ความถี่การสมัคร: ต่อ IP และรวมทั้งระบบ (ต่อชั่วโมง)
  const ROLES = roles;
  const SYSTEMS = Object.fromEntries(Object.entries(systems).filter(([k, v]) => SYSTEM_KEY_RE.test(k) && typeof v === "string"));
  const usersFile = path.join(dataDir, "users.json");
  const accessFile = path.join(dataDir, "access.json");
  const auditFile = path.join(dataDir, "audit-log.jsonl");
  const sessions = new Map();   // sha256(token) → { userId, createdAt, lastSeen }
  const fails = new Map();      // key → { count, until }
  let users = [];
  let access = { settings: { codeEntry: true }, codes: [] };   // รหัสสิทธิ์ + การตั้งค่า (ช่องใส่รหัสเปิด/ปิด)
  let dummyHash = null;
  let writeQueue = Promise.resolve();

  // ที่อยู่ผู้ใช้จริง: หลัง tunnel/proxy ทุกคำขอมาจาก 127.0.0.1 — ถ้าใช้ที่อยู่ของ socket ผู้ใช้คนเดียวที่กรอกรหัสผิดจะล็อกทุกคน
  // เชื่อ CF-Connecting-IP / X-Forwarded-For เฉพาะเมื่อเปิด trustProxy และคำขอมาจากเครื่องนี้เอง (proxy ต่อเข้ามาทาง loopback)
  const clientIp = req => {
    if (trustProxy && isLoopback(req)) {
      const h = req.headers["cf-connecting-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
      if (h && h.length <= 64) return h;
    }
    return req.socket.remoteAddress;
  };
  const proto = req => (req.socket.encrypted || (trustProxy && req.headers["x-forwarded-proto"] === "https") ? "https" : "http");
  const selfOrigin = req => `${proto(req)}://${req.headers.host}`;
  const sameOrigin = req => !req.headers.origin || req.headers.origin === selfOrigin(req);

  async function load() {
    await fs.mkdir(dataDir, { recursive: true });
    try {
      users = JSON.parse(await fs.readFile(usersFile, "utf8")).users || [];
      let migrated = false;
      for (const u of users) if (Object.hasOwn(legacyRoles, u.role) && !Object.hasOwn(ROLES, u.role)) { u.role = legacyRoles[u.role]; migrated = true; }
      if (migrated) await writeJson(usersFile, { users });
    } catch (e) {
      if (e.code !== "ENOENT") throw e;   // ไฟล์เสีย = หยุดเซิร์ฟเวอร์ ดีกว่าเปิดหน้าสร้างบัญชีแรกให้คนอื่น
      users = [];
    }
    try {
      const a = JSON.parse(await fs.readFile(accessFile, "utf8"));
      access = { settings: { codeEntry: a.settings?.codeEntry !== false }, codes: Array.isArray(a.codes) ? a.codes : [] };
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    dummyHash = await hashPassword(crypto.randomBytes(16).toString("hex"));
  }

  const saveUsers = () => (writeQueue = writeQueue.then(() => writeJson(usersFile, { users })));
  const saveAccess = () => (writeQueue = writeQueue.then(() => writeJson(accessFile, access)));

  async function audit(action, req, detail = {}, actor = null) {
    const line = { at: new Date().toISOString(), action, actor: actor?.username || null, ip: req ? clientIp(req) || null : null, ...detail };
    try { await fs.appendFile(auditFile, JSON.stringify(line) + "\n"); } catch (e) { console.error("เขียนบันทึกกิจกรรมไม่ได้:", e.message); }
  }

  async function readAudit(limit) {
    let text = "";
    try { text = await fs.readFile(auditFile, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
    return text.split("\n").filter(Boolean).slice(-limit).reverse().flatMap(l => { try { return [JSON.parse(l)]; } catch (e) { return []; } });
  }

  const publicUser = u => ({
    id: u.id, username: u.username, displayName: u.displayName, role: u.role, roleLabel: ROLES[u.role] || u.role,
    active: u.active, mustChange: !!u.mustChange, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt || null,
    avatar: publicAvatar(u),
    systems: userSystems(u), systemNames: Object.fromEntries(userSystems(u).map(k => [k, SYSTEMS[k]])),
    memberCode: u.memberCode || null
  });
  // ข้อมูลของตัวเอง (ตอบเจ้าของบัญชีเท่านั้น): เพิ่มระเบียนสมาชิกที่ผูกอยู่ ไม่ส่งของคนอื่น
  const selfUser = u => ({ ...publicUser(u), ...(member && u.memberCode ? { member: member(u.memberCode) || null } : {}) });
  const MEMBER_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,19}$/;
  const memberTaken = (code, exceptId) => users.some(x => x.memberCode === code && x.id !== exceptId);
  const userSystems = u => (Array.isArray(u.systems) ? u.systems : []).filter(k => Object.hasOwn(SYSTEMS, k));
  // พอร์ทัล "ระบบของฉัน": config/portal.json { "คีย์ระบบ": { url, desc } } — แสดงเฉพาะระบบที่ผู้ใช้มีสิทธิ์ (ผู้ดูแล = เห็นทุกระบบที่ตั้งไว้) · url ต้องเป็น https เท่านั้น
  const PORTAL = Object.fromEntries(Object.entries(portal)
    .filter(([k, v]) => Object.hasOwn(SYSTEMS, k) && v && typeof v.url === "string" && /^https:\/\/[^\s]+$/.test(v.url))
    .map(([k, v]) => [k, { url: v.url, desc: typeof v.desc === "string" ? v.desc.slice(0, 200) : "" }]));
  // SSO: ผู้ใช้ใช้ระบบนี้ได้ไหม (admin = ทุกระบบ) + ข้อมูลผู้ใช้ที่ส่งให้ระบบปลายทาง (ไม่มีรหัสผ่าน/hash)
  // ผู้ดูแลระบบและผู้อำนวยการมีอำนาจเท่ากัน (เข้าได้ทุกระบบ จัดการผู้ใช้ได้) — ยกเว้นผู้อำนวยการแก้ไข/ลบ/รีเซ็ตรหัส/ปิดบัญชีของผู้ดูแลระบบไม่ได้ และตั้งใครเป็นผู้ดูแลระบบไม่ได้
  const isPower = u => !!u && (u.role === "admin" || u.role === "director");
  const canUse = (u, key) => !!u && u.active !== false && (isPower(u) || userSystems(u).includes(key));
  const userById = id => users.find(x => x.id === id && x.active) || null;
  const ssoUser = u => ({ id: u.id, username: u.username, displayName: u.displayName, role: u.role, roleLabel: ROLES[u.role] || u.role, memberCode: u.memberCode || null, systems: userSystems(u), avatar: publicAvatar(u) });
  const portalFor = u => (isPower(u) ? Object.keys(PORTAL) : userSystems(u)).filter(k => PORTAL[k]).map(k => ({ key: k, name: SYSTEMS[k], ...PORTAL[k] }));
  // รับรายการคีย์ระบบจากผู้ใช้/ผู้ดูแล: ต้องเป็นอาร์เรย์ของคีย์ที่มีใน config/systems.json เท่านั้น (ไม่ถูกต้อง = null)
  const cleanSystems = v => (Array.isArray(v) && v.length <= 100 && v.every(k => typeof k === "string" && Object.hasOwn(SYSTEMS, k)) ? [...new Set(v)] : null);
  const codeStatus = c => (c.usedAt ? "used" : c.revokedAt ? "revoked" : c.expiresAt && Date.parse(c.expiresAt) < Date.now() ? "expired" : "active");
  const publicCode = c => ({ id: c.id, label: c.label, systems: c.systems.filter(k => Object.hasOwn(SYSTEMS, k)), createdAt: c.createdAt, createdBy: c.createdBy, expiresAt: c.expiresAt || null, memberCode: c.memberCode || null, status: codeStatus(c), usedAt: c.usedAt || null, usedBy: c.usedBy || null });
  /** ตรวจรหัสที่ผู้ใช้กรอก (ยังไม่ใช้) → { code } | { status, error } · ผิด/ใช้แล้ว/หมดอายุ ตอบข้อความเดียวกัน กันไล่เดาสถานะ · ผิดติดกันถูกล็อกต่อ IP */
  function checkCode(req, raw) {
    if (!access.settings.codeEntry) return { status: 403, error: "ขณะนี้ปิดรับรหัสสิทธิ์แล้ว" };
    const key = `${clientIp(req)}|code`;
    if (lockedFor(key)) return { status: 429, error: "กรอกรหัสผิดหลายครั้ง ลองใหม่ภายหลัง" };
    const n = normCode(raw), h = n.length === CODE_LEN ? sha256(n) : null;
    const code = h && access.codes.find(c => c.hash === h);
    if (!code || codeStatus(code) !== "active") { recordFail(key); return { status: 400, error: "รหัสไม่ถูกต้อง ถูกใช้ไปแล้ว หรือหมดอายุ" }; }
    fails.delete(key);
    return { code };
  }
  /** ใช้รหัส (ครั้งเดียว) — ทำแบบไม่มี await คั่นกลาง กันสองคำขอใช้รหัสเดียวกันพร้อมกัน */
  function consumeCode(code, user) {
    if (codeStatus(code) !== "active") return false;
    if (code.memberCode && (user.memberCode || memberTaken(code.memberCode, user.id))) return false;   // บัญชีนี้ผูกแล้ว หรือเลขสมาชิกนี้ถูกผูกกับบัญชีอื่นแล้ว
    if (code.memberCode) user.memberCode = code.memberCode;
    code.usedAt = new Date().toISOString(); code.usedBy = user.username;
    user.systems = [...new Set([...userSystems(user), ...code.systems.filter(k => Object.hasOwn(SYSTEMS, k))])];
    return true;
  }
  const publicAvatar = u => u.avatar?.type === "preset" && PRESET_IDS.has(u.avatar.id) ? { type: "preset", id: u.avatar.id }
    : u.avatar?.type === "photo" ? { type: "photo", url: `/api/avatar/${u.id}?v=${Number(u.avatar.at) || 0}` } : null;
  const avatarFile = id => path.join(dataDir, "avatars", `${id}.jpg`);
  const removeAvatarFile = id => fs.rm(avatarFile(id), { force: true }).catch(() => {});
  const avatarUse = new Map();   // userId → เวลาที่อัปโหลดรูปล่าสุด (จำกัดความถี่)
  const activeAdmins = () => users.filter(u => u.role === "admin" && u.active);

  // ---------------------------------------------------------------------------
  // เซสชัน
  // ---------------------------------------------------------------------------
  // crossSite=true ใช้เฉพาะ profileFor() (หน้าเว็บของเทศบาลที่อยู่ใน profileOrigins ถามว่า "ใครล็อกอินอยู่")
  function tokenFrom(req, crossSite = false) {
    const bearer = (req.headers.authorization || "").match(/^Bearer ([A-Za-z0-9_-]{20,64})$/);
    if (bearer) return bearer[1];
    if (!crossSite && !sameOrigin(req)) return null;   // คุกกี้ไม่นับกับคำขอข้ามที่มา — ผู้ใช้แอปต้องส่ง token เองเท่านั้น
    const m = (req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]+)`));
    return m ? m[1] : null;
  }

  const expired = (s, now) => now - s.lastSeen > IDLE_MS || now - s.createdAt > ABSOLUTE_MS;

  function currentUser(req, crossSite = false) {
    const token = tokenFrom(req, crossSite);
    if (!token) return null;
    const key = sha256(token);
    const s = sessions.get(key);
    if (!s) return null;
    const now = Date.now();
    const user = !expired(s, now) ? users.find(x => x.id === s.userId && x.active) : null;
    if (!user) { sessions.delete(key); return null; }
    s.lastSeen = now;
    return user;
  }

  function startSession(req, userId) {
    const now = Date.now();
    for (const [k, s] of sessions) if (expired(s, now)) sessions.delete(k);
    const token = crypto.randomBytes(32).toString("base64url");
    sessions.set(sha256(token), { userId, createdAt: now, lastSeen: now });
    const secure = proto(req) === "https" ? "; Secure" : "";
    return { token, cookie: `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=${req.basePath || "/"}; Max-Age=${ABSOLUTE_MS / 1000}${secure}` };
  }
  const clearCookie = req => `${COOKIE}=; HttpOnly; SameSite=Strict; Path=${req.basePath || "/"}; Max-Age=0`;

  function dropSessions(userId, exceptReq = null) {
    const keep = exceptReq && tokenFrom(exceptReq) ? sha256(tokenFrom(exceptReq)) : null;
    for (const [k, s] of sessions) if (s.userId === userId && k !== keep) sessions.delete(k);
  }

  // ---------------------------------------------------------------------------
  // ล็อกอินผิดติดกัน
  // ---------------------------------------------------------------------------
  function lockedFor(key) {
    const f = fails.get(key);
    if (!f) return 0;
    if (f.until && f.until < Date.now()) { fails.delete(key); return 0; }
    return f.until ? f.until - Date.now() : 0;
  }
  function recordFail(key) {
    if (fails.size > MAX_TRACKED_FAILS) for (const [k, f] of fails) if (f.until && f.until < Date.now()) fails.delete(k);
    const f = fails.get(key) || { count: 0, until: 0 };
    f.count += 1;
    if (f.count >= MAX_FAILS) f.until = Date.now() + LOCK_MS;
    fails.set(key, f);
  }

  // ---------------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------------
  async function readJson(req, max) {
    try {
      const v = JSON.parse(await readBody(req, max));
      return v && typeof v === "object" && !Array.isArray(v) ? v : null;
    } catch (e) {
      return null;
    }
  }
  const fail = (res, status, error) => send(res, status, { ok: false, error });

  async function handleAuth(req, res, action) {
    if (action === "status" && req.method === "GET") {
      const user = currentUser(req);
      return send(res, 200, {
        ok: true, needsSetup: users.length === 0, canSetup: users.length === 0 && isLoopback(req) && isLocalHost(req) && sameOrigin(req),
        codeEntry: access.settings.codeEntry,   // ช่องใส่รหัสสิทธิ์เปิดอยู่ไหม
        registration: reg.enabled && users.length > 0,   // เปิดให้สมัครเองได้ไหม (ยังไม่มีผู้ดูแลคนแรก = ไม่เปิด)
        user: user ? selfUser(user) : null
      });
    }
    if (action === "portal" && req.method === "GET") {
      const user = currentUser(req);
      if (!user) return fail(res, 401, "กรุณาเข้าสู่ระบบ");
      return send(res, 200, { ok: true, apps: portalFor(user) });
    }
    if (req.method !== "POST") return fail(res, 405, "method not allowed");
    const body = action === "logout" ? {} : await readJson(req, action === "avatar" ? AVATAR_BODY_MAX : undefined);
    if (!body) return fail(res, 400, "ข้อมูลไม่ถูกต้อง");

    if (action === "setup") {
      if (users.length) return fail(res, 409, "มีบัญชีผู้ดูแลแล้ว");
      if (!isLoopback(req) || !isLocalHost(req) || !sameOrigin(req)) return fail(res, 403, "สร้างบัญชีแรกได้จากเครื่องเซิร์ฟเวอร์เท่านั้น (http://localhost)");
      const username = String(body.username || "").trim().toLowerCase();
      if (!validUsername(username)) return fail(res, 400, "ชื่อผู้ใช้ต้องเป็น a-z, 0-9, . _ - ยาว 3–32 ตัว");
      const err = passwordError(body.password, username);
      if (err) return fail(res, 400, err);
      const hash = await hashPassword(body.password);
      if (users.length) return fail(res, 409, "มีบัญชีผู้ดูแลแล้ว");   // กันกดพร้อมกันระหว่างรอ scrypt
      const now = new Date().toISOString();
      const user = { id: crypto.randomUUID(), username, displayName: cleanName(body.displayName) || username, role: "admin", active: true, passwordHash: hash, createdAt: now, lastLoginAt: now };
      users.push(user);
      await saveUsers();
      await audit("setup", req, { target: username }, user);
      return send(res, 200, { ok: true, user: selfUser(user) }, { "Set-Cookie": startSession(req, user.id).cookie });
    }

    if (action === "register") {
      if (!reg.enabled) return fail(res, 403, "ขณะนี้ปิดรับสมัครสมาชิกใหม่");
      // ยังไม่มีผู้ดูแลคนแรก = ห้ามสมัคร (ไม่งั้นคนแรกที่สมัครจะทำให้หน้าสร้างบัญชีผู้ดูแลหายไป)
      if (!users.length) return fail(res, 409, "ระบบยังไม่พร้อม ต้องสร้างบัญชีผู้ดูแลระบบก่อน");
      const username = String(body.username || "").trim().toLowerCase();
      if (!validUsername(username)) return fail(res, 400, "ชื่อผู้ใช้ต้องเป็น a-z, 0-9, . _ - ยาว 3–32 ตัว");
      if (RESERVED_USERNAMES.has(username)) return fail(res, 400, "ชื่อผู้ใช้นี้สงวนไว้ ใช้ชื่ออื่น");
      const name = cleanName(body.displayName);
      if (!name) return fail(res, 400, "กรอกชื่อที่แสดง");
      const err = passwordError(body.password, username);
      if (err) return fail(res, 400, err);
      // จำกัดความถี่ (นับทุกครั้งที่ผ่านการตรวจรูปแบบ — กันทั้งสแปมบัญชีและการไล่เดาว่าชื่อไหนมีแล้ว)
      const now = Date.now(), ip = clientIp(req) || "?";
      const mine = (regHits.ip.get(ip) || []).filter(t => now - t < HOUR);
      regHits.all = regHits.all.filter(t => now - t < HOUR);
      if (mine.length >= reg.perIpPerHour || regHits.all.length >= reg.globalPerHour) {
        await audit("register_limited", req, { target: username.slice(0, 32) });
        return fail(res, 429, "สมัครถี่เกินไป ลองใหม่ภายหลัง");
      }
      regHits.ip.set(ip, [...mine, now]); regHits.all.push(now);
      if (regHits.ip.size > MAX_TRACKED_FAILS) for (const [k, v] of regHits.ip) if (!v.some(t => now - t < HOUR)) regHits.ip.delete(k);
      if (users.some(u => u.username === username)) return fail(res, 409, "ชื่อผู้ใช้นี้ถูกใช้แล้ว");
      // รหัสสิทธิ์ (ไม่บังคับ): ใส่แล้วผิด = ไม่สร้างบัญชีและแจ้งให้แก้ (ไม่ใส่ = ผู้ใช้ทั่วไป ใส่ทีหลังได้)
      const rawCode = typeof body.code === "string" ? body.code.trim() : "";
      let code = null;
      if (rawCode) { const c = checkCode(req, rawCode); if (c.error) return fail(res, c.status, c.error); code = c.code; }
      const hash = await hashPassword(body.password);
      if (users.some(u => u.username === username)) return fail(res, 409, "ชื่อผู้ใช้นี้ถูกใช้แล้ว");   // กันสมัครชื่อเดียวกันพร้อมกันระหว่างรอ scrypt
      const stamp = new Date().toISOString();
      const user = {
        id: crypto.randomUUID(), username, displayName: name, role: reg.role, active: true, passwordHash: hash, createdAt: stamp, lastLoginAt: stamp,
        avatar: { type: "preset", id: [...PRESET_IDS][crypto.randomInt(PRESET_IDS.size)] }   // เริ่มด้วยอวตาร์สุ่ม เปลี่ยนได้ที่หน้าบัญชี
      };
      if (code && !consumeCode(code, user)) return fail(res, 400, "รหัสไม่ถูกต้อง ถูกใช้ไปแล้ว หรือหมดอายุ");   // มีคนใช้ตัดหน้าระหว่างรอ scrypt
      users.push(user);
      await saveUsers();
      if (code) await saveAccess();
      await audit("register", req, { target: username, role: user.role, ...(code ? { code: code.label, systems: user.systems } : {}) }, user);
      const session = startSession(req, user.id);
      return body.client === "app"
        ? send(res, 200, { ok: true, user: selfUser(user), token: session.token })
        : send(res, 200, { ok: true, user: selfUser(user) }, { "Set-Cookie": session.cookie });
    }

    if (action === "login") {
      const username = String(body.username || "").trim().toLowerCase();
      const key = `${clientIp(req)}|${username}`;
      const locked = lockedFor(key);
      if (locked) return fail(res, 429, `ล็อกอินผิดหลายครั้ง ลองใหม่ใน ${Math.ceil(locked / 60000)} นาที`);
      const user = users.find(u => u.username === username);
      const ok = await verifyPassword(body.password, user ? user.passwordHash : dummyHash);   // ไม่มีผู้ใช้ก็เสียเวลาเท่ากัน
      if (!user || !ok || !user.active) {
        recordFail(key);
        await audit("login_failed", req, { target: username.slice(0, 32) });
        return fail(res, 401, "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
      }
      fails.delete(key);
      user.lastLoginAt = new Date().toISOString();
      await saveUsers();
      const session = startSession(req, user.id);
      const viaApp = body.client === "app";
      await audit(viaApp ? "login_app" : "login", req, {}, user);
      // แอป/ระบบอื่นรับ token ไปเก็บเอง ไม่ใช้คุกกี้
      return viaApp
        ? send(res, 200, { ok: true, user: selfUser(user), token: session.token })
        : send(res, 200, { ok: true, user: selfUser(user) }, { "Set-Cookie": session.cookie });
    }

    const user = currentUser(req);
    if (action === "logout") {
      const token = tokenFrom(req);
      if (token) sessions.delete(sha256(token));
      if (user) await audit("logout", req, {}, user);
      return send(res, 200, { ok: true }, { "Set-Cookie": clearCookie(req) });
    }

    if (action === "redeem") {
      if (!user) return fail(res, 401, "กรุณาเข้าสู่ระบบ");
      const c = checkCode(req, body.code);
      if (c.error) { await audit("code_redeem_failed", req, {}, user); return fail(res, c.status, c.error); }
      if (!consumeCode(c.code, user)) return fail(res, 400, "รหัสไม่ถูกต้อง ถูกใช้ไปแล้ว หรือหมดอายุ");
      await saveUsers(); await saveAccess();
      await audit("code_redeem", req, { code: c.code.label, systems: c.code.systems }, user);
      return send(res, 200, { ok: true, user: selfUser(user) });
    }

    if (action === "profile") {
      if (!user) return fail(res, 401, "กรุณาเข้าสู่ระบบ");
      const name = cleanName(body.displayName);
      if (!name) return fail(res, 400, "กรอกชื่อที่แสดง");
      user.displayName = name;
      await saveUsers();
      await audit("profile_update", req, {}, user);
      return send(res, 200, { ok: true, user: selfUser(user) });
    }

    if (action === "avatar") {
      if (!user) return fail(res, 401, "กรุณาเข้าสู่ระบบ");
      let kind;
      if (body.clear === true) {
        user.avatar = null; kind = "clear";
        await removeAvatarFile(user.id);
      } else if (typeof body.preset === "string") {
        if (!PRESET_IDS.has(body.preset)) return fail(res, 400, "ไม่พบอวตาร์นี้");
        user.avatar = { type: "preset", id: body.preset }; kind = "preset";
        await removeAvatarFile(user.id);
      } else if (typeof body.photo === "string") {
        const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(body.photo);
        if (!m) return fail(res, 400, "รองรับเฉพาะรูป JPEG");
        const buf = Buffer.from(m[1], "base64");
        if (buf.length > AVATAR_MAX_BYTES) return fail(res, 400, "รูปใหญ่เกินไป (สูงสุด 200 KB)");
        const size = jpegSize(buf);
        if (!size) return fail(res, 400, "ไฟล์รูปไม่ถูกต้อง");
        if (size.w !== size.h || size.w < AVATAR_PX[0] || size.w > AVATAR_PX[1]) return fail(res, 400, `รูปต้องเป็นสี่เหลี่ยมจัตุรัส ${AVATAR_PX[0]}–${AVATAR_PX[1]} พิกเซล`);
        // จำกัดความถี่เฉพาะการเขียนรูปจริง (ที่เปลืองดิสก์) — คำขอที่ข้อมูลผิดถูกปฏิเสธไปก่อนหน้านี้แล้ว ไม่นับ
        const now = Date.now(), recent = (avatarUse.get(user.id) || []).filter(t => now - t < 60_000);
        if (recent.length >= AVATAR_PER_MIN) return fail(res, 429, "อัปโหลดรูปถี่เกินไป ลองใหม่ในอีกสักครู่");
        avatarUse.set(user.id, [...recent, now]);
        const file = avatarFile(user.id), tmp = `${file}.${crypto.randomBytes(4).toString("hex")}.tmp`;
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(tmp, buf, { mode: 0o600 });
        await fs.rename(tmp, file);
        user.avatar = { type: "photo", at: Date.now() }; kind = "photo";
      } else {
        return fail(res, 400, "ข้อมูลไม่ถูกต้อง");
      }
      await saveUsers();
      await audit("avatar_update", req, { kind }, user);
      return send(res, 200, { ok: true, user: selfUser(user) });
    }

    if (action === "password") {
      if (!user) return fail(res, 401, "กรุณาเข้าสู่ระบบ");
      const key = `${clientIp(req)}|pw:${user.username}`;
      if (lockedFor(key)) return fail(res, 429, "กรอกรหัสผ่านเดิมผิดหลายครั้ง ลองใหม่ภายหลัง");
      if (!(await verifyPassword(body.current, user.passwordHash))) {
        recordFail(key);
        return fail(res, 400, "รหัสผ่านเดิมไม่ถูกต้อง");
      }
      const err = passwordError(body.next, user.username);
      if (err) return fail(res, 400, err);
      if (body.next === body.current) return fail(res, 400, "รหัสผ่านใหม่ต้องไม่เหมือนรหัสเดิม");
      fails.delete(key);
      user.passwordHash = await hashPassword(body.next);
      delete user.mustChange;
      await saveUsers();
      dropSessions(user.id, req);   // อุปกรณ์อื่นที่ล็อกอินค้างไว้ต้องเข้าใหม่
      await audit("password_change", req, {}, user);
      return send(res, 200, { ok: true, user: selfUser(user) });
    }
    return fail(res, 404, "not found");
  }

  async function handleAdmin(req, res, url, parts) {
    const me = currentUser(req);
    if (!me) return fail(res, 401, "กรุณาเข้าสู่ระบบ");
    if (!isPower(me)) return fail(res, 403, "เฉพาะผู้ดูแลระบบและผู้อำนวยการ");
    if (me.mustChange) return fail(res, 403, "ต้องเปลี่ยนรหัสผ่านชั่วคราวก่อนใช้งานส่วนนี้");   // เซิร์ฟเวอร์บังคับเอง ไม่พึ่งแค่ข้อความเตือนในหน้าเว็บ
    const [resource, id, sub] = parts;
    const NO_ADMIN = "ผู้อำนวยการแก้ไขหรือลบบัญชีผู้ดูแลระบบไม่ได้";
    const protectedAdmin = target => me.role !== "admin" && target.role === "admin";   // ผู้อำนวยการแตะบัญชีผู้ดูแลระบบไม่ได้

    if (resource === "summary" && req.method === "GET") {
      return send(res, 200, { ok: true, users: { total: users.length, active: users.filter(u => u.active).length }, sessions: sessions.size, ...info() });
    }
    if (resource === "audit" && req.method === "GET") {
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 100, 1), AUDIT_LIMIT);
      return send(res, 200, { ok: true, items: await readAudit(limit) });
    }
    if (resource === "access") {
      if (!id && req.method === "GET") {
        return send(res, 200, { ok: true, systems: SYSTEMS, settings: access.settings, codes: [...access.codes].reverse().map(publicCode) });
      }
      if (id === "settings" && !sub && req.method === "PATCH") {
        const body = await readJson(req);
        if (!body || typeof body.codeEntry !== "boolean") return fail(res, 400, "ข้อมูลไม่ถูกต้อง");
        access.settings.codeEntry = body.codeEntry;
        await saveAccess();
        await audit("code_entry_toggle", req, { target: body.codeEntry ? "เปิดช่องใส่รหัส" : "ปิดช่องใส่รหัส" }, me);
        return send(res, 200, { ok: true, settings: access.settings });
      }
      if (id === "codes" && !sub && req.method === "POST") {
        const body = await readJson(req);
        const list = body && cleanSystems(body.systems === undefined ? [] : body.systems);
        const mc = body && typeof body.memberCode === "string" && body.memberCode.trim() ? body.memberCode.trim().toUpperCase() : "";
        if (mc && !member) return fail(res, 400, "เซิร์ฟเวอร์นี้ไม่มีทะเบียนสมาชิกให้ผูก");
        if (mc && (!MEMBER_RE.test(mc) || !member(mc))) return fail(res, 400, "ไม่พบเลขสมาชิกนี้ในทะเบียน");
        if (mc && memberTaken(mc, null)) return fail(res, 409, "เลขสมาชิกนี้ผูกกับบัญชีอื่นแล้ว");
        if (!list || (!list.length && !mc)) return fail(res, 400, "เลือกระบบที่รหัสนี้จะให้สิทธิ์อย่างน้อย 1 ระบบ หรือระบุเลขสมาชิก");
        const days = body.expiresDays === undefined || body.expiresDays === null || body.expiresDays === 0 ? 0 : Number(body.expiresDays);
        if (!Number.isInteger(days) || days < 0 || days > 365) return fail(res, 400, "อายุรหัสต้องเป็น 1–365 วัน (หรือไม่หมดอายุ)");
        if (access.codes.filter(c => codeStatus(c) === "active").length >= 500) return fail(res, 400, "มีรหัสที่ยังไม่ถูกใช้มากเกินไป ยกเลิกรหัสเก่าก่อน");
        const plain = newCode();
        const item = {
          id: crypto.randomUUID(), hash: sha256(normCode(plain)), label: cleanName(body.label).slice(0, 60) || "รหัสสิทธิ์", systems: list, ...(mc ? { memberCode: mc } : {}),
          createdAt: new Date().toISOString(), createdBy: me.username, expiresAt: days ? new Date(Date.now() + days * DAY).toISOString() : null
        };
        access.codes.push(item);
        await saveAccess();
        await audit("code_create", req, { target: item.label, systems: list, ...(mc ? { member: mc } : {}) }, me);
        return send(res, 200, { ok: true, code: plain, item: publicCode(item) });   // รหัสจริงเห็นครั้งเดียวตรงนี้ — เซิร์ฟเวอร์เก็บแค่ hash
      }
      if (id === "codes" && sub && req.method === "DELETE") {
        const item = access.codes.find(c => c.id === sub);
        if (!item) return fail(res, 404, "ไม่พบรหัสนี้");
        if (item.usedAt) return fail(res, 409, "รหัสนี้ถูกใช้ไปแล้ว");
        item.revokedAt = new Date().toISOString();
        await saveAccess();
        await audit("code_revoke", req, { target: item.label }, me);
        return send(res, 200, { ok: true });
      }
      return fail(res, 404, "not found");
    }
    if (resource !== "users") return fail(res, 404, "not found");

    if (!id) {
      if (req.method === "GET") return send(res, 200, { ok: true, users: users.map(publicUser), roles: ROLES, systems: SYSTEMS });
      if (req.method !== "POST") return fail(res, 405, "method not allowed");
      const body = await readJson(req);
      if (!body) return fail(res, 400, "ข้อมูลไม่ถูกต้อง");
      const username = String(body.username || "").trim().toLowerCase();
      if (!validUsername(username)) return fail(res, 400, "ชื่อผู้ใช้ต้องเป็น a-z, 0-9, . _ - ยาว 3–32 ตัว");
      if (users.some(u => u.username === username)) return fail(res, 409, "ชื่อผู้ใช้นี้มีอยู่แล้ว");
      if (!Object.hasOwn(ROLES, body.role)) return fail(res, 400, "สิทธิ์ไม่ถูกต้อง");
      if (body.role === "admin" && me.role !== "admin") return fail(res, 403, "ผู้อำนวยการสร้างบัญชีผู้ดูแลระบบไม่ได้");
      const err = passwordError(body.password, username);
      if (err) return fail(res, 400, err);
      const hash = await hashPassword(body.password);
      if (users.some(u => u.username === username)) return fail(res, 409, "ชื่อผู้ใช้นี้มีอยู่แล้ว");
      const sys = body.systems === undefined ? [] : cleanSystems(body.systems);
      if (!sys) return fail(res, 400, "ระบบที่เลือกไม่ถูกต้อง");
      const user = { id: crypto.randomUUID(), username, displayName: cleanName(body.displayName) || username, role: body.role, systems: sys, active: true, mustChange: true, passwordHash: hash, createdAt: new Date().toISOString() };
      users.push(user);
      await saveUsers();
      await audit("user_create", req, { target: username, role: user.role }, me);
      return send(res, 200, { ok: true, user: selfUser(user) });
    }

    const user = users.find(u => u.id === id);
    if (!user) return fail(res, 404, "ไม่พบผู้ใช้");

    if (sub === "password" && req.method === "POST") {
      if (protectedAdmin(user)) return fail(res, 403, NO_ADMIN);
      const body = await readJson(req);
      if (!body) return fail(res, 400, "ข้อมูลไม่ถูกต้อง");
      const err = passwordError(body.password, user.username);
      if (err) return fail(res, 400, err);
      user.passwordHash = await hashPassword(body.password);
      user.mustChange = user.id !== me.id;
      await saveUsers();
      dropSessions(user.id, user.id === me.id ? req : null);
      await audit("user_password_reset", req, { target: user.username }, me);
      return send(res, 200, { ok: true, user: selfUser(user) });
    }
    if (sub) return fail(res, 404, "not found");

    const isLastAdmin = user.role === "admin" && user.active && activeAdmins().length === 1;
    if (req.method === "PATCH") {
      if (protectedAdmin(user)) return fail(res, 403, NO_ADMIN);
      const body = await readJson(req);
      if (!body) return fail(res, 400, "ข้อมูลไม่ถูกต้อง");
      if (body.role !== undefined && !Object.hasOwn(ROLES, body.role)) return fail(res, 400, "สิทธิ์ไม่ถูกต้อง");
      if (body.role === "admin" && me.role !== "admin") return fail(res, 403, "ผู้อำนวยการตั้งใครเป็นผู้ดูแลระบบไม่ได้");
      if (body.active === false && user.id === me.id) return fail(res, 400, "ปิดบัญชีตัวเองไม่ได้");
      if (isLastAdmin && ((body.role !== undefined && body.role !== "admin") || body.active === false)) return fail(res, 400, "ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 บัญชี");
      const sys = body.systems === undefined ? undefined : cleanSystems(body.systems);
      if (sys === null) return fail(res, 400, "ระบบที่เลือกไม่ถูกต้อง");
      let mcPatch;
      if (body.memberCode !== undefined) {
        if (!member) return fail(res, 400, "เซิร์ฟเวอร์นี้ไม่มีทะเบียนสมาชิกให้ผูก");
        mcPatch = body.memberCode === null || body.memberCode === "" ? null : String(body.memberCode).trim().toUpperCase();
        if (mcPatch && (!MEMBER_RE.test(mcPatch) || !member(mcPatch))) return fail(res, 400, "ไม่พบเลขสมาชิกนี้ในทะเบียน");
        if (mcPatch && memberTaken(mcPatch, user.id)) return fail(res, 409, "เลขสมาชิกนี้ผูกกับบัญชีอื่นแล้ว");
      }
      const name = body.displayName !== undefined ? cleanName(body.displayName) : user.displayName;
      if (!name) return fail(res, 400, "กรอกชื่อที่แสดง");
      const changes = {};
      if (mcPatch !== undefined && mcPatch !== (user.memberCode || null)) { changes.memberCode = mcPatch; if (mcPatch) user.memberCode = mcPatch; else delete user.memberCode; }
      if (sys && JSON.stringify([...sys].sort()) !== JSON.stringify([...userSystems(user)].sort())) { changes.systems = sys; user.systems = sys; }
      if (body.role !== undefined && body.role !== user.role) { changes.role = body.role; user.role = body.role; }
      if (typeof body.active === "boolean" && body.active !== user.active) { changes.active = body.active; user.active = body.active; }
      if (name !== user.displayName) { changes.displayName = name; user.displayName = name; }
      await saveUsers();
      if (changes.active === false) dropSessions(user.id);
      await audit("user_update", req, { target: user.username, changes }, me);
      return send(res, 200, { ok: true, user: selfUser(user) });
    }
    if (req.method === "DELETE") {
      if (protectedAdmin(user)) return fail(res, 403, NO_ADMIN);
      if (user.id === me.id) return fail(res, 400, "ลบบัญชีตัวเองไม่ได้");
      if (isLastAdmin) return fail(res, 400, "ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 บัญชี");
      users = users.filter(u => u.id !== user.id);
      await saveUsers();
      await removeAvatarFile(user.id);
      dropSessions(user.id);
      await audit("user_delete", req, { target: user.username }, me);
      return send(res, 200, { ok: true });
    }
    return fail(res, 405, "method not allowed");
  }

  // โปรไฟล์แบบย่อให้หน้าเว็บของเทศบาล (เช่น www.thakhantho.com) แสดงว่าใครล็อกอินอยู่
  // ตอบเฉพาะเมื่อ Origin ตรงกับ profileOrigins ทุกตัวอักษร · ได้แค่ชื่อ/ชื่อที่แสดง/รูป — ไม่มีบทบาท สิทธิ์ เลขสมาชิก
  const PROFILE_ORIGINS = new Set(profileOrigins);
  const isProfileOrigin = origin => typeof origin === "string" && PROFILE_ORIGINS.has(origin);
  function profileFor(req) {
    if (req.headers.origin ? !(isProfileOrigin(req.headers.origin) || sameOrigin(req)) : !req.basePath) return null;
    const u = currentUser(req, true);
    return u ? { username: u.username, displayName: u.displayName, avatar: publicAvatar(u) } : null;
  }

  async function handleAvatarGet(req, res, id) {
    if (req.method !== "GET") return fail(res, 405, "method not allowed");
    if (!currentUser(req)) return fail(res, 401, "กรุณาเข้าสู่ระบบ");
    const owner = UUID_RE.test(id || "") ? users.find(u => u.id === id && u.avatar?.type === "photo") : null;
    if (!owner) return fail(res, 404, "not found");
    let buf;
    try { buf = await fs.readFile(avatarFile(owner.id)); } catch (e) { return fail(res, 404, "not found"); }
    res.writeHead(200, {
      "Content-Type": "image/jpeg", "Content-Length": buf.length, "Cache-Control": "private, max-age=86400", Vary: "Cookie, Authorization",
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Cross-Origin-Resource-Policy": "same-site"   // same-site: ให้หน้าใต้ thakhantho.com ฝังรูปได้ (ยังต้องมีคุกกี้ล็อกอิน)
    });
    res.end(buf);
  }

  /** คืน true ถ้า path นี้เป็นของโมดูลนี้ (ตอบไปแล้ว) */
  async function handle(req, res, url) {
    const parts = url.pathname.split("/").filter(Boolean);   // ["api", "auth", ...]
    if (parts[1] === "auth") { await handleAuth(req, res, parts[2]); return true; }
    if (parts[1] === "admin") { await handleAdmin(req, res, url, parts.slice(2)); return true; }
    if (parts[1] === "avatar") { await handleAvatarGet(req, res, parts[2]); return true; }
    return false;
  }

  return { load, handle, currentUser, profileFor, isProfileOrigin, canUse, userById, ssoUser, audit, selfOrigin, sameOrigin, roles: ROLES, hasUsers: () => users.length > 0 };
}
