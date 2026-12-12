/**
 * เซิร์ฟเวอร์ประปาเปิด TKT Login (login/server.mjs) ให้เอง — ไม่ต้องลงงาน Task Scheduler ด้วยสิทธิ์ Admin ที่เครื่องเซิร์ฟเวอร์
 * (ผู้ใช้สั่ง 2026-12-10: ย้ายระบบล็อกอินกลางมาเครื่องโรงนาตาลจากระยะไกล ผ่านการ deploy อย่างเดียว)
 *
 * ทำงานเฉพาะเมื่อ: TKT_AUTH=central · TKT_SSO_CLIENT=tkt-water-prod หรือ TKT_PUBLIC_URL มี https://water.thakhantho.com (เทศบาลท่าคันโทเท่านั้น) · มี login/server.mjs ·
 *                  ตั้ง TKT_DATA_DIR (รู้ <root>) · ไม่ได้ตั้ง TKT_EMBED_LOGIN=off (setup-login-local.ps1 ตั้ง off เมื่อลงงาน "TKT Login" แยก)
 *
 *   <root>\login.env      SSO_SECRET_TKT_WATER_PROD=… (ไม่มี = สร้างใหม่) — ใช้ร่วมกับ tools\login-run.cmd
 *   <root>\login-data     ข้อมูลบัญชี · ยังไม่มี users.json + มี login-seed/users.json ใน repo = ใช้เป็นบัญชีผู้ดูแลคนแรก
 *   <root>\logs\login.log
 * ทับค่าใน server.env: TKT_CENTRAL_INTERNAL=http://127.0.0.1:<port> · TKT_CENTRAL_PUBLIC=https://www.thakhantho.com/login · TKT_SSO_SECRET
 * ดูแล: ทุก 10 วินาที ถ้า /api/health ไม่ตอบและไม่มีตัวลูกที่ยังทำงาน → เปิดใหม่ (server-update.ps1 ปิดพอร์ต 8790 เมื่อ login/ เปลี่ยน → เปิดใหม่ด้วยโค้ดใหม่)
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, openSync } from "node:fs";
import crypto from "node:crypto";
import path from "node:path";

export function setupEmbeddedLogin({ repoRoot, dataDir, env = process.env, log = console.log }) {
  const server = path.join(repoRoot, "login", "server.mjs");
  const thakhantho = env.TKT_SSO_CLIENT === "tkt-water-prod" || /(^|,)\s*https:\/\/water\.thakhantho\.com\/?\s*(,|$)/.test(env.TKT_PUBLIC_URL || "");
  const on = (env.TKT_AUTH || "").toLowerCase() === "central" && thakhantho &&
    !!env.TKT_DATA_DIR && existsSync(server) && (env.TKT_EMBED_LOGIN || "").toLowerCase() !== "off";
  if (!on) return { enabled: false };

  const port = Number(env.TKT_EMBED_LOGIN_PORT) || 8790;
  const root = path.dirname(dataDir);
  const envFile = path.join(root, "login.env");
  const loginData = path.join(root, "login-data");
  const logFile = path.join(root, "logs", "login.log");

  // รหัสลับร่วม (อ่านจาก login.env — ไม่มีก็สร้าง)
  const extra = {};
  let lines = [];
  try { lines = readFileSync(envFile, "utf8").split(/\r?\n/); } catch { /* ยังไม่มี */ }
  for (const l of lines) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()); if (m) extra[m[1]] = m[2].trim(); }
  if (!extra.SSO_SECRET_TKT_WATER_PROD) {
    extra.SSO_SECRET_TKT_WATER_PROD = crypto.randomBytes(32).toString("hex");
    lines = lines.filter(l => l.trim() && !/^SSO_SECRET_TKT_WATER_PROD=/.test(l.trim()));
    if (!lines.length) lines.push("# TKT Login settings (NOT in git). Shared with the water server.");
    lines.push("SSO_SECRET_TKT_WATER_PROD=" + extra.SSO_SECRET_TKT_WATER_PROD);
    writeFileSync(envFile, lines.join("\r\n") + "\r\n");
    log("TKT Login: สร้างรหัสลับใหม่ใน " + envFile);
  }

  // บัญชีผู้ดูแลคนแรก (ครั้งเดียว — มีบัญชีแล้วไม่แตะ)
  mkdirSync(loginData, { recursive: true });
  mkdirSync(path.dirname(logFile), { recursive: true });
  const seed = env.TKT_EMBED_LOGIN_SEED || path.join(repoRoot, "login-seed", "users.json");   // ตัวแปรนี้ใช้ในชุดทดสอบ
  if (!existsSync(path.join(loginData, "users.json")) && existsSync(seed)) {
    copyFileSync(seed, path.join(loginData, "users.json"));
    log("TKT Login: ใช้บัญชีผู้ดูแลคนแรกจาก login-seed/users.json");
  }

  env.TKT_CENTRAL_INTERNAL = `http://127.0.0.1:${port}`;
  env.TKT_CENTRAL_PUBLIC = env.TKT_EMBED_LOGIN_PUBLIC || "https://www.thakhantho.com/login";
  env.TKT_SSO_SECRET = extra.SSO_SECRET_TKT_WATER_PROD;
  env.TKT_SSO_CLIENT = "tkt-water-prod";   // ระบบที่ลงทะเบียนใน login/config/sso-clients.json (ทั้ง water. และ www/water)

  let child = null;
  const healthy = async () => {
    try { return (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) })).ok; } catch { return false; }
  };
  const startChild = () => {
    const out = openSync(logFile, "a");
    const childEnv = { ...extra, DATA_DIR: loginData, PORT: String(port) };
    for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP", "HOME", "USERPROFILE"]) if (env[k]) childEnv[k] = env[k];
    child = spawn(process.execPath, [server, "--behind-proxy"], { cwd: path.dirname(server), env: childEnv, stdio: ["ignore", out, out], windowsHide: true });
    log(`TKT Login: เปิดที่พอร์ต ${port} (pid ${child.pid}) log: ${logFile}`);
    child.on("exit", code => { log(`TKT Login: ปิดตัว (code ${code})`); child = null; });
    child.on("error", e => { log("TKT Login: เปิดไม่ได้: " + e.message); child = null; });
  };
  let busy = false;
  const tick = async () => {
    if (busy || child) return;
    busy = true;
    try { if (!(await healthy()) && !child) startChild(); } finally { busy = false; }
  };
  tick();
  const timer = setInterval(tick, 10000);
  timer.unref();
  return { enabled: true, port, stop: () => { clearInterval(timer); if (child) child.kill(); } };
}
