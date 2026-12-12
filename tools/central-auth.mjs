/**
 * TKT Water — โหมดล็อกอินกลาง (TKT_AUTH=central)
 *
 * ใช้ตอนที่เซิร์ฟเวอร์นี้อยู่ใต้ระบบล็อกอินกลางของเทศบาล (Log in by Toe): ไม่มีบัญชี/รหัสผ่านของตัวเอง
 * ผู้ใช้ล็อกอินที่ระบบกลางครั้งเดียว แล้วเข้าระบบประปาด้วยตั๋ว SSO (ดู Log in by Toe: src/sso.mjs)
 *
 * โค้ดล็อกอินแบบมีบัญชีของตัวเองยังอยู่ครบที่ tools/auth.mjs (โหมดปกติ TKT_AUTH=local หรือไม่ตั้ง)
 * ใช้กับ อปท. อื่นที่นำ "เฉพาะระบบประปา" ไปใช้ — เทศบาลท่าคันโทใช้โหมดนี้ (central) เท่านั้น
 *
 * อินเทอร์เฟซเหมือน createAuth ของ auth.mjs เท่าที่ local-server.mjs ใช้:
 *   load · handle(req,res,url) · currentUser(req) · audit · sameOrigin · selfOrigin · hasUsers · roles
 *   + handlePage(req,res,url) สำหรับ GET /sso/login และ /sso/callback
 *
 * เว็บ:  /sso/login → ระบบกลาง /sso/authorize → /sso/callback?ticket → แลกตั๋วทางหลังบ้าน → คุกกี้เซสชันของเซิร์ฟเวอร์นี้
 * แอป:   POST /api/auth/login {client:"app"} ส่งต่อไปล็อกอินที่ระบบกลาง ได้ token ของระบบกลาง แล้วทุกคำขอ Bearer
 *        ถูกตรวจกับระบบกลางทุก ~60 วินาที (ถอดสิทธิ์/ปิดบัญชีที่กลางแล้วมีผลภายใน 1 นาที)
 */
import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { APP_KEYS, effectiveSystems } from "./apps.mjs";

const COOKIE = "tkt_sess";
const SSO_COOKIE = "tkt_sso";
const IDLE_MS = 4 * 3600_000;
const ABSOLUTE_MS = 12 * 3600_000;
const BEARER_TTL_MS = 60_000;        // ตรวจ Bearer กับระบบกลางซ้ำทุกกี่มิลลิวินาที
const BEARER_STALE_MS = 5 * 60_000;  // ถ้าระบบกลางติดต่อไม่ได้ ใช้ผลเดิมได้ไม่เกินเท่านี้ (เน็ตกระตุก) แล้วต้องตรวจใหม่
const sha256 = s => crypto.createHash("sha256").update(s).digest("hex");
const BEARER_RE = /^Bearer ([A-Za-z0-9_-]{20,64})$/;
const STATE_RE = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * @param {object} o
 * @param {string} o.dataDir
 * @param {Function} o.readBody
 * @param {Function} o.send         (res,status,body,headers) ตอบ JSON
 * @param {Record<string,string>} o.roles
 * @param {string} o.centralInternal  ที่อยู่ระบบกลางทางหลังบ้าน เช่น http://127.0.0.1:8790
 * @param {string} o.centralPublic    ที่อยู่ระบบกลางที่ผู้ใช้เห็น เช่น https://login.thakhantho.com
 * @param {string} o.publicUrl        ที่อยู่ของเซิร์ฟเวอร์นี้ที่ผู้ใช้เห็น (หลายชื่อได้ คั่นจุลภาค — ใช้ชื่อที่ตรงกับ Host ที่เปิดเข้ามา) เช่น https://water.thakhantho.com (ต้องตรงกับที่ลงทะเบียนใน sso-clients.json)
 * @param {string} o.secret           รหัสลับสำหรับแลกตั๋ว (ตรงกับของระบบกลาง)
 * @param {string} [o.clientId]  @param {string} [o.systemKey]
 * @param {(code:string)=>object|undefined} [o.member]
 * @param {boolean} [o.trustProxy]
 * @param {Function} [o.fetchImpl]    ใช้ทดสอบ
 */
