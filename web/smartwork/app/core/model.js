/**
 * โครงสร้างฐานข้อมูลของแอป (เก็บเป็น JSON ไฟล์เดียว)
 *
 * db = {
 *   version, createdAt,
 *   settings:  { orgName, workStart, workEnd, graceMinutes, workDays: [1..5] },
 *   employees: [{ uid, name, dept, position, type, startTime, startDate, endDate, active, photo, note }],
 *   imports:   [{ id, name, sha256, importedAt, nameDate, dates, records, mismatch, scans: {date:{uid:[time]}} }],
 *   leaves:    [{ id, uid, type, from, to, note, createdAt }],
 *   holidays:  [{ date, name }],
 *   remarks:   { 'YYYY-MM-DD|uid': 'ข้อความ' }
 * }
 */
import { normalizeUid } from './csv.js';
import { isDateKey, normalizeTime } from './dates.js';

export const DB_VERSION = 1;

export const DEFAULT_SETTINGS = Object.freeze({
    orgName: 'เทศบาลตำบลท่าคันโท',
    orgAddress: 'อำเภอท่าคันโท จังหวัดกาฬสินธุ์',
    workStart: '08:30',
    workEnd: '16:30',
    graceMinutes: 0,
    workDays: [1, 2, 3, 4, 5]
});

export const EMPLOYEE_TYPES = [
    'ข้าราชการ',
    'ลูกจ้างประจำ',
    'พนักงานจ้างตามภารกิจ',
    'พนักงานจ้างทั่วไป'
];

/** ประเภทการลา — mark = สัญลักษณ์ในแบบฟอร์ม "ตารางลงเวลา" ของหน่วยงาน */
export const LEAVE_TYPES = [
    { key: 'sick', label: 'ลาป่วย', short: 'ป่วย', mark: 'ป' },
    { key: 'personal', label: 'ลากิจ', short: 'กิจ', mark: 'ก' },
    { key: 'vacation', label: 'ลาพักผ่อน', short: 'พักผ่อน', mark: 'พ' },
    { key: 'official', label: 'ไปราชการ', short: 'ราชการ', mark: 'ร' }
];
export const LEAVE_BY_KEY = Object.fromEntries(LEAVE_TYPES.map(t => [t.key, t]));

export function createEmptyDb() {
    return {
        version: DB_VERSION,
        createdAt: new Date().toISOString(),
        settings: { ...DEFAULT_SETTINGS, workDays: [...DEFAULT_SETTINGS.workDays] },
        employees: [],
        imports: [],
        leaves: [],
        holidays: [],
        remarks: {}
    };
}

/** เติมช่องที่ขาด/แก้ชนิดข้อมูลให้ถูก (ใช้ตอนโหลดไฟล์และตอนกู้คืนข้อมูลสำรอง) */
export function normalizeDb(raw) {
    const db = createEmptyDb();
    if (!raw || typeof raw !== 'object') return db;
    db.createdAt = raw.createdAt || db.createdAt;
    db.settings = { ...db.settings, ...(raw.settings || {}) };
    if (!Array.isArray(db.settings.workDays)) db.settings.workDays = [...DEFAULT_SETTINGS.workDays];
    db.settings.graceMinutes = Math.max(0, parseInt(db.settings.graceMinutes, 10) || 0);
    db.employees = (raw.employees || []).map(normalizeEmployee).filter(e => e.uid && e.name);
    db.imports = (raw.imports || []).filter(i => i && i.scans);
    db.leaves = (raw.leaves || []).filter(l => l && l.uid && isDateKey(l.from) && isDateKey(l.to) && LEAVE_BY_KEY[l.type]);
    db.holidays = (raw.holidays || []).filter(h => h && isDateKey(h.date));
    db.remarks = raw.remarks && typeof raw.remarks === 'object' ? raw.remarks : {};
    return db;
}

