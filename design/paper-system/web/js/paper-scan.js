/**
 * TKT Water Smart System - ถ่าย/สแกน "ใบจดมิเตอร์ด้วยมือ" แล้วนำเข้าระบบ (แอปเจ้าหน้าที่)
 *
 *   TKTPaperScan.open({ members })                 เปิดกล้อง (หรือเลือกรูป) → อ่านด้วย TKTPaperReader → หน้าตรวจทาน → บันทึก
 *   TKTPaperScan.review(result, { members, photo }) หน้าตรวจทานอย่างเดียว (ไว้ทดสอบ)
 *
 * ไม่ส่งรูปไปที่ใดเลย: อ่านในเครื่องทั้งหมด (ไม่ต้องมีอินเทอร์เน็ต) · บันทึกลง TKTReadings (ซิงก์เองเมื่อมีสัญญาณ) · ช่อง "เก็บเงินสด" ส่งเป็นรายการรอการเงินยืนยัน (TKTClaims)
 * ทุกแถวต้องผ่านตา: ตัวเลขแก้ได้ แถวที่อ่านไม่ครบ/ขีดซ้ำจะไม่ถูกบันทึกจนกว่าจะแก้ · ไม่เดาเลข
 */
window.TKTPaperScan = (() => {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const baht = n => Number(n).toLocaleString("th-TH");
  const HIGH_USAGE = 150;   // ใช้น้ำเกินนี้ (ลบ.ม./รอบ) ให้เตือนให้ตรวจ

  let cam = null;

  // ------------------------------------------------------------------ กล้อง
  function stopCam() {
    if (!cam) return;
    clearInterval(cam.timer);
    if (cam.stream) cam.stream.getTracks().forEach(t => t.stop());
    cam.root.remove();
    document.body.classList.remove("meter-cam-open");
    cam = null;
  }
  function frameOf(video) {
    const c = document.createElement("canvas");
    c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext("2d", { willReadFrequently: true }).drawImage(video, 0, 0);
    return c;
  }
  const ERR = {
    no_markers: "ไม่พบสี่เหลี่ยมดำครบ 4 มุม — ถ่ายให้เห็นทั้งแผ่น",
    no_qr: "อ่าน QR ไม่ได้ — ถือนิ่ง ๆ ขยับให้โฟกัส ไม่ให้แสงสะท้อน",
    bad_qr: "QR นี้ไม่ใช่ใบจดมิเตอร์ของระบบ (หรือเป็นเวอร์ชันเก่า)"
  };

  function handleResult(res, frame, ctx) {
    if (!res.ok) return false;
    stopCam();
    review(res, { ...ctx, photo: frame });
    return true;
  }

  async function open(ctx) {
    if (cam) return;
    const root = document.createElement("div");
    root.className = "mcam psc";
    root.innerHTML = `<video class="mcam-video" playsinline muted autoplay></video>
      <canvas class="psc-quad"></canvas>
      <div class="mcam-top"><span>ถ่ายให้เห็นทั้งแผ่น + สี่เหลี่ยมดำครบ 4 มุม</span><button type="button" class="mcam-close" aria-label="ปิดกล้อง"><i class="fas fa-times"></i></button></div>
      <div class="mcam-status">กำลังเปิดกล้อง…</div>
      <button type="button" class="psc-file layer-btn"><i class="fas fa-image"></i> เลือกรูปจากเครื่อง</button>
      <button type="button" class="mcam-shutter" aria-label="ถ่ายตอนนี้"></button>`;
    document.body.appendChild(root);
    document.body.classList.add("meter-cam-open");
    const video = root.querySelector("video"), overlay = root.querySelector(".psc-quad"), status = root.querySelector(".mcam-status");
    const say = (t, k) => { status.textContent = t; status.dataset.kind = k || ""; };
    cam = { root, video, stream: null, timer: null, busy: false, steady: 0, last: null };
    const mine = cam;
    root.querySelector(".mcam-close").addEventListener("click", stopCam);

    const attempt = (manual) => {
      if (cam !== mine || mine.busy || !video.videoWidth) return;
      mine.busy = true; say("กำลังอ่านใบจด…", "busy");
      setTimeout(() => {   // ให้ข้อความแสดงก่อนที่การอ่านจะกินเวลา
        if (cam !== mine) return;
        const frame = frameOf(video);
        let res;
        try { res = TKTPaperReader.read(frame); } catch (e) { res = { ok: false, error: "no_markers" }; }
        if (handleResult(res, frame, ctx)) return;
        mine.busy = false; mine.steady = 0;
        say(ERR[res.error] || "อ่านไม่สำเร็จ ลองใหม่", "warn");
      }, 30);
    };
    root.querySelector(".mcam-shutter").addEventListener("click", () => attempt(true));

    const file = document.createElement("input");
    file.type = "file"; file.accept = "image/*"; file.style.display = "none";
    root.appendChild(file);
    root.querySelector(".psc-file").addEventListener("click", () => file.click());
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      say("กำลังอ่านใบจด…", "busy");
      try {
        const bmp = await createImageBitmap(f);
        const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
        c.getContext("2d").drawImage(bmp, 0, 0);
        const res = TKTPaperReader.read(c);
        if (!handleResult(res, c, ctx)) say(ERR[res.error] || "อ่านไม่สำเร็จ", "warn");
      } catch (e) { say("เปิดรูปไม่ได้", "warn"); }
    });

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("no camera");
      mine.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
      if (cam !== mine) { mine.stream.getTracks().forEach(t => t.stop()); return; }
      video.srcObject = mine.stream;
      await video.play().catch(() => {});
      say("เล็งให้เห็นทั้งแผ่น แล้วถือนิ่ง ๆ", "");
      mine.timer = setInterval(() => {
        if (cam !== mine || mine.busy || !video.videoWidth) return;
        const small = document.createElement("canvas");
        const k = 640 / Math.max(video.videoWidth, video.videoHeight);
        small.width = Math.round(video.videoWidth * k); small.height = Math.round(video.videoHeight * k);
        small.getContext("2d", { willReadFrequently: true }).drawImage(video, 0, 0, small.width, small.height);
        const d = TKTPaperReader.detect(small);
        overlay.width = overlay.clientWidth; overlay.height = overlay.clientHeight;
        const g = overlay.getContext("2d");
        if (!d.found) { mine.steady = 0; mine.last = null; say("เล็งให้เห็นสี่เหลี่ยมดำครบ 4 มุม", ""); return; }
        // วาดกรอบบนจอ (แปลงตาม object-fit: cover)
        const vr = video.getBoundingClientRect(), kk = Math.max(vr.width / video.videoWidth, vr.height / video.videoHeight);
        const ox = (video.videoWidth * kk - vr.width) / 2, oy = (video.videoHeight * kk - vr.height) / 2;
        g.strokeStyle = "#22c55e"; g.lineWidth = 4; g.beginPath();
        d.quad.forEach((p, i) => { const x = p.x * video.videoWidth * kk - ox, y = p.y * video.videoHeight * kk - oy; i ? g.lineTo(x, y) : g.moveTo(x, y); });
        g.closePath(); g.stroke();
        const moved = mine.last ? d.quad.reduce((s, p, i) => s + Math.hypot(p.x - mine.last[i].x, p.y - mine.last[i].y), 0) / 4 : 1;
        mine.last = d.quad;
        mine.steady = moved < 0.012 ? mine.steady + 1 : 0;
        say(mine.steady ? "เจอแผ่นแล้ว ค้างไว้…" : "ถือนิ่ง ๆ", "ok");
        if (mine.steady >= 3) attempt(false);
      }, 450);
    } catch (e) {
      say("เปิดกล้องไม่ได้ — กด 'เลือกรูปจากเครื่อง' เพื่อถ่ายด้วยแอปกล้องแทน", "warn");
    }
  }

  // ------------------------------------------------------------------ หน้าตรวจทาน
  const pad4 = n => String(n).padStart(4, "0");
  function partial(row) { return row.digits.map(d => (d.state === "ok" ? d.digit : d.state === "ambiguous" ? `(${d.candidates.join("/")})` : "·")).join(" "); }

  function review(res, ctx = {}) {
    document.getElementById("pscReview")?.remove();
    const members = ctx.members || (window.TKTCustomers ? TKTCustomers.items : []);
    const byCode = new Map(members.map(m => [String(m.memberCode).toUpperCase(), m]));
    const { sheet } = res;
    const periodLabel = TKTPaperSheet.periodLabel(sheet.period);
    const root = document.createElement("div");
    root.id = "pscReview"; root.className = "psr";
    root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "ตรวจใบจดมือก่อนบันทึก");
    document.body.appendChild(root);
    document.body.classList.add("meter-cam-open");

    // สถานะแต่ละแถว (ประเมินใหม่ทุกครั้งที่แก้)
    const st = res.rows.map(r => ({ row: r, code: r.entry ? r.entry.code : "", value: r.reading != null ? String(r.reading) : "", include: r.status === "ok" || r.status === "needs_fix", cash: !!r.flags.cash, overwrite: false }));

    function evaluate(s) {
      const r = s.row, out = { member: byCode.get(String(s.code).toUpperCase().trim()) || null, warn: [], block: [], kind: "" };
      if (r.status === "void") { out.kind = "skip"; out.label = "ข้ามแถวนี้ (ขีด 'ไม่จดแถวนี้')"; return out; }
      if (r.status === "unreadable_meter") { out.kind = "skip"; out.label = r.flags.noAccess ? "เข้าไม่ได้" : "มิเตอร์ชำรุด"; return out; }
      if (r.status === "skipped" && !s.value) { out.kind = "skip"; out.label = "ไม่ได้ขีด"; return out; }
      if (!out.member) out.block.push(s.code ? `ไม่พบรหัสสมาชิก ${esc(s.code)}` : "ระบุรหัสสมาชิกของแถวนี้");
      const v = String(s.value).trim();
      if (!/^\d{1,4}$/.test(v)) { out.block.push("ใส่เลขมิเตอร์ 1-4 หลัก"); }
      if (out.member && /^\d{1,4}$/.test(v)) {
        const known = TKTReadings.prevFor(out.member, sheet.period);
        const reading = Number(v);
        out.known = known;
        if (!known) { out.baseline = true; out.warn.push("ไม่มีเลขครั้งก่อน — จะบันทึกเป็นเลขตั้งต้น (ไม่คิดเงิน)"); }
        else {
          if (reading < known.prev) out.block.push(`น้อยกว่าเลขครั้งก่อน (${known.prev})`);
          else if (reading - known.prev > HIGH_USAGE) out.warn.push(`ใช้น้ำ ${reading - known.prev} ลบ.ม. สูงผิดปกติ — ตรวจกับหน้าปัด`);
          if (r.entry && r.entry.prev != null && r.entry.prev !== known.prev && !known.existing) out.warn.push(`เลขครั้งก่อนในระบบ (${known.prev}) ไม่ตรงที่พิมพ์ไว้ (${r.entry.prev}) — ใช้ค่าในระบบ`);
          if (known.existing) out.existing = true;
        }
      }
      if (r.digits.some(d => d.state === "ambiguous")) out.warn.push("มีหลักที่ขีดซ้ำ/ไม่ชัด — ดูภาพแล้วใส่เลขเอง");
      if (s.cash) {
        const owed = r.entry ? r.entry.owed : 0;
        if (!owed) out.warn.push("ขีดเก็บเงินสด แต่ไม่มียอดค้างชำระ — จะไม่สร้างรายการเงิน");
        else out.cashAmount = owed;
      }
      out.kind = out.block.length ? "block" : out.warn.length ? "warn" : "ok";
      return out;
    }

    const plan = () => st.map(s => ({ s, e: evaluate(s) }));
    const willSave = p => p.filter(({ s, e }) => s.include && e.kind !== "skip" && e.kind !== "block" && (!e.existing || s.overwrite));

    function paint() {
      const p = plan();
      const save = willSave(p), blocked = p.filter(({ s, e }) => s.include && e.kind === "block").length;
      const cash = save.filter(({ s, e }) => s.cash && e.cashAmount).length;
      root.innerHTML = `
        <div class="psr-head">
          <div><strong>ตรวจใบจดมือ</strong><br><span>รอบ ${esc(periodLabel)} · แผ่น ${sheet.page}/${sheet.pages} · ${esc(sheet.no)}</span></div>
          <button type="button" class="mcam-close" data-act="cancel" aria-label="ปิด"><i class="fas fa-times"></i></button>
        </div>
        <div class="psr-list">${p.map(({ s, e }, i) => {
          const r = s.row;
          const nm = e.member ? `${esc(e.member.fullName)} <small>${esc(e.member.memberCode)} · ${esc(e.member.houseNo || "")}</small>` : (r.entry ? `<span class="psr-bad">รหัส ${esc(r.entry.code)} ไม่อยู่ในทะเบียนของเครื่องนี้</span>` : '<span class="psr-dim">แถวว่างสำรอง</span>');
          if (e.kind === "skip" && !s.value) return `<div class="psr-row is-skip"><div class="psr-no">${i + 1}</div><div class="psr-main"><div class="psr-name">${nm}</div><div class="psr-dim">${esc(e.label)}</div></div></div>`;
          return `<div class="psr-row is-${e.kind}">
            <div class="psr-no">${i + 1}</div>
            <div class="psr-main">
              <div class="psr-name">${nm}</div>
              <img class="psr-thumb" alt="รูปแถวที่ ${i + 1}" src="${r.thumb || ""}">
              <div class="psr-edit">
                ${r.entry ? "" : `<input class="psr-code" data-i="${i}" data-k="code" value="${esc(s.code)}" placeholder="รหัสสมาชิก" autocapitalize="characters">`}
                <label>เลขที่อ่านได้ <input class="psr-val" data-i="${i}" data-k="value" inputmode="numeric" maxlength="4" value="${esc(s.value)}" placeholder="${esc(partial(r))}"></label>
                <span class="psr-dim">ครั้งก่อน ${e.known ? pad4(e.known.prev) : r.entry && r.entry.prev != null ? pad4(r.entry.prev) : "—"}</span>
                <label class="psr-chk"><input type="checkbox" data-i="${i}" data-k="include" ${s.include ? "checked" : ""}> บันทึก</label>
                ${r.flags.cash ? `<label class="psr-chk"><input type="checkbox" data-i="${i}" data-k="cash" ${s.cash ? "checked" : ""}> เก็บเงินสด${r.entry && r.entry.owed ? ` ฿${baht(r.entry.owed)}` : ""}</label>` : ""}
                ${e.existing ? `<label class="psr-chk"><input type="checkbox" data-i="${i}" data-k="overwrite" ${s.overwrite ? "checked" : ""}> ทับค่าที่จดไว้แล้ว</label>` : ""}
              </div>
              ${e.block.map(t => `<div class="psr-msg is-bad">${t}</div>`).join("")}${e.warn.map(t => `<div class="psr-msg">${esc(t)}</div>`).join("")}
              ${r.flags.leak ? '<div class="psr-msg">ขีด "น้ำรั่ว" ไว้ในแถวนี้</div>' : ""}
            </div></div>`;
        }).join("")}</div>
        <div class="psr-foot">
          <div class="psr-sum">จะบันทึก <b>${save.length}</b> รายการ${cash ? ` · เงินสดรอการเงินยืนยัน <b>${cash}</b>` : ""}${blocked ? ` · <span class="psr-bad">ต้องแก้อีก ${blocked} แถว</span>` : ""}</div>
          <button type="button" class="layer-btn" data-act="retake"><i class="fas fa-camera"></i> ถ่ายใหม่</button>
          <button type="button" class="btn-success psr-save" data-act="save" ${save.length ? "" : "disabled"}>บันทึก ${save.length} รายการ</button>
        </div>`;
    }

    root.addEventListener("input", e => {
      const t = e.target, i = Number(t.dataset.i), k = t.dataset.k;
      if (k === "value") st[i].value = t.value.replace(/\D/g, "").slice(0, 4);
      else if (k === "code") st[i].code = t.value;
      else return;
      // พิมพ์ต่อได้ไม่หลุดโฟกัส: ปรับเฉพาะส่วนสรุป/ข้อความของแถว (วาดใหม่ทั้งหมดเฉพาะตอนเปลี่ยนช่องทำเครื่องหมาย)
      const keep = { i, k, pos: t.selectionStart };
      paint();
      const again = root.querySelector(`[data-i="${keep.i}"][data-k="${keep.k}"]`);
      if (again) { again.focus(); try { again.setSelectionRange(keep.pos, keep.pos); } catch (err) { /* ชนิด number */ } }
    });
    root.addEventListener("change", e => {
      const t = e.target, i = Number(t.dataset.i), k = t.dataset.k;
      if (t.type === "checkbox") { st[i][k] = t.checked; paint(); }
    });
    root.addEventListener("click", e => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      if (act === "cancel") { if (confirm("ปิดโดยไม่บันทึก?")) { root.remove(); document.body.classList.remove("meter-cam-open"); } }
      else if (act === "retake") { root.remove(); document.body.classList.remove("meter-cam-open"); open(ctx); }
      else if (act === "save") doSave();
    });

    function doSave() {
      const p = willSave(plan());
      const now = new Date().toISOString();
      let readings = 0, baselines = 0, claims = 0;
      p.forEach(({ s, e }) => {
        const m = e.member, reading = Number(s.value);
        if (e.baseline) {
          TKTReadings.save({ memberCode: m.memberCode, memberName: m.fullName, meterNo: m.meterNo || "-", period: sheet.period, prev: reading, reading, usage: 0, total: 0, baseline: true, source: "paper", sheet: sheet.no, at: now });
          baselines++;
        } else {
          const calc = TKTBilling.calc(reading - e.known.prev, m);
          TKTReadings.save({ memberCode: m.memberCode, memberName: m.fullName, meterNo: m.meterNo || "-", period: sheet.period, prev: e.known.prev, reading, usage: calc.usage, total: calc.total, source: "paper", sheet: sheet.no, at: now });
          readings++;
        }
        if (s.cash && e.cashAmount) {
          const owed = TKTClaims.owedFor(m.memberCode, sheet.period);
          TKTClaims.submit({ memberCode: m.memberCode, memberName: m.fullName, period: sheet.period, amount: e.cashAmount, periods: owed.periods, sheet: sheet.no });
          claims++;
        }
      });
      const skipped = plan().filter(({ e }) => e.kind === "skip" && e.label !== "ไม่ได้ขีด").map(({ s, e }) => `${s.code || "แถวว่าง"}: ${e.label}`);
      root.remove(); document.body.classList.remove("meter-cam-open");
      if (ctx.onSaved) ctx.onSaved({ readings, baselines, claims });
      alert(`บันทึกแล้ว: จดมิเตอร์ ${readings} รายการ${baselines ? ` · เลขตั้งต้น ${baselines}` : ""}${claims ? ` · เงินสดรอการเงินยืนยัน ${claims}` : ""}${skipped.length ? `\nไม่ได้จด:\n${skipped.join("\n")}` : ""}\n(ซิงก์ขึ้นเซิร์ฟเวอร์ให้เองเมื่อมีสัญญาณ)`);
    }

    paint();
  }

  return { open, review };
})();
