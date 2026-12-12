/**
 * Log in by Toe — ล็อกอินครั้งเดียวให้ระบบอื่นของเทศบาล (SSO แบบตั๋วใช้ครั้งเดียว)
 *
 *   1) ระบบปลายทางส่งผู้ใช้มา  GET /sso/authorize?client=<id>&return=<URL>&state=<สุ่ม>
 *        - ไม่ได้ล็อกอิน → ไปหน้าล็อกอินก่อน แล้วกลับมาต่อ
 *        - ล็อกอินแล้วแต่ไม่มีสิทธิ์ระบบนั้น (user.systems ไม่มี และไม่ใช่ admin) → หน้า "ไม่มีสิทธิ์"
 *        - ผ่าน → ออก "ตั๋ว" อายุ 60 วินาที ใช้ได้ครั้งเดียว แล้วส่งกลับไป return?ticket=…&state=…
 *   2) ระบบปลายทางแลกตั๋วทางหลังบ้าน  POST /api/sso/redeem { ticket, client }  + หัว X-SSO-Secret
 *        → { ok, user: { id, username, displayName, role, roleLabel, memberCode, systems } }
 *
 * ความปลอดภัย: return ต้องขึ้นต้นด้วย URL https ที่ลงทะเบียนไว้ใน config/sso-clients.json (กัน open redirect) ·
 * แลกตั๋วต้องมีรหัสลับของระบบนั้น (ตัวแปรสภาพแวดล้อมที่ชื่อระบุในไฟล์) · ค่าเริ่มต้น: ห้ามมาจากอินเทอร์เน็ต (มีหัว X-Forwarded-For/CF-* = ปฏิเสธ)
 *   ระบบปลายทางที่อยู่คนละเครื่องกับระบบกลาง (เช่น เซิร์ฟเวอร์ที่เทศบาล) ตั้ง "allowRemote": true ในรายการของระบบนั้น (ใช้รหัสลับ "แยกเฉพาะ" ของตัวเอง ส่งผ่าน HTTPS):
 *   แลกตั๋วผ่านอินเทอร์เน็ตได้ แต่จำกัดความถี่ต่อที่อยู่ IP (60 ครั้ง/นาที) และถ้าผิดพลาดซ้ำ (รหัสผิด/ตั๋วใช้ไม่ได้) 10 ครั้งใน 10 นาที = ปิดรับจาก IP นั้น 10 นาที
 * เปรียบเทียบรหัสลับแบบเวลาคงที่ · ตั๋วเก็บในหน่วยความจำ (รีสตาร์ต = ตั๋วเดิมใช้ไม่ได้ ไม่เป็นไร อายุสั้น)
 */
import crypto from "node:crypto";

const TICKET_TTL_MS = 60_000;
const STATE_RE = /^[A-Za-z0-9_-]{8,128}$/;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/**
 * @param {object} o
 * @param {object} o.auth      โมดูลบัญชี (ต้องมี currentUser, canUse, ssoUser, audit)
 * @param {Record<string,{system:string, returnPrefixes:string[], secretEnv:string}>} o.clients
 * @param {Function} o.send    (res,status,body,headers) ตอบ JSON
 * @param {Function} o.redirect (res,location)
 * @param {Function} o.readBody (req) → Promise<string>
 * @param {Record<string,string>} o.securityHeaders
 * @param {NodeJS.ProcessEnv} [o.env]
 */
