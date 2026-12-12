/**
 * Log in by Toe — ทะเบียนเวอร์ชันแอปกลาง (ระบบอัปเดตของทุกแอปของเทศบาล)
 *
 *   GET /api/apps/releases            → { ok, apps: { "<รหัสแอป>": { name, versionName, versionCode, minVersionCode, url, sha256, size, notes, releasedAt } } }
 *   GET /api/apps/releases?app=<รหัส>  → { ok, app: "<รหัส>", latest: { … } }   (ไม่พบ = 404)
 *
 * ข้อมูลอยู่ที่ <DATA_DIR>/releases.json (ไม่อยู่ใน git — เขียนโดยสคริปต์เผยแพร่ของแต่ละแอป เช่น tools/publish-app.ps1 ของระบบประปา)
 *   { "apps": { "prapasmart-staff": { "name": "ประปาสมาร์ท", "versionName": "1.1.0", "versionCode": 2, "minVersionCode": 1,
 *                "url": "https://…/downloads/apps/prapasmart-staff.apk", "sha256": "<64 hex>", "size": 6248032,
 *                "notes": "ข้อความสั้น ๆ ว่ามีอะไรใหม่", "releasedAt": "2026-11-16T03:00:00Z" } } }
 *
 * สาธารณะ (ไม่ต้องล็อกอิน — แอปเช็กตั้งแต่หน้าล็อกอิน) · เฉพาะข้อมูลที่เปิดเผยได้อยู่แล้ว (ลิงก์ดาวน์โหลดสาธารณะ) · อ่านอย่างเดียว ไม่ใช้คุกกี้
 * versionCode เป็นเลขจำนวนเต็มเพิ่มขึ้นเรื่อย ๆ (ตรงกับ versionCode ของ Android) — แอปที่ versionCode ต่ำกว่า = มีรุ่นใหม่ ·
 * ต่ำกว่า minVersionCode = ต้องอัปเดตก่อนใช้งาน (แอปบังคับ)
 * ไฟล์ผิดรูปแบบ/รายการผิดรูปแบบ: รายการนั้นถูกข้าม (ไม่ล้มทั้งระบบ) · อ่านไฟล์ใหม่ทุกครั้งที่ไฟล์เปลี่ยน ไม่ต้องรีสตาร์ต
 */
import { promises as fs } from "node:fs";
import path from "node:path";

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const URL_RE = /^https?:\/\/[^\s"'<>]{4,500}$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const isInt = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const text = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** ตรวจ/ทำความสะอาดหนึ่งรายการ — คืน null ถ้าใช้ไม่ได้ */
export function cleanRelease(id, r) {
  if (!ID_RE.test(id) || !r || typeof r !== "object" || Array.isArray(r)) return null;
  if (!isInt(r.versionCode, 1, 2_000_000_000) || !URL_RE.test(String(r.url || ""))) return null;
  const versionName = text(r.versionName, 30);
  if (!versionName) return null;
  const min = isInt(r.minVersionCode, 1, r.versionCode) ? r.minVersionCode : 1;   // ค่าที่เกิน versionCode = ผิด → ไม่บังคับ
  return {
    name: text(r.name, 80) || id, versionName, versionCode: r.versionCode, minVersionCode: min, url: r.url,
    sha256: SHA_RE.test(String(r.sha256 || "")) ? r.sha256 : null,
    size: isInt(r.size, 1, 2_000_000_000) ? r.size : null,
    notes: text(r.notes, 500), releasedAt: text(r.releasedAt, 40) || null
  };
}

export function createReleases({ dataDir }) {
  const file = path.join(dataDir, "releases.json");
  let cache = { mtime: -1, apps: {} };

  async function load() {
    let st;
    try { st = await fs.stat(file); } catch (e) { cache = { mtime: -1, apps: {} }; return cache.apps; }
    if (st.mtimeMs === cache.mtime) return cache.apps;
    try {
      const raw = JSON.parse(await fs.readFile(file, "utf8"));
      const apps = {};
      for (const [id, r] of Object.entries((raw && raw.apps) || {})) { const c = cleanRelease(id, r); if (c) apps[id] = c; }
      cache = { mtime: st.mtimeMs, apps };
    } catch (e) {
      console.error("อ่าน releases.json ไม่ได้ (ใช้ค่าล่าสุดที่อ่านได้):", e.message);
    }
    return cache.apps;
  }

  /** ตอบคำขอ GET /api/apps/releases — คืน true เมื่อจัดการแล้ว */
  async function handle(req, res, url, send) {
    const cors = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache" };   // สาธารณะ อ่านอย่างเดียว ไม่ใช้คุกกี้ → เปิดให้ทุกที่มา (แอป Capacitor, หน้าเว็บอื่น)
    if (req.method === "OPTIONS") { res.writeHead(204, { ...cors, "Access-Control-Allow-Methods": "GET", "Access-Control-Max-Age": "600" }); res.end(); return true; }
    if (req.method !== "GET") { send(res, 405, { ok: false, error: "method not allowed" }, cors); return true; }
    const apps = await load();
    const want = url.searchParams.get("app");
    if (want === null) { send(res, 200, { ok: true, apps }, cors); return true; }
    if (!Object.hasOwn(apps, want)) { send(res, 404, { ok: false, error: "unknown app" }, cors); return true; }
    send(res, 200, { ok: true, app: want, latest: apps[want] }, cors);
    return true;
  }

  return { load, handle };
}
