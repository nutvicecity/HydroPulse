/**
 * หน้า "ภาพรวม" — ดูวันเดียว หรือหลายวัน (ช่วงวันที่): สรุปตัวเลข, กราฟรายวัน, อันดับ
 */
import { icon } from '../ui/icons.js';
import { esc, avatar, fmtNum, emptyState } from '../ui/dom.js';
import { stackedBars } from '../ui/chart.js';
import { attendanceRate, emptyCounts } from '../core/attendance.js';
import { unknownUids } from '../core/model.js';
import { formatDate, formatMonth, formatRange, monthKey, monthRange, minutesToLabel, durationLabel } from '../core/dates.js';
import { ensurePeriod, periodControl, bindPeriod, periodLabel, datesIn } from '../ui/period.js';

export function render(root, { go, state }) {
    const db = state.getDb();
    const engine = state.getEngine();
    const ui = state.ui;

    // ยังไม่มีข้อมูล → หน้าต้อนรับ
    if (!db.employees.length || !engine.dataDates.length) {
        root.innerHTML = welcome(db, engine);
        root.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
        return;
    }

    ensurePeriod(ui, engine);
    const single = ui.view === 'day';
    const date = ui.date;
    const from = single ? monthRange(monthKey(date)).from : ui.range.from;
    const to = single ? date : ui.range.to;
    const rangeDates = datesIn(engine, ui.range.from, ui.range.to);

    // ตัวเลข: วันเดียว = คน, หลายวัน = คน-วัน (รวมทุกวันในช่วง)
    const counts = single ? engine.dayCounts(date) : sumCounts(engine, rangeDates);
    const rate = attendanceRate(counts);
    const boards = engine.leaderboards(from, to, 8);
    const trendDates = single
        ? engine.dataDates.filter(d => d <= date).slice(-30)
        : rangeDates;
    const unknown = unknownUids(engine.scans, db.employees);
    const pct = v => counts.total ? Math.round((v / counts.total) * 100) : 0;
    const unit = single ? 'คน' : 'คน-วัน';
    const boardHint = single ? `${formatMonth(monthKey(date))} ถึงวันที่เลือก` : formatRange(from, to);
    const noData = single ? !engine.dataDateSet.has(date) : !rangeDates.length;

    root.innerHTML = `
      <header class="page-head">
        <div>
          <h1>ภาพรวม</h1>
          <div class="sub">${esc(periodLabel(ui, engine))}</div>
        </div>
        <div class="head-actions">
          ${periodControl(ui)}
          <button class="btn btn-primary" data-go="import">${icon('upload', 16)}นำเข้าไฟล์สแกน</button>
        </div>
      </header>

      ${unknown.length ? `<div class="banner banner-warn">${icon('alert', 20)}
          <div><b>พบรหัสบัตร ${unknown.length} รหัสที่ยังไม่มีชื่อพนักงาน</b> — การสแกนของรหัสเหล่านี้จะยังไม่ถูกนับ</div>
          <button class="btn btn-sm btn-ghost" data-go="import">ตรวจสอบ</button></div>` : ''}
      ${noData ? `<div class="banner banner-info">${icon('info', 20)}<div>${single
          ? `ยังไม่มีไฟล์สแกนของ${engine.holidayName(date) ? ` ${esc(engine.holidayName(date))}` : 'วันที่'} ${esc(formatDate(date))}`
          : 'ไม่มีไฟล์สแกนในช่วงวันที่ที่เลือก'}</div></div>` : ''}

      <section class="kpis">
        <div class="kpi hero">
          <div class="kpi-top"><span>มาทำงาน</span><span class="kpi-ic">${icon('trend', 17)}</span></div>
          <div class="kpi-val">${rate === null ? '—' : rate + '%'}</div>
          <div class="kpi-foot">${fmtNum(counts.ontime + counts.late)} จาก ${fmtNum(counts.ontime + counts.late + counts.absent)} ${single ? 'คนที่ต้องมา' : 'คน-วันที่ต้องมา'}</div>
        </div>
        ${kpi('ontime', 'ตรงเวลา', 'check', counts.ontime, pct(counts.ontime), unit)}
        ${kpi('late', 'มาสาย', 'timer', counts.late, pct(counts.late), counts.late ? `รวม ${durationLabel(counts.lateMinutes)}` : unit)}
        ${kpi('absent', 'ขาด / ไม่สแกน', 'userX', counts.absent, pct(counts.absent), unit)}
        ${kpi('leave', 'ลา / ไปราชการ', 'leave', counts.leave, pct(counts.leave), unit)}
      </section>

      <section class="grid grid-main">
        <div class="card">
          <div class="card-head">
            <h3>${icon('trend', 18)}${single ? `แนวโน้ม ${trendDates.length} วันทำการล่าสุด` : `รายวัน ${trendDates.length} วันทำการในช่วงที่เลือก`}</h3>
            <span class="hint">คลิกที่แท่งเพื่อดูวันนั้น</span>
          </div>
          <div id="trend"></div>
        </div>
        <div class="card">
          <div class="card-head">
            <h3>${icon('sun', 18)}${single ? 'มาเช้าที่สุดวันนี้' : 'เวลาเข้าเฉลี่ยเร็วที่สุด'}</h3>
            <button class="btn btn-text btn-sm" data-go="attendance">ดูทั้งหมด</button>
          </div>
          ${single ? earliestToday(engine, date) : earliestAvg(boards.early)}
        </div>
      </section>

      <section class="grid grid-3 mt">
        ${board('มาเช้าเป็นประจำ', 'sun', boards.early, p => `${minutesToLabel(p.avgArrival)}<small>เฉลี่ย</small>`, `เวลาเข้าเฉลี่ย ${boardHint}`)}
        ${board('มาสายบ่อย', 'timer', boards.late, p => `${p.counts.late}<small>ครั้ง</small>`, boardHint)}
        ${board('ขาดบ่อย', 'userX', boards.absent, p => `${p.counts.absent}<small>วัน</small>`, boardHint)}
      </section>`;

    const rerender = () => render(root, { go, state });
    bindPeriod(root, ui, engine, rerender);

    const trendHost = root.querySelector('#trend');
    const drawTrend = () => stackedBars(trendHost, trendDates.map(d => {
        const c = engine.dayCounts(d);
        return {
            key: d,
            label: `${+d.slice(8)}/${+d.slice(5, 7)}`,
            title: formatDate(d, { weekday: true }),
            values: { ontime: c.ontime, late: c.late, absent: c.absent, leave: c.leave }
        };
    }), { selected: single ? date : '', onSelect: d => { ui.date = d; ui.view = 'day'; rerender(); } });
    drawTrend();

    root.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
    root.querySelectorAll('[data-uid]').forEach(li => li.addEventListener('click', () => go('employees', { uid: li.dataset.uid })));

    const ro = new ResizeObserver(() => drawTrend());
    ro.observe(trendHost);
    return () => ro.disconnect();
}

