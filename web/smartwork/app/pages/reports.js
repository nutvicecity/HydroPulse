/**
 * หน้า "รายงาน" — ส่งออก Excel / PDF
 */
import { icon } from '../ui/icons.js';
import { esc, employeePicker, toast } from '../ui/dom.js';
import { formatMonth, formatRange, monthKey, monthRange, todayKey, formatDate, isDateKey } from '../core/dates.js';
import { exportDaily, exportSummary, exportPersonReport, exportLegacy } from '../export/reports.js';

const sel = { daily: '', summary: null, legacy: null, person: null, uid: '' };

/** ตัวเลือกช่วงวันที่: เดือน หรือ กำหนดเอง */
function rangePicker(id, months, value) {
    const v = value || { mode: 'month', month: months[0], from: '', to: '' };
    return `<div class="range" data-range="${id}">
        <div class="seg" style="margin-bottom:8px">
          <button type="button" class="seg-btn ${v.mode === 'month' ? 'on' : ''}" data-mode="month">รายเดือน</button>
          <button type="button" class="seg-btn ${v.mode === 'custom' ? 'on' : ''}" data-mode="custom">กำหนดช่วงเอง</button>
        </div>
        <div data-show="month" ${v.mode === 'month' ? '' : 'hidden'}>
          <select class="input" data-f="month">${months.map(m => `<option value="${m}" ${m === v.month ? 'selected' : ''}>${esc(formatMonth(m))}</option>`).join('')}</select>
        </div>
        <div data-show="custom" style="display:${v.mode === 'custom' ? 'grid' : 'none'};grid-template-columns:1fr 1fr;gap:8px">
          <input type="date" class="input" data-f="from" value="${esc(v.from)}" title="ตั้งแต่">
          <input type="date" class="input" data-f="to" value="${esc(v.to)}" title="ถึง">
        </div>
      </div>`;
}

function bindRange(root, id, onChange) {
    const box = root.querySelector(`[data-range="${id}"]`);
    const read = () => {
        const mode = box.querySelector('.seg-btn.on').dataset.mode;
        const month = box.querySelector('[data-f=month]').value;
        let from = box.querySelector('[data-f=from]').value;
        let to = box.querySelector('[data-f=to]').value;
        if (from && to && from > to) [from, to] = [to, from];
        return { mode, month, from, to };
    };
    box.querySelectorAll('.seg-btn').forEach(b => b.addEventListener('click', () => {
        box.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('on', x === b));
        box.querySelector('[data-show=month]').hidden = b.dataset.mode !== 'month';
        box.querySelector('[data-show=custom]').style.display = b.dataset.mode === 'custom' ? 'grid' : 'none';
        onChange(read());
    }));
    box.querySelectorAll('select, input').forEach(i => i.addEventListener('change', () => onChange(read())));
    return read;
}

/** แปลงค่าที่เลือก → { from, to } หรือ null */
function resolve(v) {
    if (!v) return null;
    if (v.mode === 'month') return v.month ? monthRange(v.month) : null;
    if (!isDateKey(v.from) || !isDateKey(v.to)) return null;
    return { from: v.from, to: v.to };
}

