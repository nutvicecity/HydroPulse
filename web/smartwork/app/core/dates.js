/**
 * ตัวช่วยเรื่องวันที่/เวลา — ใช้รูปแบบ 'YYYY-MM-DD' (dateKey) และ 'HH:MM:SS' ทั้งระบบ
 * ไม่ขึ้นกับเขตเวลา (คำนวณด้วย UTC ภายใน เพื่อไม่ให้วันเลื่อนตอนเปลี่ยนเวลา)
 */

export const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export const THAI_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
export const THAI_DAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

export const pad2 = n => String(n).padStart(2, '0');

export function isDateKey(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

function parts(dateKey) {
    const [y, m, d] = String(dateKey).split('-').map(Number);
    return { y, m, d };
}

function toUtc(dateKey) {
    const { y, m, d } = parts(dateKey);
    return Date.UTC(y, m - 1, d);
}

function fromUtc(ms) {
    const dt = new Date(ms);
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function todayKey(now = new Date()) {
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function addDays(dateKey, n) {
    return fromUtc(toUtc(dateKey) + n * 86400000);
}

export function diffDays(a, b) {
    return Math.round((toUtc(b) - toUtc(a)) / 86400000);
}

/** 0 = อาทิตย์ … 6 = เสาร์ */
export function weekday(dateKey) {
    return new Date(toUtc(dateKey)).getUTCDay();
}

/** ทุกวันในช่วง [from, to] (รวมปลายทั้งสองด้าน) */
export function eachDay(from, to) {
    const out = [];
    if (!isDateKey(from) || !isDateKey(to) || from > to) return out;
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
    return out;
}

export function monthKey(dateKey) {
    return String(dateKey).slice(0, 7);
}

export function daysInMonth(mKey) {
    const [y, m] = String(mKey).split('-').map(Number);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthRange(mKey) {
    return { from: `${mKey}-01`, to: `${mKey}-${pad2(daysInMonth(mKey))}` };
}

export function addMonths(mKey, n) {
    const [y, m] = String(mKey).split('-').map(Number);
    const total = y * 12 + (m - 1) + n;
    return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
}

/** '2026-09-17' → '17 ก.ย. 2569' */
export function formatDate(dateKey, opts = {}) {
    if (!isDateKey(dateKey)) return '';
    const { y, m, d } = parts(dateKey);
    const month = opts.long ? THAI_MONTHS[m - 1] : THAI_MONTHS_SHORT[m - 1];
    const day = opts.weekday ? `${(opts.long ? THAI_DAYS : THAI_DAYS_SHORT)[weekday(dateKey)]} ` : '';
    return `${day}${d} ${month} ${y + 543}`;
}

/** '2026-09' → 'กันยายน 2569' */
export function formatMonth(mKey, short = false) {
    const [y, m] = String(mKey).split('-').map(Number);
    if (!y || !m) return '';
    return `${(short ? THAI_MONTHS_SHORT : THAI_MONTHS)[m - 1]} ${y + 543}`;
}

/** ช่วงวันที่แบบอ่านง่าย: '1–15 ก.ย. 2569' หรือ '28 ส.ค. – 3 ก.ย. 2569' */
export function formatRange(from, to) {
    if (!from || !to) return '';
    if (from === to) return formatDate(from);
    const a = parts(from), b = parts(to);
    if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d} ${THAI_MONTHS_SHORT[b.m - 1]} ${b.y + 543}`;
    if (a.y === b.y) return `${a.d} ${THAI_MONTHS_SHORT[a.m - 1]} – ${b.d} ${THAI_MONTHS_SHORT[b.m - 1]} ${b.y + 543}`;
    return `${formatDate(from)} – ${formatDate(to)}`;
}

/** ดึงเวลา 'HH:MM:SS' ออกจากข้อความ (คืน '' ถ้าไม่พบ) */
export function normalizeTime(raw) {
    if (!raw) return '';
    const m = String(raw).match(/(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?/);
    if (!m) return '';
    const h = +m[1], mi = +m[2], s = m[3] ? +m[3] : 0;
    if (h > 23 || mi > 59 || s > 59) return '';
    return `${pad2(h)}:${pad2(mi)}:${pad2(s)}`;
}

export function timeToMinutes(time) {
    const t = normalizeTime(time);
    if (!t) return null;
    const [h, m, s] = t.split(':').map(Number);
    return h * 60 + m + s / 60;
}

/** '07:55:12' → '07:55' */
export function shortTime(time) {
    return time ? String(time).slice(0, 5) : '';
}

/** นาที (ทศนิยม) → '07:55' */
export function minutesToLabel(min) {
    if (min === null || min === undefined || !isFinite(min)) return '';
    const total = Math.round(min);
    return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

/** 75 → '1 ชม. 15 น.' / 12 → '12 นาที' */
export function durationLabel(min) {
    const m = Math.round(min || 0);
    if (m < 60) return `${m} นาที`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h} ชม. ${r} น.` : `${h} ชม.`;
}

/** แปลงวันที่จากหลายรูปแบบให้เป็น 'YYYY-MM-DD' (คืน null ถ้าอ่านไม่ได้) รองรับปี พ.ศ. */
export function normalizeDateKey(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    if (raw instanceof Date && !isNaN(raw)) return todayKey(raw);
    const text = String(raw).trim();
    let m = text.match(/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
    if (m) {
        let y = +m[1];
        if (y > 2400) y -= 543;
        const mo = +m[2], d = +m[3];
        if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${pad2(mo)}-${pad2(d)}`;
    }
    m = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
    if (m) {
        let y = +m[3];
        if (y > 2400) y -= 543;
        const mo = +m[2], d = +m[1];
        if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${pad2(mo)}-${pad2(d)}`;
    }
    return null;
}

/** วันที่จากชื่อไฟล์ เช่น HisGLog_0001_20260917.csv → '2026-09-17' */
export function dateFromFileName(name) {
    const m = String(name || '').match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/);
    if (!m) return null;
    const mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return `${m[1]}-${pad2(mo)}-${pad2(d)}`;
}

/** ข้อความเวลาสัมพัทธ์ เช่น 'เมื่อ 5 นาทีที่แล้ว' */
export function relativeTime(iso, now = Date.now()) {
    const t = Date.parse(iso);
    if (!t) return '';
    const s = Math.max(0, Math.round((now - t) / 1000));
    if (s < 60) return 'เมื่อสักครู่';
    if (s < 3600) return `${Math.floor(s / 60)} นาทีที่แล้ว`;
    if (s < 86400) return `${Math.floor(s / 3600)} ชั่วโมงที่แล้ว`;
    const d = new Date(t);
    return formatDate(todayKey(d));
}
