/**
 * สิทธิ์เข้าแต่ละแอปของ TKT — แยกเป็น "ระบบ" ที่ผู้ดูแลติ๊กให้รายคนที่ Log in by Toe (หน้าจัดการผู้ใช้ › กำหนดสิทธิ์ระบบ)
 *   tkt-water    แดชบอร์ด + มอนิเตอร์ (+ ไลน์กลุ่มประปาในหน้ามอนิเตอร์)
 *   tkt-collect  ระบบจัดเก็บค่าน้ำ
 *   smartwork    SmartWork บันทึกเวลาเข้างาน
 *   khanthonews  Khanthonews ผู้ช่วยทีมประชาสัมพันธ์
 *   ecopaw       EcoPaw ทะเบียนสัตว์/วัคซีน งานควบคุมโรค กองสาธารณสุขฯ (web/ecopaw/ — ต้นแบบ ข้อมูลสมมติ)
 *   outsource    OutSource Pro พิมพ์เอกสารจ้างเหมาบริการรายเดือน (web/outsource/ — คัดลอกด้วย tools/sync-outsource.mjs)
 *   infra        TKT Infra แดชบอร์ดกองช่าง ถนน/ไฟส่องสว่างอัจฉริยะ (web/infra/ — คัดลอกด้วย tools/sync-infra.mjs จาก repo TKT-Service)
 * ผู้ดูแล (admin) เข้าได้ทุกแอป · ผู้ใช้น้ำ (role user) ไม่ใช้ฟังก์ชันนี้ (มีแอปผู้ใช้น้ำของตัวเอง)
 * ตัวบทบาท (collector/director) ยังคุม "ทำอะไรได้ในแอปนั้น" (เช่น ออกใบเสร็จได้เฉพาะ admin/collector) — สิทธิ์ระบบคุมว่า "เข้าแอปนั้นได้ไหม"
 */
export const APP_KEYS = ["tkt-water", "tkt-collect", "tkt-meter", "smartwork", "khanthonews", "ecopaw", "outsource", "infra"];

// โหมดล็อกอินในเครื่อง (ไม่มีรายการระบบของผู้ใช้ — ใช้ทดสอบ/พัฒนา): ใช้บทบาทตัดสินเหมือนเดิม
const LEGACY_ROLES = { "tkt-water": ["director"], "tkt-collect": ["collector", "director"], "tkt-meter": ["collector"], smartwork: [], khanthonews: [], ecopaw: [], outsource: [], infra: [] };

// รุ่นก่อนมีระบบเดียว "tkt-water" = ใช้ระบบประปาได้ตามบทบาท (ฝ่ายจัดเก็บเข้าระบบจัดเก็บได้เลย) — บัญชีเดิมที่ยังติ๊กไว้แค่ tkt-water
// (ยังไม่ได้ติ๊กแอปอื่นใดเลย) จึงยังใช้สิทธิ์ตามบทบาทแบบเดิมต่อได้ ไม่งั้นทุกคนที่ไม่ใช่ผู้ดูแลโดน 403 ทั้งระบบหลังเปลี่ยนเป็นสิทธิ์รายแอป
// พอผู้ดูแลติ๊กแอปอื่นให้คนนั้นเมื่อไหร่ ก็ใช้ตามที่ติ๊กจริงทุกแอป (ไม่ใช้กฎนี้อีก)
const NEW_APP_KEYS = ["tkt-explicit", "tkt-meter", "tkt-collect", "smartwork", "khanthonews", "ecopaw"];
const legacyWaterOnly = systems => systems.includes("tkt-water") && !NEW_APP_KEYS.some(k => systems.includes(k));

export function hasApp(user, key) {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role === "user") return false;
  if (Array.isArray(user.systems)) {
    if (user.systems.includes(key)) return true;
    return legacyWaterOnly(user.systems) && (LEGACY_ROLES[key] || []).includes(user.role);
  }
  return (LEGACY_ROLES[key] || []).includes(user.role);
}

/** รายการระบบที่ผู้ใช้เข้าได้จริง (รวมกฎบัญชีเดิมที่ติ๊กไว้แค่ tkt-water) — ส่งให้หน้าเว็บ/แอปใช้แสดงเมนู ให้ตรงกับที่เซิร์ฟเวอร์ตัดสินจริง */
export function effectiveSystems(user) {
  if (!user) return [];
  if (user.role === "admin") return [...APP_KEYS];
  if (user.role === "user") return [];
  return APP_KEYS.filter(k => hasApp(user, k));
}

/** หน้า/ไฟล์ที่เป็นของเว็บแอปตัวใดตัวหนึ่ง (path ตัวพิมพ์เล็กหลัง normalize) — ไม่ใช่ = null */
export function appOfPath(safe) {
  if (safe.startsWith("/smartwork/")) return "smartwork";
  if (safe.startsWith("/toenews/")) return "khanthonews";
  if (safe.startsWith("/ecopaw/")) return "ecopaw";
  if (safe.startsWith("/outsource/")) return "outsource";
  if (safe.startsWith("/infra/")) return "infra";
  return null;
}

/** หน้าแรกของผู้ใช้ = แอปแรกที่มีสิทธิ์ (ใช้พากลับเมื่อเปิดหน้าที่ไม่มีสิทธิ์) */
export function homeFor(user) {
  if (hasApp(user, "tkt-water") && (user.role === "admin" || user.role === "director")) return "/";
  if (hasApp(user, "tkt-collect")) return "/collect.html";
  if (user.role === "collector" && hasApp(user, "tkt-meter")) return "/meter/";
  if (hasApp(user, "smartwork")) return "/smartwork/";
  if (hasApp(user, "khanthonews")) return "/toenews/";
  if (hasApp(user, "ecopaw")) return "/ecopaw/";
  if (hasApp(user, "outsource")) return "/outsource/";
  if (hasApp(user, "infra")) return "/infra/";
  return null;
}
