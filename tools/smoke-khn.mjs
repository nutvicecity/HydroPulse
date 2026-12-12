// ทดสอบ Khanthonews: webhook จากไลน์ (จำลอง) → เก็บข้อความ/รูป → API ของแอป + สิทธิ์ + แจ้งเตือน TKT
//   node tools/smoke-khn.mjs <โฟลเดอร์โปรเจกต์>   (ใช้โฟลเดอร์ข้อมูลชั่วคราวและเซิร์ฟเวอร์ LINE ปลอม ไม่แตะข้อมูลจริง)
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createHmac } from "node:crypto";
import { tmpdir } from "node:os";
import http from "node:http";
import path from "node:path";
import net from "node:net";
import assert from "node:assert/strict";

const ROOT = process.argv[2] || process.cwd();
const freePort = () => new Promise(r => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
const dir = await mkdtemp(path.join(tmpdir(), "tkt-khn-"));
const [port, linePort] = [await freePort(), await freePort()];
const SECRET = "test-secret", PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

// LINE ปลอม: บันทึกข้อความที่ถูกส่งออก (reply/push) และให้ข้อมูลกลุ่ม/สมาชิก/รูป
const sent = [];
const fake = http.createServer((req, res) => {
  let b = ""; req.on("data", c => (b += c)); req.on("end", () => {
    const u = req.url, j = o => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.method === "POST") { sent.push({ u, body: JSON.parse(b || "{}"), auth: req.headers.authorization }); return j({}); }
    if (/\/summary$/.test(u)) return j({ groupName: u.includes("Gwater") ? "ประปา ทต.ท่าคันโท" : "กลุ่มทดสอบ" });
    if (/\/member\//.test(u)) return j({ displayName: "สมชาย" });
    if (/\/members\/count$/.test(u)) return j({ count: 12 });
    if (/quota\/consumption/.test(u)) return j({ totalUsage: 7 });
    if (/message\/quota/.test(u)) return j({ type: "limited", value: 300 });
    if (/\/content$/.test(u)) { res.writeHead(200, { "Content-Type": "image/png" }); return res.end(PNG); }
    res.writeHead(404); res.end();
  });
}).listen(linePort);

// DeepSeek ปลอม: ตอบตามชนิดคำขอ และเก็บคำขอไว้ตรวจว่าไม่มีชื่อผู้ส่งหลุดไป
const asked = []; let aiStatus = 200;
const aiPort = await freePort();
const fakeAi = http.createServer((req, res) => {
  let b = ""; req.on("data", c => (b += c)); req.on("end", () => {
    if (aiStatus !== 200) { res.writeHead(aiStatus); return res.end("{}"); }
    const p = JSON.parse(b), system = p.messages[0].content, user = p.messages[1].content;
    asked.push({ model: p.model, auth: req.headers.authorization, system, user });
    const out = system.includes("จัดกลุ่มข้อความที่พูดถึงงานเดียวกัน")
      ? { events: [{ ref: "ใหม่", title: "ซ่อมท่อแตกหน้าตลาด", summary: "กองประปาซ่อมท่อ", reason: "กระทบประชาชน", tag: "ประกาศด่วน", impact: 90, visual: 70, freshness: 80, policy: 50, urgency: 90, channels: ["facebook", "lineOa"], messageIds: ["1", "2", "3", "4"], bestPhotos: ["3"] }],
          missions: [{ ref: "ใหม่", title: "ถ่ายงานซ่อมท่อ", detail: "กำลังซ่อม", when: "ตอนนี้", where: "หน้าตลาด", capture: "ภาพก่อน-หลัง", priority: "ด่วนมาก", messageIds: ["2"] }] }
      : system.includes("ร่างโพสต์จากเรื่อง") ? { drafts: { facebook: "หัวข่าว\nซ่อมแล้ว #ท่าคันโท", lineOa: "ซ่อมแล้ว" }, checks: [{ text: "ตรวจเวลา", ok: false }] }
      : system.includes("บรรณาธิการ") ? { headline: "ข่าววันนี้", intro: "ภาพรวม", featured: [{ ref: "EV-1001", title: "ซ่อมท่อ", blurb: "ซ่อมแล้ว" }], minor: [{ ref: "EV-9999", title: "ไม่มีจริง", line: "x" }], divisions: [] }
      : { insight: "กองประปาคึกคัก", topics: [{ name: "ท่อแตก", eventIds: ["EV-1001"] }] };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(out) } }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
  });
}).listen(aiPort);

