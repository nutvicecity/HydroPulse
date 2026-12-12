/**
 * TKT Water Smart System - กล้องอ่านเลขมิเตอร์ (แอปเจ้าหน้าที่)
 *
 *   TKTMeterCam.open({ onResult({ digits, confidence, photo }) })
 *
 * ขั้นตอน: เปิดกล้องหลังเต็มจอ → เล็งช่องตัวเลขให้อยู่ในกรอบ → เมื่อภาพนิ่งและคมต่อเนื่อง ~1 วินาที ตัดเฉพาะกรอบส่ง POST /api/meter-read
 * (AI ฝั่งเซิร์ฟเวอร์ — คีย์ไม่อยู่ในแอป) → อ่านได้มั่นใจ = ปิดกล้องเองแล้วส่งตัวเลขกลับ · อ่านไม่ชัด = ลองใหม่เอง (สูงสุด 4 ครั้ง)
 * ปุ่มชัตเตอร์ = ถ่ายเอง · ไม่มีกล้อง/ไม่ได้รับสิทธิ์ = ให้เลือกถ่ายจากแอปกล้องของเครื่องแทน · เจ้าหน้าที่ต้องเห็นรูปที่ AI อ่านและแก้เลขได้เสมอ
 * ส่งรูปเฉพาะตอนกำลังอ่านเท่านั้น (ไม่เก็บรูปไว้ที่ไหน) · ต้องมีอินเทอร์เน็ต — ไม่มีสัญญาณให้พิมพ์เลขเอง
 */

