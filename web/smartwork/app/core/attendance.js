/**
 * เครื่องคำนวณสถานะการลงเวลา
 *
 * ลำดับการตัดสินสถานะของพนักงาน 1 คนใน 1 วัน:
 *   1) ยังไม่เริ่มงาน / พ้นสภาพแล้ว         → off      (ไม่นับ)
 *   2) มีบันทึกการลาคร่อมวันนั้น             → leave    (ลาป่วย/กิจ/พักผ่อน/ไปราชการ)
 *   3) วันหยุด (ปฏิทิน หรือ ไม่ใช่วันทำงาน)  → holiday  (ไม่นับ)
 *   4) มีเวลาสแกน: ≤ เวลาเข้างาน + ผ่อนผัน  → ontime   ไม่งั้น → late
 *   5) ไม่มีสแกน แต่วันนั้นมีไฟล์ Log        → absent
 *   6) ไม่มีไฟล์ Log ของวันนั้นเลย           → nodata   (ไม่นับ — ยังไม่มีข้อมูล)
 */
import { buildScanIndex, LEAVE_BY_KEY, sortByUid } from './model.js';
import { eachDay, timeToMinutes, weekday, shortTime } from './dates.js';

export const STATUS = Object.freeze({
    ONTIME: 'ontime',
    LATE: 'late',
    ABSENT: 'absent',
    LEAVE: 'leave',
    HOLIDAY: 'holiday',
    NODATA: 'nodata',
    OFF: 'off'
});

export const STATUS_LABEL = {
    ontime: 'ตรงเวลา',
    late: 'สาย',
    absent: 'ขาด',
    leave: 'ลา',
    holiday: 'วันหยุด',
    nodata: 'ไม่มีข้อมูล',
    off: '—'
};

/** สถานะที่นับเป็น "วันทำงาน" ในสถิติ */
export const COUNTED = new Set([STATUS.ONTIME, STATUS.LATE, STATUS.ABSENT, STATUS.LEAVE]);

export function emptyCounts() {
    return { ontime: 0, late: 0, absent: 0, leave: 0, sick: 0, personal: 0, vacation: 0, official: 0, total: 0, lateMinutes: 0 };
}

export function addToCounts(counts, rec) {
    if (!COUNTED.has(rec.status)) return counts;
    counts.total += 1;
    counts[rec.status] += 1;
    if (rec.status === STATUS.LEAVE && rec.leaveType) counts[rec.leaveType] += 1;
    if (rec.status === STATUS.LATE) counts.lateMinutes += rec.lateMin;
    return counts;
}

/** % มาทำงาน (ตรงเวลา+สาย) จากวันที่ต้องมา (ไม่รวมวันลา) */
export function attendanceRate(c) {
    const base = c.ontime + c.late + c.absent;
    return base ? Math.round(((c.ontime + c.late) / base) * 100) : null;
}

export function onTimeRate(c) {
    const base = c.ontime + c.late + c.absent;
    return base ? Math.round((c.ontime / base) * 100) : null;
}

