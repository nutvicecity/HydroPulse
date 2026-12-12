// ทดสอบระบบแจ้งอัปเดต (web/js/app-update.js) ด้วยเบราว์เซอร์จำลองแบบเบา
// ใช้:  node tools/test-app-update.mjs "<โฟลเดอร์ repo ประปา>"
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = process.argv[2];
const deq = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);   // ผลมาจากอีกบริบท (vm) เทียบด้วย JSON
const src = fs.readFileSync(path.join(ROOT, "web", "js", "app-update.js"), "utf8");

// เบราว์เซอร์จำลอง: DOM เท่าที่ไฟล์ใช้ (หา meta, สร้าง/ลบองค์ประกอบ, รับคลิก)
function makeEnv({ native, build, fetchImpl, health }) {
  const ls = new Map(), els = new Map(), opened = [];
  const mk = tag => { const el = { tag, id: "", innerHTML: "", children: [], hidden: false, style: {}, _h: {}, setAttribute() {}, appendChild(c) { els.set(c.id, c); return c; },
    remove() { els.delete(el.id); }, addEventListener(t, f) { el._h[t] = f; },
    querySelector(sel) { const b = { addEventListener(t, f) { b._f = f; } }; el._q = el._q || {}; el._q[sel] = el._q[sel] || b; return el._q[sel]; } }; return el; };
  const document = {
    readyState: "complete", visibilityState: "visible",
    head: { appendChild(c) { els.set(c.id, c); } }, body: { appendChild(c) { els.set(c.id, c); return c; } },
    querySelector: sel => (sel === 'meta[name="tkt-app-build"]' && build ? { content: build } : null),
    getElementById: id => els.get(id) || null, createElement: mk, addEventListener() {}
  };
  const window = { __TKT_UPDATE_NOAUTO: true, open: (...a) => { opened.push(a); return {}; }, addEventListener() {}, TKTConfig: { base: () => "", updateBase: () => "https://login.example.test" },
    ...(native ? { Capacitor: { isNativePlatform: () => true } } : {}) };
  const ctx = vm.createContext({ window, document, localStorage: { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) },
    fetch: (...a) => fetchImpl(...a), AbortController, setTimeout, clearTimeout, setInterval, console, Date, JSON, location: { reload() { ctx.__reloaded = true; }, set href(v) { opened.push(["href", v]); } } });
  vm.runInContext(src, ctx);
  return { U: window.TKTUpdate, els, ls, opened, ctx };
}
const ok = body => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const rel = (code, extra = {}) => ({ ok: true, latest: { name: "ประปาสมาร์ท", versionName: "1." + code, versionCode: code, minVersionCode: 1, url: "https://login.example.test/downloads/apps/x.apk", notes: "ซิงก์ปลอดภัยขึ้น", ...extra } });

// 1) evaluate: ฟังก์ชันล้วน
{
  const { U } = makeEnv({ native: true, build: "prapasmart-staff|1.0|1", fetchImpl: () => ok({}) });
  deq(U.evaluate(1, { versionCode: 2, minVersionCode: 1 }), { update: true, forced: false });
  deq(U.evaluate(2, { versionCode: 2, minVersionCode: 1 }), { update: false, forced: false });
  deq(U.evaluate(3, { versionCode: 2, minVersionCode: 1 }), { update: false, forced: false }, "ใหม่กว่าทะเบียน (รุ่นทดสอบ) ไม่แจ้ง");
  deq(U.evaluate(1, { versionCode: 5, minVersionCode: 3 }), { update: true, forced: true });
  deq(U.evaluate(3, { versionCode: 5, minVersionCode: 3 }), { update: true, forced: false });
  deq(U.evaluate(0, { versionCode: 2 }), { update: false, forced: false }, "ไม่รู้รุ่นตัวเอง = ไม่ยุ่ง");
  deq(U.evaluate(1, null), { update: false, forced: false });
  deq(U.evaluate(1, { versionCode: "9" }), { update: false, forced: false }, "ข้อมูลผิดรูปแบบ = ไม่ยุ่ง");
  deq(U.ownBuild(), { id: "prapasmart-staff", name: "1.0", code: 1 });
  console.log("OK 1: ตัดสินใจเทียบรุ่นถูกต้อง");
}

