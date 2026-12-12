/**
 * หน้า "พนักงาน" — รายชื่อ, เพิ่ม/แก้ไข/ลบ, นำเข้าจาก Excel, และโปรไฟล์รายบุคคล
 */
import { icon } from '../ui/icons.js';
import {
    esc, avatar, modal, confirmDialog, toast, formValues, showErrors, matchText, emptyState,
    segmented, onSegment, resizeImage, statusChip, fmtNum
} from '../ui/dom.js';
import { ratioBar } from '../ui/chart.js';
import { EMPLOYEE_TYPES, normalizeEmployee, validateEmployee, renameUid, sortByUid } from '../core/model.js';
import { parseEmployeeRows, parseEmployeeJson, planEmployeeImport, applyEmployeeImport, TEMPLATE_HEADERS } from '../core/employeeImport.js';
import { STATUS, statusText, attendanceRate } from '../core/attendance.js';
import { decodeBytes } from '../core/csv.js';
import { formatDate, formatRange, todayKey, minutesToLabel, durationLabel, shortTime } from '../core/dates.js';
import { ensurePeriod, periodControl, bindPeriod, periodLabel } from '../ui/period.js';
import { xlsxLib, saveWorkbook } from '../export/files.js';
import { exportPersonReport } from '../export/reports.js';
import { openLeaveForm } from './leaves.js';

const view = { q: '', dept: '', type: '', status: 'active' };

export function render(root, ctx) {
    if (ctx.params.uid) {
        const uid = ctx.params.uid;
        if (ctx.state.getEngine().byUid.has(uid)) return renderProfile(root, ctx, uid);
        ctx.params.uid = null;
    }
    renderList(root, ctx);
}

/* ====================== รายชื่อ ====================== */

