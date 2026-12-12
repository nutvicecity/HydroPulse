/**
 * TKT Water Smart System - รายงานงานจัดเก็บ (แท็บ "รายงาน" ใน web/collect.html)
 *
 *   เลือกรายงาน → ตั้งตัวกรอง (รอบบิล/ช่วงวันที่/หมู่/วิธีชำระ/ผู้รับเงิน/สถานะ/ยอดขั้นต่ำ) → เลือกคอลัมน์ที่ต้องการ →
 *   ดูตัวอย่าง → พิมพ์ (A4 แนวตั้ง/นอน หัวตารางซ้ำทุกหน้า) หรือส่งออก CSV (UTF-8 เปิดใน Excel ได้เลย) เฉพาะส่วนที่เลือกเท่านั้น
 *   ปุ่ม "รายงานส่วนนี้" ตามการ์ดต่าง ๆ ในหน้าอื่นเปิดรายงานนี้พร้อมตัวกรองที่ตรงกับส่วนนั้น
 *
 * อ่านอย่างเดียว: ใช้ข้อมูลที่หน้าจัดเก็บโหลดไว้แล้ว (collect.js → window.TKTCollectData) ไม่เรียก API เพิ่ม ไม่แก้ข้อมูลใดๆ
 * ทุกบทบาทที่เปิดหน้าจัดเก็บได้ (รวมผู้อำนวยการ) ใช้ได้ — สิทธิ์เห็นข้อมูลเท่ากับที่เห็นในแดชบอร์ดอยู่แล้ว
 */
