/**
 * ตัวเลือกช่วงเวลาที่ใช้ร่วมกันระหว่างหน้า "ภาพรวม" และ "การลงเวลา"
 *   - วันเดียว: เลื่อนวันก่อนหน้า/ถัดไป (ข้ามไปวันที่มีข้อมูล) หรือเลือกวันที่เอง
 *   - หลายวัน: ช่วงสำเร็จรูป หรือกำหนด ตั้งแต่–ถึง เอง
 * ค่าที่เลือกเก็บใน state.ui (จำข้ามหน้า)
 */
import { icon } from './icons.js';
import { esc } from './dom.js';
import { monthKey, monthRange, addMonths, formatDate, formatRange, todayKey, isDateKey } from '../core/dates.js';

export const PRESETS = [
    { value: 'last7', label: '7 วันทำการล่าสุด' },
    { value: 'last30', label: '30 วันทำการล่าสุด' },
    { value: 'month', label: 'เดือนนี้' },
    { value: 'prevMonth', label: 'เดือนก่อน' },
    { value: 'all', label: 'ข้อมูลทั้งหมด' },
    { value: 'custom', label: 'กำหนดเอง' }
];

/** คำนวณช่วงวันที่ของ preset จากวันที่ที่มีข้อมูล */
export function presetRange(preset, dataDates) {
    const last = dataDates[dataDates.length - 1] || todayKey();
    const first = dataDates[0] || last;
    const back = n => dataDates[Math.max(0, dataDates.length - n)] || last;
    switch (preset) {
        case 'last7': return { from: back(7), to: last };
        case 'last30': return { from: back(30), to: last };
        case 'month': return { from: monthRange(monthKey(last)).from, to: last };
        case 'prevMonth': return monthRange(addMonths(monthKey(last), -1));
        case 'all': return { from: first, to: last };
        default: return null;
    }
}

/** เตรียมค่าเริ่มต้นใน state.ui */
export function ensurePeriod(ui, engine) {
    if (!ui.view) ui.view = 'day';
    if (!ui.date) ui.date = engine.latestDataDate() || todayKey();
    if (!ui.range) ui.range = { preset: 'month', ...presetRange('month', engine.dataDates) };
    if (ui.range.preset !== 'custom') Object.assign(ui.range, presetRange(ui.range.preset, engine.dataDates));
    return ui;
}

/** วันที่มีข้อมูลในช่วง */
export function datesIn(engine, from, to) {
    return engine.dataDates.filter(d => d >= from && d <= to);
}

export function periodLabel(ui, engine) {
    if (ui.view === 'day') return formatDate(ui.date, { weekday: true, long: true });
    const n = datesIn(engine, ui.range.from, ui.range.to).length;
    return `${formatRange(ui.range.from, ui.range.to)} · ${n} วันทำการที่มีข้อมูล`;
}

export function periodControl(ui) {
    const dayCtl = `
      <div class="stepper">
        <button class="icon-btn" data-pstep="-1" title="วันที่มีข้อมูลก่อนหน้า">${icon('chevronLeft', 18)}</button>
        <input type="date" class="input" data-p="date" value="${esc(ui.date)}">
        <button class="icon-btn" data-pstep="1" title="วันที่มีข้อมูลถัดไป">${icon('chevronRight', 18)}</button>
      </div>`;
    const rangeCtl = `
      <select class="input" data-p="preset" style="width:auto">${PRESETS.map(p =>
          `<option value="${p.value}" ${p.value === ui.range.preset ? 'selected' : ''}>${p.label}</option>`).join('')}</select>
      <div class="stepper">
        <input type="date" class="input" data-p="from" value="${esc(ui.range.from)}" title="ตั้งแต่วันที่">
        <span class="muted">–</span>
        <input type="date" class="input" data-p="to" value="${esc(ui.range.to)}" title="ถึงวันที่">
      </div>`;
    return `<div class="period">
        <div class="seg" data-pview>
          <button type="button" class="seg-btn ${ui.view === 'day' ? 'on' : ''}" data-view="day">${icon('clock', 15)}วันเดียว</button>
          <button type="button" class="seg-btn ${ui.view === 'range' ? 'on' : ''}" data-view="range">${icon('calendar', 15)}หลายวัน</button>
        </div>
        ${ui.view === 'day' ? dayCtl : rangeCtl}
      </div>`;
}

/** ผูกเหตุการณ์ — onChange() ถูกเรียกเมื่อค่าเปลี่ยน (ให้หน้าวาดใหม่) */
export function bindPeriod(root, ui, engine, onChange) {
    const box = root.querySelector('.period');
    if (!box) return;
    box.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
        if (ui.view === b.dataset.view) return;
        ui.view = b.dataset.view;
        onChange();
    }));
    box.querySelectorAll('[data-pstep]').forEach(b => b.addEventListener('click', () => {
        const step = +b.dataset.pstep;
        const dates = engine.dataDates;
        const next = step > 0 ? dates.find(d => d > ui.date) : [...dates].reverse().find(d => d < ui.date);
        if (next) { ui.date = next; onChange(); }
    }));
    const date = box.querySelector('[data-p=date]');
    date?.addEventListener('change', () => { if (isDateKey(date.value)) { ui.date = date.value; onChange(); } });
    const preset = box.querySelector('[data-p=preset]');
    preset?.addEventListener('change', () => {
        const r = presetRange(preset.value, engine.dataDates);
        ui.range = { preset: preset.value, ...(r || { from: ui.range.from, to: ui.range.to }) };
        onChange();
    });
    ['from', 'to'].forEach(k => {
        const inp = box.querySelector(`[data-p=${k}]`);
        inp?.addEventListener('change', () => {
            if (!isDateKey(inp.value)) return;
            const r = { ...ui.range, preset: 'custom', [k]: inp.value };
            if (r.from > r.to) [r.from, r.to] = [r.to, r.from];
            ui.range = r;
            onChange();
        });
    });
}