// 2) แอป: มีรุ่นใหม่ → แถบแจ้ง · กดอัปเดตเปิดลิงก์ APK · กดภายหลัง = ซ่อน 24 ชม. (รุ่นถัดไปแจ้งใหม่)
{
  let latest = rel(2);
  const { U, els, ls, opened } = makeEnv({ native: true, build: "prapasmart-staff|1.0|1", fetchImpl: url => { assert.match(url, /\/api\/apps\/releases\?app=prapasmart-staff$/); return ok(latest); } });
  await U.check();
  const bar = els.get("tktUpdateBar");
  assert.ok(bar, "ต้องมีแถบแจ้ง"); assert.match(bar.innerHTML, /มีเวอร์ชันใหม่/); assert.match(bar.innerHTML, /1\.2/);
  assert.ok(!els.get("tktForce"), "ไม่บังคับ");
  bar._q[".go"]._f();
  assert.equal(opened[0][0], "https://login.example.test/downloads/apps/x.apk"); assert.equal(opened[0][1], "_system");
  bar._q[".later"]._f();
  assert.ok(!els.get("tktUpdateBar"), "กดภายหลัง = แถบหาย");
  await U.check();
  assert.ok(!els.get("tktUpdateBar"), "ซ่อน 24 ชม. รุ่นเดิมไม่แจ้งซ้ำ");
  latest = rel(3);
  await U.check();
  assert.ok(els.get("tktUpdateBar"), "รุ่นใหม่กว่านั้นแจ้งใหม่ทันที");
  assert.match(els.get("tktUpdateBar").innerHTML, /1\.3/);
  console.log("OK 2: แถบแจ้ง · เปิดลิงก์ · ภายหลัง 24 ชม.");
}

// 3) แอป: เก่ากว่า minVersionCode → หน้าจอบังคับ (ไม่มีปุ่มข้าม) · อัปเดตแล้ว (รุ่นเท่าทะเบียน) → แถบ/หน้าจอหายไป
{
  const { U, els } = makeEnv({ native: true, build: "prapasmart-staff|1.0|1", fetchImpl: () => ok(rel(5, { minVersionCode: 3 })) });
  await U.check();
  const f = els.get("tktForce");
  assert.ok(f, "ต้องมีหน้าจอบังคับ"); assert.match(f.innerHTML, /ต้องอัปเดตแอปก่อนใช้งาน/); assert.ok(!/ภายหลัง/.test(f.innerHTML), "ห้ามมีปุ่มข้าม");
  assert.ok(!els.get("tktUpdateBar"), "ไม่ซ้อนแถบกับหน้าจอบังคับ");
  const ok2 = makeEnv({ native: true, build: "prapasmart-staff|1.5|5", fetchImpl: () => ok(rel(5, { minVersionCode: 3 })) });
  await ok2.U.check();
  assert.ok(!ok2.els.get("tktForce") && !ok2.els.get("tktUpdateBar"), "รุ่นล่าสุดแล้ว ไม่แจ้งอะไร");
  console.log("OK 3: บังคับอัปเดตเมื่อเก่าเกินไป · รุ่นล่าสุดไม่แจ้ง");
}

// 4) ออฟไลน์/เซิร์ฟเวอร์ล่ม/ข้อมูลเพี้ยน → เงียบ ไม่พัง · ไม่ใช่แอปที่ฝังเลขรุ่น = ไม่เช็ก
{
  for (const bad of [() => Promise.reject(new TypeError("offline")), () => Promise.resolve({ ok: false, status: 502, json: () => Promise.reject(new Error("x")) }), () => ok({ ok: true }), () => ok({ ok: true, latest: { versionCode: "x" } })]) {
    const { U, els } = makeEnv({ native: true, build: "prapasmart-staff|1.0|1", fetchImpl: bad });
    const st = await U.check();
    assert.equal(st.update, false); assert.ok(!els.get("tktUpdateBar") && !els.get("tktForce"));
  }
  let called = 0;
  const noBuild = makeEnv({ native: true, build: "", fetchImpl: () => { called++; return ok(rel(9)); } });
  await noBuild.U.check();
  assert.equal(called, 0, "ไม่มีเลขรุ่นฝังไว้ = ไม่เช็ก");
  console.log("OK 4: ออฟไลน์/ข้อมูลเพี้ยน เงียบ");
}

// 5) เว็บ: ครั้งแรกจำรุ่นไว้ · รุ่นเปลี่ยน → แถบ "รีเฟรช" · เหมือนเดิมไม่แจ้ง
{
  let version = "v1";
  const { U, els, ctx } = makeEnv({ native: false, build: "", fetchImpl: url => { assert.match(url, /\/api\/health$/); return ok({ ok: true, version }); } });
  assert.equal(U.state.kind, "web");
  await U.check(); assert.ok(!els.get("tktUpdateBar"), "ครั้งแรกแค่จำรุ่น");
  await U.check(); assert.ok(!els.get("tktUpdateBar"), "รุ่นเดิมไม่แจ้ง");
  version = "v2";
  await U.check();
  const bar = els.get("tktUpdateBar");
  assert.ok(bar); assert.match(bar.innerHTML, /ระบบมีเวอร์ชันใหม่/);
  bar._q[".go"]._f(); assert.equal(ctx.__reloaded, true, "กดรีเฟรชแล้วโหลดหน้าใหม่");
  const nov = makeEnv({ native: false, build: "", fetchImpl: () => ok({ ok: true }) });
  await nov.U.check(); await nov.U.check();
  assert.ok(!nov.els.get("tktUpdateBar"), "เซิร์ฟเวอร์รุ่นเก่าที่ไม่ส่ง version = ไม่แจ้ง");
  console.log("OK 5: เว็บแจ้งรีเฟรชเมื่อเซิร์ฟเวอร์เปลี่ยนรุ่น");
}
console.log("ผ่านทั้งหมด");
