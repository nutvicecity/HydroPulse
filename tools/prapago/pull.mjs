// ดึงข้อมูลจาก PrapaGo ที่ผู้ใช้ล็อกอินไว้ในหน้าต่าง Chrome (พอร์ต 9222) — อ่านอย่างเดียว (GET รายชื่อ + POST ค้นรายการจดมิเตอร์) ไม่เรียกคำสั่งแก้/ลบใด ๆ
// เขียนผลลงโฟลเดอร์ชั่วคราวเท่านั้น (ไม่ใส่เลขบัตรประชาชน/เบอร์โทร)   usage: node prapago-pull.mjs <outdir> [period-name]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
const [out, ...periodNames0] = process.argv.slice(2);
const periodNames = periodNames0.length ? periodNames0 : ["ตุลาคม 2569", "ก.ย. 69", "สค 2569", "ก.ค2569"];
const list = await (await fetch("http://127.0.0.1:9222/json")).json();
const t = list.find(x => x.type === "page" && x.url.includes("app.prapago.net"));
if (!t) { console.log("ไม่พบแท็บ PrapaGo"); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const p = {};
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && p[m.id]) p[m.id](m.result ?? m); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; p[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
import { readFileSync } from "node:fs";
const expr = readFileSync(new URL("./pull-page.js", import.meta.url), "utf8").replace("__PERIODS__", JSON.stringify(periodNames));
const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
const v = r.result?.value;
if (!v || v.error) { console.log("ผิดพลาด:", JSON.stringify(v || r.exceptionDetails?.exception?.description)); process.exit(1); }
writeFileSync(join(out, "members.csv"), v.csv, "utf8");
writeFileSync(join(out, "readings.json"), JSON.stringify({ last: v.last }), "utf8");
writeFileSync(join(out, "geo.json"), JSON.stringify(v.geo), "utf8");
console.log(JSON.stringify({ members: v.nMembers, cover: v.cover, membersWithLastReading: Object.keys(v.last).length, geo: v.geo.length }, null, 1));
ws.close(); process.exit(0);
