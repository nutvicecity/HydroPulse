/**
 * หน้า "ปฏิทินวันหยุด" — คลิกวันเพื่อกำหนด/แก้ไขวันหยุด
 */
import { icon } from '../ui/icons.js';
import { esc, modal, toast, confirmDialog } from '../ui/dom.js';
import { fixedPublicHolidays } from '../core/model.js';
import { eachDay, monthRange, formatMonth, formatDate, weekday, todayKey, addMonths, monthKey, THAI_DAYS_SHORT } from '../core/dates.js';

let month = '';

export function render(root, { state }) {
    const db = state.getDb();
    const engine = state.getEngine();
    if (!month) month = monthKey(engine.latestDataDate() || todayKey());
    const year = month.slice(0, 4);
    const { from, to } = monthRange(month);
    const days = eachDay(from, to);
    const lead = (weekday(from) + 6) % 7;           // เริ่มสัปดาห์วันจันทร์
    const today = todayKey();
    const holidays = new Map(db.holidays.map(h => [h.date, h.name]));
    const yearList = db.holidays.filter(h => h.date.startsWith(year)).sort((a, b) => a.date.localeCompare(b.date));
    const order = [1, 2, 3, 4, 5, 6, 0];

    root.innerHTML = `
      <header class="page-head">
        <div><h1>ปฏิทินวันหยุด</h1><div class="sub">วันหยุดจะไม่นับเป็นวันทำงาน (ไม่มี "ขาด" ในวันนั้น) · วันทำงานปกติ: ${db.settings.workDays.slice().sort().map(d => THAI_DAYS_SHORT[d]).join(' ')}</div></div>
        <div class="head-actions">
          <button class="btn btn-ghost" id="fixed">${icon('sparkle', 16)}เพิ่มวันหยุดราชการปี ${+year + 543}</button>
          <button class="btn btn-primary" id="add">${icon('plus', 16)}เพิ่มวันหยุด</button>
        </div>
      </header>

      <div class="grid grid-main">
        <div class="card">
          <div class="card-head">
            <div class="stepper">
              <button class="icon-btn" data-m="-1">${icon('chevronLeft', 18)}</button>
              <span style="min-width:150px;text-align:center;font-weight:600">${esc(formatMonth(month))}</span>
              <button class="icon-btn" data-m="1">${icon('chevronRight', 18)}</button>
            </div>
            <button class="btn btn-text btn-sm" id="today">เดือนนี้</button>
          </div>
          <div class="cal">
            ${order.map(d => `<div class="cal-h">${THAI_DAYS_SHORT[d]}</div>`).join('')}
            ${Array.from({ length: lead }, () => '<div class="cal-d out"></div>').join('')}
            ${days.map(d => {
                const hol = holidays.get(d);
                const weekend = !db.settings.workDays.includes(weekday(d));
                const people = engine.scans[d] ? Object.keys(engine.scans[d]).length : 0;
                return `<div class="cal-d ${weekend ? 'weekend' : ''} ${hol ? 'holiday' : ''} ${d === today ? 'today' : ''}" data-date="${d}" title="คลิกเพื่อ${hol ? 'แก้ไข' : 'ตั้งเป็น'}วันหยุด">
                  <span class="cal-n">${+d.slice(8)}</span>
                  ${hol ? `<span class="cal-hol">${esc(hol)}</span>` : ''}
                  ${people ? `<span class="cal-data"><span class="dot"></span>สแกน ${people} คน</span>` : ''}
                </div>`;
            }).join('')}
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>${icon('calendar', 18)}วันหยุดปี ${+year + 543}</h3><span class="tag">${yearList.length} วัน</span></div>
          ${yearList.length ? `<ul class="list-plain scroll-y" style="max-height:560px">${yearList.map(h => `<li>
              <div style="width:96px" class="nowrap ink2">${esc(formatDate(h.date))}</div>
              <div class="grow">${esc(h.name)}</div>
              <button class="icon-btn" data-edit="${h.date}" title="แก้ไข">${icon('edit', 15)}</button>
              <button class="icon-btn danger" data-del="${h.date}" title="ลบ">${icon('trash', 15)}</button></li>`).join('')}</ul>`
            : `<div class="rank-empty">ยังไม่มีวันหยุดในปีนี้<br>กด "เพิ่มวันหยุดราชการ" เพื่อเพิ่มวันที่ตายตัว แล้วเพิ่มวันหยุดทางจันทรคติ (มาฆบูชา วิสาขบูชา ฯลฯ) และวันหยุดชดเชยตามประกาศ</div>`}
        </div>
      </div>`;

    const rerender = () => render(root, { state });
    root.querySelectorAll('[data-m]').forEach(b => b.addEventListener('click', () => { month = addMonths(month, +b.dataset.m); rerender(); }));
    root.querySelector('#today').addEventListener('click', () => { month = monthKey(todayKey()); rerender(); });
    root.querySelectorAll('.cal-d[data-date]').forEach(c => c.addEventListener('click', () => editHoliday(state, c.dataset.date)));
    root.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => editHoliday(state, b.dataset.edit)));
    root.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
        const h = db.holidays.find(x => x.date === b.dataset.del);
        if (await confirmDialog({ title: 'ลบวันหยุด?', message: `${esc(formatDate(h.date))} — ${esc(h.name)}`, confirmLabel: 'ลบ', danger: true })) {
            state.mutate(d => { d.holidays = d.holidays.filter(x => x.date !== h.date); });
        }
    }));
    root.querySelector('#add').addEventListener('click', () => editHoliday(state, ''));
    root.querySelector('#fixed').addEventListener('click', () => addFixed(state, +year));
}