(() => {
  const D = window.TKTCollectData;
  if (!D) return;
  const $ = id => document.getElementById(id);
  const { esc, baht, int, periodLabel, thaiDateShort, time, villageText } = D.fmt;

  // ---------------------------------------------------------------------------
  // ตัวช่วยข้อมูล
  // ---------------------------------------------------------------------------
  const ctx = () => D.get();
  const activeReceipts = c => Object.values(c.col.receipts).filter(r => r.status === "active");
  const memberInfo = (c, rec) => {
    const m = c.byCode.get(rec.memberCode) || {};
    return { name: m.fullName || rec.memberName || rec.memberCode, houseNo: m.houseNo || rec.houseNo || "", village: TKTVillages.keyOf(m) || rec.villageKey || (rec.villageNo ? String(rec.villageNo) : ""), meterNo: m.meterNo || rec.meterNo || "" };
  };
  const billsOf = c => Object.values(c.readings).filter(r => !r.baseline && Number(r.total) > 0);
  const paidMap = c => { const m = new Map(); activeReceipts(c).forEach(r => m.set(`${r.memberCode}|${r.period}`, r)); return m; };
  const round2 = n => Math.round(n * 100) / 100;
  const methodKeys = c => Object.keys(c.col.methods || {});
  const methodName = (c, k) => c.col.methods[k] || k;
  const dayDiff = (a, b) => Math.floor((new Date(a).getTime() - new Date(b).getTime()) / 86_400_000);
  const periodsOf = c => [...new Set(Object.values(c.readings).map(r => r.period))].sort().reverse();
  const villagesOf = c => TKTVillages.keys(c.customers);
  const inRange = (d, f) => (!f.dateFrom || d >= f.dateFrom) && (!f.dateTo || d <= f.dateTo);
  const sortThai = (a, b) => String(a).localeCompare(String(b), "th");
  const monthStart = today => today.slice(0, 8) + "01";
  const isNum = cl => ["money", "int", "pct"].includes(cl.t);

  // ---------------------------------------------------------------------------
  // ตัวกรอง
  // ---------------------------------------------------------------------------
  const FILTERS = {
    period:    { label: "รอบบิล", type: "select", opts: c => periodsOf(c).map(p => [p, periodLabel(p)]), def: c => periodsOf(c)[0] || "" },
    periodAll: { label: "รอบบิล", type: "select", key: "period", opts: c => [["", "ทุกรอบ"], ...periodsOf(c).map(p => [p, periodLabel(p)])], def: () => "" },
    dateFrom:  { label: "ตั้งแต่วันที่", type: "date", def: c => monthStart(c.col.today) },
    dateTo:    { label: "ถึงวันที่", type: "date", def: c => c.col.today },
    village:   { label: "หมู่", type: "select", opts: c => [["", "ทุกหมู่"], ...villagesOf(c).map(v => [v, TKTVillages.label(v)])], def: () => "" },
    method:    { label: "วิธีชำระ", type: "select", opts: c => [["", "ทุกวิธี"], ...methodKeys(c).map(k => [k, methodName(c, k)])], def: () => "" },
    collector: { label: "ผู้รับเงิน", type: "select", opts: c => [["", "ทุกคน"], ...[...new Set(Object.values(c.col.receipts).map(r => r.byName || r.by).filter(Boolean))].sort(sortThai).map(n => [n, n])], def: () => "" },
    rstatus:   { label: "สถานะใบเสร็จ", type: "select", key: "status", opts: () => [["", "ทั้งหมด"], ["active", "ใช้งาน"], ["cancelled", "ยกเลิก"]], def: () => "" },
    remit:     { label: "การนำส่ง", type: "select", opts: () => [["", "ทั้งหมด"], ["yes", "นำส่งแล้ว"], ["no", "รอนำส่ง"]], def: () => "" },
    tstatus:   { label: "สถานะใบนำส่ง", type: "select", key: "status", opts: () => [["", "ทั้งหมด"], ["active", "ใช้งาน"], ["cancelled", "ยกเลิก"]], def: () => "" },
    paid:      { label: "การชำระ", type: "select", opts: () => [["", "ทั้งหมด"], ["paid", "ชำระแล้ว"], ["unpaid", "ค้างชำระ"]], def: () => "" },
    printed:   { label: "ใบแจ้งหนี้", type: "select", opts: () => [["", "ทั้งหมด"], ["yes", "พิมพ์แล้ว"], ["no", "ยังไม่พิมพ์"]], def: () => "" },
    minAmount: { label: "ยอดตั้งแต่ (บาท)", type: "number", def: () => "" },
    minPeriods:{ label: "ค้างตั้งแต่ (รอบ)", type: "number", def: () => "" }
  };

  function filterText(rep, f, c) {
    const parts = [];
    (rep.filters || []).forEach(name => {
      const spec = FILTERS[name], key = spec.key || name, v = f[key];
      if (v === "" || v == null) return;
      if (spec.type === "select") { const o = spec.opts(c).find(x => String(x[0]) === String(v)); parts.push(`${spec.label}: ${o ? o[1] : v}`); }
      else if (spec.type === "date") parts.push(`${spec.label} ${thaiDateShort(v + "T12:00:00")}`);
      else parts.push(`${spec.label} ${v}`);
    });
    return parts.join(" · ") || "ทั้งหมด (ไม่กรอง)";
  }

  // ---------------------------------------------------------------------------
  // นิยามรายงาน — columns: { k, l, t: text|int|money|date|time|period|village|pct, sum?: true, off?: true (ปิดไว้ก่อน) }
  // ---------------------------------------------------------------------------
  const col = (k, l, t = "text", extra = {}) => ({ k, l, t, ...extra });
  const methodCols = c => methodKeys(c).map(k => col("m_" + k, methodName(c, k), "money", { sum: true }));
  const rateCol = () => col("rate", "อัตราจัดเก็บ", "pct", { calc: "rate" });

  const REPORTS = [
    {
      id: "summary", group: "ภาพรวม", icon: "fa-chart-column", title: "สรุปการจัดเก็บรายรอบบิล",
      desc: "ยอดแจ้งหนี้ ยอดเก็บได้ ยอดค้าง และอัตราจัดเก็บ แยกตามรอบบิล",
      filters: [],
      columns: () => [col("period", "รอบบิล", "period"), col("members", "จดมิเตอร์ (ราย)", "int", { sum: true }), col("billCount", "ใบแจ้งหนี้ (ใบ)", "int", { sum: true }), col("billed", "ยอดแจ้งหนี้", "money", { sum: true }),
        col("paidCount", "ใบเสร็จ (ใบ)", "int", { sum: true }), col("paid", "เก็บได้", "money", { sum: true }), col("arrears", "ค้างชำระ", "money", { sum: true }), rateCol(), col("cancelled", "ใบเสร็จที่ยกเลิก", "int", { sum: true })],
      rows: (f, c) => periodsOf(c).sort().map(p => {
        const recs = Object.values(c.readings).filter(r => r.period === p), bills = recs.filter(r => !r.baseline && Number(r.total) > 0);
        const rc = activeReceipts(c).filter(r => r.period === p), billed = round2(bills.reduce((s, r) => s + Number(r.total), 0)), paid = round2(rc.reduce((s, r) => s + r.amount, 0));
        return { period: p, members: recs.filter(r => !r.imported).length, billCount: bills.length, billed, paidCount: rc.length, paid, arrears: round2(billed - paid), rate: billed ? (paid / billed) * 100 : 0, cancelled: Object.values(c.col.receipts).filter(r => r.period === p && r.status !== "active").length };
      })
    },
    {
      id: "daily", group: "ภาพรวม", icon: "fa-calendar-day", title: "สรุปรายรับรายวัน",
      desc: "จำนวนใบเสร็จและยอดเงินรายวัน แยกตามวิธีชำระ (เฉพาะใบเสร็จที่ใช้งาน)",
      filters: ["dateFrom", "dateTo"],
      columns: c => [col("date", "วันที่", "date"), col("count", "ใบเสร็จ (ใบ)", "int", { sum: true }), ...methodCols(c), col("total", "รวมเงิน", "money", { sum: true }), col("remitted", "นำส่งแล้ว", "money", { sum: true }), col("cancelled", "ยกเลิก (ใบ)", "int", { sum: true })],
      rows: (f, c) => {
        const all = Object.values(c.col.receipts).filter(r => inRange(r.date, f)), days = [...new Set(all.map(r => r.date))].sort();
        return days.map(d => {
          const act = all.filter(r => r.date === d && r.status === "active");
          const row = { date: d, count: act.length, total: round2(act.reduce((s, r) => s + r.amount, 0)), remitted: round2(act.filter(r => r.remitNo).reduce((s, r) => s + r.amount, 0)), cancelled: all.filter(r => r.date === d && r.status !== "active").length };
          methodKeys(c).forEach(k => { row["m_" + k] = round2(act.filter(r => r.method === k).reduce((s, r) => s + r.amount, 0)); });
          return row;
        });
      }
    },
    {
      id: "receipts", group: "การรับเงิน", icon: "fa-receipt", title: "รายการใบเสร็จรับเงิน",
      desc: "ใบเสร็จทุกใบ (รวมที่ยกเลิก) กรองตามวัน รอบบิล หมู่ วิธีชำระ ผู้รับเงิน การนำส่ง",
      filters: ["dateFrom", "dateTo", "periodAll", "village", "method", "collector", "rstatus", "remit"],
      columns: () => [col("no", "เลขที่ใบเสร็จ"), col("date", "วันที่", "date"), col("time", "เวลา", "time"), col("memberCode", "เลขสมาชิก"), col("name", "ชื่อ-สกุล"), col("houseNo", "บ้านเลขที่"), col("village", "หมู่", "village"),
        col("period", "รอบบิล", "period"), col("usage", "ใช้น้ำ (ลบ.ม.)", "int", { sum: true }), col("amount", "จำนวนเงิน", "money", { sum: true }), col("method", "วิธีชำระ"), col("byName", "ผู้รับเงิน"), col("remitNo", "ใบนำส่ง"),
        col("status", "สถานะ"), col("cancelReason", "เหตุผลที่ยกเลิก", "text", { off: true })],
      rows: (f, c) => Object.values(c.col.receipts).filter(r => inRange(r.date, f) && (!f.period || r.period === f.period) && (!f.method || r.method === f.method) && (!f.collector || (r.byName || r.by) === f.collector)
        && (!f.status || (f.status === "active" ? r.status === "active" : r.status !== "active")) && (!f.remit || (f.remit === "yes" ? !!r.remitNo : !r.remitNo))
        && (!f.village || String(memberInfo(c, r).village) === String(f.village))).sort((a, b) => (a.issuedAt || "").localeCompare(b.issuedAt || "") || a.seq - b.seq).map(r => {
        const m = memberInfo(c, r);
        return { no: r.no, date: r.date, time: r.issuedAt, memberCode: r.memberCode, name: m.name, houseNo: m.houseNo, village: m.village, period: r.period, usage: Number(r.usage) || 0, amount: r.amount, method: methodName(c, r.method), byName: r.byName || r.by || "",
          remitNo: r.remitNo || "", status: r.status === "active" ? (r.remitNo ? "นำส่งแล้ว" : "รอนำส่ง") : "ยกเลิก", cancelReason: r.cancelReason || "", _off: r.status !== "active" };
      }),
      sumIf: row => !row._off
    },
    {
      id: "byCollector", group: "การรับเงิน", icon: "fa-user-tie", title: "สรุปตามผู้รับเงิน",
      desc: "ยอดที่ผู้รับเงินแต่ละคนเก็บได้ในช่วงวันที่ แยกตามวิธีชำระ",
      filters: ["dateFrom", "dateTo"],
      columns: c => [col("name", "ผู้รับเงิน"), col("count", "ใบเสร็จ (ใบ)", "int", { sum: true }), ...methodCols(c), col("total", "รวมเงิน", "money", { sum: true }), col("cancelled", "ยกเลิก (ใบ)", "int", { sum: true }), col("cancelledAmount", "ยอดที่ยกเลิก", "money", { sum: true })],
      rows: (f, c) => {
        const all = Object.values(c.col.receipts).filter(r => inRange(r.date, f)), names = [...new Set(all.map(r => r.byName || r.by || "-"))].sort(sortThai);
        return names.map(n => {
          const mine = all.filter(r => (r.byName || r.by || "-") === n), act = mine.filter(r => r.status === "active"), bad = mine.filter(r => r.status !== "active");
          const row = { name: n, count: act.length, total: round2(act.reduce((s, r) => s + r.amount, 0)), cancelled: bad.length, cancelledAmount: round2(bad.reduce((s, r) => s + r.amount, 0)) };
          methodKeys(c).forEach(k => { row["m_" + k] = round2(act.filter(r => r.method === k).reduce((s, r) => s + r.amount, 0)); });
          return row;
        });
      }
    },
    {
      id: "remittances", group: "การรับเงิน", icon: "fa-file-signature", title: "รายการใบนำส่งเงิน",
      desc: "ใบนำส่งเงินที่สร้างแล้ว พร้อมยอดแยกตามวิธีชำระและเลขใบเสร็จที่รวมอยู่",
      filters: ["dateFrom", "dateTo", "tstatus"],
      columns: c => [col("no", "เลขที่ใบนำส่ง"), col("date", "วันที่", "date"), col("time", "เวลา", "time"), col("byName", "ผู้นำส่ง"), col("position", "ตำแหน่ง"), col("count", "ใบเสร็จ (ใบ)", "int", { sum: true }),
        ...methodKeys(c).map(k => col("m_" + k, methodName(c, k), "money", { sum: true, off: true })), col("total", "รวมเงิน", "money", { sum: true }), col("status", "สถานะ"), col("cancelReason", "เหตุผลที่ยกเลิก", "text", { off: true }), col("receipts", "เลขที่ใบเสร็จ", "text", { off: true })],
      rows: (f, c) => Object.values(c.col.remittances).filter(t => inRange(t.date, f) && (!f.status || (f.status === "active" ? t.status === "active" : t.status !== "active"))).sort((a, b) => (a.seq || 0) - (b.seq || 0)).map(t => {
        const row = { no: t.no, date: t.date, time: t.createdAt, byName: t.byName || t.by || "", position: t.position || "", count: t.receipts.length, total: t.total, status: t.status === "active" ? "ใช้งาน" : "ยกเลิก", cancelReason: t.cancelReason || "", receipts: t.receipts.join(" "), _off: t.status !== "active" };
        methodKeys(c).forEach(k => { row["m_" + k] = (t.totals && t.totals[k]) || 0; });
        return row;
      }),
      sumIf: row => !row._off
    },
    {
      id: "readings", group: "ใบแจ้งหนี้และค่าน้ำ", icon: "fa-file-invoice", title: "รายการจดมิเตอร์ / ใบแจ้งหนี้",
      desc: "ค่าจดมิเตอร์ทุกราย ใช้น้ำเท่าไร ยอดเท่าไร ชำระหรือยัง พิมพ์ใบแจ้งหนี้แล้วหรือไม่",
      filters: ["period", "village", "paid", "printed"],
      columns: () => [col("memberCode", "เลขสมาชิก"), col("name", "ชื่อ-สกุล"), col("houseNo", "บ้านเลขที่"), col("village", "หมู่", "village"), col("meterNo", "เลขมาตร"), col("prev", "เลขครั้งก่อน", "int"), col("reading", "เลขครั้งนี้", "int"),
        col("usage", "ใช้น้ำ (ลบ.ม.)", "int", { sum: true }), col("water", "ค่าน้ำ", "money", { sum: true }), col("meterFee", "ค่ารักษามาตร", "money", { sum: true }), col("total", "รวมเงิน", "money", { sum: true }), col("at", "วันที่จด", "date"),
        col("readBy", "ผู้จด", "text", { off: true }), col("paid", "การชำระ"), col("receiptNo", "เลขที่ใบเสร็จ", "text", { off: true }), col("printed", "ใบแจ้งหนี้", "text", { off: true })],
      rows: (f, c) => {
        const paid = paidMap(c);
        return billsOf(c).filter(r => !f.period || r.period === f.period).map(r => ({ r, m: memberInfo(c, r), rc: paid.get(`${r.memberCode}|${r.period}`), pr: !!c.col.printed[`${r.memberCode}|${r.period}`] }))
          .filter(x => (!f.village || String(x.m.village) === String(f.village)) && (!f.paid || (f.paid === "paid" ? !!x.rc : !x.rc)) && (!f.printed || (f.printed === "yes" ? x.pr : !x.pr)))
          .sort((a, b) => sortThai(a.r.memberCode, b.r.memberCode)).map(({ r, m, rc, pr }) => {
            const usage = Number(r.usage) || 0, total = Number(r.total) || 0, water = Math.min(total, usage * 5);
            return { memberCode: r.memberCode, name: m.name, houseNo: m.houseNo, village: m.village, meterNo: m.meterNo, prev: r.prev, reading: r.reading, usage, water: round2(water), meterFee: round2(total - water), total, at: (r.at || "").slice(0, 10),
              readBy: r.byName || r.by || "", paid: rc ? "ชำระแล้ว" : "ค้างชำระ", receiptNo: rc ? rc.no : "", printed: pr ? "พิมพ์แล้ว" : "ยังไม่พิมพ์" };
          });
      }
    },
    {
      id: "unread", group: "ใบแจ้งหนี้และค่าน้ำ", icon: "fa-clipboard-question", title: "ผู้ใช้น้ำที่ยังไม่ได้จดมิเตอร์",
      desc: "รายชื่อผู้ใช้น้ำที่ยังไม่มีค่าจดในรอบบิลที่เลือก — ใช้ติดตามงานจดมิเตอร์",
      filters: ["period", "village"],
      columns: () => [col("memberCode", "เลขสมาชิก"), col("name", "ชื่อ-สกุล"), col("houseNo", "บ้านเลขที่"), col("village", "หมู่", "village"), col("meterNo", "เลขมาตร"), col("lastPeriod", "จดครั้งล่าสุด", "period"), col("lastReading", "เลขมาตรล่าสุด", "int")],
      rows: (f, c) => {
        if (!f.period) return [];
        const by = new Map();
        Object.values(c.readings).forEach(r => { const a = by.get(r.memberCode) || []; a.push(r); by.set(r.memberCode, a); });
        return c.customers.filter(m => !m.cancelled && (!f.village || TKTVillages.keyOf(m) === String(f.village)) && !(by.get(m.memberCode) || []).some(r => r.period === f.period))
          .sort((a, b) => sortThai(a.memberCode, b.memberCode)).map(m => {
            const last = (by.get(m.memberCode) || []).filter(r => r.period < f.period).sort((a, b) => (a.period < b.period ? 1 : -1))[0];
            return { memberCode: m.memberCode, name: m.fullName, houseNo: m.houseNo || "", village: TKTVillages.keyOf(m), meterNo: m.meterNo || "", lastPeriod: last ? last.period : "", lastReading: last ? last.reading : "" };
          });
      }
    },
    {
      id: "byVillage", group: "ผู้ใช้น้ำและยอดค้าง", icon: "fa-map-pin", title: "สรุปตามหมู่บ้าน",
      desc: "ผู้ใช้น้ำ จดแล้ว/ยังไม่จด ยอดแจ้งหนี้ ยอดเก็บได้ ยอดค้าง และอัตราจัดเก็บ ของแต่ละหมู่ในรอบบิลที่เลือก",
      filters: ["period"],
      columns: () => [col("village", "หมู่", "village"), col("members", "ผู้ใช้น้ำ (ราย)", "int", { sum: true }), col("read", "จดแล้ว (ราย)", "int", { sum: true }), col("unread", "ยังไม่จด (ราย)", "int", { sum: true }),
        col("billed", "ยอดแจ้งหนี้", "money", { sum: true }), col("paid", "เก็บได้", "money", { sum: true }), col("arrears", "ค้างชำระ", "money", { sum: true }), rateCol()],
      rows: (f, c) => {
        const map = new Map(), g = k => map.get(k) || map.set(k, { village: k, members: 0, read: 0, billed: 0, paid: 0 }).get(k);
        c.customers.forEach(m => { g(TKTVillages.keyOf(m)).members++; });
        Object.values(c.readings).filter(r => r.period === f.period).forEach(r => { const x = g(memberInfo(c, r).village || ""); if (!r.imported) x.read++; if (!r.baseline) x.billed += Number(r.total) || 0; });
        activeReceipts(c).filter(r => r.period === f.period).forEach(r => { g(memberInfo(c, r).village || String(r.villageKey || r.villageNo || "")).paid += r.amount; });
        return [...map.values()].sort((a, b) => (a.village ? 0 : 1) - (b.village ? 0 : 1) || TKTVillages.sortKeys(a.village, b.village)).map(x => ({ ...x, unread: Math.max(0, x.members - x.read), billed: round2(x.billed), paid: round2(x.paid), arrears: round2(x.billed - x.paid), rate: x.billed ? (x.paid / x.billed) * 100 : 0 }));
      }
    },
    {
      id: "arrears", group: "ผู้ใช้น้ำและยอดค้าง", icon: "fa-hourglass-half", title: "รายชื่อผู้ค้างชำระ (รายใบแจ้งหนี้)",
      desc: "ใบแจ้งหนี้ที่ยังไม่มีใบเสร็จ แยกเป็นรายใบ — บอกวันเกินกำหนดชำระ ใช้ติดตามทวงถาม",
      filters: ["periodAll", "village", "minAmount", "printed"],
      columns: () => [col("memberCode", "เลขสมาชิก"), col("name", "ชื่อ-สกุล"), col("houseNo", "บ้านเลขที่"), col("village", "หมู่", "village"), col("meterNo", "เลขมาตร"), col("period", "รอบบิล", "period"), col("usage", "ใช้น้ำ (ลบ.ม.)", "int", { sum: true }),
        col("total", "ยอดค้าง", "money", { sum: true }), col("due", "ครบกำหนด", "date"), col("overdue", "เกินกำหนด (วัน)", "int"), col("printed", "ใบแจ้งหนี้", "text", { off: true })],
      rows: (f, c) => {
        const paid = paidMap(c), today = c.col.today;
        return billsOf(c).filter(r => !paid.has(`${r.memberCode}|${r.period}`) && (!f.period || r.period === f.period) && (!f.minAmount || Number(r.total) >= Number(f.minAmount))
          && (!f.printed || (f.printed === "yes") === !!c.col.printed[`${r.memberCode}|${r.period}`]))
          .map(r => ({ r, m: memberInfo(c, r) })).filter(x => !f.village || String(x.m.village) === String(f.village))
          .sort((a, b) => (a.r.period < b.r.period ? -1 : a.r.period > b.r.period ? 1 : sortThai(a.r.memberCode, b.r.memberCode))).map(({ r, m }) => {
            const due = new Date(new Date(r.at).getTime() + 15 * 86_400_000).toISOString().slice(0, 10);
            return { memberCode: r.memberCode, name: m.name, houseNo: m.houseNo, village: m.village, meterNo: m.meterNo, period: r.period, usage: Number(r.usage) || 0, total: Number(r.total), due, overdue: Math.max(0, dayDiff(today, due)), printed: c.col.printed[`${r.memberCode}|${r.period}`] ? "พิมพ์แล้ว" : "ยังไม่พิมพ์" };
          });
      }
    },
    {
      id: "arrearsByMember", group: "ผู้ใช้น้ำและยอดค้าง", icon: "fa-user-clock", title: "ผู้ค้างชำระรวมต่อราย",
      desc: "รวมยอดค้างของแต่ละคนทุกรอบ เรียงจากค้างมากไปน้อย — ใช้จัดลำดับการติดตามทวงถาม",
      filters: ["village", "minAmount", "minPeriods"],
      columns: () => [col("memberCode", "เลขสมาชิก"), col("name", "ชื่อ-สกุล"), col("houseNo", "บ้านเลขที่"), col("village", "หมู่", "village"), col("meterNo", "เลขมาตร"), col("count", "ค้าง (รอบ)", "int", { sum: true }),
        col("oldest", "ค้างตั้งแต่", "period"), col("latest", "ล่าสุด", "period"), col("total", "รวมยอดค้าง", "money", { sum: true })],
      rows: (f, c) => {
        const paid = paidMap(c), by = new Map();
        billsOf(c).filter(r => !paid.has(`${r.memberCode}|${r.period}`)).forEach(r => { const a = by.get(r.memberCode) || []; a.push(r); by.set(r.memberCode, a); });
        return [...by.entries()].map(([code, list]) => {
          const m = memberInfo(c, list[0]), ps = list.map(r => r.period).sort();
          return { memberCode: code, name: m.name, houseNo: m.houseNo, village: m.village, meterNo: m.meterNo, count: list.length, oldest: ps[0], latest: ps[ps.length - 1], total: round2(list.reduce((s, r) => s + Number(r.total), 0)) };
        }).filter(x => (!f.village || String(x.village) === String(f.village)) && (!f.minAmount || x.total >= Number(f.minAmount)) && (!f.minPeriods || x.count >= Number(f.minPeriods))).sort((a, b) => b.total - a.total);
      }
    }
  ];

  // ---------------------------------------------------------------------------
  // สร้างข้อมูลรายงาน (ตามตัวกรอง + คอลัมน์ที่เลือก)
  // ---------------------------------------------------------------------------
  const colsKey = id => "tkt.report.cols." + id;
  function selectedCols(rep, all) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(colsKey(rep.id)) || "null"); } catch (e) { /* ไม่มีค่าที่จำไว้ */ }
    return all.filter(cl => (Array.isArray(saved) ? saved.includes(cl.k) : !cl.off));
  }
  function saveCols(rep, keys) { try { localStorage.setItem(colsKey(rep.id), JSON.stringify(keys)); } catch (e) { /* ไม่เป็นไร */ } }

  const display = (cl, v) => {
    if (v === "" || v == null) return "";
    switch (cl.t) {
      case "money": return baht(v);
      case "int": return int(v);
      case "pct": return Number(v).toFixed(1) + "%";
      case "date": return thaiDateShort(String(v).slice(0, 10) + "T12:00:00");
      case "time": return time(v);
      case "period": return periodLabel(v);
      case "village": return villageText(v);
      default: return String(v);
    }
  };
  const csvValue = (cl, v) => {
    if (v === "" || v == null) return "";
    switch (cl.t) {
      case "money": return Number(v).toFixed(2);
      case "int": return String(Number(v));
      case "pct": return Number(v).toFixed(1);
      case "date": return String(v).slice(0, 10);
      case "time": return time(v);
      case "village": return villageText(v);
      default: { const s = String(v); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; }   // กัน Excel ตีความข้อความเป็นสูตร
    }
  };

  function build(rep, f) {
    const c = ctx(), all = rep.columns(c), cols = selectedCols(rep, all), rows = rep.rows(f, c);
    const counted = rep.sumIf ? rows.filter(rep.sumIf) : rows;
    const tot = {};
    cols.forEach(cl => { if (cl.sum) tot[cl.k] = round2(counted.reduce((s, r) => s + (Number(r[cl.k]) || 0), 0)); });
    if (cols.some(cl => cl.calc === "rate")) {
      const b = counted.reduce((s, r) => s + (Number(r.billed) || 0), 0), p = counted.reduce((s, r) => s + (Number(r.paid) || 0), 0);
      tot.rate = b ? (p / b) * 100 : 0;
    }
    return { rep, all, cols, rows, tot, hasTotal: Object.keys(tot).length > 0, counted: counted.length, text: filterText(rep, f, c) };
  }

  // ---------------------------------------------------------------------------
  // แสดงผลหน้ารายงาน
  // ---------------------------------------------------------------------------
  let cur = null, filters = {}, lastBuilt = null;
  const PREVIEW_MAX = 300;

  function renderList() {
    const groups = [...new Set(REPORTS.map(r => r.group))];
    $("rpList").innerHTML = groups.map(g => `<div class="rp-group"><h4>${esc(g)}</h4><div class="rp-cards">${REPORTS.filter(r => r.group === g).map(r =>
      `<button type="button" class="rp-card${cur && cur.id === r.id ? " on" : ""}" data-rp-open="${r.id}"><i class="fas ${r.icon}"></i><b>${esc(r.title)}</b><small>${esc(r.desc)}</small></button>`).join("")}</div></div>`).join("");
  }

  function renderFilters() {
    const c = ctx();
    $("rpFilters").innerHTML = (cur.filters || []).map(name => {
      const spec = FILTERS[name], key = spec.key || name, id = "rpf_" + key;
      if (spec.type === "select") {
        return `<label>${esc(spec.label)} <select id="${id}" data-f="${key}">${spec.opts(c).map(([v, l]) => `<option value="${esc(v)}"${String(filters[key] ?? "") === String(v) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
      }
      return `<label>${esc(spec.label)} <input id="${id}" data-f="${key}" type="${spec.type}" ${spec.type === "number" ? 'min="0" step="1" inputmode="numeric" style="width:7em"' : ""} value="${esc(filters[key] ?? "")}"></label>`;
    }).join("") || `<span class="col-hint">รายงานนี้ไม่มีตัวกรอง</span>`;
  }

  function renderCols() {
    const all = cur.columns(ctx()), sel = new Set(selectedCols(cur, all).map(x => x.k));
    $("rpCols").innerHTML = all.map(cl => `<label class="col-check"><input type="checkbox" data-col="${cl.k}"${sel.has(cl.k) ? " checked" : ""}> ${esc(cl.l)}</label>`).join("");
  }

  function renderResult() {
    if (!cur) return;
    lastBuilt = build(cur, filters);
    const b = lastBuilt, n = b.rows.length;
    const head = `<tr>${b.cols.map(cl => `<th class="${isNum(cl) ? "r" : ""}">${esc(cl.l)}</th>`).join("")}</tr>`;
    const body = b.rows.slice(0, PREVIEW_MAX).map(r => `<tr class="${r._off ? "off" : ""}">${b.cols.map(cl => `<td class="${isNum(cl) ? "r" : ""}">${esc(display(cl, r[cl.k]))}</td>`).join("")}</tr>`).join("");
    const foot = b.hasTotal ? `<tr class="rp-total">${b.cols.map((cl, i) => `<td class="${isNum(cl) ? "r" : ""}">${i === 0 ? `รวม (${int(b.counted)} รายการ)` : (cl.k in b.tot ? esc(display(cl, b.tot[cl.k])) : "")}</td>`).join("")}</tr>` : "";
    $("rpTable").innerHTML = `<thead>${head}</thead><tbody>${body || `<tr><td colspan="${Math.max(1, b.cols.length)}" class="col-empty">${b.cols.length ? "ไม่มีข้อมูลตามตัวกรองนี้" : "เลือกคอลัมน์อย่างน้อย 1 คอลัมน์"}</td></tr>`}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}`;
    $("rpSummary").textContent = `${int(n)} รายการ · ${b.text}` + (n > PREVIEW_MAX ? ` · ตัวอย่างแสดง ${PREVIEW_MAX} แรก (พิมพ์/ส่งออกจะรวมทั้งหมด)` : "");
    const none = !n || !b.cols.length;
    $("rpPrint").disabled = none; $("rpCsv").disabled = none;
  }

  function openReport(id, preset = {}) {
    cur = REPORTS.find(r => r.id === id);
    if (!cur) return;
    const c = ctx();
    filters = {};
    (cur.filters || []).forEach(name => { const spec = FILTERS[name]; filters[spec.key || name] = spec.def(c); });
    Object.entries(preset).forEach(([k, v]) => { if (v !== undefined && v !== null) filters[k] = v; });
    $("rpBox").hidden = false;
    $("rpTitle").innerHTML = `<i class="fas ${cur.icon}"></i> ${esc(cur.title)}`;
    $("rpDesc").textContent = cur.desc;
    renderList(); renderFilters(); renderCols(); renderResult();
  }

  // ---------------------------------------------------------------------------
  // ส่งออก CSV + พิมพ์
  // ---------------------------------------------------------------------------
  function exportCsv() {
    const b = lastBuilt; if (!b) return;
    const q = v => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [b.cols.map(cl => q(cl.l)).join(",")];
    b.rows.forEach(r => lines.push(b.cols.map(cl => q(csvValue(cl, r[cl.k]))).join(",")));
    if (b.hasTotal) lines.push(b.cols.map((cl, i) => q(i === 0 ? `รวม ${b.counted} รายการ` : (cl.k in b.tot ? csvValue(cl, b.tot[cl.k]) : ""))).join(","));
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `tkt-report-${b.rep.id}-${ctx().col.today.replace(/-/g, "")}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    D.msg(`ส่งออก ${b.rows.length} รายการแล้ว (${a.download})`);
  }

  async function printReport() {
    const b = lastBuilt; if (!b) return;
    const c = ctx();
    const orient = $("rpOrient").value === "auto" ? (b.cols.length > 7 ? "landscape" : "portrait") : $("rpOrient").value;
    const dense = b.cols.length > 12 ? "dense" : "";
    const now = new Date(), who = c.me.displayName || c.me.username || "";
    const html = `<div class="rp-doc ${dense}">
      <div class="pr-head"><img src="images/tkt_logo.png" alt=""><div><b>${esc(D.ORG.name)}</b><span>${esc(D.ORG.division)}</span></div>
        <div class="pr-title">${esc(b.rep.title)}<small>${esc(b.text)}</small></div></div>
      <table class="rp-print"><thead><tr><th class="c">ที่</th>${b.cols.map(cl => `<th class="${isNum(cl) ? "r" : ""}">${esc(cl.l)}</th>`).join("")}</tr></thead>
        <tbody>${b.rows.map((r, i) => `<tr class="${r._off ? "off" : ""}"><td class="c">${i + 1}</td>${b.cols.map(cl => `<td class="${isNum(cl) ? "r" : ""}">${esc(display(cl, r[cl.k]))}</td>`).join("")}</tr>`).join("")}</tbody>
        ${b.hasTotal ? `<tfoot><tr><td></td>${b.cols.map((cl, i) => `<td class="${isNum(cl) ? "r" : ""}">${i === 0 ? `รวม ${int(b.counted)} รายการ` : (cl.k in b.tot ? esc(display(cl, b.tot[cl.k])) : "")}</td>`).join("")}</tr></tfoot>` : ""}</table>
      <div class="rp-foot"><span>จัดทำโดย ${esc(who)} · พิมพ์เมื่อ ${thaiDateShort(now)} ${time(now)} · ข้อมูล ณ ${c.loadedAt ? time(c.loadedAt) : "-"}</span><span>รวม ${int(b.rows.length)} รายการ</span></div>
      <div class="rp-sign"><div>ผู้จัดทำ<br><br>................................<br>( ${esc(who || "................................")} )</div><div>ผู้ตรวจสอบ<br><br>................................<br>(................................)</div></div>
    </div>`;
    const st = document.createElement("style");
    st.id = "rpPageStyle"; st.textContent = `@page { size: A4 ${orient}; margin: 10mm 8mm; }`;
    document.head.appendChild(st);
    try { await D.printPages(html, "report"); } finally { st.remove(); }
  }

  // ---------------------------------------------------------------------------
  // เหตุการณ์
  // ---------------------------------------------------------------------------
  $("rpList").addEventListener("click", e => { const b = e.target.closest("[data-rp-open]"); if (b) { openReport(b.dataset.rpOpen); $("rpBox").scrollIntoView({ behavior: "smooth", block: "start" }); } });
  $("rpFilters").addEventListener("change", e => { const k = e.target.dataset.f; if (!k) return; filters[k] = e.target.value; renderResult(); });
  $("rpFilters").addEventListener("input", e => { if (e.target.type === "number") { filters[e.target.dataset.f] = e.target.value; renderResult(); } });
  $("rpCols").addEventListener("change", () => {
    saveCols(cur, [...$("rpCols").querySelectorAll("[data-col]:checked")].map(x => x.dataset.col));
    renderResult();
  });
  $("rpColsAll").addEventListener("click", () => {
    $("rpCols").querySelectorAll("[data-col]").forEach(x => { x.checked = true; });
    saveCols(cur, [...$("rpCols").querySelectorAll("[data-col]")].map(x => x.dataset.col));
    renderResult();
  });
  $("rpColsReset").addEventListener("click", () => { try { localStorage.removeItem(colsKey(cur.id)); } catch (e) { /* ไม่เป็นไร */ } renderCols(); renderResult(); });
  $("rpPrint").addEventListener("click", () => { printReport().catch(err => D.msg("พิมพ์ไม่สำเร็จ: " + err.message, true)); });
  $("rpCsv").addEventListener("click", exportCsv);

  // ปุ่ม "รายงานส่วนนี้" ตามการ์ดต่าง ๆ: data-rp="รหัสรายงาน" data-rp-set="period=@dash;dateFrom=@today;..."
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-rp]"); if (!b) return;
    const c = ctx(), preset = {};
    const special = { "@dash": () => $("dashPeriod").value || "", "@inv": () => $("invPeriod").value || "", "@invVillage": () => $("invVillage").value || "", "@today": () => c.col.today,
      "@days14": () => new Date(new Date(c.col.today + "T12:00:00").getTime() - 13 * 86_400_000).toISOString().slice(0, 10) };
    String(b.dataset.rpSet || "").split(";").filter(Boolean).forEach(kv => { const [k, v] = kv.split("="); preset[k] = special[v] ? special[v]() : v; });
    D.showTab("reports");
    openReport(b.dataset.rp, preset);
    $("rpBox").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  window.TKTReports = {
    render() { renderList(); if (cur) { renderFilters(); renderCols(); renderResult(); } },
    open: openReport,
    _build: (id, f) => build(REPORTS.find(r => r.id === id), f)   // ใช้ทดสอบ
  };
})();
