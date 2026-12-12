// E2E: ใบจดมือสำรอง — พิมพ์แผ่น → ขีดกากบาท → จำลองภาพถ่ายหลายแบบ → ตัวอ่าน → หน้าตรวจทาน → บันทึก/เงินสด   usage: node papertest.mjs <repo> <outdir>
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, copyFileSync, existsSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";

const [repo, out] = process.argv.slice(2);
const SCRATCH = dirname(process.argv[1]);
mkdirSync(out, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, passes = 0;
const check = (ok, label) => { ok ? passes++ : fails++; console.log(ok ? "ok  " : "FAIL", label); };

const TREE = mkdtempSync(join(tmpdir(), "tkt-tree-"));
const files = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "--", "web", "tools/local-server.mjs", "tools/auth.mjs", "tools/meter-ai.mjs"], { cwd: repo, encoding: "utf8" }).stdout.split("\n").map(s => s.trim()).filter(Boolean);
for (const f of files) { if (!existsSync(join(repo, f))) continue; mkdirSync(dirname(join(TREE, f)), { recursive: true }); copyFileSync(join(repo, f), join(TREE, f)); }
check(files.includes("web/js/paper-reader.js") && files.includes("web/vendor/jsqr/jsQR.js"), "deploy list includes the paper modules + jsQR");
spawnSync("node", [join(repo, "tools/make-sample-customers.mjs"), "--out", join(TREE, "web/js/customers.js")], { encoding: "utf8" });

