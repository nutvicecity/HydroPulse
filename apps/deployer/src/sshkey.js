// กุญแจ OpenSSH (openssh-key-v1, ed25519, มีรหัสผ่าน) → เซ็นแบบ SSHSIG ที่ git verify-tag ตรวจได้
// ทำงานได้ทั้งในเบราว์เซอร์/WebView และ Node (ใช้ WebCrypto + tweetnacl + bcrypt-pbkdf)
import nacl from "tweetnacl";
import bcrypt from "bcrypt-pbkdf";

const subtle = globalThis.crypto.subtle;
const te = new TextEncoder();

export class BadPassphrase extends Error { constructor() { super("bad passphrase"); this.code = "BAD_PASS"; } }

export function b64decode(s) { const bin = atob(s.replace(/\s+/g, "")); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
export function b64encode(u) { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
const concat = (...parts) => { const n = parts.reduce((a, p) => a + p.length, 0); const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const u32 = n => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const sshString = b => { const x = typeof b === "string" ? te.encode(b) : b; return concat(u32(x.length), x); };
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

class Reader {
  constructor(u) { this.u = u; this.o = 0; }
  bytes(n) { if (this.o + n > this.u.length) throw new Error("กุญแจเสียหาย (ข้อมูลสั้นเกินไป)"); const r = this.u.subarray(this.o, this.o + n); this.o += n; return r; }
  uint32() { const b = this.bytes(4); return ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0; }
  string() { return this.bytes(this.uint32()); }
  text() { return new TextDecoder().decode(this.string()); }
}

// อ่านโครงกุญแจ (ยังไม่ถอดรหัส)
export function parsePrivateKey(pem) {
  const m = /-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]+?)-----END OPENSSH PRIVATE KEY-----/.exec(pem.replace(/\r/g, ""));
  if (!m) throw new Error("ไฟล์กุญแจไม่ใช่รูปแบบ OpenSSH");
  const u = b64decode(m[1]);
  const magic = te.encode("openssh-key-v1\0");
  if (!eq(u.subarray(0, magic.length), magic)) throw new Error("ไฟล์กุญแจไม่ใช่ openssh-key-v1");
  const r = new Reader(u); r.o = magic.length;
  const cipher = r.text(), kdf = r.text(), kdfOpts = r.string();
  if (r.uint32() !== 1) throw new Error("ไฟล์กุญแจต้องมีกุญแจเดียว");
  const pubBlob = r.string();
  const enc = r.string();
  const tag = cipher === "aes256-gcm@openssh.com" ? r.bytes(16) : null;
  let salt = null, rounds = 0;
  if (kdf === "bcrypt") { const k = new Reader(kdfOpts); salt = k.string(); rounds = k.uint32(); }
  return { cipher, kdf, salt, rounds, pubBlob, enc, tag, encrypted: cipher !== "none" };
}

// ปลดล็อกด้วยรหัสผ่าน → { publicKey(32), secretKey(64), comment } · รหัสผิด = BadPassphrase
export async function unlock(parsed, passphrase) {
  let plain = parsed.enc;
  if (parsed.encrypted) {
    if (parsed.kdf !== "bcrypt") throw new Error("ไม่รองรับ kdf " + parsed.kdf);
    const gcm = parsed.cipher === "aes256-gcm@openssh.com";
    if (!gcm && parsed.cipher !== "aes256-ctr") throw new Error("ไม่รองรับการเข้ารหัสกุญแจแบบ " + parsed.cipher);
    const pass = te.encode(passphrase);
    const dk = new Uint8Array(32 + (gcm ? 12 : 16));
    bcrypt.pbkdf(pass, pass.length, parsed.salt, parsed.salt.length, dk, dk.length, parsed.rounds);
    const key = await subtle.importKey("raw", dk.subarray(0, 32), gcm ? "AES-GCM" : "AES-CTR", false, ["decrypt"]);
    try {
      plain = new Uint8Array(gcm
        ? await subtle.decrypt({ name: "AES-GCM", iv: dk.subarray(32) }, key, concat(parsed.enc, parsed.tag))
        : await subtle.decrypt({ name: "AES-CTR", counter: dk.subarray(32), length: 128 }, key, parsed.enc));
    } catch (e) { throw new BadPassphrase(); }
    dk.fill(0); pass.fill(0);
  }
  const r = new Reader(plain);
  if (r.uint32() !== r.uint32()) throw new BadPassphrase();   // checkint สองตัวไม่ตรง = รหัสผ่านผิด
  const type = r.text();
  if (type !== "ssh-ed25519") throw new Error("รองรับเฉพาะกุญแจ ed25519 (ไฟล์นี้เป็น " + type + ")");
  const publicKey = r.string().slice(), secretKey = r.string().slice(), comment = r.text();
  if (publicKey.length !== 32 || secretKey.length !== 64 || !eq(secretKey.subarray(32), publicKey)) throw new BadPassphrase();
  if (!eq(concat(sshString("ssh-ed25519"), sshString(publicKey)), parsed.pubBlob)) throw new Error("กุญแจสาธารณะในไฟล์ไม่ตรงกับกุญแจลับ");
  plain.fill(0);
  return { publicKey, secretKey, comment };
}

// "ssh-ed25519 AAAA... comment" → 32 ไบต์
export function parsePublicKeyLine(line) {
  const parts = line.trim().split(/\s+/);
  if (parts[0] !== "ssh-ed25519") throw new Error("ไฟล์ .pub ต้องเป็น ssh-ed25519");
  const r = new Reader(b64decode(parts[1]));
  if (r.text() !== "ssh-ed25519") throw new Error("ไฟล์ .pub เสียหาย");
  return r.string().slice();
}

// ลายเซ็นแบบ ssh-keygen -Y sign (SSHSIG v1, sha512) → ข้อความ armored
export async function sshsig(message, { publicKey, secretKey }, namespace = "git") {
  const msg = typeof message === "string" ? te.encode(message) : message;
  const h = new Uint8Array(await subtle.digest("SHA-512", msg));
  const toSign = concat(te.encode("SSHSIG"), sshString(namespace), sshString(""), sshString("sha512"), sshString(h));
  const sig = nacl.sign.detached(toSign, secretKey);
  if (!nacl.sign.detached.verify(toSign, sig, publicKey)) throw new Error("ตรวจลายเซ็นในเครื่องไม่ผ่าน");
  const pubBlob = concat(sshString("ssh-ed25519"), sshString(publicKey));
  const blob = concat(te.encode("SSHSIG"), u32(1), sshString(pubBlob), sshString(namespace), sshString(""), sshString("sha512"),
    sshString(concat(sshString("ssh-ed25519"), sshString(sig))));
  const b64 = b64encode(blob).replace(/(.{70})/g, "$1\n").replace(/\n$/, "");
  return "-----BEGIN SSH SIGNATURE-----\n" + b64 + "\n-----END SSH SIGNATURE-----\n";
}

// ป้าย git แบบเซ็น (เหมือน git tag -s -m "deploy <sha>") → { content, message, sha }
export async function signedTag({ object, tag, name, email, time, key }) {
  const message = `deploy ${object}\n`;
  const head = `object ${object}\ntype commit\ntag ${tag}\ntagger ${name} <${email}> ${time} +0000\n\n`;
  const signature = await sshsig(head + message, key);
  const content = head + message + signature;
  return { content, message: message + signature, sha: await gitObjectSha("tag", content) };
}

export async function gitObjectSha(type, content) {
  const body = te.encode(content);
  const h = new Uint8Array(await subtle.digest("SHA-1", concat(te.encode(`${type} ${body.length}\0`), body)));
  return [...h].map(b => b.toString(16).padStart(2, "0")).join("");
}

// ชื่อป้าย deploy/yyyyMMdd-HHmmss ตามเวลาไทย (เหมือน deploy.ps1 / deploy.sh)
export function deployTagName(d = new Date()) {
  const t = new Date(d.getTime() + 7 * 3600e3), p = n => String(n).padStart(2, "0");
  return `deploy/${t.getUTCFullYear()}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}-${p(t.getUTCHours())}${p(t.getUTCMinutes())}${p(t.getUTCSeconds())}`;
}
