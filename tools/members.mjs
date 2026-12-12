/**
 * TKT Water Smart System - เพิ่ม / แก้ไข / ยกเลิกผู้ใช้น้ำ
 *
 *   ทะเบียนที่ใช้จริง = ทะเบียนนำเข้า (web/js/customers.js) + การเปลี่ยนแปลงใน data/member-changes.json
 *   ซิงก์ PrapaGo รอบใหม่เขียนทับเฉพาะไฟล์นำเข้า การเพิ่ม/แก้/ยกเลิกในระบบนี้จึงไม่หาย
 *
 *   ไม่มีการลบถาวร: "ยกเลิก" = ไม่ขึ้นในรายการจดมิเตอร์ แต่ประวัติ ใบเสร็จ และยอดค้างยังอยู่ (คืนสถานะได้)
 *   เลขสมาชิกรายใหม่ = รหัสหมู่บ้าน + เลขรันเริ่ม 9001 (เช่น TM5-9001) เว้นช่วงไว้ไม่ให้ชนกับเลขที่ PrapaGo ออก
 *   ทุกการเปลี่ยนแปลงเก็บใน log (ใคร เมื่อไร ค่าเดิม → ค่าใหม่) และบันทึกกิจกรรมของเซิร์ฟเวอร์
 */
import fs from "node:fs/promises";
import path from "node:path";

const TAMBON_CODE = { "ท่าคันโท": "TM", "นาตาล": "NM" };
const VILLAGES = { "ท่าคันโท": [1, 2, 3, 4, 5, 6, 7, 8, 9], "นาตาล": [1, 2, 3, 12] };
const TEXT = { firstName: 80, lastName: 80, houseNo: 30, route: 60, meterNo: 30, userType: 40, meterSize: 20 };
const LABEL = { firstName: "ชื่อ", lastName: "นามสกุล", houseNo: "บ้านเลขที่", tambon: "ตำบล", villageNo: "หมู่", route: "เส้นทาง", meterNo: "เลขมาตร", userType: "ประเภท", meterSize: "ขนาดมิเตอร์", meterFee: "ค่ารักษามาตร" };
const NEW_FROM = 9000;

const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const meterCode = v => clean(v, TEXT.meterNo).toUpperCase().replace(/\s+/g, "");
const fail = (error, status = 400) => ({ status, error });

/** ตรวจ/ทำความสะอาดเฉพาะฟิลด์ที่ส่งมา → { fields } หรือ { error } */
function readFields(input) {
  const out = {};
  for (const [k, max] of Object.entries(TEXT)) if (input[k] !== undefined) out[k] = k === "meterNo" ? meterCode(input[k]) : clean(input[k], max);
  if (input.tambon !== undefined) {
    if (!VILLAGES[input.tambon]) return { error: "เลือกตำบล" };
    out.tambon = input.tambon;
  }
  if (input.villageNo !== undefined) out.villageNo = Number(input.villageNo);
  if (input.meterFee !== undefined) {
    const n = Number(input.meterFee);
    if (!(n >= 0 && n <= 1000)) return { error: "ค่ารักษามาตรไม่ถูกต้อง" };
    out.meterFee = n;
  }
  return { fields: out };
}
const reading = v => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n < 1e7 ? n : null; };