export function createEngine(db) {
    const settings = db.settings;
    const scans = buildScanIndex(db.imports);
    const dataDates = Object.keys(scans).filter(d => Object.keys(scans[d]).length).sort();
    const dataDateSet = new Set(dataDates);
    const holidays = new Map(db.holidays.map(h => [h.date, h.name || 'วันหยุด']));
    const workDays = new Set(settings.workDays);
    const remarks = db.remarks;
    const leavesByUid = new Map();
    for (const l of db.leaves) {
        if (!leavesByUid.has(l.uid)) leavesByUid.set(l.uid, []);
        leavesByUid.get(l.uid).push(l);
    }
    const employees = [...db.employees].sort(sortByUid);
    const byUid = new Map(employees.map(e => [e.uid, e]));

    function holidayName(date) {
        if (holidays.has(date)) return holidays.get(date);
        if (!workDays.has(weekday(date))) return weekday(date) === 0 ? 'วันอาทิตย์' : weekday(date) === 6 ? 'วันเสาร์' : 'วันหยุดประจำสัปดาห์';
        return '';
    }

    function leaveOn(uid, date) {
        const list = leavesByUid.get(uid);
        if (!list) return null;
        return list.find(l => l.from <= date && date <= l.to) || null;
    }

    function cutoffFor(emp) {
        return emp.startTime || settings.workStart;
    }

    function employedOn(emp, date) {
        if (emp.startDate && date < emp.startDate) return false;
        if (emp.endDate && date > emp.endDate) return false;
        if (!emp.active && !emp.endDate) return false;
        return true;
    }

    /** สถานะของพนักงาน 1 คน ใน 1 วัน */
    function evaluate(emp, date) {
        const times = (scans[date] && scans[date][emp.uid]) || [];
        const time = times[0] || '';
        const cutoff = cutoffFor(emp);
        const rec = {
            date,
            uid: emp.uid,
            name: emp.name,
            dept: emp.dept,
            status: STATUS.NODATA,
            time,
            lastTime: times.length > 1 ? times[times.length - 1] : '',
            scanCount: times.length,
            cutoff,
            lateMin: 0,
            leaveType: '',
            leaveId: '',
            holiday: '',
            remark: remarks[`${date}|${emp.uid}`] || ''
        };

        if (!employedOn(emp, date)) { rec.status = STATUS.OFF; return rec; }

        const leave = leaveOn(emp.uid, date);
        const hol = holidayName(date);
        if (leave && !hol) {
            rec.status = STATUS.LEAVE;
            rec.leaveType = leave.type;
            rec.leaveId = leave.id;
            return rec;
        }
        if (hol) { rec.status = STATUS.HOLIDAY; rec.holiday = hol; return rec; }

        if (time) {
            const arrive = timeToMinutes(time);
            const limit = timeToMinutes(cutoff) + (settings.graceMinutes || 0);
            // นับเป็นนาทีเต็ม: 08:30:59 ยังถือว่า 08:30
            const late = Math.floor(arrive) - limit;
            if (late > 0) { rec.status = STATUS.LATE; rec.lateMin = Math.round(arrive - timeToMinutes(cutoff)); }
            else rec.status = STATUS.ONTIME;
            return rec;
        }
        rec.status = dataDateSet.has(date) ? STATUS.ABSENT : STATUS.NODATA;
        return rec;
    }

    /** ทุกคนในวันเดียว (เฉพาะคนที่ยังอยู่ในวันนั้น) */
    function day(date) {
        return employees.map(e => evaluate(e, date)).filter(r => r.status !== STATUS.OFF);
    }

    function dayCounts(date) {
        const c = emptyCounts();
        day(date).forEach(r => addToCounts(c, r));
        return c;
    }

    /** สรุปต่อวันในช่วงวันที่ (เฉพาะวันที่มีข้อมูล หรือมีการลา) */
    function trend(dates) {
        return dates.map(date => ({ date, counts: dayCounts(date), holiday: holidayName(date) }));
    }

    /** สรุปรายคนในช่วง [from, to] */
    function person(emp, from, to) {
        const records = eachDay(from, to).map(d => evaluate(emp, d));
        const counts = emptyCounts();
        records.forEach(r => addToCounts(counts, r));
        const arrivals = records.filter(r => r.time && (r.status === STATUS.ONTIME || r.status === STATUS.LATE))
            .map(r => timeToMinutes(r.time));
        return {
            emp,
            records,
            counts,
            avgArrival: arrivals.length ? arrivals.reduce((a, b) => a + b, 0) / arrivals.length : null,
            earliest: arrivals.length ? Math.min(...arrivals) : null,
            presentDays: arrivals.length
        };
    }

    /** สรุปทุกคนในช่วง — ใช้ทำอันดับ/รายงานรายเดือน */
    function people(from, to, list = employees) {
        return list
            .map(e => person(e, from, to))
            .filter(p => p.records.some(r => r.status !== STATUS.OFF));
    }

    /** อันดับในช่วงวันที่: มาเช้า (เวลาเฉลี่ย), สายบ่อย, ขาดบ่อย */
    function leaderboards(from, to, limit = 10) {
        const all = people(from, to);
        const early = all.filter(p => p.avgArrival !== null)
            .sort((a, b) => a.avgArrival - b.avgArrival)
            .slice(0, limit);
        const late = all.filter(p => p.counts.late > 0)
            .sort((a, b) => b.counts.late - a.counts.late || b.counts.lateMinutes - a.counts.lateMinutes)
            .slice(0, limit);
        const absent = all.filter(p => p.counts.absent > 0)
            .sort((a, b) => b.counts.absent - a.counts.absent)
            .slice(0, limit);
        return { early, late, absent };
    }

    function latestDataDate() {
        return dataDates[dataDates.length - 1] || '';
    }

    return {
        settings,
        scans,
        dataDates,
        dataDateSet,
        employees,
        byUid,
        holidayName,
        leaveOn,
        cutoffFor,
        evaluate,
        day,
        dayCounts,
        trend,
        person,
        people,
        leaderboards,
        latestDataDate
    };
}

/** ข้อความสถานะแบบอ่านง่าย เช่น 'สาย 12 นาที' / 'ลาป่วย' */
export function statusText(rec) {
    if (rec.status === STATUS.LEAVE) return (LEAVE_BY_KEY[rec.leaveType] || {}).label || 'ลา';
    if (rec.status === STATUS.LATE) return `สาย ${rec.lateMin} นาที`;
    if (rec.status === STATUS.HOLIDAY) return rec.holiday || 'วันหยุด';
    return STATUS_LABEL[rec.status] || rec.status;
}

export function timeText(rec) {
    return rec.time ? shortTime(rec.time) : '';
}
