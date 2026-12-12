# Server stack — PC โรงผลิตน้ำประปาบ้านนาตาล

| บริการ | หน้าที่ | เข้าใช้งาน |
|---|---|---|
| chirpstack-gateway-bridge | รับข้อมูลจาก Gateway (Semtech UDP) | UDP 1700 (เปิดให้ LAN) |
| chirpstack | LoRaWAN Network Server (AS923) | http://localhost:8080 (เริ่มต้น admin / admin — เปลี่ยนทันที) |
| mosquitto | MQTT broker ภายใน | localhost:1883 |
| node-red | decode + กฎตรวจจับ + แจ้งเตือน LINE | http://localhost:1880 |
| postgres | PostgreSQL 16 + TimescaleDB + PostGIS (ฐาน `tkt_water`, `chirpstack`) | localhost:5432 |
| redis | ใช้ภายใน ChirpStack | — |
| backup | สำรองฐานข้อมูลทุกวัน 02:30 → `server\backups` | — (ดูหัวข้อ "สำรองข้อมูล") |

พอร์ตหน้าเว็บผูกกับ `127.0.0.1` ทั้งหมด — เปิดจากเครื่อง PC เท่านั้น (เข้าจากนอกโรงภายหลังด้วย Tailscale / Cloudflare Tunnel)

## ติดตั้งครั้งแรก (Windows)

