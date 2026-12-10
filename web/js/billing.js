/**
 * TKT Water Smart System - คำนวณค่าน้ำ + ใบแจ้งค่าน้ำประปา (A5)
 *
 *   calc(usage, member?)  ค่าน้ำตาม TKTData.tariff — ตอนนี้อัตราเดียว 5 บาท/ลบ.ม. (ถ้ามีหลายขั้นในอนาคต แต่ละขั้นคิดเฉพาะหน่วยที่อยู่ในขั้นนั้น)
 *                    เช่น 22 ลบ.ม. = 10×8 + 10×10 + 2×12 = 204 บาท · บวก ค่าบริการรายเดือน + ค่ารักษามาตร
 *                    (ของผู้ใช้น้ำรายนั้นในทะเบียน ถ้าไม่ส่ง member = ใช้ billing.serviceFee) / ขั้นต่ำ billing.minCharge
 *                    หมายเหตุ: ทะเบียนมี "สูตรคำนวณค่าน้ำ" หลายแบบ (tariffName) แต่ตอนนี้มีตารางอัตราเดียว ทุกรายใช้ตารางนี้
 *   periodOf(date)   รอบบิลของวันที่จด → { key:"2026-11", label:"พ.ย. 2569", ref2:"256911" }
 *   open([hh, ...])  หน้าตัวอย่างใบแจ้งค่าน้ำ 1 หน้า A5 ต่อครัวเรือน → พิมพ์ / บันทึก PDF (ผ่าน TKTPrint)
 *
 * โหลดก่อน app.js: ทับ billAmount ของครัวเรือนตัวอย่างด้วยยอดที่คำนวณ เพื่อให้การ์ดบิล, QR และบันทึกรับชำระใช้ยอดเดียวกัน
 * QR บนบิลมาจากบัญชีรับเงินใน js/payment.js — โหมดทดสอบ (PromptPay ส่วนตัว) พิมพ์ป้าย "QR ทดสอบ" กำกับไว้
 */