const proc = spawn(process.execPath, [path.join(ROOT, "tools", "local-server.mjs")], { env: { ...process.env, PORT: String(port), TKT_DATA_DIR: dir, TKT_REGISTRATION: "on", KHN_LINE_TOKEN: "tok", KHN_LINE_SECRET: SECRET, KHN_LINE_API: `http://localhost:${linePort}`, KHN_LINE_DATA_API: `http://localhost:${linePort}`, DEEPSEEK_API_KEY: "ds-test", KHN_DEEPSEEK_API: `http://localhost:${aiPort}` }, cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
let log = ""; proc.stdout.on("data", d => (log += d)); proc.stderr.on("data", d => (log += d));
const base = `http://localhost:${port}`;
const call = async (m, p, b, cookie) => {
  const r = await fetch(base + p, { method: m, headers: { ...(b ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: b ? JSON.stringify(b) : undefined, redirect: "manual" });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { /* ไม่ใช่ JSON */ }
  const sc = r.headers.get("set-cookie");
  return { s: r.status, j, c: sc ? sc.split(";")[0] : null };
};
const hook = async (events, sig) => {
  const body = JSON.stringify({ events });
  const r = await fetch(base + "/api/line/webhook", { method: "POST", headers: { "Content-Type": "application/json", "X-Line-Signature": sig ?? createHmac("sha256", SECRET).update(body).digest("base64") }, body });
  await new Promise(x => setTimeout(x, 400));   // ประมวลผลเบื้องหลังหลังตอบ 200
  return r.status;
};
const ev = (message, extra = {}) => ({ type: "message", replyToken: "rt" + Math.random(), timestamp: Date.now(), source: { type: "group", groupId: "Gwater", userId: "U1" }, message, ...extra });
const KHN = a => "/api/khn?action=" + a;
try {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + "/api/auth/status")).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  const admin = await call("POST", "/api/auth/setup", { username: "boss", displayName: "แอดมิน", password: "boss-pass-12" }); assert.equal(admin.s, 200);
  const user = await call("POST", "/api/auth/register", { displayName: "ผู้ใช้น้ำ", username: "water1", password: "good-pass-123" }); assert.equal(user.s, 200);

  // webhook: ลายเซ็นผิดถูกปฏิเสธ · ไม่ต้องล็อกอิน
  assert.equal(await hook([], "AAAA"), 401, "ลายเซ็นผิดต้องถูกปฏิเสธ");
  assert.equal((await fetch(base + "/api/line/webhook")).status, 405);
  assert.equal(await hook([{ type: "join", replyToken: "rt-join", timestamp: Date.now(), source: { type: "group", groupId: "Gwater" } }]), 200);
  assert.match(sent.find(x => x.body.replyToken === "rt-join").body.messages[0].text, /PDPA/, "ข้อความต้อนรับ (PDPA)");

  // ก่อนลงทะเบียน: ข้อความถูกเก็บในชื่อ "ยังไม่ลงทะเบียน" แล้วย้ายตามกลุ่มเมื่อลงทะเบียน
  await hook([ev({ id: "m1", type: "text", text: "สวัสดี" })]);
  let dash = await call("GET", KHN("dashboard&period=today"), null, admin.c); assert.equal(dash.j.kpis.messages, 0, "กลุ่มที่ยังไม่ลงทะเบียนไม่นับในสถิติของกอง");
  assert.equal(dash.j.bot.unregisteredGroups.length, 1); assert.equal(dash.j.bot.unregisteredGroups[0].suggest.division, "กองการประปา");
  await hook([ev({ id: "m2", type: "text", text: "/ลงทะเบียน กองการประปา" })]);
  assert.match(sent.at(-1).body.messages[0].text, /ลงทะเบียนกลุ่มนี้เป็น "กองการประปา"/);
  await hook([ev({ id: "m3", type: "text", text: "ท่อแตกหน้าตลาด" }), ev({ id: "m4", type: "image" }), ev({ id: "m5", type: "text", text: "ท่อแตกหน้าตลาด" })]);
  await hook([ev({ id: "m3", type: "text", text: "ท่อแตกหน้าตลาด" }, { deliveryContext: { isRedelivery: true } })]);   // ส่งซ้ำ ต้องไม่ซ้ำ

  dash = await call("GET", KHN("dashboard&period=today"), null, admin.c);
  assert.equal(dash.j.kpis.messages, 4, "m1 (ย้ายตามกลุ่ม) + m3 m4 m5 และไม่นับซ้ำ");
  assert.equal(dash.j.kpis.media, 1); assert.equal(dash.j.kpis.activeDivisions, 1);
  const water = dash.j.divisions.find(d => d.name === "กองการประปา");
  const chat = await call("GET", KHN("chat&division=" + water.id), null, admin.c);
  assert.equal(chat.j.groups[0].members, 12); assert.equal(chat.j.quota.limit, 300); assert.equal(chat.j.quota.used, 7);
  const img = chat.j.messages.find(m => m.type === "image"); assert.ok(img.photoId, "รูปมี photoId");
  const ph = await call("GET", KHN("photo&id=" + img.photoId), null, admin.c); assert.equal(ph.j.mime, "image/png"); assert.equal(Buffer.from(ph.j.data, "base64").length, PNG.length);
  const raw = await fetch(base + img.file, { headers: { Cookie: admin.c } }); assert.equal(raw.status, 200); assert.equal(raw.headers.get("content-type"), "image/png");
  assert.equal(chat.j.messages.filter(m => m.id === "m3").length, 1);

  // สิทธิ์: ผู้ใช้น้ำ/ไม่ล็อกอินเข้าไม่ได้ · ผู้ใช้ทั่วไป (ไม่ใช่แอดมิน) ใช้ API แอปไม่ได้
  assert.equal((await call("GET", KHN("dashboard"))).s, 401);
  assert.equal((await call("GET", KHN("dashboard"), null, user.c)).s, 403);
  assert.equal((await call("GET", "/api/khn/media/m4", null, user.c)).s, 403);
  assert.equal((await call("GET", KHN("tktChat"), null, user.c)).s, 403);

  // ส่งข้อความเข้ากลุ่ม + แจ้งเตือน TKT (กันซ้ำ)
  const out = await call("POST", KHN("send"), { groupId: "Gwater", text: "รับทราบครับ" }, admin.c); assert.equal(out.j.ok, true);
  assert.equal(sent.at(-1).body.to, "Gwater"); assert.equal(sent.at(-1).auth, "Bearer tok");
  const chat2 = await call("GET", KHN("tktChat"), null, admin.c); assert.equal(chat2.j.messages.at(-1).fromApp, true);
  const a1 = await call("POST", KHN("tktAlert"), { key: "N2:chlorine_low:1", severity: "critical", title: "คลอรีนต่ำ", node: "N2" }, admin.c); assert.equal(a1.j.sent, 1);
  assert.match(sent.at(-1).body.messages[0].text, /🔴 วิกฤต · คลอรีนต่ำ/);
  assert.equal((await call("POST", KHN("tktAlert"), { key: "N2:chlorine_low:1", severity: "critical", title: "คลอรีนต่ำ" }, admin.c)).j.skipped, "duplicate");
  assert.equal((await call("POST", KHN("tktAlert"), { key: "x", severity: "bad", title: "t" }, admin.c)).j.error, "bad request");

  // AI: คีย์ผิด = ไม่ทำเครื่องหมายว่าวิเคราะห์แล้ว และบอกเหตุในสถานะ
  const idle = async () => { for (let i = 0; i < 100; i++) { await new Promise(r => setTimeout(r, 200)); const d = await call("GET", KHN("dashboard&period=today"), null, admin.c); if (!d.j.bot.analyzer.running) return d.j; } throw new Error("AI ไม่จบ"); };
  let d = (await call("GET", KHN("dashboard&period=today"), null, admin.c)).j;
  assert.equal(d.bot.analyzer.paused, false); assert.equal(d.bot.analyzer.hasKey, true); assert.equal(d.bot.analyzer.pending, 4);
  assert.equal(asked.length, 0, "ไม่กดวิเคราะห์/ไม่เปิดอัตโนมัติ = ไม่ส่งอะไรออก");
  aiStatus = 401;
  assert.equal((await call("POST", KHN("analyze"), {}, admin.c)).j.ok, true);
  d = await idle(); assert.equal(d.bot.analyzer.pending, 4); assert.match(d.bot.analyzer.provider, /401/);
  aiStatus = 200;
  await hook([ev({ id: "g1", type: "text", text: "/ลงทะเบียน ทีมประชาสัมพันธ์" }, { source: { type: "group", groupId: "Gpr", userId: "U9" } })]);
  assert.equal((await call("POST", KHN("analyze"), {}, admin.c)).j.started, true);
  d = await idle();
  assert.equal(d.bot.analyzer.pending, 0); assert.equal(d.events.length, 1); assert.equal(d.events[0].score >= 80, true);
  assert.equal(d.events[0].photoIds[0], "m4"); assert.equal(d.events[0].drafts.facebook.status, "ร่าง"); assert.equal(d.kpis.pendingDrafts, 1);
  assert.equal(d.insight, "กองประปาคึกคัก"); assert.equal(d.topics[0].name, "ท่อแตก"); assert.equal(d.alerts[0].notified, true);
  assert.match(sent.filter(x => x.body.to === "Gpr").at(-1).body.messages[0].text, /ภารกิจด่วนมาก: ถ่ายงานซ่อมท่อ/);
  assert.equal(asked[0].model, "deepseek-flash"); assert.equal(asked[0].auth, "Bearer ds-test");
  assert.equal(JSON.stringify(asked).includes("สมชาย"), false, "ห้ามส่งชื่อผู้ส่งให้ AI");
  assert.equal(asked[0].user.some(x => x.type === "image_url"), true, "แนบรูปย่อ");

  const letter = await call("GET", KHN("newsletter"), null, admin.c);
  assert.equal(letter.j.newsletter.headline, "ข่าววันนี้"); assert.equal(letter.j.newsletter.minor.length, 0, "ref ที่ไม่มีจริงถูกตัด");
  assert.equal((await call("GET", KHN("newsletter&event=EV-1001"), null, admin.c)).j.newsletter.kind, "story");
  assert.equal((await call("POST", KHN("draft"), { eventId: "EV-1001", channel: "facebook" }, admin.c)).j.event.drafts.facebook.text.includes("ซ่อมแล้ว"), true);
  assert.equal((await call("POST", KHN("alert"), { id: "AL-1001", status: "รับทราบ" }, admin.c)).j.ok, true);
  assert.equal((await call("GET", KHN("alerts"), null, admin.c)).j.alerts[0].status, "ack");
  assert.equal((await call("POST", KHN("autoAnalyze"), { on: true }, admin.c)).j.analyzer.auto, true);
  await idle();
  assert.equal((await call("POST", KHN("autoAnalyze"), { on: false }, admin.c)).j.analyzer.auto, false);
  assert.equal((await call("POST", KHN("analyze"), {}, user.c)).s, 403);

  // ย้ายกอง: ข้อความและเรื่องของ AI ย้ายตามไลน์กลุ่มอัตโนมัติ
  assert.equal((await call("POST", KHN("register"), { groupId: "Gwater", division: "กองช่าง", sub: false }, admin.c)).j.ok, true);
  const dash2 = await call("GET", KHN("dashboard&period=today"), null, admin.c);
  const works = dash2.j.divisions.find(x => x.name === "กองช่าง").id;
  assert.equal(dash2.j.byDivision.find(r => r.divisionId === water.id).messages, 0);
  assert.equal(dash2.j.byDivision.find(r => r.divisionId === works).messages >= 4, true);
  assert.equal(dash2.j.events[0].divisionId, works);

  console.log("OK khn: webhook + เก็บข้อความ/รูป + API + สิทธิ์ + แจ้งเตือน TKT + AI (DeepSeek จำลอง)");
} catch (e) {
  console.error("FAILED:", e.message); console.error(log.slice(-1500)); process.exitCode = 1;
} finally {
  proc.kill(); fake.close(); fakeAi.close();
  await new Promise(r => setTimeout(r, 300));
  await rm(dir, { recursive: true, force: true }).catch(() => {});
}
