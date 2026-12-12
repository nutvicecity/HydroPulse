// ทดสอบตรรกะซิงก์ฝั่งหน้าเว็บ (web/js/readings.js) ด้วยเบราว์เซอร์จำลองแบบเบา: จดซ้ำระหว่างซิงก์ · ออฟไลน์ · เซิร์ฟเวอร์ปฏิเสธ · เซิร์ฟเวอร์รุ่นเก่า
// ใช้:  node tools/test-readings-client.mjs "<โฟลเดอร์ repo ประปา>"
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = process.argv[2];
const src = fs.readFileSync(path.join(ROOT, "web", "js", "readings.js"), "utf8");
function makeEnv(fetchImpl) {
  const ls = new Map();
  const window = { TKTConfig: { base: () => "" }, TKTAuth: { getUser: () => ({ username: "u1" }) } };
  const ctx = vm.createContext({ window, localStorage: { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) }, fetch: (...a) => fetchImpl(...a), console, Date, JSON, Promise, setTimeout });
  vm.runInContext(src, ctx);
  return { R: window.TKTReadings, ls };
}
const json = (obj, status = 200) => Promise.resolve({ status, json: () => Promise.resolve(obj) });
const base = (code, reading) => ({ memberCode: code, memberName: "ท", meterNo: "M", period: "2026-11", prev: 100, reading, usage: reading - 100, total: (reading - 100) * 5, at: new Date().toISOString() });
const tick = (ms = 10) => new Promise(r => setTimeout(r, ms));

// 1) ออฟไลน์: จดได้ ค้างในคิว ไม่หาย · พอกลับมาออนไลน์ซิงก์ได้และคิวว่าง
{
  let online = false, received = null;
  const { R, ls } = makeEnv((url, opt) => { if (!online) return Promise.reject(new TypeError("offline")); received = JSON.parse(opt.body).records; return json({ ok: true, records: received, accepted: Object.keys(received).length }); });
  R.save(base("A1", 120)); R.save(base("A2", 130));
  await tick();
  assert.equal(R.pendingCount(), 2, "ออฟไลน์: ค้างในคิว 2 รายการ");
  assert.equal(R.get("A1", "2026-11").reading, 120);
  assert.ok(JSON.parse(ls.get("tkt.readings.v1")).pending.length === 2, "เก็บในเครื่องแล้ว");
  online = true;
  const r = await R.sync();
  assert.equal(r.ok, true); assert.equal(R.pendingCount(), 0, "ออนไลน์แล้วคิวว่าง");
  assert.equal(Object.keys(received).length, 2);
  console.log("OK 1: ออฟไลน์เก็บในเครื่อง → ออนไลน์ซิงก์แล้วคิวว่าง");
}

// 2) จดซ้ำรายการเดิมระหว่างที่กำลังซิงก์ → ต้องไม่ถูกตัดออกจากคิว (ส่งรอบถัดไป)
{
  let release, calls = 0;
  const gate = new Promise(r => { release = r; });
  const { R } = makeEnv(async (url, opt) => {
    calls++;
    const sent = JSON.parse(opt.body).records;
    if (calls === 1) await gate;   // รอบแรกค้างไว้ให้ผู้ใช้จดซ้ำ
    return json({ ok: true, records: sent, accepted: Object.keys(sent).length });
  });
  R.save(base("B1", 120));                 // เริ่มซิงก์รอบแรก (ค้างที่ gate)
  await tick(20);
  await new Promise(r => setTimeout(r, 5));
  R.save({ ...base("B1", 125) });          // จดซ้ำ (updatedAt ใหม่กว่า)
  release();
  await tick(60);
  assert.equal(R.get("B1", "2026-11").reading, 125, "ค่าที่จดซ้ำต้องไม่ถูกทับด้วยฉบับเก่า");
  await R.sync(); await tick(30);
  assert.equal(R.pendingCount(), 0, "รอบถัดไปส่งฉบับใหม่แล้วคิวว่าง");
  console.log("OK 2: จดซ้ำระหว่างซิงก์ ไม่หาย");
}

// 3) เซิร์ฟเวอร์ตอบ 5xx/ล่ม → คิวยังอยู่ครบ · เซิร์ฟเวอร์ปฏิเสธบางรายการ → ไม่วนส่งซ้ำ
{
  let mode = "down";
  const { R } = makeEnv((url, opt) => {
    if (mode === "down") return Promise.resolve({ status: 502, json: () => Promise.reject(new Error("html")) });
    const sent = JSON.parse(opt.body).records;
    return json({ ok: true, records: Object.fromEntries(Object.entries(sent).filter(([k]) => k !== "C2|2026-11")), accepted: 1, rejected: 1, rejectedKeys: ["C2|2026-11"] });
  });
  R.save(base("C1", 120)); R.save(base("C2", 130)); await tick();
  assert.equal(R.pendingCount(), 2, "เซิร์ฟเวอร์ล่ม: คิวอยู่ครบ");
  mode = "ok"; await R.sync();
  assert.equal(R.pendingCount(), 0, "รายการที่ถูกปฏิเสธไม่ค้างวนไม่รู้จบ");
  assert.equal(R.get("C2", "2026-11").reading, 130, "ยังเก็บในเครื่อง");
  console.log("OK 3: เซิร์ฟเวอร์ล่มคิวไม่หาย · รายการถูกปฏิเสธไม่วนซ้ำ");
}

// 4) เซิร์ฟเวอร์รุ่นเก่า (404 ที่เส้นทางใหม่) → ใช้วิธีเดิมได้
{
  let doc = { records: {} };
  const { R } = makeEnv((url, opt) => {
    if (url.endsWith("/api/readings/sync")) return json({ ok: false }, 404);
    if (!opt || !opt.method) return json({ ok: true, data: doc });
    doc = JSON.parse(opt.body).data; return json({ ok: true });
  });
  R.save(base("D1", 120)); await tick(30);
  assert.equal(doc.records["D1|2026-11"].reading, 120, "วิธีเดิมส่งขึ้นได้");
  assert.equal(R.pendingCount(), 0);
  console.log("OK 4: เซิร์ฟเวอร์รุ่นเก่ายังซิงก์ได้");
}
console.log("ผ่านทั้งหมด");
