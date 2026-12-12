// ตั้ง versionCode/versionName ของโปรเจกต์ Android (android-<app>/app/build.gradle) จาก app-release.json
// ใช้หลัง `cap sync` ก่อน `gradlew assembleDebug`:   node tools/set-android-version.mjs staff|user
// เลขเวอร์ชันมีที่เดียว (app-release.json) → ฝังในหน้าแอป (meta tkt-app-build โดย build-app.mjs) และใน APK ให้ตรงกันเสมอ
// แอปเทียบ versionCode ของตัวเองกับทะเบียนเวอร์ชันบนเซิร์ฟเวอร์เพื่อแจ้งอัปเดต — ต้อง "เพิ่ม" versionCode ทุกครั้งที่ปล่อยรุ่นใหม่
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const key = process.argv[2];
const rel = JSON.parse(await fs.readFile(path.join(ROOT, "app-release.json"), "utf8"))[key];
if (!rel || !Number.isInteger(rel.versionCode) || !/^[0-9A-Za-z.+_-]{1,30}$/.test(rel.versionName || "")) {
  console.error(`ไม่พบรุ่นของแอป "${key}" ใน app-release.json (ใช้: node tools/set-android-version.mjs staff|user)`);
  process.exit(1);
}
const gradle = path.join(ROOT, `android-${key}`, "app", "build.gradle");
let g;
try { g = await fs.readFile(gradle, "utf8"); } catch (e) { console.error(`ไม่พบ ${gradle} — ต้อง cap add android ก่อน`); process.exit(1); }
const out = g.replace(/versionCode\s+\d+/, `versionCode ${rel.versionCode}`).replace(/versionName\s+"[^"]*"/, `versionName "${rel.versionName}"`);
if (!/versionCode\s+\d+/.test(out) || !out.includes(`versionName "${rel.versionName}"`)) { console.error("แก้ build.gradle ไม่สำเร็จ (รูปแบบไฟล์ไม่ตรงที่คาด)"); process.exit(1); }
await fs.writeFile(gradle, out, "utf8");
console.log(`android-${key}: versionCode ${rel.versionCode}, versionName ${rel.versionName}`);
