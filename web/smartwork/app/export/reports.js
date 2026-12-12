/**
 * สร้างไฟล์รายงาน Excel (.xlsx) และ PDF
 *   1) รายงานประจำวัน            — buildDailyReport
 *   2) สรุปรายเดือน/ช่วงวันที่     — buildSummaryReport (+ ตารางสัญลักษณ์รายวัน)
 *   3) รายงานรายบุคคล            — buildPersonReport
 *   4) แบบฟอร์มเดิม "ตารางลงเวลา" — buildLegacySheets (Excel เท่านั้น, มีสูตร COUNTIF)
 */
import { buildDailyReport, buildSummaryReport, buildPersonReport, buildLegacySheets, LEGACY_SUMMARY } from '../core/reports.js';
import { LEAVE_BY_KEY } from '../core/model.js';
import { STATUS_LABEL } from '../core/attendance.js';
import { formatDate, formatRange, formatMonth, THAI_DAYS_SHORT, weekday, todayKey, durationLabel } from '../core/dates.js';
import { xlsxLib, saveWorkbook, savePdf } from './files.js';
import { toast } from '../ui/dom.js';

/* ======================================================================
 * สี/สไตล์ร่วม
 * ====================================================================== */

const TEAL = '0D8A79';
const FILL = {
    ontime: 'E7F7E7', late: 'FFF1C9', absent: 'FBDCDC', leave: 'DFEAFF', holiday: 'F1F4F3', nodata: 'FFFFFF'
};
const TEXT = {
    ontime: '076807', late: '8A5A00', absent: 'A32727', leave: '1D55BB', holiday: '7B8A87', nodata: '9AA6A3'
};
const DAY_MARK = { ontime: '✓', late: 'ส', absent: 'ข', holiday: '', nodata: '' };

