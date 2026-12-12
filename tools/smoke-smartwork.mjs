// ทดสอบเร็ว: API และสิทธิ์ของเว็บแอป SmartWork (/smartwork/, /api/smartwork/db)
//   node tools/smoke-smartwork.mjs <โฟลเดอร์โปรเจกต์>   (เปิดเซิร์ฟเวอร์ด้วยโฟลเดอร์ข้อมูลชั่วคราว ไม่แตะข้อมูลจริง)
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";

const ROOT = process.argv[2] || process.cwd();
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const dir = await mkdtemp(path.join(tmpdir(), "tkt-smartwork-"));
const port = await freePort();
const proc = spawn(process.execPath, [path.join(ROOT, "tools", "local-server.mjs")], { env: { ...process.env, PORT: String(port), TKT_DATA_DIR: dir, TKT_REGISTRATION: "on" }, cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
let log = ""; proc.stdout.on("data", d => (log += d)); proc.stderr.on("data", d => (log += d));
const base = `http://localhost:${port}`;
const call = async (m, p, b, cookie) => {
  const r = await fetch(base + p, { method: m, headers: { ...(b ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: b ? JSON.stringify(b) : undefined, redirect: "manual" });
  const sc = r.headers.get("set-cookie");
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch (e) { /* ไม่ใช่ JSON */ }
  return { s: r.status, j, text, c: sc ? sc.split(";")[0] : null, loc: r.headers.get("location") };
};
const db = extra => JSON.stringify({ employees: [{ id: "e1", name: "ทดสอบ" }], imports: [], ...extra });
try {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + "/api/auth/status")).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  const admin = await call("POST", "/api/auth/setup", { username: "boss", displayName: "แอดมิน", password: "boss-pass-12" }); assert.equal(admin.s, 200);
  const user = await call("POST", "/api/auth/register", { displayName: "ผู้ใช้น้ำ", username: "water1", password: "good-pass-123" }); assert.equal(user.s, 200);

  // ไม่ล็อกอิน / ไม่ใช่แอดมิน = เข้าไม่ได้ทั้งหน้าเว็บ ไฟล์ และ API
  assert.ok([302, 401].includes((await call("GET", "/smartwork/")).s), "ไม่ล็อกอินต้องเข้าหน้าไม่ได้");
  assert.equal((await call("GET", "/smartwork/app/app.js")).s, 401);
  assert.equal((await call("GET", "/api/smartwork/db")).s, 401);
  assert.equal((await call("GET", "/api/smartwork/db", null, user.c)).s, 403);
  assert.equal((await call("PUT", "/api/smartwork/db", { db: db(), baseVersion: null }, user.c)).s, 403);
  assert.equal((await call("GET", "/smartwork/app/app.js", null, user.c)).s, 403);
  assert.equal((await call("GET", "/smartwork/", null, user.c)).s, 302);

  // แอดมินเปิดหน้าและไฟล์ได้
  const page = await call("GET", "/smartwork/", null, admin.c); assert.equal(page.s, 200);
  assert.match(page.text, /top-navbar/, "หน้าเปลือกมีแถบสีน้ำเงินของ TKT"); assert.match(page.text, /src="app\/"/);
  const inner = await call("GET", "/smartwork/app/", null, admin.c); assert.equal(inner.s, 200); assert.match(inner.text, /web-api\.js/);
  const framed = await fetch(base + "/smartwork/app/", { headers: { Cookie: admin.c } }); assert.equal(framed.headers.get("x-frame-options"), "SAMEORIGIN", "SmartWork ฝังใน iframe ของเซิร์ฟเวอร์เดียวกันได้");
  const other = await fetch(base + "/api/auth/status"); assert.equal(other.headers.get("x-frame-options"), "DENY", "ที่อื่นยังห้ามฝัง");
  for (const f of ["app.js", "web-api.js", "state.js", "vendor/xlsx.bundle.js", "assets/fonts/Sarabun-Regular.ttf", "styles/app.css"]) assert.equal((await call("GET", "/smartwork/app/" + f, null, admin.c)).s, 200, f);

  // Khanthonews (เว็บแอป Flutter ที่ web/toenews/) — เฉพาะแอดมินเหมือนกัน
  assert.ok([302, 401].includes((await call("GET", "/toenews/")).s), "Khanthonews ไม่ล็อกอินต้องเข้าไม่ได้");
  assert.equal((await call("GET", "/toenews/app/main.dart.js")).s, 401);
  assert.equal((await call("GET", "/toenews/app/main.dart.js", null, user.c)).s, 403);
  assert.equal((await call("GET", "/toenews/", null, user.c)).s, 302);
  const tn = await call("GET", "/toenews/", null, admin.c); assert.equal(tn.s, 200); assert.match(tn.text, /src="app\/"/);
  const tnApp = await fetch(base + "/toenews/app/", { headers: { Cookie: admin.c } }); assert.equal(tnApp.status, 200); assert.equal(tnApp.headers.get("x-frame-options"), "SAMEORIGIN");
  const wasm = await fetch(base + "/toenews/app/canvaskit/canvaskit.wasm", { headers: { Cookie: admin.c } }); assert.equal(wasm.status, 200); assert.equal(wasm.headers.get("content-type"), "application/wasm");
  await wasm.arrayBuffer();
  for (const f of ["main.dart.js", "flutter_bootstrap.js", "assets/assets/fonts/IBMPlexSansThai-Regular.ttf"]) assert.equal((await call("GET", "/toenews/app/" + f, null, admin.c)).s, 200, f);

  // ข้อมูล: ว่าง → บันทึก → อ่านกลับ → รุ่นเก่าถูกปฏิเสธ
  const empty = await call("GET", "/api/smartwork/db", null, admin.c); assert.equal(empty.s, 200); assert.equal(empty.j.db, null); assert.equal(empty.j.version, null);
  assert.equal((await call("PUT", "/api/smartwork/db", { db: "ไม่ใช่ json", baseVersion: null }, admin.c)).s, 400);
  assert.equal((await call("PUT", "/api/smartwork/db", { db: JSON.stringify({ x: 1 }), baseVersion: null }, admin.c)).s, 400);
  const first = await call("PUT", "/api/smartwork/db", { db: db(), baseVersion: null }, admin.c); assert.equal(first.s, 200); assert.ok(first.j.version);
  const back = await call("GET", "/api/smartwork/db", null, admin.c); assert.equal(back.j.db, db()); assert.equal(back.j.version, first.j.version);
  const second = await call("PUT", "/api/smartwork/db", { db: db({ note: "v2" }), baseVersion: first.j.version }, admin.c); assert.equal(second.s, 200);
  const stale = await call("PUT", "/api/smartwork/db", { db: db({ note: "stale" }), baseVersion: first.j.version }, admin.c); assert.equal(stale.s, 409, "รุ่นเก่าต้องไม่เขียนทับ");
  const nobase = await call("PUT", "/api/smartwork/db", { db: db({ note: "nobase" }), baseVersion: null }, admin.c); assert.equal(nobase.s, 409, "ไม่มีรุ่นอ้างอิงขณะที่มีข้อมูลอยู่ ต้องไม่เขียนทับ");
  assert.equal(JSON.parse((await call("GET", "/api/smartwork/db", null, admin.c)).j.db).note, "v2");
  const saved = await readFile(path.join(dir, "smartwork-db.json"), "utf8"); assert.equal(JSON.parse(saved).note, "v2");
  console.log("OK smartwork: สิทธิ์ + บันทึก/อ่าน + กันเขียนทับ");
} catch (e) {
  console.error("FAILED:", e.message); console.error(log.slice(-1500)); process.exitCode = 1;
} finally {
  proc.kill();
  await new Promise(r => setTimeout(r, 300));
  await rm(dir, { recursive: true, force: true }).catch(() => {});
}