export function createSso({ auth, clients = {}, send, redirect, readBody, securityHeaders = {}, env = process.env }) {
  const tickets = new Map();   // ticket → { userId, client, exp }
  const remoteGate = new Map();   // ip → { hits:[เวลา…], fails:n, failSince, until }   (เฉพาะการแลกตั๋วระยะไกล)
  const REMOTE = { perMinute: 60, maxFails: 10, failWindowMs: 10 * 60_000, blockMs: 10 * 60_000 };
  const remoteIp = req => String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || "").split(",")[0].trim().slice(0, 64) || "?";
  function gateOpen(ip, now) {
    if (remoteGate.size > 5000) for (const [k, g] of remoteGate) if (g.until < now && now - (g.failSince || 0) > REMOTE.failWindowMs && !g.hits.length) remoteGate.delete(k);
    const g = remoteGate.get(ip) || { hits: [], fails: 0, failSince: 0, until: 0 };
    remoteGate.set(ip, g);
    if (g.until > now) return null;
    g.hits = g.hits.filter(t => now - t < 60_000);
    if (g.hits.length >= REMOTE.perMinute) return null;
    g.hits.push(now);
    return g;
  }
  function gateFail(g, now) {
    if (now - g.failSince > REMOTE.failWindowMs) { g.failSince = now; g.fails = 0; }
    if (++g.fails >= REMOTE.maxFails) { g.until = now + REMOTE.blockMs; g.fails = 0; }
  }
  const gc = now => { for (const [k, t] of tickets) if (t.exp < now) tickets.delete(k); };

  const secretOf = c => (c && c.secretEnv ? env[c.secretEnv] || "" : "");
  const safeEq = (a, b) => {
    const x = crypto.createHash("sha256").update(String(a)).digest(), y = crypto.createHash("sha256").update(String(b)).digest();
    return crypto.timingSafeEqual(x, y);
  };
  const validReturn = (c, ret) => {
    let u;
    try { u = new URL(ret); } catch (e) { return false; }
    if (u.protocol !== "https:" || u.username || u.password || u.hash) return false;
    return (c.returnPrefixes || []).some(p => typeof p === "string" && p.startsWith("https://") && u.href.startsWith(p));
  };
  const page = (res, status, title, msg, link) => {
    res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...securityHeaders });
    res.end(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<link rel="stylesheet" href="/css/app.css"><body><main class="auth-shell"><section class="auth-card"><h1>${esc(title)}</h1><p class="sub">${esc(msg)}</p>${link ? `<p class="center mt"><a href="${esc(link[0])}">${esc(link[1])}</a></p>` : ""}</section></main></body></html>`);
  };

  // client.system เป็นคีย์เดียว หรือรายการคีย์ (ระบบปลายทางที่มีหลายแอป เช่น TKT) — มีสิทธิ์อย่างน้อยหนึ่งแอปก็เข้าได้ · แต่ละแอปตรวจสิทธิ์ของตัวเองอีกชั้น
  const canEnter = (u, sys) => (Array.isArray(sys) ? sys : [sys]).some(k => auth.canUse(u, k));

  /** GET /sso/authorize */
  function authorize(req, res, url) {
    const id = url.searchParams.get("client") || "", ret = url.searchParams.get("return") || "", state = url.searchParams.get("state") || "";
    const c = Object.hasOwn(clients, id) ? clients[id] : null;
    if (!c || !secretOf(c)) return page(res, 400, "ไม่รู้จักระบบปลายทาง", "ลิงก์นี้ไม่ถูกต้อง ให้กลับไปเริ่มเข้าสู่ระบบจากหน้าของระบบนั้นใหม่", ["/", "ไปหน้าแรก"]);
    if (!validReturn(c, ret) || !STATE_RE.test(state)) return page(res, 400, "ลิงก์ไม่ถูกต้อง", "ปลายทางที่ขอกลับไปไม่ได้ลงทะเบียนไว้", ["/", "ไปหน้าแรก"]);
    const user = auth.currentUser(req);
    if (!user) return redirect(res, `/login.html?next=${encodeURIComponent(url.pathname + url.search)}`);
    if (user.mustChange) return redirect(res, `/account.html?next=${encodeURIComponent(url.pathname + url.search)}`);   // รหัสชั่วคราวต้องเปลี่ยนก่อน แล้วพากลับมาออกตั๋วต่อ (ไม่งั้นผู้ใช้ค้างอยู่หน้าบัญชี)
    if (!canEnter(user, c.system)) {
      auth.audit("sso_denied", req, { client: id }, user);
      return page(res, 403, "ยังไม่มีสิทธิ์ใช้ระบบนี้", "บัญชีของคุณยังไม่ได้รับสิทธิ์ ให้ผู้ดูแลระบบกำหนดสิทธิ์ให้ หรือใส่รหัสสิทธิ์ที่หน้าบัญชีของฉัน", ["/portal.html", "กลับไปหน้า ระบบของฉัน"]);
    }
    const now = Date.now();
    gc(now);
    const ticket = crypto.randomBytes(24).toString("base64url");
    tickets.set(ticket, { userId: user.id, client: id, exp: now + TICKET_TTL_MS });
    auth.audit("sso_issue", req, { client: id }, user);
    redirect(res, ret + (ret.includes("?") ? "&" : "?") + `ticket=${ticket}&state=${encodeURIComponent(state)}`);
  }

  /** POST /api/sso/redeem — เรียกจากเซิร์ฟเวอร์ปลายทางเท่านั้น */
  async function redeem(req, res) {
    if (req.method !== "POST") return send(res, 405, { ok: false, error: "method not allowed" });
    // มาจากอินเทอร์เน็ตผ่าน proxy จะมีหัวเหล่านี้ — ทางหลังบ้านต่อเข้าพอร์ตตรง ๆ จึงไม่มี
    const viaProxy = !!(req.headers["x-forwarded-for"] || req.headers["cf-connecting-ip"] || req.headers["x-real-ip"]);
    let body = null;
    try { body = JSON.parse(await readBody(req, 4096)); } catch (e) { /* ว่าง */ }
    const id = body && typeof body.client === "string" ? body.client : "";
    const c = Object.hasOwn(clients, id) ? clients[id] : null;
    if (viaProxy && !(c && c.allowRemote === true)) return send(res, 403, { ok: false, error: "forbidden" });   // ระบบที่ไม่ได้เปิด allowRemote: ห้ามจากอินเทอร์เน็ตเด็ดขาด
    const now = Date.now();
    let gate = null;
    if (viaProxy) {
      gate = gateOpen(remoteIp(req), now);
      if (!gate) return send(res, 429, { ok: false, error: "too many requests" }, { "Retry-After": "600" });
    }
    const fail = (status, error) => { if (gate) gateFail(gate, now); return send(res, status, { ok: false, error }); };
    const secret = c ? secretOf(c) : "";
    if (!c || !secret || !safeEq(req.headers["x-sso-secret"] || "", secret)) return fail(403, "forbidden");
    const t = typeof body.ticket === "string" ? tickets.get(body.ticket) : null;
    if (t) tickets.delete(body.ticket);   // ใช้ได้ครั้งเดียวไม่ว่าสำเร็จหรือไม่
    if (!t || t.client !== id || t.exp < now) return fail(400, "invalid ticket");
    const user = auth.userById(t.userId);
    if (!user || !canEnter(user, c.system)) return fail(403, "forbidden");
    auth.audit("sso_redeem", req, { client: id }, user);
    send(res, 200, { ok: true, user: auth.ssoUser(user) });
  }

  return { authorize, redeem };
}
