# สร้างแอป Android 2 แอป (Capacitor + GitHub Actions)

แอปเว็บ (โฟลเดอร์ `web/`) ถูกแยกเป็น **2 แอปมือถือ** ด้วยสคริปต์ `tools/build-app.mjs`
แล้วห่อเป็นแอป Android ด้วย **Capacitor** และ build APK ผ่าน **GitHub Actions** (ไม่ต้องติดตั้ง Android Studio บนเครื่องนี้)

| แอป | key | appId | เก็บ view ไหน | ไฟล์ที่ได้ |
|---|---|---|---|---|
| แอปผู้ใช้น้ำ (ประชาชน) | `user` | `th.tkt.watersmart.user` | `view-citizen` | `TKT-WaterSmart-user-debug.apk` |
| แอปเจ้าหน้าที่ประปา | `staff` | `th.tkt.watersmart.staff` | `view-staff` | `TKT-WaterSmart-staff-debug.apk` |

> **ไม่มีหน้าแดชบอร์ด/หลังบ้านในทั้งสองแอป** — `view-admin` (Admin Dashboard & GIS), `view-line` (LINE OA Simulator), หัวเว็บ และแผงคำอธิบายสำหรับเดสก์ท็อป ถูกตัดออกตอน build
> ต้นแบบเว็บ `web/index.html` ยังเปิดดูได้ครบทั้ง 4 view เหมือนเดิม (ใช้สำหรับพัฒนา/เดโมบนคอมพิวเตอร์)

## โครงสร้างที่เกี่ยวข้อง

```
tools/build-app.mjs                  # ตัด web/ → dist/<app>/ + เขียน capacitor.config.json
dist/user/ , dist/staff/             # ผลลัพธ์ (ไม่ขึ้น git) — index.html + css/js/vendor/images
android-user/ , android-staff/       # native project แยกกัน (ไม่ขึ้น git)
capacitor.config.json                # เขียนใหม่ทุกครั้งที่ build (ไม่ขึ้น git)
.github/workflows/android-build.yml  # build APK ทั้ง 2 แอปด้วย matrix (manual)
```

## วิธี build ผ่าน GitHub Actions (แนะนำ)

1. Commit + push การเปลี่ยนแปลงขึ้น GitHub (สาขา `gis-map-layers` หรือสาขาที่ต้องการ)
2. เปิด repo บน GitHub → แท็บ **Actions** → เลือก **"Build Android APK (Capacitor) — 2 แอป"** → **"Run workflow"**
3. เลือกประเภท: **debug** (ติดตั้งได้เลย ใช้ทดสอบ) หรือ **release** (unsigned)
4. รอ ~5–12 นาที → จะได้ **2 artifacts**:
   - `tkt-android-user-<debug|release>` → APK แอปผู้ใช้น้ำ
   - `tkt-android-staff-<debug|release>` → APK แอปเจ้าหน้าที่
5. ดาวน์โหลดแล้วติดตั้งบน Android (ต้องอนุญาต "ติดตั้งจากแหล่งที่ไม่รู้จัก") — ลงได้พร้อมกันทั้งสองแอป เพราะ `appId` ต่างกัน

> workflow เป็น **manual trigger** เท่านั้น → ไม่รันอัตโนมัติ เว้นแต่กดปุ่มเอง

## build บนเครื่องตัวเอง (ต้องมี JDK 21 + Android SDK)

```bat
npm install

:: แอปผู้ใช้น้ำ
node tools/build-app.mjs user
npx cap add android            :: ครั้งแรกครั้งเดียว (สร้างที่ android-user/)
npx cap sync android
cd android-user && gradlew assembleDebug

:: แอปเจ้าหน้าที่
cd ..
node tools/build-app.mjs staff
npx cap add android            :: ครั้งแรกครั้งเดียว (สร้างที่ android-staff/)
npx cap sync android
cd android-staff && gradlew assembleDebug
```

หรือใช้ script สำเร็จรูป (หลัง `cap add` ครั้งแรกแล้ว): `npm run mobile:apk:user` / `npm run mobile:apk:staff`
· `npm run app:list` ดูรายการแอป · `node tools/build-app.mjs user --no-config` สำหรับ preview เท่านั้น

## ระบบอัปเดตแอป (ทุกแอป) — ปล่อยรุ่นใหม่ให้เครื่องที่ติดตั้งไว้แล้ว

