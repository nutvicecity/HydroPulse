/**
 * TKT Water Smart System - รับยอดจัดเก็บค่าน้ำจากเซิร์ฟเวอร์ลง Google Sheet (สำรองนอกเครื่อง)
 *
 * ติดตั้ง (ครั้งเดียว ด้วยบัญชี Google ของกองการประปา):
 *   1. สร้าง Google Sheet ใหม่ → ส่วนขยาย → Apps Script → ลบโค้ดเดิม วางไฟล์นี้ทั้งไฟล์ → บันทึก
 *   2. ตั้งค่าโปรเจกต์ (รูปเฟือง) → Script Properties → เพิ่ม TOKEN = รหัสลับยาว ๆ (≥16 ตัว ไม่ใช้ที่อื่น)
 *   3. Deploy → New deployment → Web app · Execute as: Me · Who has access: Anyone → คัดลอก Web app URL (…/exec)
 *   4. หน้า "จัดเก็บค่าน้ำ" → ตั้งค่า → สำรองขึ้น Google Sheet → วาง URL + TOKEN → บันทึกและส่งทดสอบ
 *
 * เซิร์ฟเวอร์ส่งเฉพาะรายการที่เปลี่ยน (ทุกชั่วโมง + ทันทีที่สร้างใบนำส่ง) · แถวเดียวกันอ้างอิงด้วยเลขที่ = เขียนทับ ไม่ซ้ำ
 * ไม่มีชื่อ-ที่อยู่ผู้ใช้น้ำ (มีแค่เลขสมาชิก)
 */
var SHEETS = {
  receipts: { name: "ใบเสร็จรับเงิน", cols: ["no", "date", "issuedAt", "memberCode", "period", "usage", "amount", "method", "by", "status", "remitNo", "cancelReason"],
    head: ["เลขที่ใบเสร็จ", "วันที่", "เวลาออก", "เลขสมาชิก", "รอบบิล", "ใช้น้ำ (ลบ.ม.)", "จำนวนเงิน", "วิธีชำระ", "ผู้รับเงิน", "สถานะ", "ใบนำส่ง", "เหตุผลยกเลิก"] },
  remittances: { name: "ใบนำส่งเงิน", cols: ["no", "date", "createdAt", "by", "count", "total", "cash", "transfer", "cheque", "cashier", "moneyorder", "status", "receipts"],
    head: ["เลขที่ใบนำส่ง", "วันที่", "เวลาสร้าง", "ผู้นำส่ง", "จำนวนใบเสร็จ", "รวมเงิน", "เงินสด", "โอน/EDC", "เช็ค", "แคชเชียร์เช็ค", "ตั๋วแลกเงิน", "สถานะ", "เลขใบเสร็จ"] }
};

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var body = JSON.parse(e.postData.contents);
    var token = PropertiesService.getScriptProperties().getProperty("TOKEN");
    if (!token || body.token !== token) return json_({ ok: false, error: "token ไม่ถูกต้อง" });
    var n = 0;
    Object.keys(SHEETS).forEach(function (k) { n += upsert_(SHEETS[k], body[k] || []); });
    return json_({ ok: true, rows: n });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function upsert_(def, rows) {
  if (!rows.length) return 0;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(def.name) || ss.insertSheet(def.name);
  if (sh.getLastRow() === 0) { sh.appendRow(def.head); sh.setFrozenRows(1); sh.getRange(1, 1, 1, def.head.length).setFontWeight("bold"); }
  var last = sh.getLastRow();
  var keys = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  rows.forEach(function (row) {
    var values = def.cols.map(function (c) { return row[c] === undefined || row[c] === null ? "" : row[c]; });
    var i = keys.indexOf(String(row.no));
    if (i >= 0) sh.getRange(i + 2, 1, 1, values.length).setValues([values]);
    else { sh.appendRow(values); keys.push(String(row.no)); }
  });
  return rows.length;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