window.TKTBilling = (() => {
  const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const baht = n => Number(n).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const thDate = iso => new Date(iso + "T00:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });

  function calc(usage, member) {
    const cfg = TKTData.billing;
    const u = Math.max(0, Math.round(usage));
    const tiers = TKTData.tariff.map((t, i) => {
      const units = Math.max(0, Math.min(u, t.max) - (t.min - 1));
      return { step: i + 1, desc: t.desc, units, rate: t.rate, amount: units * t.rate };
    }).filter(t => t.units > 0);
    const tiered = tiers.reduce((s, t) => s + t.amount, 0);
    const water = Math.max(tiered, cfg.minCharge || 0);
    const serviceFee = member && member.serviceFee != null ? Number(member.serviceFee) || 0 : (cfg.serviceFee || 0);
    const meterFee = member && member.meterFee != null ? Number(member.meterFee) || 0 : 0;
    return { usage: u, tiers, tiered, water, minApplied: water > tiered, serviceFee, meterFee, total: Math.round((water + serviceFee + meterFee) * 100) / 100 };
  }

  // รอบบิล = เดือนของวันที่จดมิเตอร์ (ปี พ.ศ. ใช้เป็น Ref2 ของ QR ชำระเงิน)
  function periodOf(date = new Date()) {
    const y = date.getFullYear(), m = date.getMonth();
    return { key: `${y}-${String(m + 1).padStart(2, "0")}`, label: `${MONTHS[m]} ${y + 543}`, ref2: `${y + 543}${String(m + 1).padStart(2, "0")}` };
  }

  TKTData.households.forEach(hh => { hh.billAmount = calc(hh.currentUsage).total; });

  // ---------------------------------------------------------------------------
  // ใบแจ้งค่าน้ำ
  // ---------------------------------------------------------------------------
  // กราฟใช้น้ำ 12 เดือนย้อนหลัง (เดือนสุดท้าย = รอบบิลนี้) — SVG พิมพ์คม
  function usageChart(history) {
    const [y, m] = TKTData.billing.period.split("-").map(Number);
    const max = Math.max(...history, 1);
    const W = 12, GAP = 4, H = 46;
    const bars = history.map((v, i) => {
      const h = Math.max(1.5, v / max * H);
      const x = i * (W + GAP);
      const month = MONTHS[((m - 12 + i) % 12 + 12) % 12];
      const last = i === history.length - 1;
      return `<rect x="${x}" y="${H - h + 8}" width="${W}" height="${h}" rx="2" fill="${last ? "#f26b1d" : "#c3c8ce"}"/>
        ${last ? `<text x="${x + W / 2}" y="${H - h + 5}" text-anchor="middle" class="v">${v}</text>` : ""}
        <text x="${x + W / 2}" y="${H + 16}" text-anchor="middle">${month}</text>`;
    }).join("");
    return `<svg class="bill-chart-svg" viewBox="0 0 ${12 * (W + GAP) - GAP} ${H + 19}" role="img" aria-label="กราฟปริมาณใช้น้ำ 12 เดือน">${bars}</svg>`;
  }

  function billSheet(hh) {
    const cfg = TKTData.billing;
    const org = TKTData.organization;
    const c = calc(hh.currentUsage);
    const bill = TKTPayment.billOf(hh);
    const qr = TKTPayment.qrInfo(bill);
    const zone = TKTData.zones.find(z => z.id === hh.zoneId);
    const avg = Math.round(hh.history.reduce((s, v) => s + v, 0) / hh.history.length);
    const emergency = String(org.emergencyContact).split(" ")[0];

    const rows = c.tiers.map(t => `<tr><td>ขั้นที่ ${t.step} · ${t.desc}</td><td class="r">${t.units}</td><td class="r">${baht(t.rate)}</td><td class="r">${baht(t.amount)}</td></tr>`).join("") +
      (c.minApplied ? `<tr><td>ปรับเป็นค่าน้ำขั้นต่ำ</td><td></td><td></td><td class="r">${baht(c.water - c.tiered)}</td></tr>` : "") +
      (c.serviceFee ? `<tr><td>ค่าบริการรายเดือน</td><td></td><td></td><td class="r">${baht(c.serviceFee)}</td></tr>` : "") +
      (c.meterFee ? `<tr><td>ค่ารักษามาตรวัดน้ำ</td><td></td><td></td><td class="r">${baht(c.meterFee)}</td></tr>` : "");

    const stamp = bill.status === "paid" ? `<div class="bill-stamp is-paid">ชำระแล้ว</div>`
      : bill.status === "notified" ? `<div class="bill-stamp is-notified">แจ้งโอนแล้ว<br>รอตรวจสอบ</div>` : "";

    const pay = qr ? `
      <div class="bill-pay">
        ${qr.mode === "promptpay" ? `<span class="bill-test-tag">QR ทดสอบ — บัญชีส่วนตัว</span>` : ""}
        <div class="bill-pay-head">THAI QR PAYMENT</div>
        <div class="bill-qr" data-payload="${esc(qr.payload)}"></div>
        <div class="bill-pay-amt">฿${baht(bill.amount)}</div>
        <div class="bill-pay-to">${esc(qr.payeeName)}${qr.promptpay ? `<br>PromptPay ${esc(qr.promptpay)}` : ""}</div>
        <div class="bill-pay-hint">สแกนจ่ายได้ทุกธนาคาร</div>
      </div>` : `
      <div class="bill-pay is-office">
        <i class="fas fa-building-columns"></i>
        <b>ชำระที่สำนักงาน</b>
        <span>${esc(TKTOrg.full())}<br>ในวันและเวลาราชการ</span>
      </div>`;

    return `<article class="bill-sheet">
      <header class="bill-head">
        <img class="bill-logo" src="${esc(TKTOrg.logoSrc())}" alt="">
        <div class="bill-org">
          <b>${esc(TKTOrg.get().name || "")}</b>
          <span>${esc([TKTOrg.get().division, TKTOrg.place()].filter(Boolean).join(" · "))}</span>
          ${org.contact ? `<span>โทร ${esc(org.contact)}</span>` : ""}
        </div>
        <div class="bill-title">
          <b>ใบแจ้งค่าน้ำประปา</b>
          <span>WATER BILL</span>
          <span class="bill-no">เลขที่ ${esc(bill.ref2)}-${esc(bill.ref1)}</span>
        </div>
      </header>

      <section class="bill-tiles">
        <div class="bill-tile is-total"><span>ยอดที่ต้องชำระ</span><b>฿${baht(bill.amount)}</b></div>
        <div class="bill-tile"><span>ชำระภายใน</span><b>${thDate(cfg.dueDate)}</b></div>
        <div class="bill-tile"><span>รอบบิล</span><b>${esc(cfg.periodLabel)}</b></div>
        ${stamp}
      </section>

      <section class="bill-info">
        <div class="bill-card">
          <h3>ผู้ใช้น้ำ</h3>
          <p class="bill-name">${esc(hh.ownerName)}</p>
          <p class="bill-addr">${esc(hh.address)}</p>
          <dl><dt>เลขผู้ใช้น้ำ</dt><dd>${esc(hh.userCode)}</dd>
            <dt>เลขมาตรวัดน้ำ</dt><dd>${esc(hh.meterNo)}</dd>
            <dt>เขตจ่ายน้ำ</dt><dd>${esc(zone ? zone.name.replace(/^โซน (\d+): /, "โซน $1 · ") : "-")}</dd></dl>
        </div>
        <div class="bill-card bill-meter">
          <h3>การจดมาตรวัดน้ำ <small>${thDate(hh.lastReadingDate)}</small></h3>
          <div class="bill-reading">
            <div><span>ครั้งก่อน</span><b>${hh.prevReading}</b></div>
            <i class="fas fa-arrow-right" aria-hidden="true"></i>
            <div><span>ครั้งนี้</span><b>${hh.currentReading}</b></div>
          </div>
          <div class="bill-usage"><span>ใช้น้ำ</span><b>${c.usage}</b><span>ลบ.ม.</span></div>
        </div>
      </section>

      <table class="bill-table">
        <thead><tr><th>รายการค่าน้ำ</th><th class="r">หน่วย</th><th class="r">บาท/หน่วย</th><th class="r">จำนวนเงิน</th></tr></thead>
        <tbody>${rows || `<tr><td colspan="4">ไม่มีการใช้น้ำในรอบนี้</td></tr>`}</tbody>
        <tfoot><tr><td colspan="3">รวมเงินที่ต้องชำระ</td><td class="r">${baht(bill.amount)}</td></tr></tfoot>
      </table>

      <section class="bill-bottom">
        <div class="bill-chart">
          <h3>ปริมาณการใช้น้ำ 12 เดือน</h3>
          ${usageChart(hh.history)}
          <p>เฉลี่ย <b>${avg}</b> ลบ.ม./เดือน · เดือนนี้ ${c.usage > avg * 1.3 ? `<b class="up">สูงกว่าปกติ ${Math.round((c.usage / avg - 1) * 100)}%</b> — ตรวจสอบการรั่วซึมในบ้าน` : "อยู่ในเกณฑ์ปกติ"}</p>
        </div>
        ${pay}
      </section>

      <footer class="bill-foot">
        <div class="bill-refs">Ref.1 <b>${esc(bill.ref1)}</b> · Ref.2 <b>${esc(bill.ref2)}</b></div>
        <div>แจ้งท่อแตก / น้ำไม่ไหล <b>${esc(emergency)}</b> ตลอด 24 ชม. · สอบถามค่าน้ำ <b>${esc(org.contact)}</b></div>
        <div class="bill-note">เอกสารนี้เป็นใบแจ้งค่าน้ำ ไม่ใช่ใบเสร็จรับเงิน · กรุณาชำระภายในวันที่กำหนด</div>
      </footer>
    </article>`;
  }

  function open(households) {
    const list = households.filter(Boolean);
    if (!list.length) return;
    TKTPrint.open("doc", {
      label: list.length > 1 ? `ใบแจ้งค่าน้ำประปา ${list.length} ฉบับ` : "ใบแจ้งค่าน้ำประปา",
      icon: "fa-file-invoice",
      page: "@page { size: A5 portrait; margin: 0; }",
      hint: "กระดาษ A5 (1 ฉบับต่อหน้า) — ถ้าเครื่องพิมพ์มีแค่ A4 เลือกขนาดกระดาษ A4 แล้วตั้ง \"ปรับให้พอดี\"",
      html: `<div class="bill-stack">${list.map(billSheet).join("")}</div>`,
      after: root => root.querySelectorAll(".bill-qr[data-payload]").forEach(el => {
        new QRCode(el, { text: el.dataset.payload, width: 132, height: 132, colorDark: "#000000", colorLight: "#ffffff", correctLevel: QRCode.CorrectLevel.M });
      })
    });
  }

  return { calc, open, periodOf };
})();
