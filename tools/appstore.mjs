/**
 * ที่เก็บไฟล์ APK + ทะเบียนเวอร์ชันแอป (ระบบอัปเดต) บนเซิร์ฟเวอร์เทศบาลเอง
 *
 *   GET  /downloads/apps/<รหัส>.apk          สาธารณะ — ดาวน์โหลด APK ล่าสุดของแอปนั้น (ไฟล์อยู่ <DATA>/appstore/apps/)
 *   GET  /api/appstore/releases            ผู้ดูแลระบบ — รายการรุ่นที่ปล่อยแล้ว
 *   POST /api/appstore/publish?app=&versionName=&versionCode=[&minVersionCode=][&name=][&notes=]
 *                                           ผู้ดูแลระบบ — ตัวไฟล์ APK เป็น body (ไบนารี) → เก็บไฟล์ + เขียนทะเบียน
 *
 * ทะเบียน releases.json อยู่ในโฟลเดอร์ข้อมูลของระบบล็อกอินกลาง (<root>\login-data — โปรเซส TKT Login อ่านเองทุกครั้งที่ไฟล์เปลี่ยน
 * แล้วตอบแอปที่ GET /api/apps/releases) · ไม่มี login-data (เครื่องพัฒนา) = เก็บในโฟลเดอร์ข้อมูลเดียวกัน · แก้ด้วย TKT_RELEASES_DIR
 * ลิงก์ในทะเบียนใช้ TKT_DOWNLOAD_BASE (ค่าเริ่มต้น https://www.thakhantho.com/water)
 * ข้อกำหนด: versionCode ต้องมากกว่ารุ่นที่ปล่อยไว้ · APK ต้องเซ็นด้วยกุญแจเดียวกับรุ่นที่ติดตั้ง (Android ไม่ให้ติดตั้งทับถ้าไม่ตรง)
 */
import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MAX_APK = 80 * 1024 * 1024;
const intIn = (v, lo, hi) => /^\d+$/.test(String(v ?? "")) && Number(v) >= lo && Number(v) <= hi;

