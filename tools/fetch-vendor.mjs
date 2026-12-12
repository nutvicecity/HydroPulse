/**
 * ดาวน์โหลดไลบรารีจาก CDN มาเก็บไว้ใน web/vendor/ เพื่อให้แอป (รวม APK) ทำงานได้แบบ offline
 * ใช้ Node อย่างเดียว (ต้องมี global fetch — Node 18+)
 *
 * วิธีใช้:  node tools/fetch-vendor.mjs
 * ผลลัพธ์:
 *   web/vendor/leaflet/{leaflet.css,leaflet.js,images/*}
 *   web/vendor/chartjs/chart.umd.js
 *   web/vendor/qrcodejs/qrcode.min.js
 *   web/vendor/fontawesome/{css/all.min.css,webfonts/*}
 *   web/vendor/fonts/{fonts.css,*.woff2}   (Google Fonts แบบ self-host)
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const VENDOR = path.join(ROOT, "web", "vendor");

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

async function ensureDir(p) { await fs.mkdir(p, { recursive: true }); }

async function download(url, dest, { text = false } = {}) {
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept": "*/*" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  await ensureDir(path.dirname(dest));
  if (text) {
    const body = await res.text();
    await fs.writeFile(dest, body, "utf8");
    return body;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(dest, buf);
  return buf;
}

const LEAF = "https://unpkg.com/leaflet@1.9.4/dist";
const CHART = "https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.js";
const QRCODE = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
const FA_CSS = "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css";
const FA_WEB = "https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts";
const GOOGLE_FONTS = "https://fonts.googleapis.com/css2?family=Kanit:wght@300;400;600;700&family=Prompt:wght@300;400;500;600;700;800&family=Sarabun:wght@400;600;700&display=swap";

const manifest = [
  [`${LEAF}/leaflet.css`, "web/vendor/leaflet/leaflet.css"],
  [`${LEAF}/leaflet.js`, "web/vendor/leaflet/leaflet.js"],
  [`${LEAF}/images/layers.png`, "web/vendor/leaflet/images/layers.png"],
  [`${LEAF}/images/layers-2x.png`, "web/vendor/leaflet/images/layers-2x.png"],
  [`${LEAF}/images/marker-icon.png`, "web/vendor/leaflet/images/marker-icon.png"],
  [`${LEAF}/images/marker-icon-2x.png`, "web/vendor/leaflet/images/marker-icon-2x.png"],
  [`${LEAF}/images/marker-shadow.png`, "web/vendor/leaflet/images/marker-shadow.png"],
  [CHART, "web/vendor/chartjs/chart.umd.js"],
  [QRCODE, "web/vendor/qrcodejs/qrcode.min.js"],
  [`${FA_WEB}/fa-solid-900.woff2`, "web/vendor/fontawesome/webfonts/fa-solid-900.woff2"],
  [`${FA_WEB}/fa-solid-900.ttf`, "web/vendor/fontawesome/webfonts/fa-solid-900.ttf"],
  [`${FA_WEB}/fa-regular-400.woff2`, "web/vendor/fontawesome/webfonts/fa-regular-400.woff2"],
  [`${FA_WEB}/fa-regular-400.ttf`, "web/vendor/fontawesome/webfonts/fa-regular-400.ttf"],
  [`${FA_WEB}/fa-brands-400.woff2`, "web/vendor/fontawesome/webfonts/fa-brands-400.woff2"],
  [`${FA_WEB}/fa-brands-400.ttf`, "web/vendor/fontawesome/webfonts/fa-brands-400.ttf"],
  [`${FA_WEB}/fa-v4compatibility.woff2`, "web/vendor/fontawesome/webfonts/fa-v4compatibility.woff2"],
  [`${FA_WEB}/fa-v4compatibility.ttf`, "web/vendor/fontawesome/webfonts/fa-v4compatibility.ttf"]
];

async function main() {
  let ok = 0, fail = 0;
  for (const [url, rel] of manifest) {
    try {
      await download(url, path.join(ROOT, rel));
      ok++; console.log("ok   ", rel);
    } catch (e) {
      fail++; console.error("FAIL ", rel, "-", e.message);
    }
  }

  // FontAwesome CSS (วางไว้ที่ css/all.min.css เพื่อให้ ../webfonts ชี้ถูก)
  try {
    await download(FA_CSS, path.join(ROOT, "web/vendor/fontawesome/css/all.min.css"));
    ok++; console.log("ok    web/vendor/fontawesome/css/all.min.css");
  } catch (e) { fail++; console.error("FAIL  fontawesome css -", e.message); }

  // Google Fonts: ดึง CSS แล้ว rewrite url() ไปไฟล์ local
  try {
    const fontsDir = path.join(ROOT, "web/vendor/fonts");
    await ensureDir(fontsDir);
    let css = await download(GOOGLE_FONTS, path.join(fontsDir, "fonts.css"), { text: true });
    const urls = [...new Set([...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(m => m[1]))];
    const mapping = new Map();
    for (const u of urls) {
      const name = decodeURIComponent(u.split("/").pop().split("?")[0]);
      try {
        await download(u, path.join(fontsDir, name));
        mapping.set(u, name);
        ok++;
      } catch (e) { fail++; console.error("FAIL  font", name, "-", e.message); }
    }
    for (const [u, name] of mapping) css = css.split(u).join(name);
    await fs.writeFile(path.join(fontsDir, "fonts.css"), css, "utf8");
    console.log(`ok    web/vendor/fonts/fonts.css (+${mapping.size} ไฟล์ฟอนต์)`);
  } catch (e) { fail++; console.error("FAIL  google fonts -", e.message); }

  console.log(`\nเสร็จ: สำเร็จ ${ok}, ล้มเหลว ${fail}`);
  if (fail > 0) process.exitCode = 1;
}

main().catch(e => { console.error(e); process.exit(1); });
