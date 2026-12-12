/**
 * HydroPulse - สร้างข้อมูลตัวอย่างทั้งชุดสำหรับเซิร์ฟเวอร์ทดสอบ (ชื่อสมมติทั้งหมด ไม่ใช่ข้อมูลจริง)
 *
 *   node tools/droplet/sample-data.mjs <โฟลเดอร์แอป> <โฟลเดอร์ข้อมูล> [--reseed]
 *
 *   ทะเบียนผู้ใช้น้ำ 120 ราย 6 หมู่บ้าน (HP1-HP6 · เลขสมาชิก HP-0001..) → <แอป>/web/js/customers.js   (เขียนทับทุกครั้ง)
 *   พิกัดมิเตอร์ทุกราย            → <ข้อมูล>/meter-geo.json      (ไม่มีไฟล์เท่านั้น · --reseed = เขียนทับ)
 *   เส้นท่อตัวอย่างต่อหมู่        → <ข้อมูล>/pipe-lines.json     (ไม่มีไฟล์เท่านั้น · --reseed = เขียนทับ)
 * จุดศูนย์กลางแผนที่ 16.124233, 104.117152 (หมู่บ้านวางเป็นกลุ่มรอบจุดนี้)
 */
import { promises as fs } from "node:fs";
import path from "node:path";

const [appDir, dataDir] = process.argv.slice(2).filter(a => !a.startsWith("--"));
const reseed = process.argv.includes("--reseed");
if (!appDir || !dataDir) { console.error("ใช้: node sample-data.mjs <โฟลเดอร์แอป> <โฟลเดอร์ข้อมูล> [--reseed]"); process.exit(2); }
const CENTER = { lat: 16.124233, lng: 104.117152 };
const M_LAT = 1 / 111320, M_LNG = 1 / (111320 * Math.cos(CENTER.lat * Math.PI / 180));   // องศาต่อเมตร
const SAMPLE_SYSTEM = "SAMPLE (ข้อมูลตัวอย่าง ไม่ใช่ข้อมูลจริง)";

const FIRST = ["นายสมศักดิ์", "นางสาวพิมพ์ใจ", "นายธนากร", "นางวันเพ็ญ", "นายประสิทธิ์", "นางสาวกัญญา", "นายวีระ", "นางสุดา", "นายอนุชา", "นางสาวรัตนา",
  "นายพิชัย", "นางจันทร์เพ็ญ", "นายสมหมาย", "นางสาวมาลี", "นายบุญช่วย", "นางสุภาพ", "นายชัยวัฒน์", "นางสาวอรทัย", "นายนพดล", "นางศิริพร"];
const VILLAGES = 6, PER = 20, COLS = 5;               // 6 หมู่บ้าน × 20 หลัง (ตาราง 5 × 4)
const SPACING = 28;                                    // ระยะห่างบ้าน (เมตร)
// กลางของแต่ละหมู่บ้านเทียบจุดศูนย์กลาง (เมตร: ตะวันออก, เหนือ) — วางเป็นวงรอบศูนย์กลาง
const OFFSETS = [[-420, 260], [0, 330], [420, 240], [-380, -260], [30, -330], [440, -250]];
const pad = (n, w = 4) => String(n).padStart(w, "0");
const at = (c, east, north) => ({ lat: +(c.lat + north * M_LAT).toFixed(6), lng: +(c.lng + east * M_LNG).toFixed(6) });

