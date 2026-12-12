// วาดไอคอนแอป + หน้าจอเปิดแอป (จรวดบนพื้นน้ำเงิน) ลงโฟลเดอร์ android/ ที่ npx cap add android สร้างไว้
import { createRequire } from "node:module";
import { readdirSync, existsSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const RES = new URL("../android/app/src/main/res/", import.meta.url).pathname;
const ROCKET = `<g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></g>`;
const GRAD = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#36c2ff"/><stop offset="1" stop-color="#4f6bff"/></linearGradient><radialGradient id="n" cx=".5" cy="0" r="1.1"><stop offset="0" stop-color="#1d3a7a"/><stop offset=".45" stop-color="#13254f"/><stop offset="1" stop-color="#0b1530"/></radialGradient></defs>`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${GRAD}${body}</svg>`;
const rocketAt = (cx, cy, size) => `<g transform="translate(${cx - size / 2} ${cy - size / 2}) scale(${size / 24})">${ROCKET}</g>`;
const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const browser = await chromium.launch(); const page = await browser.newPage();
async function png(file, w, h, body, transparent) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(w, h, body)}</body></html>`);
  await page.screenshot({ path: file, omitBackground: !!transparent, clip: { x: 0, y: 0, width: w, height: h } });
}
for (const [d, k] of Object.entries(DENS)) {
  const dir = RES + "mipmap-" + d; const L = Math.round(48 * k), F = Math.round(108 * k);
  await png(dir + "/ic_launcher.png", L, L, `<rect width="${L}" height="${L}" rx="${L * 0.22}" fill="url(#g)"/>${rocketAt(L / 2, L / 2, L * 0.55)}`, true);
  await png(dir + "/ic_launcher_round.png", L, L, `<circle cx="${L / 2}" cy="${L / 2}" r="${L / 2}" fill="url(#g)"/>${rocketAt(L / 2, L / 2, L * 0.52)}`, true);
  await png(dir + "/ic_launcher_foreground.png", F, F, rocketAt(F / 2, F / 2, F * 0.4), true);
}
writeFileSync(RES + "values/ic_launcher_background.xml", `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#3A8DFF</color>\n</resources>\n`);
// หน้าจอเปิดแอป: แทน splash.png ทุกขนาดด้วยพื้นกรมท่า + โลโก้
for (const d of readdirSync(RES).filter(x => x.startsWith("drawable"))) {
  const f = path.join(RES, d, "splash.png"); if (!existsSync(f)) continue;
  const [w, h] = execFileSync("python3", ["-c", `import struct;b=open("${f}","rb").read(24);print(*struct.unpack(">II",b[16:24]))`]).toString().trim().split(" ").map(Number);
  const s = Math.min(w, h) * 0.28;
  await png(f, w, h, `<rect width="${w}" height="${h}" fill="url(#n)"/><rect x="${w / 2 - s / 2}" y="${h / 2 - s / 2}" width="${s}" height="${s}" rx="${s * 0.24}" fill="url(#g)"/>${rocketAt(w / 2, h / 2, s * 0.55)}`);
}
await browser.close(); console.log("icons OK");
