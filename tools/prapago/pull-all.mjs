// ดึงทะเบียน + ใบแจ้งหนี้ค้าง + ใบเสร็จ ทุกรอบ จาก PrapaGo ที่ผู้ใช้ล็อกอินไว้ในหน้าต่าง Chrome (พอร์ต 9222) — อ่านอย่างเดียว
//   node tools/prapago/pull-all.mjs <ไฟล์ผลลัพธ์.json ในโฟลเดอร์ชั่วคราว>
// ผลลัพธ์มีชื่อ-ที่อยู่ ใช้กับ tools/import-prapago-sync.mjs แล้วลบทิ้ง
import { readFileSync, writeFileSync } from "node:fs";

const out = process.argv[2];
if (!out) { console.error("ใช้งาน: node tools/prapago/pull-all.mjs <ไฟล์ผลลัพธ์.json>"); process.exit(1); }
const list = await (await fetch("http://127.0.0.1:9222/json")).json();
const tab = list.find(x => x.type === "page" && x.url.includes("app.prapago.net"));
if (!tab) { console.error("ไม่พบแท็บ PrapaGo (เปิด Chrome พอร์ต 9222 แล้วล็อกอินก่อน)"); process.exit(1); }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
const reply = await new Promise(resolve => {
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id === 1) resolve(m); };
  const expression = readFileSync(new URL("./pull-all-page.js", import.meta.url), "utf8");
  ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } }));
});
const v = reply.result && reply.result.result && reply.result.result.value;
if (!v) { console.error("ดึงไม่สำเร็จ:", reply.result?.exceptionDetails?.exception?.description || "ไม่มีผลลัพธ์"); process.exit(1); }
writeFileSync(out, JSON.stringify(v), "utf8");
console.log(`ผู้ใช้น้ำ ${v.members.length} · รอบ ${v.periods.length} · ใบค้างชำระ ${v.invoices.length} · ใบชำระแล้ว ${v.receipts.length}`);
ws.close();
process.exit(0);
