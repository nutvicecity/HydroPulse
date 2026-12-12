/**
 * หน้า "ตั้งค่า" — เวลาทำงาน, ข้อมูลหน่วยงาน, สำรอง/กู้คืนข้อมูล
 */
import { icon } from '../ui/icons.js';
import { esc, toast, confirmDialog, fmtNum, modal } from '../ui/dom.js';
import { THAI_DAYS_SHORT, todayKey, normalizeTime, formatDate, isDateKey } from '../core/dates.js';
import { clearRecords, fiscalYearStart } from '../core/model.js';
import { decodeBytes } from '../core/csv.js';
import { saveText } from '../export/files.js';

let appInfo = null;

export function render(root, { state }) {
    const db = state.getDb();
    const s = db.settings;
    const size = new Blob([JSON.stringify(db)]).size;

    root.innerHTML = `
      <header class="page-head"><div><h1>ตั้งค่า</h1><div class="sub">การเปลี่ยนแปลงจะบันทึกและคำนวณใหม่ทันที</div></div></header>

      <div class="grid grid-2">
        <div class="card">
          <div class="card-head"><h3>${icon('clock', 18)}เวลาทำงาน</h3></div>
          <form class="form-grid" id="work">
            <div class="field"><label>เวลาเข้างาน</label><input type="time" class="input" name="workStart" value="${esc(s.workStart)}">
              <div class="help">สแกนหลังเวลานี้ = สาย (นับเป็นนาทีเต็ม 08:30:59 ยังไม่สาย)</div></div>
            <div class="field"><label>เวลาเลิกงาน</label><input type="time" class="input" name="workEnd" value="${esc(s.workEnd)}">
              <div class="help">ใช้แสดงในรายงาน (ยังไม่ตรวจเวลาออก)</div></div>
            <div class="field"><label>ผ่อนผันมาสาย (นาที)</label><input type="number" min="0" max="120" class="input" name="graceMinutes" value="${s.graceMinutes}">
              <div class="help">0 = ไม่ผ่อนผัน</div></div>
            <div class="field"><label>วันทำงานปกติ</label>
              <div class="workdays">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label><input type="checkbox" name="wd" value="${d}" ${s.workDays.includes(d) ? 'checked' : ''}><span>${THAI_DAYS_SHORT[d]}</span></label>`).join('')}</div></div>
          </form>
          <p class="muted" style="font-size:12.5px;margin-top:12px">ตั้งเวลาเข้างานเฉพาะคนได้ที่หน้าพนักงาน → แก้ไขข้อมูล</p>
        </div>

        <div class="card">
          <div class="card-head"><h3>${icon('home', 18)}หน่วยงาน</h3></div>
          <form class="form-grid" id="org" style="grid-template-columns:1fr">
            <div class="field"><label>ชื่อหน่วยงาน</label><input class="input" name="orgName" value="${esc(s.orgName)}"><div class="help">แสดงที่หัวรายงาน</div></div>
            <div class="field"><label>ที่อยู่ / บรรทัดที่สอง</label><input class="input" name="orgAddress" value="${esc(s.orgAddress || '')}"></div>
          </form>
        </div>
      </div>

      <div class="card mt">
        <div class="card-head"><h3>${icon('database', 18)}ข้อมูลและการสำรอง</h3></div>
        <dl class="kv">
          <dt>พนักงาน</dt><dd>${fmtNum(db.employees.length)} คน</dd>
          <dt>ไฟล์สแกน</dt><dd>${fmtNum(db.imports.length)} ไฟล์ · ${fmtNum(state.getEngine().dataDates.length)} วัน</dd>
          <dt>การลา / วันหยุด</dt><dd>${fmtNum(db.leaves.length)} รายการ / ${fmtNum(db.holidays.length)} วัน</dd>
          <dt>ขนาดข้อมูล</dt><dd>${(size / 1024 / 1024).toFixed(2)} MB</dd>
          <dt>ที่เก็บข้อมูล</dt><dd id="dataDir" class="muted">…</dd>
        </dl>
        <p class="muted" style="font-size:12.5px;margin:12px 0">ระบบสำรองอัตโนมัติวันละ 1 ครั้ง (เก็บ 30 วันล่าสุด) ในโฟลเดอร์ backups ของที่เก็บข้อมูล</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-soft" id="backup">${icon('download', 16)}สำรองข้อมูลเป็นไฟล์…</button>
          <button class="btn btn-ghost" id="restore">${icon('upload', 16)}กู้คืนจากไฟล์สำรอง…</button>
          <button class="btn btn-ghost" id="openDir">${icon('folder', 16)}เปิดโฟลเดอร์ข้อมูล</button>
        </div>
      </div>

      <div class="card mt">
        <div class="card-head"><h3>${icon('archive', 18)}ล้างข้อมูล</h3></div>
        <ul class="list-plain">
          <li>
            <div class="grow"><b>ล้างข้อมูลการลงเวลา</b> <span class="tag tag-teal">พนักงานยังอยู่ครบ</span>
              <div class="muted" style="font-size:13px">ใช้เมื่อขึ้นปีงบประมาณใหม่ — ลบเวลาสแกน การลา และหมายเหตุ (ทั้งหมด หรือเฉพาะก่อนวันที่ที่เลือก) รายชื่อพนักงานและการตั้งค่ายังเหมือนเดิม</div></div>
            <button class="btn btn-soft" id="clearRecords">${icon('refresh', 16)}ล้างข้อมูลการลงเวลา…</button>
          </li>
          <li>
            <div class="grow"><b>ล้างข้อมูลทั้งหมด</b>
              <div class="muted" style="font-size:13px">ลบทุกอย่างรวมทั้งรายชื่อพนักงาน (เหลือเฉพาะการตั้งค่า)</div></div>
            <button class="btn btn-ghost" id="reset" style="color:#b02a2a">${icon('trash', 16)}ล้างข้อมูลทั้งหมด…</button>
          </li>
        </ul>
      </div>
      <p class="muted" style="text-align:center;font-size:12px;margin-top:20px" id="ver"></p>`;

    // บันทึกการตั้งค่าเวลาทำงาน
    const work = root.querySelector('#work');
    work.addEventListener('change', () => {
        const days = Array.from(work.querySelectorAll('[name=wd]:checked')).map(x => +x.value);
        const start = normalizeTime(work.workStart.value);
        const end = normalizeTime(work.workEnd.value);
        if (!start) return toast('เวลาเข้างานไม่ถูกต้อง', 'error');
        if (!days.length) return toast('ต้องมีวันทำงานอย่างน้อย 1 วัน', 'error');
        state.mutate(d => {
            d.settings.workStart = start.slice(0, 5);
            d.settings.workEnd = end ? end.slice(0, 5) : d.settings.workEnd;
            d.settings.graceMinutes = Math.max(0, Math.min(120, parseInt(work.graceMinutes.value, 10) || 0));
            d.settings.workDays = days;
        }, 'silent');
        toast('บันทึกเวลาทำงานแล้ว — คำนวณสถานะใหม่ทั้งหมด');
    });
    const org = root.querySelector('#org');
    org.addEventListener('change', () => {
        state.mutate(d => {
            d.settings.orgName = org.orgName.value.trim() || 'เทศบาลตำบลท่าคันโท';
            d.settings.orgAddress = org.orgAddress.value.trim();
        }, 'silent');
        toast('บันทึกข้อมูลหน่วยงานแล้ว');
    });

    const showInfo = info => {
        root.querySelector('#dataDir').textContent = info.dataDir;
        root.querySelector('#ver').textContent = `SmartWork เวอร์ชัน ${info.version}`;
    };
    if (appInfo) showInfo(appInfo);
    else window.api.appInfo().then(i => { appInfo = i; showInfo(i); });

    const openDir = root.querySelector('#openDir');
    if (window.api.platform === 'web') openDir.hidden = true;   // เว็บ: ข้อมูลอยู่บนเซิร์ฟเวอร์ ไม่มีโฟลเดอร์ให้เปิด
    openDir.addEventListener('click', () => window.api.openDataDir());
    root.querySelector('#backup').addEventListener('click', () =>
        saveText(state.exportJson(), `SmartWork สำรอง ${todayKey()}.json`, 'json', 'ไฟล์สำรอง SmartWork'));
    root.querySelector('#restore').addEventListener('click', async () => {
        const files = await window.api.openFiles({ title: 'เลือกไฟล์สำรอง', filters: [{ name: 'ไฟล์สำรอง SmartWork', extensions: ['json'] }] });
        if (!files.length) return;
        let data;
        try { data = JSON.parse(decodeBytes(files[0].data)); } catch { return toast('ไฟล์สำรองเสียหรือไม่ใช่ไฟล์ของ SmartWork', 'error'); }
        if (!data || !Array.isArray(data.employees) || !Array.isArray(data.imports)) return toast('ไม่ใช่ไฟล์สำรองของ SmartWork', 'error');
        const ok = await confirmDialog({
            title: 'กู้คืนข้อมูล?',
            message: `ข้อมูลปัจจุบันจะถูกแทนที่ด้วยไฟล์ <b>${esc(files[0].name)}</b><br>(พนักงาน ${data.employees.length} คน · ไฟล์สแกน ${data.imports.length} ไฟล์)<br><br>
                      <span class="muted">ข้อมูลปัจจุบันยังมีสำเนาในโฟลเดอร์ backups</span>`,
            confirmLabel: 'กู้คืน', danger: true
        });
        if (!ok) return;
        await state.replaceDb(data);
        toast('กู้คืนข้อมูลแล้ว');
    });
    root.querySelector('#clearRecords').addEventListener('click', () => openClearRecords(state));
    root.querySelector('#reset').addEventListener('click', async () => {
        const ok = await confirmDialog({
            title: 'ล้างข้อมูลทั้งหมด?',
            message: 'พนักงาน ไฟล์สแกน การลา วันหยุด และหมายเหตุ จะถูกลบทั้งหมด<br><b>แนะนำให้กด "สำรองข้อมูลเป็นไฟล์" ก่อน</b>',
            confirmLabel: 'ล้างข้อมูล', danger: true
        });
        if (!ok) return;
        await state.replaceDb({ settings: db.settings });
        toast('ล้างข้อมูลแล้ว');
    });
}

/* ---------- ล้างข้อมูลการลงเวลา (เก็บพนักงานไว้) ---------- */

async function openClearRecords(state) {
    const db = state.getDb();
    const fy = fiscalYearStart(todayKey());
    const opts = { mode: 'before', before: fy, scans: true, leaves: true, remarks: true, holidays: false, backup: true };

    const preview = () => {
        const copy = JSON.parse(JSON.stringify(db));
        return clearRecords(copy, { ...opts, before: opts.mode === 'all' ? '' : opts.before });
    };
    const describe = r => {
        const parts = [];
        if (opts.scans) parts.push(`เวลาสแกน <b>${fmtNum(r.scanDays)}</b> วัน (${fmtNum(r.records)} รายการ${r.files ? `, ไฟล์ ${r.files} ไฟล์` : ''})`);
        if (opts.leaves) parts.push(`การลา <b>${fmtNum(r.leaves)}</b> รายการ`);
        if (opts.remarks) parts.push(`หมายเหตุ <b>${fmtNum(r.remarks)}</b> รายการ`);
        if (opts.holidays) parts.push(`วันหยุด <b>${fmtNum(r.holidays)}</b> วัน`);
        return parts.length ? `จะลบ: ${parts.join(' · ')}` : 'ยังไม่ได้เลือกข้อมูลที่จะล้าง';
    };

    const res = await modal({
        title: 'ล้างข้อมูลการลงเวลา',
        subtitle: `รายชื่อพนักงาน ${db.employees.length} คน และการตั้งค่า จะไม่ถูกลบ`,
        size: 'md',
        body: `
          <form id="clearForm" class="form-grid" style="grid-template-columns:1fr">
            <div class="field"><label>ช่วงที่จะล้าง</label>
              <label class="check"><input type="radio" name="mode" value="before" checked><span>เฉพาะข้อมูล<b>ก่อน</b>วันที่</span>
                <input type="date" class="input" name="before" value="${fy}" style="width:auto;margin-left:6px"></label>
              <div class="help">ค่าเริ่มต้น = วันเริ่มปีงบประมาณ ${esc(formatDate(fy, { long: true }))} — ข้อมูลตั้งแต่วันนี้เป็นต้นไปจะยังอยู่</div>
              <label class="check" style="margin-top:6px"><input type="radio" name="mode" value="all"><span>ทั้งหมด</span></label>
            </div>
            <div class="field"><label>ข้อมูลที่จะล้าง</label>
              <label class="check"><input type="checkbox" name="scans" checked><span>เวลาสแกน (ไฟล์ที่นำเข้า)</span></label>
              <label class="check"><input type="checkbox" name="leaves" checked><span>การลา <span class="muted">(การลาที่คร่อมวันที่เลือกจะเก็บไว้)</span></span></label>
              <label class="check"><input type="checkbox" name="remarks" checked><span>หมายเหตุ</span></label>
              <label class="check"><input type="checkbox" name="holidays"><span>วันหยุดในปฏิทิน</span></label>
            </div>
            <div class="banner banner-info" style="margin:0" id="clearPreview"></div>
            <label class="check"><input type="checkbox" name="backup" checked><span>สำรองข้อมูลเป็นไฟล์ก่อนล้าง <span class="muted">(แนะนำ)</span></span></label>
          </form>`,
        actions: [
            { label: 'ยกเลิก', kind: 'ghost', value: null },
            {
                label: 'ล้างข้อมูล', kind: 'danger', icon: 'trash', onClick: () => {
                    if (!opts.scans && !opts.leaves && !opts.remarks && !opts.holidays) { toast('เลือกข้อมูลที่จะล้างอย่างน้อย 1 อย่าง', 'error'); return false; }
                    if (opts.mode === 'before' && !isDateKey(opts.before)) { toast('กรุณาเลือกวันที่', 'error'); return false; }
                    return { ...opts };
                }
            }
        ],
        onMount(root) {
            const form = root.querySelector('#clearForm');
            const update = () => {
                opts.mode = form.querySelector('[name=mode]:checked').value;
                opts.before = form.before.value;
                for (const k of ['scans', 'leaves', 'remarks', 'holidays', 'backup']) opts[k] = form[k].checked;
                form.before.disabled = opts.mode === 'all';
                root.querySelector('#clearPreview').innerHTML = `${icon('info', 18)}<div>${describe(preview())}</div>`;
            };
            form.addEventListener('change', update);
            update();
        }
    });
    if (!res) return;

    const label = res.mode === 'all' ? 'ทั้งหมด' : `ก่อน ${formatDate(res.before)}`;
    const ok = await confirmDialog({
        title: 'ยืนยันการล้างข้อมูล?',
        message: `${describe(preview())}<br>ช่วง: <b>${esc(label)}</b><br><br>รายชื่อพนักงานยังอยู่ครบ`,
        confirmLabel: 'ล้างข้อมูล', danger: true
    });
    if (!ok) return;

    if (res.backup) {
        const saved = await saveText(state.exportJson(), `SmartWork สำรองก่อนล้างข้อมูล ${todayKey()}.json`, 'json', 'ไฟล์สำรอง SmartWork');
        if (!saved) return toast('ยกเลิกการล้างข้อมูล (ยังไม่ได้สำรองข้อมูล)', 'info');
    }
    const result = state.mutate(d => clearRecords(d, { ...res, before: res.mode === 'all' ? '' : res.before }));
    state.ui.date = '';
    state.ui.range = null;
    await state.flush();
    toast(`ล้างข้อมูลการลงเวลา (${label}) แล้ว (เวลาสแกน ${fmtNum(result.scanDays)} วัน)`, 'ok', 5000);
}
