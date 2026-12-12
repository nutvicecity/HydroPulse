// ทดสอบซิงก์เลขมิเตอร์รวมทีละรายการ (POST /api/readings/sync) + ออกใบเสร็จจากเลขที่ซิงก์ขึ้นมา
// ใช้:  node tools/smoke-sync.mjs "<โฟลเดอร์ repo ประปา>"      (โหมดบัญชีของระบบเอง TKT_AUTH=local)
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";

const ROOT = process.argv[2];
if (!ROOT) { console.error("ใช้: node tools/smoke-sync.mjs <repo ประปา>"); process.exit(2); }
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const dir = await mkdtemp(path.join(tmpdir(), "tkt-sync-"));
const port = await freePort();
const proc = spawn(process.execPath, [path.join(ROOT, "tools", "local-server.mjs")], { env: { ...process.env, PORT: String(port), TKT_DATA_DIR: dir, TKT_REGISTRATION: "on", TKT_AUTH: "local" }, cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
let log = ""; proc.stdout.on("data", d => (log += d)); proc.stderr.on("data", d => (log += d));
const base = `http://localhost:${port}`;
const call = async (m, p, b, cookie) => {
  const r = await fetch(base + p, { method: m, headers: { ...(b ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const sc = r.headers.get("set-cookie"); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { /* ไม่ใช่ JSON */ }
  return { s: r.status, j, c: sc ? sc.split(";")[0] : null };
};
const rec = (code, period, prev, reading, updatedAt, extra = {}) => ({ memberCode: code, memberName: "ทดสอบ", meterNo: "M" + code, period, prev, reading, usage: reading - prev, total: (reading - prev) * 5 + 5, at: updatedAt, updatedAt, ...extra });
try {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + "/api/health")).ok) break; } catch (e) { /* ยังไม่พร้อม */ } await new Promise(r => setTimeout(r, 100)); }
  const setup = await call("POST", "/api/auth/setup", { username: "boss", displayName: "แอดมิน", password: "boss-pass-12" });
  const adm = setup.c;
  const mk = async (username, role) => {
    const c = await call("POST", "/api/admin/users", { username, password: "temp-pass-1", role }, adm); assert.equal(c.s, 200, "สร้าง " + username);
    const l = await call("POST", "/api/auth/login", { username, password: "temp-pass-1" });
    assert.equal((await call("POST", "/api/auth/password", { current: "temp-pass-1", next: "new-pass-123" }, l.c)).s, 200);
    return l.c;
  };
  const devA = await mk("collector1", "collector"), devB = await mk("collector2", "collector"), director = await mk("boss2", "director");
  const t0 = Date.parse("2026-11-15T01:00:00Z");
  const iso = n => new Date(t0 + n * 1000).toISOString();

  // 1) สองเครื่องซิงก์ "พร้อมกัน" คนละรายการ → ต้องอยู่ครบทั้งสอง (เดิมเขียนทับทั้งเอกสาร อีกเครื่องหาย)
  const batchA = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`A${i}|2026-11`, rec(`A${i}`, "2026-11", 100, 110 + i, iso(i))]));
  const batchB = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`B${i}|2026-11`, rec(`B${i}`, "2026-11", 200, 215 + i, iso(i))]));
  const [ra, rb] = await Promise.all([call("POST", "/api/readings/sync", { records: batchA }, devA), call("POST", "/api/readings/sync", { records: batchB }, devB)]);
  assert.equal(ra.s, 200); assert.equal(rb.s, 200);
  const all = (await call("GET", "/api/doc/readings", null, adm)).j.data.records;
  assert.equal(Object.keys(all).length, 80, "ซิงก์พร้อมกันแล้วต้องอยู่ครบ 80 รายการ");
  console.log("OK 1: สองเครื่องซิงก์พร้อมกัน ไม่มีข้อมูลหาย (80/80)");

  // 2) ซิงก์ซ้ำ (เครื่องส่งซ้ำหลังสัญญาณหลุด) ไม่ซ้ำซ้อน/ไม่เปลี่ยน
  const again = await call("POST", "/api/readings/sync", { records: batchA }, devA);
  assert.equal(again.j.accepted, 0, "ส่งซ้ำไม่ถูกนับเป็นรายการใหม่"); assert.equal(Object.keys(again.j.records).length, 80);
  console.log("OK 2: ส่งซ้ำได้ ไม่ซ้ำซ้อน");

  // 3) ฉบับใหม่กว่าชนะ · ฉบับเก่ากว่าไม่ทับ · ได้ข้อมูลของอีกเครื่องกลับมาด้วย
  const newer = rec("A0", "2026-11", 100, 120, iso(500)), older = rec("A1", "2026-11", 100, 99999, iso(-500));
  const r3 = await call("POST", "/api/readings/sync", { records: { "A0|2026-11": newer, "A1|2026-11": older } }, devB);
  assert.equal(r3.j.records["A0|2026-11"].reading, 120, "ฉบับใหม่กว่าชนะ");
  assert.equal(r3.j.records["A1|2026-11"].reading, 111, "ฉบับเก่ากว่าไม่ทับ");
  assert.equal(r3.j.records["B5|2026-11"].reading, 220, "ได้ข้อมูลของเครื่อง B กลับมา");
  console.log("OK 3: ฉบับใหม่ชนะ ฉบับเก่าไม่ทับ");

  // 4) ข้อมูลผิดรูปแบบถูกปฏิเสธเป็นรายการ ไม่ล้มทั้งชุด · สิทธิ์ตามบทบาท
  const bad = await call("POST", "/api/readings/sync", { records: {
    "X1|2026-11": rec("X1", "2026-11", 10, 20, iso(1)),
    "X2|2026-11": rec("X2", "2026-11", 50, 10, iso(1)),                 // น้อยกว่าครั้งก่อน
    "X3|2026-11": { ...rec("X3", "2026-11", 1, 2, iso(1)), reading: "สอง" },
    "X4|2026-11": rec("OTHER", "2026-11", 1, 2, iso(1)),                // memberCode ไม่ตรงคีย์
    "bad-key": rec("X5", "2026-11", 1, 2, iso(1)),
    "X6|2026-11": { ...rec("X6", "2026-11", 1, 2, "ไม่ใช่วันที่") }
  } }, devA);
  assert.equal(bad.s, 200); assert.equal(bad.j.accepted, 1); assert.equal(bad.j.rejected, 5);
  assert.deepEqual([...bad.j.rejectedKeys].sort(), ["X2|2026-11", "X3|2026-11", "X4|2026-11", "X6|2026-11", "bad-key"]);
  assert.equal((await call("POST", "/api/readings/sync", { records: {} }, director)).s, 403, "ผู้อำนวยการแก้เลขมิเตอร์ไม่ได้");
  assert.equal((await call("POST", "/api/readings/sync", { records: {} })).s, 401);
  assert.equal((await call("POST", "/api/readings/sync", { records: [] }, devA)).s, 400);
  console.log("OK 4: ตรวจรูปแบบรายการ + สิทธิ์");

  // 5) เลขที่ซิงก์ขึ้นมาแล้ว ออกใบเสร็จได้ (ยอดมาจากเลขที่เซิร์ฟเวอร์) · ซ้ำ = 409
  const r5 = await call("POST", "/api/collect/receipts", { memberCode: "A0", period: "2026-11", method: "cash" }, devA);
  assert.equal(r5.s, 200, JSON.stringify(r5.j)); assert.equal(r5.j.receipt.amount, 20 * 5 + 5); assert.match(r5.j.receipt.no, /^TW-RT\d{4}0001$/);   // แบบ PrapaGo: ปี พ.ศ. 2 หลัก + เดือน + ลำดับ 4 หลัก
  assert.equal((await call("POST", "/api/collect/receipts", { memberCode: "A0", period: "2026-11", method: "cash" }, devB)).s, 409);
  console.log("OK 5: ออกใบเสร็จจากเลขที่ซิงก์แล้ว");
  console.log("ผ่านทั้งหมด");
} catch (e) { console.error("FAIL:", e.message, "\n--- server log:\n" + log); process.exitCode = 1; }
finally { proc.kill(); await new Promise(r => proc.once("exit", r)); await rm(dir, { recursive: true, force: true }); }
