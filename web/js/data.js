/**
 * TKT Water Smart System - Data Store & Mock Database
 * เทศบาลตำบลท่าคันโท จ.กาฬสินธุ์
 */

window.TKTData = {
  // สวิตช์ฟีเจอร์ — ซ่อนไว้แต่ยังเก็บโค้ด/ข้อมูลตัวอย่าง (HTML ที่ผูกไว้ใช้ data-feature="<ชื่อ>")
  features: {
    // ระบบแจ้งเตือนตัวอย่าง: หมุดท่อแตก + ปุ่ม Heatmap, KPI จุดแจ้งท่อแตก, มิเตอร์ใช้น้ำผิดปกติ (สีแดง), แบนเนอร์ AI แจ้งเตือนในแอปประชาชน
    sampleAlerts: false,
    // ข้อมูลตัวอย่าง (ระบบทดสอบ) บนแผนที่ GIS: หมุดโรงประปา (พิกัดสมมติ) + จุดมิเตอร์ผู้ใช้น้ำ และปุ่มเปิด/ปิด layer มิเตอร์
    sampleMapData: false,
    // แผง "น้ำสูญเสียแยกตามโซน" บนแดชบอร์ด — ตัวเลขสมมติ (ยังไม่มีมิเตอร์แยกโซน)
    sampleZoneNrw: false
  },

  // ข้อมูลเทศบาล
  organization: {
    name: "กองการประปา เทศบาลตำบลท่าคันโท",
    province: "จังหวัดกาฬสินธุ์",
    code: "TKT-WATER-46190",
    contact: "043-899-111",
    emergencyContact: "043-899-199 (แจ้งท่อแตก 24 ชม.)",
    plantCapacity: 4000, // m3/day (นาตาล 2,200 + ท่าเมือง 1,800)
    activeMeters: 2840,
    totalPipesKm: 48.5
  },

  // โซนจ่ายน้ำในเทศบาลตำบลท่าคันโท (แยกตาม 2 โรงผลิต)
  zones: [
    { id: 1, name: "โซน 1: ตลาดสด - ศูนย์ราชการ", plantCode: "PLANT-NATAN", plantName: "โรงประปาบ้านนาตาล", color: "#0077b6", center: [16.8925, 103.2380], totalHouseholds: 520, nrwPct: 14.2 },
    { id: 2, name: "โซน 2: ชุมชนท่าคันโทเหนือ", plantCode: "PLANT-NATAN", plantName: "โรงประปาบ้านนาตาล", color: "#10b981", center: [16.8980, 103.2395], totalHouseholds: 610, nrwPct: 18.5 },
    { id: 3, name: "โซน 3: ชุมชนท่าคันโทใต้", plantCode: "PLANT-THAMUEANG", plantName: "โรงประปาบ้านท่าเมือง", color: "#f59e0b", center: [16.8870, 103.2360], totalHouseholds: 580, nrwPct: 22.1 },
    { id: 4, name: "โซน 4: ชุมชนศรีสมบูรณ์", plantCode: "PLANT-THAMUEANG", plantName: "โรงประปาบ้านท่าเมือง", color: "#8b5cf6", center: [16.8950, 103.2450], totalHouseholds: 440, nrwPct: 12.8 },
    { id: 5, name: "โซน 5: ชุมชนหนองกุง", plantCode: "PLANT-THAMUEANG", plantName: "โรงประปาบ้านท่าเมือง", color: "#ec4899", center: [16.8850, 103.2480], totalHouseholds: 390, nrwPct: 26.4 },
    { id: 6, name: "โซน 6: เขตขยายบริการประปา", plantCode: "PLANT-NATAN", plantName: "โรงประปาบ้านนาตาล", color: "#06b6d4", center: [16.9030, 103.2320], totalHouseholds: 300, nrwPct: 15.9 }
  ],

  // อัตราค่าน้ำประปาเทศบาล: อัตราเดียว 5 บาท/ลบ.ม. (ผู้ใช้ยืนยัน 2026-11-06 — ไม่ใช่อัตราก้าวหน้า)
  // เป็นตารางที่มีขั้นเดียว เพื่อให้ calc() ใน billing.js ใช้ได้เหมือนเดิมถ้ามีขั้นเพิ่มในอนาคต
  tariff: [
    { min: 1, max: 999999, rate: 5.0, desc: "ค่าน้ำ (อัตราเดียว)" }
  ],

  // รอบบิลปัจจุบัน — Ref2 ของ QR = ปี พ.ศ.+เดือน (เช่น 256907) · Ref1 = userCode (เลขผู้ใช้น้ำ)
  // ยอดบิลคำนวณจาก tariff ใน js/billing.js (ทับ billAmount ของครัวเรือนตัวอย่าง)
  // serviceFee = ค่าบริการ/ค่ารักษามาตรต่อเดือน, minCharge = ค่าน้ำขั้นต่ำ — ยังไม่ได้ยืนยันกับเทศบาล ตั้งเป็น 0 ไว้ก่อน
  billing: {
    period: "2026-07", periodLabel: "ก.ค. 2569", dueLabel: "28 ก.ค.",
    issueDate: "2026-07-26", dueDate: "2026-07-28",
    dueDays: 15,   // บิลที่ออกหน้างานหลังจดมิเตอร์ (js/receipt.js) ครบกำหนดกี่วันหลังวันจด
    serviceFee: 0, minCharge: 0
  },

  // รายชื่อครัวเรือนและมิเตอร์ผู้ใช้น้ำ (Sample Household List)
  households: [
    {
      id: "H-46190-001",
      nationalId: "3-4608-00123-45-1",
      userCode: "0100421",
      ownerName: "นายสมชาย ใจดี",
      phone: "081-234-5678",
      address: "123 ม.1 ถ.ท่าคันโท-กระนวน ต.ท่าคันโท",
      zoneId: 1,
      meterNo: "WM-2023-0891",
      meterBrand: "SANWA 1/2\"",
      lat: 16.8928,
      lng: 103.2385,
      status: "pending", // paid, pending, overdue
      lastReadingDate: "2026-07-25",
      prevReading: 412,
      currentReading: 434,
      currentUsage: 22,
      avgUsage: 21,
      isAnomaly: false,
      anomalyReason: null,
      history: [18, 20, 22, 19, 21, 23, 22, 20, 21, 22, 23, 22],
      billAmount: 224.00,
      forecastAmount: 235.00,
      savingScore: 88,
      waterRank: "ระดับทอง (ผู้ประหยัดน้ำเด่น)"
    },
    {
      id: "H-46190-002",
      nationalId: "1-4608-00456-78-9",
      userCode: "0100422",
      ownerName: "นางนภา สุขสวัสดิ์",
      phone: "089-876-5432",
      address: "45/2 ม.1 ถ.เทศบาล 4 ต.ท่าคันโท",
      zoneId: 1,
      meterNo: "WM-2022-0412",
      meterBrand: "ASAHI 1/2\"",
      lat: 16.8932,
      lng: 103.2372,
      status: "paid",
      lastReadingDate: "2026-07-25",
      prevReading: 890,
      currentReading: 905,
      currentUsage: 15,
      avgUsage: 16,
      isAnomaly: false,
      anomalyReason: null,
      history: [15, 16, 17, 15, 14, 16, 15, 16, 15, 16, 15, 15],
      billAmount: 130.00,
      forecastAmount: 135.00,
      savingScore: 94,
      waterRank: "ระดับเพชร (ดีเยี่ยม)"
    },
    {
      id: "H-46190-003",
      nationalId: "3-4608-00888-12-3",
      userCode: "0200105",
      ownerName: "นายบุญมี ขอนแก่น",
      phone: "084-555-1234",
      address: "88 ม.2 บ้านท่าคันโท ต.ท่าคันโท",
      zoneId: 2,
      meterNo: "WM-2024-1102",
      meterBrand: "SANWA 1/2\"",
      lat: 16.8985,
      lng: 103.2390,
      status: "pending",
      lastReadingDate: "2026-07-26",
      prevReading: 310,
      currentReading: 382,
      currentUsage: 72,
      avgUsage: 24,
      isAnomaly: true,
      anomalyReason: "การใช้น้ำสูงเกินค่าเฉลี่ย 300% (สงสัยท่อภายในบ้านรั่ว)",
      history: [22, 23, 24, 21, 25, 24, 23, 22, 24, 25, 23, 72],
      billAmount: 966.00,
      forecastAmount: 1020.00,
      savingScore: 32,
      waterRank: "ต้องเฝ้าระวัง (พุ่งสูงผิดปกติ)"
    },
    {
      id: "H-46190-004",
      nationalId: "5-4608-00321-99-0",
      userCode: "0300511",
      ownerName: "ร้านกาแฟท่าคันโทคาเฟ่ (นายวิชัย)",
      phone: "062-111-2233",
      address: "12 ม.3 ถ.รอบเมือง ต.ท่าคันโท",
      zoneId: 3,
      meterNo: "WM-2021-0088",
      meterBrand: "ASAHI 3/4\"",
      lat: 16.8868,
      lng: 103.2365,
      status: "overdue",
      lastReadingDate: "2026-06-25",
      prevReading: 1420,
      currentReading: 1475,
      currentUsage: 55,
      avgUsage: 50,
      isAnomaly: false,
      anomalyReason: null,
      history: [48, 52, 50, 49, 53, 51, 55, 50, 52, 54, 51, 55],
      billAmount: 660.00,
      forecastAmount: 680.00,
      savingScore: 70,
      waterRank: "ระดับเงิน (มาตรฐาน)"
    },
    {
      id: "H-46190-005",
      nationalId: "3-4608-00777-44-5",
      userCode: "0400088",
      ownerName: "นางจันทร์หอม สมบูรณ์",
      phone: "087-999-8877",
      address: "99/1 ม.4 ชุมชนศรีสมบูรณ์ ต.ท่าคันโท",
      zoneId: 4,
      meterNo: "WM-2023-0199",
      meterBrand: "SANWA 1/2\"",
      lat: 16.8952,
      lng: 103.2458,
      status: "paid",
      lastReadingDate: "2026-07-26",
      prevReading: 512,
      currentReading: 530,
      currentUsage: 18,
      avgUsage: 19,
      isAnomaly: false,
      anomalyReason: null,
      history: [19, 18, 20, 19, 18, 19, 20, 18, 19, 18, 19, 18],
      billAmount: 160.00,
      forecastAmount: 165.00,
      savingScore: 91,
      waterRank: "ระดับทอง (ประหยัดน้ำ)"
    }
  ],

  // เจ้าหน้าที่การประปา (Staff List)
  staff: [
    { id: "ST-01", name: "นายประเสริฐ ช่างทอง", role: "meter_reader", roleTitle: "เจ้าหน้าที่จดมิเตอร์", phone: "081-111-2222", avatar: "👨‍🔧" },
    { id: "ST-02", name: "นายสุวิทย์ สายน้ำ", role: "technician", roleTitle: "ช่างซ่อมบำรุง/ประปา", phone: "082-333-4444", avatar: "👷‍♂️" },
    { id: "ST-03", name: "นางสาวพรทิพย์ คลังเงิน", role: "finance", roleTitle: "เจ้าหน้าที่การเงิน", phone: "083-555-6666", avatar: "👩‍💼" },
    { id: "ST-04", name: "ผอ.สมศักดิ์ บริหารงานดี", role: "admin", roleTitle: "ผู้อำนวยการกองการประปา", phone: "084-777-8888", avatar: "👔" }
  ],

  // รายงานการแจ้งซ่อม/ท่อแตก (Leak Reports)
  leakReports: [
    {
      id: "LR-2026-042",
      reporterName: "นายสมชาย ใจดี",
      reporterPhone: "081-234-5678",
      locationName: "ริมถนนตรงข้ามตลาดสดท่าคันโท",
      lat: 16.8938,
      lng: 103.2378,
      zoneId: 1,
      severity: "high", // low, medium, high, critical
      severityTitle: "ท่อแตกแรง น้ำไหลเจิ่งนองถนน",
      description: "พบท่อเมนใต้ฟุตบาทแตก น้ำพุ่งขึ้นมาสูงประมาณ 30 ซม. บริเวณหน้าเซเว่นตลาดสด",
      photoUrl: "leak_market.jpg",
      status: "in_progress", // pending, assigned, in_progress, resolved
      assignedStaffId: "ST-02",
      assignedStaffName: "นายสุวิทย์ สายน้ำ",
      createdAt: "2026-08-14 07:30",
      updatedAt: "2026-08-14 08:15",
      estimatedLossM3: 45
    },
    {
      id: "LR-2026-041",
      reporterName: "นางนภา สุขสวัสดิ์",
      reporterPhone: "089-876-5432",
      locationName: "ปากซอยเทศบาล 6 ชุมชนท่าคันโทเหนือ",
      lat: 16.8992,
      lng: 103.2401,
      zoneId: 2,
      severity: "medium",
      severityTitle: "น้ำซึมจากดินใต้ท่อมิเตอร์",
      description: "มีน้ำนองเอ่อรอบๆ วาล์วมิเตอร์สาธารณะ คาดว่ายางปะเก็นเสื่อมสภาพ",
      photoUrl: "leak_sub.jpg",
      status: "pending",
      assignedStaffId: null,
      assignedStaffName: "- ยังไม่ได้มอบหมาย -",
      createdAt: "2026-08-13 16:45",
      updatedAt: "2026-08-13 16:45",
      estimatedLossM3: 12
    },
    {
      id: "LR-2026-039",
      reporterName: "นายบุญมี ขอนแก่น",
      reporterPhone: "084-555-1234",
      locationName: "หน้าวัดศรีสว่าง ชุมชนศรีสมบูรณ์",
      lat: 16.8945,
      lng: 103.2462,
      zoneId: 4,
      severity: "low",
      severityTitle: "ฝาครอบวาล์วประปาชำรุด",
      description: "ฝาเหล็กปิดวาล์วหลุดหาย เกรงว่ารถจะตกลงไป",
      photoUrl: "valve_broken.jpg",
      status: "resolved",
      assignedStaffId: "ST-02",
      assignedStaffName: "นายสุวิทย์ สายน้ำ",
      createdAt: "2026-08-11 09:00",
      updatedAt: "2026-08-11 14:20",
      estimatedLossM3: 0
    }
  ],

  // ผังท่อประปา GIS (Pipe Lines & Infrastructure Data)
  gisNetwork: {
    // โรงผลิตน้ำประปาทั้ง 2 แห่งของเทศบาลตำบลท่าคันโท
    waterPlants: [
      {
        id: "PLANT-NATAN",
        name: "โรงผลิตน้ำประปาบ้านนาตาล",
        lat: 16.9010,
        lng: 103.2310,
        capacity: "2,200 ลบ.ม./วัน",
        dailyProduction: 1850,
        rawWaterSource: "หนองนาตาล",
        zonesServed: "โซน 1 (ตลาดสด), โซน 2 (ท่าคันโทเหนือ), โซน 6 (เขตขยาย)",
        status: "normal"
      },
      {
        id: "PLANT-THAMUEANG",
        name: "โรงผลิตน้ำประปาบ้านท่าเมือง",
        lat: 16.8820,
        lng: 103.2460,
        capacity: "1,800 ลบ.ม./วัน",
        dailyProduction: 1650,
        rawWaterSource: "ห้วยท่าเมือง / ลำน้ำพอง",
        zonesServed: "โซน 3 (ท่าคันโทใต้), โซน 4 (ศรีสมบูรณ์), โซน 5 (หนองกุง)",
        status: "normal"
      }
    ],
    pumps: [
      { name: "สถานีสูบส่งแรงดันสูง 1 (บ้านนาตาล-ตลาดสด)", lat: 16.8920, lng: 103.2370, status: "normal", plantId: "PLANT-NATAN" },
      { name: "สถานีสูบส่งแรงดันสูง 2 (บ้านท่าเมือง-ศรีสมบูรณ์)", lat: 16.8860, lng: 103.2440, status: "normal", plantId: "PLANT-THAMUEANG" }
    ],
    valves: [
      { id: "V-01", name: "วาล์วควบคุมระบบโรงประปาบ้านนาตาล (Main Valve 1)", lat: 16.8950, lng: 103.2350, isOpen: true },
      { id: "V-02", name: "วาล์วควบคุมระบบโรงประปาบ้านท่าเมือง (Main Valve 2)", lat: 16.8850, lng: 103.2430, isOpen: true },
      { id: "V-03", name: "วาล์วตัดเชื่อมโยงฉุกเฉิน (Inter-Plant Valve)", lat: 16.8890, lng: 103.2400, isOpen: false }
    ],
    // ชนิดท่อตามสัญลักษณ์ในบอร์ด "ผังท่อเมน กองการประปา เทศบาลตำบลท่าคันโท"
    pipeTypes: [
      { id: "pvc6", label: "ท่อ PVC 6 นิ้ว", material: "PVC", diameterIn: 6, diameterMm: 150, color: "#2f80ed", weight: 6 },
      { id: "pvc4", label: "ท่อ PVC 4 นิ้ว", material: "PVC", diameterIn: 4, diameterMm: 100, color: "#2e7d32", weight: 5 },
      { id: "pvc2", label: "ท่อ PVC 2 นิ้ว", material: "PVC", diameterIn: 2, diameterMm: 50, color: "#f2c94c", weight: 3 },
      { id: "pvc1", label: "ท่อ PVC 1 นิ้ว", material: "PVC", diameterIn: 1, diameterMm: 25, color: "#f2994a", weight: 2 },
      { id: "ac6", label: "ท่อใยหิน 6 นิ้ว", material: "AC", diameterIn: 6, diameterMm: 150, color: "#6d4bc3", weight: 6 },
      { id: "ac4", label: "ท่อใยหิน 4 นิ้ว", material: "AC", diameterIn: 4, diameterMm: 100, color: "#e53935", weight: 5 },
      { id: "pe6", label: "ท่อ PE 6 นิ้ว", material: "PE", diameterIn: 6, diameterMm: 150, color: "#1f2937", weight: 6 },
      { id: "gs2", label: "ท่อเหล็ก 2 นิ้ว", material: "GS", diameterIn: 2, diameterMm: 50, color: "#8a8f98", weight: 3 }
    ],

    // มุมมองเริ่มต้นของแผนที่ (Admin + แอปสำรวจท่อ) — เขตเทศบาลตำบลท่าคันโท (ตัวเมือง/บ้านนาตาล) ตามภาพที่ผู้ใช้เลือก
    // อ้างอิง Esri geocoder: เทศบาลท่าคันโท 16.93993, 103.24434 · บ้านท่าคันโท 16.94003, 103.23252
    defaultView: { center: [16.9367, 103.2390], zoom: 15 },

    // แผนที่ฐาน (ใช้ทั้งแผนที่ GIS ของ Admin และแผนที่ในแอปสำรวจท่อ)
    // maxNativeZoom = ระดับสุดท้ายที่ Esri มีภาพจริงในพื้นที่ท่าคันโท — ซูมเกินจากนั้นจะขยายภาพระดับนั้นแทน
    // (ถ้าขอ tile ระดับที่ไม่มีภาพ Esri จะส่งภาพ "Map data not yet available" มาแทน)
    baseMaps: {
      osm: {
        label: "แผนที่ถนน",
        // ไม่ใช้ tile.openstreetmap.org — OSM ตอบ 403 ให้หน้าที่เปิดจากไฟล์ (ไม่มี Referer) และแอปที่ไม่ผ่าน tile usage policy
        layers: [["https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 21, maxNativeZoom: 18, attribution: "Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors" }]]
      },
      satellite: {
        label: "ดาวเทียม",
        layers: [["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 21, maxNativeZoom: 17, attribution: "Imagery © Esri, Maxar, Earthstar Geographics" }]]
      },
      hybrid: {
        label: "ดาวเทียม + ชื่อถนน",
        layers: [
          ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 21, maxNativeZoom: 17, attribution: "Imagery © Esri, Maxar, Earthstar Geographics" }],
          ["https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}", { maxZoom: 21, maxNativeZoom: 19 }],
          ["https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 21, maxNativeZoom: 19 }]
        ]
      }
    }
  },

  // ข้อมูลภาพรวมสถิติ (Municipal Analytics Summary)
  analytics: {
    monthlyRevenue: 485200,
    collectedRevenue: 412400,
    uncollectedRevenue: 72800,
    collectionPct: 85.0,
    waterProducedM3: 98500,
    waterBilledM3: 79800,
    waterLossM3: 18700,
    nrwPct: 18.98,
    activeLeaksCount: 2,
    resolvedLeaksThisMonth: 14,
    avgRepairTimeHours: 3.4
  }
};