แอปมือถือเช็กรุ่นของตัวเองกับ **ทะเบียนเวอร์ชันแอปกลาง** ที่ระบบล็อกอินกลางของเทศบาล (`GET https://<ระบบล็อกอินกลางของหน่วยงาน>/api/apps/releases?app=<รหัสแอป>` สาธารณะ อ่านอย่างเดียว) ตอนเปิดแอป และทุก 6 ชั่วโมง:
มีรุ่นใหม่ = แถบ "มีเวอร์ชันใหม่" [อัปเดต] [ภายหลัง] · เก่ากว่า `minVersionCode` = หน้าจอบังคับอัปเดต (เฉพาะตอนเช็กสำเร็จ ออฟไลน์ไม่ถูกล็อก) · กดอัปเดต = เปิดลิงก์ APK ในเบราว์เซอร์ของเครื่อง แล้วแตะไฟล์ติดตั้งทับ (ข้อมูลและรายการที่ค้างซิงก์ไม่หาย) ·
หน้าเว็บ (เบราว์เซอร์) เทียบ `version` จาก `/api/health` แล้วแจ้ง "ระบบมีเวอร์ชันใหม่ [รีเฟรช]" · โค้ดตัวเช็ก: `web/js/app-update.js` · ทดสอบ: `node tools/test-app-update.mjs .`

| แอป | รหัสในทะเบียน (`releaseId`) | ไฟล์ดาวน์โหลด |
|---|---|---|
| แอปเจ้าหน้าที่ (HydroPulse) | `prapasmart-staff` | `https://<ระบบล็อกอินกลางของหน่วยงาน>/downloads/apps/prapasmart-staff.apk` |
| แอปผู้ใช้น้ำ | `tkt-water-user` | `https://<ระบบล็อกอินกลางของหน่วยงาน>/downloads/apps/tkt-water-user.apk` |

**ปล่อยรุ่นใหม่ (3 ขั้น)**
1. แก้ `versionName` / `versionCode` ใน **`app-release.json`** (เลขเดียวที่ใช้ทั้งฝังในแอปและใน APK · `versionCode` ต้อง **มากกว่า** รุ่นก่อนเสมอ)
2. build: `npm run mobile:apk:staff` (หรือ `:user`) — ต้องใช้ JDK 21 (ของ Android Studio: `C:\Program Files\Android\Android Studio\jbr`) ตั้ง `JAVA_HOME` ก่อน · สคริปต์ตั้ง versionCode ลง `build.gradle` ให้เอง (`tools/set-android-version.mjs`)
3. เผยแพร่: `.\tools\publish-app.ps1 -App staff -Notes "สิ่งที่เปลี่ยน 1 บรรทัด"` — ตรวจว่า APK มีรุ่นตรงกับ `app-release.json` → อัปโหลดขึ้นเซิร์ฟเวอร์ → ลงทะเบียนรุ่นใหม่ (sha256, ขนาด, ข้อความ) → ตรวจจากภายนอก · ใส่ `-MinVersionCode N` เฉพาะเมื่อรุ่นเก่ากว่านี้ใช้งานไม่ได้แล้ว (บังคับทุกเครื่อง) · `-DryRun` ดูก่อนไม่ส่งอะไร

**ข้อควรระวัง**
- APK ต้องเซ็นด้วย **กุญแจเดียวกับรุ่นที่ติดตั้งอยู่** ไม่งั้น Android ไม่ยอมติดตั้งทับ (ต้องถอนแล้วลงใหม่ = ข้อมูลในเครื่องหาย) ตอนนี้ใช้กุญแจ debug ของเครื่องนี้ (`%USERPROFILE%\.android\debug.keystore`) — **สำรองไฟล์นี้ไว้** และ build จากเครื่องนี้เท่านั้น (GitHub Actions ใช้กุญแจ debug คนละดอก)
- รุ่นแรกที่มีตัวเช็กอัปเดต (1.1.0) ต้องติดตั้งเองครั้งแรก 1 ครั้ง หลังจากนั้นอัปเดตผ่านแอปได้เอง
- ระยะยาวควรทำ release keystore + เซ็น APK จริง (หรือขึ้น Play Store) แต่การเปลี่ยนกุญแจ = ทุกเครื่องต้องถอนแล้วลงใหม่ ควรทำก่อนแจกแอปจำนวนมาก
- ทะเบียนเวอร์ชันเก็บที่ `/opt/login-by-toe/data/releases.json` (ไม่อยู่ใน git) — แก้ไฟล์แล้วมีผลทันที ไม่ต้องรีสตาร์ต

