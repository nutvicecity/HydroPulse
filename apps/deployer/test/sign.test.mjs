// ทดสอบด้วยกุญแจทดสอบที่สร้างใหม่ (ไม่ใช่กุญแจจริง): ป้ายที่แอปสร้างต้องผ่าน git verify-tag แบบเดียวกับเซิร์ฟเวอร์
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import * as esbuild from "esbuild";

const dir = mkdtempSync(path.join(tmpdir(), "deployer-test-"));
const out = path.join(dir, "sshkey.mjs");
await esbuild.build({ entryPoints: [new URL("../src/sshkey.js", import.meta.url).pathname], bundle: true, format: "esm", platform: "browser", outfile: out, logLevel: "silent" });
const K = await import(out);
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: dir, stdio: ["pipe", "pipe", "pipe"], ...opts }).toString();
let pass = 0; const ok = (name, fn) => Promise.resolve(fn()).then(() => { pass++; console.log("ok -", name); });
try {
  for (const cipher of ["aes256-ctr", "aes256-gcm@openssh.com"]) {
    const kp = path.join(dir, "k-" + cipher.slice(7, 10));
    run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "test pass ไทย", "-Z", cipher, "-C", "test", "-f", kp]);
    const parsed = K.parsePrivateKey(readFileSync(kp, "utf8").replace(/\n/g, "\r\n"));
    await ok(cipher + ": encrypted", () => assert.equal(parsed.encrypted, true));
    await ok(cipher + ": wrong pass rejected", () => assert.rejects(K.unlock(parsed, "nope"), e => e.code === "BAD_PASS"));
    const key = await K.unlock(parsed, "test pass ไทย");
    await ok(cipher + ": pub matches .pub", () => assert.deepEqual([...K.parsePublicKeyLine(readFileSync(kp + ".pub", "utf8"))], [...key.publicKey]));

    // repo จำลอง + ป้ายจากแอป → เขียน object ด้วย git hash-object แล้ว verify-tag
    const repo = path.join(dir, "repo-" + cipher.slice(7, 10));
    run("git", ["init", "-q", repo]);
    run("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"]);
    const sha = run("git", ["-C", repo, "rev-parse", "HEAD"]).trim();
    const tag = K.deployTagName(new Date());
    assert.match(tag, /^deploy\/\d{8}-\d{6}$/);
    const t = await K.signedTag({ object: sha, tag, name: "TKT Deploy", email: "deploy@thakhantho.com", time: 1764660000, key });
    const objFile = path.join(dir, "tagobj"); writeFileSync(objFile, t.content);
    const written = run("git", ["-C", repo, "hash-object", "-t", "tag", "-w", objFile]).trim();
    await ok(cipher + ": local sha == git hash-object", () => assert.equal(written, t.sha));
    run("git", ["-C", repo, "update-ref", "refs/tags/" + tag, written]);
    const allowed = path.join(dir, "allowed_signers");
    writeFileSync(allowed, `tkt-deploy namespaces="git" ${readFileSync(kp + ".pub", "utf8").trim()}\n`);
    const verify = a => run("git", ["-C", repo, "-c", "gpg.format=ssh", "-c", "gpg.ssh.program=ssh-keygen", "-c", "gpg.ssh.allowedSignersFile=" + a, "verify-tag", tag]);
    await ok(cipher + ": git verify-tag passes", () => verify(allowed));
    const other = path.join(dir, "other"); rmSync(other, { force: true }); rmSync(other + ".pub", { force: true });
    run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", other]);
    const wrong = path.join(dir, "allowed_wrong"); writeFileSync(wrong, `tkt-deploy namespaces="git" ${readFileSync(other + ".pub", "utf8").trim()}\n`);
    await ok(cipher + ": other key's allowed_signers fails", () => assert.throws(() => verify(wrong)));
    rmSync(other); rmSync(other + ".pub");
  }
  // กุญแจไม่มีรหัสผ่าน: ต้องรู้ได้ว่าไม่เข้ารหัส (แอปจะปฏิเสธ)
  const plainKey = path.join(dir, "plain"); run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", plainKey]);
  await ok("unencrypted key detected", () => assert.equal(K.parsePrivateKey(readFileSync(plainKey, "utf8")).encrypted, false));
  console.log(`\n${pass} passed`);
} finally { rmSync(dir, { recursive: true, force: true }); }