function rgb(hex) {
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

function stampText() {
    const now = new Date();
    return `${formatDate(todayKey(now))} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} น.`;
}

/* ======================================================================
 * Excel (แบบใหม่) — Tahoma มีในทั้ง Mac/Windows และแสดงภาษาไทยได้
 * ====================================================================== */

const XFONT = 'Tahoma';
const thin = { style: 'thin', color: { rgb: 'D3DFDC' } };
const BORDER = { top: thin, bottom: thin, left: thin, right: thin };
const XS = {
    title: { font: { name: XFONT, sz: 14, bold: true, color: { rgb: '115950' } } },
    sub: { font: { name: XFONT, sz: 10, color: { rgb: '44524F' } } },
    head: {
        font: { name: XFONT, sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
        fill: { patternType: 'solid', fgColor: { rgb: TEAL } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: BORDER
    },
    cell: { font: { name: XFONT, sz: 10 }, alignment: { vertical: 'center' }, border: BORDER },
    center: { font: { name: XFONT, sz: 10 }, alignment: { horizontal: 'center', vertical: 'center' }, border: BORDER },
    num: { font: { name: XFONT, sz: 10 }, alignment: { horizontal: 'right', vertical: 'center' }, border: BORDER },
    total: { font: { name: XFONT, sz: 10, bold: true }, fill: { patternType: 'solid', fgColor: { rgb: 'EFFCF9' } }, alignment: { horizontal: 'center', vertical: 'center' }, border: BORDER }
};

function statusStyle(status, base = XS.center) {
    return {
        ...base,
        font: { ...base.font, bold: true, color: { rgb: TEXT[status] || '13201F' } },
        fill: { patternType: 'solid', fgColor: { rgb: FILL[status] || 'FFFFFF' } }
    };
}

/** เขียนตารางลงชีตเริ่มที่แถว r0 — rows คือ array ของ { v, s, f?, t?, z? } หรือค่าดิบ */
function writeRows(X, ws, r0, rows) {
    rows.forEach((row, ri) => row.forEach((cell, ci) => {
        if (cell === undefined) return;
        const c = cell !== null && typeof cell === 'object' && 'v' in cell ? cell : { v: cell };
        const addr = X.utils.encode_cell({ r: r0 + ri, c: ci });
        const v = c.v === null || c.v === undefined ? '' : c.v;
        ws[addr] = { t: typeof v === 'number' ? 'n' : 's', v, s: c.s || XS.cell };
        if (c.f) ws[addr].f = c.f;
        if (c.z) ws[addr].z = c.z;
    }));
}

function finishSheet(X, ws, lastRow, lastCol) {
    ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lastRow, c: lastCol } });
    ws['!margins'] = { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
    return ws;
}

function sheetHeader(X, ws, settings, title, sub, width) {
    writeRows(X, ws, 0, [
        [{ v: settings.orgName, s: XS.title }],
        [{ v: title, s: { ...XS.title, font: { ...XS.title.font, sz: 12, color: { rgb: '13201F' } } } }],
        [{ v: sub, s: XS.sub }]
    ]);
    ws['!merges'] = (ws['!merges'] || []).concat([0, 1, 2].map(r => ({ s: { r, c: 0 }, e: { r, c: width - 1 } })));
    return 4;                                      // แถวว่าง 1 แถว แล้วเริ่มตารางที่ index 4
}

function infoSheet(X, settings, lines) {
    const ws = X.utils.aoa_to_sheet([
        ['รายงานจาก', 'SmartWork — ' + settings.orgName],
        ['สร้างเมื่อ', stampText()],
        ['เวลาเข้างาน', `${settings.workStart} น. (ผ่อนผัน ${settings.graceMinutes || 0} นาที)`],
        ...lines
    ]);
    ws['!cols'] = [{ wch: 22 }, { wch: 70 }];
    return ws;
}

/* ---------- 1) รายงานประจำวัน ---------- */

function dailyWorkbook(engine, settings, date) {
    const X = xlsxLib();
    const rep = buildDailyReport(engine, date);
    const ws = {};
    const head = ['ลำดับ', 'รหัส', 'ชื่อ - นามสกุล', 'กอง/ฝ่าย', 'เวลาเข้า', 'สถานะ', 'สาย (นาที)', 'หมายเหตุ'];
    let r = sheetHeader(X, ws, settings, `รายงานการลงเวลาประจำวัน ${formatDate(date, { weekday: true, long: true })}`,
        `ทั้งหมด ${rep.total} คน · ตรงเวลา ${rep.counts.ontime} · สาย ${rep.counts.late} · ขาด ${rep.counts.absent} · ลา ${rep.counts.leave}${rep.holiday ? ` · ${rep.holiday}` : ''}`, head.length);
    writeRows(X, ws, r, [head.map(h => ({ v: h, s: XS.head }))]);
    r += 1;
    writeRows(X, ws, r, rep.rows.map(row => [
        { v: row.no, s: XS.center }, { v: row.uid, s: XS.center }, row.name, row.dept,
        { v: row.time || '-', s: XS.center }, { v: row.statusText, s: statusStyle(row.status) },
        { v: row.lateMin || '', s: XS.center }, row.remark
    ]));
    const last = r + rep.rows.length;
    // แถวสรุปด้วยสูตร: นับจากคอลัมน์สถานะ
    const col = `F${r + 1}:F${last}`;
    writeRows(X, ws, last + 1, [[
        { v: 'สรุป', s: XS.total }, { v: '', s: XS.total }, { v: '', s: XS.total }, { v: '', s: XS.total }, { v: '', s: XS.total },
        { v: `ตรงเวลา ${rep.counts.ontime}`, s: XS.total, f: `"ตรงเวลา "&COUNTIF(${col},"ตรงเวลา")` },
        { v: rep.counts.late, s: XS.total, f: `COUNTIF(${col},"สาย*")` },
        { v: `ขาด ${rep.counts.absent}`, s: XS.total, f: `"ขาด "&COUNTIF(${col},"ขาด")` }
    ]]);
    ws['!cols'] = [{ wch: 7 }, { wch: 8 }, { wch: 28 }, { wch: 20 }, { wch: 10 }, { wch: 16 }, { wch: 10 }, { wch: 34 }];
    ws['!rows'] = [{ hpt: 22 }];
    ws['!autofilter'] = { ref: `A${r}:H${last}` };
    finishSheet(X, ws, last + 1, head.length - 1);

    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, 'รายงานประจำวัน');
    X.utils.book_append_sheet(wb, infoSheet(X, settings, [['วันที่', formatDate(date, { long: true })]]), 'ข้อมูลรายงาน');
    return wb;
}

/* ---------- 2) สรุปช่วงวันที่ ---------- */

