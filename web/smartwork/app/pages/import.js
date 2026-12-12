/**
 * หน้า "นำเข้าไฟล์สแกน" — ลากไฟล์ .csv / .xls / .xlsx จากเครื่องสแกนมาวาง
 *   - กันไฟล์ซ้ำด้วย SHA-256, ตรวจวันที่ในชื่อไฟล์เทียบกับข้อมูล
 *   - ไฟล์สะสมหลายวัน (เช่น 1 เม.ย. – 21 ก.ย.) รวมกับไฟล์รายวันได้ เวลาที่ซ้ำจะถูกตัดออก
 *   - แสดงรหัสบัตรที่ยังไม่มีชื่อ → เพิ่มเป็นพนักงานได้ทันที
 */
import { icon } from '../ui/icons.js';
import { esc, modal, confirmDialog, toast, emptyState, fmtNum } from '../ui/dom.js';
import { analyzeLogFile, analyzeScanWorkbook, isSpreadsheetName, sha256Hex } from '../core/csv.js';
import { unknownUids, nameHints, newId, normalizeEmployee, sortByUid } from '../core/model.js';
import { formatDate, formatRange, relativeTime } from '../core/dates.js';
import { openEmployeeForm } from './employees.js';

export function render(root, ctx) {
    const { state, go } = ctx;
    const db = state.getDb();
    const engine = state.getEngine();
    const unknown = unknownUids(engine.scans, db.employees, nameHints(db.imports));
    const named = unknown.filter(u => u.name);
    const imports = [...db.imports].sort((a, b) => b.importedAt.localeCompare(a.importedAt));
    const first = engine.dataDates[0];
    const last = engine.latestDataDate();

    root.innerHTML = `
      <header class="page-head">
        <div><h1>นำเข้าไฟล์สแกน</h1>
          <div class="sub">${engine.dataDates.length ? `มีข้อมูล ${fmtNum(engine.dataDates.length)} วัน (${esc(formatRange(first, last))}) จาก ${imports.length} ไฟล์` : 'ยังไม่มีข้อมูลการสแกน'}</div></div>
      </header>

      <div class="drop" id="drop">
        <div class="drop-ic">${icon('upload', 28)}</div>
        <h3>ลากไฟล์จากเครื่องสแกนมาวางที่นี่</h3>
        <p>รองรับ .csv (HisGLog_0001_20260917.csv) และ Excel .xls / .xlsx · เลือกได้หลายไฟล์พร้อมกัน · ไฟล์ที่เคยนำเข้าแล้วจะถูกข้ามให้อัตโนมัติ</p>
        <button class="btn btn-primary" id="pick">${icon('folder', 16)}เลือกไฟล์…</button>
      </div>

      <div class="grid grid-main mt">
        <div class="card flush">
          <div class="card-head"><h3>${icon('file', 18)}ไฟล์ที่นำเข้าแล้ว</h3><span class="hint">ลบไฟล์ = ลบเวลาสแกนที่มาจากไฟล์นั้น</span></div>
          ${imports.length ? `<div class="table-wrap scroll-y" style="margin-top:10px;max-height:520px"><table class="tbl">
            <thead><tr><th>ไฟล์</th><th>ช่วงข้อมูล</th><th class="r">รายการ</th><th>นำเข้าเมื่อ</th><th></th></tr></thead>
            <tbody>${imports.map(i => `<tr>
              <td><div style="font-weight:600">${esc(i.name)}</div>${i.mismatch ? `<span class="tag tag-warn" title="วันที่ในชื่อไฟล์ไม่ตรงกับข้อมูลในไฟล์">ชื่อไฟล์ไม่ตรงวันที่</span>` : ''}</td>
              <td class="ink2 nowrap">${esc(formatRange(i.dates[0], i.dates[i.dates.length - 1]))}${i.dates.length > 1 ? ` <span class="muted">(${i.dates.length} วัน)</span>` : ''}</td>
              <td class="r num">${fmtNum(i.records)}</td>
              <td class="muted nowrap">${esc(relativeTime(i.importedAt))}</td>
              <td><div class="row-actions"><button class="icon-btn danger" data-del="${i.id}" title="ลบไฟล์นี้">${icon('trash', 16)}</button></div></td>
            </tr>`).join('')}</tbody></table></div>`
            : emptyState('file', 'ยังไม่มีไฟล์', 'นำเข้าไฟล์แรกเพื่อเริ่มคำนวณเวลาเข้างาน')}
        </div>

        <div class="card">
          <div class="card-head"><h3>${icon('alert', 18)}รหัสที่ยังไม่มีชื่อ</h3>${unknown.length ? `<span class="tag tag-red">${unknown.length}</span>` : ''}</div>
          ${named.length > 1 ? `<button class="btn btn-primary btn-sm" id="addAll" style="margin-bottom:10px">${icon('userPlus', 14)}เพิ่มทั้งหมด ${named.length} คน (ใช้ชื่อจากไฟล์ Excel)</button>` : ''}
          ${unknown.length ? `<p class="muted" style="font-size:13px;margin-bottom:8px">สแกนแล้วแต่ไม่มีในรายชื่อ — เพิ่มเป็นพนักงานเพื่อให้นับในรายงาน</p>
            <ul class="list-plain scroll-y">${unknown.map(u => `<li>
              <span class="tag" style="min-width:44px;justify-content:center">${esc(u.uid)}</span>
              <div class="grow" style="min-width:0"><div style="font-size:13px;font-weight:${u.name ? 600 : 400}">${u.name ? esc(u.name) : `สแกน ${u.days} วัน`}</div><div class="muted" style="font-size:12px">${u.name ? `สแกน ${u.days} วัน · ` : ''}ล่าสุด ${esc(formatDate(u.last))}</div></div>
              <button class="btn btn-soft btn-sm" data-add="${esc(u.uid)}">${icon('userPlus', 14)}เพิ่ม</button></li>`).join('')}</ul>`
            : `<div class="rank-empty">${db.employees.length ? '✓ ทุกรหัสมีชื่อพนักงานแล้ว' : 'เพิ่มรายชื่อพนักงานก่อน แล้วรหัสที่ยังไม่รู้จักจะแสดงที่นี่'}</div>`}
          <p class="muted" style="font-size:12px;margin-top:10px">รหัส 0 คือรายการที่เครื่องสแกนไม่ระบุผู้ใช้ — ระบบไม่นับให้อัตโนมัติ</p>
        </div>
      </div>`;

    const drop = root.querySelector('#drop');
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', async e => {
        e.preventDefault();
        drop.classList.remove('over');
        const files = await Promise.all(Array.from(e.dataTransfer.files).map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
        importFiles(state, files, go);
    });
    root.querySelector('#pick').addEventListener('click', async () => {
        const files = await window.api.openFiles({ title: 'เลือกไฟล์สแกน', multiple: true, filters: [{ name: 'ไฟล์สแกน (.csv, .xls, .xlsx)', extensions: ['csv', 'txt', 'log', 'xls', 'xlsx'] }] });
        if (files.length) importFiles(state, files, go);
    });
    root.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
        const imp = db.imports.find(i => i.id === b.dataset.del);
        const ok = await confirmDialog({
            title: 'ลบไฟล์นี้?',
            message: `<b>${esc(imp.name)}</b> (${fmtNum(imp.records)} รายการ)<br>เวลาสแกนที่มาจากไฟล์นี้จะถูกลบ ถ้าวันเดียวกันมีในไฟล์อื่นด้วยจะยังคงอยู่`,
            confirmLabel: 'ลบไฟล์', danger: true
        });
        if (!ok) return;
        state.mutate(d => { d.imports = d.imports.filter(i => i.id !== imp.id); });
        toast(`ลบ ${imp.name} แล้ว`);
    }));
    root.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => {
        const u = unknown.find(x => x.uid === b.dataset.add);
        openEmployeeForm(state, null, { uid: u.uid, name: u.name });
    }));
    root.querySelector('#addAll')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
            title: `เพิ่มพนักงาน ${named.length} คน?`,
            message: `ใช้ชื่อจากไฟล์ Excel ที่นำเข้า:<br>${named.map(u => `<b>${esc(u.uid)}</b> ${esc(u.name)}`).join('<br>')}<br><br><span class="muted">แก้ไขกอง/ตำแหน่งภายหลังได้ที่หน้าพนักงาน</span>`,
            confirmLabel: `เพิ่ม ${named.length} คน`
        });
        if (!ok) return;
        state.mutate(d => {
            named.forEach(u => d.employees.push(normalizeEmployee({ uid: u.uid, name: u.name })));
            d.employees.sort(sortByUid);
        });
        toast(`เพิ่มพนักงาน ${named.length} คนแล้ว`);
    });
}

