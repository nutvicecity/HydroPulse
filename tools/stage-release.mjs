// เตรียม APK เข้า release/ เพื่อให้ "Deploy" ส่งไปกับโค้ด — เครื่องเซิร์ฟเวอร์ลงทะเบียนรุ่นใหม่ให้เอง (tools/appstore.mjs autoPublish)
//   node tools/stage-release.mjs meter "มีอะไรใหม่ สั้น ๆ"        (staff / user ใช้ได้เช่นกัน)
// อ่านเลขรุ่นจาก output-metadata.json ที่ Gradle เขียน (เลขจริงที่อยู่ใน APK) และต้องตรงกับ app-release.json
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const [app, ...rest] = process.argv.slice(2), notes = rest.join(" ").trim().slice(0, 500);
const rel = JSON.parse(readFileSync(path.join(ROOT, "app-release.json"), "utf8"))[app];
if (!rel) { console.error("ใช้: node tools/stage-release.mjs <meter|staff|user> [ข้อความ]"); process.exit(2); }
const dir = app === "meter" ? path.join(ROOT, "apps/meter-app/android/app/build/outputs/apk/debug") : path.join(ROOT, `android-${app}/app/build/outputs/apk/debug`);
const el = JSON.parse(readFileSync(path.join(dir, "output-metadata.json"), "utf8")).elements[0];
if (el.versionCode !== rel.versionCode || el.versionName !== rel.versionName) { console.error(`APK เป็นรุ่น ${el.versionName} (${el.versionCode}) แต่ app-release.json เป็น ${rel.versionName} (${rel.versionCode}) — build ใหม่ก่อน`); process.exit(1); }
const out = path.join(ROOT, "release"); mkdirSync(out, { recursive: true });
const dest = path.join(out, rel.releaseId + ".apk"); copyFileSync(path.join(dir, el.outputFile), dest);
const buf = readFileSync(dest);
writeFileSync(dest + ".json", JSON.stringify({ name: rel.name, versionName: rel.versionName, versionCode: rel.versionCode, minVersionCode: rel.minVersionCode || 1, sha256: createHash("sha256").update(buf).digest("hex"), size: buf.length, notes }, null, 2) + "\n");
console.log(`staged release/${rel.releaseId}.apk  ${rel.versionName} (${rel.versionCode})  ${(buf.length / 1048576).toFixed(1)} MB`);
