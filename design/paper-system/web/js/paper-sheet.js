/**
 * TKT Water Smart System - ตัวสร้าง/พิมพ์ "ใบจดมิเตอร์ด้วยมือ" (A4 แนวนอน 14 ราย/แผ่น) — แผนสำรองเมื่อแอป/ระบบใช้ไม่ได้
 *
 *   TKTPaperSheet.open({ members, period, title })   สร้างทุกแผ่น → หน้าตัวอย่าง → พิมพ์ (ผ่าน TKTPrint)
 *   TKTPaperSheet.build(opts) → { pages:[{ no, page, pages, qr, rows:[...] }] }      (ไว้ทดสอบ)
 *   TKTPaperSheet.svgPage(page, meta) → "<svg>…</svg>"
 *
 * เจ้าหน้าที่ขีดกากบาท 1 ช่องต่อ 1 หลักของเลขมิเตอร์ (4 หลัก) + ช่องพิเศษ แล้วถ่ายรูปแผ่น → js/paper-scan.js อ่านด้วยการวัดความเข้มของแต่ละช่อง (ไม่ใช้ AI)
 * QR มุมขวาบน = รหัสแผ่น + รอบ + รายชื่อ + เลขครั้งก่อน + ยอดค้างชำระ ที่พิมพ์ไว้ (อ่านกลับได้โดยไม่ต้องต่อเซิร์ฟเวอร์)
 * รูปแบบ QR:  TKT1|<รอบ>|<รหัสแผ่น>|<หน้า>/<ทั้งหมด>|<รหัสสมาชิก>:<ครั้งก่อน>:<ค้างชำระ บาท>,…   (แถวว่าง = "-")
 */
