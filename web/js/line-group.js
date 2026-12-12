/**
* TKT Water Smart System - ไลน์กลุ่มกองการประปา (ผ่านบอท Khanthonews ที่อยู่ในเซิร์ฟเวอร์ TKT เอง — tools/khanthonews.mjs)
 *
 * เรียก /api/khn ของเซิร์ฟเวอร์เดียวกันด้วยล็อกอินของ TKT (แอดมิน/ผู้บริหาร) ไม่ต้องตั้งที่อยู่หรือ token — เห็นเฉพาะกลุ่มของกองการประปา
 *   GET  ?action=tktChat   → ข้อความล่าสุด + กลุ่ม + โควตา
 *   POST ?action=tktSend   → ส่งข้อความเข้ากลุ่ม
 *   POST ?action=tktAlert  → ส่งแจ้งเตือน WSP (กันส่งซ้ำ + จำกัดจำนวนต่อวัน)
 *
 * ค่าที่จำในเครื่องนี้ (localStorage): เปิด/ปิดส่งแจ้งเตือนอัตโนมัติเท่านั้น
 * ส่งเข้ากลุ่มนับโควตา LINE OA ตามจำนวนสมาชิกกลุ่ม (แพ็กเกจฟรี ~300 ข้อความ/เดือน)
 */

