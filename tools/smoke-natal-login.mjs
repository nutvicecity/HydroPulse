// ทดสอบแบบเครื่องโรงนาตาล: TKT Login (login/ ใน repo นี้, ทำงานหลัง tunnel) + เซิร์ฟเวอร์ประปา คุยกันทาง 127.0.0.1
// จำลอง Cloudflare Tunnel ด้วยการส่ง Host / CF-Connecting-IP / X-Forwarded-Proto เอง
//   node tools/smoke-natal-login.mjs
import { spawn } from "node:child_process";
import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SECRET = "natal-smoke-secret-0123456789";
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const dC = await mkdtemp(path.join(tmpdir(), "natal-c-")), dW = await mkdtemp(path.join(tmpdir(), "natal-w-"));
const [pC, pW] = [await freePort(), await freePort()];
const procs = [], logs = { login: "", water: "" };
const start = (name, args, env, cwd) => { const p = spawn(process.execPath, args, { env: { ...process.env, ...env }, cwd, stdio: ["ignore", "pipe", "pipe"] }); p.stdout.on("data", d => (logs[name] += d)); p.stderr.on("data", d => (logs[name] += d)); procs.push(p); };
const waitUp = async url => { for (let i = 0; i < 100; i++) { try { if ((await fetch(url)).ok) return; } catch { /* ยังไม่พร้อม */ } await new Promise(r => setTimeout(r, 100)); } throw new Error("ไม่ขึ้น " + url); };
const C = `http://127.0.0.1:${pC}`, W = `http://127.0.0.1:${pW}`;
// คำขอจากอินเทอร์เน็ตผ่าน tunnel
const tun = host => ({ Host: host, "CF-Connecting-IP": "203.0.113.9", "X-Forwarded-For": "203.0.113.9", "X-Forwarded-Proto": "https" });
// node:http (ไม่ใช้ fetch — fetch ไม่ยอมส่ง Host ที่ตั้งเอง ซึ่ง cloudflared ส่งต่อมาจริง)
const req = (base, m, p, { body, cookie, headers = {} } = {}) => new Promise((resolve, reject) => {
  const u = new URL(base + p);
  const data = body ? JSON.stringify(body) : null;
  const r = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: m,
    headers: { ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers } }, res => {
    const chunks = [];
    res.on("data", c => chunks.push(c));
    res.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8"); let json = null; try { json = JSON.parse(text); } catch { /* */ }
      const sc = res.headers["set-cookie"] || [];
      resolve({ s: res.statusCode, j: json, loc: res.headers.location || null, setCookie: sc, text });
    });
  });
  r.on("error", reject);
  if (data) r.write(data);
  r.end();
});
const cookieOf = r => r.setCookie.map(c => c.split(";")[0]).filter(c => !c.endsWith("=")).join("; ");

