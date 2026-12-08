/**
 * HydroPulse - Data Store & Mock Database (ข้อมูลตัวอย่างทั้งหมด — ข้อมูลหน่วยงานจริงมาจาก js/org.js)
 */

window.TKTData = {
  // สวิตช์ฟีเจอร์ — ซ่อนไว้แต่ยังเก็บโค้ด/ข้อมูลตัวอย่าง (HTML ที่ผูกไว้ใช้ data-feature="<ชื่อ>")
  features: {
    // ระบบแจ้งเตือนตัวอย่าง: หมุดท่อแตก + ปุ่ม Heatmap, KPI จุดแจ้งท่อแตก, มิเตอร์ใช้น้ำผิดปกติ (สีแดง), แบนเนอร์ AI แจ้งเตือนในแอปประชาชน
    sampleAlerts: false,
    // ข้อมูลตัวอย่าง (ระบบทดสอบ) บนแผนที่ GIS: หมุดโรงประปา (พิกัดสมมติ) + จุดมิเตอร์ผู้ใช้น้ำ และปุ่มเปิด/ปิด layer มิเตอร์
    sampleMapData: false
  },

  // ข้อมูลหน่วยงาน (ตั้งที่ ตั้งค่า > ข้อมูลหน่วยงาน)
  organization: {
    get name() { return TKTOrg.full(); },
    get province() { return TKTOrg.get().province; },
    get contact() { return TKTOrg.get().phone; },
    get emergencyContact() { return TKTOrg.get().emergency; },
    // ตัวเลขด้านล่างเป็นค่าตัวอย่าง (ยังไม่เชื่อมข้อมูลจริง)
    plantCapacity: 0,
    activeMeters: 0,
    totalPipesKm: 0
  },

  // โซนจ่ายน้ำ (ข้อมูลตัวอย่าง แยกตามโรงผลิต)
  zones: [
    { id: 1, name: "โซน 1", plantCode: "PLANT-A", plantName: "โรงประปา A", color: "#0077b6", center: [0, 0], totalHouseholds: 0, nrwPct: 0 },
    { id: 2, name: "โซน 2", plantCode: "PLANT-A", plantName: "โรงประปา A", color: "#10b981", center: [0, 0], totalHouseholds: 0, nrwPct: 0 },
    { id: 3, name: "โซน 3", plantCode: "PLANT-B", plantName: "โรงประปา B", color: "#f59e0b", center: [0, 0], totalHouseholds: 0, nrwPct: 0 },
    { id: 4, name: "โซน 4", plantCode: "PLANT-B", plantName: "โรงประปา B", color: "#8b5cf6", center: [0, 0], totalHouseholds: 0, nrwPct: 0 },
    { id: 5, name: "โซน 5", plantCode: "PLANT-B", plantName: "โรงประปา B", color: "#ec4899", center: [0, 0], totalHouseholds: 0, nrwPct: 0 },
    { id: 6, name: "โซน 6", plantCode: "PLANT-A", plantName: "โรงประปา A", color: "#06b6d4", center: [0, 0], totalHouseholds: 0, nrwPct: 0 }
  ],

  // อัตราค่าน้ำ: อัตราเดียว (บาท/ลบ.ม.) ตั้งที่ ตั้งค่า > ข้อมูลหน่วยงาน — เริ่มที่ 0 จนกว่าหน่วยงานจะกำหนด
  // เป็นตารางขั้นเดียว เพื่อให้ calc() ใน billing.js ใช้ได้
  get tariff() { return [{ min: 1, max: 999999, rate: TKTOrg.get().waterRate, desc: "ค่าน้ำ (อัตราเดียว)" }]; },


  // รอบบิลปัจจุบัน — Ref2 ของ QR = ปี พ.ศ.+เดือน (เช่น 256907) · Ref1 = userCode (เลขผู้ใช้น้ำ)
  // ยอดบิลคำนวณจาก tariff ใน js/billing.js (ทับ billAmount ของครัวเรือนตัวอย่าง)
  // serviceFee = ค่าบริการ/ค่ารักษามาตรต่อเดือน, minCharge = ค่าน้ำขั้นต่ำ — ยังไม่ได้ยืนยันกับเทศบาล ตั้งเป็น 0 ไว้ก่อน
  billing: {
    // รอบบิลปัจจุบันอิงวันนี้ (ใบจริงใช้เดือนที่จดมิเตอร์ ดู TKTBilling.periodOf)
    get period() { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); },
    periodLabel: "", dueLabel: "", issueDate: "", dueDate: "",
    // ตั้งที่ ตั้งค่า > ข้อมูลหน่วยงาน (เริ่มที่ 0)
    get dueDays() { return TKTOrg.get().dueDays; },
    get serviceFee() { return TKTOrg.get().serviceFee; },
    get minCharge() { return TKTOrg.get().minCharge; }
  },

  // รายชื่อครัวเรือนและมิเตอร์ผู้ใช้น้ำ (Sample Household List)
  households: [
    {
      id: "H-46190-001",
      nationalId: "3-4608-00123-45-1",
      userCode: "0100421",
      ownerName: "นายสมชาย ใจดี",
      phone: "081-234-5678",
      address: "123 ม.1 (ที่อยู่ตัวอย่าง)",
      zoneId: 1,
      meterNo: "WM-2023-0891",
      meterBrand: "SANWA 1/2\"",
      lat: 0,
      lng: 0,
      status: "pending", // paid, pending, overdue
      lastReadingDate: "",
      prevReading: 0,
      currentReading: 0,
      currentUsage: 0,
      avgUsage: 0,
      isAnomaly: false,
      anomalyReason: null,
      history: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      billAmount: 0,
      forecastAmount: 0,
      savingScore: 0,
      waterRank: "ระดับทอง (ผู้ประหยัดน้ำเด่น)"
    },
    {
      id: "H-46190-002",
      nationalId: "1-4608-00456-78-9",
      userCode: "0100422",
      ownerName: "นางนภา สุขสวัสดิ์",
      phone: "089-876-5432",
      address: "45/2 ม.1 (ที่อยู่ตัวอย่าง)",
      zoneId: 1,
      meterNo: "WM-2022-0412",
      meterBrand: "ASAHI 1/2\"",
      lat: 0,
      lng: 0,
      status: "paid",
      lastReadingDate: "",
      prevReading: 0,
      currentReading: 0,
      currentUsage: 0,
      avgUsage: 0,
      isAnomaly: false,
      anomalyReason: null,
      history: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      billAmount: 0,
      forecastAmount: 0,
      savingScore: 0,
      waterRank: "ระดับเพชร (ดีเยี่ยม)"
    },
    {
      id: "H-46190-003",
      nationalId: "3-4608-00888-12-3",
      userCode: "0200105",
      ownerName: "นายบุญมี ขอนแก่น",
      phone: "084-555-1234",
      address: "88 ม.2 (ที่อยู่ตัวอย่าง)",
      zoneId: 2,
      meterNo: "WM-2024-1102",
      meterBrand: "SANWA 1/2\"",
      lat: 0,
      lng: 0,
      status: "pending",
      lastReadingDate: "",
      prevReading: 0,
      currentReading: 0,
      currentUsage: 0,
      avgUsage: 0,
      isAnomaly: true,
      anomalyReason: "การใช้น้ำสูงเกินค่าเฉลี่ย 300% (สงสัยท่อภายในบ้านรั่ว)",
      history: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      billAmount: 0,
      forecastAmount: 0,
      savingScore: 0,
      waterRank: "ต้องเฝ้าระวัง (พุ่งสูงผิดปกติ)"
    },
    {
      id: "H-46190-004",
      nationalId: "5-4608-00321-99-0",
      userCode: "0300511",
      ownerName: "ร้านกาแฟตัวอย่าง (นายตัวอย่าง)",
      phone: "062-111-2233",
      address: "12 ม.3 (ที่อยู่ตัวอย่าง)",
      zoneId: 3,
      meterNo: "WM-2021-0088",
      meterBrand: "ASAHI 3/4\"",
      lat: 0,
      lng: 0,
      status: "overdue",
      lastReadingDate: "",
      prevReading: 0,
      currentReading: 0,
      currentUsage: 0,
      avgUsage: 0,
      isAnomaly: false,
      anomalyReason: null,
      history: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      billAmount: 0,
      forecastAmount: 0,
      savingScore: 0,
      waterRank: "ระดับเงิน (มาตรฐาน)"
    },
    {
      id: "H-46190-005",
      nationalId: "3-4608-00777-44-5",
      userCode: "0400088",
      ownerName: "นางจันทร์หอม สมบูรณ์",
      phone: "087-999-8877",
      address: "99/1 ม.4 (ที่อยู่ตัวอย่าง)",
      zoneId: 4,
      meterNo: "WM-2023-0199",
      meterBrand: "SANWA 1/2\"",
      lat: 0,
      lng: 0,
      status: "paid",
      lastReadingDate: "",
      prevReading: 0,
      currentReading: 0,
      currentUsage: 0,
      avgUsage: 0,
      isAnomaly: false,
      anomalyReason: null,
      history: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      billAmount: 0,
      forecastAmount: 0,
      savingScore: 0,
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
      locationName: "ริมถนนหน้าตลาด (ตัวอย่าง)",
      lat: 0,
      lng: 0,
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
      locationName: "ปากซอย 6 (ตัวอย่าง)",
      lat: 0,
      lng: 0,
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
      locationName: "หน้าวัด (ตัวอย่าง)",
      lat: 0,
      lng: 0,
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
    // โรงผลิตน้ำประปา (ข้อมูลตัวอย่าง)
    waterPlants: [
      {
        id: "PLANT-A",
        name: "โรงผลิตน้ำประปา A (ตัวอย่าง)",
        lat: 0,
        lng: 0,
        capacity: "0 ลบ.ม./วัน",
        dailyProduction: 0,
        rawWaterSource: "แหล่งน้ำดิบตัวอย่าง A",
        zonesServed: "โซน 1, โซน 2, โซน 6",
        status: "normal"
      },
      {
        id: "PLANT-B",
        name: "โรงผลิตน้ำประปา B (ตัวอย่าง)",
        lat: 0,
        lng: 0,
        capacity: "0 ลบ.ม./วัน",
        dailyProduction: 0,
        rawWaterSource: "แหล่งน้ำดิบตัวอย่าง B",
        zonesServed: "โซน 3, โซน 4, โซน 5",
        status: "normal"
      }
    ],
    pumps: [
      { name: "สถานีสูบส่งแรงดันสูง 1", lat: 0, lng: 0, status: "normal", plantId: "PLANT-A" },
      { name: "สถานีสูบส่งแรงดันสูง 2", lat: 0, lng: 0, status: "normal", plantId: "PLANT-B" }
    ],
    valves: [
      { id: "V-01", name: "วาล์วควบคุมระบบโรงประปา A (Main Valve 1)", lat: 0, lng: 0, isOpen: true },
      { id: "V-02", name: "วาล์วควบคุมระบบโรงประปา B (Main Valve 2)", lat: 0, lng: 0, isOpen: true },
      { id: "V-03", name: "วาล์วตัดเชื่อมโยงฉุกเฉิน (Inter-Plant Valve)", lat: 0, lng: 0, isOpen: false }
    ],
    // ชนิดท่อตามสัญลักษณ์มาตรฐาน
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

    // มุมมองเริ่มต้นของแผนที่ (แดชบอร์ด + แอปสำรวจท่อ) — ใช้พิกัดที่ตั้งหน่วยงานจาก ตั้งค่า > ข้อมูลหน่วยงาน · ยังไม่ตั้ง = เห็นทั้งประเทศไทย
    get defaultView() {
      const o = window.TKTOrg ? window.TKTOrg.get() : null;
      return o && o.mapLat != null && o.mapLng != null ? { center: [o.mapLat, o.mapLng], zoom: o.mapZoom || 15 } : { center: [0, 0], zoom: 6 };
    },

    // แผนที่ฐาน (ใช้ทั้งแผนที่ GIS ของ Admin และแผนที่ในแอปสำรวจท่อ)
    // maxNativeZoom = ระดับสุดท้ายที่ Esri มีภาพจริงในพื้นที่ใช้งาน — ซูมเกินจากนั้นจะขยายภาพระดับนั้นแทน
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
    monthlyRevenue: 0,
    collectedRevenue: 0,
    uncollectedRevenue: 0,
    collectionPct: 0,
    waterProducedM3: 0,
    waterBilledM3: 0,
    waterLossM3: 0,
    nrwPct: 0,
    activeLeaksCount: 0,
    resolvedLeaksThisMonth: 0,
    avgRepairTimeHours: 0
  }
};
