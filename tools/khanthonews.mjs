/**
 * Khanthonews (ผู้ช่วยทีมประชาสัมพันธ์) — ฝั่งเซิร์ฟเวอร์ ทำงานในเซิร์ฟเวอร์เทศบาลตัวเดียวกับ TKT ไม่ใช้ Google Sheets / Apps Script
 *   ข้อความ รูป ไฟล์จากไลน์กลุ่ม เก็บในเครื่องเซิร์ฟเวอร์ (data/khn/) · เมื่อเปิด AI เนื้อข้อความและรูปย่อถูกส่งไปให้ DeepSeek
 *   ส่วน AI (จัดกลุ่มเรื่อง ร่างโพสต์ ภารกิจ จดหมายข่าว) อยู่ที่ khn-ai.mjs — ทำงานเมื่อใส่คีย์ใน server.env เท่านั้น
 *
 * เส้นทาง
 *   POST /api/line/webhook            LINE ส่งเหตุการณ์มาที่นี่ (ไม่ต้องล็อกอิน แต่ตรวจลายเซ็น X-Line-Signature ด้วย channel secret)
 *   GET|POST /api/khn?action=...      API ของแอป Khanthonews (รูปแบบเดียวกับ Apps Script เดิม) — ผู้มีสิทธิ์ระบบ khanthonews (แอดมินเข้าได้เสมอ)
 *                                      action tkt* (tktChat/tktSend/tktAlert/tktPhoto) = ของหน้ามอนิเตอร์ TKT: แอดมิน/ผู้บริหารที่มีสิทธิ์ tkt-water, เฉพาะกองการประปา
 *   GET  /api/khn/media/<messageId>   ไฟล์ต้นฉบับ (ผู้มีสิทธิ์ khanthonews)
 * ตั้งค่า (D:\TKT\server.env — ไม่เก็บใน git): KHN_LINE_TOKEN = Channel access token, KHN_LINE_SECRET = Channel secret
 *
 * ไฟล์ข้อมูล: data/khn/state.json (กอง/ไลน์กลุ่ม/ตั้งค่า) · data/khn/messages/YYYY-MM.jsonl (ข้อความ เพิ่มต่อท้ายอย่างเดียว) · data/khn/media/YYYY-MM/<id>.<ext>
 */
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { createKhnAi } from "./khn-ai.mjs";