try {
  start("login", ["server.mjs", "--behind-proxy", "--port", String(pC)], { DATA_DIR: dC, SSO_SECRET_TKT_WATER_PROD: SECRET }, path.join(ROOT, "login"));
  start("water", ["tools/local-server.mjs", "--behind-proxy"], { PORT: String(pW), TKT_DATA_DIR: dW, TKT_AUTH: "central", TKT_CENTRAL_INTERNAL: C,
    TKT_CENTRAL_PUBLIC: "https://www.thakhantho.com/login", TKT_PUBLIC_URL: "https://water.thakhantho.com,https://www.thakhantho.com",
    TKT_SSO_CLIENT: "tkt-water-prod", TKT_SSO_SECRET: SECRET, TKT_EMBED_LOGIN: "off" }, ROOT);
  await waitUp(C + "/api/health"); await waitUp(W + "/api/health");

  // 1) บัญชีแรกสร้างได้จากเครื่องนี้เท่านั้น (ผ่าน tunnel ไม่ได้)
  assert.equal((await req(C, "POST", "/api/auth/setup", { body: { username: "hacker", password: "hacker-pass-12" }, headers: tun("login.thakhantho.com") })).s, 403, "สร้างบัญชีแรกผ่าน tunnel ต้องไม่ได้");
  const setup = await req(C, "POST", "/api/auth/setup", { body: { username: "boss", displayName: "แอดมิน", password: "boss-pass-12" }, headers: { Host: `localhost:${pC}` } });
  assert.equal(setup.s, 200, "สร้างบัญชีแรกที่ localhost: " + setup.text);
  console.log("OK 1: บัญชีแรกสร้างได้เฉพาะในเครื่อง");

  // 2) ล็อกอินเว็บ: www/water → /sso/login → www/login/sso/authorize → ตั๋ว → www/water/sso/callback
  const W_WWW = tun("www.thakhantho.com");
  const l1 = await req(W, "GET", "/water/sso/login?next=%2Fwater%2Fcollect.html", { headers: W_WWW });
  assert.equal(l1.s, 302);
  assert.ok(l1.loc.startsWith("https://www.thakhantho.com/login/sso/authorize?client=tkt-water-prod"), l1.loc);
  assert.ok(decodeURIComponent(l1.loc).includes("return=https://www.thakhantho.com/water/sso/callback"), l1.loc);
  const state = cookieOf(l1);
  // ล็อกอินที่ระบบกลางผ่าน www/login (tunnel ส่ง /login/* มาที่ 8790)
  const lg = await req(C, "POST", "/login/api/auth/login", { body: { username: "boss", password: "boss-pass-12" }, headers: { ...tun("www.thakhantho.com"), Origin: "https://www.thakhantho.com" } });
  assert.equal(lg.s, 200, "ล็อกอินที่ www/login: " + lg.text);
  const authz = new URL(l1.loc);
  const a = await req(C, "GET", "/login" + authz.pathname.slice("/login".length) + authz.search, { cookie: cookieOf(lg), headers: tun("www.thakhantho.com") });
  assert.equal(a.s, 302, "authorize: " + a.text);
  const cb = new URL(a.loc);
  assert.equal(cb.origin + cb.pathname, "https://www.thakhantho.com/water/sso/callback");
  const back = await req(W, "GET", "/water/sso/callback" + cb.search, { cookie: state, headers: W_WWW });
  assert.equal(back.s, 302, "callback: " + back.text + " " + logs.water.slice(-400));
  assert.ok(!/error=/.test(back.loc), "แลกตั๋วสำเร็จ: " + back.loc);
  const wck = cookieOf(back);
  const me = await req(W, "GET", "/water/api/auth/status", { cookie: wck, headers: W_WWW });
  assert.equal(me.j.user?.username, "boss");
  console.log("OK 2: ล็อกอินเว็บผ่าน www/login → www/water (แลกตั๋วทาง 127.0.0.1)");

  // 3) แอปมือถือ: POST /api/auth/login {client:app} ที่ water.thakhantho.com → ระบบกลางในเครื่อง → Bearer ใช้ได้
  const app = await req(W, "POST", "/api/auth/login", { body: { username: "boss", password: "boss-pass-12", client: "app" }, headers: { ...tun("water.thakhantho.com"), Origin: "capacitor://localhost" } });
  assert.equal(app.s, 200, "แอปล็อกอิน: " + app.text);
  const tok = app.j.token;
  assert.ok(tok);
  assert.equal((await req(W, "GET", "/api/auth/status", { headers: { ...tun("water.thakhantho.com"), Authorization: "Bearer " + tok } })).j.user?.username, "boss");
  console.log("OK 3: แอปมือถือล็อกอินผ่านระบบกลางในเครื่อง");

  // 3b) บทบาทใหม่ของระบบกลาง: ผู้บริหาร → admin (ไม่ต้องติ๊กระบบ) · หัวหน้าฝ่าย → collector (ต้องมีสิทธิ์ระบบ)
  const admCk = cookieOf(await req(C, "POST", "/api/auth/login", { body: { username: "boss", password: "boss-pass-12" }, headers: { Host: `localhost:${pC}` } }));
  for (const [username, role, systems, want] of [["exec1", "executive", [], "admin"], ["head1", "head", ["tkt-water", "tkt-collect"], "collector"]]) {
    const c = await req(C, "POST", "/api/admin/users", { body: { username, password: "temp-pass-1x", role }, cookie: admCk, headers: { Host: `localhost:${pC}`, Origin: `http://localhost:${pC}` } });
    assert.equal(c.s, 200, "สร้าง " + username + ": " + c.text);
    if (systems.length) assert.equal((await req(C, "PATCH", `/api/admin/users/${c.j.user.id}`, { body: { systems }, cookie: admCk, headers: { Host: `localhost:${pC}`, Origin: `http://localhost:${pC}` } })).s, 200);
    const l = await req(C, "POST", "/api/auth/login", { body: { username, password: "temp-pass-1x" }, headers: { Host: `localhost:${pC}` } });
    assert.equal((await req(C, "POST", "/api/auth/password", { body: { current: "temp-pass-1x", next: "new-pass-1234" }, cookie: cookieOf(l), headers: { Host: `localhost:${pC}`, Origin: `http://localhost:${pC}` } })).s, 200);
    const a = await req(W, "POST", "/api/auth/login", { body: { username, password: "new-pass-1234", client: "app" }, headers: { ...tun("water.thakhantho.com"), Origin: "capacitor://localhost" } });
    assert.equal(a.s, 200, username + ": " + a.text);
    const st = (await req(W, "GET", "/api/auth/status", { headers: { ...tun("water.thakhantho.com"), Authorization: "Bearer " + a.j.token } })).j.user;
    assert.equal(st.role, want); assert.equal(st.baseRole, role);
  }
  console.log("OK 3b: ผู้บริหาร = admin · หัวหน้าฝ่าย = collector ในระบบประปา");

  // 4) ชื่อ www บนเซิร์ฟเวอร์ประปา (แทน Caddy เดิม)
  assert.equal((await req(W, "GET", "/", { headers: W_WWW })).loc, "/login/");
  assert.equal((await req(W, "GET", "/collect.html", { headers: W_WWW })).loc, "/login/", "เส้นทางที่ไม่ได้อนุญาตบน www → หน้าล็อกอิน");
  assert.equal((await req(W, "GET", "/", { headers: tun("thakhantho.com") })).loc, "https://www.thakhantho.com/login/");
  assert.equal((await req(W, "GET", "/login/", { headers: W_WWW })).s, 502, "route /login ตั้งผิด = 502 ไม่วนซ้ำ");
  assert.equal((await req(W, "GET", "/welcome", { headers: W_WWW })).loc, "/welcome/");
  const wel = await req(W, "GET", "/welcome/", { headers: W_WWW });
  assert.equal(wel.s, 200); assert.ok(wel.text.includes("ท่าคันโท"));
  assert.equal((await req(W, "GET", "/welcome/README.md", { headers: W_WWW })).s, 404);
  assert.equal((await req(W, "GET", "/welcome/..%2f..%2fserver.mjs", { headers: W_WWW })).s, 404);
  assert.equal((await req(W, "GET", "/water/api/health", { headers: W_WWW })).s, 200);
  assert.equal((await req(W, "GET", "/api/health", { headers: tun("water.thakhantho.com") })).s, 200, "water.thakhantho.com ไม่ถูกกระทบ");
  assert.equal((await req(W, "GET", "/collect.html", { headers: tun("water.thakhantho.com") })).s, 302);
  console.log("OK 4: www/apex/welcome บนเซิร์ฟเวอร์ประปา");

  // 5) ระบบกลางที่ชื่อ login.thakhantho.com (แอปที่ติดตั้งแล้วเช็กอัปเดตที่นี่)
  const rel = await req(C, "GET", "/api/apps/releases?app=meter", { headers: tun("login.thakhantho.com") });
  assert.ok([200, 404].includes(rel.s), "releases ตอบได้: " + rel.s);
  assert.equal((await req(C, "GET", "/login.html", { headers: tun("login.thakhantho.com") })).s, 200);
  console.log("OK 5: login.thakhantho.com ตอบ");
  console.log("ผ่านทั้งหมด");
} catch (e) {
  console.error("ล้ม:", e.message, "\n--- login log ---\n" + logs.login.slice(-1500), "\n--- water log ---\n" + logs.water.slice(-1500));
  process.exitCode = 1;
} finally {
  procs.forEach(p => p.kill());
  await new Promise(r => setTimeout(r, 300));
  await rm(dC, { recursive: true, force: true }).catch(() => {}); await rm(dW, { recursive: true, force: true }).catch(() => {});
}