/** รวมสถิติทุกวันในช่วง (หน่วย คน-วัน) */
function sumCounts(engine, dates) {
    const total = emptyCounts();
    dates.forEach(d => {
        const c = engine.dayCounts(d);
        Object.keys(total).forEach(k => { total[k] += c[k]; });
    });
    return total;
}

function earliestAvg(list) {
    if (!list.length) return '<div class="rank-empty">ยังไม่มีการสแกนในช่วงนี้</div>';
    return `<ol class="rank">${list.map((p, i) => `<li data-uid="${esc(p.emp.uid)}"><span class="pos">${i + 1}</span>${avatar(p.emp, 30)}
        <div class="grow" style="min-width:0"><div class="person-name">${esc(p.emp.name)}</div><div class="person-meta">มา ${p.presentDays} วัน · เร็วสุด ${minutesToLabel(p.earliest)}</div></div>
        <span class="val">${minutesToLabel(p.avgArrival)}</span></li>`).join('')}</ol>`;
}

function kpi(cls, label, ic, value, pct, extra = '') {
    return `<div class="kpi k-${cls}">
        <div class="kpi-top"><span>${label}</span><span class="kpi-ic">${icon(ic, 17)}</span></div>
        <div class="kpi-val">${fmtNum(value)}<small>${pct}%</small></div>
        <div class="kpi-foot">${extra || '&nbsp;'}</div>
    </div>`;
}

