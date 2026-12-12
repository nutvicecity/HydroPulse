# ระบบใบจดมือ (กระดาษ) — พักไว้ (เอาออกจากแอปเมื่อ 2026-11-06)

โค้ดที่ทำเสร็จและทดสอบแล้ว (ภาพจำลอง 89 ข้อ) แต่ถูกถอดออกจากแอปตามที่ผู้ใช้สั่ง ("เอาระบบจดมือออกก่อน")
ไม่ถูกโหลดโดยแอป/APK/เซิร์ฟเวอร์ — เก็บไว้เพื่อกลับมาทำต่อ (ดู PAPER_SHEET_GUIDE.md และ ../PAPER_SHEET_DENSE_DESIGN.md)

## วิธีนำกลับมา
1. ย้าย `web/js/*.js` กลับไป `web/js/` และ `web/vendor/jsqr` กลับไป `web/vendor/`
2. เพิ่มแท็ก `<script>` ใน `web/index.html` ต่อจาก meter-cam.js: `vendor/jsqr/jsQR.js`, `js/paper-layout.js`, `js/cash-claims.js`, `js/paper-sheet.js`, `js/paper-reader.js`, `js/paper-scan.js`
3. เพิ่มการ์ด `#paperCard` / `#cashClaimsCard` ในหน้าจดมิเตอร์ และฟังก์ชัน `initPaperSheets()` ใน app.js (ดูประวัติใน CLAUDE.md)
4. เพิ่ม CSS `.ps-*`, `.psc-*`, `.psr-*`, `.cc-*`
5. ฝั่งเซิร์ฟเวอร์ยังมีเอกสาร `cash-claims` + `claimsAllowed()` ค้างไว้ใน tools/local-server.mjs (ไม่เกี่ยวข้องถ้าไม่ใช้)
6. `tests/papertest.mjs` + `paperlab.js` = ชุดทดสอบ (รันด้วย node papertest.mjs <repo> <outdir>)
