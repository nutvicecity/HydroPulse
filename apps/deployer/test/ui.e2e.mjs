// UI e2e: GitHub API จำลอง (ทำตัวเหมือน GitHub: เขียน tag object จาก JSON จริงด้วย git) + กุญแจทดสอบ → ป้ายต้องผ่าน verify-tag
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");
const WWW = new URL("../www/", import.meta.url).pathname;
const SHOTS = process.argv[2] || tmpdir();
const dir = mkdtempSync(path.join(tmpdir(), "deployer-ui-"));
const run = (c, a, o = {}) => execFileSync(c, a, { cwd: dir, ...o }).toString();
const PASS = "correct horse";
run("ssh-keygen", ["-q", "-t", "ed25519", "-N", PASS, "-f", path.join(dir, "k")]);
const repo = path.join(dir, "repo"); run("git", ["init", "-q", repo]);
const commit = m => { run("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", m]); return run("git", ["-C", repo, "rev-parse", "HEAD"]).trim(); };
const old = commit("old release"), head = commit("Meter app: แจ้งมิเตอร์เสีย + ค้นบ้านเลขที่");
const refs = { "heads/production": old, "heads/feature-x": head, "heads/main": old };
let healthV = "v-old", calls = [];
browserTest: {
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ ...devices["Pixel 7"] });
  await ctx.route("https://water.example/api/health*", r => r.fulfill({ json: { ok: true, version: healthV }, headers: { "access-control-allow-origin": "*" } }));
  await ctx.route("https://api.github.com/**", async r => {
    const req = r.request(), u = new URL(req.url()), p = u.pathname.replace("/repos/o/r", ""), m = req.method();
    calls.push(m + " " + p);
    const cors = { "access-control-allow-origin": "*" };
    if (m === "OPTIONS") return r.fulfill({ status: 204, headers: { ...cors, "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (req.headers().authorization !== "Bearer tok") return r.fulfill({ status: 401, json: { message: "Bad credentials" }, headers: cors });
    const J = j => r.fulfill({ json: j, headers: cors });
    if (p === "" ) return J({ permissions: { push: true } });
    if (p === "/user") return J({ login: "tester", id: 42 });
    if (p === "/branches") return J(Object.entries(refs).filter(([k]) => k.startsWith("heads/")).map(([k, v]) => ({ name: k.slice(6), commit: { sha: v } })));
    if (p === "/branches/production") return J({ commit: { sha: refs["heads/production"], commit: { message: "old release", committer: { date: new Date().toISOString() } } } });
    if (p.startsWith("/commits/")) { const b = decodeURIComponent(p.slice(9)); const sha = refs["heads/" + b]; return J({ sha, commit: { message: run("git", ["-C", repo, "log", "-1", "--format=%B", sha]), committer: { date: new Date().toISOString() }, author: { name: "t" } } }); }
    if (p === "/contents/deploy/tkt_deploy_key") return r.fulfill({ body: readFileSync(path.join(dir, "k")), headers: cors });
    if (p === "/contents/deploy/tkt_deploy_key.pub") return r.fulfill({ body: readFileSync(path.join(dir, "k.pub")), headers: cors });
    const b = req.postDataJSON();
    if (m === "POST" && p === "/git/tags") {
      const ts = Math.floor(new Date(b.tagger.date).getTime() / 1000);
      const content = `object ${b.object}\ntype ${b.type}\ntag ${b.tag}\ntagger ${b.tagger.name} <${b.tagger.email}> ${ts} +0000\n\n${b.message}`;
      writeFileSync(path.join(dir, "obj"), content);
      return J({ sha: run("git", ["-C", repo, "hash-object", "-t", "tag", "-w", path.join(dir, "obj")]).trim() });
    }
    if (m === "POST" && p === "/git/refs") { refs[b.ref.slice(5)] = b.sha; run("git", ["-C", repo, "update-ref", b.ref, b.sha]); return J({}); }
    if (m === "PATCH" && p === "/git/refs/heads/production") { refs["heads/production"] = b.sha; setTimeout(() => (healthV = "v-new"), 500); return J({}); }
    return r.fulfill({ status: 404, json: { message: "nf " + m + " " + p }, headers: cors });
  });
  const pg = await ctx.newPage();
  const errs = []; pg.on("pageerror", e => errs.push(e.message));
  await pg.goto("file://" + WWW + "index.html");
  await pg.waitForSelector("#settings:not([hidden])");
  await pg.screenshot({ path: SHOTS + "/d1-settings.png" });
  await pg.fill("#sToken", "wrong"); await pg.fill("#sRepo", "o/r"); await pg.fill("#sHealth", "https://water.example/api/health");
  await pg.click("#sSave"); await pg.waitForFunction(() => /ใช้ไม่ได้/.test(document.querySelector("#sErr").textContent));
  await pg.fill("#sToken", "tok"); await pg.click("#sSave");
  await pg.waitForSelector("#home:not([hidden])"); await pg.waitForSelector("#deployBtn:not([disabled])");
  assert.match(await pg.textContent("#status"), /เซิร์ฟเวอร์ใช้รุ่นนี้อยู่แล้ว/, "defaults to branch matching production");
  await pg.selectOption("#branch", "feature-x"); await pg.waitForFunction(() => /มิเตอร์เสีย/.test(document.querySelector("#cMsg").textContent));
  assert.match(await pg.textContent("#status"), /เซิร์ฟเวอร์ใช้:/);
  await pg.screenshot({ path: SHOTS + "/d2-home.png" });
  await pg.click("#deployBtn"); await pg.waitForTimeout(400);
  await pg.fill("#pass", "wrong pass"); await pg.click("#pGo");
  await pg.waitForFunction(() => /ไม่ถูกต้อง/.test(document.querySelector("#pErr").textContent), null, { timeout: 30000 });
  await pg.screenshot({ path: SHOTS + "/d3-wrongpass.png" });
  assert.equal(refs["heads/production"], old, "wrong pass changed nothing");
  assert.ok(!calls.some(c => c.includes("/git/")), "no git writes on wrong pass");
  await pg.fill("#pass", PASS); await pg.click("#pGo");
  await pg.waitForTimeout(150); await pg.screenshot({ path: SHOTS + "/d4-progress.png" });
  await pg.waitForSelector("#result:not([hidden])", { timeout: 30000 });
  await pg.screenshot({ path: SHOTS + "/d5-sent.png" });
  assert.equal(refs["heads/production"], head, "production moved");
  const tag = Object.keys(refs).find(k => k.startsWith("tags/deploy/"));
  assert.ok(tag, "tag ref created");
  writeFileSync(path.join(dir, "allowed"), `tkt-deploy namespaces="git" ${readFileSync(path.join(dir, "k.pub"), "utf8").trim()}\n`);
  // ตรวจแบบเดียวกับ server-update.ps1
  run("git", ["-C", repo, "-c", "gpg.format=ssh", "-c", "gpg.ssh.program=ssh-keygen", "-c", "gpg.ssh.allowedSignersFile=" + path.join(dir, "allowed"), "verify-tag", tag.slice(5)], { stdio: "pipe" });
  assert.equal(run("git", ["-C", repo, "rev-parse", tag.slice(5) + "^{commit}"]).trim(), head);
  console.log("verify-tag OK:", tag, run("git", ["-C", repo, "cat-file", "-p", tag.slice(5)]).split("\n").slice(0, 4).join(" | "));
  await pg.waitForFunction(() => /ติดตั้งเสร็จแล้ว/.test(document.querySelector("#rTitle").textContent), null, { timeout: 40000 });
  await pg.screenshot({ path: SHOTS + "/d6-done.png" });
  assert.equal(await pg.evaluate(() => JSON.stringify(localStorage).includes("correct horse")), false, "passphrase not stored");
  assert.deepEqual(errs, []);
  console.log("UI E2E OK");
} finally { await browser.close(); rmSync(dir, { recursive: true, force: true }); }
}
