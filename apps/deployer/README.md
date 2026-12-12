# TKT Deploy — แอป Android ปุ่มเดียวสำหรับ deploy เซิร์ฟเวอร์ระบบประปา

ทำแบบเดียวกับ `tools/deploy.sh` แต่ไม่ต้องมี Termux/git: เลือก branch → กด DEPLOY → ใส่รหัสผ่านกุญแจ deploy
→ แอปดึงกุญแจ (ที่เข้ารหัสอยู่) จาก `deploy/tkt_deploy_key` ใน repo → ปลดล็อกในเครื่อง → เซ็นป้าย `deploy/<yyyyMMdd-HHmmss>` (SSHSIG)
→ สร้างป้าย + ย้าย `production` ผ่าน GitHub API → รอ `/api/health` เปลี่ยนรุ่น

- ความปลอดภัย: รหัสผ่านไม่ถูกเก็บ · กุญแจไม่ได้ฝังในแอป · ปฏิเสธกุญแจที่ไม่มีรหัสผ่าน · ตรวจลายเซ็นในเครื่อง และเทียบรหัส object ที่ GitHub เก็บกับที่เซ็นก่อนสร้าง ref (ไม่ตรง = ยกเลิก)
- ตั้งค่าครั้งแรก: โทเคน GitHub แบบ Fine-grained เฉพาะ repo นี้ สิทธิ์ **Contents: Read and write** (เก็บใน localStorage ของแอป)
- เซิร์ฟเวอร์ไม่ต้องแก้: ยังตรวจป้ายกับ `D:\TKT\allowed_signers` เหมือนเดิม

## Build
```
npm install
npm test                      # เซ็นด้วยกุญแจทดสอบ แล้ว git verify-tag ต้องผ่าน (ctr + gcm)
npm run bundle && npx cap add android && node tools/make-icons.mjs   # ครั้งแรก (android/ ไม่ขึ้น git)
npm run apk                   # → android/app/build/outputs/apk/debug/app-debug.apk (ต้องมี JDK 21 + Android SDK)
node test/ui.e2e.mjs [โฟลเดอร์ภาพ]   # หน้าจอจริง + GitHub จำลอง + verify-tag
```