## ดูตัวอย่างแอปก่อน build APK

```bat
node tools/build-app.mjs user --no-config
node tools/local-server.mjs        :: เปิด http://localhost:8787/dist/user/
```

หรือเปิดต้นแบบเว็บแล้วใส่ `?app=user` / `?app=staff` ท้าย URL (เช่น `http://localhost:8787/?app=staff`)
เพื่อดูหน้าตาแบบเต็มจอเหมือนในแอปจริงโดยไม่ต้อง build

## สิ่งที่ควรทำก่อนใช้งานจริง

- [x] **กำหนด URL ของ API/เซิร์ฟเวอร์** — `web/js/config.js` เลือก base URL อัตโนมัติ:
  - รันในแอป Capacitor (native) → ค่าเริ่มต้น `http://10.97.151.53:8787` (แก้ได้ในแอป)
  - เปิดจากไฟล์ (`file://`) → `http://localhost:8787`
  - เสิร์ฟผ่าน http(s) อยู่แล้ว → ใช้ origin เดียวกัน (path relative)
  · ในแอปมีปุ่ม **"⚙ เซิร์ฟเวอร์"** มุมขวาล่าง (เหนือแถบเมนู) สำหรับแก้ที่อยู่ (บันทึกใน localStorage `tkt.server.base.v1`) · `capacitor.config.json` ตั้ง `server.cleartext=true` + `android.allowMixedContent=true` เพื่อให้ WebView เรียก http ในวง LAN ได้
- [x] **รวมไลบรารีจาก CDN ไว้ในเครื่อง** — Leaflet 1.9.4, Chart.js 4.4.4, QRCode.js 1.0.0, FontAwesome 6.4.0 (+ Google Fonts self-host) อยู่ที่ `web/vendor/` ทำให้แอปทำงานได้แม้ไม่มีอินเทอร์เน็ต · อัปเดตด้วย `npm run vendor:fetch`
- [x] **แยก 2 แอป + ตัดหน้าแดชบอร์ด** — `tools/build-app.mjs` (build-time split), CSS app shell เต็มจอ + safe-area, เมนูล่างของแอปผู้ใช้น้ำเลื่อนไปยังส่วนที่เลือกได้จริง
- [ ] **เพิ่มระบบ login/auth** ก่อนเปิดใช้จริง (ทั้งสองแอปยังไม่มีผู้ยืนยันตัวตน — เจ้าหน้าที่ควรล็อกอินก่อนจดมิเตอร์)
- [ ] **ไอคอน/หน้าจอเปิดแอปแยกกัน** ให้ผู้ใช้แยกออกว่าอันไหนคือแอปประชาชน/แอปเจ้าหน้าที่ (ตอนนี้ใช้ไอคอน default ของ Capacitor)
- [ ] **release ที่เซ็นชื่อ (APK signed)** หรือส่งขึ้น Play Store

## หมายเหตุ

- โฟลเดอร์ `android-user/`, `android-staff/`, `dist/` และ `capacitor.config.json` **ไม่ขึ้น git** — สร้างใหม่ได้ทุกครั้ง (`capacitor.config.json` เขียนโดย `tools/build-app.mjs` พร้อม `android.path` แยกต่อแอป)
- ไลบรารีภายนอกทั้งหมดอยู่ใน `web/vendor/` (ขึ้น git) — ไม่พึ่ง CDN ตอนใช้งาน · อัปเดตด้วย `npm run vendor:fetch`
- `tools/local-server.mjs` รองรับ MIME ของ `.woff2/.woff/.ttf/.eot` (เสิร์ฟฟอนต์ในเครื่องได้ถูกต้อง)
- APK release ที่ได้จาก CI เป็น **unsigned** — ติดตั้งไม่ได้จนกว่าจะเซ็นชื่อ (ใช้ debug APK ทดสอบ)
- APK debug ของแต่ละแอป ~4–6 MB (รวม vendor/fonts ในเครื่อง)