function summaryWorkbook(engine, settings, from, to) {
    const X = xlsxLib();
    const rep = buildSummaryReport(engine, from, to);
    const wb = X.utils.book_new();

    // ชีต 1: สรุปรายคน (มีสูตรรวม และ % มาทำงาน)
    const ws = {};
    const head = ['ลำดับ', 'รหัส', 'ชื่อ - นามสกุล', 'กอง/ฝ่าย', 'วันทำงาน', 'ตรงเวลา', 'สาย', 'สายรวม (นาที)', 'ขาด', 'ลาป่วย', 'ลากิจ', 'ลาพักผ่อน', 'ไปราชการ', '% มาทำงาน', 'เข้าเฉลี่ย'];
    let r = sheetHeader(X, ws, settings, `สรุปการลงเวลา ${formatRange(from, to)}`,
        `วันทำการที่มีข้อมูล ${rep.workDates.length} วัน · พนักงาน ${rep.people.length} คน`, head.length);
    writeRows(X, ws, r, [head.map(h => ({ v: h, s: XS.head }))]);
    const first = r + 2;                          // แถว Excel (1-based) ของข้อมูลแถวแรก
    writeRows(X, ws, r + 1, rep.people.map((p, i) => {
        const row = first + i;
        return [
            { v: i + 1, s: XS.center }, { v: p.uid, s: XS.center }, p.name, p.dept,
            { v: p.counts.total, s: XS.center },
            { v: p.counts.ontime, s: statusStyle('ontime') },
            { v: p.counts.late, s: p.counts.late ? statusStyle('late') : XS.center },
            { v: p.counts.lateMinutes, s: XS.center },
            { v: p.counts.absent, s: p.counts.absent ? statusStyle('absent') : XS.center },
            { v: p.counts.sick, s: XS.center }, { v: p.counts.personal, s: XS.center },
            { v: p.counts.vacation, s: XS.center }, { v: p.counts.official, s: XS.center },
            { v: p.rate === null ? '' : p.rate / 100, s: { ...XS.center, numFmt: '0%' }, z: '0%', f: `IF((F${row}+G${row}+I${row})=0,"",(F${row}+G${row})/(F${row}+G${row}+I${row}))` },
            { v: p.avgArrival || '-', s: XS.center }
        ];
    }));
    const last = first + rep.people.length - 1;
    const sumCol = c => ({ v: 0, s: XS.total, f: `SUM(${c}${first}:${c}${last})` });
    writeRows(X, ws, last, [[
        { v: 'รวม', s: XS.total }, { v: '', s: XS.total }, { v: '', s: XS.total }, { v: '', s: XS.total },
        ...['E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M'].map(sumCol),
        { v: '', s: { ...XS.total, numFmt: '0%' }, z: '0%', f: `IF((F${last + 1}+G${last + 1}+I${last + 1})=0,"",(F${last + 1}+G${last + 1})/(F${last + 1}+G${last + 1}+I${last + 1}))` },
        { v: '', s: XS.total }
    ]]);
    // ค่าที่แสดงก่อน Excel คำนวณ (cached)
    ['E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M'].forEach((c, k) => {
        const key = ['total', 'ontime', 'late', 'lateMinutes', 'absent', 'sick', 'personal', 'vacation', 'official'][k];
        ws[`${c}${last + 1}`].v = rep.people.reduce((s, p) => s + p.counts[key], 0);
    });
    ws['!cols'] = [{ wch: 6 }, { wch: 7 }, { wch: 26 }, { wch: 18 }, ...Array(9).fill({ wch: 9 }), { wch: 11 }, { wch: 10 }];
    ws['!rows'] = [{ hpt: 22 }, {}, {}, {}, { hpt: 30 }];
    finishSheet(X, ws, last, head.length - 1);
    X.utils.book_append_sheet(wb, ws, 'สรุปรายคน');

    // ชีต 2: ตารางรายวัน (สัญลักษณ์ + สี) — ไม่เกิน 62 วันเพื่อให้อ่านได้
    if (rep.dates.length <= 62) {
        const m = {};
        const dates = rep.dates;
        const headRow = ['รหัส', 'ชื่อ - นามสกุล', ...dates.map(d => `${THAI_DAYS_SHORT[weekday(d)]}\n${+d.slice(8)}`)];
        let rr = sheetHeader(X, m, settings, `ตารางลงเวลารายวัน ${formatRange(from, to)}`,
            '✓ ตรงเวลา · ส สาย · ข ขาด · ป ลาป่วย · ก ลากิจ · พ ลาพักผ่อน · ร ไปราชการ · ช่องเทา = วันหยุด', Math.min(headRow.length, 20));
        writeRows(X, m, rr, [headRow.map(h => ({ v: h, s: XS.head }))]);
        writeRows(X, m, rr + 1, rep.people.map(p => [
            { v: p.uid, s: XS.center }, p.name,
            ...dates.map(d => {
                const st = p.days[d];
                if (LEAVE_BY_KEY[st]) return { v: LEAVE_BY_KEY[st].mark, s: statusStyle('leave') };
                return { v: DAY_MARK[st] ?? '', s: st === 'holiday' ? statusStyle('holiday') : st && DAY_MARK[st] ? statusStyle(st) : XS.center };
            })
        ]));
        m['!cols'] = [{ wch: 6 }, { wch: 24 }, ...dates.map(() => ({ wch: 4 }))];
        m['!rows'] = [{ hpt: 22 }, {}, {}, {}, { hpt: 30 }];
        finishSheet(X, m, rr + rep.people.length, headRow.length - 1);
        X.utils.book_append_sheet(wb, m, 'ตารางรายวัน');
    }

    X.utils.book_append_sheet(wb, infoSheet(X, settings, [
        ['ช่วงวันที่', formatRange(from, to)],
        ['วันหยุดในช่วง', rep.holidays.filter(h => !/^วัน(เสาร์|อาทิตย์)$/.test(h.name)).map(h => `${formatDate(h.date)} ${h.name}`).join(', ') || '-'],
        ['หมายเหตุ', '% มาทำงาน = (ตรงเวลา + สาย) ÷ (ตรงเวลา + สาย + ขาด) ไม่นับวันลา']
    ]), 'ข้อมูลรายงาน');
    return wb;
}

