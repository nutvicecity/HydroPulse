#!/usr/bin/env node
/**
 * คัดลอกระบบล็อกอินกลาง TKT Login (repo nutvicecity/Log-in-by-Toe) มาไว้ที่ login/ ของ repo ประปา
 * เพื่อให้เครื่องเซิร์ฟเวอร์โรงนาตาลรันระบบล็อกอินกลางเอง (tools/login-run.cmd) และอัปเดตไปพร้อมการ deploy ระบบประปา
 * (ผู้ใช้สั่ง 2026-12-10 หลังลบเซิร์ฟเวอร์คลาวด์ที่เคยรันระบบล็อกอินกลาง)
 *
 *   node tools/sync-login.mjs [โฟลเดอร์ Log in by Toe]     (ค่าเริ่มต้น "../../Log in by Toe" ข้าง repo นี้)
 *
 * - คัดลอกเฉพาะไฟล์ที่ git ติดตามอยู่ (ไม่มี data/ ซึ่งเป็นบัญชีผู้ใช้จริง) ไม่เอา test/ tools/ CLAUDE.md
 * - ลบ login/ เดิมทิ้งก่อน (ไฟล์ที่ต้นทางลบไปแล้วจะไม่ค้าง)
 * - หยุดถ้าต้นทางมีไฟล์ที่ติดตามแต่ยังไม่ commit (สำเนาต้องตรงกับ commit ที่ระบุใน SOURCE.txt)
 * - เขียน login/SOURCE.txt บอกว่ามาจาก commit ไหน — ห้ามแก้ไฟล์ใน login/ ตรง ๆ แก้ที่ Log-in-by-Toe แล้วคัดลอกใหม่
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.resolve(process.argv[2] || path.join(ROOT, "..", "..", "Log in by Toe"));
const DEST = path.join(ROOT, "login");
const SKIP = /^(data|test|tools)\/|^(CLAUDE\.md|\.gitignore|config\/Caddyfile[^/]*)$/;

const git = (...args) => execFileSync("git", ["-C", SRC, ...args], { encoding: "utf8" });
try { await fs.access(path.join(SRC, "server.mjs")); git("rev-parse", "HEAD"); }
catch { console.error(`ไม่พบ repo Log-in-by-Toe ที่ ${SRC} (ต้องมี server.mjs และเป็น git repo) — ระบุโฟลเดอร์`); process.exit(1); }

const dirty = git("status", "--porcelain", "--untracked-files=no").trim();
if (dirty) { console.error("หยุด — ต้นทางมีไฟล์ที่แก้แล้วยังไม่ commit:\n" + dirty); process.exit(2); }

const files = git("ls-files", "-z").split("\0").filter(f => f && !SKIP.test(f));
if (files.some(f => f.startsWith("data/"))) { console.error("หยุด — พบไฟล์ใน data/ (ข้อมูลบัญชีผู้ใช้)"); process.exit(2); }

await fs.rm(DEST, { recursive: true, force: true });
for (const f of files) {
  await fs.mkdir(path.dirname(path.join(DEST, f)), { recursive: true });
  await fs.copyFile(path.join(SRC, f), path.join(DEST, f));
}
const commit = git("log", "-1", "--format=%h %cs %s").trim();
await fs.writeFile(path.join(DEST, "SOURCE.txt"),
  `คัดลอกจาก repo nutvicecity/Log-in-by-Toe ด้วย tools/sync-login.mjs — ห้ามแก้ไฟล์ในโฟลเดอร์นี้ตรง ๆ (แก้ที่ Log-in-by-Toe แล้วคัดลอกใหม่)\n` +
  `รันบนเครื่องเซิร์ฟเวอร์ด้วย tools/login-run.cmd (ข้อมูลบัญชีอยู่นอก repo ที่ <root>\\login-data)\ncommit: ${commit}\n`);
console.log(`คัดลอก ${files.length} ไฟล์ → login/  (Log-in-by-Toe ${commit})`);