export function normalizeEmployee(e = {}) {
    const startTime = normalizeTime(e.startTime);
    return {
        uid: normalizeUid(e.uid),
        name: String(e.name || '').replace(/\s+/g, ' ').trim(),
        dept: String(e.dept || '').trim(),
        position: String(e.position || '').trim(),
        type: String(e.type || '').trim(),
        startTime: startTime ? startTime.slice(0, 5) : '',
        startDate: isDateKey(e.startDate) ? e.startDate : '',
        endDate: isDateKey(e.endDate) ? e.endDate : '',
        active: e.active !== false,
        photo: typeof e.photo === 'string' && e.photo.startsWith('data:image/') ? e.photo : '',
        note: String(e.note || '').trim(),
        createdAt: e.createdAt || new Date().toISOString()
    };
}

/** ตรวจข้อมูลพนักงานก่อนบันทึก — คืนรายการข้อความผิดพลาด (ว่าง = ผ่าน) */
export function validateEmployee(emp, employees, originalUid = null) {
    const errors = {};
    if (!emp.uid) errors.uid = 'กรุณาใส่รหัสบัตร (UID) เป็นตัวเลข';
    else if (emp.uid === '0') errors.uid = 'รหัส 0 ใช้ไม่ได้ (เป็นรหัสของรายการที่ไม่มีเจ้าของในเครื่องสแกน)';
    else if (employees.some(e => e.uid === emp.uid && e.uid !== originalUid)) errors.uid = `รหัส ${emp.uid} มีพนักงานใช้แล้ว`;
    if (!emp.name) errors.name = 'กรุณาใส่ชื่อ-นามสกุล';
    if (!emp.active && !emp.endDate) errors.endDate = 'กรุณาระบุวันที่พ้นสภาพ';
    if (emp.startDate && emp.endDate && emp.endDate < emp.startDate) errors.endDate = 'วันพ้นสภาพต้องไม่ก่อนวันเริ่มงาน';
    return errors;
}

/** รวมการสแกนจากทุกไฟล์ที่นำเข้า → { date: { uid: [times] } } */
export function buildScanIndex(imports) {
    const index = {};
    for (const imp of imports || []) {
        for (const [date, people] of Object.entries(imp.scans || {})) {
            const day = index[date] || (index[date] = {});
            for (const [uid, times] of Object.entries(people)) {
                const list = day[uid] || (day[uid] = []);
                for (const t of times) if (!list.includes(t)) list.push(t);
            }
        }
    }
    for (const day of Object.values(index)) for (const list of Object.values(day)) list.sort();
    return index;
}

/** ชื่อพนักงานที่พบในไฟล์สแกนแบบ Excel → { uid: ชื่อ } (ไฟล์ที่นำเข้าทีหลังมีผลก่อน) */
export function nameHints(imports) {
    const hints = {};
    [...(imports || [])].sort((a, b) => String(a.importedAt).localeCompare(String(b.importedAt)))
        .forEach(imp => Object.assign(hints, imp.names || {}));
    return hints;
}

/** รหัสที่สแกนแต่ไม่มีในรายชื่อพนักงาน (ไม่รวมรหัส 0) — มีชื่อแนะนำถ้าไฟล์ Excel ระบุไว้ */
export function unknownUids(scanIndex, employees, hints = {}) {
    const known = new Set(employees.map(e => e.uid));
    const found = {};
    for (const [date, people] of Object.entries(scanIndex)) {
        for (const [uid, times] of Object.entries(people)) {
            if (uid === '0' || known.has(uid)) continue;
            const f = found[uid] || (found[uid] = { uid, name: hints[uid] || '', scans: 0, days: 0, first: date, last: date });
            f.scans += times.length;
            f.days += 1;
            if (date < f.first) f.first = date;
            if (date > f.last) f.last = date;
        }
    }
    return Object.values(found).sort((a, b) => b.days - a.days || a.uid.localeCompare(b.uid, 'th', { numeric: true }));
}

/** เปลี่ยนรหัสพนักงาน → ย้ายการลาและหมายเหตุตามไปด้วย */
export function renameUid(db, oldUid, newUid) {
    if (!oldUid || oldUid === newUid) return;
    db.leaves.forEach(l => { if (l.uid === oldUid) l.uid = newUid; });
    for (const key of Object.keys(db.remarks)) {
        const [date, uid] = key.split('|');
        if (uid === oldUid) {
            db.remarks[`${date}|${newUid}`] = db.remarks[key];
            delete db.remarks[key];
        }
    }
}