const dataDir = mkdtempSync(join(tmpdir(), "tkt-data-"));
const PORT = 8783, BASE = `http://localhost:${PORT}`;
const srv = spawn("node", [join(TREE, "tools/local-server.mjs")], { env: { ...process.env, PORT: String(PORT), TKT_DATA_DIR: dataDir } });
srv.stderr.on("data", d => process.stdout.write("  [server!] " + d));
for (let i = 0; i < 40; i++) { try { if ((await fetch(BASE + "/api/health")).ok) break; } catch {} await sleep(200); }
const J = (path, { method = "GET", body, cookie } = {}) => fetch(BASE + path, { method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
const adminCookie = (await J("/api/auth/setup", { method: "POST", body: { username: "admin1", displayName: "แอดมิน", password: "Adm1n-test-pass-xyz" } })).headers.get("set-cookie").split(";")[0];
for (const [u, role] of [["staff1", "staff"], ["fin1", "finance"]]) await J("/api/admin/users", { method: "POST", cookie: adminCookie, body: { username: u, displayName: u, role, password: "Temp-pass-" + u } });
const loginCookie = async (u, p) => (await J("/api/auth/login", { method: "POST", body: { username: u, password: p } })).headers.get("set-cookie").split(";")[0];
for (const u of ["staff1", "fin1"]) { const c = await loginCookie(u, "Temp-pass-" + u); await J("/api/auth/password", { method: "POST", cookie: c, body: { current: "Temp-pass-" + u, next: "New-pass-" + u } }); }
const staffCookie = await loginCookie("staff1", "New-pass-staff1"), finCookie = await loginCookie("fin1", "New-pass-fin1");

// ----- เซิร์ฟเวอร์: เอกสาร cash-claims -----
const claim = (status, extra = {}) => ({ key: "TS-0001|2026-11", memberCode: "TS-0001", period: "2026-11", amount: 418, periods: ["2026-10"], by: "staff1", at: "2026-11-05T01:00:00.000Z", status, updatedAt: "2026-11-05T01:00:00.000Z", ...extra });
const putClaims = (cookie, claims) => J("/api/doc/cash-claims", { method: "PUT", cookie, body: { data: { claims } } });
check((await putClaims(null, {})).status === 401, "cash-claims needs login");
check((await putClaims(staffCookie, { "TS-0001|2026-11": claim("pending") })).status === 200, "staff can add a pending claim");
check((await putClaims(staffCookie, { "TS-0001|2026-11": claim("confirmed") })).status === 403, "staff cannot confirm a claim");
check((await putClaims(staffCookie, { "TS-0001|2026-11": claim("pending", { amount: 1 }) })).status === 200, "staff can still edit their own pending claim");
check((await putClaims(staffCookie, {})).status === 403, "staff cannot delete claims");
check((await putClaims(staffCookie, { "TS-0001|2026-11": claim("pending"), "TS-0002|2026-11": claim("rejected", { key: "TS-0002|2026-11", memberCode: "TS-0002" }) })).status === 403, "staff cannot add an already-decided claim");
check((await putClaims(finCookie, { "TS-0001|2026-11": claim("confirmed", { decidedBy: "fin1" }) })).status === 200, "finance can confirm");
check((await putClaims(staffCookie, { "TS-0001|2026-11": claim("pending") })).status === 403, "staff cannot reopen a confirmed claim");
check((await putClaims(finCookie, { "TS-0001|2026-11": claim("pending") })).status === 200, "finance can reset (for the tests below)");
check((await putClaims(finCookie, {})).status === 200, "…and clear");
check((await (await J("/api/doc/cash-claims", { cookie: staffCookie })).json()).ok, "staff can read claims");

// ----- เบราว์เซอร์ -----
const port = 9333 + Math.floor(Math.random() * 500);
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", `--remote-debugging-port=${port}`, "--window-size=420,900", `--user-data-dir=${mkdtempSync(join(tmpdir(), "cdp-"))}`, "about:blank"]);
let targets; for (let i = 0; i < 50; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); break; } catch { await sleep(200); } }
const ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const pending = {}; const pageErrors = [];
const cdp = (method, params = {}) => new Promise(r => { const i = ++id; pending[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending[m.id]) return pending[m.id](m.result ?? m); if (m.method === "Runtime.exceptionThrown") { const d = m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text; pageErrors.push(d); console.log("EXCEPTION", d); } };
const ev = async expr => { const r = await cdp("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.log("ERR", expr.slice(0, 100), r.exceptionDetails.exception?.description); return r.result?.value; };
const shot = async name => { const r = await cdp("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, name), Buffer.from(r.data, "base64")); };
const go = async (url, wait = 2000) => { await cdp("Page.navigate", { url }); await sleep(wait); };
const type = (sel, v) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', {bubbles:true})); })()`);
const click = sel => ev(`document.querySelector(${JSON.stringify(sel)}).click()`);
const waitFor = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(200); } return false; };
await cdp("Runtime.enable"); await cdp("Page.enable"); await cdp("Network.enable");
await cdp("Emulation.setDeviceMetricsOverride", { width: 420, height: 900, deviceScaleFactor: 2, mobile: true });

await go(BASE + "/login.html", 1200);
await type("#loginUser", "staff1"); await type("#loginPass", "New-pass-staff1"); await click("#loginBtn"); await sleep(2800);
await go(BASE + "/?app=staff", 2500);
await ev(`window.__alerts = []; window.alert = m => { window.__alerts.push(String(m)); }; window.confirm = () => true;`);
await ev(readFileSync(join(SCRATCH, "paperlab.js"), "utf8"));
check(await ev(`typeof TKTPaperReader === 'object' && typeof jsQR === 'function' && typeof TKTPaperSheet === 'object'`), "paper modules + jsQR loaded in the staff app");

// ----- สร้างแผ่น -----
const PERIOD = await ev(`TKTBilling.periodOf().key`);
const built = await ev(`(() => {
  const members = TKTCustomers.items;
  const b = TKTPaperSheet.build({ members, period: ${JSON.stringify(PERIOD)}, blankRows: 2, prevOf: m => ({ prev: m.prevReading }), owedOf: (m) => (Number(m.memberCode.slice(-1)) % 3 === 0 ? { amount: 418, months: 2 } : { amount: 0, months: 0 }) });
  window.__built = b;
  return { pages: b.pages.length, rows: b.pages.map(p => p.rows.map(r => r ? { code: r.member.memberCode, prev: r.prev, owed: r.owed } : null)), payloads: b.pages.map(p => p.payload.length), nos: b.pages.map(p => p.no) };
})()`);
check(built.pages === 2 && built.rows[0].length === 14 && built.rows[1].length === 8, `20 members + 2 spare rows = 2 pages (14 + 8) → ${built.pages} pages`);
check(built.rows[1].filter(r => r === null).length === 2, "spare rows are blank entries");
const sorted = built.rows.flat().filter(Boolean).map(r => r.code);
check(JSON.stringify(sorted) === JSON.stringify([...sorted].sort((a, b) => 0)) && new Set(sorted).size === 20, "all 20 members appear exactly once");
console.log("   QR payload sizes (chars):", built.payloads.join(", "));

// ----- แผ่นที่ 1: ความจริง (ground truth) -----
const rows0 = built.rows[0];
const spec = rows0.map((r, i) => {
  const prev = r.prev, reading = prev + 12 + ((i * 7) % 40);
  return { i, code: r.code, prev, reading, digits: String(reading).padStart(4, "0").split("").map(Number), flags: [], expect: { status: "ok", reading } };
});
// กรณีพิเศษ
spec[2].flags = ["noAccess"]; spec[2].digits = []; spec[2].expect = { status: "unreadable_meter", reading: null };
spec[4].flags = ["void"]; spec[4].expect = { status: "void", reading: spec[4].reading };
spec[6].digits = []; spec[6].expect = { status: "skipped", reading: null };                       // ไม่ได้ขีดอะไรเลย
spec[8].digits = spec[8].digits.map((d, k) => (k === 2 ? [d, (d + 3) % 10] : d)); spec[8].expect = { status: "needs_fix", reading: null };   // ขีดสองช่องในหลักสิบ
spec[3].flags = ["cash"]; spec[3].expect = { status: "ok", reading: spec[3].reading, cash: true };     // TS-0013 มียอดค้าง 418
spec[9].flags = ["cash"]; spec[9].expect = { status: "ok", reading: spec[9].reading, cash: true };     // TS-0018 ไม่มียอดค้าง
spec[11].digits = spec[11].digits.map((d, k) => (k === 3 ? null : d)); spec[11].expect = { status: "needs_fix", reading: null };          // ลืมขีดหลักหน่วย
spec[12].flags = ["broken"]; spec[12].digits = []; spec[12].expect = { status: "unreadable_meter", reading: null };
spec[13].flags = ["leak"]; spec[13].expect = { status: "ok", reading: spec[13].reading };
spec[1].digits = [0, 0, 0, 0]; spec[1].reading = 0; spec[1].expect = { status: "ok", reading: 0 };   // 0000 (ต้องไม่หายไป)

const CASES = [
  { name: "A ภาพถ่ายปกติ 1920x1080 เอียงเล็กน้อย", W: 1920, H: 1080, corners: [[372, 118], [1556, 96], [1590, 952], [318, 988]], shade: 0.2, noise: 8, blur: 0.6 },
  { name: "B ถ่ายกลับหัว (หมุน 180°)", W: 1920, H: 1080, corners: [[1578, 962], [330, 990], [352, 128], [1560, 104]], shade: 0.2, noise: 8, blur: 0.6 },
  { name: "C แนวตั้ง 1080x1920 (หมุน 90°)", W: 1080, H: 1920, corners: [[960, 372], [990, 1560], [140, 1540], [120, 352]], shade: 0.2, noise: 8, blur: 0.6 },
  { name: "D เงาเข้มไล่ระดับ + เม็ดสัญญาณรบกวน", W: 1920, H: 1080, corners: [[360, 130], [1570, 100], [1600, 960], [330, 990]], shade: 0.5, noise: 18, blur: 0.8, vignette: 0.3 },
  { name: "E ความละเอียดต่ำ 1600x900", W: 1600, H: 900, corners: [[310, 98], [1297, 80], [1325, 793], [265, 823]], shade: 0.25, noise: 10, blur: 0.5 },
  { name: "F ปากกาจาง (เส้นบาง สีเทาน้ำเงิน)", W: 1920, H: 1080, corners: [[372, 118], [1556, 96], [1590, 952], [318, 988]], shade: 0.2, noise: 8, blur: 0.6, pen: { color: "#4a5a8c", w: 0.35 } }
];

const results = {};
for (const c of CASES) {
  const res = await ev(`(async () => {
    __lab.seed(777);
    const pageObj = __built.pages[0], qr = TKTPaperSheet.qrDataUrl(pageObj.payload);
    const sheet = await __lab.sheetCanvas(pageObj, qr, 10);
    const g = sheet.getContext('2d'), spec = ${JSON.stringify(spec)};
    spec.forEach(s => __lab.markRow(g, 10, s.i, { digits: s.digits, flags: s.flags }, ${JSON.stringify(c.pen || {})}));
    const ph = __lab.photo(sheet, ${JSON.stringify({ W: c.W, H: c.H, corners: c.corners, shade: c.shade, noise: c.noise, blur: c.blur, vignette: c.vignette })});
    window.__lastPhoto = ph;
    const t0 = performance.now();
    const det = TKTPaperReader.detect(ph);
    const r = TKTPaperReader.read(ph);
    return { det: det.found, ok: r.ok, error: r.error, ms: Math.round(performance.now() - t0), sheet: r.ok ? r.sheet : null, rows: r.ok ? r.rows.map(x => ({ i: x.index, status: x.status, reading: x.reading, flags: x.flags, digits: x.digits.map(d => d.state + ':' + d.digit), code: x.entry && x.entry.code })) : null };
  })()`);
  results[c.name] = res;
  check(res.det, `${c.name}: live detector finds the sheet`);
  check(res.ok, `${c.name}: sheet read (${res.error || "ok"}, ${res.ms} ms)`);
  if (res.ok) {
    check(res.sheet.no === built.nos[0] && res.sheet.period === PERIOD && res.sheet.page === 1 && res.sheet.pages === 2, `${c.name}: QR gives sheet id/period/page`);
    let bad = [];
    spec.forEach(s => {
      const r = res.rows[s.i];
      const okStatus = r.status === s.expect.status;
      const okRead = (r.reading ?? null) === (s.expect.reading ?? null);
      const okCode = r.code === s.code;
      const okCash = (r.flags.cash === true) === (s.expect.cash === true) && (r.flags.leak === true) === s.flags.includes("leak");
      if (!(okStatus && okRead && okCode && okCash)) bad.push(`row ${s.i}: expected ${JSON.stringify(s.expect)} got ${r.status}/${r.reading} [${r.digits.join(" ")}] flags ${JSON.stringify(Object.entries(r.flags).filter(([, v]) => v).map(([k]) => k))}`);
    });
    check(bad.length === 0, `${c.name}: all 14 rows decoded exactly${bad.length ? "\n      " + bad.join("\n      ") : ""}`);
  }
}
await ev(`(() => { const ph = window.__lastPhoto; return ph.width })()`);

// ภาพตัวอย่างไว้ดู
await ev(`(async () => {
  __lab.seed(777);
  const pageObj = __built.pages[0], qr = TKTPaperSheet.qrDataUrl(pageObj.payload);
  const sheet = await __lab.sheetCanvas(pageObj, qr, 10);
  const g = sheet.getContext('2d'); ${JSON.stringify(spec)}.forEach(s => __lab.markRow(g, 10, s.i, { digits: s.digits, flags: s.flags }, {}));
  window.__photoA = __lab.photo(sheet, ${JSON.stringify({ W: 1920, H: 1080, corners: CASES[0].corners, shade: 0.2, noise: 8, blur: 0.6 })});
  window.__sheetMarked = sheet;
})()`);
const dump = async (expr, name) => { const d = await ev(expr); writeFileSync(join(out, name), Buffer.from(d.split(",")[1], "base64")); };
await dump(`__photoA.toDataURL('image/jpeg', 0.9)`, "photo-A.jpg");
await dump(`(() => { const c = document.createElement('canvas'); c.width = 1485; c.height = 1050; c.getContext('2d').drawImage(__sheetMarked, 0, 0, 1485, 1050); return c.toDataURL('image/png'); })()`, "sheet-marked.png");

// ----- การไม่เดา: ภาพที่ไม่ใช่ใบจด -----
const neg = await ev(`(() => {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d'); g.fillStyle = '#ddd'; g.fillRect(0, 0, 1280, 720);
  g.fillStyle = '#000'; for (let i = 0; i < 30; i++) g.fillRect(50 + (i * 37) % 1100, 40 + (i * 91) % 600, 20, 20);
  const r = TKTPaperReader.read(c); const d = TKTPaperReader.detect(c);
  const w = document.createElement('canvas'); w.width = 800; w.height = 600; w.getContext('2d').fillStyle = '#fff'; w.getContext('2d').fillRect(0, 0, 800, 600);
  const r2 = TKTPaperReader.read(w);
  return { r: r.ok, e: r.error, d: d.found, r2: r2.ok, e2: r2.error };
})()`);
check(!neg.r && neg.e === "no_markers" && !neg.d, `random squares are not mistaken for a sheet (${neg.e})`);
check(!neg.r2 && neg.e2 === "no_markers", "blank white image: no sheet found");

// ----- ใบที่มี QR เสีย (ปิดบัง QR) -----
const noqr = await ev(`(async () => {
  __lab.seed(5);
  const pageObj = __built.pages[0], qr = TKTPaperSheet.qrDataUrl(pageObj.payload);
  const sheet = await __lab.sheetCanvas(pageObj, qr, 10);
  const g = sheet.getContext('2d'); g.fillStyle = '#888'; g.fillRect(2440, 20, 360, 360);   // ปิด QR
  const ph = __lab.photo(sheet, ${JSON.stringify({ W: 1920, H: 1080, corners: CASES[0].corners, shade: 0.2, noise: 8, blur: 0.6 })});
  const r = TKTPaperReader.read(ph); return { ok: r.ok, e: r.error };
})()`);
check(!noqr.ok && noqr.e === "no_qr", `covered QR → error no_qr, nothing guessed (${noqr.e})`);


// ============================ ส่วนที่ 2: กล้อง → หน้าตรวจทาน → บันทึก ============================
const camStub = canvasExpr => ev('(() => { window.__camSrc = ' + canvasExpr + '; navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement("canvas"); c.width = __camSrc.width; c.height = __camSrc.height; const x = c.getContext("2d"); setInterval(() => x.drawImage(__camSrc, 0, 0), 60); window.__stream = c.captureStream(15); return window.__stream; }; })()');
await camStub("__photoA");
await ev("window.__alerts.length = 0");
await click("#btnPaperScan");
check(await waitFor("!!document.querySelector('.psc')", 3000), "scan overlay opens");
check(await waitFor("!!document.getElementById('pscReview')", 20000), "steady sheet in view is captured and read automatically");
check(await ev("!document.querySelector('.psc') && window.__stream.getTracks().every(t => t.readyState === 'ended')"), "camera closed by itself after reading");
await sleep(500);
const rowsInfo = () => ev("[...document.querySelectorAll('#pscReview .psr-row')].map(r => ({ cls: r.className.replace('psr-row ', ''), name: (r.querySelector('.psr-name')||{}).textContent, val: (r.querySelector('.psr-val')||{}).value ?? null, msgs: [...r.querySelectorAll('.psr-msg')].map(m => m.textContent) }))");
let ri = await rowsInfo();
check(ri.length === 14, "review lists 14 rows (" + ri.length + ")");
check(ri[0].cls === "is-ok" && ri[0].val === "" + (spec[0].reading), "row 1 ok, reading " + spec[0].reading + " → '" + ri[0].val + "'");
check(ri[1].cls === "is-block" && ri[1].msgs.some(m => m.includes("น้อยกว่าเลขครั้งก่อน")), "0000 below previous reading is blocked (not silently saved)");
check(ri[2].cls === "is-skip" && ri[4].cls === "is-skip" && ri[6].cls === "is-skip" && ri[12].cls === "is-skip", "no-access / void / unmarked / broken rows are skipped");
check(ri[8].cls === "is-block" && ri[8].val === "" && ri[8].msgs.some(m => m.includes("ขีดซ้ำ")), "double-marked digit: field left empty, user must decide");
check(ri[11].cls === "is-block" && ri[11].val === "", "forgotten digit: field left empty, blocked");
check(ri[3].msgs.length === 0 && ri[9].msgs.some(m => m.includes("ไม่มียอดค้างชำระ")), "cash mark without owed amount warns");
const summary = () => ev("document.querySelector('#pscReview .psr-sum').textContent");
let sm = await summary();
check(sm.includes("จะบันทึก 7") && sm.includes("ต้องแก้อีก 3"), "summary: 7 will be saved, 3 rows need fixing (" + sm + ")");
check(await ev("document.querySelector('#pscReview .psr-save').disabled === false"), "save button enabled");
await shot("paper-review.png");

// แก้แถวที่ติด: พิมพ์เลขเอง
const setVal = (i, v) => ev("(() => { const e = document.querySelectorAll('#pscReview .psr-row')[" + i + "].querySelector('.psr-val'); e.value = " + JSON.stringify(v) + "; e.dispatchEvent(new Event('input', { bubbles: true })); })()");
await setVal(8, "0618"); await setVal(11, "0359");
ri = await rowsInfo();
check(ri[8].cls === "is-warn" && ri[11].cls === "is-ok", "typed values clear the blocks (row 9 keeps the 'double mark' warning)");
await ev("(() => { const c = document.querySelectorAll('#pscReview .psr-row')[1].querySelector('input[data-k=include]'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); })()");
sm = await summary();
check(sm.includes("จะบันทึก 9") && !sm.includes("ต้องแก้"), "after fixes + excluding the bad row: 9 to save, nothing left to fix (" + sm + ")");
await setVal(0, "9");   // ลองพิมพ์เลขน้อยกว่าครั้งก่อนในแถวที่ถูกต้อง
check((await rowsInfo())[0].cls === "is-block", "editing a good row to a lower value blocks it");
await setVal(0, String(spec[0].reading));
check((await rowsInfo())[0].cls === "is-ok", "…and restoring it unblocks");

await click("#pscReview [data-act=save]"); await sleep(800);
const alertText = (await ev("window.__alerts.pop()")) || "";
check(alertText.includes("จดมิเตอร์ 9 รายการ") && alertText.includes("เงินสดรอการเงินยืนยัน 1"), "result message: 9 readings, 1 cash claim → " + alertText.split("\n")[0]);
check(alertText.includes("TS-0003") === false && alertText.includes("เข้าไม่ได้") && alertText.includes("ชำรุด"), "message lists the rows that were not read (no access / broken)");
check(!(await ev("!!document.getElementById('pscReview')")), "review closes after saving");

const rec = code => ev("TKTReadings.get(" + JSON.stringify(code) + ", " + JSON.stringify(PERIOD) + ")");
const s0 = spec[0], r0 = await rec(s0.code);
check(r0 && r0.reading === s0.reading && r0.prev === s0.prev && r0.usage === s0.reading - s0.prev && r0.source === "paper" && r0.total > 0, "row 1 saved: " + s0.prev + " → " + s0.reading + ", usage " + (r0 && r0.usage) + ", total ฿" + (r0 && r0.total) + ", source=paper");
check((await rec(spec[8].code)).reading === 618 && (await rec(spec[11].code)).reading === 359, "hand-fixed rows saved with the typed values");
check(!(await rec(spec[1].code)) && !(await rec(spec[2].code)) && !(await rec(spec[4].code)) && !(await rec(spec[6].code)) && !(await rec(spec[12].code)), "excluded / skipped rows were NOT saved");
const rv = await rec(spec[13].code);
check(rv && rv.reading === spec[13].reading, "leak-marked row is still read");
const claims = await ev("TKTClaims.list()");
check(claims.length === 1 && claims[0].memberCode === spec[3].code && claims[0].amount === 418 && claims[0].status === "pending" && claims[0].sheet === built.nos[0], "one pending cash claim ฿418 for " + spec[3].code + " (the row with an owed amount)");
await sleep(1500);
const srvReadings = (await (await J("/api/doc/readings", { cookie: staffCookie })).json()).data.records;
check(Object.keys(srvReadings).length === 9, "readings reached the server (" + Object.keys(srvReadings).length + ")");
const srvClaims = (await (await J("/api/doc/cash-claims", { cookie: staffCookie })).json()).data.claims;
check(Object.values(srvClaims).length === 1 && Object.values(srvClaims)[0].status === "pending", "claim reached the server as pending");

// ----- แผ่นที่ 2: แถวว่างสำรอง ต้องระบุรหัสสมาชิกเอง -----
const spare = await ev("(async () => {\n  __lab.seed(99);\n  const pg = __built.pages[1], qr = TKTPaperSheet.qrDataUrl(pg.payload);\n  const sheet = await __lab.sheetCanvas(pg, qr, 10); const g = sheet.getContext('2d');\n  __lab.markRow(g, 10, 6, { digits: [0, 5, 0, 0], flags: [] }, {});\n  __lab.markRow(g, 10, 0, { digits: [0, 9, 9, 9], flags: [] }, {});\n  window.__photoB = __lab.photo(sheet, { W: 1920, H: 1080, corners: [[372, 118], [1556, 96], [1590, 952], [318, 988]], shade: 0.2, noise: 8, blur: 0.6 });\n  return pg.rows[0].member.memberCode;\n})()");
await camStub("__photoB");
await click("#btnPaperScan");
check(await waitFor("!!document.getElementById('pscReview')", 20000), "page 2 read");
ri = await rowsInfo();
check(ri.length === 8 && /ว่างสำรอง/.test(ri[6].name), "page 2 has 8 rows; row 7 is a spare row");
check(ri[6].cls === "is-block" && ri[6].msgs.some(m => m.includes("ระบุรหัสสมาชิก")), "spare row with a mark asks for the member code");
check(ri[0].cls === "is-warn" && ri[0].msgs.some(m => m.includes("สูงผิดปกติ")), "page 2 row 1: a jump to 0999 is flagged as unusually high usage (" + ri[0].cls + ")");
await shot("paper-review-p2.png");
await ev("(() => { const e = document.querySelectorAll('#pscReview .psr-row')[6].querySelector('.psr-code'); e.value = 'ts-0020'; e.dispatchEvent(new Event('input', { bubbles: true })); })()");
ri = await rowsInfo();
check(ri[6].name.includes("TS-0020"), "typed code resolves to the member");
await ev("document.querySelector('#pscReview [data-act=cancel]').click()");
check(!(await ev("!!document.getElementById('pscReview')")), "cancel closes the review without saving");

// ----- ไม่มีแผ่นในภาพ: ข้อความแนะนำ ไม่ปิดกล้อง ไม่เดา -----
await camStub("(() => { const c = document.createElement('canvas'); c.width = 1280; c.height = 720; c.getContext('2d').fillStyle = '#999'; c.getContext('2d').fillRect(0, 0, 1280, 720); return c; })()");
await click("#btnPaperScan"); await sleep(2500);
check(await ev("!!document.querySelector('.psc')") && (await ev("document.querySelector('.psc .mcam-status').textContent")).includes("4 มุม"), "no sheet in view: camera stays open and asks for all 4 corners");
await ev("document.querySelector('.psc .mcam-shutter').click()"); await sleep(1500);
check((await ev("document.querySelector('.psc .mcam-status').textContent")).includes("4 มุม") && !(await ev("!!document.getElementById('pscReview')")), "manual shutter on an empty view: clear message, nothing opened");
await ev("document.querySelector('.psc .mcam-close').click()");
check(!(await ev("!!document.querySelector('.psc')")), "close button closes the scanner");

// ----- การเงินยืนยันเงินสด (หน้าจอของการเงิน) -----
await ev("TKTAuth.logout()"); await sleep(1500);
await go(BASE + "/login.html", 1200);
await type("#loginUser", "fin1"); await type("#loginPass", "New-pass-fin1"); await click("#loginBtn"); await sleep(2800);
await go(BASE + "/?app=staff", 3000);
await ev("window.__alerts = []; window.alert = m => { window.__alerts.push(String(m)); }; window.confirm = () => true;");
check(await ev("!document.getElementById('cashClaimsCard').hidden"), "finance sees the cash-claims card");
check(await waitFor("document.querySelectorAll('#cashClaimsList .cc-row').length === 1", 6000), "the pending claim is listed for finance (pulled from the server)");
check((await ev("document.getElementById('cashClaimsList').textContent")).includes("418"), "…with the amount ฿418");
await shot("paper-finance.png");
await click("#cashClaimsList [data-decide=confirmed]"); await sleep(2000);
const after = (await (await J("/api/doc/cash-claims", { cookie: finCookie })).json()).data.claims;
check(Object.values(after)[0].status === "confirmed" && Object.values(after)[0].decidedBy === "fin1", "server: claim confirmed by fin1");
check(await ev("document.querySelectorAll('#cashClaimsList .cc-row').length === 0"), "confirmed claim leaves the pending list");
// ยอดค้างชำระ: บิลเดือนก่อนที่ยังไม่เก็บ → ค้าง · มีเงินสดครอบคลุมแล้ว → ไม่ค้าง
const owed = await ev("(() => { TKTReadings.save({ memberCode: 'TS-0006', memberName: 'x', meterNo: 'm', period: '2026-10', prev: 100, reading: 130, usage: 30, total: 300, at: new Date().toISOString() }); const a = TKTClaims.owedFor('TS-0006', " + JSON.stringify(PERIOD) + "); TKTClaims.submit({ memberCode: 'TS-0006', memberName: 'x', period: " + JSON.stringify(PERIOD) + ", amount: 300, periods: a.periods, sheet: 't' }); const b = TKTClaims.owedFor('TS-0006', " + JSON.stringify(PERIOD) + "); return { a, b }; })()");
check(owed.a.amount === 300 && owed.a.months === 1 && owed.b.amount === 0, "owed amount: ฿300 before a cash claim, ฿0 after (" + owed.a.amount + " → " + owed.b.amount + ")");
// เจ้าหน้าที่ลองยืนยันเอง ผ่านหน้าเว็บ → เซิร์ฟเวอร์ปฏิเสธ (ทดสอบไปแล้วระดับ API)

// ----- พิมพ์จริง: A4 แนวนอน หน้าละ 1 แผ่น -----
await ev("TKTAuth.logout()"); await sleep(1200);
await go(BASE + "/login.html", 1200);
await type("#loginUser", "staff1"); await type("#loginPass", "New-pass-staff1"); await click("#loginBtn"); await sleep(2800);
await go(BASE + "/?app=staff", 3000);
await ev("window.alert = () => {}; window.confirm = () => true;");
await ev("document.getElementById('paperBlank').value = '2'");
check(await ev("document.querySelectorAll('#paperVillage option').length") === 5, "village list: all + 4 villages");
await click("#btnPaperPrint");
check(await waitFor("!!document.querySelector('.ps-page svg')", 10000), "print preview opens");
check(await ev("document.querySelectorAll('.ps-page').length") === 2, "2 pages for all 20 members + 2 spare rows");
await cdp("Emulation.setEmulatedMedia", { media: "print" });
console.log("   print layout:", JSON.stringify(await ev("(() => { const out = []; let e = document.querySelector('.ps-page'); while (e && e !== document.documentElement) { const c = getComputedStyle(e); out.push(e.className.slice(0, 20) + ' h=' + Math.round(e.getBoundingClientRect().height) + ' ov=' + c.overflow + ' pos=' + c.position + ' disp=' + c.display + ' hh=' + c.height); e = e.parentElement; } return out; })()")));
const pdf = await cdp("Page.printToPDF", { preferCSSPageSize: true, printBackground: true });
await cdp("Emulation.setEmulatedMedia", { media: "" });
const pbuf = Buffer.from(pdf.data, "base64"), ptxt = pbuf.toString("latin1");
const mb = ptxt.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
const pages = Math.max((ptxt.match(/\/Type\s*\/Page[^s]/g) || []).length, ...[...ptxt.matchAll(/\/Count\s+(\d+)/g)].map(m => +m[1]));
writeFileSync(join(out, "sheets.pdf"), pbuf);
check(pages === 2 && mb && +mb[1] > +mb[2] && Math.abs(+mb[1] - 841.9) < 3 && Math.abs(+mb[2] - 595.3) < 3, "PDF: 2 pages, A4 landscape (" + (mb && mb[1] + "x" + mb[2]) + ", " + pages + " pages)");
await shot("paper-print-preview.png");

check(pageErrors.length === 0, "no JavaScript errors (" + pageErrors.length + ")");
chrome.kill(); srv.kill();
console.log("\n" + passes + " passed, " + fails + " failed");
process.exit(fails ? 1 : 0);
