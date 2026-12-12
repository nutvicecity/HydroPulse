/**
 * TKT Water Smart System - ระบบแจ้งอัปเดต (ใช้ได้กับทุกแอป: แอปเจ้าหน้าที่ แอปผู้ใช้น้ำ และหน้าเว็บ)
 *
 *  แอปมือถือ (Capacitor): เทียบรุ่นของตัวเอง (meta tkt-app-build = "รหัสแอป|versionName|versionCode" ฝังตอน build)
 *      กับทะเบียนเวอร์ชันกลาง  GET <updateBase>/api/apps/releases?app=<รหัสแอป>  (ระบบล็อกอินกลาง — สาธารณะ อ่านอย่างเดียว)
 *        - versionCode ล่าสุด > ของเรา        → แถบ "มีเวอร์ชันใหม่" [อัปเดต] [ภายหลัง] (ซ่อน 24 ชม. ถ้ากดภายหลัง)
 *        - versionCode ของเรา < minVersionCode → หน้าจอบังคับอัปเดต (เฉพาะตอนเช็กสำเร็จสด ๆ — ออฟไลน์ไม่ถูกล็อกจนทำงานไม่ได้)
 *      กด [อัปเดต] = เปิดลิงก์ APK ในเบราว์เซอร์ของเครื่อง → แตะไฟล์เพื่อติดตั้งทับ (ข้อมูลในแอป/ข้อมูลที่ค้างซิงก์ไม่หาย
 *      เพราะเป็นแอปเดิม เซ็นด้วยกุญแจเดียวกัน)
 *  หน้าเว็บ (เบราว์เซอร์): เทียบ version ของเซิร์ฟเวอร์ (GET /api/health) กับตอนเปิดหน้า → "ระบบมีเวอร์ชันใหม่" [รีเฟรช]
 *
 *  ตรวจตอนเปิดหน้า (หน่วงเล็กน้อย) · ทุก 6 ชม. (แอป) / 10 นาที (เว็บ) · เมื่อกลับมาเปิดแอปอีกครั้งหลังพักนาน
 *  เช็กไม่ได้ (ไม่มีเน็ต/เซิร์ฟเวอร์ล่ม) = เงียบ ไม่รบกวนการทำงาน
 *  แถบแจ้งเป็นแบบไม่ขวางหน้าจอ (ไม่เด้งทับตอนกำลังกรอกข้อมูล) ยกเว้นหน้าจอบังคับอัปเดต
 *  ตัวฟังก์ชันตัดสินใจ (evaluate) เป็นฟังก์ชันล้วน ทดสอบได้: tools/test-app-update.mjs
 */
