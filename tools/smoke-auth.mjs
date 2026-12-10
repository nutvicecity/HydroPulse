// ทดสอบเร็ว: เปิดเซิร์ฟเวอร์ประปา (สาขา central-auth) ด้วยโฟลเดอร์ข้อมูลชั่วคราว แล้วยิง API บัญชี
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";

const ROOT = process.argv[2];
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const dir = await mkdtemp(path.join(tmpdir(), "tkt-smoke-"));
// users.json แบบเก่า: บทบาทรุ่นก่อน finance ต้องถูกแปลงเป็น collector (staff = เจ้าหน้าที่ทั่วไป เป็นบทบาทจริงแล้ว ไม่แปลง) (รหัสผ่านใช้ไม่ได้ ใช้ดูแค่บทบาท)
await writeFile(path.join(dir, "users.json"), JSON.stringify({ users: [
  { id: "11111111-1111-4111-8111-111111111111", username: "oldfinance", displayName: "เก่า", role: "finance", active: true, passwordHash: "x", createdAt: new Date().toISOString() },
  { id: "33333333-3333-4333-8333-333333333333", username: "oldstaff", displayName: "เก่า2", role: "staff", active: true, passwordHash: "x", createdAt: new Date().toISOString() },
  { id: "22222222-2222-4222-8222-222222222222", username: "oldadmin", displayName: "แอดมินเก่า", role: "admin", active: true, passwordHash: "x", createdAt: new Date().toISOString() }
] }));
const port = await freePort();
const proc = spawn(process.execPath, [path.join(ROOT, "tools", "local-server.mjs")], { env: { ...process.env, PORT: String(port), TKT_DATA_DIR: dir, TKT_REGISTRATION: "on" }, cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
let log = ""; proc.stdout.on("data", d => (log += d)); proc.stderr.on("data", d => (log += d));
const base = `http://localhost:${port}`;
try {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + "/api/auth/status")).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  const call = async (m, p, b, cookie) => { const r = await fetch(base + p, { method: m, headers: { ...(b ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: b ? JSON.stringify(b) : undefined, redirect: "manual" }); const sc = r.headers.get("set-cookie"); return { s: r.status, j: await r.json().catch(() => null), c: sc ? sc.split(";")[0] : null, loc: r.headers.get("location") }; };
  const st = await call("GET", "/api/auth/status");
  console.log("status", st.s, JSON.stringify(st.j));
  assert.equal(st.s, 200);
  const migrated = JSON.parse((await import("node:fs")).readFileSync(path.join(dir, "users.json"), "utf8")).users.map(u => `${u.username}:${u.role}`);
  console.log("roles after load:", migrated.join(", "));
  assert.deepEqual(migrated, ["oldfinance:collector", "oldstaff:staff", "oldadmin:admin"], "บทบาทรุ่นเก่าต้องถูกแปลง");
  // หน้าเว็บต้องล็อกอิน
  const page = await call("GET", "/index.html"); console.log("index no login ->", page.s, page.loc); assert.ok([302, 401].includes(page.s));
  const doc = await call("GET", "/api/customers/export"); assert.equal(doc.s, 401);
  // สมัครบัญชีผู้ใช้น้ำ (เปิดสมัครผ่าน env) → role user เข้าได้แค่แอปผู้ใช้น้ำ
  const reg = await call("POST", "/api/auth/register", { displayName: "ผู้ใช้น้ำทดสอบ", username: "water1", password: "good-pass-123" });
  console.log("register ->", reg.s, reg.j?.user?.role); assert.equal(reg.s, 200); assert.equal(reg.j.user.role, "user");
  const ex = await call("GET", "/api/customers/export", null, reg.c); console.log("user export ->", ex.s); assert.equal(ex.s, 403);
  const pay = await call("GET", "/api/doc/payment-settings", null, reg.c); console.log("user payment-settings ->", pay.s); assert.ok([200, 404].includes(pay.s));
  const pg = await call("GET", "/index.html", null, reg.c); console.log("user index ->", pg.s, pg.loc); assert.equal(pg.s, 302); assert.match(pg.loc, /\/dist\/user\//);
  const roles = await call("GET", "/api/admin/users", null, reg.c); assert.equal(roles.s, 403);
  console.log("OK (ฉาก 1: ย้ายบทบาท + สิทธิ์ผู้ใช้น้ำ)");
} catch (e) { console.error("FAIL:", e.message, "\n--- server log:\n" + log); process.exitCode = 1; }
finally { proc.kill(); await new Promise(r => proc.once("exit", r)); await rm(dir, { recursive: true, force: true }); }

// ---- ฉาก 2: ผู้ดูแลเจนรหัสผูกเลขสมาชิก → ผู้ใช้น้ำสมัครด้วยรหัส → เห็นเฉพาะระเบียนของตัวเอง ----
{
  const dir2 = await mkdtemp(path.join(tmpdir(), "tkt-smoke2-"));
  const port2 = await freePort();
  const p2 = spawn(process.execPath, [path.join(ROOT, "tools", "local-server.mjs")], { env: { ...process.env, PORT: String(port2), TKT_DATA_DIR: dir2, TKT_REGISTRATION: "on" }, cwd: ROOT, stdio: "ignore" });
  const b2 = `http://localhost:${port2}`;
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(b2 + "/api/auth/status")).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
    const call = async (m, p, b, cookie) => { const r = await fetch(b2 + p, { method: m, headers: { ...(b ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: b ? JSON.stringify(b) : undefined, redirect: "manual" }); const sc = r.headers.get("set-cookie"); return { s: r.status, j: await r.json().catch(() => null), c: sc ? sc.split(";")[0] : null }; };
    const setup = await call("POST", "/api/auth/setup", { username: "boss", displayName: "แอดมิน", password: "boss-pass-12" }); assert.equal(setup.s, 200);
    const ex = await call("GET", "/api/customers/export", null, setup.c); assert.equal(ex.s, 200);
    const first = ex.j.items[0].memberCode, second = ex.j.items[1].memberCode;
    console.log("ทะเบียนตัวอย่าง:", ex.j.items.length, "ราย · ตัวแรก", first);
    assert.equal((await call("POST", "/api/admin/access/codes", { memberCode: "NOPE-1" }, setup.c)).s, 400);
    const code = await call("POST", "/api/admin/access/codes", { memberCode: first, label: "ทดสอบ" }, setup.c); assert.equal(code.s, 200);
    const u = await call("POST", "/api/auth/register", { displayName: "ผู้ใช้น้ำ 1", username: "water1", password: "good-pass-123", code: code.j.code });
    assert.equal(u.s, 200); assert.equal(u.j.user.role, "user"); assert.equal(u.j.user.member.memberCode, first);
    const st = await call("GET", "/api/auth/status", null, u.c);
    assert.equal(st.j.user.member.memberCode, first); assert.notEqual(st.j.user.member.memberCode, second);
    assert.equal((await call("GET", "/api/customers/export", null, u.c)).s, 403, "ผู้ใช้น้ำดึงทะเบียนทั้งหมดไม่ได้");
    assert.equal((await call("POST", "/api/auth/register", { displayName: "x", username: "water2", password: "good-pass-123", code: code.j.code })).s, 400, "รหัสใช้ซ้ำไม่ได้");
    console.log("OK (ฉาก 2: รหัสผูกเลขสมาชิก)");
  } catch (e) { console.error("FAIL ฉาก 2:", e.message); process.exitCode = 1; }
  finally { p2.kill(); await new Promise(r => p2.once("exit", r)); await rm(dir2, { recursive: true, force: true }); }
}