/* ---------- 3) รายบุคคล ---------- */

function personWorkbook(engine, settings, emp, from, to) {
    const X = xlsxLib();
    const rep = buildPersonReport(engine, emp, from, to);
    const ws = {};
    const head = ['วันที่', 'วัน', 'สแกนเข้า', 'สแกนล่าสุด', 'สถานะ', 'หมายเหตุ'];
    let r = sheetHeader(X, ws, settings, `รายงานการลงเวลา ${emp.name} (รหัส ${emp.uid})`,
        `${formatRange(from, to)} · ${emp.position || ''} ${emp.dept || ''}`.trim(), head.length);
    writeRows(X, ws, r, [
        ['ตรงเวลา', 'สาย', 'ขาด', 'ลา', '% มาทำงาน', 'เข้าเฉลี่ย'].map(h => ({ v: h, s: XS.head })),
        [{ v: rep.counts.ontime, s: statusStyle('ontime') }, { v: rep.counts.late, s: statusStyle('late') },
            { v: rep.counts.absent, s: statusStyle('absent') }, { v: rep.counts.leave, s: statusStyle('leave') },
            { v: rep.rate === null ? '-' : `${rep.rate}%`, s: XS.center }, { v: rep.avgArrival || '-', s: XS.center }]
    ]);
    r += 3;
    writeRows(X, ws, r, [head.map(h => ({ v: h, s: XS.head }))]);
    writeRows(X, ws, r + 1, rep.rows.map(row => [
        { v: formatDate(row.date), s: XS.center }, { v: THAI_DAYS_SHORT[weekday(row.date)], s: XS.center },
        { v: row.time || '-', s: XS.center }, { v: row.lastTime || '', s: XS.center },
        { v: row.statusText, s: statusStyle(row.status) }, row.remark
    ]));
    ws['!cols'] = [{ wch: 14 }, { wch: 7 }, { wch: 11 }, { wch: 11 }, { wch: 18 }, { wch: 36 }];
    finishSheet(X, ws, r + rep.rows.length, head.length - 1);
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, 'รายบุคคล');
    return wb;
}

/* ---------- 4) แบบฟอร์มเดิม "ตารางลงเวลา" ---------- */

/** สไตล์ตามแบบฟอร์มของหน่วยงาน: Angsana New, หัวตารางเทา F2F2F2, เลขสรุปพื้นเหลือง FFF2CC */
function legacyStyles() {
    const b = { style: 'thin', color: { rgb: 'FF000000' } };
    const border = { top: b, bottom: b, left: b, right: b };
    return {
        header: { font: { name: 'Angsana New', sz: 13, bold: true }, fill: { patternType: 'solid', fgColor: { rgb: 'F2F2F2' } }, alignment: { horizontal: 'center', vertical: 'center' }, border },
        body: { font: { name: 'Angsana New', sz: 12 }, alignment: { horizontal: 'center', vertical: 'center' }, border },
        name: { font: { name: 'Angsana New', sz: 12 }, alignment: { horizontal: 'left', vertical: 'center' }, border },
        count: { font: { name: 'Angsana New', sz: 12, bold: true }, fill: { patternType: 'solid', fgColor: { rgb: 'FFF2CC' } }, alignment: { horizontal: 'center', vertical: 'center' }, border, numFmt: '0;;' }
    };
}