function renderList(root, ctx) {
    const { state, go } = ctx;
    const db = state.getDb();
    const engine = state.getEngine();
    const all = engine.employees;
    const depts = [...new Set(all.map(e => e.dept).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    const types = [...new Set(all.map(e => e.type).filter(Boolean))];
    const ui = ensurePeriod(state.ui, engine);
    const single = ui.view === 'day';
    const from = single ? ui.date : ui.range.from;
    const to = single ? ui.date : ui.range.to;
    const activeCount = all.filter(e => e.active).length;

    const filtered = all.filter(e =>
        (view.status === 'all' || (view.status === 'active' ? e.active : !e.active)) &&
        (!view.dept || e.dept === view.dept) &&
        (!view.type || e.type === view.type) &&
        (!view.q || matchText(`${e.name} ${e.uid} ${e.position} ${e.dept}`, view.q)));

    root.innerHTML = `
      <header class="page-head">
        <div><h1>พนักงาน</h1><div class="sub">ใช้งานอยู่ ${fmtNum(activeCount)} คน${all.length > activeCount ? ` · พ้นสภาพ ${all.length - activeCount} คน` : ''}</div></div>
        <div class="head-actions">
          <button class="btn btn-ghost" id="template">${icon('download', 16)}เทมเพลต Excel</button>
          <button class="btn btn-ghost" id="exportList" ${all.length ? '' : 'disabled'}>${icon('sheet', 16)}ส่งออกรายชื่อ</button>
          <button class="btn btn-soft" id="import">${icon('upload', 16)}นำเข้าจาก Excel</button>
          <button class="btn btn-primary" id="add">${icon('userPlus', 16)}เพิ่มพนักงาน</button>
        </div>
      </header>

      <div class="toolbar">
        ${periodControl(ui)}
        <span class="muted" style="font-size:13px">สถิติของ ${esc(periodLabel(ui, engine))}</span>
      </div>
      <div class="toolbar">
        <label class="search">${icon('search', 16)}<input class="input" id="q" placeholder="ค้นหาชื่อ รหัส หรือตำแหน่ง" value="${esc(view.q)}"></label>
        <select class="input" id="dept"><option value="">ทุกกอง/ฝ่าย</option>${depts.map(d => `<option ${d === view.dept ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>
        <select class="input" id="type"><option value="">ทุกประเภท</option>${types.map(t => `<option ${t === view.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <span class="grow"></span>
        ${segmented([{ value: 'active', label: 'ใช้งานอยู่' }, { value: 'inactive', label: 'พ้นสภาพ' }, { value: 'all', label: 'ทั้งหมด' }], view.status, 'status')}
      </div>

      <div class="card flush" id="listBody"></div>`;

    const body = root.querySelector('#listBody');
    if (!all.length) {
        body.innerHTML = emptyState('users', 'ยังไม่มีรายชื่อพนักงาน',
            'เพิ่มทีละคน หรือนำเข้าทั้งหมดจากไฟล์ Excel (เช่น รายชื่อพนักงาน_จับคู่UID.xlsx) — ระบบจะหาคอลัมน์ "รหัส" และ "ชื่อ" ให้เอง',
            `<div style="display:flex;gap:8px;justify-content:center"><button class="btn btn-soft" data-act="import">${icon('upload', 16)}นำเข้าจาก Excel</button>
             <button class="btn btn-primary" data-act="add">${icon('userPlus', 16)}เพิ่มพนักงาน</button></div>`);
    } else {
        body.innerHTML = `<div class="table-wrap"><table class="tbl">
          <thead><tr><th>ชื่อ-นามสกุล</th><th class="c">รหัสบัตร</th><th>กอง/ฝ่าย</th><th>ประเภท</th><th class="c">เข้างาน</th>
            ${single ? '<th class="c">สแกนเข้า</th><th>สถานะ</th>' : '<th>สัดส่วน</th><th class="c">สาย / ขาด / ลา</th><th class="c">% มา</th>'}<th></th></tr></thead>
          <tbody>${filtered.map(e => {
              const p = engine.person(e, from, to);
              const c = p.counts;
              const rec = single ? p.records[0] : null;
              const rate = attendanceRate(c);
              return `<tr class="clickable ${e.active ? '' : 'dim'}" data-uid="${esc(e.uid)}">
                <td><div class="person">${avatar(e, 34)}<div style="min-width:0"><div class="person-name">${esc(e.name)}</div>
                  <div class="person-meta">${esc(e.position || '—')}${e.active ? '' : ` · <span class="tag tag-red">พ้นสภาพ ${esc(formatDate(e.endDate))}</span>`}</div></div></div></td>
                <td class="c num"><span class="tag">${esc(e.uid)}</span></td>
                <td class="ink2">${esc(e.dept || '—')}</td>
                <td class="ink2">${esc(e.type || '—')}</td>
                <td class="c num">${e.startTime ? `<span class="tag tag-teal" title="เวลาเข้างานเฉพาะคน">${esc(e.startTime)}</span>` : `<span class="muted">${esc(db.settings.workStart)}</span>`}</td>
                ${single
                    ? `<td class="c num"><b>${rec && rec.time ? shortTime(rec.time) : '<span class="muted">—</span>'}</b></td>
                       <td>${rec && rec.status !== STATUS.OFF ? statusChip(rec.status, statusText(rec)) : '<span class="muted">—</span>'}</td>`
                    : `<td style="min-width:120px">${ratioBar({ ontime: c.ontime, late: c.late, absent: c.absent, leave: c.leave })}</td>
                       <td class="c num nowrap">${num(c.late, '#8a5a00')} / ${num(c.absent, '#a32727')} / ${num(c.leave, '#1d55bb')}</td>
                       <td class="c num"><b>${rate === null ? '<span class="muted">—</span>' : rate + '%'}</b></td>`}
                <td><div class="row-actions">
                  <button class="icon-btn" data-edit="${esc(e.uid)}" title="แก้ไข">${icon('edit', 16)}</button>
                  <button class="icon-btn danger" data-del="${esc(e.uid)}" title="ลบ">${icon('trash', 16)}</button></div></td>
              </tr>`;
          }).join('') || `<tr><td colspan="${single ? 8 : 9}" class="c muted" style="padding:40px">ไม่พบพนักงานตามเงื่อนไข</td></tr>`}</tbody></table></div>`;
    }

    const rerender = () => renderList(root, ctx);
    bindPeriod(root, ui, engine, rerender);
    const q = root.querySelector('#q');
    q.addEventListener('input', () => {
        view.q = q.value; rerender();
        const n = root.querySelector('#q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length);
    });
    root.querySelector('#dept').addEventListener('change', e => { view.dept = e.target.value; rerender(); });
    root.querySelector('#type').addEventListener('change', e => { view.type = e.target.value; rerender(); });
    onSegment(root, 'status', v => { view.status = v; rerender(); });
    root.querySelector('#add').addEventListener('click', () => openEmployeeForm(state));
    root.querySelector('#import').addEventListener('click', () => importEmployees(state));
    root.querySelector('#template').addEventListener('click', downloadTemplate);
    root.querySelector('#exportList').addEventListener('click', () => exportList(state));
    root.querySelectorAll('[data-act="add"]').forEach(b => b.addEventListener('click', () => openEmployeeForm(state)));
    root.querySelectorAll('[data-act="import"]').forEach(b => b.addEventListener('click', () => importEmployees(state)));
    body.addEventListener('click', e => {
        const edit = e.target.closest('[data-edit]');
        const del = e.target.closest('[data-del]');
        if (edit) return openEmployeeForm(state, engine.byUid.get(edit.dataset.edit));
        if (del) return deleteEmployee(state, engine.byUid.get(del.dataset.del));
        const tr = e.target.closest('tr[data-uid]');
        if (tr) go('employees', { uid: tr.dataset.uid });
    });
}

const num = (v, color) => v ? `<span style="color:${color};font-weight:600">${v}</span>` : '<span class="muted">0</span>';

/* ====================== ฟอร์ม เพิ่ม/แก้ไข ====================== */

export async function openEmployeeForm(state, emp = null, defaults = {}) {
    const db = state.getDb();
    const editing = !!emp;
    const data = normalizeEmployee(emp || { ...defaults });
    const depts = [...new Set(db.employees.map(e => e.dept).filter(Boolean))];
    const types = [...new Set(EMPLOYEE_TYPES.concat(db.employees.map(e => e.type).filter(Boolean)))];
    const positions = [...new Set(db.employees.map(e => e.position).filter(Boolean))];
    let photo = data.photo;

    const body = `
      <form id="empForm" autocomplete="off">
        <div class="photo-pick" style="margin-bottom:18px">
          <span id="photoPreview">${avatar({ ...data, photo, name: data.name || '?' }, 72)}</span>
          <div style="display:flex;flex-direction:column;gap:6px">
            <div style="display:flex;gap:8px">
              <label class="btn btn-ghost btn-sm">${icon('camera', 15)}เลือกรูป<input type="file" id="photoFile" accept="image/*" hidden></label>
              <button type="button" class="btn btn-text btn-sm" id="photoClear" ${photo ? '' : 'hidden'}>ลบรูป</button>
            </div>
            <span class="help muted" style="font-size:12px">รูป .jpg / .png ระบบจะย่อและตัดเป็นสี่เหลี่ยมให้เอง</span>
          </div>
        </div>
        <div class="form-grid">
          <div class="field"><label>รหัสบัตร (UID) *</label><input class="input" name="uid" value="${esc(data.uid)}" inputmode="numeric" placeholder="เช่น 41">
            <div class="help">เลขเดียวกับในเครื่องสแกน (ไม่ต้องใส่ 0 ข้างหน้า)</div></div>
          <div class="field"><label>ชื่อ - นามสกุล *</label><input class="input" name="name" value="${esc(data.name)}" placeholder="เช่น สมชาย ใจดี"></div>
          <div class="field"><label>กอง/ฝ่าย/สังกัด</label><input class="input" name="dept" value="${esc(data.dept)}" list="deptList" placeholder="เช่น สำนักปลัด"></div>
          <div class="field"><label>ตำแหน่ง</label><input class="input" name="position" value="${esc(data.position)}" list="posList" placeholder="เช่น นักวิชาการเงินและบัญชี"></div>
          <div class="field"><label>ประเภทบุคลากร</label><input class="input" name="type" value="${esc(data.type)}" list="typeList" placeholder="เลือกหรือพิมพ์เอง"></div>
          <div class="field"><label>เวลาเข้างานเฉพาะคน</label><input type="time" class="input" name="startTime" value="${esc(data.startTime)}">
            <div class="help">เว้นว่าง = ใช้เวลาปกติ ${esc(db.settings.workStart)} น.</div></div>
          <div class="field"><label>วันเริ่มงาน</label><input type="date" class="input" name="startDate" value="${esc(data.startDate)}">
            <div class="help">ก่อนวันนี้จะไม่นับเป็นขาด</div></div>
          <div class="field"><label>สถานะ</label>
            <label class="switch" style="height:36px"><input type="checkbox" name="active" ${data.active ? 'checked' : ''}><span id="activeLabel">${data.active ? 'ใช้งานอยู่' : 'พ้นสภาพแล้ว'}</span></label></div>
          <div class="field" id="endField" ${data.active ? 'hidden' : ''}><label>วันที่พ้นสภาพ</label><input type="date" class="input" name="endDate" value="${esc(data.endDate)}">
            <div class="help">ประวัติก่อนวันนี้ยังอยู่ครบ หลังจากนี้จะไม่นับ</div></div>
          <div class="field span-2"><label>บันทึกเพิ่มเติม</label><input class="input" name="note" value="${esc(data.note)}"></div>
        </div>
        <datalist id="deptList">${depts.map(d => `<option value="${esc(d)}">`).join('')}</datalist>
        <datalist id="typeList">${types.map(d => `<option value="${esc(d)}">`).join('')}</datalist>
        <datalist id="posList">${positions.map(d => `<option value="${esc(d)}">`).join('')}</datalist>
      </form>`;

    const result = await modal({
        title: editing ? 'แก้ไขข้อมูลพนักงาน' : 'เพิ่มพนักงาน',
        subtitle: editing ? `${data.name} · รหัส ${data.uid}` : 'ช่องที่มี * ต้องกรอก',
        size: 'md',
        body,
        actions: [
            { label: 'ยกเลิก', kind: 'ghost', value: null },
            {
                label: editing ? 'บันทึก' : 'เพิ่มพนักงาน', kind: 'primary', icon: 'check',
                onClick: (root) => {
                    const form = root.querySelector('#empForm');
                    const v = formValues(form);
                    const next = normalizeEmployee({ ...data, ...v, photo, endDate: v.active ? '' : v.endDate });
                    const errors = validateEmployee(next, db.employees, editing ? data.uid : null);
                    if (!showErrors(form, errors)) return false;
                    return next;
                }
            }
        ],
        onMount(root) {
            const form = root.querySelector('#empForm');
            const preview = () => { root.querySelector('#photoPreview').innerHTML = avatar({ uid: form.uid.value, name: form.name.value || '?', photo }, 72); };
            root.querySelector('#photoFile').addEventListener('change', async e => {
                const file = e.target.files[0];
                if (!file) return;
                try { photo = await resizeImage(file, 256); preview(); root.querySelector('#photoClear').hidden = false; }
                catch (err) { toast(err.message, 'error'); }
            });
            root.querySelector('#photoClear').addEventListener('click', e => { photo = ''; preview(); e.target.hidden = true; });
            form.name.addEventListener('input', () => { if (!photo) preview(); });
            form.active.addEventListener('change', () => {
                root.querySelector('#endField').hidden = form.active.checked;
                root.querySelector('#activeLabel').textContent = form.active.checked ? 'ใช้งานอยู่' : 'พ้นสภาพแล้ว';
                if (!form.active.checked && !form.endDate.value) form.endDate.value = todayKey();
            });
        }
    });
    if (!result) return null;

    state.mutate(d => {
        if (editing) {
            const idx = d.employees.findIndex(e => e.uid === data.uid);
            if (result.uid !== data.uid) renameUid(d, data.uid, result.uid);
            d.employees[idx] = { ...result, createdAt: data.createdAt };
        } else {
            d.employees.push(result);
        }
        d.employees.sort(sortByUid);
    });
    toast(editing ? `บันทึกข้อมูล ${result.name} แล้ว` : `เพิ่ม ${result.name} แล้ว`);
    return result;
}

async function deleteEmployee(state, emp) {
    if (!emp) return;
    const db = state.getDb();
    const leaves = db.leaves.filter(l => l.uid === emp.uid).length;
    const choice = await modal({
        title: `ลบ ${emp.name}?`,
        size: 'sm',
        body: `<p class="confirm-text">ถ้าพนักงานลาออก/ย้าย แนะนำให้ <b>ตั้งเป็น "พ้นสภาพ"</b> แทน เพื่อเก็บประวัติการลงเวลาไว้ในรายงานย้อนหลัง</p>
               <p class="confirm-text" style="margin-top:10px">การลบจะลบรายชื่อ${leaves ? ` การลา ${leaves} รายการ` : ''} และหมายเหตุของคนนี้ —
               เวลาสแกนของรหัส ${esc(emp.uid)} จะกลับไปเป็น "รหัสที่ไม่รู้จัก"</p>`,
        actions: [
            { label: 'ยกเลิก', kind: 'ghost', value: null },
            ...(emp.active ? [{ label: 'ตั้งเป็นพ้นสภาพ', kind: 'soft', value: 'deactivate' }] : []),
            { label: 'ลบถาวร', kind: 'danger', value: 'delete' }
        ]
    });
    if (choice === 'deactivate') {
        state.mutate(d => { const e = d.employees.find(x => x.uid === emp.uid); e.active = false; e.endDate = todayKey(); });
        toast(`ตั้ง ${emp.name} เป็นพ้นสภาพแล้ว (ตั้งแต่ ${formatDate(todayKey())})`);
    } else if (choice === 'delete') {
        state.mutate(d => {
            d.employees = d.employees.filter(e => e.uid !== emp.uid);
            d.leaves = d.leaves.filter(l => l.uid !== emp.uid);
            for (const k of Object.keys(d.remarks)) if (k.endsWith(`|${emp.uid}`)) delete d.remarks[k];
        });
        toast(`ลบ ${emp.name} แล้ว`);
    }
}

/* ====================== นำเข้า / ส่งออก Excel ====================== */

export async function importEmployees(state) {
    const files = await window.api.openFiles({
        title: 'เลือกไฟล์รายชื่อพนักงาน',
        filters: [{ name: 'Excel / CSV / JSON', extensions: ['xlsx', 'xls', 'csv', 'json'] }]
    });
    if (!files.length) return;
    const file = files[0];
    let parsed;
    try {
        if (/\.json$/i.test(file.name)) {
            parsed = parseEmployeeJson(JSON.parse(decodeBytes(file.data)));
        } else {
            const X = xlsxLib();
            const wb = X.read(file.data, { type: 'array', cellDates: false });
            // เลือกชีตแรกที่หาหัวตารางเจอ
            for (const name of wb.SheetNames) {
                const rows = X.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', raw: true });
                parsed = parseEmployeeRows(rows);
                if (parsed.ok) { parsed.sheet = name; break; }
            }
        }
    } catch (err) {
        return toast('อ่านไฟล์ไม่สำเร็จ: ' + err.message, 'error', 6000);
    }
    if (!parsed || !parsed.ok) return toast(parsed ? parsed.error : 'อ่านไฟล์ไม่สำเร็จ', 'error', 6000);
    if (!parsed.employees.length) return toast('ไม่พบรายชื่อในไฟล์', 'error');

    const db = state.getDb();
    const plan = planEmployeeImport(db.employees, parsed.employees);
    const preview = parsed.employees.slice(0, 200);
    const flag = e => plan.added.includes(e) ? '<span class="tag tag-teal">ใหม่</span>'
        : plan.updated.some(u => u.emp === e) ? '<span class="tag tag-warn">มีการเปลี่ยน</span>' : '<span class="tag">มีอยู่แล้ว</span>';

    const res = await modal({
        title: 'นำเข้ารายชื่อพนักงาน',
        subtitle: `${file.name}${parsed.sheet ? ` · ชีต "${parsed.sheet}" · หัวตารางแถวที่ ${parsed.headerRow}` : ''}`,
        size: 'lg',
        body: `
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
            <span class="count-pill">พบ <b>${parsed.employees.length}</b> คน</span>
            <span class="count-pill" style="background:var(--teal-50);color:var(--teal-700)">ใหม่ <b>${plan.added.length}</b></span>
            <span class="count-pill" style="background:#fff3d6;color:#8a5a00">มีการเปลี่ยน <b>${plan.updated.length}</b></span>
            <span class="count-pill">เหมือนเดิม <b>${plan.same.length}</b></span>
            ${parsed.problems.length ? `<span class="count-pill" style="background:#fdeaea;color:#a32727">ข้าม <b>${parsed.problems.length}</b> แถว</span>` : ''}
          </div>
          ${parsed.problems.length ? `<div class="banner banner-warn">${icon('alert', 18)}<div>${parsed.problems.slice(0, 6).map(p => `แถว ${p.row}: ${esc(p.msg)}`).join(' · ')}${parsed.problems.length > 6 ? ' …' : ''}</div></div>` : ''}
          <div class="card flush scroll-y" style="max-height:340px"><table class="tbl preview-table">
            <thead><tr><th>รหัส</th><th>ชื่อ - นามสกุล</th><th>กอง/ฝ่าย</th><th>ตำแหน่ง</th><th>ประเภท</th><th></th></tr></thead>
            <tbody>${preview.map(e => `<tr><td class="num">${esc(e.uid)}</td><td>${esc(e.name)}</td><td>${esc(e.dept)}</td><td>${esc(e.position)}</td><td>${esc(e.type)}</td><td>${flag(e)}</td></tr>`).join('')}</tbody>
          </table></div>
          ${plan.updated.length ? `<label class="switch" style="margin-top:14px"><input type="checkbox" id="upd" checked><span>อัปเดตข้อมูลของ ${plan.updated.length} คนที่มีอยู่แล้วตามไฟล์</span></label>` : ''}`,
        actions: [
            { label: 'ยกเลิก', kind: 'ghost', value: null },
            {
                label: `นำเข้า ${plan.added.length + plan.updated.length} คน`, kind: 'primary', icon: 'check',
                onClick: root => ({ updateExisting: !!root.querySelector('#upd')?.checked })
            }
        ]
    });
    if (!res) return;
    state.mutate(d => { applyEmployeeImport(d.employees, plan, res); d.employees.sort(sortByUid); });
    toast(`นำเข้าแล้ว: ใหม่ ${plan.added.length} คน${res.updateExisting && plan.updated.length ? `, อัปเดต ${plan.updated.length} คน` : ''}`);
}

function headerStyle() {
    return {
        font: { name: 'Tahoma', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
        fill: { patternType: 'solid', fgColor: { rgb: '0D8A79' } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: { bottom: { style: 'thin', color: { rgb: '0F6F63' } } }
    };
}

function downloadTemplate() {
    const X = xlsxLib();
    const rows = [
        TEMPLATE_HEADERS,
        ['41', 'สมชาย ใจดี', 'สำนักปลัด', 'นักจัดการงานทั่วไป', 'ข้าราชการ', '', '2024-10-01'],
        ['42', 'สมหญิง รักงาน', 'กองคลัง', 'เจ้าพนักงานการเงินและบัญชี', 'พนักงานจ้างตามภารกิจ', '08:00', '']
    ];
    const ws = X.utils.aoa_to_sheet(rows);
    TEMPLATE_HEADERS.forEach((_, c) => { ws[X.utils.encode_cell({ r: 0, c })].s = headerStyle(); });
    ws['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 20 }, { wch: 30 }, { wch: 22 }, { wch: 18 }, { wch: 14 }];
    ws['!rows'] = [{ hpt: 30 }];
    const help = X.utils.aoa_to_sheet([
        ['วิธีกรอก'],
        ['• รหัสบัตร (UID) และ ชื่อ - นามสกุล ต้องกรอก ช่องอื่นไม่บังคับ'],
        ['• รหัสบัตร = เลขเดียวกับในเครื่องสแกน เช่น 000000000000000041 ให้ใส่ 41'],
        ['• เวลาเข้างาน: กรอกเฉพาะคนที่เข้างานไม่ตรงกับเวลาปกติ เช่น 08:00'],
        ['• วันเริ่มงาน: รูปแบบ ปปปป-ดด-วว (ค.ศ.) หรือ วว/ดด/ปปปป (พ.ศ.)'],
        ['• ลบแถวตัวอย่างก่อนนำเข้า']
    ]);
    help['!cols'] = [{ wch: 70 }];
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, 'รายชื่อพนักงาน');
    X.utils.book_append_sheet(wb, help, 'วิธีกรอก');
    saveWorkbook(wb, 'เทมเพลตรายชื่อพนักงาน.xlsx');
}

function exportList(state) {
    const X = xlsxLib();
    const db = state.getDb();
    const rows = [TEMPLATE_HEADERS.concat(['สถานะ', 'วันพ้นสภาพ'])].concat(db.employees.map(e =>
        [e.uid, e.name, e.dept, e.position, e.type, e.startTime, e.startDate, e.active ? 'ใช้งานอยู่' : 'พ้นสภาพ', e.endDate]));
    const ws = X.utils.aoa_to_sheet(rows);
    rows[0].forEach((_, c) => { ws[X.utils.encode_cell({ r: 0, c })].s = headerStyle(); });
    ws['!cols'] = [{ wch: 12 }, { wch: 28 }, { wch: 20 }, { wch: 30 }, { wch: 22 }, { wch: 16 }, { wch: 14 }, { wch: 12 }, { wch: 14 }];
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, ws, 'รายชื่อพนักงาน');
    saveWorkbook(wb, `รายชื่อพนักงาน ${todayKey()}.xlsx`);
}

/* ====================== โปรไฟล์รายบุคคล ====================== */

function renderProfile(root, ctx, uid) {
    const { state, go } = ctx;
    const engine = state.getEngine();
    const db = state.getDb();
    const emp = engine.byUid.get(uid);
    const ui = ensurePeriod(state.ui, engine);
    const from = ui.view === 'day' ? ui.date : ui.range.from;
    const to = ui.view === 'day' ? ui.date : ui.range.to;
    const p = engine.person(emp, from, to);
    const c = p.counts;
    const rate = attendanceRate(c);
    const visible = p.records.filter(r => r.status !== STATUS.OFF && r.status !== STATUS.NODATA);
    const leaves = db.leaves.filter(l => l.uid === uid).sort((a, b) => b.from.localeCompare(a.from)).slice(0, 6);

    root.innerHTML = `
      <header class="page-head">
        <div class="profile-head">
          <button class="icon-btn" id="back" title="กลับ">${icon('chevronLeft', 20)}</button>
          ${avatar(emp, 64)}
          <div>
            <h2>${esc(emp.name)} ${emp.active ? '' : '<span class="tag tag-red">พ้นสภาพ</span>'}</h2>
            <div class="muted">รหัส ${esc(emp.uid)} · ${esc(emp.position || 'ไม่ระบุตำแหน่ง')} · ${esc(emp.dept || 'ไม่ระบุกอง/ฝ่าย')}${emp.type ? ' · ' + esc(emp.type) : ''}</div>
            <div class="muted" style="font-size:13px">เข้างาน ${esc(engine.cutoffFor(emp))} น.${emp.startTime ? ' (เฉพาะคน)' : ''}${emp.startDate ? ` · เริ่มงาน ${esc(formatDate(emp.startDate))}` : ''}</div>
          </div>
        </div>
        <div class="head-actions">
          <button class="btn btn-ghost" id="addLeave">${icon('leave', 16)}บันทึกการลา</button>
          <button class="btn btn-ghost" id="edit">${icon('edit', 16)}แก้ไขข้อมูล</button>
          <button class="btn btn-soft" id="pdf">${icon('pdf', 16)}PDF</button>
          <button class="btn btn-soft" id="xlsx">${icon('sheet', 16)}Excel</button>
        </div>
      </header>

      <div class="toolbar">
        ${periodControl(ui)}
        <span class="muted" style="font-size:13px">${esc(periodLabel(ui, engine))}</span>
      </div>

      <div class="profile-stats">
        <div class="pstat"><b>${rate === null ? '—' : rate + '%'}</b><span>มาทำงาน</span></div>
        <div class="pstat"><b style="color:#076807">${c.ontime}</b><span>ตรงเวลา (วัน)</span></div>
        <div class="pstat"><b style="color:#8a5a00">${c.late}</b><span>สาย${c.lateMinutes ? ` · รวม ${durationLabel(c.lateMinutes)}` : ''}</span></div>
        <div class="pstat"><b style="color:#a32727">${c.absent}</b><span>ขาด (วัน)</span></div>
        <div class="pstat"><b style="color:#1d55bb">${c.leave}</b><span>ลา/ราชการ (วัน)</span></div>
        <div class="pstat"><b>${p.avgArrival !== null ? minutesToLabel(p.avgArrival) : '—'}</b><span>เวลาเข้าเฉลี่ย</span></div>
      </div>

      <div class="grid grid-main">
        <div class="card flush">
          <div class="card-head"><h3>${icon('clock', 18)}บันทึกเวลา ${esc(ui.view === 'day' ? formatDate(from) : formatRange(from, to))}</h3></div>
          <div class="strip" style="padding:0 20px">${p.records.map(r => `<span class="sq ${r.status}" title="${esc(formatDate(r.date))} ${esc(statusText(r))}">${+r.date.slice(8)}</span>`).join('')}</div>
          <div class="table-wrap" style="margin-top:14px"><table class="tbl">
            <thead><tr><th>วันที่</th><th class="c">สแกนเข้า</th><th class="c">สแกนล่าสุด</th><th>สถานะ</th><th>หมายเหตุ</th></tr></thead>
            <tbody>${visible.map(r => `<tr>
                <td class="nowrap">${esc(formatDate(r.date, { weekday: true }))}</td>
                <td class="c num"><b>${r.time ? shortTime(r.time) : '—'}</b></td>
                <td class="c num muted">${r.lastTime ? shortTime(r.lastTime) : ''}</td>
                <td>${statusChip(r.status, statusText(r))}</td>
                <td class="ink2">${esc(r.remark)}</td></tr>`).join('') || '<tr><td colspan="5" class="c muted" style="padding:30px">ไม่มีข้อมูลในเดือนนี้</td></tr>'}</tbody>
          </table></div>
        </div>
        <div>
          <div class="card">
            <div class="card-head"><h3>${icon('leave', 18)}การลาล่าสุด</h3></div>
            ${leaves.length ? `<ul class="list-plain">${leaves.map(l => `<li><span class="chip chip-leave">${esc({ sick: 'ลาป่วย', personal: 'ลากิจ', vacation: 'ลาพักผ่อน', official: 'ไปราชการ' }[l.type])}</span>
                <span class="ink2">${esc(formatDate(l.from))}${l.to !== l.from ? ' – ' + esc(formatDate(l.to)) : ''}</span></li>`).join('')}</ul>`
                : '<div class="rank-empty">ยังไม่มีการลา</div>'}
          </div>
          <div class="card">
            <div class="card-head"><h3>${icon('info', 18)}ข้อมูล</h3></div>
            <dl class="kv">
              <dt>รหัสบัตร</dt><dd>${esc(emp.uid)}</dd>
              <dt>ประเภท</dt><dd>${esc(emp.type || '—')}</dd>
              <dt>สถานะ</dt><dd>${emp.active ? 'ใช้งานอยู่' : `พ้นสภาพ ${esc(formatDate(emp.endDate))}`}</dd>
              ${emp.note ? `<dt>บันทึก</dt><dd>${esc(emp.note)}</dd>` : ''}
            </dl>
          </div>
        </div>
      </div>`;

    const rerender = () => renderProfile(root, ctx, uid);
    root.querySelector('#back').addEventListener('click', () => go('employees'));
    bindPeriod(root, ui, engine, rerender);
    root.querySelector('#edit').addEventListener('click', async () => {
        const r = await openEmployeeForm(state, emp);
        if (r && r.uid !== uid) go('employees', { uid: r.uid });
    });
    root.querySelector('#addLeave').addEventListener('click', () => openLeaveForm(state, { uid }));
    root.querySelector('#pdf').addEventListener('click', () => exportPersonReport(state, emp, from, to, 'pdf'));
    root.querySelector('#xlsx').addEventListener('click', () => exportPersonReport(state, emp, from, to, 'xlsx'));
}
