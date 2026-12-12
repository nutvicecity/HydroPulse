/**
 * TKT Water Smart System - ใบแจ้งค่าน้ำแบบสลิปสำหรับเครื่องพิมพ์ความร้อนพกพา (เครื่องพิมพ์ห้อยคอ 58 / 80 มม.)
 * ใช้พิมพ์ให้ผู้ใช้น้ำหน้าบ้านทันทีหลังจดมิเตอร์ (แอปเจ้าหน้าที่ → บันทึกค่าจดมิเตอร์)
 *
 * วาดสลิปลงภาพ canvas "ครั้งเดียว" แล้วใช้ภาพเดียวกันเป็น 3 ทาง — ที่เห็นบนจอจึงเหมือนที่พิมพ์ออกมา และภาษาไทยถูกต้องโดยไม่ต้องพึ่งฟอนต์ในเครื่องพิมพ์
 * (เครื่องพิมพ์ราคาถูกหลายรุ่นไม่มีฟอนต์ไทย หรือสระ/วรรณยุกต์ซ้อนผิด):
 *   1) พิมพ์ผ่านระบบ    window.print() หน้ากระดาษกว้าง 58/80 มม. — ใช้กับไดรเวอร์/บริการพิมพ์ของเครื่องพิมพ์ (Windows, Android print service)
 *   2) ESC/POS แบบภาพ    คำสั่ง GS v 0 ใช้ได้กับเครื่องพิมพ์ ESC/POS ทุกยี่ห้อ → ส่งต่อให้แอป RawBT บน Android (ปุ่ม "ส่งไป RawBT")
 *   3) ดาวน์โหลดไฟล์ .bin ของ ESC/POS (ไว้ตรวจสอบ/ทดสอบกับเครื่องพิมพ์)
 *
 * ยังไม่ได้ทดสอบกับเครื่องพิมพ์จริง — ทดสอบแล้วเฉพาะภาพที่วาด ไบต์ ESC/POS (ถอดกลับเป็นภาพเทียบ) และขนาดหน้ากระดาษที่พิมพ์
 */