/** วันเริ่มปีงบประมาณ (1 ต.ค.) ของวันที่ที่ระบุ — '2026-10-02' → '2026-10-01', '2026-09-30' → '2025-10-01' */
export function fiscalYearStart(dateKey) {
    const y = +String(dateKey).slice(0, 4);
    const m = +String(dateKey).slice(5, 7);
    return `${m >= 10 ? y : y - 1}-10-01`;
}

/**
 * ล้างข้อมูลการลงเวลา (พนักงานและการตั้งค่าไม่ถูกแตะ)
 * @param db ฐานข้อมูล (แก้ไขในที่)
 * @param o { before: 'YYYY-MM-DD' | '' (ว่าง = ล้างทั้งหมด), scans, leaves, remarks, holidays: boolean }
 * @returns จำนวนที่ล้าง { scanDays, files, records, leaves, remarks, holidays }
 */
export function clearRecords(db, o) {
    const cut = d => !o.before || d < o.before;            // วันที่นี้อยู่ในช่วงที่ต้องล้างไหม
    const out = { scanDays: 0, files: 0, records: 0, leaves: 0, remarks: 0, holidays: 0 };
    if (o.scans) {
        const days = new Set();
        db.imports = db.imports.filter(imp => {
            for (const date of Object.keys(imp.scans || {})) {
                if (!cut(date)) continue;
                days.add(date);
                for (const times of Object.values(imp.scans[date])) out.records += times.length;
                delete imp.scans[date];
            }
            imp.dates = Object.keys(imp.scans || {}).sort();
            imp.records = Object.values(imp.scans || {}).reduce((n, day) => n + Object.values(day).reduce((a, t) => a + t.length, 0), 0);
            if (imp.dates.length) return true;
            out.files++;
            return false;
        });
        out.scanDays = days.size;
    }
    if (o.leaves) {
        // ลาที่คร่อมวันตัด (เริ่มก่อน จบหลัง) ยังเก็บไว้ เพราะส่วนหลังยังใช้ในปีใหม่
        const keep = db.leaves.filter(l => !cut(l.to));
        out.leaves = db.leaves.length - keep.length;
        db.leaves = keep;
    }
    if (o.remarks) {
        for (const key of Object.keys(db.remarks)) {
            if (cut(key.split('|')[0])) { delete db.remarks[key]; out.remarks++; }
        }
    }
    if (o.holidays) {
        const keep = db.holidays.filter(h => !cut(h.date));
        out.holidays = db.holidays.length - keep.length;
        db.holidays = keep;
    }
    return out;
}

export function newId(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function sortByUid(a, b) {
    return String(a.uid).localeCompare(String(b.uid), 'th', { numeric: true });
}

/** วันหยุดราชการที่วันที่ตายตัวทุกปี (วันหยุดทางจันทรคติให้ผู้ใช้เพิ่มเองตามประกาศแต่ละปี) */
export function fixedPublicHolidays(year) {
    const list = [
        ['01-01', 'วันขึ้นปีใหม่'],
        ['04-06', 'วันจักรี'],
        ['04-13', 'วันสงกรานต์'],
        ['04-14', 'วันสงกรานต์'],
        ['04-15', 'วันสงกรานต์'],
        ['05-01', 'วันแรงงานแห่งชาติ'],
        ['05-04', 'วันฉัตรมงคล'],
        ['06-03', 'วันเฉลิมพระชนมพรรษาสมเด็จพระนางเจ้าฯ พระบรมราชินี'],
        ['07-28', 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว'],
        ['08-12', 'วันแม่แห่งชาติ'],
        ['10-13', 'วันนวมินทรมหาราช'],
        ['10-23', 'วันปิยมหาราช'],
        ['12-05', 'วันพ่อแห่งชาติ'],
        ['12-10', 'วันรัฐธรรมนูญ'],
        ['12-31', 'วันสิ้นปี']
    ];
    return list.map(([md, name]) => ({ date: `${year}-${md}`, name }));
}
