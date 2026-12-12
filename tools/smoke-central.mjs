// ทดสอบโหมดล็อกอินกลาง (TKT_AUTH=central): เปิด Log in by Toe + เซิร์ฟเวอร์ประปาชั่วคราวคู่กัน แล้วเดินครบทางเว็บ (SSO ตั๋ว) และทางแอป (Bearer)
// ใช้:  node tools/smoke-central.mjs "<โฟลเดอร์ repo ประปา>" "<โฟลเดอร์ repo Log in by Toe>"
import { spawn } from "node:child_process";
import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";

const [WATER, CENTRAL] = [process.argv[2], process.argv[3]];
if (!WATER || !CENTRAL) { console.error("ใช้: node tools/smoke-central.mjs <repo ประปา> <repo Log in by Toe>"); process.exit(2); }
const SECRET = "smoke-secret-xyz";
const PUBLIC_WATER = "https://water.thakhantho.com";   // ต้องตรงกับ returnPrefixes ใน config/sso-clients.json ของระบบกลาง
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const dC = await mkdtemp(path.join(tmpdir(), "smoke-c-")), dW = await mkdtemp(path.join(tmpdir(), "smoke-w-"));
const [pC, pW] = [await freePort(), await freePort()];
const procs = [];
const logs = { central: "", water: "" };
const start = (name, args, env, cwd) => { const p = spawn(process.execPath, args, { env: { ...process.env, ...env }, cwd, stdio: ["ignore", "pipe", "pipe"] }); p.stdout.on("data", d => (logs[name] += d)); p.stderr.on("data", d => (logs[name] += d)); procs.push(p); return p; };
const waitUp = async url => { for (let i = 0; i < 100; i++) { try { if ((await fetch(url)).ok) return; } catch (e) { /* ยังไม่พร้อม */ } await new Promise(r => setTimeout(r, 100)); } throw new Error("เซิร์ฟเวอร์ไม่ขึ้น " + url); };
const C = `http://127.0.0.1:${pC}`, W = `http://127.0.0.1:${pW}`;
const req = async (base, m, p, { body, cookie, headers = {} } = {}) => {
  const r = await fetch(base + p, { method: m, redirect: "manual", headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch (e) { /* ไม่ใช่ JSON */ }
  return { s: r.status, j: json, loc: r.headers.get("location"), setCookie: r.headers.getSetCookie?.() || [], text };
};
const cookieOf = r => r.setCookie.map(c => c.split(";")[0]).filter(c => !c.endsWith("=")).join("; ");

try {
  start("central", ["server.mjs", "--port", String(pC)], { DATA_DIR: dC, SSO_SECRET_TKT_WATER: SECRET }, CENTRAL);
  start("water", ["tools/local-server.mjs"], { PORT: String(pW), TKT_DATA_DIR: dW, TKT_AUTH: "central", TKT_CENTRAL_INTERNAL: C, TKT_CENTRAL_PUBLIC: "https://login.thakhantho.com", TKT_PUBLIC_URL: PUBLIC_WATER + ",https://test.thakhantho.com", TKT_SSO_SECRET: SECRET, TKT_EMBED_LOGIN: "off" }, WATER);
  await waitUp(C + "/api/health"); await waitUp(W + "/api/health");

  // ---- เตรียมบัญชีที่ระบบกลาง: แอดมิน + เจ้าหน้าที่ (มีสิทธิ์ประปา) + เจ้าหน้าที่ (ไม่มีสิทธิ์)
  const setup = await req(C, "POST", "/api/auth/setup", { body: { username: "boss", displayName: "แอดมิน", password: "boss-pass-12" } });
  const adm = cookieOf(setup);
  const mk = async (username, role, systems) => {
    const c = await req(C, "POST", "/api/admin/users", { body: { username, password: "temp-pass-1", role }, cookie: adm });
    assert.equal(c.s, 200, "สร้าง " + username);
    if (systems.length) assert.equal((await req(C, "PATCH", `/api/admin/users/${c.j.user.id}`, { body: { systems }, cookie: adm })).s, 200);
    const l = await req(C, "POST", "/api/auth/login", { body: { username, password: "temp-pass-1" } });
    const ck = cookieOf(l);
    assert.equal((await req(C, "POST", "/api/auth/password", { body: { current: "temp-pass-1", next: "new-pass-123" }, cookie: ck })).s, 200);
    return ck;
  };
  const okCk = await mk("somchai", "collector", ["tkt-water", "tkt-collect"]);
  const noCk = await mk("nopower", "collector", []);

  // ---- 1) ประปาในโหมดกลาง: status บอกว่าเป็นโหมดกลาง · หน้าเว็บต้องล็อกอิน · จัดการบัญชีที่นี่ไม่ได้ (410)
  const st = await req(W, "GET", "/api/auth/status");
  assert.equal(st.s, 200); assert.equal(st.j.user, null); assert.equal(st.j.central.loginUrl, "/sso/login"); assert.equal(st.j.needsSetup, false);
  assert.equal((await req(W, "GET", "/collect.html")).s, 302, "หน้าเว็บต้องล็อกอิน");
  assert.equal((await req(W, "GET", "/api/customers/export")).s, 401);
  assert.equal((await req(W, "GET", "/api/admin/users")).s, 410, "ไม่มีหน้าจัดการผู้ใช้ในโหมดกลาง");
  assert.equal((await req(W, "POST", "/api/auth/login", { body: { username: "somchai", password: "new-pass-123" } })).s, 400, "เว็บล็อกอินด้วยรหัสที่ประปาไม่ได้");
  assert.equal((await req(W, "POST", "/api/auth/setup", { body: { username: "x1234", password: "xxxxxxxx12" } })).s, 410, "สร้างบัญชีแรกที่ประปาไม่ได้");
  console.log("OK 1: โหมดกลางปิดบัญชีของประปา");

  // ---- 2) ทางเว็บ: /sso/login → authorize ที่กลาง → ตั๋ว → /sso/callback → เซสชันประปา
  const lg = await req(W, "GET", "/sso/login?next=%2Fcollect.html");
  assert.equal(lg.s, 302); assert.ok(lg.loc.startsWith("https://login.thakhantho.com/sso/authorize?client=tkt-water"), lg.loc);
  const ssoCk = cookieOf(lg); assert.match(ssoCk, /^tkt_sso=/);
  const state = new URL(lg.loc).searchParams.get("state");
  const auth = await req(C, "GET", `/sso/authorize?client=tkt-water&return=${encodeURIComponent(PUBLIC_WATER + "/sso/callback")}&state=${state}`, { cookie: okCk });
  assert.equal(auth.s, 302); assert.ok(auth.loc.startsWith(PUBLIC_WATER + "/sso/callback?ticket="), auth.loc);
  const cb = new URL(auth.loc);
  const cbPath = cb.pathname + cb.search;
  assert.equal((await req(W, "GET", cbPath)).loc?.startsWith("/login.html?error=sso"), true, "ไม่มีคุกกี้ state ต้องปฏิเสธ (กัน login CSRF) — และตั๋วถูกใช้ไปแล้ว");
  // ออกตั๋วใหม่แล้วแลกให้ถูกต้อง
  const auth2 = await req(C, "GET", `/sso/authorize?client=tkt-water&return=${encodeURIComponent(PUBLIC_WATER + "/sso/callback")}&state=${state}`, { cookie: okCk });
  const cb2 = new URL(auth2.loc);
  const done = await req(W, "GET", cb2.pathname + cb2.search, { cookie: ssoCk });
  assert.equal(done.s, 302); assert.equal(done.loc, "/collect.html");
  const wCk = cookieOf(done); assert.match(wCk, /tkt_sess=/);
  const me = await req(W, "GET", "/api/auth/status", { cookie: wCk });
  assert.equal(me.j.user.username, "somchai"); assert.equal(me.j.user.role, "collector"); assert.equal(me.j.user.avatar, null);
  assert.equal((await req(W, "GET", "/collect.html", { cookie: wCk })).s, 200, "เจ้าหน้าที่จัดเก็บเข้าหน้าจัดเก็บได้");
  assert.equal((await req(W, "GET", "/api/customers/export", { cookie: wCk })).s, 200);
  assert.equal((await req(W, "GET", cb2.pathname + cb2.search, { cookie: ssoCk })).loc?.startsWith("/login.html?error=sso"), true, "ตั๋วใช้ซ้ำไม่ได้");
  console.log("OK 2: ล็อกอินเว็บผ่านตั๋ว SSO");

  // ---- 3) ไม่มีสิทธิ์ที่กลาง → ไม่ได้ตั๋ว
  const lg3 = await req(W, "GET", "/sso/login");
  const st3 = new URL(lg3.loc).searchParams.get("state");
  const deny = await req(C, "GET", `/sso/authorize?client=tkt-water&return=${encodeURIComponent(PUBLIC_WATER + "/sso/callback")}&state=${st3}`, { cookie: noCk });
  assert.equal(deny.s, 403);
  console.log("OK 3: ผู้ไม่มีสิทธิ์ถูกปฏิเสธที่ระบบกลาง");

  // ---- 4) ทางแอป: ล็อกอินส่งต่อไปที่กลาง → Bearer ใช้ได้ · ไม่มีสิทธิ์ → 403 · ออกจากระบบ → ใช้ไม่ได้
  const app = await req(W, "POST", "/api/auth/login", { body: { username: "somchai", password: "new-pass-123", client: "app" } });
  assert.equal(app.s, 200, JSON.stringify(app.j)); assert.ok(app.j.token);
  const bh = { Authorization: `Bearer ${app.j.token}` };
  assert.equal((await req(W, "GET", "/api/auth/status", { headers: bh })).j.user.username, "somchai");
  assert.equal((await req(W, "GET", "/api/customers/export", { headers: bh })).s, 200);
  assert.equal((await req(W, "POST", "/api/auth/login", { body: { username: "nopower", password: "new-pass-123", client: "app" } })).s, 403);
  assert.equal((await req(W, "POST", "/api/auth/login", { body: { username: "somchai", password: "wrong-pass-1", client: "app" } })).s, 401);
  assert.equal((await req(W, "POST", "/api/auth/logout", { headers: bh })).s, 200);
  assert.equal((await req(W, "GET", "/api/customers/export", { headers: bh })).s, 401, "ออกจากระบบแล้ว token ใช้ไม่ได้");
  console.log("OK 4: แอปล็อกอินผ่านระบบกลาง");

  // ---- 5) แอดมินกลางเข้าประปาได้ทุกกรณี (ไม่ต้องมี systems) + ถอดสิทธิ์ที่กลางมีผลกับ Bearer ภายใน ~1 นาที (ตรวจแคช: ที่นี่แค่ตรวจว่าแอดมินผ่าน)
  const a = await req(W, "POST", "/api/auth/login", { body: { username: "boss", password: "boss-pass-12", client: "app" } });
  assert.equal(a.s, 200); assert.equal(a.j.user.role, "admin");
  console.log("OK 5: แอดมินกลางเข้าได้");
  // ---- 6) ลำดับปุ่มแอปตามบัญชีข้ามเครื่อง: เครื่อง A (คุกกี้เว็บ) บันทึก → เครื่อง B (Bearer แอป) เห็นเหมือนกัน · แต่ละคนแยกกัน · ข้อมูลผิดรูปแบบถูกปฏิเสธ
  assert.equal((await req(W, "GET", "/api/prefs/appbar")).s, 401, "ต้องล็อกอิน");
  assert.equal((await req(W, "GET", "/api/prefs/appbar", { cookie: wCk })).j.order, null, "เริ่มต้นไม่มีลำดับ");
  assert.equal((await req(W, "PUT", "/api/prefs/appbar", { cookie: wCk, body: { order: ["collect", "dashboard"] } })).s, 200);
  const devB = await req(W, "POST", "/api/auth/login", { body: { username: "somchai", password: "new-pass-123", client: "app" } });
  const bB = { Authorization: `Bearer ${devB.j.token}` };
  assert.deepEqual((await req(W, "GET", "/api/prefs/appbar", { headers: bB })).j.order, ["collect", "dashboard"], "อีกเครื่องเห็นลำดับเดียวกัน");
  const other = await req(W, "POST", "/api/auth/login", { body: { username: "boss", password: "boss-pass-12", client: "app" } });
  assert.equal((await req(W, "GET", "/api/prefs/appbar", { headers: { Authorization: `Bearer ${other.j.token}` } })).j.order, null, "ผู้ใช้คนอื่นไม่เห็นของเรา");
  for (const bad of [{ order: "x" }, { order: [1] }, { order: ["A B"] }, { order: Array.from({ length: 21 }, (_, i) => "k" + i) }, {}]) {
    assert.equal((await req(W, "PUT", "/api/prefs/appbar", { cookie: wCk, body: bad })).s, 400, JSON.stringify(bad).slice(0, 40));
  }
  assert.deepEqual((await req(W, "GET", "/api/prefs/appbar", { cookie: wCk })).j.order, ["collect", "dashboard"], "ข้อมูลผิดรูปแบบไม่ทำให้ลำดับเดิมเสีย");
  assert.equal((await req(W, "PUT", "/api/prefs/appbar", { headers: bB, body: { order: null } })).s, 200, "ส่ง null = คืนลำดับเริ่มต้น");
  assert.equal((await req(W, "GET", "/api/prefs/appbar", { cookie: wCk })).j.order, null);
  console.log("OK 6: ลำดับปุ่มแอปตามบัญชีข้ามเครื่อง");
  // ---- 7) รูปโปรไฟล์จากระบบกลางไปถึงหน้าประปา (อวตาร์สำเร็จรูปส่งเป็นรหัส · ค่าผิดรูปแบบไม่ถูกส่งต่อ)
  assert.equal((await req(C, "POST", "/api/auth/avatar", { body: { preset: "a05" }, cookie: okCk })).s, 200);
  const dev7 = await req(W, "POST", "/api/auth/login", { body: { username: "somchai", password: "new-pass-123", client: "app" } });
  const st7 = await req(W, "GET", "/api/auth/status", { headers: { Authorization: `Bearer ${dev7.j.token}` } });
  assert.deepEqual(st7.j.user.avatar, { type: "preset", id: "a05" });
  console.log("OK 7: รูปโปรไฟล์ส่งต่อถึงระบบประปา");
  // ---- 8) ล็อกอินทางเว็บ (ตั๋ว SSO) ก็ต้องได้รูปโปรไฟล์ (เส้นทางเว็บแยกจากเส้นทางแอป)
  const lg8 = await req(W, "GET", "/sso/login"), ck8 = cookieOf(lg8), st8 = new URL(lg8.loc).searchParams.get("state");
  const au8 = await req(C, "GET", `/sso/authorize?client=tkt-water&return=${encodeURIComponent(PUBLIC_WATER + "/sso/callback")}&state=${st8}`, { cookie: okCk });
  const cb8 = new URL(au8.loc);
  const done8 = await req(W, "GET", cb8.pathname + cb8.search, { cookie: ck8 });
  assert.equal(done8.s, 302);
  assert.deepEqual((await req(W, "GET", "/api/auth/status", { cookie: cookieOf(done8) })).j.user.avatar, { type: "preset", id: "a05" }, "เว็บต้องได้รูปด้วย");
  console.log("OK 8: ล็อกอินเว็บได้รูปโปรไฟล์");
  // ---- 9) หลายชื่อโดเมน: ใช้ชื่อที่ตรงกับ Host ที่ผู้ใช้เปิดเข้ามา (ช่วงย้ายชื่อ water -> เครื่องจริง, test -> เซิร์ฟเวอร์ทดสอบ) ไม่ตรง = ชื่อแรก
  // (fetch ของ Node เปลี่ยนหัว Host ไม่ได้ จึงใช้ http.request ตรง ๆ)
  const loginWithHost = host => new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port: pW, path: "/sso/login", method: "GET", headers: { Host: host } }, res => { res.resume(); resolve(res.headers.location); });
    r.on("error", reject); r.end();
  });
  const retOf = loc => new URL(loc).searchParams.get("return");
  assert.equal(retOf(await loginWithHost("test.thakhantho.com")), "https://test.thakhantho.com/sso/callback", "เปิดผ่าน test ต้องกลับมาที่ test");
  assert.equal(retOf(await loginWithHost("water.thakhantho.com")), "https://water.thakhantho.com/sso/callback");
  assert.equal(retOf(await loginWithHost("evil.example")), "https://water.thakhantho.com/sso/callback", "ชื่อที่ไม่รู้จักใช้ชื่อแรก ไม่สะท้อนค่าจากผู้ใช้");
  console.log("OK 9: หลายชื่อโดเมนเลือกตาม Host");

  // ---- 10) สิทธิ์แยกรายแอป: ผู้ใช้ติ๊กแอปไหนเข้าได้แค่แอปนั้น (แดชบอร์ด/มอนิเตอร์ · ระบบจัดเก็บ · SmartWork · Khanthonews)
  const bearerOf = async (username, role, systems) => { await mk(username, role, systems); const d = await req(W, "POST", "/api/auth/login", { body: { username, password: "new-pass-123", client: "app" } }); assert.equal(d.s, 200, "ล็อกอินประปา " + username); return { Authorization: `Bearer ${d.j.token}` }; };
  const can = async (h, p) => (await req(W, "GET", p, { headers: h })).s === 200;
  const sw = await bearerOf("onlysw", "collector", ["smartwork"]);
  const khn = await bearerOf("onlykhn", "collector", ["khanthonews"]);
  const col = await bearerOf("onlycol", "collector", ["tkt-collect"]);
  const boss = await bearerOf("thedirector", "director", []);   // ผู้อำนวยการ: ไม่ต้องติ๊กระบบก็เข้าได้ทุกแอปเหมือนแอดมิน
  for (const p of ["/wsp.html", "/collect.html", "/smartwork/", "/toenews/", "/api/smartwork/db", "/api/khn?action=dashboard&period=today", "/api/collect"]) assert.equal(await can(boss, p), true, "ผู้อำนวยการเข้า " + p);
  assert.equal((await req(W, "GET", "/api/auth/status", { headers: boss })).j.user.roleLabel, "ผู้อำนวยการกองการประปา");
  assert.equal(await can(sw, "/smartwork/"), true, "smartwork เปิด SmartWork ได้"); assert.equal(await can(sw, "/api/smartwork/db"), true);
  assert.equal(await can(sw, "/collect.html"), false); assert.equal(await can(sw, "/wsp.html"), false); assert.equal(await can(sw, "/api/khn?action=ping"), false);
  assert.equal(await can(khn, "/toenews/"), true, "khanthonews เปิด Khanthonews ได้"); assert.equal(await can(khn, "/api/khn?action=ping"), true);
  assert.equal(await can(khn, "/smartwork/"), false); assert.equal(await can(khn, "/api/smartwork/db"), false);
  assert.equal(await can(col, "/collect.html"), true, "tkt-collect เข้าระบบจัดเก็บได้"); assert.equal(await can(col, "/api/collect"), true);
  assert.equal(await can(col, "/smartwork/"), false); assert.equal(await can(col, "/api/khn?action=ping"), false);
  console.log("OK 10: สิทธิ์แยกรายแอป");
  console.log("ผ่านทั้งหมด");
} catch (e) {
  console.error("FAIL:", e.message, "\n--- central log:\n" + logs.central + "\n--- water log:\n" + logs.water);
  process.exitCode = 1;
} finally {
  for (const p of procs) p.kill();
  await Promise.all(procs.map(p => new Promise(r => p.once("exit", r))));
  await rm(dC, { recursive: true, force: true }); await rm(dW, { recursive: true, force: true });
}
