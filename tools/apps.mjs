/**
 * HydroPulse - สิทธิ์เข้าแต่ละส่วนของระบบ — แยกเป็น "ระบบ" ที่ผู้ดูแลกำหนดรายคน (โหมดล็อกอินกลาง: ที่ระบบล็อกอินกลางของหน่วยงาน)
 *   tkt-water    แดชบอร์ด + แผนที่ GIS
 *   tkt-collect  ระบบจัดเก็บค่าน้ำ
 * ผู้ดูแล (admin) เข้าได้ทุกส่วน · ผู้ใช้น้ำ (role user) ไม่ใช้ฟังก์ชันนี้ (มีแอปผู้ใช้น้ำของตัวเอง)
 * ตัวบทบาท (collector/director) ยังคุม "ทำอะไรได้ในส่วนนั้น" (เช่น ออกใบเสร็จได้เฉพาะ admin/collector) — สิทธิ์ระบบคุมว่า "เข้าส่วนนั้นได้ไหม"
 */
export const APP_KEYS = ["tkt-water", "tkt-collect"];

// โหมดล็อกอินในเครื่อง (ไม่มีรายการระบบของผู้ใช้): ใช้บทบาทตัดสิน
const LEGACY_ROLES = { "tkt-water": ["director"], "tkt-collect": ["collector", "director"] };

export function hasApp(user, key) {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role === "user") return false;
  if (Array.isArray(user.systems)) return user.systems.includes(key);
  return (LEGACY_ROLES[key] || []).includes(user.role);
}

/** หน้าแรกของผู้ใช้ = ส่วนแรกที่มีสิทธิ์ (ใช้พากลับเมื่อเปิดหน้าที่ไม่มีสิทธิ์) */
export function homeFor(user) {
  if (hasApp(user, "tkt-water") && (user.role === "admin" || user.role === "director")) return "/";
  if (hasApp(user, "tkt-collect")) return "/collect.html";
  return null;
}
