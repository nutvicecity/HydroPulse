/**
 * TKT Water Smart System - นำเข้าข้อมูลผู้ใช้น้ำจริง (จาก export ของ PrapaGo)
 *
 *   node tools/import-customers.mjs <ไฟล์.xlsx|ไฟล์.csv>
 *   node tools/import-customers.mjs <ไฟล์.xlsx> --dry     (ดูสรุป ไม่เขียนไฟล์)
 *   node tools/import-customers.mjs <ไฟล์.csv> --readings=<ไฟล์.json>   (ผูกเลขมิเตอร์ล่าสุดจาก PrapaGo เป็น prevReading ของแต่ละราย)
 *
 * คอลัมน์ที่รองรับ (หัวตารางของ PrapaGo):
 *   เลขสมาชิก | ชื่อ | นามสกุล | บ้านเลขที่ | หมู่ที่ | เส้นทาง | หมายเลขมาตร
 *   ประเภทผู้ใช้น้ำ | ขนาดมิเตอร์ | สูตรคำนวณค่าน้ำ | ค่าบริการรายเดือน | ค่ารักษามาตรน้ำ | สถานะ
 *
 * ผลลัพธ์
 *   data/customers.json    ข้อมูลจริงที่ normalize แล้ว (ต้นทางสำหรับแอป/อนาคต Postgres)
 *   web/js/customers.js    window.TKTCustomers สำหรับแอป (ต้องมีข้อมูลในเครื่องเพื่อทำงานออฟไลน์)
 *
 * หมายเหตุ: อ่าน .xlsx เองด้วย zlib (ไม่ต้องลง dependencies) — รองรับเฉพาะไฟล์ที่ไม่มีรหัสผ่าน
 *           และใช้ sheet แรกของสมุดงาน (เพียงพอสำหรับ export ของ PrapaGo)
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_JSON = path.join(ROOT, "data", "customers.json");
const OUT_JS = path.join(ROOT, "web", "js", "customers.js");

/* ------------------------------------------------------------------ *
 * อ่าน .xlsx (zip) แบบ manual
 * ------------------------------------------------------------------ */

function readZipEntries(buf) {
  // หา End of Central Directory (EOCD) จากท้ายไฟล์ (comment ยาวสุด 64KB)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("ไฟล์ไม่ใช่ .xlsx (หา EOCD ไม่พบ)");

  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();

  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);

    // อ่านข้อมูลจริงจาก local file header
    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    entries.set(name, () => (method === 0 ? raw : zlib.inflateRawSync(raw)));

    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function decodeXml(s) {
  return s
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, "&");
}