export function createCentralAuth({ dataDir, readBody, send, roles, centralInternal, centralPublic, publicUrl, secret, clientId = "tkt-water", systemKey = "tkt-water", member = null, trustProxy = false, fetchImpl = fetch }) {
  for (const [k, v] of Object.entries({ centralInternal, centralPublic, publicUrl, secret })) if (!v) throw new Error(`โหมดล็อกอินกลางต้องตั้งค่า ${k}`);
  const internal = centralInternal.replace(/\/+$/, ""), pub = centralPublic.replace(/\/+$/, "");
  // ที่อยู่ของเซิร์ฟเวอร์นี้ที่ผู้ใช้เห็น: ใส่ได้หลายชื่อ คั่นด้วยจุลภาค (เช่น ช่วงย้ายชื่อโดเมน) — ใช้ชื่อที่ตรงกับ Host ที่ผู้ใช้เปิดเข้ามา · ไม่ตรงเลย = ใช้ชื่อแรก
  const selves = String(Array.isArray(publicUrl) ? publicUrl.join(",") : publicUrl).split(",").map(x => x.trim().replace(/\/+$/, "")).filter(Boolean);
  if (!selves.length) throw new Error("โหมดล็อกอินกลางต้องตั้งค่า publicUrl");
  const hostOf = u => { try { return new URL(u).host.toLowerCase(); } catch (e) { return ""; } };
  const selfFor = req => {
    const h = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
    return selves.find(u => hostOf(u) === h) || selves[0];
  };
  const sessions = new Map();   // sha256(token) → { user, createdAt, lastSeen }
  const bearers = new Map();    // sha256(token) → { user, at }
  const auditFile = path.join(dataDir, "audit-log.jsonl");

  const proto = req => (req.socket.encrypted || (trustProxy && req.headers["x-forwarded-proto"] === "https") ? "https" : "http");
  // ชื่อที่ผู้ใช้เห็นจริงเมื่อมีตัวกลางส่งต่อมา (เช่น www.thakhantho.com → Caddy → Tunnel → เซิร์ฟเวอร์นี้ ซึ่งเห็น Host เป็น water…):
  // เชื่อ X-Forwarded-Host เฉพาะเมื่อมาจากตัวกลางบนเครื่องเดียวกัน (trustProxy) และเป็นหนึ่งในชื่อที่ตั้งไว้ใน publicUrl เท่านั้น
  const publicHost = req => {
    const fwd = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim().toLowerCase();
    return trustProxy && isLoopback(req) && fwd && selves.some(u => hostOf(u) === fwd) ? fwd : req.headers.host;
  };
  const selfOrigin = req => `${proto(req)}://${publicHost(req)}`;
  const sameOrigin = req => !req.headers.origin || req.headers.origin === selfOrigin(req);
  const isLoopback = req => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
  const clientIp = req => {
    if (trustProxy && isLoopback(req)) {
      const h = req.headers["cf-connecting-ip"] || String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
      if (h && h.length <= 64) return h;
    }
    return req.socket.remoteAddress;
  };

  async function audit(action, req, detail = {}, actor = null) {
    const line = { at: new Date().toISOString(), action, actor: actor?.username || null, ip: req ? clientIp(req) || null : null, ...detail };
    try { await fs.appendFile(auditFile, JSON.stringify(line) + "\n"); } catch (e) { console.error("เขียนบันทึกกิจกรรมไม่ได้:", e.message); }
  }

  // เข้าเซิร์ฟเวอร์นี้ได้ = แอดมิน หรือมีสิทธิ์อย่างน้อยหนึ่งแอปของ TKT (tkt-water / tkt-collect / smartwork / khanthonews) — แต่ละแอปตรวจสิทธิ์ของตัวเองอีกชั้น (tools/apps.mjs)
  const canUse = u => !!u && u.active !== false && !u.mustChange && Object.hasOwn(roles, u.role) && (u.role === "admin" || u.role === "director" || u.role === "executive" || (Array.isArray(u.systems) && (u.systems.includes(systemKey) || APP_KEYS.some(k => u.systems.includes(k)))));
  // รูปโปรไฟล์อยู่ที่ระบบกลาง: อวตาร์สำเร็จรูปส่งเป็นรหัส (หน้าเว็บวาดเองด้วย js/avatars.js) · รูปอัปโหลดแปลงเป็นลิงก์เต็มของระบบกลาง
  // (ใช้ได้เมื่อหน้านี้กับระบบกลางอยู่ใต้โดเมนเดียวกัน เช่น *.thakhantho.com เพราะคุกกี้ล็อกอินกลางถูกส่งไปกับรูป) · รูปแบบไม่ตรง = ไม่แสดงรูป
  const avatarOf = u => {
    const a = u && u.avatar;
    if (a && a.type === "preset" && typeof a.id === "string" && /^a\d{2}$/.test(a.id)) return { type: "preset", id: a.id };
    if (a && a.type === "photo" && typeof a.url === "string" && /^\/api\/avatar\/[0-9a-f-]{36}\?v=\d+$/.test(a.url)) return { type: "photo", url: pub + a.url };
    return null;
  };
  // ข้อมูลที่ส่งให้หน้าเว็บ/แอป · ผูกระเบียนผู้ใช้น้ำจากเลขสมาชิก
  // ผู้อำนวยการ = admin ในฝั่ง TKT (เก็บบทบาทจริงไว้ที่ baseRole) — ใช้กับผู้ใช้ที่เก็บในเซสชัน/โทเคนทุกที่
  // บทบาทของระบบกลาง (ผู้ใช้สั่ง 2026-12-10) → บทบาทที่ TKT ใช้ตรวจสิทธิ์: ผู้บริหาร/ผู้อำนวยการ = admin · หัวหน้าฝ่าย = collector (เหมือนเจ้าหน้าที่)
  const ROLE_AS = { director: "admin", executive: "admin", head: "collector" };
  const eff = u => (u && Object.hasOwn(ROLE_AS, u.role) ? { ...u, role: ROLE_AS[u.role], baseRole: u.role } : u);
  const selfUser = u => ({
    // ผู้อำนวยการมีอำนาจเท่าผู้ดูแลระบบ: ฝั่ง TKT ถือเป็น role "admin" ทั้งเซิร์ฟเวอร์และหน้าเว็บ (ทุกแอป ทุกสิทธิ์) · baseRole = บทบาทจริงจากระบบกลาง · ชื่อบทบาทที่แสดงยังเป็น "ผู้อำนวยการ"
    // (การแก้ไข/ลบบัญชีผู้ดูแลระบบถูกกันที่ระบบกลาง Log in by Toe — TKT ไม่มีหน้าจัดการผู้ใช้ในโหมดกลาง)
    id: u.id, username: u.username, displayName: u.displayName, role: u.role, baseRole: u.baseRole || u.role, roleLabel: roles[u.baseRole || u.role] || u.role,
    active: true, mustChange: false, avatar: avatarOf(u), systems: Array.isArray(u.systems) ? effectiveSystems(u) : [], memberCode: u.memberCode || null,
    ...(member && u.memberCode ? { member: member(u.memberCode) || null } : {})
  });

  const parseCookies = req => Object.fromEntries(String(req.headers.cookie || "").split(";").map(s => s.trim().split(/=(.*)/s).slice(0, 2)).filter(p => p[0] && p[1] !== undefined));
  const cookieHeader = (name, value, maxAge, req) => `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${selfFor(req).startsWith("https://") ? "; Secure" : ""}`;
  const bearerOf = req => (req.headers.authorization || "").match(BEARER_RE)?.[1] || null;

  async function central(pathname, { method = "GET", headers = {}, body } = {}) {
    const r = await fetchImpl(internal + pathname, { method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) });
    let json = null; try { json = await r.json(); } catch (e) { /* ไม่ใช่ JSON */ }
    return { status: r.status, json };
  }

  /** ตรวจ Bearer กับระบบกลาง (แคช 60 วินาที) — ถ้าติดต่อไม่ได้ ใช้ผลเดิมได้ไม่เกิน BEARER_STALE_MS */
  async function refreshBearer(token) {
    const key = sha256(token), now = Date.now(), hit = bearers.get(key);
    if (hit && now - hit.at < BEARER_TTL_MS) return;
    try {
      const r = await central("/api/auth/status", { headers: { Authorization: `Bearer ${token}` } });
      const u = r.status === 200 ? r.json?.user : null;
      if (u && canUse(u)) bearers.set(key, { user: eff(u), at: now }); else bearers.delete(key);
    } catch (e) {
      if (hit && now - hit.at > BEARER_STALE_MS) bearers.delete(key);   // ติดต่อกลางไม่ได้นานเกินไป → ไม่เชื่อผลเดิม
    }
  }

  function currentUser(req) {
    const token = bearerOf(req);
    if (token) {
      const hit = bearers.get(sha256(token));
      return hit && Date.now() - hit.at < BEARER_STALE_MS ? hit.user : null;
    }
    if (!sameOrigin(req)) return null;   // คุกกี้ไม่นับกับคำขอข้ามที่มา
    const t = parseCookies(req)[COOKIE];
    if (!t || !/^[A-Za-z0-9_-]+$/.test(t)) return null;
    const key = sha256(t), s = sessions.get(key), now = Date.now();
    if (!s) return null;
    if (now - s.lastSeen > IDLE_MS || now - s.createdAt > ABSOLUTE_MS) { sessions.delete(key); return null; }
    s.lastSeen = now;
    return s.user;
  }

  const gone = res => send(res, 410, { ok: false, error: "บัญชีผู้ใช้จัดการที่ระบบล็อกอินกลางของเทศบาล", central: pub });

  async function handle(req, res, url) {
    const p = url.pathname;
    if (!(p.startsWith("/api/auth/") || p.startsWith("/api/admin/") || p.startsWith("/api/avatar/") || p === "/api/auth")) {
      // เส้นอื่น: เตรียมผลตรวจ Bearer ให้ currentUser() (ซึ่งทำงานแบบ sync) แล้วปล่อยให้ local-server จัดการต่อ
      const t = bearerOf(req);
      if (t) await refreshBearer(t);
      return false;
    }
    const t = bearerOf(req);
    if (t && p === "/api/auth/status") await refreshBearer(t);

    if (p === "/api/auth/status" && req.method === "GET") {
      const u = currentUser(req);
      return send(res, 200, { ok: true, needsSetup: false, canSetup: false, registration: false, codeEntry: false, central: { loginUrl: "/sso/login" }, user: u ? selfUser(u) : null }), true;
    }
    if (p === "/api/auth/login" && req.method === "POST") {
      let body = null; try { body = JSON.parse(await readBody(req, 4096)); } catch (e) { /* ว่าง */ }
      if (!body || body.client !== "app") return send(res, 400, { ok: false, error: "ใช้ล็อกอินกลางของเทศบาล", loginUrl: "/sso/login" }), true;
      // แอปมือถือ: ส่งต่อไปล็อกอินที่ระบบกลาง (รหัสผ่านไม่ถูกเก็บ/บันทึกที่นี่) แล้วใช้ token ของระบบกลาง
      let r;
      try {
        r = await central("/api/auth/login", { method: "POST", headers: { "X-Forwarded-For": clientIp(req) || "" }, body: { username: body.username, password: body.password, client: "app" } });
      } catch (e) { return send(res, 502, { ok: false, error: "ติดต่อระบบล็อกอินกลางไม่ได้" }), true; }
      if (r.status !== 200 || !r.json?.ok) return send(res, r.status >= 400 && r.status < 600 ? r.status : 401, { ok: false, error: r.json?.error || "เข้าสู่ระบบไม่สำเร็จ" }), true;
      const u = r.json.user;
      if (!canUse(u)) {
        try { await central("/api/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${r.json.token}` } }); } catch (e) { /* ไม่เป็นไร */ }
        await audit("login_denied", req, { username: u?.username, reason: u?.mustChange ? "must_change" : "no_access" });
        return send(res, 403, { ok: false, error: u?.mustChange ? "ต้องเปลี่ยนรหัสผ่านที่ระบบล็อกอินกลางก่อน" : "บัญชีนี้ยังไม่มีสิทธิ์ใช้ระบบประปา" }), true;
      }
      bearers.set(sha256(r.json.token), { user: eff(u), at: Date.now() });
      await audit("login", req, { via: "app", role: u.role, systems: u.systems }, u);
      return send(res, 200, { ok: true, user: selfUser(eff(u)), token: r.json.token }), true;
    }
    if (p === "/api/auth/logout" && req.method === "POST") {
      const cookieTok = parseCookies(req)[COOKIE];
      if (cookieTok) sessions.delete(sha256(cookieTok));
      if (t) { bearers.delete(sha256(t)); try { await central("/api/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${t}` } }); } catch (e) { /* ไม่เป็นไร */ } }
      return send(res, 200, { ok: true }, { "Set-Cookie": cookieHeader(COOKIE, "", 0, req) }), true;
    }
    return gone(res), true;
  }

  /** GET /sso/login · /sso/callback — คืน true ถ้าจัดการแล้ว */
  async function handlePage(req, res, url) {
    if (req.method !== "GET" || !url.pathname.startsWith("/sso/")) return false;
    const redirect = (loc, extra = {}) => { res.writeHead(302, { Location: loc, "Cache-Control": "no-store", ...extra }); res.end(); return true; };
    if (url.pathname === "/sso/login") {
      const next = url.searchParams.get("next") || "/";
      const safeNext = /^\/(?![/\\])/.test(next) && !next.startsWith("/sso/") && next.length <= 300 ? next : "/";
      const state = crypto.randomBytes(24).toString("base64url");
      return redirect(`${pub}/sso/authorize?client=${encodeURIComponent(clientId)}&return=${encodeURIComponent(selfFor(req) + (req.basePath || "") + "/sso/callback")}&state=${state}`,
        { "Set-Cookie": cookieHeader(SSO_COOKIE, `${state}.${Buffer.from(safeNext).toString("base64url")}`, 600, req) });
    }
    if (url.pathname === "/sso/callback") {
      const clear = cookieHeader(SSO_COOKIE, "", 0, req);
      const [state, nextB64] = String(parseCookies(req)[SSO_COOKIE] || "").split(".");
      const ticket = url.searchParams.get("ticket") || "", gotState = url.searchParams.get("state") || "";
      if (!STATE_RE.test(state || "") || state !== gotState || !/^[A-Za-z0-9_-]{16,128}$/.test(ticket)) return redirect("/login.html?error=sso", { "Set-Cookie": clear });
      let r;
      try { r = await central("/api/sso/redeem", { method: "POST", headers: { "X-SSO-Secret": secret }, body: { ticket, client: clientId } }); } catch (e) { return redirect("/login.html?error=central", { "Set-Cookie": clear }); }
      const u = r.status === 200 ? r.json?.user : null;
      if (!u || !canUse(u)) { await audit("login_denied", req, { reason: u ? (u.mustChange ? "must_change" : "no_access") : "sso", username: u?.username, role: u?.role, systems: u?.systems }); return redirect("/login.html?error=sso", { "Set-Cookie": clear }); }
      const token = crypto.randomBytes(32).toString("base64url"), now = Date.now();
      for (const [k, s] of sessions) if (now - s.createdAt > ABSOLUTE_MS) sessions.delete(k);
      sessions.set(sha256(token), { user: eff(u), createdAt: now, lastSeen: now });
      let next = "/";
      try { const n = Buffer.from(nextB64 || "", "base64url").toString(); if (/^\/(?![/\\])/.test(n) && !n.startsWith("/sso/")) next = n; } catch (e) { /* ใช้ค่าเริ่มต้น */ }
      await audit("login", req, { via: "sso", role: u.role, systems: u.systems }, u);   // บทบาท+ระบบที่ได้รับ ณ ตอนล็อกอิน (ไว้ไล่สาเหตุเมื่อผู้ใช้เข้าแอปไม่ได้)
      res.writeHead(302, { Location: next, "Cache-Control": "no-store", "Set-Cookie": [cookieHeader(COOKIE, token, ABSOLUTE_MS / 1000, req), clear] });
      res.end();
      return true;
    }
    return false;
  }

  return { load: async () => { await fs.mkdir(dataDir, { recursive: true }); }, handle, handlePage, currentUser, audit, selfOrigin, sameOrigin, roles, hasUsers: () => true };
}