window.TKTLine = (() => {
  const STORE = "tkt.line.v1";   // { autoNotify }
  const POLL_MS = 20000;
  const ERRORS = {
    forbidden: "ไม่มีสิทธิ์ใช้ไลน์กลุ่ม (เฉพาะแอดมินและผู้บริหาร) หรือหมดเวลาล็อกอิน — โหลดหน้านี้ใหม่",
    "line error": "ส่งเข้าไลน์ไม่สำเร็จ — ตรวจว่าตั้ง KHN_LINE_TOKEN / KHN_LINE_SECRET ในเซิร์ฟเวอร์แล้ว",
    "quota exceeded": "โควตาข้อความ LINE เดือนนี้หมดแล้ว",
    "daily limit": "ส่งแจ้งเตือนครบจำนวนสูงสุดของวันนี้แล้ว (ตั้งได้ที่ settings.alertCap ใน data/khn/state.json ของเซิร์ฟเวอร์)",
    "group not found": "ไม่พบไลน์กลุ่มของกองการประปา — ตรวจว่าบอทยังอยู่ในกลุ่มและลงทะเบียนกองแล้ว (พิมพ์ /ลงทะเบียน กองการประปา ในกลุ่ม)",
    "division not found": "ยังไม่มีกองการประปาในรายชื่อกอง",
    "too long": "ข้อความยาวเกิน 2,000 ตัวอักษร",
    empty: "ยังไม่ได้พิมพ์ข้อความ"
  };

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let cfg = load();
  let chat = null;          // ผลล่าสุดของ tktChat
  let groupId = null;       // กลุ่มที่เลือกส่ง
  let pollTimer = null;
  let notify = () => {};    // toast ของหน้า WSP
  const photos = new Map(); // "id:size" → data URL | Promise (โหลดรูปละครั้ง แชทวาดใหม่ทุก 20 วินาทีจะไม่โหลดซ้ำ)

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { return {}; }
  }
  function save(next) {
    cfg = { ...cfg, ...next };
    try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch (e) { /* โหมดส่วนตัว: ใช้ได้จนปิดหน้า */ }
  }
  const configured = () => true;   // ไม่ต้องตั้งค่าอะไร: อยู่ในเซิร์ฟเวอร์เดียวกัน
  const errorText = code => ERRORS[code] || `บอทตอบกลับผิดพลาด (${code || "ไม่ทราบสาเหตุ"})`;

  // ---------------------------------------------------------------------------
  // API ของบอท (/api/khn) — ผลอยู่ที่ ok/error · สิทธิ์ไม่พอ/หมดเวลาล็อกอินตอบ 401/403
  // ---------------------------------------------------------------------------
  function endpoint(action, params = {}) {
    const u = new URL("/api/khn", location.origin);
    u.searchParams.set("action", action);
    Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
    return u;
  }

  async function call(action, { params, body } = {}) {
    let res;
    try {
      res = await fetch(endpoint(action, params), body === undefined ? {} : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (res.status === 401 || res.status === 403) return { ok: false, error: "forbidden" };
      return await res.json();
    } catch (e) {
      return { ok: false, error: "network" };
    }
  }

  /** ส่งแจ้งเตือน WSP เข้ากลุ่ม (เรียกจาก wsp-monitor.js) — คืนผลจากบอท */
  async function sendAlert(alert) {
    const res = await call("tktAlert", { body: alert });
    if (res.ok && !res.skipped) loadChat();
    return res;
  }

  // ---------------------------------------------------------------------------
  // UI แท็บ "ไลน์กลุ่มกองการประปา"
  // ---------------------------------------------------------------------------
  function init(opts = {}) {
    notify = opts.toast || notify;
    $("lineAuto").checked = !!cfg.autoNotify;

    $("lineAuto").addEventListener("change", e => {
      save({ autoNotify: e.target.checked });
      notify(e.target.checked
        ? '<i class="fab fa-line"></i> เปิดส่งแจ้งเตือนเข้าไลน์กลุ่มอัตโนมัติแล้ว (เฝ้าระวัง + วิกฤต)'
        : '<i class="fab fa-line"></i> ปิดส่งแจ้งเตือนเข้าไลน์กลุ่มอัตโนมัติแล้ว');
    });
    $("lineGroup").addEventListener("change", e => { groupId = e.target.value; renderMessages(); });
    $("lineSendBtn").addEventListener("click", sendText);
    $("lineMessages").addEventListener("click", e => {
      const b = e.target.closest(".line-photo");
      if (b) openPhoto(b.dataset.photo);
    });
    $("lineText").addEventListener("input", renderCost);

    $("lineChat").hidden = false;
    document.addEventListener("visibilitychange", () => { if (!document.hidden && isOpen()) loadChat(); });
  }

  const isOpen = () => !$("panel-line").hidden;

  /** เรียกเมื่อสลับแท็บ — โหลดแชททุก 20 วินาทีเฉพาะตอนแท็บเปิดอยู่ */
  function setActive(active) {
    clearInterval(pollTimer);
    pollTimer = null;
    if (!active || !configured()) return;
    loadChat();
    pollTimer = setInterval(() => { if (!document.hidden) loadChat(); }, POLL_MS);
  }

  async function loadChat() {
    const res = await call("tktChat", { params: { limit: 60 } });
    if (!res.ok) {
      setStatus(res.error === "network" ? "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ — ตรวจอินเทอร์เน็ต" : errorText(res.error), true);
      $("lineDot").dataset.state = "error";
      return false;
    }
    chat = res;
    if (!chat.groups.some(g => g.groupId === groupId)) groupId = chat.groups[0]?.groupId || null;
    $("lineDot").dataset.state = "ok";
    setStatus("");
    renderChat();
    return true;
  }

  function setStatus(text, isError) {
    const el = $("lineStatus");
    el.textContent = text;
    el.hidden = !text;
    el.classList.toggle("is-error", !!isError);
  }

  function renderChat() {
    const sel = $("lineGroup");
    sel.innerHTML = chat.groups.map(g => `<option value="${esc(g.groupId)}">${esc(g.name)} (${g.members} คน)</option>`).join("");
    sel.value = groupId || "";
    sel.hidden = chat.groups.length < 2;
    $("lineGroupName").textContent = chat.groups.length === 1 ? `${chat.groups[0].name} · ${chat.groups[0].members} คน` : "";
    if (!chat.groups.length) setStatus(errorText("group not found"), true);

    const q = chat.quota;
    $("lineQuota").textContent = q && q.limit ? `โควตาเดือนนี้ ใช้แล้ว ${q.used.toLocaleString()} / ${q.limit.toLocaleString()}` : "";
    renderMessages();
    renderCost();
  }

  function renderMessages() {
    const list = $("lineMessages");
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    const msgs = (chat?.messages || []).filter(m => !groupId || m.groupId === groupId);
    list.innerHTML = msgs.map(m => {
      const fromApp = m.fromApp;
      const isAlert = /แจ้งเตือน/.test(m.sender) && fromApp;
      const link = /^(https?:\/\/|\/api\/khn\/media\/)/.test(m.file) ? m.file : "";
      let body = esc(m.text);
      if (m.type === "image" && m.photoId) {
        const cached = photos.get(`${m.photoId}:400`);
        body = `<button type="button" class="line-photo" data-photo="${esc(m.photoId)}" aria-label="รูปจากไลน์กลุ่ม กดเพื่อดูขนาดใหญ่">
                  ${typeof cached === "string" ? `<img src="${cached}" alt="">` : `<span class="line-photo-wait"><i class="fas fa-image"></i></span>`}
                </button>`;
      } else if (m.type === "image") body = `<i class="fas fa-image"></i> รูป${link ? ` · <a href="${esc(link)}" target="_blank" rel="noopener">เปิดไฟล์</a>` : ""}`;
      else if (m.type === "video") body = `<i class="fas fa-video"></i> วิดีโอ${link ? ` · <a href="${esc(link)}" target="_blank" rel="noopener">เปิดไฟล์</a>` : ""}`;
      else if (link) body += ` · <a href="${esc(link)}" target="_blank" rel="noopener">เปิดไฟล์</a>`;
      return `
        <li class="line-msg${fromApp ? " is-mine" : ""}${isAlert ? " is-alert" : ""}">
          <div class="line-meta">${esc(m.sender)} · ${esc(m.time.slice(5, 16))}</div>
          <div class="line-bubble">${body}</div>
        </li>`;
    }).join("") || `<li class="wsp-empty"><i class="fab fa-line"></i>ยังไม่มีข้อความในกลุ่มที่บอทบันทึกไว้</li>`;
    if (atBottom || !list.dataset.loaded) list.scrollTop = list.scrollHeight;
    list.dataset.loaded = "1";
    loadVisiblePhotos();
  }

  // ---------------------------------------------------------------------------
  // รูปจากไลน์กลุ่ม — เก็บในเซิร์ฟเวอร์ ขอผ่าน tktPhoto (base64)
  // ---------------------------------------------------------------------------
  function photo(id, size) {
    const key = `${id}:${size}`;
    if (!photos.has(key)) {
      photos.set(key, call("tktPhoto", { params: { id, size } }).then(res => {
        if (!res.ok) { photos.delete(key); return null; }   // ลองใหม่รอบหน้า
        const mime = /^image\/[\w.+-]+$/.test(res.mime) ? res.mime : "image/jpeg";
        const url = `data:${mime};base64,${String(res.data).replace(/[^A-Za-z0-9+/=]/g, "")}`;
        photos.set(key, url);
        return url;
      }));
    }
    return Promise.resolve(photos.get(key));
  }

  // โหลดทีละ 3 รูป ไล่จากล่างขึ้นบน (ข้อความล่าสุดอยู่ล่างสุด)
  async function loadVisiblePhotos() {
    const waiting = [...document.querySelectorAll("#lineMessages .line-photo")]
      .filter(b => !b.querySelector("img")).reverse();
    const worker = async () => {
      for (let b = waiting.shift(); b; b = waiting.shift()) {
        const url = await photo(b.dataset.photo, 400);
        const wait = b.querySelector(".line-photo-wait");
        if (url && wait) wait.outerHTML = `<img src="${url}" alt="">`;
        else if (!url && wait) wait.innerHTML = '<i class="fas fa-image"></i> โหลดรูปไม่ได้';
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  async function openPhoto(id) {
    const box = document.createElement("div");
    box.className = "line-lightbox";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "รูปจากไลน์กลุ่ม");
    box.innerHTML = `<button type="button" class="line-lightbox-close" aria-label="ปิด"><i class="fas fa-xmark"></i></button>
                     <div class="line-lightbox-body"><i class="fas fa-spinner fa-spin"></i></div>`;
    const close = () => { box.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = e => { if (e.key === "Escape") close(); };
    box.addEventListener("click", e => { if (e.target === box || e.target.closest(".line-lightbox-close")) close(); });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(box);
    box.querySelector(".line-lightbox-close").focus();
    const url = (await photo(id, 1200)) || (await photo(id, 400));
    box.querySelector(".line-lightbox-body").innerHTML = url ? `<img src="${url}" alt="รูปจากไลน์กลุ่ม">` : "โหลดรูปไม่ได้";
  }

  function renderCost() {
    const g = chat?.groups.find(x => x.groupId === groupId);
    const text = $("lineText").value.trim();
    $("lineSendBtn").disabled = !g || !text;
    $("lineCost").textContent = g ? `ส่ง 1 ครั้งใช้โควตา ${g.members} ข้อความ (นับตามจำนวนสมาชิก)` : "";
  }

  async function sendText() {
    const text = $("lineText").value.trim();
    if (!text || !groupId) return;
    const btn = $("lineSendBtn");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> กำลังส่ง';
    const res = await call("tktSend", { body: { groupId, text } });
    btn.innerHTML = '<i class="fas fa-paper-plane"></i> ส่งเข้ากลุ่ม';
    if (!res.ok) {
      setStatus(res.error === "network" ? "ส่งไม่สำเร็จ — เชื่อมต่อเซิร์ฟเวอร์ไม่ได้" : errorText(res.error), true);
      renderCost();
      return;
    }
    $("lineText").value = "";
    await loadChat();
    const list = $("lineMessages");
    list.scrollTop = list.scrollHeight;
  }

  return {
    init, setActive, sendAlert, errorText,
    configured,
    autoNotify: () => !!cfg.autoNotify
  };
})();
