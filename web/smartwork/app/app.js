/**
 * SmartWork — จุดเริ่มต้นของหน้าจอ: แถบเมนูซ้าย + สลับหน้า
 */
import * as state from './state.js';
import { icon } from './ui/icons.js';
import { esc, toast } from './ui/dom.js';
import { unknownUids } from './core/model.js';
import { relativeTime } from './core/dates.js';

import * as dashboard from './pages/dashboard.js';
import * as attendance from './pages/attendance.js';
import * as importer from './pages/import.js';
import * as employees from './pages/employees.js';
import * as leaves from './pages/leaves.js';
import * as calendar from './pages/calendar.js';
import * as reports from './pages/reports.js';
import * as settings from './pages/settings.js';

const PAGES = [
    { id: 'dashboard', label: 'ภาพรวม', icon: 'home', mod: dashboard },
    { id: 'attendance', label: 'การลงเวลา', icon: 'clock', mod: attendance },
    { id: 'import', label: 'นำเข้าไฟล์สแกน', icon: 'upload', mod: importer },
    { id: 'employees', label: 'พนักงาน', icon: 'users', mod: employees },
    { id: 'leaves', label: 'การลา', icon: 'leave', mod: leaves },
    { id: 'calendar', label: 'ปฏิทินวันหยุด', icon: 'calendar', mod: calendar },
    { id: 'reports', label: 'รายงาน', icon: 'report', mod: reports },
    { id: 'settings', label: 'ตั้งค่า', icon: 'settings', mod: settings, bottom: true }
];

let current = 'dashboard';
let params = {};
let cleanup = null;
const pageEl = document.getElementById('page');
const navEl = document.getElementById('nav');

/** ไปหน้าอื่น — params ใช้ส่งค่า เช่น { date } หรือ { uid } */
export function go(id, p = {}) {
    current = PAGES.some(x => x.id === id) ? id : 'dashboard';
    params = p;
    renderNav();
    renderPage(true);
}

function renderNav() {
    const db = state.getDb();
    const engine = state.getEngine();
    const unknown = unknownUids(engine.scans, db.employees).length;
    const badges = { import: unknown, employees: 0 };
    const item = p => `
        <button type="button" class="nav-item ${p.id === current ? 'active' : ''}" data-id="${p.id}">
            ${icon(p.icon, 18)}<span>${p.label}</span>
            ${badges[p.id] ? `<em class="nav-badge" title="รหัสที่ยังไม่มีชื่อพนักงาน">${badges[p.id]}</em>` : ''}
        </button>`;
    navEl.innerHTML = `
        <div class="nav-group">${PAGES.filter(p => !p.bottom).map(item).join('')}</div>
        <div class="nav-group nav-bottom">${PAGES.filter(p => p.bottom).map(item).join('')}</div>`;
    document.getElementById('orgName').textContent = db.settings.orgName || '';
}

function renderPage(scrollTop = false) {
    const page = PAGES.find(p => p.id === current);
    if (cleanup) { try { cleanup(); } catch (err) { console.error(err); } cleanup = null; }
    const keepScroll = scrollTop ? 0 : pageEl.parentElement.scrollTop;
    pageEl.dataset.page = current;
    try {
        cleanup = page.mod.render(pageEl, { go, params, state }) || null;
    } catch (err) {
        console.error(err);
        pageEl.innerHTML = `<div class="card error-card">${icon('alert', 20)} เกิดข้อผิดพลาดในหน้านี้: ${esc(err.message)}</div>`;
    }
    pageEl.parentElement.scrollTop = keepScroll;
}

function renderSaveState() {
    const s = state.saveStatus();
    const box = document.getElementById('saveState');
    if (!s.ok) {
        box.innerHTML = `<span class="dot dot-err"></span>บันทึกไม่สำเร็จ`;
        box.title = s.error;
        return;
    }
    box.innerHTML = s.savedAt ? `<span class="dot"></span>บันทึกอัตโนมัติ · ${relativeTime(s.savedAt)}` : '';
    box.title = '';
}

navEl.addEventListener('click', e => {
    const b = e.target.closest('.nav-item');
    if (b) go(b.dataset.id);
});

state.subscribe(reason => {
    if (reason === 'saved') {
        renderSaveState();
        if (!state.saveStatus().ok) toast('บันทึกข้อมูลไม่สำเร็จ: ' + state.saveStatus().error, 'error', 6000);
        return;
    }
    renderNav();
    if (reason !== 'silent') renderPage(false);
});

window.api.onBeforeClose(async () => {
    await state.flush();
    window.api.closeReady();
});

setInterval(renderSaveState, 30000);

// กันไม่ให้หน้าต่างเปิดไฟล์ที่ลากมาวางผิดที่ (นอกกรอบนำเข้า)
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => e.preventDefault());

// คีย์ลัด ⌘1–⌘8 (Mac) / Ctrl+1–8 (Windows) สลับหน้า
document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && /^[1-8]$/.test(e.key)) {
        go(PAGES[+e.key - 1].id);
        e.preventDefault();
    }
});

// ปรับหน้าตาตามระบบ (Mac: แถบเมนูโปร่งแสง + ปุ่มหน้าต่างมุมซ้ายบน / Windows: กรอบหน้าต่างปกติ)
document.body.classList.add(`platform-${window.api.platform || 'darwin'}`);

(async function start() {
    try {
        await state.load();
    } catch (err) {
        console.error(err);
        toast('โหลดข้อมูลไม่สำเร็จ: ' + err.message, 'error', 8000);
    }
    go('dashboard');
})();
