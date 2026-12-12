# กล้องอ่านเลขมิเตอร์ด้วย AI (ถอดออกจากแอปแล้ว — 2026-11-15 ผู้ใช้สั่ง)

ตอนนี้จดมิเตอร์ด้วยการ **พิมพ์เลขอย่างเดียว** (ก่อนใช้งานจริงที่เทศบาล) โค้ดเดิมเก็บไว้ที่นี่เพื่อนำกลับมาได้:

- `meter-ai.mjs` → ย้ายกลับไป `tools/meter-ai.mjs` (อ่านเลขจากรูปด้วย Claude vision, ใช้ตัวแปร ANTHROPIC_API_KEY)
- `meter-cam.js` → ย้ายกลับไป `web/js/meter-cam.js`

ขั้นตอนนำกลับ: (1) ย้ายสองไฟล์กลับ (2) `tools/local-server.mjs`: `import { createMeterReader }`, `meterReader`, ตัวจำกัดความถี่ `aiAllowed`, เส้นทาง `POST /api/meter-read` (ดูใน git history) (3) `web/index.html`: การ์ดกล้อง (`#meterCamBox`, `#btnOpenMeterCam`, `#meterCamLive`, `#meterPhotoBox`) + `<script src="js/meter-cam.js">` (4) `web/js/app.js` `initOCRScanner`: บล็อกกล้อง (5) เพิ่ม `tools/meter-ai.mjs` กลับในลิสต์ไฟล์ของ `droplet-deploy.sh`, `deploy-droplet.ps1`, `server-update.ps1`

APK แอปเจ้าหน้าที่ยังขอสิทธิ์ CAMERA ใน `.github/workflows/android-build.yml` (ไม่ได้ลบ ไม่มีผล)