window.TKTMeterCam = (() => {
  const TICK_MS = 350;
  const STEADY_TICKS = 3;          // นิ่ง+คมต่อเนื่องกี่รอบก่อนส่งอ่าน (~1 วินาที)
  const MAX_AUTO_TRIES = 4;
  const MOTION_MAX = 7;            // ผลต่างพิกเซลเฉลี่ย (0-255) ระหว่างสองเฟรม — เกินนี้ถือว่ากล้องขยับ
  const SHARP_MIN = 25;            // ความแปรปรวนของ Laplacian — ต่ำกว่านี้ถือว่าเบลอ/ไม่มีรายละเอียดให้อ่าน
  const SEND_W = 1280;             // ความกว้างรูปที่ส่ง (px)
  const GUIDE = { w: 0.88, aspect: 2.2 };   // กรอบเล็ง: กว้าง 88% ของภาพ อัตราส่วน กว้าง:สูง

  let session = null;

  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const api = () => (window.TKTConfig ? window.TKTConfig.base() : "") + "/api/meter-read";

  // กรอบเล็งบนหน้าจอ → พื้นที่ในเฟรมวิดีโอจริง (วิดีโอแสดงแบบ object-fit: cover จึงถูกขยาย/ตัดขอบ ต้องแปลงพิกัดให้ตรงกับที่ผู้ใช้เห็น)
  function guideRect(s) {
    const v = s.video, vw = v.videoWidth, vh = v.videoHeight;
    const vr = v.getBoundingClientRect(), gr = s.guide.getBoundingClientRect();
    const k = Math.max(vr.width / vw, vr.height / vh);
    const ox = (vw * k - vr.width) / 2, oy = (vh * k - vr.height) / 2;
    const x = Math.max(0, (gr.left - vr.left + ox) / k), y = Math.max(0, (gr.top - vr.top + oy) / k);
    return { x, y, w: Math.min(vw - x, gr.width / k), h: Math.min(vh - y, gr.height / k) };
  }

  function grab(video, rect, outW) {
    const outH = Math.round(outW * rect.h / rect.w);
    const c = document.createElement("canvas");
    c.width = outW; c.height = outH;
    c.getContext("2d", { willReadFrequently: true }).drawImage(video, rect.x, rect.y, rect.w, rect.h, 0, 0, outW, outH);
    return c;
  }

  // ภาพเล็กขาวดำไว้เทียบเฟรม (ขยับไหม) และวัดความคม (Laplacian variance)
  function measure(video, rect, prev) {
    const W = 96, c = grab(video, rect, W), H = c.height;
    const px = c.getContext("2d").getImageData(0, 0, W, H).data;
    const g = new Float32Array(W * H);
    for (let i = 0; i < g.length; i++) g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    let motion = 255;
    if (prev && prev.length === g.length) {
      let s = 0;
      for (let i = 0; i < g.length; i++) s += Math.abs(g[i] - prev[i]);
      motion = s / g.length;
    }
    let sum = 0, sum2 = 0, n = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - W] - g[i + W];
      sum += l; sum2 += l * l; n++;
    }
    const sharp = sum2 / n - (sum / n) * (sum / n);
    return { gray: g, motion, sharp };
  }

  function close(reason) {
    if (!session) return;
    const s = session; session = null;
    clearInterval(s.timer);
    if (s.stream) s.stream.getTracks().forEach(t => t.stop());   // ปิดกล้องจริง (ไฟกล้องดับ)
    if (s.inline) {   // โหมดในกรอบ: เก็บกรอบไว้ แค่เอาวิดีโอออกแล้วกลับเป็นภาพรอ
      s.video.remove();
      s.root.classList.remove("is-live");
      s.status.textContent = "กดปุ่มด้านล่างเพื่อเปิดกล้อง"; s.status.dataset.kind = "";
    } else {
      s.root.remove();
      document.body.classList.remove("meter-cam-open");
    }
    if (s.onState) s.onState(false);
    if (reason === "closed" && s.onClose) s.onClose();
  }

  async function sendForReading(canvas) {
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    let res;
    try {
      res = await fetch(api(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: dataUrl.split(",")[1] }) });
    } catch (e) { return { net: true }; }
    let body = null;
    try { body = await res.json(); } catch (e) { /* ไม่ใช่ JSON */ }
    return { status: res.status, body, photo: dataUrl };
  }

  const ERR = {
    ai_not_configured: "ยังไม่เปิดใช้การอ่านด้วย AI บนเซิร์ฟเวอร์ — พิมพ์เลขเอง หรือแจ้งผู้ดูแล",
    ai_busy: "AI ไม่ว่างชั่วคราว — ลองใหม่อีกครั้ง หรือพิมพ์เลขเอง",
    ai_failed: "AI อ่านไม่สำเร็จ — ลองใหม่อีกครั้ง หรือพิมพ์เลขเอง",
    too_many: "ส่งอ่านถี่เกินไป — รอสักครู่แล้วลองใหม่",
    bad_image: "รูปไม่ถูกต้อง — ลองถ่ายใหม่",
    forbidden: "บัญชีนี้ไม่มีสิทธิ์ใช้กล้องอ่านมิเตอร์"
  };

  async function attempt(manual) {
    const s = session;
    if (!s || s.busy) return;
    s.busy = true; s.steady = 0;
    if (s.shutter) s.shutter.disabled = true;
    setStatus("กำลังอ่านตัวเลข…", "busy");
    const rect = guideRect(s);
    const canvas = grab(s.video, rect, Math.min(SEND_W, Math.round(rect.w)));   // ไม่ขยายเกินความละเอียดจริงของกล้อง
    const out = await sendForReading(canvas);
    if (!session || session !== s) return;   // ปิดกล้องไปแล้วระหว่างรอ
    s.busy = false; if (s.shutter) s.shutter.disabled = false;

    if (out.net) { setStatus("ต่อเซิร์ฟเวอร์ไม่ได้ (ไม่มีสัญญาณ?) — ปิดกล้องแล้วพิมพ์เลขเองได้", "warn"); s.tries = MAX_AUTO_TRIES; return; }
    const b = out.body || {};
    if (!b.ok) {
      setStatus(ERR[b.error] || "อ่านไม่สำเร็จ ลองใหม่อีกครั้ง", "warn");
      if (["ai_not_configured", "forbidden"].includes(b.error)) { s.tries = MAX_AUTO_TRIES; s.fatal = true; }
      else s.tries++;
      return;
    }
    s.tries++;
    const good = b.readable && (b.confidence === "high" || (manual && b.confidence === "medium"));
    if (good) {
      const cb = s.onResult;
      close("done");
      cb({ digits: b.digits, confidence: b.confidence, photo: out.photo });
      return;
    }
    setStatus(b.issue ? `อ่านยังไม่ชัด: ${b.issue}` : "อ่านยังไม่ชัด — ขยับให้ช่องตัวเลขอยู่กลางกรอบ ไม่สะท้อนแสง", "warn");
  }

  function setStatus(text, kind) {
    if (!session) return;
    session.status.textContent = text;
    session.status.dataset.kind = kind || "";
  }

  function tick() {
    const s = session;
    if (!s || s.busy || s.fatal || !s.video.videoWidth) return;
    if (s.tries >= MAX_AUTO_TRIES) { return; }   // เลิกส่งเอง: เหลือปุ่มชัตเตอร์ให้ถ่ายเอง
    const m = measure(s.video, guideRect(s), s.prevGray);
    s.prevGray = m.gray;
    s.last = { motion: m.motion, sharp: m.sharp };
    if (m.motion > MOTION_MAX) { s.steady = 0; setStatus("ถือนิ่ง ๆ ให้ช่องตัวเลขอยู่ในกรอบ", ""); return; }
    if (m.sharp < SHARP_MIN) { s.steady = 0; setStatus("ภาพยังไม่คม — ขยับเข้า-ออกให้โฟกัส", ""); return; }
    s.steady++;
    setStatus("นิ่งแล้ว ค้างไว้…", "ok");
    if (s.steady >= STEADY_TICKS) attempt(false);
  }

  /**
   * เปิดกล้อง · คืน Promise เมื่อกล้องพร้อม (หรือเปิดไม่ได้ = ใช้ทางเลือกถ่ายด้วยแอปกล้องของเครื่อง)
   *   open({ box, guide, status, onResult, onState })  box = กรอบในหน้า (.ocr-camera-box) → วิดีโอแสดงในกรอบนั้น ไม่เต็มจอ
   *                                                     guide = กรอบเส้นประที่ต้องเล็ง, status = ข้อความสถานะในกรอบ, onState(true|false) = เปิด/ปิดกล้อง
   *   open({ onResult })                               ไม่ส่ง box = เต็มจอ (แบบเดิม)
   */
  async function open({ onResult, onClose, onState, box, guide: guideEl, status: statusEl } = {}) {
    if (session) return;
    if (navigator.onLine === false) { alert("ไม่มีอินเทอร์เน็ต — อ่านมิเตอร์ด้วย AI ไม่ได้ ให้พิมพ์เลขเอง"); return; }

    const inline = Boolean(box && guideEl && statusEl);
    const video = el("video", inline ? "mcam-video mcam-inline" : "mcam-video"); video.setAttribute("playsinline", ""); video.muted = true; video.autoplay = true;
    let root, guide, status, shutter = null;
    if (inline) {
      root = box; guide = guideEl; status = statusEl;
      box.insertBefore(video, box.firstChild);
      box.classList.add("is-live");
      status.textContent = "กำลังเปิดกล้อง…";
    } else {
      root = el("div", "mcam");
      root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "กล้องอ่านเลขมิเตอร์");
      guide = el("div", "mcam-guide"); guide.style.setProperty("--ar", String(GUIDE.aspect)); guide.style.setProperty("--w", `${GUIDE.w * 100}%`);
      status = el("div", "mcam-status", "กำลังเปิดกล้อง…");
      const top = el("div", "mcam-top", '<span>เล็งช่องตัวเลขมิเตอร์ให้อยู่ในกรอบ</span>');
      const btnClose = el("button", "mcam-close", '<i class="fas fa-times"></i>'); btnClose.type = "button"; btnClose.setAttribute("aria-label", "ปิดกล้อง");
      top.appendChild(btnClose);
      shutter = el("button", "mcam-shutter", ""); shutter.type = "button"; shutter.setAttribute("aria-label", "ถ่ายและอ่านตอนนี้");
      root.append(video, guide, top, status, shutter);
      document.body.appendChild(root);
      document.body.classList.add("meter-cam-open");
      btnClose.addEventListener("click", () => close("closed"));
    }

    session = { root, video, guide, status, shutter, inline, onState, onResult: onResult || (() => {}), onClose, tries: 0, steady: 0, busy: false, prevGray: null, stream: null, timer: null, fatal: false };
    const mine = session;
    if (shutter) shutter.addEventListener("click", () => { if (session === mine) { mine.tries = 0; attempt(true); } });
    if (onState) onState(true);

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("no camera api");
      mine.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (session !== mine) { mine.stream.getTracks().forEach(t => t.stop()); return; }   // ผู้ใช้ปิดระหว่างรออนุญาต
      video.srcObject = mine.stream;
      await video.play().catch(() => {});
      setStatus("ถือนิ่ง ๆ ให้ช่องตัวเลขอยู่ในกรอบ", "");
      mine.timer = setInterval(tick, TICK_MS);
    } catch (e) {
      close("fallback");
      pickPhoto(onResult);   // ไม่มีกล้อง/ไม่ได้รับสิทธิ์: ใช้แอปกล้องของเครื่องแทน
    }
  }

  /** ถ่ายตอนนี้ (ปุ่มชัตเตอร์ของโหมดในกรอบ) */
  function shoot() { if (session && !session.busy) { session.tries = 0; attempt(true); } }

  // ทางเลือก: เลือก/ถ่ายรูปจากแอปกล้องของเครื่อง (ใช้เมื่อเปิดกล้องในแอปไม่ได้) แล้วส่งอ่านเหมือนกัน
  function pickPhoto(onResult) {
    const input = el("input"); input.type = "file"; input.accept = "image/*"; input.setAttribute("capture", "environment");
    input.style.display = "none"; document.body.appendChild(input);
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0]; input.remove();
      if (!file) return;
      try {
        const bmp = await createImageBitmap(file);
        const w = Math.min(SEND_W, bmp.width), h = Math.round(bmp.height * w / bmp.width);
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        c.getContext("2d").drawImage(bmp, 0, 0, w, h);
        const out = await sendForReading(c);
        const b = out.body || {};
        if (out.net) return alert("ต่อเซิร์ฟเวอร์ไม่ได้ — พิมพ์เลขเองได้");
        if (!b.ok) return alert(ERR[b.error] || "อ่านไม่สำเร็จ");
        if (!b.readable) return alert(b.issue ? `อ่านไม่ชัด: ${b.issue}` : "อ่านไม่ชัด ลองถ่ายใหม่");
        (onResult || (() => {}))({ digits: b.digits, confidence: b.confidence, photo: out.photo });
      } catch (e) { alert("เปิดรูปไม่ได้ ลองถ่ายใหม่"); }
    });
    input.click();
  }

  return { open, shoot, close: () => close("closed"), isOpen: () => Boolean(session), _debug: () => session && { tries: session.tries, steady: session.steady, last: session.last } };
})();
