/**
 * อ่านไฟล์ Log จากเครื่องสแกนลายนิ้วมือ (HisGLog_xxxx_YYYYMMDD.csv) และไฟล์ Excel (.xls/.xlsx)
 *   - Encoding: UTF-16LE / UTF-16BE / UTF-8 (ตรวจจาก BOM อัตโนมัติ)
 *   - คั่นด้วย Tab / Comma / Semicolon
 *   - หัวตาราง: No, DN, UID, Name, Status, Action, APB, JobCode, DateTime
 */
import { normalizeDateKey, normalizeTime, dateFromFileName } from './dates.js';

export function decodeBytes(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    if (u8.length === 0) return '';
    if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder('utf-16le').decode(u8.subarray(2));
    if (u8[0] === 0xFE && u8[1] === 0xFF) return new TextDecoder('utf-16be').decode(u8.subarray(2));
    if (u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) return new TextDecoder('utf-8').decode(u8.subarray(3));
    // ไม่มี BOM แต่มีไบต์ 0 สลับ → เดาว่าเป็น UTF-16LE
    if (u8.length > 3 && u8[1] === 0 && u8[3] === 0) return new TextDecoder('utf-16le').decode(u8);
    return new TextDecoder('utf-8').decode(u8);
}

export function detectDelimiter(line) {
    const counts = { '\t': 0, ',': 0, ';': 0 };
    for (const ch of line) if (ch in counts) counts[ch]++;
    const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    return counts[best] > 0 ? best : '\t';
}

export function splitLine(line, sep) {
    const cells = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
            if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
            else if (ch === '"') quoted = false;
            else cur += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === sep) { cells.push(cur); cur = ''; }
        else cur += ch;
    }
    cells.push(cur);
    return cells.map(c => c.trim());
}

/** '000000000000000041' → '41' (ตัดศูนย์นำหน้าให้ตรงกับรหัสพนักงาน) */
export function normalizeUid(raw) {
    if (raw === undefined || raw === null) return '';
    const digits = String(raw).trim().replace(/[^0-9]/g, '');
    if (!digits) return '';
    return digits.replace(/^0+/, '') || '0';
}

/**
 * ข้อความ CSV → รายการสแกน
 * @returns {{ records: {uid,date,time}[], lines: number, skipped: number }}
 */
export function parseLogText(text) {
    const lines = String(text || '').replace(/^﻿/, '').split(/\r\n|\n|\r/).filter(l => l.trim());
    const out = { records: [], lines: 0, skipped: 0 };
    if (!lines.length) return out;

    const sep = detectDelimiter(lines[0]);
    const header = splitLine(lines[0], sep).map(h => h.toLowerCase());
    let uidIdx = header.findIndex(h => ['uid', 'device no', 'device no.', 'deviceid', 'user id', 'userid', 'enno'].includes(h));
    let dtIdx = header.findIndex(h => h.includes('datetime') || h.includes('date') || h.includes('วันที่'));
    const timeIdx = header.findIndex(h => h === 'time' || h === 'เวลา');
    const hasHeader = uidIdx !== -1 || dtIdx !== -1;
    if (uidIdx === -1) uidIdx = 2;
    if (dtIdx === -1) dtIdx = header.length - 1;

    const start = hasHeader ? 1 : 0;
    out.lines = Math.max(lines.length - start, 0);
    for (let i = start; i < lines.length; i++) {
        const cols = splitLine(lines[i], sep);
        const uid = normalizeUid(cols[uidIdx]);
        const raw = cols[dtIdx] || '';
        const date = normalizeDateKey(raw);
        let time = normalizeTime(raw.replace(/^\S*\d{4}\S*\s*/, '') || raw);
        if (!time && timeIdx !== -1) time = normalizeTime(cols[timeIdx]);
        if (!uid || !date || !time) { out.skipped++; continue; }
        out.records.push({ uid, date, time });
    }
    return out;
}

/** แปลงรายการสแกน → { 'YYYY-MM-DD': { uid: ['HH:MM:SS', ...] } } (เรียงเวลา ไม่ซ้ำ) */
export function groupScans(records) {
    const scans = {};
    for (const r of records) {
        const day = scans[r.date] || (scans[r.date] = {});
        const list = day[r.uid] || (day[r.uid] = []);
        if (!list.includes(r.time)) list.push(r.time);
    }
    for (const date of Object.keys(scans)) {
        for (const uid of Object.keys(scans[date])) scans[date][uid].sort();
    }
    return scans;
}

/* ------------------------------------------------------------------
 * ไฟล์ Excel (.xls / .xlsx) ที่ส่งออกจากโปรแกรมของเครื่องสแกน
 *   หัวตาราง: Device No. | Name - Surname | Date / Time:   (วันที่แบบ วว/ดด/ปปปป พ.ศ.)
 *   รองรับวันที่ที่ Excel เก็บเป็นตัวเลข และไฟล์ที่แยกคอลัมน์วันที่/เวลา
 * ------------------------------------------------------------------ */

const pad = n => String(n).padStart(2, '0');

/** ตัวเลขวันที่ของ Excel (serial) → { date, time } */
function fromExcelSerial(v) {
    if (typeof v !== 'number' || !isFinite(v) || v <= 0) return null;
    const ms = Math.round((v - 25569) * 86400000);
    const d = new Date(ms);
    const date = v >= 1 ? `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` : null;
    const frac = v % 1;
    const secs = Math.round(frac * 86400);
    const time = frac > 0 ? `${pad(Math.floor(secs / 3600) % 24)}:${pad(Math.floor(secs / 60) % 60)}:${pad(secs % 60)}` : '';
    return { date, time };
}

