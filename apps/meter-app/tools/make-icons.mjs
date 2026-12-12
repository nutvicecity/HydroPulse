// ไอคอนแอป + หน้าจอเปิดแอป จาก web/meter/icon-512.png (วาดด้วย Chrome ที่ติดตั้งในเครื่อง ผ่าน DevTools — ไม่ต้องลงแพ็กเกจ)
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const APP = fileURLToPath(new URL("..", import.meta.url)), RES = path.join(APP, "android/app/src/main/res");
const png = "data:image/png;base64," + readFileSync(path.join(APP, "../../web/meter/icon-512.png")).toString("base64");
const CHROME = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(p => p && existsSync(p));
if (!CHROME) throw new Error("ไม่พบ Chrome/Edge (ตั้งตัวแปร CHROME ได้)");
const BG = "#EEF0F3"; // สีพื้นของภาพไอคอน ใช้เป็นพื้นของ adaptive icon
const D = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const prof = mkdtempSync(path.join(os.tmpdir(), "tkt-icons-")), port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--no-first-run", "--disable-gpu", "about:blank"], { stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let tabs; for (let i = 0; i < 40 && !tabs; i++) { await sleep(300); try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch {} }
const ws = new WebSocket(tabs.find(t => t.type === "page").webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let n = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise(r => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
await send("Page.enable");
async function shot(file, w, h, body) {
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  await send("Runtime.evaluate", { expression: `document.open();document.write(${JSON.stringify(`<html><body style="margin:0;background:transparent">${body}</body></html>`)});document.close();` });
  await send("Runtime.evaluate", { awaitPromise: true, expression: `Promise.all([...document.images].map(i=>i.decode()))` });
  const r = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: h, scale: 1 }, captureBeyondViewport: false });
  writeFileSync(file, Buffer.from(r.result.data, "base64"));
}
// ไอคอนของเว็บ/PWA 192
await shot(path.join(APP, "../../web/meter/icon-192.png"), 192, 192, `<img src="${png}" style="width:192px;height:192px">`);
for (const [d, k] of Object.entries(D)) {
  const L = Math.round(48 * k), F = Math.round(108 * k), dir = path.join(RES, "mipmap-" + d);
  await shot(dir + "/ic_launcher.png", L, L, `<img src="${png}" style="width:${L}px;height:${L}px;border-radius:${L * .22}px">`);
  await shot(dir + "/ic_launcher_round.png", L, L, `<img src="${png}" style="width:${L}px;height:${L}px;border-radius:50%">`);
  await shot(dir + "/ic_launcher_foreground.png", F, F, `<div style="width:${F}px;height:${F}px;display:grid;place-items:center"><img src="${png}" style="width:${F * .66}px;height:${F * .66}px"></div>`);
}
writeFileSync(path.join(RES, "values/ic_launcher_background.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BG}</color>\n</resources>\n`);
for (const d of readdirSync(RES).filter(x => x.startsWith("drawable"))) {
  const f = path.join(RES, d, "splash.png"); if (!existsSync(f)) continue;
  const buf = readFileSync(f), w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), s = Math.min(w, h) * 0.3;
  await shot(f, w, h, `<div style="width:${w}px;height:${h}px;background:#F5F3EE;display:grid;place-items:center"><img src="${png}" style="width:${s}px;height:${s}px;border-radius:${s * .22}px"></div>`);
}
ws.close(); proc.kill(); try { rmSync(prof, { recursive: true, force: true }); } catch {}
console.log("icons OK"); process.exit(0);
