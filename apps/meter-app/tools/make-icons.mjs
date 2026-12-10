// ไอคอนแอป + หน้าจอเปิดแอป จาก web/meter/icon.svg (วาดด้วย Chromium ของ Playwright)
import { createRequire } from "node:module";
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const APP = new URL("..", import.meta.url).pathname, RES = path.join(APP, "android/app/src/main/res");
const svg = "data:image/svg+xml;base64," + readFileSync(path.join(APP, "../../web/meter/icon.svg")).toString("base64");
const D = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const b = await chromium.launch(); const pg = await b.newPage();
async function shot(file, w, h, body) {
  await pg.setViewportSize({ width: w, height: h });
  await pg.setContent(`<html><body style="margin:0;background:transparent">${body}</body></html>`);
  await pg.waitForFunction(() => [...document.images].every(i => i.complete));
  await pg.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
}
for (const [d, k] of Object.entries(D)) {
  const L = Math.round(48 * k), F = Math.round(108 * k), dir = path.join(RES, "mipmap-" + d);
  await shot(dir + "/ic_launcher.png", L, L, `<img src="${svg}" style="width:${L}px;height:${L}px;border-radius:${L * .22}px">`);
  await shot(dir + "/ic_launcher_round.png", L, L, `<img src="${svg}" style="width:${L}px;height:${L}px;border-radius:50%">`);
  await shot(dir + "/ic_launcher_foreground.png", F, F, `<div style="width:${F}px;height:${F}px;display:grid;place-items:center"><img src="${svg}" style="width:${F * .62}px;height:${F * .62}px;border-radius:${F * .14}px"></div>`);
}
writeFileSync(path.join(RES, "values/ic_launcher_background.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0B5CAD</color>\n</resources>\n`);
for (const d of readdirSync(RES).filter(x => x.startsWith("drawable"))) {
  const f = path.join(RES, d, "splash.png"); if (!existsSync(f)) continue;
  const buf = readFileSync(f), w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), s = Math.min(w, h) * 0.3;
  await shot(f, w, h, `<div style="width:${w}px;height:${h}px;background:#F5F3EE;display:grid;place-items:center"><img src="${svg}" style="width:${s}px;height:${s}px;border-radius:${s * .22}px"></div>`);
}
await b.close(); console.log("icons OK");
