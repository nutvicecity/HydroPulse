#!/usr/bin/env node
/**
 * สร้างบัญชีผู้ดูแลคนแรกของ TKT Login สำหรับเครื่องเซิร์ฟเวอร์ที่ไปเปิด http://localhost:8790 เองไม่ได้
 * → login-seed/users.json (มีแค่ hash ของรหัสผ่าน scrypt + บังคับเปลี่ยนรหัสตอนเข้าใช้ครั้งแรก)
 * เซิร์ฟเวอร์ใช้ไฟล์นี้ครั้งเดียว เมื่อ <root>\login-data\users.json ยังไม่มี (tools/embedded-login.mjs)
 * ใช้เสร็จแล้วลบ login-seed/ ออกจาก repo ใน deploy ถัดไป
 *
 *   node tools/make-login-seed.mjs            (พิมพ์ชื่อผู้ใช้/รหัสผ่านเองในเทอร์มินัล รหัสผ่านไม่แสดงบนจอ)
 */
import crypto from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };   // ต้องตรงกับ login/src/auth.mjs

const ask = q => new Promise(r => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, a => { rl.close(); r(a.trim()); }); });
const askHidden = q => new Promise((resolve, reject) => {
  if (!process.stdin.isTTY) return reject(new Error("ต้องรันในเทอร์มินัล (พิมพ์รหัสผ่านเอง)"));
  process.stdout.write(q);
  let s = "";
  process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding("utf8");
  const on = ch => {
    if (ch === "\r" || ch === "\n") { process.stdin.setRawMode(false); process.stdin.pause(); process.stdin.off("data", on); process.stdout.write("\n"); resolve(s); }
    else if (ch === "\u0003") { process.stdout.write("\n"); process.exit(1); }
    else if (ch === "\b" || ch === "\u007f") s = s.slice(0, -1);
    else s += ch;
  };
  process.stdin.on("data", on);
});

const username = (await ask("ชื่อผู้ใช้ผู้ดูแล [nutvicecity]: ")).toLowerCase() || "nutvicecity";
if (!/^[a-z0-9._-]{3,32}$/.test(username)) { console.error("ชื่อผู้ใช้ใช้ได้เฉพาะ a-z 0-9 . _ - ยาว 3-32"); process.exit(1); }
const displayName = (await ask("ชื่อที่แสดง [" + username + "]: ")) || username;
const pw = await askHidden("รหัสผ่านชั่วคราว (อย่างน้อย 12 ตัว ใช้ครั้งเดียวแล้วระบบให้เปลี่ยน): ");
if (pw.length < 12 || pw.length > 128 || pw.toLowerCase() === username) { console.error("รหัสผ่านต้องยาว 12-128 ตัว และไม่เหมือนชื่อผู้ใช้"); process.exit(1); }
if ((await askHidden("พิมพ์รหัสผ่านอีกครั้ง: ")) !== pw) { console.error("รหัสผ่านสองครั้งไม่ตรงกัน"); process.exit(1); }

const salt = crypto.randomBytes(16);
const key = await scrypt(pw, salt, 32, SCRYPT);
const now = new Date().toISOString();
const doc = { updatedAt: now, users: [{
  id: crypto.randomUUID(), username, displayName: displayName.slice(0, 80), role: "admin", systems: [], active: true, mustChange: true,
  passwordHash: ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64"), key.toString("base64")].join("$"), createdAt: now
}] };
mkdirSync(path.join(ROOT, "login-seed"), { recursive: true });
writeFileSync(path.join(ROOT, "login-seed", "users.json"), JSON.stringify(doc, null, 2) + "\n");
console.log(`เขียน login-seed/users.json แล้ว (ผู้ดูแล ${username} · ต้องเปลี่ยนรหัสตอนเข้าใช้ครั้งแรก)`);