export function render(root, { state }) {
    const engine = state.getEngine();
    const months = [...new Set(engine.dataDates.map(monthKey))].sort().reverse();
    if (!months.length) months.push(monthKey(todayKey()));
    if (!sel.daily) sel.daily = engine.latestDataDate() || todayKey();

    const card = (id, ic, title, text, controls, buttons, extra = '') => `
      <div class="card report-card ${extra}" data-card="${id}">
        <div style="display:flex;gap:14px;align-items:flex-start">
          <div class="rc-ic">${icon(ic, 22)}</div>
          <div><h3>${title}</h3><p>${text}</p></div>
        </div>
        ${controls}
        <div class="muted" style="font-size:12.5px" data-preview></div>
        <div class="rc-actions">${buttons}</div>
      </div>`;
    const btns = (id, formats = ['xlsx', 'pdf']) => formats.map(f =>
        `<button class="btn ${f === 'xlsx' ? 'btn-soft' : 'btn-ghost'}" data-export="${id}" data-format="${f}">${icon(f === 'xlsx' ? 'sheet' : 'pdf', 16)}${f === 'xlsx' ? 'Excel' : 'PDF'}</button>`).join('');

    root.innerHTML = `
      <header class="page-head"><div><h1>รายงาน</h1><div class="sub">ส่งออกเป็น Excel (.xlsx) หรือ PDF พร้อมโลโก้หน่วยงาน</div></div></header>
      ${!engine.dataDates.length ? `<div class="banner banner-warn">${icon('info', 18)}<div>ยังไม่มีข้อมูลการสแกน — นำเข้าไฟล์ก่อนจึงจะได้รายงานที่มีข้อมูล</div></div>` : ''}
      <div class="grid grid-2" style="align-items:stretch">
        ${card('summary', 'report', 'สรุปรายเดือน / ช่วงวันที่',
            'สรุปรายคน: ตรงเวลา สาย ขาด ลาแต่ละประเภท % มาทำงาน และเวลาเข้าเฉลี่ย พร้อมตารางสัญลักษณ์รายวันแบบมีสี',
            rangePicker('summary', months, sel.summary), btns('summary'))}
        ${card('legacy', 'sheet', 'ตารางลงเวลา (แบบฟอร์มเดิม)',
            'รูปแบบเดียวกับแบบฟอร์มของหน่วยงาน (ตารางลงเวลา2569.xlsx): Device No. · Name · วันที่ 1–31 · สรุป ป่วย/กิจ/พักผ่อน/สาย/ขาดฯ/ราชการ พร้อมสูตร COUNTIF — เดือนละ 1 ชีต',
            rangePicker('legacy', months, sel.legacy), btns('legacy', ['xlsx']), 'legacy')}
        ${card('daily', 'clock', 'รายงานประจำวัน',
            'รายชื่อทุกคนของวันที่เลือก พร้อมเวลาเข้า สถานะ และหมายเหตุ',
            `<input type="date" class="input" id="dailyDate" value="${esc(sel.daily)}">`, btns('daily'))}
        ${card('person', 'user', 'รายงานรายบุคคล',
            'ประวัติการลงเวลาของพนักงาน 1 คน พร้อมสรุปและช่องลงชื่อผู้ตรวจสอบ',
            `<div id="personPick"></div>${rangePicker('person', months, sel.person)}`, btns('person'))}
      </div>`;

    const preview = (id, text) => { root.querySelector(`[data-card="${id}"] [data-preview]`).textContent = text; };
    const describe = (id, r) => {
        if (!r) return preview(id, 'กรุณาเลือกช่วงวันที่');
        const days = engine.dataDates.filter(d => d >= r.from && d <= r.to).length;
        preview(id, `${formatRange(r.from, r.to)} · มีข้อมูลสแกน ${days} วัน`);
    };

    const readers = {};
    ['summary', 'legacy', 'person'].forEach(id => {
        readers[id] = bindRange(root, id, v => { sel[id] = v; describe(id, resolve(v)); });
        sel[id] = sel[id] || readers[id]();
        describe(id, resolve(sel[id]));
    });
    const dailyInput = root.querySelector('#dailyDate');
    const describeDaily = () => preview('daily', engine.dataDateSet.has(sel.daily)
        ? formatDate(sel.daily, { weekday: true, long: true })
        : `${formatDate(sel.daily)} · ยังไม่มีไฟล์สแกนของวันนี้`);
    dailyInput.addEventListener('change', () => { sel.daily = dailyInput.value; describeDaily(); });
    describeDaily();

    const picker = employeePicker(root.querySelector('#personPick'), {
        employees: engine.employees, value: sel.uid, placeholder: 'เลือกพนักงาน…', onChange: uid => { sel.uid = uid; }
    });

    root.querySelectorAll('[data-export]').forEach(b => b.addEventListener('click', async () => {
        const id = b.dataset.export;
        const format = b.dataset.format;
        b.disabled = true;
        try {
            if (id === 'daily') {
                if (!isDateKey(sel.daily)) return toast('กรุณาเลือกวันที่', 'error');
                await exportDaily(state, sel.daily, format);
                return;
            }
            const r = resolve(sel[id]);
            if (!r) return toast('กรุณาเลือกช่วงวันที่ให้ครบ', 'error');
            if (id === 'summary') await exportSummary(state, r.from, r.to, format);
            if (id === 'legacy') await exportLegacy(state, r.from, r.to);
            if (id === 'person') {
                const emp = engine.byUid.get(picker.value);
                if (!emp) { picker.focus(); return toast('กรุณาเลือกพนักงาน', 'error'); }
                await exportPersonReport(state, emp, r.from, r.to, format);
            }
        } finally {
            b.disabled = false;
        }
    }));
}
