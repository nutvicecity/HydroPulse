/**
 * หน้า "การลา" — บันทึก ลาป่วย / ลากิจ / ลาพักผ่อน / ไปราชการ เป็นช่วงวันที่
 */
import { icon } from '../ui/icons.js';
import { esc, avatar, modal, confirmDialog, toast, employeePicker, formValues, showErrors, matchText, emptyState, segmented, onSegment } from '../ui/dom.js';
import { LEAVE_TYPES, LEAVE_BY_KEY, newId } from '../core/model.js';
import { eachDay, formatRange, formatMonth, monthKey, todayKey, isDateKey } from '../core/dates.js';

const view = { year: '', type: 'all', q: '' };

/** จำนวนวันทำการในช่วงลา (ไม่นับวันหยุด) */
export function leaveWorkDays(engine, from, to) {
    return eachDay(from, to).filter(d => !engine.holidayName(d)).length;
}

/**
 * ฟอร์มเพิ่ม/แก้ไขการลา
 * @param state โมดูล state
 * @param leave ข้อมูลเดิม (มี id = แก้ไข) หรือค่าเริ่มต้น { uid, from, to }
 */
export async function openLeaveForm(state, leave = {}) {
    const db = state.getDb();
    const engine = state.getEngine();
    const editing = !!leave.id;
    const employees = engine.employees.filter(e => e.active || e.uid === leave.uid);
    const today = todayKey();
    let picker;

    const body = `
      <form class="form-grid" id="leaveForm" autocomplete="off">
        <div class="field span-2"><label>พนักงาน</label><div id="empPick"></div><input type="hidden" name="uid"></div>
        <div class="field span-2"><label>ประเภท</label>
          <div class="seg" id="typeSeg">${LEAVE_TYPES.map(t => `<button type="button" class="seg-btn ${t.key === (leave.type || 'sick') ? 'on' : ''}" data-value="${t.key}">${t.label}</button>`).join('')}</div>
          <input type="hidden" name="type" value="${esc(leave.type || 'sick')}">
        </div>
        <div class="field"><label>ตั้งแต่วันที่</label><input type="date" class="input" name="from" value="${esc(leave.from || today)}"></div>
        <div class="field"><label>ถึงวันที่</label><input type="date" class="input" name="to" value="${esc(leave.to || leave.from || today)}"></div>
        <div class="field span-2"><div class="help" id="dayCount"></div></div>
        <div class="field span-2"><label>รายละเอียด (ไม่บังคับ)</label><input class="input" name="note" value="${esc(leave.note || '')}" placeholder="เช่น ไปอบรมที่จังหวัดขอนแก่น"></div>
      </form>`;

    const result = await modal({
        title: editing ? 'แก้ไขการลา' : 'บันทึกการลา',
        subtitle: 'วันที่ลาจะแสดงเป็น "ลา" แทน "ขาด" และนับในรายงานตามประเภท',
        size: 'md',
        body,
        footerLeft: editing ? `<button type="button" class="btn btn-ghost" id="delLeave" style="color:#b02a2a">${icon('trash', 15)}ลบรายการนี้</button>` : '',
        actions: [
            { label: 'ยกเลิก', kind: 'ghost', value: null },
            {
                label: 'บันทึก', kind: 'primary', icon: 'check',
                onClick: (root) => {
                    const form = root.querySelector('#leaveForm');
                    form.uid.value = picker.value;
                    const v = formValues(form);
                    const errors = {};
                    if (!v.uid) errors.uid = 'กรุณาเลือกพนักงาน';
                    if (!isDateKey(v.from)) errors.from = 'กรุณาเลือกวันที่';
                    if (!isDateKey(v.to)) errors.to = 'กรุณาเลือกวันที่';
                    else if (v.to < v.from) errors.to = 'วันสิ้นสุดต้องไม่ก่อนวันเริ่ม';
                    if (!showErrors(form, errors)) {
                        if (errors.uid) root.querySelector('#empPick').append(Object.assign(document.createElement('div'), { className: 'field-error', textContent: errors.uid }));
                        return false;
                    }
                    return { ...v, note: v.note.trim() };
                }
            }
        ],
        onMount(root, close) {
            picker = employeePicker(root.querySelector('#empPick'), { employees, value: leave.uid || '', placeholder: 'พิมพ์ชื่อหรือรหัสพนักงาน…', onChange: update });
            const form = root.querySelector('#leaveForm');
            const seg = root.querySelector('#typeSeg');
            seg.addEventListener('click', e => {
                const b = e.target.closest('.seg-btn');
                if (!b) return;
                seg.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('on', x === b));
                form.type.value = b.dataset.value;
            });
            form.from.addEventListener('change', () => { if (form.to.value < form.from.value) form.to.value = form.from.value; update(); });
            form.to.addEventListener('change', update);
            function update() {
                const out = root.querySelector('#dayCount');
                if (!isDateKey(form.from.value) || !isDateKey(form.to.value) || form.to.value < form.from.value) { out.textContent = ''; return; }
                const n = leaveWorkDays(engine, form.from.value, form.to.value);
                const overlap = db.leaves.filter(l => l.uid === picker.value && l.id !== leave.id && l.from <= form.to.value && form.from.value <= l.to);
                out.innerHTML = `รวม <b>${n}</b> วันทำการ (${formatRange(form.from.value, form.to.value)})` +
                    (overlap.length ? ` · <span style="color:#b26a00">⚠️ ทับซ้อนกับการลาเดิม ${overlap.map(l => formatRange(l.from, l.to)).join(', ')}</span>` : '');
            }
            update();
            root.querySelector('#delLeave')?.addEventListener('click', async () => {
                close(null);
                await deleteLeave(state, leave);
            });
        }
    });

    if (!result) return false;
    state.mutate(d => {
        if (editing) {
            const target = d.leaves.find(l => l.id === leave.id);
            Object.assign(target, result);
        } else {
            d.leaves.push({ id: newId('lv'), ...result, createdAt: new Date().toISOString() });
        }
    });
    const emp = engine.byUid.get(result.uid);
    toast(`${editing ? 'แก้ไข' : 'บันทึก'}${LEAVE_BY_KEY[result.type].label}ของ ${emp ? emp.name : result.uid} แล้ว`);
    return true;
}