export function createAppStore({ dataDir, send, audit, env = process.env }) {
  const apkDir = path.join(dataDir, "appstore", "apps");
  const relDir = env.TKT_RELEASES_DIR ? path.resolve(env.TKT_RELEASES_DIR)
    : existsSync(path.join(dataDir, "..", "login-data")) ? path.resolve(dataDir, "..", "login-data") : dataDir;
  const relFile = path.join(relDir, "releases.json");
  const base = String(env.TKT_DOWNLOAD_BASE || "https://www.thakhantho.com/water").replace(/\/+$/, "");
  let queue = Promise.resolve();   // เขียนทะเบียนทีละคำขอ

  async function readReg() { try { const j = JSON.parse(await fs.readFile(relFile, "utf8")); return j && typeof j.apps === "object" && j.apps ? j : { apps: {} }; } catch (e) { return { apps: {} }; } }

  function readBinary(req, limit) {
    return new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      req.on("data", c => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });
  }

  /** GET /downloads/apps/<รหัส>.apk — คืน true เมื่อจัดการแล้ว */
  async function download(req, res, pathname) {
    const m = /^\/downloads\/apps\/([a-z0-9][a-z0-9._-]{0,63})\.apk$/.exec(pathname);
    if (!m || (req.method !== "GET" && req.method !== "HEAD")) return false;
    let st; const file = path.join(apkDir, m[1] + ".apk");
    try { st = await fs.stat(file); } catch (e) { send(res, 404, { ok: false, error: "not found" }); return true; }
    res.writeHead(200, { "Content-Type": "application/vnd.android.package-archive", "Content-Length": st.size, "Cache-Control": "no-cache",
      "Content-Disposition": `attachment; filename="${m[1]}.apk"`, "X-Content-Type-Options": "nosniff" });
    if (req.method === "HEAD") { res.end(); return true; }
    const { createReadStream } = await import("node:fs");
    createReadStream(file).pipe(res);
    return true;
  }

  /** /api/appstore/* — คืน true เมื่อจัดการแล้ว (เรียกหลังตรวจล็อกอินแล้ว) */
  async function api(req, res, url, user) {
    if (url.pathname === "/api/appstore/releases" && req.method === "GET") {
      if (user.role !== "admin") { send(res, 403, { ok: false, error: "forbidden" }); return true; }
      send(res, 200, { ok: true, apps: (await readReg()).apps, downloadBase: base }); return true;
    }
    if (url.pathname !== "/api/appstore/publish" || req.method !== "POST") return false;
    if (user.role !== "admin") { send(res, 403, { ok: false, error: "forbidden" }); return true; }
    const q = url.searchParams, bad = (status, error) => { send(res, status, { ok: false, error }); return true; };
    const id = q.get("app") || "", versionName = (q.get("versionName") || "").trim().slice(0, 30);
    if (!ID_RE.test(id)) return bad(400, "รหัสแอปไม่ถูกต้อง");
    if (!versionName) return bad(400, "ยังไม่ได้ใส่ชื่อรุ่น");
    if (!intIn(q.get("versionCode"), 1, 2_000_000_000)) return bad(400, "รหัสรุ่น (versionCode) ต้องเป็นเลขจำนวนเต็ม");
    const versionCode = Number(q.get("versionCode"));
    const reg = await readReg(), old = reg.apps[id] || {};
    const minVersionCode = q.get("minVersionCode") ? Number(q.get("minVersionCode")) : (old.minVersionCode || 1);
    if (!intIn(minVersionCode, 1, versionCode)) return bad(400, "รุ่นต่ำสุดที่ใช้ได้ต้องไม่เกินรหัสรุ่นนี้");
    if (old.versionCode && versionCode <= old.versionCode) return bad(409, `รหัสรุ่นต้องมากกว่ารุ่นที่ปล่อยไว้แล้ว (${old.versionCode})`);
    let buf; try { buf = await readBinary(req, MAX_APK); } catch (e) { return bad(413, "ไฟล์ใหญ่เกิน 80 MB หรืออ่านไม่ได้"); }
    if (buf.length < 100_000 || buf[0] !== 0x50 || buf[1] !== 0x4b) return bad(400, "ไม่ใช่ไฟล์ APK");
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    const entry = { name: (q.get("name") || old.name || id).trim().slice(0, 80), versionName, versionCode, minVersionCode,
      url: `${base}/downloads/apps/${id}.apk`, sha256, size: buf.length, notes: (q.get("notes") || "").trim().slice(0, 500), releasedAt: new Date().toISOString() };
    await (queue = queue.then(async () => {
      await fs.mkdir(apkDir, { recursive: true });
      const tmp = path.join(apkDir, `${id}.apk.tmp`);
      await fs.writeFile(tmp, buf);
      await fs.copyFile(tmp, path.join(apkDir, `${id}-${versionCode}.apk`));
      await fs.rename(tmp, path.join(apkDir, `${id}.apk`));
      const cur = await readReg(); cur.apps[id] = entry;
      await fs.mkdir(relDir, { recursive: true });
      await fs.writeFile(relFile + ".tmp", JSON.stringify(cur, null, 2));
      await fs.rename(relFile + ".tmp", relFile);
    }, () => {}));
    if (audit) await audit("app_publish", req, { app: id, versionName, versionCode, size: buf.length }, user);
    send(res, 200, { ok: true, entry }); return true;
  }

  /**
   * ลงทะเบียนรุ่นใหม่เองจาก <root>/release/<รหัส>.apk + <รหัส>.apk.json (ส่งมากับโค้ดตอน Deploy — tools/stage-release.mjs)
   * เฉพาะรุ่นที่ versionCode สูงกว่าที่ปล่อยไว้ · ไฟล์ต้องตรง sha256/ขนาดในไฟล์กำกับ · เรียกตอนเปิดเซิร์ฟเวอร์ (Deploy = รีสตาร์ต) และทุกชั่วโมง
   */
  async function autoPublish(root, log = console.log) {
    const dir = path.join(root, "release"); let names;
    try { names = (await fs.readdir(dir)).filter(n => n.endsWith(".apk.json")); } catch (e) { return []; }
    const done = [];
    for (const n of names) {
      const id = n.slice(0, -".apk.json".length);
      try {
        if (!ID_RE.test(id)) continue;
        const m = JSON.parse(await fs.readFile(path.join(dir, n), "utf8")), buf = await fs.readFile(path.join(dir, id + ".apk"));
        if (!intIn(m.versionCode, 1, 2_000_000_000) || !m.versionName || buf.length < 100_000 || buf[0] !== 0x50 || buf[1] !== 0x4b) { log("[appstore] ข้าม " + id + ": ไฟล์/ข้อมูลรุ่นไม่ถูกต้อง"); continue; }
        const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
        if (sha256 !== m.sha256 || buf.length !== m.size) { log("[appstore] ข้าม " + id + ": sha256/ขนาดไม่ตรงไฟล์กำกับ"); continue; }
        const reg = await readReg(), old = reg.apps[id] || {};
        if (old.versionCode && old.versionCode >= m.versionCode) continue;
        const min = intIn(m.minVersionCode, 1, m.versionCode) ? Number(m.minVersionCode) : 1;
        const entry = { name: String(m.name || old.name || id).slice(0, 80), versionName: String(m.versionName).slice(0, 30), versionCode: Number(m.versionCode), minVersionCode: min,
          url: base + "/downloads/apps/" + id + ".apk", sha256, size: buf.length, notes: String(m.notes || "").slice(0, 500), releasedAt: new Date().toISOString() };
        await (queue = queue.then(async () => {
          await fs.mkdir(apkDir, { recursive: true });
          await fs.writeFile(path.join(apkDir, id + ".apk.tmp"), buf);
          await fs.copyFile(path.join(apkDir, id + ".apk.tmp"), path.join(apkDir, id + "-" + entry.versionCode + ".apk"));
          await fs.rename(path.join(apkDir, id + ".apk.tmp"), path.join(apkDir, id + ".apk"));
          const cur = await readReg(); cur.apps[id] = entry;
          await fs.mkdir(relDir, { recursive: true });
          await fs.writeFile(relFile + ".tmp", JSON.stringify(cur, null, 2)); await fs.rename(relFile + ".tmp", relFile);
        }, () => {}));
        log("[appstore] ปล่อยแอปอัตโนมัติ: " + id + " " + entry.versionName + " (" + entry.versionCode + ")");
        done.push(id);
        if (audit) await audit("app_publish", null, { app: id, versionName: entry.versionName, versionCode: entry.versionCode, size: buf.length, auto: true }, { username: "deploy" });
      } catch (e) { log("[appstore] ปล่อย " + id + " ไม่ได้: " + e.message); }
    }
    return done;
  }

  return { download, api, autoPublish, relFile, apkDir };
}
