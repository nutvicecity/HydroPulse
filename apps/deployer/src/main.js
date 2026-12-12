// TKT Deploy — ปุ่มเดียว: เลือก branch → Deploy → ใส่รหัสผ่านกุญแจ → เซ็นป้าย deploy/* → ย้าย production
// ทำแบบเดียวกับ tools/deploy.sh แต่ผ่าน GitHub REST API (ไม่ต้องมี git/Termux)
// รหัสผ่านกุญแจไม่ถูกเก็บ · กุญแจ (เข้ารหัสอยู่) ดึงจาก repo ทุกครั้ง ไม่ฝังในแอป
import { parsePrivateKey, unlock, parsePublicKeyLine, signedTag, deployTagName, BadPassphrase } from "./sshkey.js";

const $ = s => document.querySelector(s);
const CFG_KEY = "tkt.deployer.cfg.v1";
const DEFAULTS = { token: "", repo: "nutvicecity/tkt-water-smart-system", branch: "", health: "https://water.thakhantho.com/api/health" };
let cfg = load();
let state = { branches: [], head: null, prod: null, user: null, busy: false };

function load() { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(CFG_KEY) || "{}") }; } catch (e) { return { ...DEFAULTS }; } }
function save() { try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) {} }
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = s => (s || "").slice(0, 7);
const firstLine = s => (s || "").split("\n")[0];
function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "เมื่อสักครู่"; if (s < 3600) return Math.floor(s / 60) + " นาทีที่แล้ว";
  if (s < 86400) return Math.floor(s / 3600) + " ชม.ที่แล้ว"; return Math.floor(s / 86400) + " วันที่แล้ว";
}

// ---------- GitHub ----------
async function gh(method, path, body, accept) {
  const res = await fetch("https://api.github.com" + path, {
    method,
    headers: { Authorization: "Bearer " + cfg.token, Accept: accept || "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = ""; try { msg = JSON.parse(text).message || ""; } catch (e) {}
    const err = new Error(ghError(res.status, msg)); err.status = res.status; throw err;
  }
  if (accept && accept.includes("raw")) return text;
  return text ? JSON.parse(text) : null;
}
function ghError(status, msg) {
  if (status === 401) return "โทเคน GitHub ใช้ไม่ได้หรือหมดอายุ — แตะ ⚙ เพื่อใส่ใหม่";
  if (status === 403) return "โทเคนไม่มีสิทธิ์ (ต้องเป็น Contents: Read and write ของ repo นี้)" + (msg ? " · " + msg : "");
  if (status === 404) return "ไม่พบ repo/ไฟล์ หรือโทเคนมองไม่เห็น repo นี้";
  if (status === 422) return "GitHub ไม่รับคำขอ: " + msg;
  return "GitHub ตอบ " + status + (msg ? ": " + msg : "");
}
const R = () => "/repos/" + cfg.repo;

// ---------- หน้าจอ ----------
function show(id) { document.querySelectorAll(".screen").forEach(s => (s.hidden = s.id !== id)); }
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("on"), 3200); }

async function refresh() {
  if (!cfg.token) { openSettings(true); return; }
  show("home");
  $("#status").className = "status loading"; $("#status").textContent = "กำลังโหลด…";
  $("#deployBtn").disabled = true;
  try {
    const [branches, prod] = await Promise.all([
      gh("GET", R() + "/branches?per_page=100"),
      gh("GET", R() + "/branches/production").catch(e => (e.status === 404 ? null : Promise.reject(e))),
    ]);
    state.branches = branches.map(b => ({ name: b.name, sha: b.commit.sha })).filter(b => b.name !== "production");
    state.prod = prod ? { sha: prod.commit.sha, msg: prod.commit.commit.message, date: prod.commit.commit.committer.date } : null;
    if (!cfg.branch || !state.branches.some(b => b.name === cfg.branch)) {
      const same = state.prod && state.branches.find(b => b.sha === state.prod.sha);
      cfg.branch = same ? same.name : (state.branches.find(b => b.name === "main") || state.branches[0] || {}).name || "";
      save();
    }
    const sel = $("#branch");
    sel.innerHTML = state.branches.map(b => `<option value="${esc(b.name)}"${b.name === cfg.branch ? " selected" : ""}>${esc(b.name)}</option>`).join("");
    await loadHead();
  } catch (e) {
    $("#status").className = "status bad"; $("#status").textContent = e.message;
  }
}

async function loadHead() {
  $("#deployBtn").disabled = true;
  $("#cMsg").textContent = "…"; $("#cMeta").textContent = "";
  const c = await gh("GET", R() + "/commits/" + encodeURIComponent(cfg.branch));
  state.head = { sha: c.sha, msg: c.commit.message, date: c.commit.committer.date, author: c.commit.author.name };
  $("#cMsg").textContent = firstLine(state.head.msg);
  $("#cMeta").textContent = short(state.head.sha) + " · " + ago(state.head.date);
  const st = $("#status");
  if (state.prod && state.prod.sha === state.head.sha) {
    st.className = "status good"; st.innerHTML = `<span class="dot"></span>เซิร์ฟเวอร์ใช้รุ่นนี้อยู่แล้ว`;
  } else {
    st.className = "status warn";
    st.innerHTML = `<span class="dot"></span>เซิร์ฟเวอร์ใช้: ${esc(short(state.prod && state.prod.sha) || "—")} ${state.prod ? "· " + esc(firstLine(state.prod.msg)).slice(0, 60) : ""}`;
  }
  $("#deployBtn").disabled = false;
}

