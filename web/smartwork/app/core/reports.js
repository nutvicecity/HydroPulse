/**
 * แบบจำลองข้อมูลของรายงาน (ไม่ขึ้นกับ Excel/PDF) — ตัวสร้างไฟล์จะนำไปจัดหน้าอีกที
 */
import { STATUS, statusText, attendanceRate } from './attendance.js';
import { LEAVE_BY_KEY, LEAVE_TYPES } from './model.js';
import { eachDay, monthKey, monthRange, daysInMonth, formatMonth, shortTime, minutesToLabel } from './dates.js';

/* ---------- แบบฟอร์มเดิม "ตารางลงเวลา" ---------- */

export const LEGACY_MARK = { ontime: '✓', late: 'ส', absent: 'ข' };

/** คอลัมน์สรุปท้ายตาราง ตามแบบฟอร์มของหน่วยงาน (ลำดับต้องตรงแบบฟอร์ม) */
export const LEGACY_SUMMARY = [
    { key: 'sick', label: 'ป่วย', mark: 'ป' },
    { key: 'personal', label: 'กิจ', mark: 'ก' },
    { key: 'vacation', label: 'พักผ่อน', mark: 'พ' },
    { key: 'late', label: 'สาย', mark: 'ส' },
    { key: 'absent', label: 'ขาดฯ', mark: 'ข' },
    { key: 'official', label: 'ราชการ', mark: 'ร' }
];

export function legacyMark(rec) {
    if (rec.status === STATUS.LEAVE) return (LEAVE_BY_KEY[rec.leaveType] || {}).mark || '';
    return LEGACY_MARK[rec.status] || '';
}

/** แยกช่วงวันที่เป็นรายเดือน → [{ monthKey, from, to }] */
export function splitMonths(from, to) {
    const out = [];
    let m = monthKey(from);
    while (m <= monthKey(to)) {
        const r = monthRange(m);
        out.push({ monthKey: m, from: r.from < from ? from : r.from, to: r.to > to ? to : r.to });
        const [y, mo] = m.split('-').map(Number);
        m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
    }
    return out;
}

/** 1 ชีตต่อ 1 เดือน: แถว = พนักงาน, คอลัมน์ = วันที่ 1..31 + สรุป */
export function buildLegacySheets(engine, from, to) {
    return splitMonths(from, to).map(({ monthKey: mk, from: f, to: t }) => {
        const days = daysInMonth(mk);
        const rows = engine.people(f, t).map(p => {
            const marks = {};
            const counts = Object.fromEntries(LEGACY_SUMMARY.map(s => [s.key, 0]));
            p.records.forEach(r => {
                const mark = legacyMark(r);
                if (!mark) return;
                marks[+r.date.slice(8, 10)] = mark;
                const col = LEGACY_SUMMARY.find(s => s.mark === mark);
                if (col) counts[col.key] += 1;
            });
            return { uid: p.emp.uid, name: p.emp.name, marks, counts };
        });
        return {
            monthKey: mk,
            title: `ประจำเดือน ${formatMonth(mk)}`,
            monthLabel: formatMonth(mk),
            daysInMonth: days,
            from: f,
            to: t,
            rows
        };
    });
}

/* ---------- รายงานแบบใหม่ ---------- */

/** รายงานประจำวัน: ทุกคน + สรุป */
export function buildDailyReport(engine, date) {
    const records = engine.day(date);
    const counts = { ontime: 0, late: 0, absent: 0, leave: 0, holiday: 0, nodata: 0 };
    records.forEach(r => { if (counts[r.status] !== undefined) counts[r.status] += 1; });
    return {
        date,
        holiday: engine.holidayName(date),
        hasData: engine.dataDateSet.has(date),
        counts,
        total: records.length,
        rows: records.map((r, i) => ({
            no: i + 1,
            uid: r.uid,
            name: r.name,
            dept: r.dept || '',
            time: r.time ? shortTime(r.time) : '',
            status: r.status,
            statusText: statusText(r),
            lateMin: r.lateMin,
            remark: r.remark
        }))
    };
}

/** สรุปรายเดือน/ช่วงวันที่: 1 แถวต่อคน + ตารางสัญลักษณ์รายวัน */
export function buildSummaryReport(engine, from, to) {
    const dates = eachDay(from, to);
    const people = engine.people(from, to).map(p => ({
        uid: p.emp.uid,
        name: p.emp.name,
        dept: p.emp.dept || '',
        type: p.emp.type || '',
        counts: p.counts,
        rate: attendanceRate(p.counts),
        avgArrival: p.avgArrival !== null ? minutesToLabel(p.avgArrival) : '',
        lateMinutes: p.counts.lateMinutes,
        days: Object.fromEntries(p.records.map(r => [r.date, r.status === STATUS.LEAVE ? r.leaveType : r.status]))
    }));
    const totals = people.reduce((acc, p) => {
        for (const k of ['total', 'ontime', 'late', 'absent', 'leave', 'lateMinutes']) acc[k] += p.counts[k];
        return acc;
    }, { total: 0, ontime: 0, late: 0, absent: 0, leave: 0, lateMinutes: 0 });
    return {
        from,
        to,
        dates,
        workDates: dates.filter(d => engine.dataDateSet.has(d) && !engine.holidayName(d)),
        holidays: dates.filter(d => engine.holidayName(d)).map(d => ({ date: d, name: engine.holidayName(d) })),
        people,
        totals
    };
}

/** รายงานรายบุคคล */
export function buildPersonReport(engine, emp, from, to) {
    const p = engine.person(emp, from, to);
    const leaveCounts = LEAVE_TYPES.map(t => ({ ...t, count: p.counts[t.key] }));
    return {
        emp,
        from,
        to,
        counts: p.counts,
        rate: attendanceRate(p.counts),
        avgArrival: p.avgArrival !== null ? minutesToLabel(p.avgArrival) : '',
        earliest: p.earliest !== null ? minutesToLabel(p.earliest) : '',
        leaveCounts,
        rows: p.records
            .filter(r => r.status !== STATUS.OFF && r.status !== STATUS.NODATA)
            .map(r => ({
                date: r.date,
                time: r.time ? shortTime(r.time) : '',
                lastTime: r.lastTime ? shortTime(r.lastTime) : '',
                status: r.status,
                statusText: statusText(r),
                remark: r.remark
            }))
    };
}