// รูปจากไลน์กลุ่มกองการประปาย่อก่อนเก็บ (ด้านยาวไม่เกิน 1280 จุด, JPEG คุณภาพ 70) — ใช้ System.Drawing ของ Windows ไม่ต้องลงแพ็กเกจ
// ที่อยู่ไฟล์ส่งทางตัวแปรสภาพแวดล้อม ไม่ต่อเข้าในคำสั่ง · เครื่องที่ไม่ใช่ Windows หรือย่อไม่สำเร็จ = เก็บต้นฉบับ
const SHRINK_PS = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile($env:KHN_SRC)
try {
  if ($img.PropertyIdList -contains 274) {
    $turn = @{ 3 = 'Rotate180FlipNone'; 6 = 'Rotate90FlipNone'; 8 = 'Rotate270FlipNone' }[[int]$img.GetPropertyItem(274).Value[0]]
    if ($turn) { $img.RotateFlip($turn) }
  }
  $max = if ($env:KHN_SIZE) { [int]$env:KHN_SIZE } else { 1280 }
  $k = [Math]::Min(1.0, $max / [Math]::Max($img.Width, $img.Height))
  $bmp = New-Object System.Drawing.Bitmap ([int][Math]::Round($img.Width * $k)), ([int][Math]::Round($img.Height * $k))
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::White)
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.DrawImage($img, 0, 0, $bmp.Width, $bmp.Height)
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
  $opt = New-Object System.Drawing.Imaging.EncoderParameters 1
  $opt.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]70)
  $bmp.Save($env:KHN_OUT, $codec, $opt)
  $g.Dispose(); $bmp.Dispose()
} finally { $img.Dispose() }
`;
let shrinking = Promise.resolve();   // ย่อทีละรูป ไม่เปิด PowerShell พร้อมกันหลายตัว
const resize = (src, out, size) => new Promise((ok, fail) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", SHRINK_PS],
  { env: { ...process.env, KHN_SRC: src, KHN_OUT: out, KHN_SIZE: String(size) }, timeout: 30000, windowsHide: true }, e => (e ? fail(e) : ok())));

/** ย่อรูปในที่เดิม คืนชื่อไฟล์ที่เก็บจริง (.jpg เมื่อย่อได้เล็กลง) */
async function shrinkPhoto(file, log) {
  if (process.platform !== "win32" || !/\.(jpg|png)$/.test(file)) return file;
  const run = shrinking.then(async () => {
    const out = file + ".small", target = file.replace(/\.png$/, ".jpg");
    try {
      await resize(file, out, 1280);
      if ((await fs.stat(out)).size >= (await fs.stat(file)).size) { await fs.rm(out); return file; }
      await fs.rename(out, target);
      if (target !== file) await fs.rm(file);
      return target;
    } catch (e) {
      log("Khanthonews: ย่อรูปไม่สำเร็จ เก็บต้นฉบับ", e.message.split("\n")[0]);
      await fs.rm(out, { force: true });
      return file;
    }
  });
  shrinking = run.catch(() => {});
  return run;
}

const UNREG = "(ยังไม่ลงทะเบียน)";
const IN = "อยู่ในกลุ่ม", LEFT = "ออกจากกลุ่มแล้ว";
const PR = "ทีมประชาสัมพันธ์";
const TKT_DIVISION = "กองการประปา";
const DEFAULT_DIVISIONS = ["สำนักปลัดเทศบาล", "กองคลัง", "กองช่าง", "กองการศึกษา", "กองสาธารณสุขและสิ่งแวดล้อม", "กองสวัสดิการสังคม", "กองยุทธศาสตร์และงบประมาณ", "กองการประปา"];
const WELCOME = "สวัสดีครับ 🙏 ผมคือบอทผู้ช่วยทีมประชาสัมพันธ์ {หน่วยงาน}\n\n" +
  "📌 แจ้งเพื่อทราบ (PDPA)\nตั้งแต่นี้ไป บอทจะบันทึกข้อความ รูปภาพ และไฟล์ที่ส่งในกลุ่มนี้ เก็บไว้ในเครื่องเซิร์ฟเวอร์ของเทศบาลเท่านั้น " +
  "เพื่อใช้คัดเลือกผลงานไปประชาสัมพันธ์ และไม่เปิดเผยต่อบุคคลภายนอก\n\n" +
  "⚙️ ขั้นตอนแรก ให้แอดมินกลุ่มพิมพ์\n/ลงทะเบียน ชื่อกอง\nเช่น /ลงทะเบียน กองช่าง\n\nพิมพ์ /ช่วยเหลือ เพื่อดูคำสั่งทั้งหมด";
const HELP = "📖 คำสั่งของบอท\n\n/ลงทะเบียน ชื่อกอง\nบอกบอทว่ากลุ่มนี้เป็นของกองไหน เช่น /ลงทะเบียน กองช่าง\n\n/สถานะ\nดูว่ากลุ่มนี้ลงทะเบียนเป็นกองอะไร และบันทึกข้อมูลไปแล้วกี่รายการ\n\n/รายชื่อกอง\nดูชื่อกองที่ลงทะเบียนได้\n\n/ช่วยเหลือ\nแสดงข้อความนี้";
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "video/mp4": "mp4", "audio/m4a": "m4a", "audio/x-m4a": "m4a", "audio/mp4": "m4a", "application/pdf": "pdf" };
const MIME_OF = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));
const WEEKDAY = ["", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.", "อา."];
const PERIOD_DAYS = { today: 1, week: 7, month: 30 };
const ALERT_LABEL = { critical: "🔴 วิกฤต", warning: "🟠 เฝ้าระวัง" };
const ALERT_DEDUPE_MS = 6 * 3600 * 1000;
const KEEP_DAYS = 62;   // เก็บข้อความ 62 วันล่าสุดไว้ในหน่วยความจำ (ไฟล์บนดิสก์เก็บครบ)

// ---------- เวลาไทย (UTC+7 ไม่มีเวลาออมแสง) ----------
const bkk = ms => new Date(ms + 7 * 3600 * 1000);
const pad = n => String(n).padStart(2, "0");
const stamp = ms => { const d = bkk(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
const dayOf = (ms, offset = 0) => stamp(ms + offset * 86400000).slice(0, 10);
const dayLabel = (date, space) => { const d = new Date(date + "T12:00:00Z"); return WEEKDAY[d.getUTCDay() || 7] + (space ? " " : "") + Number(date.slice(8, 10)); };
const safeName = s => String(s || "").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 80);

export function createKhn({ dataDir, env = process.env, log = console.log }) {
  const ROOT = path.join(dataDir, "khn"), MSG_DIR = path.join(ROOT, "messages"), MEDIA = path.join(ROOT, "media"), STATE_FILE = path.join(ROOT, "state.json");
  const TOKEN = (env.KHN_LINE_TOKEN || "").trim(), SECRET = (env.KHN_LINE_SECRET || "").trim();
  const configured = () => !!(TOKEN && SECRET);

  let state = { divisions: DEFAULT_DIVISIONS.map(name => ({ name, sub: false })), groups: {}, settings: { org: "เทศบาลตำบลท่าคันโท", mayor: "ดร.ธีระพล ยันตะบุศย์", alertCap: 20 }, alerts: { sent: {}, day: "", count: 0 } };
  let msgs = [];                 // เรียงตามเวลา
  const ids = new Set();         // messageId ที่มีแล้ว (กันไลน์ส่งซ้ำ)
  let ready = null, chain = Promise.resolve();
  let ai = null;                 // ส่วน AI (สร้างท้ายฟังก์ชัน)
  const queue = fn => (chain = chain.catch(() => {}).then(fn));

  async function init() {
    await fs.mkdir(MSG_DIR, { recursive: true }); await fs.mkdir(MEDIA, { recursive: true });
    try { state = { ...state, ...JSON.parse(await fs.readFile(STATE_FILE, "utf8")) }; } catch (e) { if (e.code !== "ENOENT") throw e; }
    state.alerts ||= { sent: {}, day: "", count: 0 };
    const now = Date.now(), months = new Set([dayOf(now).slice(0, 7), dayOf(now, -31).slice(0, 7), dayOf(now, -62).slice(0, 7)]);
    const cutoff = dayOf(now, -KEEP_DAYS);
    for (const m of [...months].sort()) {
      let text = ""; try { text = await fs.readFile(path.join(MSG_DIR, m + ".jsonl"), "utf8"); } catch (e) { continue; }
      for (const line of text.split("\n")) {
        if (!line) continue;
        try { const r = JSON.parse(line); ids.add(r.id); if (r.t.slice(0, 10) >= cutoff) msgs.push(r); } catch (e) { /* บรรทัดเสีย ข้าม */ }
      }
    }
    msgs.sort((a, b) => (a.t < b.t ? -1 : 1));
    await ai.init();
  }
  const whenReady = () => (ready ||= init());
  const saveState = () => queue(async () => {
    // สำรอง state.json วันละไฟล์ (เก็บ 30 วัน) — ทะเบียนไลน์กลุ่ม/กองอยู่ในไฟล์นี้
    const day = dayOf(Date.now()), bdir = path.join(ROOT, "backup");
    try { await fs.mkdir(bdir, { recursive: true }); await fs.copyFile(STATE_FILE, path.join(bdir, `state-${day}.json`), fs.constants.COPYFILE_EXCL); for (const n of (await fs.readdir(bdir)).filter(n => /^state-d{4}-d{2}-d{2}.json$/.test(n)).sort().slice(0, -30)) await fs.rm(path.join(bdir, n)); } catch (e) { /* ยังไม่มีไฟล์เดิม หรือสำรองวันนี้แล้ว */ }
    const tmp = STATE_FILE + ".tmp"; await fs.writeFile(tmp, JSON.stringify(state, null, 1)); await fs.rename(tmp, STATE_FILE); });

  async function addMessage(rec) {
    if (ids.has(rec.id)) return false;
    ids.add(rec.id); msgs.push(rec);
    if (msgs.length > 1 && msgs[msgs.length - 2].t > rec.t) msgs.sort((a, b) => (a.t < b.t ? -1 : 1));
    await queue(() => fs.appendFile(path.join(MSG_DIR, rec.t.slice(0, 7) + ".jsonl"), JSON.stringify(rec) + "\n"));
    return true;
  }

  // ---------- LINE ----------
  async function line(method, p, payload, dataApi) {
    if (!TOKEN) throw new Error("ยังไม่ได้ตั้ง KHN_LINE_TOKEN");
    return fetch((dataApi ? (env.KHN_LINE_DATA_API || "https://api-data.line.me") : (env.KHN_LINE_API || "https://api.line.me")) + p, {
      method, headers: { Authorization: "Bearer " + TOKEN, ...(payload ? { "Content-Type": "application/json" } : {}) },
      body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(20000)
    });
  }
  async function lineJson(method, p, payload) {
    const r = await line(method, p, payload);
    if (r.status >= 300) throw new Error(`LINE ${method} ${p} → ${r.status}`);
    const t = await r.text(); return t ? JSON.parse(t) : {};
  }
  const reply = (token, text) => token ? lineJson("POST", "/v2/bot/message/reply", { replyToken: token, messages: [{ type: "text", text: text.slice(0, 5000) }] }) : null;
  const push = (to, text) => lineJson("POST", "/v2/bot/message/push", { to, messages: [{ type: "text", text: text.slice(0, 5000) }] });
  const cache = new Map();   // key → { v, until }
  async function cached(key, ttl, fn, fallback) {
    const hit = cache.get(key); if (hit && hit.until > Date.now()) return hit.v;
    try { const v = await fn(); cache.set(key, { v, until: Date.now() + ttl }); return v; } catch (e) { return fallback; }
  }
  const groupName = id => cached("gn" + id, 6 * 3600e3, async () => (await lineJson("GET", `/v2/bot/group/${id}/summary`)).groupName || "", "");
  const memberName = (g, u) => !g || !u ? "ไม่ทราบชื่อ" : cached(`mn${g}${u}`, 6 * 3600e3, async () => (await lineJson("GET", `/v2/bot/group/${g}/member/${u}`)).displayName || "ไม่ทราบชื่อ", "ไม่ทราบชื่อ");
  const memberCount = g => cached("mc" + g, 6 * 3600e3, async () => (await lineJson("GET", `/v2/bot/group/${g}/members/count`)).count || 0, 0);
  const quota = () => cached("quota", 300e3, async () => {
    const q = await lineJson("GET", "/v2/bot/message/quota"), used = (await lineJson("GET", "/v2/bot/message/quota/consumption")).totalUsage || 0;
    return { limit: q.type === "limited" ? q.value : null, used };
  }, null);

  async function saveMedia(messageId, ms, fileName, shrink) {
    let r;
    for (let i = 0; i < 2; i++) { r = await line("GET", `/v2/bot/message/${messageId}/content`, null, true); if (r.status === 200) break; await new Promise(x => setTimeout(x, 1500)); }
    if (r.status !== 200) throw new Error("ดาวน์โหลดไฟล์ไม่สำเร็จ " + r.status);
    const mime = (r.headers.get("content-type") || "").split(";")[0].trim();
    const ext = fileName && /\.[A-Za-z0-9]{1,8}$/.test(fileName) ? fileName.split(".").pop().toLowerCase() : (EXT[mime] || "bin");
    const dir = path.join(MEDIA, stamp(ms).slice(0, 7)); await fs.mkdir(dir, { recursive: true });
    const name = `${safeName(messageId)}.${ext}`; await fs.writeFile(path.join(dir, name), Buffer.from(await r.arrayBuffer()));
    const stored = shrink ? path.basename(await shrinkPhoto(path.join(dir, name), log)) : name;
    return stamp(ms).slice(0, 7) + "/" + stored;
  }

  // ---------- กอง / ไลน์กลุ่ม ----------
  const divNames = () => state.divisions.map(d => d.name);
  const divId = name => { const i = divNames().indexOf(name); return i < 0 ? "" : "DIV-" + pad(i + 1); };
  const groupDiv = id => state.groups[id]?.division || UNREG;
  const prGroupId = () => Object.keys(state.groups).find(id => state.groups[id].role === PR && state.groups[id].status === IN) || null;
  const upsertGroup = (id, fields) => { state.groups[id] = { name: "", division: UNREG, role: "", status: IN, joinedAt: stamp(Date.now()), registeredAt: "", ...state.groups[id], ...fields }; return saveState(); };
  const subName = s => String(s).replace(/\s+/g, " ").trim().slice(0, 60);
  const inGroups = (division) => Object.entries(state.groups).filter(([, g]) => g.status === IN && g.division === division).map(([groupId, g]) => ({ groupId, ...g }));

  function suggest(groupNameText) {
    const name = String(groupNameText).replace(/\s+/g, ""), rows = state.divisions;
    const same = rows.find(d => d.name.replace(/\s+/g, "") === name); if (same) return { division: same.name, sub: same.sub };
    const core = d => d.replace(/^(สำนัก|กอง)(การ)?/, "");
    let hits = rows.filter(d => !d.sub && (name.includes(d.name) || name.includes(core(d.name))));
    if (!hits.length) { const stems = (name.match(/(สำนัก|กอง)[^ฯ]{2,}?ฯ/g) || []).map(t => t.slice(0, -1)); hits = rows.filter(d => !d.sub && stems.some(st => d.name.startsWith(st))); }
    return hits.length === 1 ? { division: hits[0].name, sub: false } : { division: subName(groupNameText), sub: true };
  }

  function register(groupId, division, sub) {
    const g = state.groups[groupId]; division = subName(division || "");
    if (!g || g.status !== IN || g.role === PR) return { ok: false, error: "group not found" };
    let d = state.divisions.find(x => x.name === division);
    if (!division || (!d && !sub)) return { ok: false, error: "division not found" };
    if (!d) state.divisions.push({ name: division, sub: true });
    const old = g.division;
    upsertGroup(groupId, { division, role: "", registeredAt: stamp(Date.now()) });
    // ลงทะเบียนผิดแล้วย้ายกอง: หน่วยย่อยเดิมที่ไม่มีกลุ่มเหลือถูกลบออก (ข้อความผูกกับไลน์กลุ่ม จึงย้ายตามอัตโนมัติ)
    if (old && old !== UNREG && old !== division && !Object.values(state.groups).some(x => x.division === old)) state.divisions = state.divisions.filter(x => !(x.name === old && x.sub));
    return { ok: true };
  }

  // ---------- Webhook ----------
  const srcGroup = ev => ev.source?.groupId || ev.source?.roomId || null;

  async function onEvent(ev) {
    if (ev.type === "join") {
      const gid = srcGroup(ev); if (!gid) return;
      await upsertGroup(gid, { status: IN, joinedAt: stamp(Date.now()), name: state.groups[gid]?.name || await groupName(gid) });
      const welcome = ai.hasKey() ? WELCOME.replace("เก็บไว้ในเครื่องเซิร์ฟเวอร์ของเทศบาลเท่านั้น", "เก็บไว้ในเครื่องเซิร์ฟเวอร์ของเทศบาล และใช้บริการ AI ภายนอก (DeepSeek ประมวลผลในต่างประเทศ) ช่วยอ่านข้อความและรูป โดยไม่ส่งชื่อผู้ส่ง") : WELCOME;
      return reply(ev.replyToken, welcome.replace(/\{หน่วยงาน\}/g, state.settings.org));
    }
    if (ev.type === "leave") {
      const gid = srcGroup(ev); if (!gid || !state.groups[gid]) return;
      await upsertGroup(gid, { status: LEFT });
      const pr = prGroupId(), g = state.groups[gid];
      if (pr && pr !== gid) await push(pr, `⚠️ บอทถูกนำออกจากไลน์กลุ่ม "${g.name}" (${g.division})\nบอทจะไม่ได้รับข้อมูลจากกลุ่มนี้จนกว่าจะเชิญกลับเข้ากลุ่ม`).catch(() => {});
      return;
    }
    if (ev.type === "message") return onMessage(ev);
  }

  async function onMessage(ev) {
    const gid = srcGroup(ev), m = ev.message;
    if (!gid) return reply(ev.replyToken, "บอทนี้ใช้งานในไลน์กลุ่มของแต่ละกองเท่านั้นครับ 🙏");
    if (m.type === "text" && m.text.trim().startsWith("/")) return onCommand(ev, gid, m.text.trim());
    if (ids.has(m.id)) return;
    if (!state.groups[gid]) await upsertGroup(gid, { status: IN, name: await groupName(gid) });
    const g = state.groups[gid];
    if (g.role === PR) return;   // ไม่เก็บข้อความในกลุ่มทีมประชาสัมพันธ์เอง
    const ms = ev.timestamp || Date.now();
    const rec = { id: m.id, t: stamp(ms), groupId: gid, userId: ev.source.userId || "", sender: await memberName(gid, ev.source.userId), type: m.type, text: "", file: "" };
    const media = async name => {
      if (m.contentProvider?.type === "external") { rec.file = m.contentProvider.originalContentUrl || ""; return; }
      try { rec.media = await saveMedia(m.id, ms, name, m.type === "image" && groupDiv(gid) === TKT_DIVISION); rec.file = "/api/khn/media/" + encodeURIComponent(m.id); }
      catch (e) { log("Khanthonews: ดาวน์โหลดไฟล์ไม่สำเร็จ", e.message); rec.file = "(ดาวน์โหลดไม่สำเร็จ)"; }
    };
    switch (m.type) {
      case "text": rec.text = m.text; break;
      case "image": if (m.imageSet) rec.text = `ชุดรูป ${m.imageSet.id} (${m.imageSet.index}/${m.imageSet.total})`; await media(); break;
      case "video": case "audio": await media(); break;
      case "file": rec.text = m.fileName || ""; await media(m.fileName); break;
      case "location": rec.text = [m.title, m.address].filter(Boolean).join(" – "); rec.file = `https://maps.google.com/?q=${m.latitude},${m.longitude}`; break;
      case "sticker": rec.text = "(สติกเกอร์)"; break;
      default: rec.text = `(${m.type})`;
    }
    await addMessage(rec);
  }

  async function onCommand(ev, gid, text) {
    const [cmd, ...rest] = text.split(/\s+/), arg = rest.join(" ").trim(), rt = ev.replyToken;
    const list = divNames().map(d => "• " + d).join("\n");
    if (cmd === "/รายชื่อกอง") return reply(rt, "🏢 รายชื่อกอง\n" + list);
    if (cmd === "/ช่วยเหลือ") return reply(rt, HELP);
    if (cmd === "/สถานะ") {
      const g = state.groups[gid];
      if (!g || g.division === UNREG) return reply(rt, "กลุ่มนี้ยังไม่ได้ลงทะเบียนครับ\nพิมพ์ /ลงทะเบียน ชื่อกอง เช่น /ลงทะเบียน กองช่าง");
      const mine = msgs.filter(r => r.groupId === gid && !r.fromApp), today = dayOf(Date.now());
      return reply(rt, `📊 สถานะกลุ่ม\nกอง: ${g.division}\nบันทึกวันนี้: ${mine.filter(r => r.t.startsWith(today)).length} รายการ\nบันทึกล่าสุด 2 เดือน: ${mine.length} รายการ`);
    }
    if (cmd !== "/ลงทะเบียน") return reply(rt, "ไม่รู้จักคำสั่งนี้ครับ พิมพ์ /ช่วยเหลือ เพื่อดูคำสั่งทั้งหมด");
    if (!arg) return reply(rt, "กรุณาพิมพ์ชื่อกองต่อท้าย เช่น /ลงทะเบียน กองช่าง\nพิมพ์ /รายชื่อกอง เพื่อดูชื่อที่ใช้ได้");
    if (!state.groups[gid]) await upsertGroup(gid, { status: IN, name: await groupName(gid) });
    if (arg === PR || arg === "ประชาสัมพันธ์") {
      await upsertGroup(gid, { division: PR, role: PR, status: IN, name: await groupName(gid), registeredAt: stamp(Date.now()) });
      return reply(rt, `✅ ลงทะเบียนกลุ่มนี้เป็น "${PR}" แล้ว\nบอทจะส่งแจ้งเตือนมาที่กลุ่มนี้`);
    }
    const hit = divNames().filter(d => d === arg || d.includes(arg) || arg.includes(d));
    if (hit.length !== 1) return reply(rt, (hit.length ? "ชื่อนี้ตรงกับหลายกอง" : "ไม่พบกองชื่อนี้") + " กรุณาพิมพ์ให้ตรงกับรายชื่อ\n\n" + list);
    if (state.groups[gid].role === PR) state.groups[gid].role = "";
    register(gid, hit[0], false);
    return reply(rt, `✅ ลงทะเบียนกลุ่มนี้เป็น "${hit[0]}" แล้ว\nตั้งแต่นี้ส่งข่าว รูป หรือรายงานงานในกลุ่มได้ตามปกติ บอทจะบันทึกให้อัตโนมัติ`);
  }

  /** รับ webhook จากไลน์: ตรวจลายเซ็นแล้วตอบ 200 ทันที ประมวลผลต่อเบื้องหลัง */
  async function webhook(rawBody, signature) {
    await whenReady();
    if (!configured()) return { status: 503 };
    const want = createHmac("sha256", SECRET).update(rawBody).digest();
    let got; try { got = Buffer.from(String(signature || ""), "base64"); } catch (e) { return { status: 401 }; }
    if (got.length !== want.length || !timingSafeEqual(got, want)) return { status: 401 };
    let body; try { body = JSON.parse(rawBody.toString("utf8")); } catch (e) { return { status: 400 }; }
    for (const ev of body.events || []) onEvent(ev).catch(e => log("Khanthonews: event " + ev.type + " ผิดพลาด", e.message));
    return { status: 200 };
  }

  // ---------- API สำหรับแอป ----------
  const stats = m => !m.fromApp && divNames().includes(groupDiv(m.groupId));
  const inDays = (days, offset = 0) => { const set = new Set(); for (let i = days - 1; i >= 0; i--) set.add(dayOf(Date.now(), -(i + offset))); return set; };
  const sumBy = (rows, f) => rows.reduce((a, r) => a + f(r), 0);
  const isMedia = r => r.type === "image" || r.type === "video";
  const divisionsOut = () => state.divisions.map(d => ({ id: divId(d.name), name: d.name, sub: d.sub, group: inGroups(d.name).map(g => g.name).filter(Boolean).join(", ") }));

  function bot() {
    const groups = Object.entries(state.groups).filter(([, g]) => g.status === IN && g.role !== PR).map(([groupId, g]) => ({ groupId, ...g }));
    const un = groups.filter(g => g.division === UNREG);
    return {
      groups: groups.length, unregistered: un.map(g => g.name.trim()),
      unregisteredGroups: un.map(g => ({ groupId: g.groupId, name: g.name.trim(), suggest: suggest(g.name) })),
      registeredGroups: groups.filter(g => g.division !== UNREG).map(g => ({ groupId: g.groupId, name: g.name.trim(), division: g.division, sub: !!state.divisions.find(d => d.name === g.division)?.sub })),
      analyzer: ai.status()
    };
  }

  function dashboard(period) {
    const days = PERIOD_DAYS[period], divs = divisionsOut(), names = divs.map(d => d.name);
    const dates = [...inDays(days)], cur = new Set(dates), prev = inDays(days, days);
    const rows = msgs.filter(stats), curRows = rows.filter(r => cur.has(r.t.slice(0, 10))), prevRows = rows.filter(r => prev.has(r.t.slice(0, 10)));
    let slots, slotOf;
    if (days === 1) { slots = []; for (let h = 6; h <= 21; h++) slots.push(pad(h)); slotOf = r => { const h = Number(r.t.slice(11, 13)); return h >= 6 && h <= 21 ? h - 6 : -1; }; }
    else if (days === 7) { slots = dates.map(d => dayLabel(d, false)); slotOf = r => dates.indexOf(r.t.slice(0, 10)); }
    else { slots = []; for (let i = 0; i < dates.length; i += 2) slots.push(String(Number(dates[i].slice(8, 10)))); slotOf = r => Math.floor(dates.indexOf(r.t.slice(0, 10)) / 2); }
    const heat = divs.map(d => { const counts = slots.map(() => 0); for (const r of curRows) if (groupDiv(r.groupId) === d.name) { const i = slotOf(r); if (i >= 0) counts[i]++; } return { divisionId: d.id, counts }; });
    const total = curRows.length, byDiv = divs.map(d => curRows.filter(r => groupDiv(r.groupId) === d.name));
    const image = curRows.filter(r => r.type === "image").length, video = curRows.filter(r => r.type === "video").length, file = curRows.filter(r => r.type === "file").length, t = total || 1;
    const week = [...inDays(7)];
    const smart = ai.dashboard(dates);
    return {
      ok: true, period, syncedAt: stamp(Date.now()), divisions: divs, bot: bot(),
      kpis: {
        messages: total, messagesPrev: prevRows.length, media: image + video, files: file,
        activeDivisions: byDiv.filter(r => r.length).length, totalDivisions: divs.length,
        quietDivisions: divs.filter((d, i) => byDiv[i].length < Math.max(1, total * 0.04)).map(d => d.id),
        ...smart.kpis
      },
      pulse: smart.pulse, insight: smart.insight, heat: { slots, rows: heat }, events: smart.events,
      trend: { labels: week.map(d => dayLabel(d, true)), messages: week.map(d => rows.filter(r => r.t.startsWith(d)).length), highlights: smart.highlights },
      topics: smart.topics, mix: { text: (total - image - video - file) / t, image: image / t, video: video / t, file: file / t },
      alerts: smart.alerts, pendingEvents: smart.pendingEvents,
      byDivision: divs.map((d, i) => ({ divisionId: d.id, messages: byDiv[i].length, image: byDiv[i].filter(r => r.type === "image").length, video: byDiv[i].filter(r => r.type === "video").length, file: byDiv[i].filter(r => r.type === "file").length }))
    };
  }

  function division(id) {
    const div = divisionsOut().find(d => d.id === id); if (!div) return { ok: false, error: "division not found" };
    const month = [...inDays(30)], mine = msgs.filter(r => stats(r) && groupDiv(r.groupId) === div.name), today = dayOf(Date.now()), todayRows = mine.filter(r => r.t.startsWith(today));
    const smart = ai.division(div.name, month);
    return { ok: true, division: div, stats: { messages: todayRows.length, media: todayRows.filter(isMedia).length, highlights: smart.highlights, postsThisMonth: 0, members: new Set(mine.filter(r => month.includes(r.t.slice(0, 10))).map(r => r.userId)).size, daily: month.map(d => mine.filter(r => r.t.startsWith(d)).length), postedDays: [] }, events: smart.events };
  }

  async function chat(divisionId, limit) {
    const div = divisionsOut().find(d => d.id === divisionId); if (!div) return { ok: false, error: "division not found" };
    const groups = await Promise.all(inGroups(div.name).map(async g => ({ groupId: g.groupId, name: g.name.trim(), members: configured() ? await memberCount(g.groupId) : 0 })));
    const idset = new Set(groups.map(g => g.groupId));
    const messages = msgs.filter(r => idset.has(r.groupId)).slice(-Math.min(Math.max(limit, 1), 200)).map(r => ({ id: r.id, groupId: r.groupId, time: r.t, sender: r.sender, type: r.type, text: r.text, file: r.file, fromApp: !!r.fromApp, photoId: r.type === "image" && r.media ? r.id : "" }));
    return { ok: true, division: div, groups, messages, quota: configured() ? await quota() : null };
  }

  async function photo(id) {
    const r = msgs.find(x => x.id === id && x.media); if (!r) return { ok: false, error: "photo not found" };
    const file = path.join(MEDIA, r.media), mime = MIME_OF[path.extname(file).slice(1)] || "application/octet-stream";
    return { ok: true, id, mime, data: (await fs.readFile(file)).toString("base64") };
  }

  async function send(body, sender) {
    const text = String(body.text || "").trim();
    if (!text) return { ok: false, error: "empty" }; if (text.length > 2000) return { ok: false, error: "too long" };
    const g = state.groups[String(body.groupId || "")];
    if (!g || g.status !== IN || g.role === PR || g.division === UNREG) return { ok: false, error: "group not found" };
    if (!configured()) return { ok: false, error: "line error" };
    try { await push(String(body.groupId), text); } catch (e) { log("Khanthonews: ส่งไลน์ไม่สำเร็จ", e.message); return { ok: false, error: /→ 429/.test(e.message) ? "quota exceeded" : "line error" }; }
    const rec = { id: "app-" + randomUUID(), t: stamp(Date.now()), groupId: String(body.groupId), userId: "", sender: sender || "Khanthonews (แอป)", type: "text", text, file: "", fromApp: true };
    await addMessage(rec); cache.delete("quota");
    return { ok: true, id: rec.id, time: rec.t };
  }

  /** แจ้งเตือนจากเซ็นเซอร์ WSP เข้าไลน์กลุ่มของกองการประปา (key+ระดับเดียวกันส่งครั้งเดียวใน 6 ชม. · เพดานต่อวัน กันโควตาหมด) */
  async function alert(body) {
    const severity = String(body.severity || ""), key = String(body.key || ""), title = String(body.title || "").trim().slice(0, 200);
    if (!ALERT_LABEL[severity] || !/^[\w:.-]{1,100}$/.test(key) || !title) return { ok: false, error: "bad request" };
    const A = state.alerts, now = Date.now(), sk = `${key}_${severity}`;
    if (A.sent[sk] && now - A.sent[sk] < ALERT_DEDUPE_MS) return { ok: true, skipped: "duplicate" };
    const groups = inGroups(TKT_DIVISION); if (!groups.length) return { ok: false, error: "group not found" };
    if (!configured()) return { ok: false, error: "line error" };
    const today = dayOf(now); if (A.day !== today) { A.day = today; A.count = 0; }
    const cap = Number(state.settings.alertCap) || 20; if (A.count >= cap) return { ok: false, error: "daily limit", cap };
    const lines = [`${ALERT_LABEL[severity]} · ${title}`], message = String(body.message || "").trim().slice(0, 1000);
    if (message) lines.push(message); if (body.node) lines.push("📍 " + String(body.node).slice(0, 80));
    lines.push("🕒 " + stamp(now).slice(0, 16)); if (body.test) lines.push("(ทดสอบระบบ — ข้อมูลจำลอง ไม่ใช่เหตุจริง)");
    const text = lines.join("\n"); let sent = 0;
    for (const g of groups) {
      try { await push(g.groupId, text); } catch (e) { log("Khanthonews: แจ้งเตือนไม่สำเร็จ", e.message); if (/→ 429/.test(e.message)) return { ok: false, error: "quota exceeded", sent }; continue; }
      await addMessage({ id: "tkt-" + randomUUID(), t: stamp(Date.now()), groupId: g.groupId, userId: "", sender: "TKT Water (แจ้งเตือน)", type: "text", text, file: "", fromApp: true }); sent++;
    }
    if (!sent) return { ok: false, error: "line error" };
    A.sent[sk] = now; for (const k of Object.keys(A.sent)) if (now - A.sent[k] > ALERT_DEDUPE_MS) delete A.sent[k];
    A.count++; cache.delete("quota"); await saveState();
    return { ok: true, sent, today: A.count, cap };
  }

  /** ตัวจัดการ API: คืน { status, json } — access = { khanthonews: ใช้แอปได้ทั้งหมด, tkt: ใช้เฉพาะ action tkt* (ไลน์กลุ่มประปาในหน้ามอนิเตอร์) } ตัดสินที่ local-server */
  async function api(method, p, body, access) {
    await whenReady();
    const tkt = /^tkt/.test(p.action || "");
    if (!(access.khanthonews || (tkt && access.tkt))) return { status: 403, json: { ok: false, error: "forbidden" } };
    try {
      if (method === "GET") switch (p.action) {
        case "ping": return { json: { ok: true, syncedAt: stamp(Date.now()), configured: configured() } };
        case "dashboard": return { json: dashboard(PERIOD_DAYS[p.period] ? p.period : "today") };
        case "division": return { json: division(String(p.division || "")) };
        case "chat": return { json: await chat(String(p.division || ""), Number(p.limit) || 60) };
        case "photo": return { json: await photo(String(p.id || "")) };
        case "alerts": return { json: { ok: true, alerts: ai.alerts() } };
        case "newsletter": return { json: ai.newsletter(p) };
        case "tktChat": { const d = divisionsOut().find(x => x.name === TKT_DIVISION); return { json: d ? await chat(d.id, Number(p.limit) || 60) : { ok: false, error: "division not found" } }; }
        case "tktPhoto": { const r = msgs.find(x => x.id === String(p.id || "")); return { json: r && groupDiv(r.groupId) === TKT_DIVISION ? await photo(r.id) : { ok: false, error: "photo not found" } }; }
        default: return { json: { ok: false, error: "unknown action" } };
      }
      if (method === "POST") switch (p.action) {
        case "send": return { json: await send(body) };
        case "register": return { json: register(String(body.groupId || ""), body.division, !!body.sub) };
        case "alert": case "analyze": case "autoAnalyze": case "draft": case "newsletterBuild": return { json: await ai.action(p.action, body) };
        case "tktSend": { const g = state.groups[String(body.groupId || "")]; return { json: g && g.division === TKT_DIVISION ? await send(body, "TKT Water (แอป)") : { ok: false, error: "group not found" } }; }
        case "tktAlert": return { json: await alert(body) };
        default: return { json: { ok: false, error: "unknown action" } };
      }
    } catch (e) { log("Khanthonews: " + p.action + " ผิดพลาด", e.stack || e.message); return { json: { ok: false, error: "server error" } }; }
    return { status: 405, json: { ok: false, error: "method not allowed" } };
  }

  /** ไฟล์ต้นฉบับของข้อความ (สำหรับ /api/khn/media/<id>) */
  async function mediaFile(id) {
    await whenReady();
    const r = msgs.find(x => x.id === id && x.media); if (!r) return null;
    const file = path.join(MEDIA, r.media); if (!file.startsWith(MEDIA + path.sep)) return null;
    return { data: await fs.readFile(file), mime: MIME_OF[path.extname(file).slice(1)] || "application/octet-stream", name: path.basename(file), inline: r.type === "image" || r.type === "video" };
  }

  /** รูปย่อให้ AI ดู: Windows ย่อเหลือด้านยาว size · เครื่องอื่นส่งต้นฉบับถ้าเล็กพอ */
  async function thumbnail(media, size) {
    const file = path.join(MEDIA, media), mime = MIME_OF[path.extname(file).slice(1)];
    if (!/^image\//.test(mime || "")) return null;
    const out = file + ".thumb";
    try {
      if (process.platform === "win32" && /\.(jpg|png)$/.test(file)) {
        const run = shrinking.then(() => resize(file, out, size)); shrinking = run.catch(() => {}); await run;
        return { mime: "image/jpeg", base64: (await fs.readFile(out)).toString("base64") };
      }
      const data = await fs.readFile(file);
      return data.length <= 3 * 1024 * 1024 ? { mime, base64: data.toString("base64") } : null;
    } catch (e) { log("Khanthonews: ทำรูปย่อไม่สำเร็จ", e.message.split("\n")[0]); return null; }
    finally { await fs.rm(out, { force: true }); }
  }

  ai = createKhnAi({ env, log, dir: ROOT, settings: () => state.settings, messages: () => msgs, divisions: divisionsOut, divisionOf: groupDiv, push, prGroupId, stamp, dayOf, thumbnail });
  whenReady().catch(e => log("Khanthonews: เริ่มระบบไม่สำเร็จ", e.message));   // ให้รอบวิเคราะห์อัตโนมัติทำงานต่อหลังรีสตาร์ต

  return { webhook, api, mediaFile, configured, whenReady, _state: () => state };
}