const items = [], geo = {}, lines = [];
const now = new Date().toISOString();
for (let v = 0; v < VILLAGES; v++) {
  const key = "HP" + (v + 1), [ox, oy] = OFFSETS[v];
  const rows = PER / COLS;
  for (let i = 0; i < PER; i++) {
    const n = v * PER + i + 1, r = Math.floor(i / COLS), c = i % COLS;
    const firstName = FIRST[(n - 1) % FIRST.length], lastName = `ตัวอย่าง${pad(n, 3)}`;
    const code = "HP-" + pad(n);
    items.push({
      memberCode: code, meterNo: "HP-M" + pad(n), firstName, lastName, fullName: `${firstName} ${lastName}`,
      houseNo: `${i + 1}/${v + 1}`, villageNo: v + 1, tambon: "", villageKey: key, route: `สาย ${r + 1}`,
      userType: n % 9 === 0 ? "ธุรกิจ" : "ทั่วไป", meterSize: "1/2", tariffName: "ทั่วไป", serviceFee: 0, meterFee: 5, status: "ปกติ",
      prevReading: 100 + n * 23, prevReadingDate: "2026-11-25"
    });
    const east = ox + (c - (COLS - 1) / 2) * SPACING + ((n * 7) % 5 - 2), north = oy + ((rows - 1) / 2 - r) * SPACING + ((n * 11) % 5 - 2);
    const p = at(CENTER, east, north);
    geo[code] = { memberCode: code, memberName: `${firstName} ${lastName}`, meterNo: "HP-M" + pad(n), houseNo: `${i + 1}/${v + 1}`, villageNo: v + 1, ...p, acc: 5, source: "gps", by: "ข้อมูลตัวอย่าง", at: now, updatedAt: now };
  }
  // เส้นท่อตัวอย่าง: ท่อเมนตามแนวตะวันออก-ตะวันตกกลางหมู่ + ท่อแยกตามแนวแถวบ้าน — แยกโรงผลิตตามหมู่ (nt1..nt5, nt5 ใช้ซ้ำหมู่ที่ 6)
  const plant = ["nt1", "nt2", "nt3", "tm", "nt5", "nt5"][v];
  const rowY = r => oy + ((rows - 1) / 2 - r) * SPACING - SPACING / 2;
  const mk = (id, from, to, pts, seg) => lines.push({ id, from, to, createdAt: now, points: pts.map(([e, n]) => ({ ...at(CENTER, e, n), acc: null, at: now, label: "" })), segments: pts.slice(1).map(() => seg), plant, source: "sample" });
  const half = (COLS * SPACING) / 2 + 20;
  mk(`HP-L${v + 1}M`, `ปากทางหมู่ ${v + 1}`, `ท้ายหมู่ ${v + 1}`, [[ox - half, oy], [ox - half / 2, oy], [ox, oy], [ox + half / 2, oy], [ox + half, oy]], "pvc6");
  for (let r = 0; r < rows; r++) mk(`HP-L${v + 1}R${r + 1}`, `แยกสาย ${r + 1} หมู่ ${v + 1}`, `ปลายสาย ${r + 1}`, [[ox - half + 20, rowY(r)], [ox, rowY(r)], [ox + half - 20, rowY(r)]], "pvc4");
}
// เส้นท่อส่งน้ำเชื่อมหมู่ต่าง ๆ เข้าหากัน (ท่อเมนใหญ่) ผ่านศูนย์กลาง
lines.push({ id: "HP-LTRUNK", from: "โรงผลิตตัวอย่าง", to: "ศูนย์กลางเครือข่าย", createdAt: now, plant: "nt1", source: "sample",
  points: [[-420, 260], [-200, 120], [0, 0], [200, 110], [420, 240]].map(([e, n]) => ({ ...at(CENTER, e, n), acc: null, at: now, label: "" })), segments: ["pvc6", "pvc6", "pvc6", "pvc6"] });
lines.push({ id: "HP-LTRUNK2", from: "ศูนย์กลางเครือข่าย", to: "หมู่ 5", createdAt: now, plant: "nt2", source: "sample",
  points: [[0, 0], [20, -150], [30, -330]].map(([e, n]) => ({ ...at(CENTER, e, n), acc: null, at: now, label: "" })), segments: ["pe6", "pe6"] });

const meta = {
  source: { file: "sample", sheet: "-", system: SAMPLE_SYSTEM }, importedAt: now, total: items.length,
  stats: { villages: VILLAGES, active: items.length, byUserType: items.reduce((a, i) => (a[i.userType] = (a[i.userType] || 0) + 1, a), {}) },
  villages: Array.from({ length: VILLAGES }, (_, v) => ({ villageKey: "HP" + (v + 1), tambon: "", label: "ม." + (v + 1), villageNo: v + 1, count: PER }))
};
const text = `/**
 * HydroPulse - ทะเบียนผู้ใช้น้ำ "ตัวอย่าง" ${items.length} ราย (สร้างโดย tools/droplet/sample-data.mjs) — ชื่อสมมติทั้งหมด ไม่ใช่ข้อมูลจริง
 */
window.TKTCustomers = ${JSON.stringify(meta, null, 1).replace(/\n\}$/, "")},
  items: [
${items.map(it => "    " + JSON.stringify(it)).join(",\n")}
  ]
};
`;
await fs.mkdir(path.join(appDir, "web", "js"), { recursive: true });
await fs.writeFile(path.join(appDir, "web", "js", "customers.js"), text, "utf8");
console.log(`ทะเบียนตัวอย่าง ${items.length} ราย (${VILLAGES} หมู่บ้าน)`);

await fs.mkdir(dataDir, { recursive: true });
const exists = f => fs.access(f).then(() => true, () => false);
const writeOnce = async (name, body) => {
  const f = path.join(dataDir, name);
  if (!reseed && await exists(f)) { console.log(`${name}: มีอยู่แล้ว ไม่เขียนทับ (ใช้ --reseed เพื่อสร้างใหม่)`); return; }
  await fs.writeFile(f, JSON.stringify({ updatedAt: now, ...body }, null, 2)); console.log(`${name}: เขียนข้อมูลตัวอย่างแล้ว`);
};
await writeOnce("meter-geo.json", { data: { records: geo, pending: [] } });
await writeOnce("pipe-lines.json", { lines });