1. ติดตั้ง WSL2: เปิด PowerShell แบบ Administrator → `wsl --install` → รีสตาร์ต
2. ติดตั้ง [Docker Desktop](https://www.docker.com/products/docker-desktop/) (เลือก WSL2 backend)
3. Docker Desktop → Settings → General → เปิด **Start Docker Desktop when you sign in**
4. จำกัด RAM ของ WSL2 — สร้างไฟล์ `%UserProfile%\.wslconfig`:
   ```ini
   [wsl2]
   memory=8GB
   ```
5. เตรียมไฟล์รหัสผ่าน:
   ```powershell
   cd server
   copy .env.example .env
   notepad .env   # เปลี่ยนรหัสผ่านทุกตัว
   ```
6. รัน:
   ```powershell
   docker compose up -d --build
   docker compose ps
   ```

## ตั้งค่าให้ระบบขึ้นเองหลังไฟดับ

- BIOS: **Restore on AC Power Loss = Power On**
- Windows: ตั้ง auto-login (`netplwiz`) เพราะ Docker Desktop เริ่มหลังล็อกอินเท่านั้น
- Windows Update: ตั้ง Active hours และเลื่อนการรีสตาร์ตอัตโนมัติ
- ทุก service ตั้ง `restart: unless-stopped` แล้ว — Docker ขึ้นเมื่อไร ระบบขึ้นตาม
- ต่อ PC และ Gateway เข้า UPS

## ตั้งค่า Gateway (Dragino LPS8N)

- Frequency plan: **AS923** (ไทย)
- Service Provider: Custom / Private LoRaWAN — Semtech UDP
- Server address: IP ของ PC นี้ในวง LAN, Uplink/Downlink port: `1700`
- Windows Firewall: อนุญาต UDP 1700 ขาเข้า
- จากนั้นใน ChirpStack: เพิ่ม Gateway ด้วย Gateway EUI ของเครื่อง

## ตรวจสอบการทำงาน

```powershell
docker compose logs -f chirpstack                # ต้องไม่มี error เรื่อง config/region
docker compose exec postgres psql -U postgres -d tkt_water -c "\dt"
docker compose exec mosquitto mosquitto_sub -t "#" -v   # ดูข้อความ MQTT ทั้งหมด
```

## ฐานข้อมูล

- สคริปต์ใน `postgres/init/` รัน **ครั้งเดียว** ตอน volume `postgres-data` ยังว่าง — ถ้าแก้ schema หลังจากนั้นต้องเขียน migration แยก
- ล้างทุกอย่างแล้วเริ่มใหม่ (ข้อมูลหายหมด): `docker compose down -v`
- `sensor_readings` มี PRIMARY KEY `(node_id, metric, time)` → Node-RED ต้องเขียนด้วย
  `INSERT ... ON CONFLICT DO NOTHING` (uplink ที่ส่งซ้ำจะไม่กลายเป็นแถวซ้ำ)
- ชื่อ metric ถูกตรวจด้วย domain `sensor_metric` ทุกตาราง — เพิ่มเซ็นเซอร์ชนิดใหม่ต้องแก้ domain นี้
- ข้อมูลเก่ากว่า 30 วันถูกบีบอัดอัตโนมัติ (ยังอ่าน/query ได้ตามปกติ) · ไม่มีการลบข้อมูลดิบอัตโนมัติ

## สำรองข้อมูล

service `backup` สำรองฐาน `tkt_water` และ `chirpstack` **ทุกวัน 02:30** ลงโฟลเดอร์ `server\backups\`
เก็บไว้ 30 วัน (ตั้งค่า `BACKUP_AT` / `BACKUP_KEEP_DAYS` ใน `docker-compose.yml`) — ทุกไฟล์ถูกตรวจด้วย
`pg_restore --list` ก่อนเก็บ และถ้าเครื่องปิดอยู่ตอน 02:30 จะสำรองทันทีที่ docker ขึ้นมาใหม่

```powershell
docker compose ps backup                                   # (healthy) = สำรองสำเร็จภายใน 26 ชม.
docker compose logs --tail 20 backup                       # ดูผลรอบล่าสุด
docker compose exec backup bash /scripts/pg-backup.sh now  # สำรองทันที (เช่น ก่อนแก้ระบบ)
```

> คำเตือน `pg_dump: warning: there are circular foreign-key constraints ... continuous_agg`
> ขึ้นทุกครั้ง เป็นเรื่องปกติของ TimescaleDB — ไม่กระทบไฟล์สำรอง (ทดสอบกู้คืนแล้ว)

### คัดลอกออกนอกเครื่อง (TOR: อย่างน้อยทุก 7 วัน)

ไฟล์ใน `server\backups` อยู่บนดิสก์เดียวกับฐานข้อมูล — **ถ้าดิสก์เสียหรือเครื่องหาย ไฟล์สำรองหายด้วย**
ต้องคัดลอกไปที่อื่นด้วย Task Scheduler ของ Windows (ตัวอย่าง: ทุกวันอาทิตย์ 08:00 ไปไดรฟ์ USB `E:`
หรือโฟลเดอร์ Google Drive/OneDrive ที่ซิงก์ขึ้นคลาวด์):

```powershell
# รันใน PowerShell แบบ Administrator ครั้งเดียว — แก้ C:\tkt-water\server และ E:\tkt-backup ให้ตรงเครื่อง
$a = New-ScheduledTaskAction -Execute "robocopy.exe" -Argument '"C:\tkt-water\server\backups" "E:\tkt-backup" *.dump /XO /R:2 /W:30'
$t = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 8am
Register-ScheduledTask -TaskName "TKT backup offsite" -Action $a -Trigger $t -User SYSTEM -RunLevel Highest
```

ตรวจทุกเดือนว่าปลายทางมีไฟล์วันที่ล่าสุดจริง

### กู้คืน

ทดลองกู้คืนลงฐานใหม่ (`restore_test`) ก่อนเสมอ — ไม่แตะฐานจริง:

```powershell
$f = "tkt_water_20261109-0230.dump"   # ชื่อไฟล์ใน server\backups
docker compose exec -T postgres psql -U postgres -c "CREATE DATABASE restore_test"
docker compose exec -T postgres psql -U postgres -d restore_test -c "CREATE EXTENSION timescaledb" -c "SELECT timescaledb_pre_restore()"
docker compose exec -T backup pg_restore -h postgres -U postgres -d restore_test --no-owner /backups/$f
docker compose exec -T postgres psql -U postgres -d restore_test -c "SELECT timescaledb_post_restore()" -c "SELECT count(*) FROM sensor_readings"
```

(ข้อความ `... already exists` ระหว่าง pg_restore เป็นเรื่องปกติ — PostGIS/ตาราง catalog ถูกสร้างไว้แล้ว)
กู้ลงฐานจริง: หยุด `node-red` และ `chirpstack` ก่อน แล้วทำขั้นตอนเดียวกันกับฐานชื่อ `tkt_water` ที่สร้างใหม่

## ยังไม่ได้ทำ

- Node-RED flow: MQTT `application/+/device/+/event/up` → บันทึก `sensor_readings` → ตรวจ `thresholds` → `alerts` → LINE
- payload decoder ใน ChirpStack (รอเฟิร์มแวร์โหนด)
- รหัสผ่าน MQTT, adminAuth ของ Node-RED
