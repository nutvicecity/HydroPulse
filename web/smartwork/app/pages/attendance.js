/**
 * หน้า "การลงเวลา" — ดูวันเดียว (ตาราง + หมายเหตุ) หรือหลายวัน (ตารางสัญลักษณ์รายวัน / สรุปรายคน)
 */
import { icon } from '../ui/icons.js';
import { esc, avatar, matchText, segmented, onSegment, statusChip, emptyState, fmtNum } from '../ui/dom.js';
import { STATUS, statusText, attendanceRate } from '../core/attendance.js';
import { LEAVE_BY_KEY } from '../core/model.js';
import { formatDate, eachDay, weekday, todayKey, THAI_DAYS_SHORT, shortTime, minutesToLabel, durationLabel } from '../core/dates.js';
import { ensurePeriod, periodControl, bindPeriod, periodLabel } from '../ui/period.js';
import { openLeaveForm } from './leaves.js';
import { ratioBar } from '../ui/chart.js';

const view = { q: '', dept: '', status: 'all', rangeStatus: 'all', layout: '' };

export function render(root, ctx) {
    const { state, params } = ctx;
    const engine = state.getEngine();
    const ui = state.ui;
    if (params.date) { ui.date = params.date; ui.view = 'day'; params.date = null; }
    ensurePeriod(ui, engine);

    const depts = [...new Set(engine.employees.map(e => e.dept).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));

    root.innerHTML = `
      <header class="page-head">
        <div><h1>การลงเวลา</h1><div class="sub">${esc(periodLabel(ui, engine))}</div></div>
        <div class="head-actions">${periodControl(ui)}</div>
      </header>
      <div class="toolbar">
        <label class="search">${icon('search', 16)}<input class="input" id="q" placeholder="ค้นหาชื่อ เช่น สมช หรือ ใจดี สมชาย" value="${esc(view.q)}"></label>
        <select class="input" id="dept"><option value="">ทุกกอง/ฝ่าย</option>${depts.map(d => `<option ${d === view.dept ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>
        <span class="grow"></span>
        <div id="statusSeg"></div>
      </div>
      <div class="card flush" id="body"></div>`;

    bindPeriod(root, ui, engine, () => render(root, ctx));
    const q = root.querySelector('#q');
    q.addEventListener('input', () => { view.q = q.value; draw(); });
    root.querySelector('#dept').addEventListener('change', e => { view.dept = e.target.value; draw(); });

    const filterEmp = e => (!view.dept || e.dept === view.dept) && (!view.q || matchText(`${e.name} ${e.uid}`, view.q));

    function draw() {
        if (ui.view === 'day') drawDay(root, ctx, filterEmp, draw);
        else drawRange(root, ctx, filterEmp, draw);
    }
    draw();
}

/* ---------------- รายวัน ---------------- */

function drawDay(root, ctx, filterEmp, redraw) {
    const { state, go } = ctx;
    const engine = state.getEngine();
    const ui = state.ui;
    const date = ui.date;

    const all = engine.day(date).filter(r => filterEmp(engine.byUid.get(r.uid)));
    const counts = { all: all.length, ontime: 0, late: 0, absent: 0, leave: 0 };
    all.forEach(r => { if (counts[r.status] !== undefined) counts[r.status]++; });
    const statuses = [
        { value: 'all', label: `ทั้งหมด ${counts.all}` },
        { value: 'ontime', label: `ตรงเวลา ${counts.ontime}` },
        { value: 'late', label: `สาย ${counts.late}` },
        { value: 'absent', label: `ขาด ${counts.absent}` },
        { value: 'leave', label: `ลา ${counts.leave}` }
    ];
    root.querySelector('#statusSeg').innerHTML = segmented(statuses, view.status, 'status');
    onSegment(root, 'status', v => { view.status = v; redraw(); });

    const rows = view.status === 'all' ? all : all.filter(r => r.status === view.status);
    const body = root.querySelector('#body');
    const holiday = engine.holidayName(date);
    const hasData = engine.dataDateSet.has(date);

    if (!engine.employees.length) {
        body.innerHTML = emptyState('users', 'ยังไม่มีรายชื่อพนักงาน', 'เพิ่มรายชื่อพนักงานก่อน แล้วระบบจะแสดงเวลาเข้างานของทุกคน',
            '<button class="btn btn-primary" data-go="employees">ไปหน้าพนักงาน</button>');
        body.querySelector('[data-go]').addEventListener('click', () => go('employees'));
        return;
    }

    const note = holiday
        ? `<div class="banner banner-info" style="margin:16px 16px 0">${icon('sun', 18)}<div><b>${esc(formatDate(date, { weekday: true, long: true }))}</b> เป็น${esc(holiday)} — ไม่นับเป็นวันทำงาน</div></div>`
        : !hasData
            ? `<div class="banner banner-warn" style="margin:16px 16px 0">${icon('info', 18)}<div>ยังไม่มีไฟล์สแกนของวันที่ ${esc(formatDate(date))} — นำเข้าไฟล์ก่อนจึงจะคำนวณ ตรงเวลา/สาย/ขาด ได้</div>
                 <button class="btn btn-sm btn-ghost" data-go="import">นำเข้า</button></div>` : '';

    body.innerHTML = `${note}
      <div class="table-wrap">
        <table class="tbl">
          <thead><tr>
            <th style="width:48px" class="c">#</th><th>ชื่อ-นามสกุล</th><th>กอง/ฝ่าย</th>
            <th class="c">เข้างาน</th><th class="c">สแกนเข้า</th><th class="c">สแกนล่าสุด</th><th>สถานะ</th><th style="min-width:220px">หมายเหตุ</th><th></th>
          </tr></thead>
          <tbody>${rows.map((r, i) => {
              const emp = engine.byUid.get(r.uid);
              return `<tr data-uid="${esc(r.uid)}">
                <td class="c muted num">${i + 1}</td>
                <td><div class="person">${avatar(emp, 32)}<div style="min-width:0"><div class="person-name">${esc(r.name)}</div><div class="person-meta">รหัส ${esc(r.uid)}${emp.position ? ' · ' + esc(emp.position) : ''}</div></div></div></td>
                <td class="ink2">${esc(r.dept || '—')}</td>
                <td class="c muted num">${esc(r.cutoff)}</td>
                <td class="c num"><b>${r.time ? shortTime(r.time) : '<span class="muted">—</span>'}</b></td>
                <td class="c num muted">${r.lastTime ? shortTime(r.lastTime) : ''}</td>
                <td>${statusChip(r.status, statusText(r))}</td>
                <td><input class="remark-input" data-remark="${esc(r.uid)}" value="${esc(r.remark)}" placeholder="เพิ่มหมายเหตุ…"></td>
                <td><div class="row-actions">
                  ${r.status === STATUS.ABSENT || r.status === STATUS.LATE ? `<button class="btn btn-text btn-sm" data-leave="${esc(r.uid)}" title="บันทึกการลาของวันนี้">${icon('leave', 15)}บันทึกลา</button>` : ''}
                  ${r.status === STATUS.LEAVE ? `<button class="btn btn-text btn-sm" data-editleave="${esc(r.leaveId)}">${icon('edit', 15)}${esc(LEAVE_BY_KEY[r.leaveType].short)}</button>` : ''}
                  <button class="icon-btn" data-profile="${esc(r.uid)}" title="ดูประวัติ">${icon('user', 16)}</button>
                </div></td>
              </tr>`;
          }).join('') || `<tr><td colspan="9" class="c muted" style="padding:40px">ไม่พบรายการตามเงื่อนไข</td></tr>`}</tbody>
        </table>
      </div>`;

    body.querySelector('[data-go]')?.addEventListener('click', () => go('import'));
    body.querySelectorAll('[data-remark]').forEach(inp => {
        inp.addEventListener('change', () => {
            const key = `${date}|${inp.dataset.remark}`;
            const text = inp.value.trim();
            state.mutate(db => { if (text) db.remarks[key] = text; else delete db.remarks[key]; }, 'silent');
        });
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
    });
    body.querySelectorAll('[data-leave]').forEach(b => b.addEventListener('click', () =>
        openLeaveForm(state, { uid: b.dataset.leave, from: date, to: date })));
    body.querySelectorAll('[data-editleave]').forEach(b => b.addEventListener('click', () => {
        const leave = state.getDb().leaves.find(l => l.id === b.dataset.editleave);
        if (leave) openLeaveForm(state, leave);
    }));
    body.querySelectorAll('[data-profile]').forEach(b => b.addEventListener('click', () => go('employees', { uid: b.dataset.profile })));
}

/* ---------------- หลายวัน ---------------- */

const MARK = { ontime: '✓', late: 'ส', absent: 'ข' };

function drawRange(root, ctx, filterEmp, redraw) {
    const { state, go } = ctx;
    const engine = state.getEngine();
    const { from, to } = state.ui.range;
    const days = eachDay(from, to);
    // ช่วงยาวเกิน 1 เดือน → เริ่มที่ตารางสรุปรายคน (ตารางรายวันกว้างเกินไป)
    const layout = view.layout || (days.length > 31 ? 'summary' : 'matrix');
    const all = engine.people(from, to).filter(p => filterEmp(p.emp));
    const has = { late: 0, absent: 0, leave: 0 };
    all.forEach(p => { for (const k of Object.keys(has)) if (p.counts[k]) has[k]++; });
    const people = view.rangeStatus === 'all' ? all : all.filter(p => p.counts[view.rangeStatus] > 0);

    root.querySelector('#statusSeg').innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap">
        ${segmented([
            { value: 'all', label: `ทุกคน ${all.length}` },
            { value: 'late', label: `มีสาย ${has.late}` },
            { value: 'absent', label: `มีขาด ${has.absent}` },
            { value: 'leave', label: `มีลา ${has.leave}` }
        ], view.rangeStatus, 'rstatus')}
        ${segmented([{ value: 'matrix', label: 'รายวัน', icon: 'grid' }, { value: 'summary', label: 'สรุปรายคน', icon: 'list' }], layout, 'layout')}
      </div>`;
    onSegment(root, 'rstatus', v => { view.rangeStatus = v; redraw(); });
    onSegment(root, 'layout', v => { view.layout = v; redraw(); });

    const body = root.querySelector('#body');
    if (!people.length) {
        body.innerHTML = emptyState('grid', 'ไม่มีข้อมูลในช่วงนี้', 'ลองเลือกช่วงวันที่อื่น หรือปรับตัวกรอง');
        return;
    }
    if (layout === 'summary') drawSummary(body, engine, people);
    else drawMatrix(body, engine, people, days);
    body.querySelectorAll('tbody tr[data-uid]').forEach(tr => tr.addEventListener('dblclick', () => go('employees', { uid: tr.dataset.uid })));
}

function drawMatrix(body, engine, people, days) {
    const today = todayKey();
    const cell = r => {
        if (r.status === STATUS.LEAVE) return `<span class="mk mk-leave" title="${esc(formatDate(r.date))} ${esc(statusText(r))}">${esc(LEAVE_BY_KEY[r.leaveType].mark)}</span>`;
        if (r.status === STATUS.HOLIDAY) return '<span class="mk mk-holiday">·</span>';
        if (MARK[r.status]) return `<span class="mk mk-${r.status}" title="${esc(formatDate(r.date))} ${r.time ? shortTime(r.time) : ''} ${esc(statusText(r))}">${MARK[r.status]}</span>`;
        return '';
    };
    // แสดงเดือนเหนือวันที่ 1 ของแต่ละเดือน (ช่วงที่คาบหลายเดือน)
    const monthTag = (d, i) => (i === 0 || d.endsWith('-01')) ? `<span class="wd" style="color:var(--teal-700);font-weight:600">${['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'][+d.slice(5, 7) - 1]}</span>` : '<span class="wd">&nbsp;</span>';

    body.innerHTML = `
      <div class="chart-legend" style="padding:12px 16px 0;margin:0">
        <span class="lg"><span class="mk mk-ontime">✓</span>ตรงเวลา</span><span class="lg"><span class="mk mk-late">ส</span>สาย</span>
        <span class="lg"><span class="mk mk-absent">ข</span>ขาด</span><span class="lg"><span class="mk mk-leave">ป</span>ลา (ป/ก/พ/ร)</span>
        <span class="lg"><span class="mk mk-holiday">·</span>วันหยุด</span><span class="muted">· ดับเบิลคลิกชื่อเพื่อดูประวัติ</span></div>
      <div class="table-wrap" style="max-height: calc(100vh - 260px);margin-top:8px">
      <table class="matrix">
        <thead><tr>
          <th class="name-col">พนักงาน (${people.length})</th>
          ${days.map((d, i) => {
              const we = engine.holidayName(d);
              return `<th class="d ${we ? 'we' : ''} ${d === today ? 'today' : ''}" title="${esc(formatDate(d, { weekday: true }))}${we ? ' · ' + esc(we) : ''}">${monthTag(d, i)}<span class="wd">${THAI_DAYS_SHORT[weekday(d)]}</span>${+d.slice(8)}</th>`;
          }).join('')}
          <th class="sum first" title="ตรงเวลา">ตรง</th><th class="sum">สาย</th><th class="sum">ขาด</th><th class="sum">ลา</th>
        </tr></thead>
        <tbody>${people.map(p => `<tr data-uid="${esc(p.emp.uid)}">
            <td class="name-col"><div class="person">${avatar(p.emp, 26)}<div style="min-width:0"><div class="person-name">${esc(p.emp.name)}</div></div></div></td>
            ${p.records.map(r => `<td class="d ${engine.holidayName(r.date) ? 'we' : ''}">${cell(r)}</td>`).join('')}
            <td class="sum first" style="color:#076807">${fmtNum(p.counts.ontime) || ''}</td>
            <td class="sum" style="color:#8a5a00">${p.counts.late || ''}</td>
            <td class="sum" style="color:#a32727">${p.counts.absent || ''}</td>
            <td class="sum" style="color:#1d55bb">${p.counts.leave || ''}</td>
          </tr>`).join('')}</tbody>
      </table></div>`;
}

function drawSummary(body, engine, people) {
    body.innerHTML = `<div class="table-wrap" style="max-height: calc(100vh - 230px)"><table class="tbl">
      <thead><tr>
        <th>ชื่อ-นามสกุล</th><th>กอง/ฝ่าย</th><th class="c">วันทำงาน</th><th class="c">ตรงเวลา</th><th class="c">สาย</th><th class="c">สายรวม</th>
        <th class="c">ขาด</th><th class="c">ลา</th><th class="c">% มา</th><th class="c">เข้าเฉลี่ย</th><th style="min-width:120px">สัดส่วน</th>
      </tr></thead>
      <tbody>${people.map(p => {
          const c = p.counts;
          const rate = attendanceRate(c);
          return `<tr class="clickable" data-uid="${esc(p.emp.uid)}">
            <td><div class="person">${avatar(p.emp, 30)}<div style="min-width:0"><div class="person-name">${esc(p.emp.name)}</div><div class="person-meta">รหัส ${esc(p.emp.uid)}</div></div></div></td>
            <td class="ink2">${esc(p.emp.dept || '—')}</td>
            <td class="c num">${c.total}</td>
            <td class="c num" style="color:#076807;font-weight:600">${c.ontime}</td>
            <td class="c num" style="color:#8a5a00;font-weight:600">${c.late || '<span class="muted">0</span>'}</td>
            <td class="c num muted">${c.lateMinutes ? esc(durationLabel(c.lateMinutes)) : ''}</td>
            <td class="c num" style="color:#a32727;font-weight:600">${c.absent || '<span class="muted">0</span>'}</td>
            <td class="c num" style="color:#1d55bb;font-weight:600">${c.leave || '<span class="muted">0</span>'}</td>
            <td class="c num"><b>${rate === null ? '—' : rate + '%'}</b></td>
            <td class="c num">${p.avgArrival !== null ? minutesToLabel(p.avgArrival) : '—'}</td>
            <td>${ratioBar({ ontime: c.ontime, late: c.late, absent: c.absent, leave: c.leave })}</td>
          </tr>`;
      }).join('')}</tbody></table></div>`;
    body.querySelectorAll('tbody tr[data-uid]').forEach(tr => tr.addEventListener('click', () => tr.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))));
}