function legacySheet(X, model) {
    const ws = {};
    const st = legacyStyles();
    const days = model.daysInMonth;
    const lastDayCol = 2 + days;                  // 1-based: C = 3
    const sumStart = lastDayCol + 1;
    const sumEnd = lastDayCol + LEGACY_SUMMARY.length;
    const L = c => X.utils.encode_col(c - 1);
    const set = (row, col, value, style, formula) => {
        const addr = `${L(col)}${row}`;
        const isNum = typeof value === 'number';
        ws[addr] = { t: isNum ? 'n' : 's', v: value === undefined || value === null ? '' : value, s: style };
        if (formula) ws[addr].f = formula;
        if (style.numFmt) ws[addr].z = style.numFmt;
    };

    set(1, 1, 'Device No.', st.header);
    set(1, 2, 'Name - Surname', st.header);
    for (let c = 3; c <= lastDayCol; c++) set(1, c, c === 3 ? model.title : '', st.header);
    for (let c = sumStart; c <= sumEnd; c++) set(1, c, c === sumStart ? 'สรุปจำนวนประจำเดือน' : '', st.header);
    set(2, 1, '', st.header);
    set(2, 2, '', st.header);
    for (let d = 1; d <= days; d++) set(2, 2 + d, d, st.header);
    LEGACY_SUMMARY.forEach((s, i) => set(2, sumStart + i, s.label, st.header));

    model.rows.forEach((emp, i) => {
        const row = 3 + i;
        const range = `$C${row}:$${L(lastDayCol)}${row}`;
        set(row, 1, Number(emp.uid) || emp.uid, st.body);
        set(row, 2, emp.name, st.name);
        for (let d = 1; d <= days; d++) set(row, 2 + d, emp.marks[d] || '', st.body);
        // สูตรในไฟล์: แก้สัญลักษณ์ในช่องวันแล้วยอดสรุปอัปเดตเอง
        LEGACY_SUMMARY.forEach((s, k) => set(row, sumStart + k, emp.counts[s.key] || 0, st.count, `COUNTIF(${range},"${s.mark}")`));
    });

    ws['!ref'] = `A1:${L(sumEnd)}${2 + model.rows.length}`;
    ws['!merges'] = [
        X.utils.decode_range(`C1:${L(lastDayCol)}1`),
        X.utils.decode_range(`${L(sumStart)}1:${L(sumEnd)}1`),
        X.utils.decode_range('A1:A2'),
        X.utils.decode_range('B1:B2')
    ];
    const wch = w => Math.max(0.5, w - 0.83);     // SheetJS บวก padding 0.83 ตอนเขียนไฟล์
    ws['!cols'] = [{ wch: wch(7.5) }, { wch: wch(20) }]
        .concat(Array.from({ length: days }, () => ({ wch: wch(2.8) })))
        .concat(LEGACY_SUMMARY.map(() => ({ wch: wch(5) })));
    ws['!rows'] = [{ hpt: 22 }, { hpt: 20 }].concat(model.rows.map(() => ({ hpt: 18 })));
    ws['!margins'] = { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
    return ws;
}

export function legacyWorkbook(engine, settings, from, to) {
    const X = xlsxLib();
    const models = buildLegacySheets(engine, from, to);
    const wb = X.utils.book_new();
    const base = 'ตารางลงเวลาทำงาน';
    // ชีตเดียว = ชื่อตามแบบฟอร์ม, หลายเดือน = ต่อท้ายด้วยชื่อเดือน (ชื่อชีตยาวได้ไม่เกิน 31 ตัวอักษร)
    models.forEach(m => X.utils.book_append_sheet(wb, legacySheet(X, m), models.length === 1 ? base : `ตารางลงเวลา ${formatMonth(m.monthKey, true)}`));
    if (!models.length) X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['ไม่มีข้อมูลในช่วงวันที่ที่เลือก']]), base);
    X.utils.book_append_sheet(wb, infoSheet(X, settings, [
        ['ช่วงวันที่', formatRange(from, to)],
        ['สัญลักษณ์', '✓ มาตรงเวลา • ส สาย • ข ขาด • ป ลาป่วย • ก ลากิจ • พ ลาพักผ่อน • ร ไปราชการ'],
        ['สูตร', 'คอลัมน์สรุปใช้ =COUNTIF(ช่วงวันที่ของแถว,"สัญลักษณ์") — แก้สัญลักษณ์ในช่องวันแล้วยอดอัปเดตเอง'],
        ['ช่องว่าง', 'วันหยุด / วันที่ยังไม่มีไฟล์สแกน']
    ]), 'ข้อมูลการส่งออก');
    wb.Props = { Title: `ตารางลงเวลา ${models[0] ? models[0].monthLabel : ''}`, Author: settings.orgName };
    return { wb, months: models.length };
}

/* ======================================================================
 * PDF — ฟอนต์ Sarabun ฝังในไฟล์ + โลโก้หน่วยงาน
 * ====================================================================== */

let pdfAssets = null;

function toBase64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
}

async function loadPdfAssets() {
    if (pdfAssets) return pdfAssets;
    const [reg, bold, logo] = await Promise.all([
        window.api.readAsset('fonts/Sarabun-Regular.ttf'),
        window.api.readAsset('fonts/Sarabun-Bold.ttf'),
        window.api.readAsset('logo.png')
    ]);
    pdfAssets = { reg: toBase64(reg), bold: toBase64(bold), logo: 'data:image/png;base64,' + toBase64(logo) };
    return pdfAssets;
}

async function newDoc(orientation = 'portrait') {
    if (!window.jspdf) throw new Error('ไลบรารี PDF ยังไม่พร้อม');
    const a = await loadPdfAssets();
    const doc = new window.jspdf.jsPDF({ orientation, unit: 'mm', format: 'a4' });
    doc.addFileToVFS('Sarabun-Regular.ttf', a.reg);
    doc.addFont('Sarabun-Regular.ttf', 'Sarabun', 'normal');
    doc.addFileToVFS('Sarabun-Bold.ttf', a.bold);
    doc.addFont('Sarabun-Bold.ttf', 'Sarabun', 'bold');
    doc.setFont('Sarabun', 'normal');
    doc.__logo = a.logo;
    return doc;
}