export function createMembers({ dataDir, writeJson, base, items, byCode, audit }) {
  const file = path.join(dataDir, "member-changes.json");
  let baseByCode = new Map((base.items || []).map(c => [c.memberCode, c]));
  let db = { added: {}, edits: {}, cancelled: {}, log: [] };
  let chain = Promise.resolve();

  const compose = c => {
    const m = { ...c };
    m.fullName = clean(`${m.firstName === "-" ? "" : m.firstName || ""} ${m.lastName || ""}`, 170) || c.fullName || "-";
    if (m.tambon && m.villageNo) m.villageKey = TAMBON_CODE[m.tambon] + m.villageNo;
    return m;
  };
  function build(code) {
    const src = db.added[code] || baseByCode.get(code);
    if (!src) return null;
    const edit = db.edits[code];
    const m = edit ? compose({ ...src, ...edit }) : { ...src };
    const off = db.cancelled[code];
    if (off) Object.assign(m, { status: "ยกเลิก", cancelled: true, cancelledAt: off.at });
    return m;
  }
  // อัปเดตทะเบียนในหน่วยความจำ (อาร์เรย์และ Map เดิม เพื่อให้ส่วนอื่นของเซิร์ฟเวอร์เห็นทันที)
  function rebuild() {
    const codes = [...baseByCode.keys(), ...Object.keys(db.added).filter(c => !baseByCode.has(c))];
    items.length = 0;
    byCode.clear();
    for (const code of codes) { const m = build(code); items.push(m); byCode.set(code, m); }
  }

  async function load() {
    try {
      const d = JSON.parse(await fs.readFile(file, "utf8"));
      db = { ...db, ...(d.data || {}) };
    } catch (e) {
      if (e.code !== "ENOENT") throw e;   // ไฟล์เสียต้องหยุด ไม่ใช่เริ่มใหม่ทับของเดิม
    }
    rebuild();
  }

  // เปลี่ยนทะเบียนนำเข้าทั้งชุด (อัปโหลดจากหน้าตั้งค่า) การเพิ่ม/แก้/ยกเลิกยังทับอยู่ด้านบนเหมือนเดิม
  function setBase(next) {
    base = next;
    baseByCode = new Map(next.items.map(c => [c.memberCode, c]));
    rebuild();
  }

  const nextNumber = () => items.reduce((max, c) => {
    const n = Number((/^[A-Z]+\d*-(\d+)$/.exec(c.memberCode) || [])[1]);
    return n > max ? n : max;
  }, NEW_FROM) + 1;
  const meterOwner = (meterNo, except) => items.find(c => !c.cancelled && c.memberCode !== except && c.meterNo === meterNo);

  async function commit(op, code, changes, user, req, extra = {}) {
    db.log.push({ at: new Date().toISOString(), by: user.username, byName: user.displayName, op, memberCode: code, changes, ...extra });
    await writeJson(file, { data: db });
    rebuild();
    await audit("member_" + op, req, { memberCode: code, fields: Object.keys(changes || {}) }, user);
    return { status: 200, member: byCode.get(code) };
  }

  async function add(body, user, req) {
    const r = readFields(body.fields || {});
    if (r.error) return fail(r.error);
    const f = r.fields;
    if (!f.firstName) return fail("กรอกชื่อ");
    if (!VILLAGES[f.tambon] || !VILLAGES[f.tambon].includes(f.villageNo)) return fail("เลือกหมู่บ้าน");
    const owner = f.meterNo && meterOwner(f.meterNo);
    if (owner) return fail(`เลขมาตรนี้ใช้อยู่แล้ว (${owner.memberCode} ${owner.fullName})`, 409);
    let start = null;
    const raw = (body.fields || {}).prevReading;
    if (raw !== undefined && raw !== "" && raw !== null) { start = reading(raw); if (start === null) return fail("เลขมิเตอร์ตั้งต้นต้องเป็นจำนวนเต็ม"); }
    const code = `${TAMBON_CODE[f.tambon]}${f.villageNo}-${nextNumber()}`;
    db.added[code] = compose({
      memberCode: code, meterNo: "", firstName: "", lastName: "", houseNo: "", villageNo: 0, tambon: "", route: `หมู่ ${f.villageNo}`,
      userType: "ทั่วไป", meterSize: "1/2", tariffName: "ทั่วไป", serviceFee: 0, meterFee: 5, status: "ปกติ",
      ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== "")),
      ...(start === null ? {} : { prevReading: start, prevReadingPeriod: "เลขตั้งต้น" }),
      addedAt: new Date().toISOString()
    });
    return commit("add", code, Object.fromEntries(Object.entries(f).map(([k, v]) => [LABEL[k] || k, ["", v]])), user, req);
  }

  async function edit(code, body, user, req) {
    const cur = byCode.get(code);
    const r = readFields(body.fields || {});
    if (r.error) return fail(r.error);
    const changed = Object.entries(r.fields).filter(([k, v]) => String(cur[k] ?? "") !== String(v));
    if (!changed.length) return fail("ไม่มีอะไรเปลี่ยน");
    const next = { ...cur, ...Object.fromEntries(changed) };
    if (changed.some(([k]) => k === "firstName") && !next.firstName) return fail("กรอกชื่อ");
    if (changed.some(([k]) => k === "tambon" || k === "villageNo") && !(VILLAGES[next.tambon] || []).includes(Number(next.villageNo))) return fail("หมู่นี้ไม่มีในตำบลที่เลือก");
    if (changed.some(([k]) => k === "meterNo") && next.meterNo) {
      const owner = meterOwner(next.meterNo, code);
      if (owner) return fail(`เลขมาตรนี้ใช้อยู่แล้ว (${owner.memberCode} ${owner.fullName})`, 409);
    }
    db.edits[code] = { ...(db.edits[code] || {}), ...Object.fromEntries(changed) };
    return commit("edit", code, Object.fromEntries(changed.map(([k, v]) => [LABEL[k] || k, [cur[k] ?? "", v]])), user, req);
  }

  // เปลี่ยนมิเตอร์: เลขครั้งก่อนของรอบถัดไปเริ่มจากเลขตั้งต้นของมาตรใหม่ (js/readings.js prevFor)
  async function changeMeter(code, body, user, req) {
    const cur = byCode.get(code);
    const meterNo = meterCode(body.meterNo), start = reading(body.start);
    if (!meterNo) return fail("กรอกเลขมาตรใหม่");
    if (start === null || body.start === "") return fail("กรอกเลขบนหน้าปัดมาตรใหม่");
    const owner = meterOwner(meterNo, code);
    if (owner) return fail(`เลขมาตรนี้ใช้อยู่แล้ว (${owner.memberCode} ${owner.fullName})`, 409);
    db.edits[code] = { ...(db.edits[code] || {}), meterNo, meterStart: start, prevReading: start, prevReadingPeriod: "เปลี่ยนมิเตอร์", meterChangedAt: new Date().toISOString() };
    return commit("meter", code, { "เลขมาตร": [cur.meterNo || "", meterNo], "เลขตั้งต้น": ["", start] }, user, req, { note: clean(body.note, 200) });
  }

  async function cancel(code, body, user, req) {
    if (byCode.get(code).cancelled) return fail("ยกเลิกไปแล้ว");
    const reason = clean(body.reason, 200);
    if (reason.length < 3) return fail("ระบุเหตุผลที่ยกเลิก");
    db.cancelled[code] = { at: new Date().toISOString(), by: user.username, reason };
    return commit("cancel", code, {}, user, req, { note: reason });
  }

  async function restore(code, body, user, req) {
    if (!byCode.get(code).cancelled) return fail("รายนี้ใช้งานอยู่แล้ว");
    delete db.cancelled[code];
    return commit("restore", code, {}, user, req);
  }

  const OPS = { edit, meter: changeMeter, cancel, restore };
  function apply(body, user, req) {   // ต่อคิวทีละคำสั่ง กันออกเลขซ้ำ/เขียนทับกัน
    const run = async () => {
      if (body.op === "add") return add(body, user, req);
      const code = String(body.memberCode || "");
      if (!OPS[body.op]) return fail("คำสั่งไม่ถูกต้อง");
      if (!byCode.has(code)) return fail("ไม่พบผู้ใช้น้ำ", 404);
      return OPS[body.op](code, body, user, req);
    };
    return (chain = chain.catch(() => {}).then(run));
  }

  const history = code => db.log.filter(x => x.memberCode === code).slice(-30).reverse();

  // เนื้อหาของ /js/customers.js ที่เสิร์ฟให้หน้าเว็บ (รวมรายที่ยกเลิก ติดธง cancelled — หน้าจดมิเตอร์เป็นคนกรองออก)
  function script() {
    const { items: _, ...meta } = base;
    return `window.TKTCustomers = ${JSON.stringify({ ...meta, total: items.filter(c => !c.cancelled).length, items })};\n`;
  }

  return { load, apply, history, script, setBase };
}
