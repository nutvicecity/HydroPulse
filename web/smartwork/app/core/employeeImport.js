/**
 * อ่านรายชื่อพนักงานจากตาราง (แถวของ Excel) — หาแถวหัวตารางเอง
 * รองรับไฟล์เดิมของหน่วยงาน เช่น "รายชื่อพนักงาน_จับคู่UID.xlsx" (หัวตารางอยู่แถวที่ 4)
 * และเทมเพลตของแอป
 */
import { normalizeEmployee } from './model.js';
import { normalizeDateKey } from './dates.js';

export const TEMPLATE_HEADERS = ['รหัสบัตร (UID)', 'ชื่อ - นามสกุล', 'กอง/ฝ่าย', 'ตำแหน่ง', 'ประเภท', 'เวลาเข้างาน (ถ้าต่างจากปกติ)', 'วันเริ่มงาน'];

const COLUMN_RULES = [
    { key: 'uid', test: h => /(uid|รหัส|device|บัตร|เลขที่)/i.test(h) && !/เต็ม|15/.test(h) },
    { key: 'name', test: h => /(ชื่อ|name)/i.test(h) },
    { key: 'dept', test: h => /(กอง|ฝ่าย|สังกัด|แผนก|หน่วยงาน|dept|department)/i.test(h) },
    { key: 'position', test: h => /(ตำแหน่ง|position)/i.test(h) },
    { key: 'type', test: h => /(ประเภท|type)/i.test(h) },
    { key: 'startTime', test: h => /(เวลาเข้า|start ?time)/i.test(h) },
    { key: 'startDate', test: h => /(วันเริ่ม|วันบรรจุ|start ?date)/i.test(h) }
];

function mapColumns(headerCells) {
    const map = {};
    headerCells.forEach((cell, idx) => {
        const h = String(cell || '').trim();
        if (!h) return;
        for (const rule of COLUMN_RULES) {
            if (map[rule.key] === undefined && rule.test(h)) { map[rule.key] = idx; break; }
        }
    });
    return map;
}

/** Excel เก็บเวลาเป็นเศษของวัน (0.354 = 08:30) */
function cellTime(v) {
    if (typeof v === 'number' && v > 0 && v < 1) {
        const total = Math.round(v * 24 * 60);
        return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    }
    return String(v ?? '');
}

/** Excel เก็บวันที่เป็นเลขลำดับวัน (serial) */
function cellDate(v) {
    if (typeof v === 'number' && v > 20000) {
        const ms = Math.round((v - 25569) * 86400000);
        return new Date(ms).toISOString().slice(0, 10);
    }
    return normalizeDateKey(v) || '';
}

/**
 * @param {Array<Array<any>>} rows แถวของชีต (sheet_to_json header:1)
 * @returns {{ ok: boolean, error?: string, headerRow?: number, columns?: object, employees: object[], problems: {row:number, msg:string}[] }}
 */
export function parseEmployeeRows(rows) {
    const result = { ok: false, employees: [], problems: [] };
    let headerRow = -1;
    let columns = null;
    for (let i = 0; i < Math.min(rows.length, 20); i++) {
        const map = mapColumns(rows[i] || []);
        if (map.uid !== undefined && map.name !== undefined) { headerRow = i; columns = map; break; }
    }
    if (headerRow === -1) {
        result.error = 'ไม่พบหัวตารางที่มีคอลัมน์ "รหัส/UID" และ "ชื่อ" ใน 20 แถวแรก';
        return result;
    }
    const seen = new Set();
    for (let i = headerRow + 1; i < rows.length; i++) {
        const r = rows[i] || [];
        const get = k => (columns[k] === undefined ? '' : r[columns[k]]);
        const rawUid = get('uid');
        const rawName = String(get('name') ?? '').trim();
        if ((rawUid === '' || rawUid === null || rawUid === undefined) && !rawName) continue;   // แถวว่าง
        const emp = normalizeEmployee({
            uid: rawUid,
            name: rawName,
            dept: get('dept'),
            position: get('position'),
            type: get('type'),
            startTime: cellTime(get('startTime')),
            startDate: cellDate(get('startDate'))
        });
        const rowNo = i + 1;
        if (!emp.uid || emp.uid === '0') { result.problems.push({ row: rowNo, msg: `รหัสไม่ถูกต้อง (${rawUid || 'ว่าง'})` }); continue; }
        if (!emp.name) { result.problems.push({ row: rowNo, msg: `รหัส ${emp.uid} ไม่มีชื่อ` }); continue; }
        if (seen.has(emp.uid)) { result.problems.push({ row: rowNo, msg: `รหัส ${emp.uid} ซ้ำในไฟล์` }); continue; }
        seen.add(emp.uid);
        result.employees.push(emp);
    }
    result.ok = true;
    result.headerRow = headerRow + 1;
    result.columns = columns;
    return result;
}

/** อ่านไฟล์ employees.json ของแอปเดิม { "41": { name, dept } } หรือรายการ [{ uid, name }] */
export function parseEmployeeJson(data) {
    const list = Array.isArray(data) ? data
        : Array.isArray(data && data.employees) ? data.employees
            : Object.entries(data || {}).map(([uid, v]) => ({ uid, ...(v || {}) }));
    const employees = [];
    const problems = [];
    const seen = new Set();
    list.forEach((raw, i) => {
        const emp = normalizeEmployee({ ...raw, uid: raw.uid ?? raw.userId, dept: raw.dept === '-' ? '' : raw.dept });
        if (!emp.uid || emp.uid === '0' || !emp.name) { problems.push({ row: i + 1, msg: 'ข้อมูลไม่ครบ' }); return; }
        if (seen.has(emp.uid)) { problems.push({ row: i + 1, msg: `รหัส ${emp.uid} ซ้ำ` }); return; }
        seen.add(emp.uid);
        employees.push(emp);
    });
    return { ok: true, employees, problems };
}

/** วางแผนการนำเข้า: ใครเป็นคนใหม่ ใครมีอยู่แล้ว (และมีอะไรเปลี่ยน) */
export function planEmployeeImport(existing, incoming) {
    const byUid = new Map(existing.map(e => [e.uid, e]));
    const added = [];
    const updated = [];
    const same = [];
    for (const emp of incoming) {
        const cur = byUid.get(emp.uid);
        if (!cur) { added.push(emp); continue; }
        const changes = ['name', 'dept', 'position', 'type', 'startTime', 'startDate']
            .filter(k => emp[k] && emp[k] !== cur[k]);
        if (changes.length) updated.push({ emp, cur, changes });
        else same.push(emp);
    }
    return { added, updated, same };
}

/** นำแผนไปใช้กับรายชื่อ (ไม่ลบคนเดิม; อัปเดตเฉพาะช่องที่ไฟล์มีค่า) */
export function applyEmployeeImport(employees, plan, { updateExisting = true } = {}) {
    plan.added.forEach(e => employees.push({ ...e, createdAt: new Date().toISOString() }));
    if (updateExisting) {
        plan.updated.forEach(({ emp, cur, changes }) => {
            const target = employees.find(x => x.uid === cur.uid);
            changes.forEach(k => { target[k] = emp[k]; });
        });
    }
}
