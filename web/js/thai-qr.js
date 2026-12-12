/**
 * TKT Water Smart System - สร้าง/อ่านข้อความ Thai QR Payment (มาตรฐาน EMVCo ของธนาคารแห่งประเทศไทย)
 *
 *   promptPay(id, amount)      Tag 29 — โอนเข้า PromptPay (เบอร์มือถือ / เลขบัตรประชาชน / เลขผู้เสียภาษี / e-Wallet)
 *                              ใช้ทดสอบกับบัญชีส่วนตัวระหว่างรอ Biller ID — เงินเข้าแบบไม่มีเลขอ้างอิง ต้องตรวจยอดเอง
 *   billPayment({ billerId, ref1, ref2, amount })
 *                              Tag 30 — Bill Payment ของเทศบาล (Biller ID = เลขผู้เสียภาษี 13 หลัก + suffix 2 หลัก จากธนาคาร)
 *                              ธนาคารส่งผลการชำระกลับมาพร้อม Ref1/Ref2 จึงตัดยอดอัตโนมัติได้
 *   parse(payload)             แยก tag + ตรวจ CRC (ใช้แสดงในหน้าตั้งค่าและในชุดทดสอบ)
 *
 * รูปแบบข้อความ: [tag 2 หลัก][ความยาว 2 หลัก][ค่า] ต่อกัน ปิดท้ายด้วย tag 63 = CRC-16/CCITT-FALSE ของทั้งข้อความรวม "6304"
 */

window.TKTThaiQR = (() => {
  const AID_PROMPTPAY = "A000000677010111";
  const AID_BILLPAY = "A000000677010112";

  const tlv = (tag, value) => tag + String(value.length).padStart(2, "0") + value;
  const digits = s => String(s ?? "").replace(/\D/g, "");

  function crc16(str) {
    let crc = 0xFFFF;
    for (let i = 0; i < str.length; i++) {
      crc ^= str.charCodeAt(i) << 8;
      for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
    return crc.toString(16).toUpperCase().padStart(4, "0");
  }

  // เลขประจำตัว 13 หลัก (บัตรประชาชน/ผู้เสียภาษีนิติบุคคล) ใช้หลักตรวจสอบแบบเดียวกัน
  function validId13(id) {
    if (!/^\d{13}$/.test(id)) return false;
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += +id[i] * (13 - i);
    return (11 - (sum % 11)) % 10 === +id[12];
  }

  // แปลงสิ่งที่ผู้ใช้กรอกเป็นปลายทาง PromptPay → { sub, value, kind } หรือ { error }
  function promptPayTarget(input) {
    const d = digits(input);
    if (/^0[689]\d{8}$/.test(d)) return { sub: "01", value: ("0000000000000" + "66" + d.slice(1)).slice(-13), kind: "เบอร์มือถือ", display: d.replace(/(\d{3})(\d{3})(\d{4})/, "$1-$2-$3") };
    if (d.length === 13) {
      if (!validId13(d)) return { error: "เลข 13 หลักไม่ถูกต้อง (หลักตรวจสอบไม่ตรง) — ตรวจเลขบัตรประชาชน/เลขผู้เสียภาษีอีกครั้ง" };
      return { sub: "02", value: d, kind: "เลขบัตรประชาชน / เลขผู้เสียภาษี", display: d.replace(/(\d)(\d{4})(\d{5})(\d{2})(\d)/, "$1-$2-$3-$4-$5") };
    }
    if (d.length === 15) return { sub: "03", value: d, kind: "e-Wallet ID", display: d };
    return { error: "กรอกเบอร์มือถือ 10 หลัก, เลขบัตรประชาชน/เลขผู้เสียภาษี 13 หลัก หรือ e-Wallet ID 15 หลัก" };
  }

  function amountField(amount) {
    if (amount == null || amount === "") return "";
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0 || n > 9999999) throw new Error("จำนวนเงินไม่ถูกต้อง");
    return tlv("54", n.toFixed(2));
  }

  function finish(body) {
    const s = body + "6304";
    return s + crc16(s);
  }

  // มีจำนวนเงิน = QR ใช้ครั้งเดียว (12) · ไม่มี = QR ถาวร ผู้จ่ายกรอกยอดเอง (11)
  const header = amount => tlv("00", "01") + tlv("01", amount ? "12" : "11");

  function promptPay(id, amount) {
    const t = promptPayTarget(id);
    if (t.error) throw new Error(t.error);
    return finish(header(amount) + tlv("29", tlv("00", AID_PROMPTPAY) + tlv(t.sub, t.value)) +
      tlv("53", "764") + amountField(amount) + tlv("58", "TH"));
  }

  // Biller ID 15 หลัก = เลขผู้เสียภาษี 13 หลัก + suffix 2 หลักที่ธนาคารกำหนด
  function billerError(billerId) {
    const d = digits(billerId);
    if (d.length !== 15) return "Biller ID ต้องเป็นตัวเลข 15 หลัก (เลขผู้เสียภาษี 13 หลัก + suffix 2 หลักที่ธนาคารให้)";
    if (!validId13(d.slice(0, 13))) return "13 หลักแรกของ Biller ID ไม่ใช่เลขผู้เสียภาษีที่ถูกต้อง";
    return null;
  }
  // Ref ตามมาตรฐาน: ตัวเลข/อังกฤษตัวใหญ่ ไม่เกิน 20 ตัว
  const cleanRef = r => String(r ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 20);

  function billPayment({ billerId, ref1, ref2, amount }) {
    const err = billerError(billerId);
    if (err) throw new Error(err);
    const r1 = cleanRef(ref1), r2 = cleanRef(ref2);
    if (!r1) throw new Error("ต้องมี Ref1 (เลขผู้ใช้น้ำ)");
    return finish(header(amount) + tlv("30", tlv("00", AID_BILLPAY) + tlv("01", digits(billerId)) + tlv("02", r1) + (r2 ? tlv("03", r2) : "")) +
      tlv("53", "764") + amountField(amount) + tlv("58", "TH"));
  }

  // แยก TLV ชั้นเดียว (tag 29/30 แยกชั้นย่อยให้ด้วย) + ตรวจ CRC
  function parse(payload) {
    const read = s => {
      const out = [];
      for (let i = 0; i + 4 <= s.length;) {
        const tag = s.slice(i, i + 2), len = +s.slice(i + 2, i + 4);
        if (!Number.isInteger(len) || i + 4 + len > s.length) throw new Error("โครงสร้าง QR เสีย");
        out.push({ tag, value: s.slice(i + 4, i + 4 + len) });
        i += 4 + len;
      }
      return out;
    };
    const fields = read(payload);
    fields.forEach(f => { if (f.tag === "29" || f.tag === "30") f.sub = read(f.value); });
    const crc = fields.find(f => f.tag === "63");
    return { fields, crcOk: !!crc && payload.endsWith(crc.value) && crc16(payload.slice(0, -4)) === crc.value };
  }

  return { promptPay, billPayment, parse, crc16, promptPayTarget, billerError, cleanRef, validId13 };
})();
