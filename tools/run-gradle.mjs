// เรียก Gradle ของโปรเจกต์ Android ให้ได้ทุกเชลล์ (cmd / PowerShell / Git Bash / Linux) — แทน "cd android-<app> && gradlew ..." ที่พังในบางเครื่อง
// (Windows ที่ตั้ง NoDefaultCurrentDirectoryInExePath ไม่ค้นหา gradlew ในโฟลเดอร์ปัจจุบัน จึงต้องเรียกด้วยพาธเต็ม)
// ใช้:  node tools/run-gradle.mjs staff|user assembleDebug      (ต้องตั้ง JAVA_HOME เป็น JDK 21)
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [key, ...args] = process.argv.slice(2);
if (!["staff", "user"].includes(key) || !args.length || args.some(a => !/^[\w:.=-]+$/.test(a))) { console.error("ใช้: node tools/run-gradle.mjs staff|user <งาน Gradle เช่น assembleDebug>"); process.exit(2); }
const dir = path.join(ROOT, `android-${key}`);
const child = process.platform === "win32"
  ? spawn("cmd.exe", ["/d", "/s", "/c", `""${path.join(dir, "gradlew.bat")}" ${args.join(" ")}"`], { cwd: dir, stdio: "inherit", windowsVerbatimArguments: true })
  : spawn(path.join(dir, "gradlew"), args, { cwd: dir, stdio: "inherit" });
child.on("error", e => { console.error("เรียก Gradle ไม่ได้:", e.message); process.exit(1); });
child.on("exit", code => process.exit(code ?? 1));