// ---------- ตั้งค่า ----------
function openSettings(first) {
  show("settings");
  $("#sToken").value = cfg.token; $("#sRepo").value = cfg.repo; $("#sHealth").value = cfg.health;
  $("#sFirst").hidden = !first; $("#sCancel").hidden = !!first;
  $("#sErr").textContent = "";
}
async function saveSettings() {
  const token = $("#sToken").value.trim(), repo = $("#sRepo").value.trim(), health = $("#sHealth").value.trim();
  if (!token) { $("#sErr").textContent = "ใส่โทเคน GitHub ก่อน"; return; }
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { $("#sErr").textContent = "repo ต้องเป็นรูปแบบ owner/name"; return; }
  const old = { ...cfg };
  cfg = { ...cfg, token, repo, health };
  $("#sSave").disabled = true; $("#sErr").textContent = "กำลังตรวจโทเคน…";
  try {
    const r = await gh("GET", R());
    if (r.permissions && !r.permissions.push) throw new Error("โทเคนนี้อ่านได้อย่างเดียว — ต้องให้สิทธิ์ Contents: Read and write");
    if (old.repo !== repo) cfg.branch = "";
    save(); toast("บันทึกแล้ว"); refresh();
  } catch (e) { cfg = old; $("#sErr").textContent = e.message; }
  finally { $("#sSave").disabled = false; }
}

// ---------- Deploy ----------
function openPass() {
  if (!state.head) return;
  $("#pTarget").textContent = short(state.head.sha) + " · " + firstLine(state.head.msg);
  $("#pass").value = ""; $("#pErr").textContent = "";
  setSteps(-1);
  $("#passSheet").classList.add("open");
  $("#passBox").hidden = false; $("#progress").hidden = true;
  setTimeout(() => $("#pass").focus(), 250);
}
function closePass() { if (state.busy) return; $("#passSheet").classList.remove("open"); $("#pass").value = ""; }
const STEPS = ["ดึงกุญแจ deploy", "ปลดล็อกกุญแจ", "เซ็นป้าย deploy", "ส่งขึ้น GitHub", "รอเซิร์ฟเวอร์ติดตั้ง"];
function setSteps(active, failed) {
  $("#steps").innerHTML = STEPS.map((s, i) => `<li class="${i < active ? "done" : i === active ? (failed ? "fail" : "now") : ""}"><span class="ic"></span>${s}</li>`).join("");
}
const tick = () => new Promise(r => setTimeout(r, 60));

async function healthVersion() {
  if (!cfg.health) return null;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(cfg.health + (cfg.health.includes("?") ? "&" : "?") + "t=" + Date.now(), { signal: ctl.signal, cache: "no-store" });
    clearTimeout(t);
    if (!r.ok) return null;
    const j = await r.json(); return j && j.ok ? String(j.version || "") : null;
  } catch (e) { return null; }
}

