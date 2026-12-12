/**
 * TKT Water Smart System - เรขาคณิตของ "ใบจดมิเตอร์ด้วยมือ" (A4 แนวนอน) — ใช้ร่วมกันระหว่างตัวพิมพ์ (paper-sheet.js) และตัวอ่านรูป (paper-reader.js)
 * หน่วยทั้งหมดเป็นมิลลิเมตรบนหน้ากระดาษ · แก้ค่าที่นี่ที่เดียว ทั้งสองฝั่งจะตรงกันเอง (แต่ใบที่พิมพ์ไปแล้วต้องใช้ตัวอ่านเวอร์ชันเดียวกัน — ดู VERSION ใน QR)
 *
 *   มุมกระดาษมีสี่เหลี่ยมทึบ 4 จุด (ซ้ายบนใหญ่กว่าเพื่อบอกทิศ) → ตัวอ่านใช้จัดภาพที่ถ่ายเอียงให้ตรง
 *   แต่ละแถว = 1 ผู้ใช้น้ำ: ช่องกากบาท 4 หลัก × 10 ช่อง (0-4 แถวบน, 5-9 แถวล่าง) + ช่องพิเศษ 5 ช่อง
 */
window.TKTPaperLayout = (() => {
  const PAGE = { w: 297, h: 210 };
  const ROWS_PER_PAGE = 14;
  const DIGITS = 4;
  const Y0 = 50, PITCH = 10;                       // แถวแรกเริ่มที่ y=50 แถวละ 10 มม.
  const MARKERS = [                                 // จุดอ้างอิงมุม: ศูนย์กลาง + ความกว้าง (มม.) — [0] = ซ้ายบน (ใหญ่)
    { id: "TL", cx: 10, cy: 10, size: 10 },
    { id: "TR", cx: 287, cy: 10, size: 7 },
    { id: "BL", cx: 10, cy: 200, size: 7 },
    { id: "BR", cx: 287, cy: 200, size: 7 }
  ];
  const QR = { x: 244, y: 2, size: 36 };
  const BOX = 4.4, BOX_PITCH = 5.0;
  const GROUP_X = [104, 132, 160, 188];            // ซ้ายสุดของแต่ละหลัก (พัน, ร้อย, สิบ, หน่วย)
  const FLAGS = [                                   // ช่องพิเศษ: ศูนย์กลางแนวนอน
    { id: "noAccess", cx: 222, label: "เข้าไม่ได้" },
    { id: "broken", cx: 231, label: "ชำรุด" },
    { id: "leak", cx: 240, label: "น้ำรั่ว" },
    { id: "cash", cx: 251, label: "เก็บเงินสดแล้ว" },
    { id: "void", cx: 262, label: "ไม่จดแถวนี้" }
  ];
  const COL = { no: 17, name: 24, prev: 82, digitsEnd: 213 };
  const rowY = i => Y0 + i * PITCH;

  /** กรอบของช่อง "หลัก d ค่า v" ในแถว i (ค่า 0-4 แถวบน, 5-9 แถวล่าง) */
  function digitBox(i, d, v) {
    const c = v % 5, r = v < 5 ? 0 : 1;
    return { x: GROUP_X[d] + c * BOX_PITCH + 0.3, y: rowY(i) + 0.4 + r * 4.8, w: BOX, h: BOX };
  }
  function flagBox(i, id) {
    const f = FLAGS.find(x => x.id === id);
    return { x: f.cx - BOX / 2, y: rowY(i) + (PITCH - BOX) / 2, w: BOX, h: BOX };
  }
  return { VERSION: 1, PAGE, ROWS_PER_PAGE, DIGITS, Y0, PITCH, MARKERS, QR, BOX, BOX_PITCH, GROUP_X, FLAGS, COL, rowY, digitBox, flagBox };
})();