async function editHoliday(state, date) {
    const db = state.getDb();
    const existing = db.holidays.find(h => h.date === date);
    const res = await modal({
        title: existing ? 'แก้ไขวันหยุด' : 'เพิ่มวันหยุด',
        size: 'sm',
        body: `<form class="form-grid" id="hForm" style="grid-template-columns:1fr">
            <div class="field"><label>วันที่</label><input type="date" class="input" name="date" value="${esc(date || todayKey())}"></div>
            <div class="field"><label>ชื่อวันหยุด</label><input class="input" name="name" value="${esc(existing ? existing.name : '')}" placeholder="เช่น วันหยุดชดเชย / วันหยุดพิเศษ" autofocus></div>
          </form>`,
        footerLeft: existing ? `<button type="button" class="btn btn-ghost" data-remove style="color:#b02a2a">${icon('trash', 15)}ลบ</button>` : '',
        actions: [
            { label: 'ยกเลิก', kind: 'ghost', value: null },
            {
                label: 'บันทึก', kind: 'primary', icon: 'check', onClick: root => {
                    const f = root.querySelector('#hForm');
                    if (!f.date.value) return false;
                    return { date: f.date.value, name: f.name.value.trim() || 'วันหยุด' };
                }
            }
        ],
        onMount(root, close) {
            root.querySelector('[data-remove]')?.addEventListener('click', () => close('remove'));
        }
    });
    if (!res) return;
    state.mutate(d => {
        d.holidays = d.holidays.filter(h => h.date !== date && (res === 'remove' || h.date !== res.date));
        if (res !== 'remove') d.holidays.push(res);
    });
    toast(res === 'remove' ? 'ลบวันหยุดแล้ว' : `ตั้ง ${formatDate(res.date)} เป็นวันหยุดแล้ว`);
}

async function addFixed(state, year) {
    const db = state.getDb();
    const list = fixedPublicHolidays(year).filter(h => !db.holidays.some(x => x.date === h.date));
    if (!list.length) return toast('มีวันหยุดราชการที่วันที่ตายตัวของปีนี้ครบแล้ว', 'info');
    const ok = await confirmDialog({
        title: `เพิ่มวันหยุดราชการปี ${year + 543}`,
        message: `จะเพิ่ม ${list.length} วัน: ${list.map(h => `${esc(formatDate(h.date))} ${esc(h.name)}`).join(', ')}<br><br>
                  <span class="muted">วันหยุดทางจันทรคติและวันหยุดชดเชยเปลี่ยนทุกปี — เพิ่มเองตามประกาศของทางราชการ</span>`,
        confirmLabel: `เพิ่ม ${list.length} วัน`
    });
    if (!ok) return;
    state.mutate(d => { d.holidays.push(...list); });
    toast(`เพิ่มวันหยุด ${list.length} วันแล้ว`);
}