function cellDateTime(v) {
    if (v instanceof Date && !isNaN(v)) {
        return { date: normalizeDateKey(v), time: `${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}` };
    }
    const serial = fromExcelSerial(v);
    if (serial) return serial;
    const text = String(v ?? '').trim();
    const date = normalizeDateKey(text);
    // ตัดส่วนวันที่ออกก่อนอ่านเวลา (กัน '2026.04' ถูกอ่านเป็นเวลา)
    const time = normalizeTime(text.replace(/^\S*\d{4}\S*\s*/, '') || (date ? '' : text));
    return { date, time };
}

/**
 * แถวของชีต → รายการสแกน + ชื่อพนักงานที่พบในไฟล์
 * @returns {{ ok, error?, records: {uid,date,time}[], names: {uid: name}, lines, skipped }}
 */
export function parseScanRows(rows) {
    const out = { ok: false, records: [], names: {}, lines: 0, skipped: 0 };
    let head = -1, cols = null;
    for (let i = 0; i < Math.min(rows.length, 20) && head === -1; i++) {
        const cells = (rows[i] || []).map(c => String(c ?? '').trim().toLowerCase());
        const uid = cells.findIndex(h => /^(device ?no\.?|uid|user ?id|enno|รหัส.*|เลขที่บัตร)$/.test(h));
        const dt = cells.findIndex(h => /date ?\/ ?time|datetime|วันที่.*เวลา|วัน-เวลา/.test(h));
        const date = cells.findIndex(h => /^(date|วันที่)$/.test(h));
        const time = cells.findIndex(h => /^(time|เวลา)$/.test(h));
        const name = cells.findIndex(h => /name|ชื่อ/.test(h));
        if (uid !== -1 && (dt !== -1 || date !== -1)) { head = i; cols = { uid, dt, date, time, name }; }
    }
    if (head === -1) {
        out.error = 'ไม่พบหัวตาราง "Device No." และ "Date / Time" ในไฟล์';
        return out;
    }
    for (let i = head + 1; i < rows.length; i++) {
        const r = rows[i] || [];
        if (r.every(c => c === '' || c === null || c === undefined)) continue;
        out.lines++;
        const uid = normalizeUid(r[cols.uid]);
        let dt = cols.dt !== -1 ? cellDateTime(r[cols.dt]) : cellDateTime(r[cols.date]);
        if (cols.dt === -1 && cols.time !== -1) {
            const t = cellDateTime(r[cols.time]);
            dt = { date: dt.date, time: t.time || normalizeTime(r[cols.time]) };
        }
        if (!uid || !dt.date || !dt.time) { out.skipped++; continue; }
        out.records.push({ uid, date: dt.date, time: dt.time });
        if (cols.name !== -1) {
            const name = String(r[cols.name] ?? '').replace(/\s+/g, ' ').trim();
            // บางแถวเครื่องใส่รหัสแทนชื่อ (เช่น "83") — ไม่ใช้เป็นชื่อ
            if (name && !/^\d+$/.test(name)) out.names[uid] = name;
        }
    }
    out.ok = true;
    return out;
}

function summarize(name, parsed) {
    const scans = groupScans(parsed.records);
    const dates = Object.keys(scans).sort();
    const nameDate = dateFromFileName(name);
    let mismatch = false;
    if (nameDate && dates.length) {
        const near = dates.some(d => Math.abs(Date.parse(d) - Date.parse(nameDate)) <= 7 * 86400000);
        mismatch = !near;
    }
    const uids = new Set(parsed.records.map(r => r.uid));
    return {
        name,
        nameDate,
        dates,
        scans,
        names: parsed.names || {},
        records: parsed.records.length,
        lines: parsed.lines,
        skipped: parsed.skipped,
        people: uids.size,
        mismatch
    };
}

/**
 * ตรวจไฟล์ Log ก่อนนำเข้า
 *   - nameDate: วันที่จากชื่อไฟล์
 *   - dates: วันที่ที่มีในข้อมูล
 *   - mismatch: วันที่ในชื่อไฟล์ห่างจากข้อมูลเกิน 7 วัน (เช่น ไฟล์ชื่อ ก.ย. แต่ข้อมูลเป็น เม.ย.)
 */
export function analyzeLogFile(name, bytes) {
    return summarize(name, parseLogText(decodeBytes(bytes)));
}

export function isSpreadsheetName(name) {
    return /\.(xlsx?|xlsm|ods)$/i.test(String(name || ''));
}

/**
 * ไฟล์ Excel (.xls/.xlsx) — ส่งไลบรารี SheetJS เข้ามา (หน้าเว็บ = window.XLSX, ทดสอบ = require)
 * อ่านทุกชีต ใช้ชีตแรกที่หาหัวตารางเจอ
 */
export function analyzeScanWorkbook(name, bytes, XLSX) {
    const wb = XLSX.read(bytes, { type: 'array', cellDates: false });
    let lastError = 'ไฟล์ว่าง';
    for (const sheet of wb.SheetNames) {
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '', raw: true });
        const parsed = parseScanRows(rows);
        if (parsed.ok) return { ...summarize(name, parsed), sheet };
        lastError = parsed.error;
    }
    throw new Error(lastError);
}

/** SHA-256 ของเนื้อหาไฟล์ (ใช้กันการนำเข้าไฟล์ซ้ำ) */
export async function sha256Hex(bytes) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}