/** อ่าน ตรวจ แล้วนำเข้า (มีหน้าสรุปให้ยืนยันก่อน) */
async function importFiles(state, files, go) {
    const db = state.getDb();
    const known = new Map(db.imports.map(i => [i.sha256, i]));
    const items = [];
    for (const f of files) {
        const sheet = isSpreadsheetName(f.name);
        if (!sheet && !/\.(csv|txt|log)$/i.test(f.name)) { items.push({ name: f.name, skip: 'รองรับเฉพาะ .csv / .xls / .xlsx' }); continue; }
        try {
            const sha = await sha256Hex(f.data);
            if (known.has(sha)) { items.push({ name: f.name, skip: `นำเข้าแล้ว (${known.get(sha).name})` }); continue; }
            if (items.some(x => x.sha === sha)) { items.push({ name: f.name, skip: 'ไฟล์ซ้ำในชุดที่เลือก' }); continue; }
            const info = sheet ? analyzeScanWorkbook(f.name, f.data, window.XLSX) : analyzeLogFile(f.name, f.data);
            if (!info.records) { items.push({ name: f.name, skip: 'ไม่พบข้อมูลการสแกนในไฟล์' }); continue; }
            items.push({ ...info, sha, include: true });
        } catch (err) {
            items.push({ name: f.name, skip: 'อ่านไฟล์ไม่ได้: ' + err.message });
        }
    }
    const ready = items.filter(i => !i.skip);

    const res = await modal({
        title: `ตรวจสอบไฟล์ ${items.length} ไฟล์`,
        subtitle: ready.length ? 'ตรวจช่วงวันที่ให้ถูกต้องก่อนกดนำเข้า' : 'ไม่มีไฟล์ใหม่ที่จะนำเข้า',
        size: 'lg',
        body: `<div class="card flush scroll-y"><table class="tbl">
            <thead><tr><th style="width:36px"></th><th>ไฟล์</th><th>ช่วงข้อมูล</th><th class="r">รายการ</th><th class="r">คน</th><th>หมายเหตุ</th></tr></thead>
            <tbody>${items.map((i, n) => i.skip
                ? `<tr class="dim"><td></td><td>${esc(i.name)}</td><td colspan="3"></td><td><span class="tag">${esc(i.skip)}</span></td></tr>`
                : `<tr><td><input type="checkbox" data-n="${n}" checked></td>
                   <td style="font-weight:600">${esc(i.name)}</td>
                   <td class="nowrap">${esc(formatRange(i.dates[0], i.dates[i.dates.length - 1]))}${i.dates.length > 1 ? ` <span class="muted">(${i.dates.length} วัน)</span>` : ''}</td>
                   <td class="r num">${fmtNum(i.records)}</td><td class="r num">${i.people}</td>
                   <td>${i.mismatch ? `<span class="tag tag-warn">⚠️ ชื่อไฟล์บอก ${esc(formatDate(i.nameDate))} แต่ข้อมูลไม่ใช่วันนั้น</span>`
                       : i.dates.length > 1 ? '<span class="tag tag-teal">ไฟล์สะสมหลายวัน</span>' : '<span class="tag tag-teal">ใหม่</span>'}
                     ${i.skipped ? `<span class="tag">ข้าม ${i.skipped} บรรทัด</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`,
        actions: ready.length
            ? [{ label: 'ยกเลิก', kind: 'ghost', value: null },
               { label: 'นำเข้า', kind: 'primary', icon: 'check', onClick: root => Array.from(root.querySelectorAll('[data-n]:checked')).map(c => items[+c.dataset.n]) }]
            : [{ label: 'ปิด', kind: 'primary', value: null }]
    });
    if (!res || !res.length) return;

    const now = new Date().toISOString();
    const before = new Set(state.getEngine().dataDates);
    state.mutate(d => {
        res.forEach(i => d.imports.push({
            id: newId('imp'), name: i.name, sha256: i.sha, importedAt: now, nameDate: i.nameDate,
            dates: i.dates, records: i.records, mismatch: i.mismatch, scans: i.scans, names: i.names
        }));
    });
    const after = state.getEngine();
    const newDays = after.dataDates.filter(d => !before.has(d));
    state.ui.date = after.latestDataDate();
    toast(`นำเข้า ${res.length} ไฟล์แล้ว · ได้ข้อมูลวันใหม่ ${newDays.length} วัน`);
}
