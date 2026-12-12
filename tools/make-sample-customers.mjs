/**
 * TKT Water Smart System - สร้างทะเบียนผู้ใช้น้ำ "ตัวอย่าง" 20 ราย สำหรับเซิร์ฟเวอร์ทดสอบ (ชื่อสมมติทั้งหมด ไม่ใช่ข้อมูลจริง)
 *
 *   node tools/make-sample-customers.mjs                  → เขียน web/js/customers.js
 *   node tools/make-sample-customers.mjs --out <ไฟล์>     → เขียนที่อื่น (ใช้กับ tools/deploy-droplet.ps1)
 *
 * รูปแบบไฟล์เหมือนที่ tools/import-customers.mjs สร้าง จึงใช้กับเซิร์ฟเวอร์/แอป/หน้าแอดมินได้ทันที
 * ตัวกันพลาด: ถ้าไฟล์ปลายทางเป็นทะเบียนจริง (ไม่ใช่ตัวอย่าง) จะไม่เขียนทับ ยกเว้นใส่ --force
 *
 * เลขสมาชิก TS-0001..TS-0020 · นามสกุล "ตัวอย่างNN" กันชนกับชื่อคนจริง · มี prevReading (เลขมิเตอร์ครั้งก่อน) ให้ลองจดมิเตอร์ได้ทันที
 * (ทะเบียนจริงจาก PrapaGo ไม่มีเลขมิเตอร์ครั้งก่อน เจ้าหน้าที่ต้องกรอกเองในรอบแรก)
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const outArg = args.indexOf("--out");
const out = path.resolve(outArg >= 0 ? args[outArg + 1] : path.join(ROOT, "web", "js", "customers.js"));
const force = args.includes("--force");
const SAMPLE_SYSTEM = "SAMPLE (ข้อมูลตัวอย่าง ไม่ใช่ข้อมูลจริง)";

try {
  const existing = await fs.readFile(out, "utf8");
  if (!existing.includes(SAMPLE_SYSTEM) && !force) {
    console.error(`ไม่เขียนทับ ${out}\nไฟล์นี้เป็นทะเบียนผู้ใช้น้ำจริง (ไม่ใช่ข้อมูลตัวอย่าง) — ถ้าต้องการจริง ๆ ให้ใส่ --force หรือเลือกไฟล์อื่นด้วย --out`);
    process.exit(1);
  }
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}

const FIRST = [
  "นายสมศักดิ์", "นางสาวพิมพ์ใจ", "นายธนากร", "นางวันเพ็ญ", "นายประสิทธิ์", "นางสาวกัญญา", "นายวีระ", "นางสุดา", "นายอนุชา", "นางสาวรัตนา",
  "นายพิชัย", "นางจันทร์เพ็ญ", "นายสมหมาย", "นางสาวมาลี", "นายบุญช่วย", "นางสุภาพ", "นายชัยวัฒน์", "นางสาวอรทัย", "นายนพดล", "นางศิริพร"
];
const pad = n => String(n).padStart(2, "0");
const items = FIRST.map((firstName, i) => {
  const n = i + 1;
  const village = (i % 4) + 1;
  const lastName = `ตัวอย่าง${pad(n)}`;
  return {
    memberCode: `TS-${String(n).padStart(4, "0")}`,
    meterNo: `TS-M${pad(n)}`,
    firstName,
    lastName,
    fullName: `${firstName} ${lastName}`,
    houseNo: `${10 + i}/${1 + (i % 3)}`,
    villageNo: village,
    tambon: "ท่าคันโท",       // ตัวอย่างทั้งหมดอยู่ ต.ท่าคันโท ม.1-4 (รหัสหมู่บ้านแบบเดียวกับข้อมูลจริง: TM1..TM4)
    villageKey: "TM" + village,
    route: `หมู่ ${village} ทดสอบ`,
    userType: i % 7 === 6 ? "ธุรกิจ" : "ทั่วไป",
    meterSize: "1/2",
    tariffName: "ทั่วไป",
    serviceFee: i % 6 === 5 ? 10 : 0,
    meterFee: 5,
    status: "ปกติ",
    // เลขมิเตอร์ครั้งก่อน (ตัวอย่าง) — ให้ลองจดมิเตอร์แล้วพิมพ์บิลได้ทันที
    prevReading: 100 + n * 37,
    prevReadingDate: "2026-10-25"
  };
});

const villages = [1, 2, 3, 4].map(v => ({ villageKey: "TM" + v, tambon: "ท่าคันโท", label: "ม." + v + " ท่าคันโท", villageNo: v, count: items.filter(i => i.villageNo === v).length, routes: [`หมู่ ${v} ทดสอบ`] }));
const { items: _omit, ...meta } = {
  source: { file: "sample", sheet: "-", system: SAMPLE_SYSTEM },
  importedAt: new Date().toISOString(),
  total: items.length,
  stats: { villages: villages.length, active: items.length, byUserType: items.reduce((a, i) => (a[i.userType] = (a[i.userType] || 0) + 1, a), {}) },
  villages,
  items
};
const metaJs = JSON.stringify(meta, null, 1).replace(/\n\}$/, "");
const text = `/**
 * TKT Water Smart System - ทะเบียนผู้ใช้น้ำ "ตัวอย่าง" 20 ราย (สร้างโดย tools/make-sample-customers.mjs)
 * ชื่อสมมติทั้งหมด ไม่ใช่ข้อมูลจริง — ใช้กับเซิร์ฟเวอร์ทดสอบเท่านั้น
 */
window.TKTCustomers = ${metaJs},
  items: [
${items.map(it => "    " + JSON.stringify(it)).join(",\n")}
  ]
};
`;
await fs.mkdir(path.dirname(out), { recursive: true });
await fs.writeFile(out, text, "utf8");
console.log(`เขียนทะเบียนตัวอย่าง ${items.length} ราย → ${out}`);