async function deploy() {
  const pass = $("#pass").value;
  if (!pass) { $("#pErr").textContent = "ใส่รหัสผ่านกุญแจ deploy"; return; }
  if (state.busy) return;
  state.busy = true; $("#pass").value = "";
  $("#passBox").hidden = true; $("#progress").hidden = false;
  const target = state.head;
  let step = 0, tagRef = null;
  try {
    setSteps(step); await tick();
    const [pem, pubLine, me] = await Promise.all([
      gh("GET", R() + "/contents/deploy/tkt_deploy_key?ref=" + encodeURIComponent(target.sha), null, "application/vnd.github.raw+json"),
      gh("GET", R() + "/contents/deploy/tkt_deploy_key.pub?ref=" + encodeURIComponent(target.sha), null, "application/vnd.github.raw+json"),
      gh("GET", "/user").catch(() => null),
    ]);
    const parsed = parsePrivateKey(pem);
    if (!parsed.encrypted) throw new Error("กุญแจ deploy ใน repo ไม่มีรหัสผ่าน — ไม่ยอมใช้");

    setSteps(++step); await tick();
    const before = healthVersion();          // อ่านรุ่นที่รันอยู่ขนานกันไป
    let key;
    try { key = await unlock(parsed, pass); }
    catch (e) { if (e instanceof BadPassphrase) { const x = new Error("รหัสผ่านไม่ถูกต้อง"); x.badPass = true; throw x; } throw e; }
    const pub = parsePublicKeyLine(pubLine);
    if (pub.some((v, i) => v !== key.publicKey[i])) throw new Error("กุญแจไม่ตรงกับไฟล์ .pub ใน repo");

    setSteps(++step); await tick();
    const tag = deployTagName();
    const name = (me && me.login ? me.login : "TKT") + " (TKT Deploy app)";
    const email = me && me.id ? `${me.id}+${me.login}@users.noreply.github.com` : "deploy@thakhantho.com";
    const time = Math.floor(Date.now() / 1000);
    const t = await signedTag({ object: target.sha, tag, name, email, time, key });
    key.secretKey.fill(0);

    setSteps(++step); await tick();
    const obj = await gh("POST", R() + "/git/tags", { tag, message: t.message, object: target.sha, type: "commit", tagger: { name, email, date: new Date(time * 1000).toISOString().replace(/\.\d{3}Z$/, "Z") } });
    if (obj.sha !== t.sha) throw new Error("GitHub เก็บป้ายไม่ตรงกับที่เซ็น (" + short(obj.sha) + " ≠ " + short(t.sha) + ") — ยกเลิก ไม่ได้ deploy");
    await gh("POST", R() + "/git/refs", { ref: "refs/tags/" + tag, sha: obj.sha });
    tagRef = tag;
    if (state.prod) await gh("PATCH", R() + "/git/refs/heads/production", { sha: target.sha, force: true });
    else await gh("POST", R() + "/git/refs", { ref: "refs/heads/production", sha: target.sha });
    tagRef = null;
    state.prod = { sha: target.sha, msg: target.msg, date: target.date };

    setSteps(++step);
    const v0 = await before;
    result("sent", { tag, target });
    if (v0 !== null) waitServer(v0);
  } catch (e) {
    if (tagRef) await gh("DELETE", R() + "/git/refs/tags/" + tagRef).catch(() => {});
    if (e.badPass) {
      $("#passBox").hidden = false; $("#progress").hidden = true;
      $("#pErr").textContent = "รหัสผ่านไม่ถูกต้อง ลองใหม่อีกครั้ง";
      $("#passCard").classList.remove("shake"); void $("#passCard").offsetWidth; $("#passCard").classList.add("shake");
      setTimeout(() => $("#pass").focus(), 50);
    } else {
      setSteps(step, true);
      result("fail", { error: e.message });
    }
  } finally { state.busy = false; }
}

let waitTimer = null;
function result(kind, d) {
  $("#passSheet").classList.remove("open");
  show("result");
  const r = $("#resultBox");
  r.className = "result " + kind;
  if (kind === "fail") {
    $("#rTitle").textContent = "Deploy ไม่สำเร็จ";
    $("#rText").textContent = d.error;
    $("#rSub").textContent = "ยังไม่มีอะไรเปลี่ยนบนเซิร์ฟเวอร์";
  } else {
    $("#rTitle").textContent = "ส่งแล้ว";
    $("#rText").textContent = short(d.target.sha) + " · " + firstLine(d.target.msg);
    $("#rSub").textContent = cfg.health ? "รอเซิร์ฟเวอร์ติดตั้งเอง (ปกติไม่เกิน ~5 นาที)…" : "เซิร์ฟเวอร์จะติดตั้งเองภายใน ~5 นาที";
    $("#rTag").textContent = d.tag;
  }
  $("#rTag").hidden = kind === "fail";
}
function waitServer(v0) {
  clearInterval(waitTimer);
  const started = Date.now();
  waitTimer = setInterval(async () => {
    const v = await healthVersion();
    if (v && v !== v0) {
      clearInterval(waitTimer);
      $("#resultBox").className = "result done"; $("#rTitle").textContent = "ติดตั้งเสร็จแล้ว";
      $("#rSub").textContent = "เซิร์ฟเวอร์รีสตาร์ตด้วยรุ่นใหม่แล้ว";
    } else if (Date.now() - started > 10 * 60e3) {
      clearInterval(waitTimer);
      $("#rSub").textContent = "ยังไม่เห็นเซิร์ฟเวอร์รีสตาร์ตใน 10 นาที — ตรวจ log ที่เครื่องเซิร์ฟเวอร์ (D:\\TKT\\logs\\update.log)";
    }
  }, 15000);
}

// ---------- ผูกปุ่ม ----------
$("#deployBtn").addEventListener("click", openPass);
$("#gear").addEventListener("click", () => openSettings(false));
$("#reload").addEventListener("click", refresh);
$("#branch").addEventListener("change", e => { cfg.branch = e.target.value; save(); loadHead().catch(err => { $("#status").className = "status bad"; $("#status").textContent = err.message; }); });
$("#sSave").addEventListener("click", saveSettings);
$("#sCancel").addEventListener("click", refresh);
$("#sShow").addEventListener("click", () => { const i = $("#sToken"); i.type = i.type === "password" ? "text" : "password"; });
$("#pGo").addEventListener("click", deploy);
$("#pass").addEventListener("keydown", e => { if (e.key === "Enter") deploy(); });
$("#pEye").addEventListener("click", () => { const i = $("#pass"); i.type = i.type === "password" ? "text" : "password"; $("#pEye").classList.toggle("on", i.type === "text"); });
$("#pCancel").addEventListener("click", closePass);
$("#passSheet").addEventListener("click", e => { if (e.target.id === "passSheet") closePass(); });
$("#rBack").addEventListener("click", () => { clearInterval(waitTimer); refresh(); });
document.addEventListener("backbutton", () => closePass());
refresh();
