// ทดสอบ tools/embedded-login.mjs: เซิร์ฟเวอร์ประปาตัวเดียวเปิด TKT Login เอง + ใช้บัญชีจาก seed + เปิดใหม่เมื่อถูกปิด + SSO ผ่าน www
//   node tools/smoke-embedded-login.mjs
import { spawn } from "node:child_process";
import http from "node:http";
import crypto from "node:crypto";
import { promisify } from "node:util";
import { mkdtemp, rm, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const tmp = await mkdtemp(path.join(tmpdir(), "embed-"));
const [pL, pW] = [await freePort(), await freePort()];
let out = "";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const req = (port, m, p, { body, cookie, headers = {} } = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const r = http.request({ host: "127.0.0.1", port, path: p, method: m,
    headers: { ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers } }, res => {
    const c = []; res.on("data", d => c.push(d));
    res.on("end", () => { const text = Buffer.concat(c).toString(); let j = null; try { j = JSON.parse(text); } catch { /* */ } resolve({ s: res.statusCode, j, loc: res.headers.location || null, setCookie: res.headers["set-cookie"] || [], text }); });
  });
  r.on("error", reject); if (data) r.write(data); r.end();
});
const cookieOf = r => r.setCookie.map(c => c.split(";")[0]).filter(c => !c.endsWith("=")).join("; ");
const up = async (port, tries = 150) => { for (let i = 0; i < tries; i++) { try { if ((await req(port, "GET", "/api/health")).s === 200) return true; } catch { /* */ } await sleep(100); } return false; };
const tun = host => ({ Host: host, "CF-Connecting-IP": "203.0.113.7", "X-Forwarded-For": "203.0.113.7", "X-Forwarded-Proto": "https" });
const pids = () => [...out.matchAll(/\(pid (\d+)\)/g)].map(m => +m[1]);
let water;
try {
  // seed: ผู้ดูแลคนแรก (แบบเดียวกับ tools/make-login-seed.mjs)
  const salt = crypto.randomBytes(16);
  const key = await promisify(crypto.scrypt)("seed-pass-123456", salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const seed = path.join(tmp, "seed.json");
  await writeFile(seed, JSON.stringify({ updatedAt: new Date().toISOString(), users: [{ id: crypto.randomUUID(), username: "boss", displayName: "แอดมิน", role: "admin", systems: [], active: true, mustChange: true,
    passwordHash: ["scrypt", 32768, 8, 1, salt.toString("base64"), key.toString("base64")].join("$"), createdAt: new Date().toISOString() }] }));
  await mkdir(path.join(tmp, "data"), { recursive: true });

  water = spawn(process.execPath, ["tools/local-server.mjs", "--behind-proxy"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env,
    PORT: String(pW), TKT_DATA_DIR: path.join(tmp, "data"), TKT_AUTH: "central", TKT_PUBLIC_URL: "https://water.thakhantho.com,https://www.thakhantho.com",
    TKT_CENTRAL_INTERNAL: "https://login.thakhantho.com", TKT_CENTRAL_PUBLIC: "https://login.thakhantho.com", TKT_SSO_SECRET: "old-secret-from-server-env",
    TKT_EMBED_LOGIN_PORT: String(pL), TKT_EMBED_LOGIN_SEED: seed } });
  water.stdout.on("data", d => (out += d)); water.stderr.on("data", d => (out += d));
  assert.ok(await up(pW), "ประปาไม่ขึ้น"); assert.ok(await up(pL), "TKT Login ไม่ถูกเปิด");
  const env = await readFile(path.join(tmp, "login.env"), "utf8");
  assert.match(env, /^SSO_SECRET_TKT_WATER_PROD=[0-9a-f]{64}$/m);
  assert.equal(JSON.parse(await readFile(path.join(tmp, "login-data", "users.json"), "utf8")).users[0].username, "boss");
  console.log("OK 1: ประปาเปิด TKT Login เอง + รหัสลับ + บัญชีจาก seed");

  // ผู้ดูแลจาก seed ต้องเปลี่ยนรหัสก่อน → SSO ถูกปฏิเสธ (must_change) → เปลี่ยนแล้วผ่าน
  const W = tun("www.thakhantho.com");
  const lg = await req(pL, "POST", "/login/api/auth/login", { body: { username: "boss", password: "seed-pass-123456" }, headers: { ...W, Origin: "https://www.thakhantho.com" } });
  assert.equal(lg.s, 200, lg.text);
  const ck = cookieOf(lg);
  assert.equal((await req(pL, "POST", "/login/api/auth/password", { body: { current: "seed-pass-123456", next: "new-strong-pass-99" }, cookie: ck, headers: { ...W, Origin: "https://www.thakhantho.com" } })).s, 200);
  const l1 = await req(pW, "GET", "/water/sso/login", { headers: W });
  assert.ok(l1.loc.startsWith("https://www.thakhantho.com/login/sso/authorize?client=tkt-water-prod"), l1.loc);
  const lg2 = await req(pL, "POST", "/login/api/auth/login", { body: { username: "boss", password: "new-strong-pass-99" }, headers: { ...W, Origin: "https://www.thakhantho.com" } });
  const a = new URL(l1.loc);
  const auth = await req(pL, "GET", a.pathname + a.search, { cookie: cookieOf(lg2), headers: W });
  assert.equal(auth.s, 302, auth.text);
  const cb = new URL(auth.loc);
  const back = await req(pW, "GET", "/water/sso/callback" + cb.search, { cookie: cookieOf(l1), headers: W });
  assert.ok(back.loc && !/error=/.test(back.loc), "แลกตั๋ว: " + back.loc + "\n" + out.slice(-600));
  assert.equal((await req(pW, "GET", "/water/api/auth/status", { cookie: cookieOf(back), headers: W })).j.user?.username, "boss");
  console.log("OK 2: ล็อกอินเว็บด้วยบัญชี seed (เปลี่ยนรหัสแล้ว) ผ่าน www → ประปา");

  // ปิด TKT Login (แบบ server-update.ps1) → ประปาเปิดใหม่เองภายใน ~10 วินาที
  const first = pids()[0];
  process.kill(first);
  await sleep(1500);
  assert.ok(await up(pL, 200), "ไม่ถูกเปิดใหม่");
  assert.ok(pids().length >= 2 && pids().at(-1) !== first, "pid ใหม่");
  console.log("OK 3: ถูกปิดแล้วเปิดใหม่เอง");

  // TKT_EMBED_LOGIN=off ไม่ทำอะไร (เครื่องที่ลงงาน "TKT Login" แล้ว)
  const { setupEmbeddedLogin } = await import("./embedded-login.mjs");
  assert.equal(setupEmbeddedLogin({ repoRoot: ROOT, dataDir: path.join(tmp, "data"), env: { TKT_AUTH: "central", TKT_SSO_CLIENT: "tkt-water-prod", TKT_DATA_DIR: "x", TKT_EMBED_LOGIN: "off" }, log: () => {} }).enabled, false);
  assert.equal(setupEmbeddedLogin({ repoRoot: ROOT, dataDir: path.join(tmp, "data"), env: { TKT_AUTH: "central", TKT_SSO_CLIENT: "other", TKT_PUBLIC_URL: "https://water.example.go.th", TKT_DATA_DIR: "x" }, log: () => {} }).enabled, false);
  assert.equal(setupEmbeddedLogin({ repoRoot: ROOT, dataDir: path.join(tmp, "data"), env: { TKT_AUTH: "local", TKT_SSO_CLIENT: "tkt-water-prod", TKT_DATA_DIR: "x" }, log: () => {} }).enabled, false);
  console.log("OK 4: ปิดได้ / อปท. อื่น / โหมด local ไม่กระทบ");
  console.log("ผ่านทั้งหมด");
} catch (e) {
  console.error("ล้ม:", e.message, "\n--- log ---\n" + out.slice(-2000));
  process.exitCode = 1;
} finally {
  water?.kill();
  for (const p of pids()) { try { process.kill(p); } catch { /* ปิดแล้ว */ } }
  await sleep(500);
  await rm(tmp, { recursive: true, force: true }).catch(() => {});
}