window.TKTReceipt = (() => {
  const DOTS = { 58: 384, 80: 576 };   // เครื่องพิมพ์ 203 dpi = 8 จุด/มม. · พื้นที่พิมพ์จริง 58 มม. ≈ 48 มม. (384 จุด) · 80 มม. ≈ 72 มม. (576 จุด)
  const DOTS_PER_MM = 8;
  const PAPER_KEY = "tkt.receipt.paper.v1";
  const FONT = '"Prompt", "Kanit", "Sarabun", sans-serif';
  const BAND = 128;                    // ส่งภาพเป็นแถบ ๆ ละ 128 แถว เครื่องพิมพ์บางรุ่นบัฟเฟอร์เล็กพิมพ์ภาพสูงต่อเนื่องไม่ได้
  const THRESHOLD = 150;               // ความสว่างต่ำกว่านี้ = จุดดำ

  const baht = n => Number(n).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtDate = (d, time) => d.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" }) +
    (time ? " " + d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }) : "");
  const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("th", { granularity: "word" }) : null;

  function paper() {
    try { const v = Number(localStorage.getItem(PAPER_KEY)); if (DOTS[v]) return v; } catch (e) { /* ใช้ค่าเริ่มต้น */ }
    return 58;
  }
  function setPaper(mm) {
    try { localStorage.setItem(PAPER_KEY, String(mm)); } catch (e) { /* โหมดส่วนตัว */ }
  }

  function qrCanvas(payload, size) {
    const holder = document.createElement("div");
    new QRCode(holder, { text: payload, width: size, height: size, colorDark: "#000000", colorLight: "#ffffff", correctLevel: QRCode.CorrectLevel.M });
    return holder.querySelector("canvas");
  }

  // ---------------------------------------------------------------------------
  // วาดสลิป — ทำ 2 รอบ: รอบแรกวัดความสูง รอบสองวาดจริงบน canvas ที่สูงพอดี
  // ---------------------------------------------------------------------------
  function layout(ctx, W, d) {
    const pad = 12, inner = W - pad * 2;
    let y = 8;
    ctx.textBaseline = "top";
    ctx.fillStyle = "#000";
    ctx.strokeStyle = "#000";
    const font = (size, weight) => { ctx.font = `${weight} ${size}px ${FONT}`; };
    const lh = size => Math.round(size * 1.4);

    function wrap(str, maxW) {
      const tokens = seg ? [...seg.segment(str)].map(s => s.segment) : [...str];
      const lines = [];
      let cur = "";
      for (const t of tokens) {
        if (cur && ctx.measureText(cur + t).width > maxW) { lines.push(cur.trimEnd()); cur = t.trimStart(); }
        else cur += t;
      }
      if (cur.trim()) lines.push(cur.trimEnd());
      return lines.length ? lines : [""];
    }
    function text(str, { size = 22, weight = 500, align = "left" } = {}) {
      font(size, weight);
      for (const l of wrap(String(str), inner)) {
        const w = ctx.measureText(l).width;
        const x = align === "center" ? pad + (inner - w) / 2 : align === "right" ? pad + inner - w : pad;
        ctx.fillText(l, x, y);
        y += lh(size);
      }
    }
    // ซ้าย-ขวาในบรรทัดเดียว (ซ้ายยาวเกินให้ตัดบรรทัดต่อ) · mid = ข้อความกลางคอลัมน์ (เช่น "10 × 8.00")
    function row(left, right, { size = 22, weight = 500, mid = "" } = {}) {
      font(size, weight);
      const rw = ctx.measureText(right).width, mw = mid ? ctx.measureText(mid).width + 26 : 0;
      const lines = wrap(left, inner - rw - mw - 10);
      lines.forEach((l, i) => {
        ctx.fillText(l, pad, y);
        if (i === 0) {
          if (mid) ctx.fillText(mid, pad + inner - rw - mw + 4, y);
          ctx.fillText(right, pad + inner - rw, y);
        }
        y += lh(size);
      });
    }
    function rule(dashed, heavy) {
      y += 3;
      ctx.save();
      ctx.lineWidth = heavy ? 3 : 2;
      ctx.setLineDash(dashed ? [7, 5] : []);
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - pad, y); ctx.stroke();
      ctx.restore();
      y += 9;
    }
    const gap = n => { y += n; };

    const { member, rec, calc, org, period } = d;
    const at = new Date(rec.at);
    const due = new Date(at.getTime() + (d.dueDays || 15) * 86400000);
    const address = [member.houseNo, member.villageNo ? (window.TKTVillages ? TKTVillages.label(TKTVillages.keyOf(member)) : `ม.${member.villageNo}`) : "", member.route].filter(Boolean).join(" ");

    text(org.shortName, { size: 30, weight: 700, align: "center" });
    text(org.division, { size: 22, weight: 500, align: "center" });
    gap(2);
    text("ใบแจ้งค่าน้ำประปา", { size: 30, weight: 700, align: "center" });
    text(`รอบบิล ${period.label}`, { size: 24, weight: 600, align: "center" });
    rule(true);
    text(`เลขสมาชิก  ${member.memberCode}`, { size: 24, weight: 600 });
    text(`ชื่อ  ${String(member.fullName).trim()}`, { size: 22 });
    if (address) text(`ที่อยู่  ${address}`, { size: 22 });
    text(`เลขมาตร  ${member.meterNo || "-"}`, { size: 22 });
    text(`วันที่จด  ${fmtDate(at, true)}`, { size: 22 });
    rule(true);
    row("เลขครั้งก่อน", String(rec.prev), { size: 24 });
    row("เลขครั้งนี้", String(rec.reading), { size: 24 });
    gap(2);
    row("ใช้น้ำ (ลบ.ม.)", String(calc.usage), { size: 30, weight: 700 });
    rule(false);
    text("ค่าน้ำ", { size: 21, weight: 600 });
    calc.tiers.forEach(t => row(t.desc, baht(t.amount), { size: 21, weight: 500, mid: `${t.units}×${t.rate.toFixed(2)}` }));
    if (calc.minApplied) row("ปรับเป็นค่าน้ำขั้นต่ำ", baht(calc.water - calc.tiered), { size: 21 });
    if (calc.serviceFee) row("ค่าบริการรายเดือน", baht(calc.serviceFee), { size: 21 });
    if (calc.meterFee) row("ค่ารักษามาตรน้ำ", baht(calc.meterFee), { size: 21 });
    rule(false, true);
    text("รวมทั้งสิ้น (บาท)", { size: 24, weight: 600, align: "center" });
    text(baht(calc.total), { size: 58, weight: 800, align: "center" });
    text(`ชำระภายใน ${fmtDate(due)}`, { size: 22, weight: 600, align: "center" });
    rule(true);

    if (d.qr) {
      const size = d.qr.size;   // วาดที่ขนาดเดียวกับที่สร้าง QR — ย่อขยายแล้วขอบโมดูลเบลอ เครื่องพิมพ์ขาวดำอ่านยาก
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(d.qr.canvas, Math.round((W - size) / 2), y, size, size);
      y += size + 4;
      text("สแกนจ่ายผ่านแอปธนาคาร", { size: 22, weight: 600, align: "center" });
      text(d.qr.info.payeeName || "", { size: 20, align: "center" });
      if (d.qr.info.mode === "promptpay") text("(QR ทดสอบ — บัญชีส่วนตัว)", { size: 20, weight: 600, align: "center" });
      text(`Ref.1 ${d.qr.ref1}  Ref.2 ${d.qr.ref2}`, { size: 18, align: "center" });
    } else {
      text("ชำระที่สำนักงานเทศบาล", { size: 24, weight: 600, align: "center" });
      text("กองคลัง ในวันและเวลาราชการ", { size: 21, align: "center" });
    }
    rule(true);
    text(`โทร ${org.contact}`, { size: 20, align: "center" });
    text(`แจ้งท่อแตก ${org.emergency}`, { size: 20, align: "center" });
    text("ใบแจ้งค่าน้ำ ไม่ใช่ใบเสร็จรับเงิน", { size: 20, align: "center" });
    if (d.staffName) text(`ผู้จด ${d.staffName}`, { size: 20, align: "center" });
    gap(36);   // เว้นท้ายกระดาษให้ฉีกได้
    return y;
  }

  /**
   * data = { member, rec, calc } → canvas (กว้างตามกระดาษ 58/80 มม.)
   * ใส่ QR ชำระเงินถ้าตั้งบัญชีรับเงินไว้แล้ว (canvas.dataset.qrPayload เก็บข้อความใน QR ไว้ตรวจสอบ)
   */
  async function render(data, mm = paper()) {
    const W = DOTS[mm] || DOTS[58];
    const org = TKTData.organization;
    const period = TKTBilling.periodOf(new Date(data.rec.at));
    let qr = null;
    if (window.TKTPayment) {
      const bill = { ref1: data.member.memberCode, ref2: period.ref2, amount: data.calc.total };
      const info = TKTPayment.qrFor(bill);
      const size = W >= 500 ? 260 : 220;
      if (info) qr = { info, size, ref1: TKTThaiQR.cleanRef(bill.ref1), ref2: bill.ref2, canvas: qrCanvas(info.payload, size) };
    }
    const user = window.TKTAuth && TKTAuth.getUser ? TKTAuth.getUser() : null;
    const d = {
      ...data, org: { shortName: "เทศบาลตำบลท่าคันโท", division: "กองการประปา", contact: org.contact, emergency: String(org.emergencyContact).split(" ")[0] },
      period, dueDays: TKTData.billing.dueDays, qr, staffName: user ? user.displayName : data.rec.by
    };
    // รอฟอนต์ก่อนวาด ไม่งั้น canvas ใช้ฟอนต์สำรองแล้ววัดความกว้างผิด
    if (document.fonts && document.fonts.load) {
      await Promise.all([400, 500, 600, 700, 800].map(w => document.fonts.load(`${w} 24px Prompt`, "ก่ไข่น้ำ0123"))).catch(() => {});   // โหลดฟอนต์ไม่ได้ (เซิร์ฟเวอร์/เน็ตหลุด) ก็ยังวาดสลิปด้วยฟอนต์สำรองได้
    }
    const probe = document.createElement("canvas");
    probe.width = W; probe.height = 4000;
    const H = Math.ceil(layout(probe.getContext("2d"), W, d));
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, H);
    layout(ctx, W, d);
    canvas.dataset.qrPayload = qr ? qr.info.payload : "";
    return canvas;
  }

  // ---------------------------------------------------------------------------
  // ESC/POS: ภาพขาวดำ (GS v 0) — ใช้ได้กับเครื่องพิมพ์ ESC/POS ทุกยี่ห้อ ไม่ขึ้นกับฟอนต์/code page ในตัวเครื่อง
  // ---------------------------------------------------------------------------
  function toEscPos(canvas) {
    const w = canvas.width, h = canvas.height;
    const px = canvas.getContext("2d").getImageData(0, 0, w, h).data;
    const wb = Math.ceil(w / 8);
    const bands = Math.ceil(h / BAND);
    const out = new Uint8Array(2 + bands * 8 + wb * h + 3 + 4);
    let p = 0;
    out[p++] = 0x1B; out[p++] = 0x40;                                  // ESC @ เริ่มเครื่องพิมพ์
    for (let y0 = 0; y0 < h; y0 += BAND) {
      const rows = Math.min(BAND, h - y0);
      out.set([0x1D, 0x76, 0x30, 0x00, wb & 255, wb >> 8, rows & 255, rows >> 8], p); p += 8;   // GS v 0 m xL xH yL yH
      for (let y = y0; y < y0 + rows; y++) {
        for (let xb = 0; xb < wb; xb++) {
          let byte = 0;
          for (let bit = 0; bit < 8; bit++) {
            const x = xb * 8 + bit;
            if (x >= w) continue;
            const i = (y * w + x) * 4;
            const lum = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000;
            if (px[i + 3] > 127 && lum < THRESHOLD) byte |= 0x80 >> bit;
          }
          out[p++] = byte;
        }
      }
    }
    out.set([0x0A, 0x0A, 0x0A], p); p += 3;                            // เลื่อนกระดาษ 3 บรรทัด
    out.set([0x1D, 0x56, 0x42, 0x00], p); p += 4;                      // GS V 66 0 (ตัดบางส่วน ถ้ามีมีดตัด) — รุ่นที่ไม่มีมีดตัดจะข้ามคำสั่งนี้
    return out.subarray(0, p);
  }

  function toBase64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  // ---------------------------------------------------------------------------
  // หน้าตัวอย่าง + ปุ่มพิมพ์ (ใช้หน้าต่างพิมพ์ร่วมกับ TKTPrint)
  // ---------------------------------------------------------------------------
  async function open(data) {
    const mm = paper();
    const canvas = await render(data, mm);
    const widthMm = canvas.width / DOTS_PER_MM, heightMm = Math.ceil(canvas.height / DOTS_PER_MM);
    TKTPrint.open("doc", {
      label: `ใบแจ้งค่าน้ำ (สลิป ${mm} มม.)`,
      icon: "fa-receipt",
      page: `@page { size: ${mm}mm ${heightMm}mm; margin: 0; }`,
      hint: `กดพิมพ์แล้วเลือกเครื่องพิมพ์ความร้อนของคุณ · ตั้งกระดาษเป็น ${mm} มม. ไม่ต้องปรับขนาด (100%)`,
      html: `<div class="rc-wrap" style="--rc-w:${widthMm}mm">
        <div class="rc-tools print-hide">
          <div class="print-seg" role="radiogroup" aria-label="ขนาดกระดาษ">
            ${[58, 80].map(v => `<button type="button" role="radio" data-rc-paper="${v}" aria-checked="${v === mm}">${v} มม.</button>`).join("")}
          </div>
          <button type="button" class="layer-btn" data-rc="rawbt"><i class="fas fa-bluetooth-b"></i> ส่งไป RawBT</button>
          <button type="button" class="layer-btn" data-rc="bin"><i class="fas fa-download"></i> ไฟล์ ESC/POS</button>
        </div>
        <img class="rc-img" alt="ใบแจ้งค่าน้ำ ${data.member.memberCode}" src="${canvas.toDataURL("image/png")}" width="${canvas.width}" height="${canvas.height}">
        <p class="rc-note print-hide">"ส่งไป RawBT" ใช้กับแอป RawBT บน Android ที่จับคู่เครื่องพิมพ์บลูทูธไว้แล้ว (ยังไม่ได้ทดสอบกับเครื่องพิมพ์จริง)</p>
      </div>`,
      after: root => {
        root.querySelectorAll("[data-rc-paper]").forEach(b => b.addEventListener("click", () => { setPaper(Number(b.dataset.rcPaper)); open(data); }));
        root.querySelector('[data-rc="rawbt"]').addEventListener("click", () => { location.href = "rawbt:base64," + toBase64(toEscPos(canvas)); });
        root.querySelector('[data-rc="bin"]').addEventListener("click", () => {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([toEscPos(canvas)], { type: "application/octet-stream" }));
          a.download = `bill-${data.member.memberCode}-${data.rec.period}.escpos.bin`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        });
      }
    });
  }

  return { open, render, toEscPos, toBase64, paper, setPaper, DOTS };
})();