window.TKTUpdate = (() => {
  const LS = { dismiss: "tkt.update.dismiss.v1", last: "tkt.update.last.v1" };
  const CHECK_TIMEOUT_MS = 8000;
  const APP_EVERY_MS = 6 * 3600_000, WEB_EVERY_MS = 10 * 60_000;
  const APP_RESUME_MS = 30 * 60_000, WEB_RESUME_MS = 2 * 60_000;
  const DISMISS_MS = 24 * 3600_000;
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ไม่สำคัญ */ } }
  };
  const meta = n => ((document.querySelector(`meta[name="${n}"]`) || {}).content || "");
  const isNative = () => !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());

  /** รุ่นของแอปนี้ จาก meta ที่ build-app.mjs ฝังไว้ ("รหัสแอป|versionName|versionCode") */
  function ownBuild() {
    const [id, name, code] = meta("tkt-app-build").split("|");
    return { id: id || "", name: name || "", code: Number.parseInt(code, 10) || 0 };
  }

  /** ตัดสินใจจากรุ่นของเรากับรุ่นล่าสุดในทะเบียน — ฟังก์ชันล้วน
   *  → { update: มีรุ่นใหม่กว่าไหม, forced: ต้องอัปเดตก่อนใช้ไหม } */
  function evaluate(ownCode, latest) {
    if (!latest || !Number.isInteger(latest.versionCode) || !Number.isInteger(ownCode) || ownCode < 1) return { update: false, forced: false };
    const update = latest.versionCode > ownCode;
    const min = Number.isInteger(latest.minVersionCode) ? latest.minVersionCode : 1;
    return { update, forced: update && ownCode < min };
  }

  const dismissed = code => {
    try { const d = JSON.parse(store.get(LS.dismiss) || "null"); return !!d && d.code === code && Date.now() < d.until; } catch (e) { return false; }
  };

  // ---------------------------------------------------------------------------
  // ส่วนแสดงผล (CSS ฝังเอง ไม่พึ่งไฟล์สไตล์ของหน้า)
  // ---------------------------------------------------------------------------
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function ensureStyle() {
    if (document.getElementById("tktUpdateStyle")) return;
    const st = document.createElement("style");
    st.id = "tktUpdateStyle";
    st.textContent = `
      #tktUpdateBar{position:fixed;left:0;right:0;top:0;z-index:2147483000;display:flex;gap:.6rem;align-items:center;flex-wrap:wrap;padding:max(.55rem,env(safe-area-inset-top)) .8rem .55rem;background:#0b5394;color:#fff;font:600 .85rem/1.35 system-ui,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.3)}
      #tktUpdateBar .txt{flex:1 1 14rem;min-width:0}#tktUpdateBar small{display:block;font-weight:400;opacity:.9}
      #tktUpdateBar button{border:0;border-radius:999px;padding:.4rem .9rem;font:inherit;cursor:pointer}
      #tktUpdateBar .go{background:#ffd166;color:#1b2a3a}#tktUpdateBar .later{background:rgba(255,255,255,.18);color:#fff}
      #tktForce{position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;padding:1.5rem;background:rgba(7,18,36,.94);color:#fff;text-align:center;font:500 1rem/1.5 system-ui,sans-serif}
      #tktForce .card{max-width:24rem}#tktForce h2{margin:.2rem 0 .6rem;font-size:1.3rem}
      #tktForce button{margin-top:1rem;border:0;border-radius:999px;padding:.7rem 1.6rem;background:#ffd166;color:#1b2a3a;font:700 1rem system-ui,sans-serif;cursor:pointer}
      #tktForce .hint{margin-top:.9rem;font-size:.85rem;opacity:.85}`;
    document.head.appendChild(st);
  }
  const remove = id => { const el = document.getElementById(id); if (el) el.remove(); };

  function openApk(url) {
    // ในแอป Capacitor ลิงก์ไปโดเมนอื่นจะถูกส่งให้เบราว์เซอร์ของเครื่องจัดการดาวน์โหลด · ถ้า window.open ใช้ไม่ได้ ใช้การเปลี่ยนหน้าแทน
    try { const w = window.open(url, "_system"); if (w) return; } catch (e) { /* ลองวิธีถัดไป */ }
    location.href = url;
  }
  const installHint = "ดาวน์โหลดเสร็จแล้วแตะไฟล์ APK เพื่อติดตั้งทับ (ถ้าเครื่องถาม ให้อนุญาต \"ติดตั้งจากแหล่งนี้\") ข้อมูลและรายการที่ค้างซิงก์ในแอปไม่หาย";

  function showBar(html, onGo, onLater) {
    ensureStyle(); remove("tktUpdateBar");
    const bar = document.createElement("div");
    bar.id = "tktUpdateBar"; bar.setAttribute("role", "status");
    bar.innerHTML = `<div class="txt">${html}</div><button type="button" class="go">${onGo.label}</button>${onLater ? '<button type="button" class="later">ภายหลัง</button>' : ""}`;
    bar.querySelector(".go").addEventListener("click", onGo.run);
    if (onLater) bar.querySelector(".later").addEventListener("click", onLater);
    document.body.appendChild(bar);
    // แถบสถานะซิงก์ของแอปเจ้าหน้าที่ (#syncBar) อยู่บนสุดอยู่แล้ว — วางแถบอัปเดตต่อใต้มัน ไม่ทับ
    const sb = document.getElementById("syncBar");
    const below = sb && typeof sb.getBoundingClientRect === "function" ? Math.round(sb.getBoundingClientRect().bottom) : 0;
    if (below > 0 && below < 200) bar.style.top = below + "px";
  }

  function presentApp(latest, own, forced) {
    const notes = latest.notes ? `<small>${esc(latest.notes)}</small>` : "";
    const go = () => {
      openApk(latest.url);
      const hint = document.getElementById("tktUpdateHint");
      if (hint) hint.hidden = false;
    };
    if (forced) {
      ensureStyle(); remove("tktForce");
      const ov = document.createElement("div");
      ov.id = "tktForce"; ov.setAttribute("role", "alertdialog"); ov.setAttribute("aria-modal", "true");
      ov.innerHTML = `<div class="card"><h2>ต้องอัปเดตแอปก่อนใช้งาน</h2>
        <p>แอปรุ่นนี้ (${esc(own.name || own.code)}) เก่าเกินไปที่จะใช้งานกับระบบ มีรุ่น <b>${esc(latest.versionName)}</b> พร้อมแล้ว</p>${latest.notes ? `<p>${esc(latest.notes)}</p>` : ""}
        <button type="button" id="tktForceGo">อัปเดตตอนนี้</button>
        <p class="hint" id="tktUpdateHint" hidden>${installHint}</p>
        <p class="hint">รายการที่จดไว้ในเครื่องและยังไม่ได้ซิงก์จะไม่หายเมื่ออัปเดต</p></div>`;
      document.body.appendChild(ov);
      document.getElementById("tktForceGo").addEventListener("click", go);
      return;
    }
    remove("tktForce");
    if (dismissed(latest.versionCode)) return;
    showBar(`มีเวอร์ชันใหม่ ${esc(latest.name || "")} <b>${esc(latest.versionName)}</b>${notes}<small id="tktUpdateHint" hidden>${installHint}</small>`,
      { label: "อัปเดต", run: go },
      () => { store.set(LS.dismiss, JSON.stringify({ code: latest.versionCode, until: Date.now() + DISMISS_MS })); remove("tktUpdateBar"); });
  }

  function presentWeb() {
    showBar("ระบบมีเวอร์ชันใหม่ รีเฟรชหน้านี้เพื่อใช้งานรุ่นล่าสุด<small>งานที่กรอกค้างอยู่ในหน้านี้ให้บันทึกก่อน แล้วค่อยรีเฟรช (รายการที่จดไว้ในเครื่องไม่หาย)</small>",
      { label: "รีเฟรช", run: () => location.reload() }, () => remove("tktUpdateBar"));
  }

  // ---------------------------------------------------------------------------
  // ตัวเช็ก
  // ---------------------------------------------------------------------------
  const updateBase = () => (window.TKTConfig && window.TKTConfig.updateBase ? window.TKTConfig.updateBase() : "");
  const apiBase = () => (window.TKTConfig ? window.TKTConfig.base() : "");
  async function getJson(url) {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), CHECK_TIMEOUT_MS) : null;
    try {
      const r = await fetch(url, { cache: "no-store", ...(ctl ? { signal: ctl.signal } : {}) });
      if (!r.ok) throw new Error(String(r.status));
      return await r.json();
    } finally { if (timer) clearTimeout(timer); }
  }

  let lastCheck = 0, webSeen = null;
  const state = { kind: isNative() ? "app" : "web", update: false, forced: false, latest: null, checkedAt: null };

  /** แอปมือถือ: เทียบกับทะเบียนกลาง */
  async function checkApp() {
    const own = ownBuild();
    if (!own.id || !own.code) return state;   // ไม่ใช่รุ่นที่ build-app ฝังเลขรุ่นไว้ (เช่น ดูตัวอย่างบนเว็บ)
    const base = updateBase();
    if (!base) return state;
    const out = await getJson(`${base}/api/apps/releases?app=${encodeURIComponent(own.id)}`);
    if (!out || !out.ok || !out.latest) return state;
    const ev = evaluate(own.code, out.latest);
    Object.assign(state, ev, { latest: out.latest, checkedAt: Date.now() });
    store.set(LS.last, JSON.stringify({ at: state.checkedAt, id: own.id, latest: out.latest }));
    if (ev.update) presentApp(out.latest, own, ev.forced); else { remove("tktUpdateBar"); remove("tktForce"); }
    return state;
  }

  /** หน้าเว็บ: เทียบ version ของเซิร์ฟเวอร์กับตอนเปิดหน้า */
  async function checkWeb() {
    const out = await getJson(`${apiBase()}/api/health`);
    const v = out && out.version ? String(out.version) : "";
    if (!v) return state;
    if (webSeen === null) { webSeen = v; return state; }
    state.checkedAt = Date.now();
    if (v !== webSeen) { state.update = true; presentWeb(); }
    return state;
  }

  async function check() {
    lastCheck = Date.now();
    try { return await (state.kind === "app" ? checkApp() : checkWeb()); } catch (e) { return state; }   // ไม่มีเน็ต/เซิร์ฟเวอร์ล่ม = เงียบ
  }

  function start() {
    if (window.__TKT_UPDATE_NOAUTO) return;
    const every = state.kind === "app" ? APP_EVERY_MS : WEB_EVERY_MS, resume = state.kind === "app" ? APP_RESUME_MS : WEB_RESUME_MS;
    setTimeout(check, state.kind === "app" ? 4000 : 1500);
    setInterval(check, every);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - lastCheck > resume) check(); });
    window.addEventListener("online", () => { if (Date.now() - lastCheck > 60_000) check(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();

  return { check, evaluate, ownBuild, state, _openApk: openApk };
})();
