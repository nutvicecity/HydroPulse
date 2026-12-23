# HydroPulse

ระบบบริหารจัดการน้ำประปาอัจฉริยะ — เครื่องทดสอบ/เดโมบน DigitalOcean (โคลนจาก TKT Water Smart System ด้วย `tools/hydropulse/build.mjs` ของ repo งานหลัก)

- แดชบอร์ด + แผนที่ GIS + พิกัดมิเตอร์ · มอนิเตอร์ · ระบบจัดเก็บ · แอปจดมิเตอร์ `/meter/` · ระบบปล่อย/อัปเดตแอป (`/publish-app.html`)
- ข้อมูลตัวอย่างทั้งหมด (120 ราย 6 หมู่บ้าน) — **ห้ามใส่ข้อมูลจริง** · แผนที่ศูนย์กลาง 16.124233, 104.117152
- ติดตั้ง/อัปเดต: วาง `tools/droplet/setup.sh` ใน Web Console ของ droplet (ดูหัวไฟล์)
- รันคู่กับบอทบน droplet monney-bots: `tools/droplet/move-to-bots-server.sh` (check / install / update — ห้ามใช้ setup.sh บนเครื่องนั้น)
- เครื่องนี้ไม่ใช่ TKT Water Smart System ของเทศบาลที่นาตาล — มีแถบแดง "เซิร์ฟเวอร์ทดสอบ" ทุกหน้า