function colIndex(ref) {
  // "BC12" -> 54 (0-based)
  const letters = ref.replace(/[^A-Z]/g, "");
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function parseSheetXml(xml, shared) {
  const rows = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let m;
  while ((m = rowRe.exec(xml))) {
    const cells = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let c;
    while ((c = cellRe.exec(m[1]))) {
      const attrs = c[1] || "";
      const body = c[2] || "";
      const ref = (attrs.match(/r="([A-Z]+\d+)"/) || [])[1] || "";
      const type = (attrs.match(/t="([^"]+)"/) || [])[1] || "n";
      let value = "";
      if (type === "s") {
        const idx = parseInt((body.match(/<v>([\s\S]*?)<\/v>/) || [])[1], 10);
        value = Number.isFinite(idx) ? (shared[idx] ?? "") : "";
      } else if (type === "inlineStr") {
        value = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join("");
      } else {
        const v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        value = v == null ? "" : v;
      }
      cells[colIndex(ref)] = decodeXml(value);
    }
    rows.push(Array.from(cells, v => (v == null ? "" : v)));
  }
  return rows;
}

async function readXlsx(file) {
  const buf = await fs.readFile(file);
  const entries = readZipEntries(buf);

  // shared strings
  const shared = [];
  const ssEntry = entries.get("xl/sharedStrings.xml");
  if (ssEntry) {
    const xml = ssEntry().toString("utf8");
    for (const si of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      const text = [...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join("");
      shared.push(decodeXml(text));
    }
  }

  // ชีตแรก
  const sheetName = [...entries.keys()]
    .filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort()[0];
  if (!sheetName) throw new Error("ไม่พบ worksheet ในไฟล์ .xlsx");
  return { rows: parseSheetXml(entries.get(sheetName)().toString("utf8"), shared), sheetName };
}

function parseCsv(text) {
  // CSV พื้นฐาน (รองรับ quoted field) — เผื่อ export เป็น CSV ในอนาคต
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (ch !== "\r") field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/* ------------------------------------------------------------------ *
 * ทำความสะอาดข้อมูล
 * ------------------------------------------------------------------ */

// วรรณยุกต์/สระลอย/อักขระซ่อนที่หลุดมาจาก Excel (พบจริงในไฟล์ export)
const MARKS = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\u200B-\u200D\uFEFF]/g;

// ตำบล ↔ รหัสนำหน้าเลขสมาชิก (TM1-0001 = ท่าคันโท หมู่ 1 · NM12-0005 = นาตาล หมู่ 12) — เลขหมู่เดี่ยว ๆ ซ้ำกันข้ามตำบล (ม.1/2/3) จึงต้องใช้ตำบลคู่กับหมู่เสมอ
const TAMBON_CODE = { "ท่าคันโท": "TM", "นาตาล": "NM" };
const CODE_TAMBON = { TM: "ท่าคันโท", NM: "นาตาล" };
// หมู่บ้านที่เทศบาลดูแลทั้งหมด 13 แห่ง (ผู้ใช้ยืนยัน 2026-11-20): ท่าคันโท 9 (ม.1-9) · นาตาล 4 (ม.1, 2, 3, 12)
const VILLAGES = { "ท่าคันโท": [1, 2, 3, 4, 5, 6, 7, 8, 9], "นาตาล": [1, 2, 3, 12] };
const unknownVillageCodes = [];
const duplicates = [];
const sourceMap = {};   // { รหัสต้นทาง: เลขสมาชิกที่ใช้ในระบบนี้ } เขียนออกเมื่อมี --map=<ไฟล์>

const clean = v => String(v ?? "").replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim();
/** รหัส (เลขสมาชิก/เลขมาตร) — ตัดอักขระแปลกปลอม แล้วพิมพ์ใหญ่ให้เป็นมาตรฐานเดียว */
const cleanCode = v => clean(String(v ?? "").replace(MARKS, "")).replace(/[^0-9A-Za-z\-/.]/g, "").toUpperCase();
const toNum = v => {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

function normalizeRows(rows) {
  if (!rows.length) return { items: [], villages: [], warnings: null };

  // หาแถวหัวตาราง (มีคำว่า "เลขสมาชิก")
  const headerIndex = rows.findIndex(r => r.some(c => clean(c).includes("เลขสมาชิก")));
  if (headerIndex < 0) throw new Error('ไม่พบหัวตาราง "เลขสมาชิก" ในไฟล์');

  const header = rows[headerIndex].map(c => clean(c));
  const col = name => header.findIndex(h => h === name);
  const colLike = name => header.findIndex(h => h.includes(name));

  const idx = {
    memberCode: col("เลขสมาชิก") >= 0 ? col("เลขสมาชิก") : colLike("สมาชิก"),
    firstName: col("ชื่อ") >= 0 ? col("ชื่อ") : colLike("ชื่อ"),
    lastName: col("นามสกุล") >= 0 ? col("นามสกุล") : colLike("นามสกุล"),
    houseNo: colLike("บ้านเลขที่"),
    villageNo: col("หมู่ที่") >= 0 ? col("หมู่ที่") : colLike("หมู่"),
    tambon: colLike("ตำบล"),
    route: colLike("เส้นทาง"),
    meterNo: colLike("หมายเลขมาตร"),
    userType: colLike("ประเภทผู้ใช้น้ำ"),
    meterSize: colLike("ขนาดมิเตอร์"),
    tariffName: colLike("สูตรคำนวณ"),
    serviceFee: colLike("ค่าบริการรายเดือน"),
    meterFee: colLike("ค่ารักษามาตร"),
    status: colLike("สถานะ"),
    prevReading: col("เลขมิเตอร์ล่าสุด"),
    prevReadingPeriod: col("รอบเลขล่าสุด"),
    sourceId: col("รหัสอ้างอิง")   // รหัสของระบบต้นทาง ใช้จับคู่ยอดค้าง (ไม่เก็บลงทะเบียน)
  };
  if (idx.memberCode < 0) throw new Error("ไม่พบคอลัมน์ เลขสมาชิก");

  const items = [];
  const seen = new Map();
  const meterSeen = new Map();
  const rawCodes = new Set(rows.slice(headerIndex + 1).map(r => cleanCode(r?.[idx.memberCode])));
  const warnings = { identicalRow: 0, duplicateMember: 0,duplicateMeter: 0, missingMeter: 0, noName: 0, skipped: 0, tambonMismatch: 0, tambonFromCode: 0, unknownVillage: 0 };

  for (let r = headerIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every(c => !clean(c))) continue;

    const memberCode = cleanCode(row[idx.memberCode]);
    if (!memberCode) { warnings.skipped++; continue; }

    const firstName = clean(row[idx.firstName]);
    const lastName = clean(row[idx.lastName]);
    const meterNo = idx.meterNo >= 0 ? cleanCode(row[idx.meterNo]) : "";
    const houseRaw = idx.houseNo >= 0 ? clean(row[idx.houseNo]) : "";
    const houseNo = houseRaw === "0" ? "" : houseRaw; // PrapaGo ใช้ 0 = ไม่มีบ้านเลขที่
    const villageNo = idx.villageNo >= 0 ? toNum(row[idx.villageNo]) : 0;

    // ตำบล: ใช้ช่อง "ตำบล" ของทะเบียน (ที่อยู่จริง) ถ้า ตำบล+หมู่ เป็นหมู่บ้านที่มีจริง (13 แห่ง) · ไม่งั้น/ว่าง = ดูจากรหัสนำหน้าเลขสมาชิก
    // ขัดกัน (ช่องตำบลไม่ตรงรหัสสมาชิก) = ยึดช่องตำบลที่หมู่บ้านถูกต้อง แล้วนับเป็นข้อสังเกตให้ตรวจ
    const codePrefix = (/^([A-Z]+)/.exec(memberCode) || [])[1] || "";
    const tambonRaw = TAMBON_CODE[idx.tambon >= 0 ? clean(row[idx.tambon]) : ""] ? clean(row[idx.tambon]) : "";
    const codeTambon = CODE_TAMBON[codePrefix] || "";
    let tambon;
    if (tambonRaw && VILLAGES[tambonRaw].includes(villageNo)) tambon = tambonRaw;
    else if (codeTambon && VILLAGES[codeTambon].includes(villageNo)) tambon = codeTambon;
    else tambon = tambonRaw || codeTambon;
    if (tambon !== tambonRaw) warnings.tambonFromCode++;
    if (tambonRaw && codeTambon && tambon === tambonRaw && codeTambon !== tambonRaw) warnings.tambonMismatch++;
    if (tambon && !VILLAGES[tambon].includes(villageNo)) { warnings.unknownVillage++; unknownVillageCodes.push(memberCode); }
    const villageKey = tambon && villageNo ? TAMBON_CODE[tambon] + villageNo : String(villageNo || "");

    if (!firstName && !lastName) warnings.noName++;
    if (!meterNo) warnings.missingMeter++;

    const item = {
      memberCode,
      meterNo,
      firstName: firstName || "-",
      lastName,
      fullName: clean(`${firstName} ${lastName}`) || "-",
      houseNo,
      villageNo,
      tambon,
      villageKey,
      route: clean(row[idx.route]),
      userType: clean(row[idx.userType]) || "ทั่วไป",
      meterSize: clean(row[idx.meterSize]),
      tariffName: clean(row[idx.tariffName]) || "ทั่วไป",
      serviceFee: idx.serviceFee >= 0 ? toNum(row[idx.serviceFee]) : 0,
      meterFee: idx.meterFee >= 0 ? toNum(row[idx.meterFee]) : 0,
      status: clean(row[idx.status]) || "ปกติ"
    };

    // เลขมิเตอร์ล่าสุดรายแถว (ถ้าต้นทางส่งมา) — ผูกกับคนในแถวนั้นเอง ไม่สลับกันเมื่อเลขสมาชิกซ้ำ
    if (idx.prevReading >= 0 && clean(row[idx.prevReading]) !== "") {
      item.prevReading = toNum(row[idx.prevReading]);
      item.prevReadingPeriod = idx.prevReadingPeriod >= 0 ? clean(row[idx.prevReadingPeriod]) : "";
    }

    const sourceId = idx.sourceId >= 0 ? clean(row[idx.sourceId]) : "";

    // เลขสมาชิกซ้ำ: ถ้าเป็นคนละคน/คนละมาตร ห้ามตัดทิ้ง (เคยทำให้ผู้ใช้น้ำหายจากทุกหน้า) — คนแรกใช้เลขเดิม คนถัดไปต่อท้าย -2, -3
    // ตัดเฉพาะแถวที่ซ้ำกันจริง (ชื่อ + เลขมาตร + บ้านเลขที่ ตรงกัน)
    if (seen.has(memberCode)) {
      const rows = seen.get(memberCode);
      const same = rows.find(x => x.fullName === item.fullName && x.meterNo === item.meterNo && x.houseNo === item.houseNo);
      if (same) { warnings.identicalRow++; if (sourceId) sourceMap[sourceId] = same.memberCode; continue; }
      let n = rows.length + 1;
      while (rawCodes.has(`${memberCode}-${n}`)) n++;
      item.memberCode = `${memberCode}-${n}`;
      item.dupOf = memberCode;
      rows.push(item);
      warnings.duplicateMember++;
      duplicates.push(`${item.memberCode}: ${item.fullName} (เลขเดียวกับ ${rows[0].fullName})`);
    } else seen.set(memberCode, [item]);
    if (meterNo) meterSeen.set(meterNo, (meterSeen.get(meterNo) || 0) + 1);
    items.push(item);
    if (sourceId) sourceMap[sourceId] = item.memberCode;
  }

  warnings.duplicateMeter = [...meterSeen.values()].filter(n => n > 1).length;

  // สรุปตามหมู่บ้าน (ตำบล + หมู่) — ท่าคันโท ก่อน นาตาล · หมู่เรียงตามเลข
  const byVillage = new Map();
  for (const it of items) {
    const key = it.villageKey || "0";
    if (!byVillage.has(key)) byVillage.set(key, { villageKey: key, tambon: it.tambon, villageNo: it.villageNo || 0, count: 0, routes: new Set() });
    const v = byVillage.get(key);
    v.count++;
    if (it.route) v.routes.add(it.route);
  }
  const tambonOrder = t => (t === "ท่าคันโท" ? 0 : t === "นาตาล" ? 1 : 2);

  return {
    items,
    warnings,
    villages: [...byVillage.values()]
      .sort((x, y) => tambonOrder(x.tambon) - tambonOrder(y.tambon) || x.villageNo - y.villageNo)
      .map(v => ({ villageKey: v.villageKey, tambon: v.tambon, villageNo: v.villageNo, label: v.tambon ? "ม." + v.villageNo + " " + v.tambon : "ม." + v.villageNo, count: v.count, routes: [...v.routes] }))
  };
}

/* ------------------------------------------------------------------ *
 * เขียนไฟล์ผลลัพธ์
 * ------------------------------------------------------------------ */

function buildDataset({ items, villages, sourceFile, sheetName }) {
  return {
    source: { file: path.basename(sourceFile), sheet: sheetName || "sheet1", system: "PrapaGo (PSU-SDE)" },
    importedAt: new Date().toISOString(),
    total: items.length,
    stats: {
      villages: villages.length,
      active: items.filter(i => i.status === "ปกติ").length,
      byUserType: items.reduce((acc, i) => {
        acc[i.userType] = (acc[i.userType] || 0) + 1;
        return acc;
      }, {})
    },
    villages,
    items
  };
}

function toJs(dataset) {
  // จัดรูปแบบให้อ่านง่ายแบบ "1 ราย = 1 บรรทัด" (ไฟล์ใหญ่ ~2,700 ราย จึงไม่ indent เต็ม)
  const { items, ...meta } = dataset;
  const metaJs = JSON.stringify(meta, null, 1).replace(/\n\}$/, "");
  const itemLines = items.map(it => "    " + JSON.stringify(it)).join(",\n");
  return `/**
 * TKT Water Smart System - ข้อมูลผู้ใช้น้ำจริง (สร้างโดย tools/import-customers.mjs)
 * ต้นทาง: ${dataset.source.file}  |  นำเข้าเมื่อ: ${dataset.importedAt}  |  จำนวน: ${dataset.total} ราย
 *
 * ⚠️ ไฟล์นี้สร้างอัตโนมัติ ห้ามแก้ด้วยมือ — แก้ที่ไฟล์ Excel แล้วรัน tools/import-customers.mjs ใหม่
 * ⚠️ มีข้อมูลส่วนบุคคล (ชื่อ-ที่อยู่) — repo นี้ต้องเป็น private เท่านั้น
 */
window.TKTCustomers = ${metaJs},
  items: [
${itemLines}
  ]
};
`;
}

/* ------------------------------------------------------------------ *
 * main
 * ------------------------------------------------------------------ */

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const file = args.find(a => !a.startsWith("--"));
if (!file) {
  console.error("ใช้งาน: node tools/import-customers.mjs <ไฟล์.xlsx|.csv> [--dry] [--readings=<ไฟล์.json>]");
  process.exit(1);
}

const abs = path.isAbsolute(file) ? file : path.resolve(process.cwd(), file);
const ext = path.extname(abs).toLowerCase();

let rows;
let sheetName = "";
if (ext === ".xlsx") {
  const parsed = await readXlsx(abs);
  rows = parsed.rows;
  sheetName = path.basename(parsed.sheetName);
} else if (ext === ".csv" || ext === ".txt") {
  rows = parseCsv(await fs.readFile(abs, "utf8"));
} else {
  console.error(`ไม่รองรับไฟล์นามสกุล ${ext} (ใช้ .xlsx หรือ .csv)`);
  process.exit(1);
}

const norm = normalizeRows(rows);

// เลขมิเตอร์ล่าสุดของแต่ละราย (ไว้เป็น "เลขครั้งก่อน" ในแอปเจ้าหน้าที่ แก้ไม่ได้ในหน้าจดมิเตอร์): --readings=<ไฟล์.json> รูปแบบ { last: { "<เลขสมาชิก>": { value, period } } }
const readingsArg = args.find(a => a.startsWith("--readings="));
if (readingsArg) {
  const rd = JSON.parse(await fs.readFile(path.resolve(process.cwd(), readingsArg.slice("--readings=".length)), "utf8"));
  const lastBy = new Map(Object.entries(rd.last || {}).map(([k, v]) => [cleanCode(k), v]));
  let n = 0;
  for (const it of norm.items) {
    const r = it.dupOf ? null : lastBy.get(it.memberCode);   // รายที่เลขซ้ำ: เลขในตารางนี้เป็นของคนแรก ห้ามยกให้คนอื่น
    if (r && Number.isFinite(r.value)) { it.prevReading = r.value; it.prevReadingPeriod = r.period || ""; n++; }
  }
  console.log(`เลขมิเตอร์ล่าสุดที่ผูกกับผู้ใช้น้ำ: ${n} จาก ${norm.items.length} ราย (ที่เหลือไม่มีเลขครั้งก่อน → แอปจะให้บันทึกเลขตั้งต้น)`);
}
const dataset = buildDataset({ ...norm, sourceFile: abs, sheetName });

console.log(`อ่านไฟล์: ${path.basename(abs)}  (${rows.length} แถว)`);
console.log(`ผู้ใช้น้ำที่นำเข้า: ${dataset.total} ราย | หมู่: ${dataset.villages.length} | สถานะปกติ: ${dataset.stats.active}`);
console.log("แยกตามหมู่บ้าน (" + dataset.villages.length + "): " + dataset.villages.map(v => `${v.label}=${v.count}`).join("  "));
if (norm.warnings) {
  const w = norm.warnings;
  console.log(
    `ตรวจพบ: เลขสมาชิกซ้ำคนละราย ${w.duplicateMember} (เก็บไว้ ต่อท้ายรหัส) · แถวซ้ำเหมือนกันทุกช่อง ${w.identicalRow} (ตัดออก) ·เลขมาตรซ้ำระหว่างราย ${w.duplicateMeter} มาตร · ไม่มีเลขมาตร ${w.missingMeter} · ไม่มีชื่อ ${w.noName} · ข้ามแถวไม่มีรหัส ${w.skipped} · ตำบลเดาจากรหัสสมาชิก ${w.tambonFromCode} · ตำบลขัดกับรหัสสมาชิก ${w.tambonMismatch} (ยึดช่องตำบล) · ไม่อยู่ใน 13 หมู่บ้าน ${w.unknownVillage}${unknownVillageCodes.length ? " [" + unknownVillageCodes.slice(0, 20).join(", ") + "]" : ""}`
  );
}
if (duplicates.length) console.log("เลขสมาชิกซ้ำ — ควรแก้เลขใน PrapaGo:\n  " + duplicates.join("\n  "));
console.log("ตัวอย่าง 3 รายแรก:");
for (const it of dataset.items.slice(0, 3)) {
  console.log(`  ${it.memberCode} | ${it.fullName} | ${it.houseNo || "-"} ม.${it.villageNo} ${it.route} | มาตร ${it.meterNo} | ${it.userType} ${it.meterSize}`);
}

const mapArg = args.find(a => a.startsWith("--map="));
if (mapArg) await fs.writeFile(path.resolve(process.cwd(), mapArg.slice("--map=".length)), JSON.stringify(sourceMap), "utf8");

if (dry) {
  console.log("\n(--dry) ไม่ได้เขียนไฟล์");
} else {
  await fs.mkdir(path.dirname(OUT_JSON), { recursive: true });
  await fs.writeFile(OUT_JSON, JSON.stringify(dataset, null, 2) + "\n", "utf8");
  await fs.writeFile(OUT_JS, toJs(dataset), "utf8");
  const size = (await fs.stat(OUT_JS)).size;
  console.log(`\nเขียนแล้ว:\n  ${path.relative(ROOT, OUT_JSON)}\n  ${path.relative(ROOT, OUT_JS)} (${(size / 1024).toFixed(0)} KB)`);
}