async function deleteLeave(state, leave) {
    const emp = state.getEngine().byUid.get(leave.uid);
    const ok = await confirmDialog({
        title: 'ลบรายการลา?',
        message: `${esc(LEAVE_BY_KEY[leave.type].label)} ของ <b>${esc(emp ? emp.name : leave.uid)}</b> ${esc(formatRange(leave.from, leave.to))}<br>วันดังกล่าวจะกลับไปคำนวณตามเวลาสแกนตามปกติ`,
        confirmLabel: 'ลบ', danger: true
    });
    if (!ok) return;
    state.mutate(d => { d.leaves = d.leaves.filter(l => l.id !== leave.id); });
    toast('ลบรายการลาแล้ว');
}

export function render(root, { state }) {
    const db = state.getDb();
    const engine = state.getEngine();
    const years = [...new Set(db.leaves.map(l => l.from.slice(0, 4)).concat([todayKey().slice(0, 4)]))].sort().reverse();
    if (!view.year || !years.includes(view.year)) view.year = years[0];

    const list = db.leaves
        .filter(l => l.from.startsWith(view.year) || l.to.startsWith(view.year))
        .filter(l => view.type === 'all' || l.type === view.type)
        .filter(l => {
            if (!view.q) return true;
            const e = engine.byUid.get(l.uid);
            return matchText(`${e ? e.name : ''} ${l.uid} ${l.note}`, view.q);
        })
        .sort((a, b) => b.from.localeCompare(a.from));

    // สรุปรายประเภทของปีที่เลือก (นับวันทำการ)
    const totals = Object.fromEntries(LEAVE_TYPES.map(t => [t.key, 0]));
    db.leaves.filter(l => l.from.startsWith(view.year)).forEach(l => { totals[l.type] += leaveWorkDays(engine, l.from, l.to); });

    // จัดกลุ่มตามเดือน
    const groups = {};
    list.forEach(l => { (groups[monthKey(l.from)] = groups[monthKey(l.from)] || []).push(l); });

    root.innerHTML = `
      <header class="page-head">
        <div><h1>การลา</h1><div class="sub">ลาป่วย · ลากิจ · ลาพักผ่อน · ไปราชการ — ปี พ.ศ. ${+view.year + 543}</div></div>
        <div class="head-actions">
          <select class="input" id="year" style="width:auto">${years.map(y => `<option value="${y}" ${y === view.year ? 'selected' : ''}>พ.ศ. ${+y + 543}</option>`).join('')}</select>
          <button class="btn btn-primary" id="add">${icon('plus', 16)}บันทึกการลา</button>
        </div>
      </header>

      <section class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))">
        ${LEAVE_TYPES.map(t => `<div class="kpi k-leave"><div class="kpi-top"><span>${t.label}</span><span class="kpi-ic" style="font-weight:700">${t.mark}</span></div>
          <div class="kpi-val">${totals[t.key]}<small>วันทำการ</small></div><div class="kpi-foot">รวมทุกคนในปีนี้</div></div>`).join('')}
      </section>

      <div class="toolbar">
        <label class="search">${icon('search', 16)}<input class="input" id="q" placeholder="ค้นหาชื่อหรือรายละเอียด" value="${esc(view.q)}"></label>
        <span class="grow"></span>
        ${segmented([{ value: 'all', label: 'ทุกประเภท' }].concat(LEAVE_TYPES.map(t => ({ value: t.key, label: t.short }))), view.type, 'type')}
      </div>

      <div class="card flush">
        ${list.length ? `<div class="table-wrap"><table class="tbl">
          <thead><tr><th>พนักงาน</th><th>ประเภท</th><th>ช่วงวันที่</th><th class="c">วันทำการ</th><th>รายละเอียด</th><th></th></tr></thead>
          <tbody>${Object.keys(groups).sort().reverse().map(m => `
            <tr><td colspan="6" style="background:var(--surface-2);font-weight:600;color:var(--ink-2);padding:7px 14px">${esc(formatMonth(m))}</td></tr>
            ${groups[m].map(l => {
                const e = engine.byUid.get(l.uid);
                return `<tr data-id="${l.id}">
                  <td><div class="person">${avatar(e, 30)}<div><div class="person-name">${esc(e ? e.name : 'ไม่พบพนักงาน')}</div><div class="person-meta">รหัส ${esc(l.uid)}${e && e.dept ? ' · ' + esc(e.dept) : ''}</div></div></div></td>
                  <td><span class="chip chip-leave">${esc(LEAVE_BY_KEY[l.type].label)}</span></td>
                  <td class="nowrap">${esc(formatRange(l.from, l.to))}</td>
                  <td class="c num"><b>${leaveWorkDays(engine, l.from, l.to)}</b></td>
                  <td class="ink2">${esc(l.note || '')}</td>
                  <td><div class="row-actions">
                    <button class="icon-btn" data-edit="${l.id}" title="แก้ไข">${icon('edit', 16)}</button>
                    <button class="icon-btn danger" data-del="${l.id}" title="ลบ">${icon('trash', 16)}</button></div></td>
                </tr>`;
            }).join('')}`).join('')}</tbody></table></div>`
        : emptyState('leave', 'ยังไม่มีรายการลา', 'บันทึกการลาเพื่อให้วันดังกล่าวแสดงเป็น "ลา" แทน "ขาด" และนับในรายงานรายเดือน',
            `<button class="btn btn-primary" id="add2">${icon('plus', 16)}บันทึกการลา</button>`)}
      </div>`;

    const rerender = () => render(root, { state });
    root.querySelector('#year').addEventListener('change', e => { view.year = e.target.value; rerender(); });
    root.querySelector('#add').addEventListener('click', () => openLeaveForm(state, {}));
    root.querySelector('#add2')?.addEventListener('click', () => openLeaveForm(state, {}));
    onSegment(root, 'type', v => { view.type = v; rerender(); });
    const q = root.querySelector('#q');
    q.addEventListener('input', () => {
        view.q = q.value;
        rerender();
        const nq = root.querySelector('#q');
        nq.focus();
        nq.setSelectionRange(nq.value.length, nq.value.length);
    });
    root.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () =>
        openLeaveForm(state, db.leaves.find(l => l.id === b.dataset.edit))));
    root.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () =>
        deleteLeave(state, db.leaves.find(l => l.id === b.dataset.del))));
}