function autoTable(doc, opts) {
    if (typeof doc.autoTable === 'function') return doc.autoTable(opts);
    if (window.jspdf_autotable && window.jspdf_autotable.autoTable) return window.jspdf_autotable.autoTable(doc, opts);
    throw new Error('ไลบรารีตาราง PDF ยังไม่พร้อม');
}

/** หัวกระดาษ: โลโก้ + ชื่อหน่วยงาน + ชื่อรายงาน — คืนตำแหน่ง y ถัดไป */
function pdfHeader(doc, settings, title, sub) {
    const w = doc.internal.pageSize.getWidth();
    doc.addImage(doc.__logo, 'PNG', 14, 10, 17, 17);
    doc.setFont('Sarabun', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(17, 89, 80);
    doc.text(settings.orgName, 35, 16);
    doc.setFont('Sarabun', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(123, 138, 135);
    doc.text(settings.orgAddress || '', 35, 21.5);
    doc.setFontSize(9);
    doc.text(`พิมพ์เมื่อ ${stampText()}`, w - 14, 16, { align: 'right' });
    doc.setDrawColor(13, 138, 121);
    doc.setLineWidth(0.6);
    doc.line(14, 30, w - 14, 30);
    doc.setFont('Sarabun', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(19, 32, 31);
    doc.text(title, 14, 39);
    doc.setFont('Sarabun', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(68, 82, 79);
    if (sub) doc.text(sub, 14, 45);
    return sub ? 50 : 44;
}

/** กล่องตัวเลขสรุป (เรียงแนวนอน) */
function pdfStats(doc, y, items) {
    const w = doc.internal.pageSize.getWidth() - 28;
    const gap = 3;
    const bw = (w - gap * (items.length - 1)) / items.length;
    items.forEach((it, i) => {
        const x = 14 + i * (bw + gap);
        doc.setFillColor(...rgb(it.fill || 'F5F8F8'));
        doc.roundedRect(x, y, bw, 15, 2, 2, 'F');
        doc.setFontSize(9);
        doc.setTextColor(68, 82, 79);
        doc.text(it.label, x + 3, y + 5.2);
        doc.setFont('Sarabun', 'bold');
        doc.setFontSize(14);
        doc.setTextColor(...rgb(it.color || '13201F'));
        doc.text(String(it.value), x + 3, y + 12.3);
        doc.setFont('Sarabun', 'normal');
    });
    return y + 20;
}

function pdfFooters(doc) {
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
        doc.setPage(i);
        const w = doc.internal.pageSize.getWidth();
        const h = doc.internal.pageSize.getHeight();
        doc.setFont('Sarabun', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(150, 160, 158);
        doc.text('SmartWork', 14, h - 8);
        doc.text(`หน้า ${i} / ${n}`, w - 14, h - 8, { align: 'right' });
    }
}

const TABLE_BASE = {
    styles: { font: 'Sarabun', fontSize: 9.5, cellPadding: { top: 1.6, bottom: 1.6, left: 2, right: 2 }, textColor: [19, 32, 31], lineColor: [227, 234, 232], lineWidth: 0.15 },
    headStyles: { font: 'Sarabun', fontStyle: 'bold', fillColor: [13, 138, 121], textColor: [255, 255, 255], halign: 'center', valign: 'middle' },
    alternateRowStyles: { fillColor: [249, 251, 251] },
    margin: { left: 14, right: 14, bottom: 14 }
};

function colorStatusCell(data, status) {
    if (!status) return;
    data.cell.styles.textColor = rgb(TEXT[status] || '13201F');
    data.cell.styles.fillColor = rgb(FILL[status] || 'FFFFFF');
    data.cell.styles.fontStyle = 'bold';
}

async function dailyPdf(engine, settings, date) {
    const rep = buildDailyReport(engine, date);
    const doc = await newDoc('portrait');
    let y = pdfHeader(doc, settings, 'รายงานการลงเวลาประจำวัน', formatDate(date, { weekday: true, long: true }) + (rep.holiday ? ` (${rep.holiday})` : ''));
    y = pdfStats(doc, y, [
        { label: 'พนักงาน', value: rep.total },
        { label: 'ตรงเวลา', value: rep.counts.ontime, fill: FILL.ontime, color: TEXT.ontime },
        { label: 'สาย', value: rep.counts.late, fill: FILL.late, color: TEXT.late },
        { label: 'ขาด', value: rep.counts.absent, fill: FILL.absent, color: TEXT.absent },
        { label: 'ลา/ราชการ', value: rep.counts.leave, fill: FILL.leave, color: TEXT.leave }
    ]);
    autoTable(doc, {
        ...TABLE_BASE,
        startY: y,
        head: [['#', 'รหัส', 'ชื่อ - นามสกุล', 'กอง/ฝ่าย', 'เวลาเข้า', 'สถานะ', 'หมายเหตุ']],
        body: rep.rows.map(r => [r.no, r.uid, r.name, r.dept, r.time || '-', r.statusText, r.remark]),
        columnStyles: { 0: { halign: 'center', cellWidth: 8 }, 1: { halign: 'center', cellWidth: 12 }, 2: { cellWidth: 46 }, 4: { halign: 'center', cellWidth: 16 }, 5: { halign: 'center', cellWidth: 24 } },
        didParseCell: d => { if (d.section === 'body' && d.column.index === 5) colorStatusCell(d, rep.rows[d.row.index].status); }
    });
    pdfFooters(doc);
    return doc;
}

async function summaryPdf(engine, settings, from, to) {
    const rep = buildSummaryReport(engine, from, to);
    const doc = await newDoc('landscape');
    let y = pdfHeader(doc, settings, 'สรุปการลงเวลา', `${formatRange(from, to)} · วันทำการที่มีข้อมูล ${rep.workDates.length} วัน · พนักงาน ${rep.people.length} คน`);
    const t = rep.totals;
    const base = t.ontime + t.late + t.absent;
    y = pdfStats(doc, y, [
        { label: 'มาทำงาน', value: base ? `${Math.round(((t.ontime + t.late) / base) * 100)}%` : '-', fill: 'EFFCF9', color: '0F6F63' },
        { label: 'ตรงเวลา (คน-วัน)', value: t.ontime, fill: FILL.ontime, color: TEXT.ontime },
        { label: 'สาย (ครั้ง)', value: t.late, fill: FILL.late, color: TEXT.late },
        { label: 'สายรวม', value: durationLabel(t.lateMinutes), fill: FILL.late, color: TEXT.late },
        { label: 'ขาด (คน-วัน)', value: t.absent, fill: FILL.absent, color: TEXT.absent },
        { label: 'ลา/ราชการ (คน-วัน)', value: t.leave, fill: FILL.leave, color: TEXT.leave }
    ]);
    autoTable(doc, {
        ...TABLE_BASE,
        startY: y,
        head: [['#', 'รหัส', 'ชื่อ - นามสกุล', 'กอง/ฝ่าย', 'วันทำงาน', 'ตรงเวลา', 'สาย', 'สาย (นาที)', 'ขาด', 'ป่วย', 'กิจ', 'พักผ่อน', 'ราชการ', '% มา', 'เข้าเฉลี่ย']],
        body: rep.people.map((p, i) => [i + 1, p.uid, p.name, p.dept, p.counts.total, p.counts.ontime, p.counts.late || '', p.counts.lateMinutes || '',
            p.counts.absent || '', p.counts.sick || '', p.counts.personal || '', p.counts.vacation || '', p.counts.official || '',
            p.rate === null ? '-' : `${p.rate}%`, p.avgArrival || '-']),
        columnStyles: Object.fromEntries([0, 1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(i => [i, { halign: 'center' }]).concat([[2, { cellWidth: 52 }], [3, { cellWidth: 38 }]])),
        didParseCell: d => {
            if (d.section !== 'body') return;
            const p = rep.people[d.row.index];
            if (d.column.index === 6 && p.counts.late) colorStatusCell(d, 'late');
            if (d.column.index === 8 && p.counts.absent) colorStatusCell(d, 'absent');
        }
    });

    // ตารางสัญลักษณ์รายวัน (ไม่เกิน 31 วันต่อหน้า)
    if (rep.dates.length <= 31) {
        doc.addPage('a4', 'landscape');
        const y2 = pdfHeader(doc, settings, 'ตารางลงเวลารายวัน', `${formatRange(from, to)} · / ตรงเวลา  ส สาย  ข ขาด  ป ลาป่วย  ก ลากิจ  พ ลาพักผ่อน  ร ไปราชการ`);
        autoTable(doc, {
            ...TABLE_BASE,
            startY: y2,
            styles: { ...TABLE_BASE.styles, fontSize: 8, halign: 'center', cellPadding: 1 },
            head: [['ชื่อ - นามสกุล', ...rep.dates.map(d => `${THAI_DAYS_SHORT[weekday(d)]}\n${+d.slice(8)}`)]],
            body: rep.people.map(p => [p.name, ...rep.dates.map(d => {
                const st = p.days[d];
                return LEAVE_BY_KEY[st] ? LEAVE_BY_KEY[st].mark : (st === 'ontime' ? '/' : DAY_MARK[st] || '');
            })]),
            columnStyles: { 0: { halign: 'left', cellWidth: 46 } },
            didParseCell: d => {
                if (d.section !== 'body' || d.column.index === 0) return;
                const st = rep.people[d.row.index].days[rep.dates[d.column.index - 1]];
                const key = LEAVE_BY_KEY[st] ? 'leave' : st;
                if (key && FILL[key] && key !== 'nodata') { d.cell.styles.fillColor = rgb(FILL[key]); d.cell.styles.textColor = rgb(TEXT[key]); d.cell.styles.fontStyle = 'bold'; }
            }
        });
    }
    pdfFooters(doc);
    return doc;
}

async function personPdf(engine, settings, emp, from, to) {
    const rep = buildPersonReport(engine, emp, from, to);
    const doc = await newDoc('portrait');
    let y = pdfHeader(doc, settings, `รายงานการลงเวลา: ${emp.name}`,
        `รหัส ${emp.uid}${emp.position ? ' · ' + emp.position : ''}${emp.dept ? ' · ' + emp.dept : ''} · ${formatRange(from, to)}`);
    y = pdfStats(doc, y, [
        { label: 'มาทำงาน', value: rep.rate === null ? '-' : `${rep.rate}%`, fill: 'EFFCF9', color: '0F6F63' },
        { label: 'ตรงเวลา', value: rep.counts.ontime, fill: FILL.ontime, color: TEXT.ontime },
        { label: 'สาย', value: rep.counts.late, fill: FILL.late, color: TEXT.late },
        { label: 'ขาด', value: rep.counts.absent, fill: FILL.absent, color: TEXT.absent },
        { label: 'ลา/ราชการ', value: rep.counts.leave, fill: FILL.leave, color: TEXT.leave },
        { label: 'เข้าเฉลี่ย', value: rep.avgArrival || '-' }
    ]);
    autoTable(doc, {
        ...TABLE_BASE,
        startY: y,
        head: [['วันที่', 'สแกนเข้า', 'สแกนล่าสุด', 'สถานะ', 'หมายเหตุ']],
        body: rep.rows.map(r => [formatDate(r.date, { weekday: true }), r.time || '-', r.lastTime || '', r.statusText, r.remark]),
        columnStyles: { 0: { cellWidth: 38 }, 1: { halign: 'center', cellWidth: 22 }, 2: { halign: 'center', cellWidth: 22 }, 3: { halign: 'center', cellWidth: 32 } },
        didParseCell: d => { if (d.section === 'body' && d.column.index === 3) colorStatusCell(d, rep.rows[d.row.index].status); }
    });
    const after = doc.lastAutoTable ? doc.lastAutoTable.finalY + 16 : y + 16;
    if (after < doc.internal.pageSize.getHeight() - 30) {
        doc.setFontSize(10);
        doc.setTextColor(68, 82, 79);
        const w = doc.internal.pageSize.getWidth();
        doc.text('ลงชื่อ ...................................................... ผู้ตรวจสอบ', w - 14, after, { align: 'right' });
        doc.text('(......................................................)', w - 34, after + 7, { align: 'right' });
    }
    pdfFooters(doc);
    return doc;
}

/* ======================================================================
 * จุดเรียกใช้จากหน้าจอ
 * ====================================================================== */

async function run(label, fn) {
    try {
        return await fn();
    } catch (err) {
        console.error(err);
        toast(`สร้าง${label}ไม่สำเร็จ: ${err.message}`, 'error', 6000);
        return null;
    }
}

export function exportDaily(state, date, format) {
    const engine = state.getEngine();
    const s = state.getDb().settings;
    const name = `รายงานประจำวัน ${formatDate(date)}`;
    return run('รายงาน', async () => format === 'pdf'
        ? savePdf(await dailyPdf(engine, s, date), name)
        : saveWorkbook(dailyWorkbook(engine, s, date), name));
}

export function exportSummary(state, from, to, format) {
    const engine = state.getEngine();
    const s = state.getDb().settings;
    const name = `สรุปการลงเวลา ${formatRange(from, to)}`;
    return run('รายงาน', async () => format === 'pdf'
        ? savePdf(await summaryPdf(engine, s, from, to), name)
        : saveWorkbook(summaryWorkbook(engine, s, from, to), name));
}

export function exportPersonReport(state, emp, from, to, format) {
    const engine = state.getEngine();
    const s = state.getDb().settings;
    const name = `รายงาน ${emp.name} ${formatRange(from, to)}`;
    return run('รายงาน', async () => format === 'pdf'
        ? savePdf(await personPdf(engine, s, emp, from, to), name)
        : saveWorkbook(personWorkbook(engine, s, emp, from, to), name));
}

export function exportLegacy(state, from, to) {
    const engine = state.getEngine();
    const s = state.getDb().settings;
    return run('ตารางลงเวลา', async () => {
        const { wb } = legacyWorkbook(engine, s, from, to);
        const label = from.slice(0, 7) === to.slice(0, 7) ? formatMonth(from.slice(0, 7)) : formatRange(from, to);
        return saveWorkbook(wb, `ตารางลงเวลา ${label}`);
    });
}

// สำหรับทดสอบ
export const _internal = { dailyWorkbook, summaryWorkbook, personWorkbook, legacyWorkbook, dailyPdf, summaryPdf, personPdf, STATUS_LABEL };
