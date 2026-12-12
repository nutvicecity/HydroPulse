/**
 * TKT Water Smart System - WSP Sensor Monitor configuration
 * โรงผลิตน้ำประปาบ้านนาตาล (เฟส 1)
 *
 * ชื่อ metric / rule ตรงกับ server/postgres/init/02-schema.sql
 * ค่าเกณฑ์ทั้งหมดเป็น "ค่าตัวอย่าง" — ตั้งค่าจริงหลังเก็บ baseline 1–2 สัปดาห์ (CLAUDE.md หัวข้อ 7)
 */

window.WSPConfig = {
  plantName: "โรงผลิตน้ำประปาบ้านนาตาล",
  reportIntervalMin: 1,        // ตัวจำลองส่งทุก 1 นาที (ของจริงตั้งไว้ 5–15 นาที)
  silentAfterIntervals: 3,     // ไม่มีข้อมูลเกิน 3 รอบ → node_silent
  historyMinutes: 180,         // ช่วงที่แสดงในกราฟเส้นเล็ก

  metrics: {
    pressure_mpa:  { label: "แรงดัน",    unit: "MPa",        digits: 2 },
    turbidity_ntu: { label: "ความขุ่น",   unit: "NTU",        digits: 1 },
    ph:            { label: "pH",        unit: "",           digits: 2 },
    flow_m3h:      { label: "อัตราไหล",   unit: "ลบ.ม./ชม.",  digits: 0 },
    chlorine_mgl:  { label: "คลอรีนอิสระ", unit: "mg/L",       digits: 2 },
    level_pct:     { label: "ระดับน้ำ",    unit: "%",          digits: 0 },
    battery_v:     { label: "แบตเตอรี่",  unit: "V",          digits: 2 }
  },

  ruleLabels: {
    pressure_drop:   "แรงดันตกกะทันหัน",
    pressure_low:    "แรงดันต่ำต่อเนื่อง",
    turbidity_high:  "ความขุ่นเกินเกณฑ์",
    ph_out_of_range: "pH ผิดปกติ",
    night_flow:      "น้ำไหลกลางคืนสูง",
    chlorine_low:    "คลอรีนต่ำ",
    chlorine_high:   "คลอรีนสูงเกิน",
    level_low:       "ระดับน้ำในถังต่ำ",
    level_high:      "ระดับน้ำในถังสูงเกิน",
    battery_low:     "แบตเตอรี่โหนดอ่อน",
    node_silent:     "โหนดขาดการติดต่อ"
  },

  // คำนวณอัตราเติมสารเคมีตามอัตราไหลน้ำดิบที่ N1 (flow-paced dosing)
  //   ปริมาณสาร (กรัม/ชม.) = อัตราไหล (ลบ.ม./ชม.) × ความเข้มข้นที่ต้องเติม (mg/L)   ← 1 mg/L × 1 ลบ.ม. = 1 กรัม
  // ค่าเริ่มต้นเป็นตัวอย่าง — ปริมาณสารส้มต้องได้จาก Jar test, ความต้องการคลอรีนต้องหาจากการทดสอบหน้างาน
  dosing: {
    flowNode: "N1",              // อัตราไหลที่ใช้คำนวณ (น้ำดิบเข้าโรง — ไม่ใช่ทางออก เพราะหอถังสูงพักน้ำไว้)
    alum: {
      doseMgL: 30,               // จาก Jar test
      solutionPct: 10            // ความเข้มข้นสารละลายสารส้มในถังผสม (% w/v → 10% = 0.1 กก./ลิตร)
    },
    chlorine: {
      doseMgL: 1.5,              // ปริมาณที่เติม = ความต้องการคลอรีนของน้ำ + คลอรีนคงเหลือเป้าหมาย
      targetMgL: 0.9,            // คลอรีนคงเหลือเป้าหมายที่ทางออกโรง (N2) — ตั้งให้ปลายท่อ (N3) ยังเหลือ ≥ 0.2
      checkNode: "N2",
      products: [
        // ผง: คลอรีนที่ใช้ได้ 65% ของน้ำหนัก · น้ำ: คลอรีนที่ใช้ได้ ~100 กรัม/ลิตร (10% w/v — ความเข้มข้นลดลงตามอายุการเก็บ)
        { id: "hth65",   label: "แคลเซียมไฮโปคลอไรต์ 65% (ผง/เม็ด)", form: "solid",  availablePct: 65 },
        { id: "naocl10", label: "โซเดียมไฮโปคลอไรต์ 10% (น้ำ)",      form: "liquid", gClPerL: 100 }
      ],
      product: "hth65"
    }
  },

  // ความต้องการใช้น้ำตามชั่วโมง (สัดส่วน) — ใช้ในตัวจำลองเท่านั้น
  demandCurve: [[0, 0.4], [5, 0.4], [7, 1.3], [9, 1.0], [17, 1.0], [19, 1.25], [21, 0.8], [24, 0.4]],

  // จุดตรวจวัด — x/y คือตำแหน่งบนผัง SVG ใน wsp.html; phase 2 = แนะนำแต่ยังไม่อยู่ในงบเฟส 1
  // ด่านควบคุมสำคัญ (CCP) ของ WSP: N5 การกรอง, N2 การฆ่าเชื้อ — ดูแผนจุดวัดใน CLAUDE.md หัวข้อ 7
  nodes: [
    {
      id: "N1",
      name: "น้ำดิบเข้าโรง",
      location: "ท่อสูบน้ำดิบจากหนองนาตาล",
      wspStage: "1 แหล่งน้ำดิบ",
      purpose: "ปรับปริมาณสารส้ม + อัตราไหลสำหรับคำนวณการเติมสารเคมี",
      x: 154, y: 152,
      callout: { dx: -150, dy: -135 },
      pipes: ["pipe-intake"],
      metrics: ["turbidity_ntu", "ph", "flow_m3h", "battery_v"],
      rules: [
        { rule: "turbidity_high", metric: "turbidity_ntu", warnAbove: 80, critAbove: 150 },
        { rule: "ph_out_of_range", metric: "ph", warnOutside: [6.0, 8.5], critOutside: [5.5, 9.5] },
        { rule: "battery_low", metric: "battery_v", warnBelow: 3.6, critBelow: 3.3 }
      ]
    },
    {
      id: "N4",
      power: "mains",
      name: "หลังถังตกตะกอน",
      location: "ท่อน้ำจากถังตกตะกอนเข้าถังกรอง",
      wspStage: "2 ระบบผลิต",
      purpose: "ตรวจว่าสารส้มได้ผล (ตะกอนจับตัวและตกได้ดี)",
      phase: 2,
      x: 392, y: 152,
      callout: { dx: -140, dy: -135 },
      pipes: ["pipe-p2"],
      metrics: ["turbidity_ntu"],
      rules: [
        { rule: "turbidity_high", metric: "turbidity_ntu", warnAbove: 5, critAbove: 10 }
      ]
    },
    {
      id: "N5",
      power: "mains",
      name: "หลังถังกรองทราย",
      location: "ท่อน้ำกรองแล้ว ก่อนเติมคลอรีน",
      wspStage: "2 ระบบผลิต · CCP การกรอง",
      purpose: "ด่านควบคุมสำคัญ — ถ้าขุ่นแปลว่าถังกรองตัน/ทะลุ ต้องล้างย้อน (backwash)",
      x: 530, y: 152,
      callout: { dx: -120, dy: 92 },
      pipes: ["pipe-p3"],
      metrics: ["turbidity_ntu"],
      rules: [
        { rule: "turbidity_high", metric: "turbidity_ntu", warnAbove: 0.5, critAbove: 1 }
      ]
    },
    {
      id: "T1",
      power: "mains",
      name: "ระดับน้ำถังน้ำใส",
      location: "เซ็นเซอร์แรงดันที่ก้นถัง → แปลงเป็นความสูงน้ำ",
      wspStage: "3 กักเก็บ",
      purpose: "กันถังแห้ง/ล้น และคุมการเปิด-ปิดปั๊มน้ำดิบ",
      x: 664, y: 78,
      callout: { dx: -205, dy: 128 },
      pipes: ["pipe-p5"],
      metrics: ["level_pct"],
      rules: [
        { rule: "level_low", metric: "level_pct", warnBelow: 30, critBelow: 15 }
      ]
    },
    {
      id: "T2",
      power: "mains",
      name: "ระดับน้ำหอถังสูง",
      location: "เซ็นเซอร์แรงดันที่ท่อออกหอถังสูง",
      wspStage: "3 กักเก็บ",
      purpose: "ระดับน้ำกำหนดแรงดันจ่าย — ต่ำ = บ้านปลายท่อน้ำไม่ไหล",
      x: 755, y: 50,
      callout: { dx: -300, dy: -42 },
      pipes: ["pipe-outlet"],
      metrics: ["level_pct"],
      rules: [
        { rule: "level_low", metric: "level_pct", warnBelow: 40, critBelow: 20 },
        { rule: "level_high", metric: "level_pct", warnAbove: 92, critAbove: 98 }
      ]
    },
    {
      id: "N2",
      power: "mains",
      name: "ทางออกโรง (น้ำประปาจ่าย)",
      location: "ท่อส่งน้ำออกจากหอถังสูง",
      wspStage: "4 ระบบจ่าย · CCP การฆ่าเชื้อ",
      purpose: "ด่านควบคุมสำคัญ — คลอรีนหลังสัมผัสน้ำครบเวลา + ยอดน้ำจ่าย",
      x: 838, y: 152,
      callout: { dx: -150, dy: 42 },
      pipes: ["pipe-outlet"],
      metrics: ["chlorine_mgl", "pressure_mpa", "turbidity_ntu", "ph", "flow_m3h"],
      rules: [
        { rule: "chlorine_low", metric: "chlorine_mgl", warnBelow: 0.5, critBelow: 0.3 },
        { rule: "chlorine_high", metric: "chlorine_mgl", warnAbove: 1.5, critAbove: 3 },
        { rule: "pressure_drop", metric: "pressure_mpa", dropPct: 30, windowMin: 10, baselineMin: 30, latch: true },
        { rule: "pressure_low", metric: "pressure_mpa", below: 0.20, sustainedMin: 15 },
        { rule: "turbidity_high", metric: "turbidity_ntu", warnAbove: 1, critAbove: 4 },
        { rule: "ph_out_of_range", metric: "ph", warnOutside: [6.5, 8.5], critOutside: [6.0, 9.0] },
        { rule: "night_flow", metric: "flow_m3h", above: 50, hours: [1, 4], sustainedMin: 30 }
      ]
    },
    {
      id: "N3",
      name: "ปลายท่อโซน 1 (ตลาดสด)",
      location: "จุดไกลสุดของท่อจ่ายโซน 1",
      wspStage: "4 ระบบจ่าย",
      purpose: "ยืนยันว่าน้ำถึงบ้านยังมีคลอรีนพอ (เซ็นเซอร์คลอรีนเฟส 2 — ระหว่างนี้วัดด้วยชุด DPD สัปดาห์ละครั้ง)",
      x: 185, y: 286,
      callout: { dx: 35, dy: -62 },
      pipes: ["pipe-zone1"],
      metrics: ["pressure_mpa", "chlorine_mgl"],
      rules: [
        { rule: "pressure_drop", metric: "pressure_mpa", dropPct: 30, windowMin: 10, baselineMin: 30, latch: true },
        { rule: "pressure_low", metric: "pressure_mpa", below: 0.10, sustainedMin: 15 },
        { rule: "chlorine_low", metric: "chlorine_mgl", warnBelow: 0.3, critBelow: 0.2 }
      ]
    }
  ],

  // สถานการณ์จำลองสำหรับทดสอบการแจ้งเตือน
  scenarios: [
    { id: "pipe_burst", label: "ท่อแตก",          icon: "fa-burst",        hint: "แรงดันปลายท่อโซน 1 ตก" },
    { id: "raw_turbid", label: "น้ำดิบขุ่น",       icon: "fa-cloud-rain",   hint: "ฝนตกหนัก น้ำดิบขุ่นจัด" },
    { id: "filter_fail", label: "ถังกรองทะลุ",     icon: "fa-filter-circle-xmark", hint: "ถึงรอบล้างย้อนแล้วไม่ได้ล้าง" },
    { id: "chlorine_fault", label: "เครื่องจ่ายคลอรีนขัดข้อง", icon: "fa-pump-medical", hint: "คลอรีนที่ทางออกและปลายท่อลด" },
    { id: "pump_stop",  label: "ปั๊มน้ำดิบหยุด",   icon: "fa-power-off",    hint: "ไฟดับ/ปั๊มเสีย ถังค่อย ๆ แห้ง" },
    { id: "ph_fault",   label: "pH ผิดปกติ",      icon: "fa-flask",        hint: "ระบบจ่ายสารเคมีขัดข้อง" },
    { id: "night_leak", label: "น้ำไหลกลางคืน",   icon: "fa-moon",         hint: "ข้ามเวลาไป 01:00 + ท่อรั่ว" },
    { id: "node_silent", label: "โหนดเงียบ",      icon: "fa-plug-circle-xmark", hint: "N3 หยุดส่งข้อมูล" },
    { id: "chlorine_overdose", label: "จ่ายคลอรีนเกิน", icon: "fa-circle-exclamation", hint: "ปั๊มยาคลอรีนค้าง คลอรีนที่ N2 สูงเกิน" },
    { id: "tank_overflow",  label: "หอถังสูงล้น",   icon: "fa-water",          hint: "วาล์วเติมค้าง ถังล้น ระดับ T2 สูงเกิน" },
    { id: "battery_low",    label: "แบตเตอรี่อ่อน", icon: "fa-battery-quarter", hint: "แบตโหนด N1 อ่อน แจ้งเตือนล่วงหน้า" }
  ]
};