function earliestToday(engine, date) {
    const list = engine.day(date)
        .filter(r => r.time && (r.status === 'ontime' || r.status === 'late'))
        .sort((a, b) => a.time.localeCompare(b.time))
        .slice(0, 8);
    if (!list.length) return '<div class="rank-empty">ยังไม่มีการสแกนในวันนี้</div>';
    return `<ol class="rank">${list.map((r, i) => {
        const emp = engine.byUid.get(r.uid);
        return `<li data-uid="${esc(r.uid)}"><span class="pos">${i + 1}</span>${avatar(emp, 30)}
            <div class="person-name grow">${esc(r.name)}</div><span class="val">${r.time.slice(0, 5)}</span></li>`;
    }).join('')}</ol>`;
}

function board(title, ic, list, valueFn, hint) {
    return `<div class="card">
        <div class="card-head"><h3>${icon(ic, 18)}${title}</h3><span class="hint">${esc(hint)}</span></div>
        ${list.length ? `<ol class="rank">${list.map((p, i) => `
            <li data-uid="${esc(p.emp.uid)}"><span class="pos">${i + 1}</span>${avatar(p.emp, 30)}
              <div class="grow" style="min-width:0"><div class="person-name">${esc(p.emp.name)}</div>
              <div class="person-meta">${esc(p.emp.dept || '—')}</div></div>
              <span class="val">${valueFn(p)}</span></li>`).join('')}</ol>`
            : '<div class="rank-empty">ไม่มีรายการในเดือนนี้ 🎉</div>'}
    </div>`;
}

function welcome(db, engine) {
    const hasEmp = db.employees.length > 0;
    const hasData = engine.dataDates.length > 0;
    return `
      <header class="page-head"><div><h1>ยินดีต้อนรับสู่ SmartWork</h1>
        <div class="sub">ระบบบันทึกเวลาเข้างาน ${esc(db.settings.orgName)}</div></div></header>
      <div class="card welcome">
        <div>
          <h2>เริ่มต้นใช้งานใน 3 ขั้นตอน</h2>
          <p>เพิ่มรายชื่อพนักงาน นำเข้าไฟล์จากเครื่องสแกนลายนิ้วมือ แล้วระบบจะคำนวณ ตรงเวลา / สาย / ขาด / ลา ให้อัตโนมัติ
             พร้อมส่งออกรายงาน Excel และ PDF</p>
        </div>
        <div class="steps">
          <div class="step ${hasEmp ? 'done' : ''}"><span class="step-n">${hasEmp ? '✓' : '1'}</span>
            <div><b>เพิ่มรายชื่อพนักงาน</b><div class="muted">${hasEmp ? `มีแล้ว ${db.employees.length} คน` : 'กรอกทีละคน หรือนำเข้าจาก Excel'}</div></div>
            <button class="btn btn-sm ${hasEmp ? 'btn-ghost' : 'btn-primary'}" data-go="employees">${hasEmp ? 'จัดการ' : 'เพิ่ม'}</button></div>
          <div class="step ${hasData ? 'done' : ''}"><span class="step-n">${hasData ? '✓' : '2'}</span>
            <div><b>นำเข้าไฟล์สแกน (.csv)</b><div class="muted">${hasData ? `มีข้อมูล ${engine.dataDates.length} วัน` : 'ไฟล์ HisGLog_xxxx_YYYYMMDD.csv จากเครื่องสแกน'}</div></div>
            <button class="btn btn-sm ${!hasData && hasEmp ? 'btn-primary' : 'btn-ghost'}" data-go="import">นำเข้า</button></div>
          <div class="step"><span class="step-n">3</span>
            <div><b>ตั้งวันหยุดและเวลาเข้างาน</b><div class="muted">ค่าเริ่มต้น เข้างาน ${esc(db.settings.workStart)} น. วันจันทร์–ศุกร์</div></div>
            <button class="btn btn-sm btn-ghost" data-go="calendar">ปฏิทิน</button></div>
        </div>
      </div>`;
}
