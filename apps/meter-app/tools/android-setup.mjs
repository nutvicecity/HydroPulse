// หลัง cap add/sync: สิทธิ์ GPS/กล้อง, เลขรุ่นแอป, ไอคอน (ทำซ้ำได้ ไม่ซ้อนค่าเดิม)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
const APP = new URL("..", import.meta.url).pathname, AND = path.join(APP, "android/app");
const cfg = JSON.parse(readFileSync(path.join(APP, "../../app-release.json"), "utf8")).meter;
const mf = path.join(AND, "src/main/AndroidManifest.xml");
let m = readFileSync(mf, "utf8");
// CAMERA = สแกน QR รับชำระ (ใบแจ้งค่าน้ำ)
for (const p of ["android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION", "android.permission.CAMERA"])
  if (!m.includes(p)) m = m.replace("</manifest>", `    <uses-permission android:name="${p}" />\n</manifest>`);
writeFileSync(mf, m);
const gf = path.join(AND, "build.gradle");
let g = readFileSync(gf, "utf8").replace(/versionCode \d+/, `versionCode ${cfg.versionCode}`).replace(/versionName "[^"]*"/, `versionName "${cfg.versionName}"`);
writeFileSync(gf, g);
if (existsSync(path.join(APP, "tools/make-icons.mjs"))) execFileSync(process.execPath, [path.join(APP, "tools/make-icons.mjs")], { stdio: "inherit" });
console.log("android setup OK: v" + cfg.versionName + " (" + cfg.versionCode + "), GPS permission");