window.TKTPaperSheet = (() => {
  const L = window.TKTPaperLayout;
  const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const periodLabel = key => { const [y, m] = key.split("-").map(Number); return `${MONTHS[m - 1]} ${y + 543}`; };
  const clip = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

  // เรียงตามหมู่ → ชื่อสาย → เลขที่บ้าน (ตามตัวเลข) เพื่อให้เดินจดตามลำดับ
  function houseKey(h) { const m = String(h || "").match(/(\d+)(?:\/(\d+))?/); return m ? Number(m[1]) * 1000 + Number(m[2] || 0) : 1e9; }
  function sortWalk(list) {
    return [...list].sort((a, b) => (a.villageNo || 0) - (b.villageNo || 0) || String(a.route || "").localeCompare(String(b.route || ""), "th") || houseKey(a.houseNo) - houseKey(b.houseNo) || String(a.memberCode).localeCompare(String(b.memberCode)));
  }

  function qrDataUrl(text) {
    const holder = document.createElement("div");
    holder.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.appendChild(holder);
    try {
      new QRCode(holder, { text, width: 720, height: 720, colorDark: "#000000", colorLight: "#ffffff", correctLevel: QRCode.CorrectLevel.L });
      const c = holder.querySelector("canvas");
      return c.toDataURL("image/png");
    } finally { holder.remove(); }
  }

  /**
   * @param {object} o  { members:[ทะเบียน], period:"2026-11", blankRows:จำนวนแถวว่างท้ายเล่ม, prevOf(m)→{prev}|null, owedOf(m)→{amount,months} }
   */
  function build(o) {
    const period = o.period;
    const members = sortWalk(o.members || []);
    const entries = members.map(m => {
      const p = o.prevOf ? o.prevOf(m) : null, owed = o.owedOf ? o.owedOf(m) : { amount: 0, months: 0 };
      return { member: m, prev: p ? p.prev : null, owed: owed.amount || 0, months: owed.months || 0 };
    });
    for (let i = 0; i < (o.blankRows || 0); i++) entries.push(null);
    const per = L.ROWS_PER_PAGE, total = Math.max(1, Math.ceil(entries.length / per));
    const batch = Date.now().toString(36).slice(-5).toUpperCase();
    const pages = [];
    for (let p = 0; p < total; p++) {
      const rows = entries.slice(p * per, (p + 1) * per);
      const no = `${period.replace("-", "")}-${batch}-${p + 1}`;
      const payload = ["TKT1", period, no, `${p + 1}/${total}`, rows.map(r => r ? `${r.member.memberCode}:${r.prev ?? ""}:${r.owed}` : "-").join(",")].join("|");
      pages.push({ no, page: p + 1, pages: total, payload, rows });
    }
    return { period, pages };
  }

  const mono = "'Sarabun','Prompt',monospace";

  function svgPage(pg, meta = {}) {
    const P = L.PAGE, out = [];
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${P.w} ${P.h}" width="${P.w}mm" height="${P.h}mm" font-family="'Sarabun','Prompt',sans-serif" data-sheet="${esc(pg.no)}">`);
    out.push(`<defs><clipPath id="cn${pg.page}"><rect x="${L.COL.name}" y="0" width="${L.COL.prev - L.COL.name - 1}" height="${P.h}"/></clipPath></defs>`);
    out.push(`<rect width="${P.w}" height="${P.h}" fill="#fff"/>`);
    // มุมอ้างอิง
    L.MARKERS.forEach(m => out.push(`<rect x="${m.cx - m.size / 2}" y="${m.cy - m.size / 2}" width="${m.size}" height="${m.size}" fill="#000"/>`));
    // หัวกระดาษ
    out.push(`<text x="22" y="14" font-size="6" font-weight="700" fill="#111">ใบจดมิเตอร์น้ำ (สำรองด้วยมือ)</text>`);
    out.push(`<text x="22" y="21.5" font-size="4" fill="#111">เทศบาลตำบลท่าคันโท · รอบบิล <tspan font-weight="700">${esc(periodLabel(pg.payload.split("|")[1]))}</tspan>${meta.title ? ` · ${esc(meta.title)}` : ""}</text>`);
    out.push(`<text x="22" y="27" font-size="3.2" fill="#333">แผ่นที่ ${pg.page}/${pg.pages} · รหัสแผ่น ${esc(pg.no)} · พิมพ์เมื่อ ${esc(meta.printedAt || "")}</text>`);
    out.push(`<text x="22" y="31.6" font-size="3" fill="#333">วิธีกรอก: ขีดกากบาท ✗ <tspan font-weight="700">1 ช่องต่อ 1 หลัก</tspan> ของเลขดำบนมิเตอร์ (ไม่ต้องดูเลขแดง) ด้วยปากกาดำ/น้ำเงิน</text>`);
    out.push(`<text x="22" y="35" font-size="3" fill="#333">ถ่ายรูปทั้งแผ่นให้เห็นสี่เหลี่ยมดำครบ 4 มุม · ขีดผิดแก้ในแอปหลังถ่ายรูป · "ไม่จดแถวนี้" = ข้ามแถว</text>`);
    out.push(`<text x="22" y="38.4" font-size="3" fill="#333">"เก็บเงินสดแล้ว" = เก็บเงินค้างชำระตามยอดที่พิมพ์ในแถวนี้ (รอฝ่ายการเงินยืนยัน)</text>`);
    // QR
    const q = L.QR;
    out.push(`<rect x="${q.x - 2}" y="${q.y - 1}" width="${q.size + 4}" height="${q.size + 2}" fill="#fff"/>`);
    out.push(`<image x="${q.x}" y="${q.y}" width="${q.size}" height="${q.size}" href="${meta.qr || ""}" style="image-rendering:pixelated" preserveAspectRatio="none"/>`);
    // หัวตาราง
    const hy = 40, hh = L.Y0 - hy;
    out.push(`<rect x="${L.COL.no - 1}" y="${hy}" width="${L.COL.digitsEnd + 66 - L.COL.no + 1}" height="${hh}" fill="#e8eef5"/>`);
    const T = (x, y, t, o = {}) => out.push(`<text x="${x}" y="${y}" font-size="${o.s || 2.9}" ${o.b ? 'font-weight="700"' : ""} text-anchor="${o.a || "start"}" fill="#111">${esc(t)}</text>`);
    T(L.COL.no, hy + 6, "ที่", { b: 1 });
    T(L.COL.name, hy + 6, "ชื่อ · บ้านเลขที่ · มาตร · ค้างชำระ", { b: 1 });
    T(L.COL.prev + 9, hy + 4.5, "เลขครั้งก่อน", { b: 1, a: "middle", s: 2.6 });
    T(L.COL.prev + 9, hy + 8, "(พิมพ์ไว้)", { a: "middle", s: 2.4 });
    ["หลักพัน", "หลักร้อย", "หลักสิบ", "หลักหน่วย"].forEach((t, d) => T(L.GROUP_X[d] + 12.5, hy + 4.5, t, { b: 1, a: "middle" }));
    T(L.GROUP_X[0] + 60, hy + 8, "เลขดำเท่านั้น (ลบ.ม.) — แถวบน 0-4 · แถวล่าง 5-9", { a: "middle", s: 2.4 });
    L.FLAGS.forEach(f => {
      const parts = f.label === "เก็บเงินสดแล้ว" ? ["เก็บเงิน", "สดแล้ว"] : f.label === "ไม่จดแถวนี้" ? ["ไม่จด", "แถวนี้"] : f.label === "เข้าไม่ได้" ? ["เข้า", "ไม่ได้"] : [f.label];
      parts.forEach((t, i) => T(f.cx, hy + 4.5 + i * 3.4, t, { b: 1, a: "middle", s: 2.6 }));
    });
    // แถว
    for (let i = 0; i < L.ROWS_PER_PAGE; i++) {
      const y = L.rowY(i), r = pg.rows[i];
      if (i % 2 === 1) out.push(`<rect x="${L.COL.no - 1}" y="${y}" width="${L.COL.digitsEnd + 66 - L.COL.no + 1}" height="${L.PITCH}" fill="#f5f7fa"/>`);
      out.push(`<line x1="${L.COL.no - 1}" y1="${y + L.PITCH}" x2="${L.COL.digitsEnd + 66}" y2="${y + L.PITCH}" stroke="#c4c9d0" stroke-width="0.2"/>`);
      T(L.COL.no + 3.5, y + 6, String((pg.page - 1) * L.ROWS_PER_PAGE + i + 1), { a: "middle", s: 3.2 });
      if (r) {
        const m = r.member;
        out.push(`<g clip-path="url(#cn${pg.page})">`);
        out.push(`<text x="${L.COL.name}" y="${y + 3.7}" font-size="3.3" font-weight="700" fill="#111">${esc(clip(m.fullName, 30))}</text>`);
        out.push(`<text x="${L.COL.name}" y="${y + 6.6}" font-size="2.7" fill="#333">${esc([m.houseNo, m.villageNo ? `ม.${m.villageNo}` : "", `มาตร ${m.meterNo || "-"}`, m.memberCode].filter(Boolean).join(" · "))}</text>`);
        out.push(`<text x="${L.COL.name}" y="${y + 9.3}" font-size="2.6" fill="${r.owed ? "#b00020" : "#555"}" ${r.owed ? 'font-weight="700"' : ""}>${r.owed ? `ค้างชำระ ฿${r.owed.toLocaleString("th-TH")} (${r.months} เดือน)` : "ไม่มียอดค้าง"}</text>`);
        out.push(`</g>`);
        out.push(`<text x="${L.COL.prev + 9}" y="${y + 6.4}" font-size="5" font-weight="700" text-anchor="middle" font-family="${mono}" fill="#111">${r.prev == null ? "—" : String(r.prev).padStart(4, "0").slice(-4)}</text>`);
      } else {
        out.push(`<text x="${L.COL.name}" y="${y + 6}" font-size="2.8" fill="#888">แถวว่างสำรอง (เขียนรหัสสมาชิกด้วยมือ ระบุตอนตรวจทาน)</text>`);
      }
      // ช่องหลัก
      for (let d = 0; d < L.DIGITS; d++) {
        for (let v = 0; v < 10; v++) {
          const b = L.digitBox(i, d, v);
          out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="#8a919b" stroke-width="0.25"/>`);
          out.push(`<text x="${b.x + b.w / 2}" y="${b.y + b.h / 2 + 1.05}" font-size="2.9" text-anchor="middle" fill="#cdd1d6" font-family="${mono}">${v}</text>`);
        }
      }
      // ช่องพิเศษ
      L.FLAGS.forEach(f => {
        const b = L.flagBox(i, f.id);
        out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#fff" stroke="#8a919b" stroke-width="0.3"/>`);
      });
    }
    // ท้ายแผ่น
    out.push(`<text x="22" y="199" font-size="3.2" fill="#111">ผู้จด ________________________  วันที่จด ____/____/________  ผู้ตรวจ ________________________</text>`);
    out.push(`<text x="22" y="204" font-size="2.6" fill="#666">แผนสำรองของระบบ TKT Water Smart · อ่านด้วยแอปเจ้าหน้าที่ (ปุ่ม "ถ่ายใบจดมือ") · ห้ามพับ/ขยำตรงช่องกากบาท</text>`);
    out.push(`</svg>`);
    return out.join("");
  }

  function thDateTime() { return new Date().toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }); }

  function open(o) {
    const result = build(o);
    const printedAt = thDateTime();
    const html = `<div class="ps-wrap">${result.pages.map(pg => `<div class="ps-page">${svgPage(pg, { qr: qrDataUrl(pg.payload), title: o.title, printedAt })}</div>`).join("")}</div>`;
    TKTPrint.open("doc", {
      label: `ใบจดมิเตอร์สำรอง (${result.pages.length} แผ่น)`,
      icon: "fa-table-cells",
      page: "@page { size: A4 landscape; margin: 0; }",
      hint: "พิมพ์ A4 แนวนอน ขนาด 100% (ห้ามเลือก 'พอดีหน้า') สีขาวดำได้ · ควรลองพิมพ์ 1 แผ่นแล้วถ่ายรูปทดสอบก่อนพิมพ์ทั้งชุด",
      html,
      after: () => {}
    });
    return result;
  }

  return { build, svgPage, open, sortWalk, periodLabel, qrDataUrl };
})();
