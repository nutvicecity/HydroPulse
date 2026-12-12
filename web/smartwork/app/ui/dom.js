/**
 * ตัวช่วยสร้างหน้าจอ: escape ข้อความ, กล่องโต้ตอบ (modal), แจ้งเตือน (toast),
 * ช่องเลือกพนักงานแบบค้นหาได้ (combobox), รูปประจำตัว (avatar)
 */
import { icon } from './icons.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/** สร้าง element จาก HTML string (คืน element แรก) */
export function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
}

export function fmtNum(n) {
    return Number(n || 0).toLocaleString('th-TH');
}

/** ค้นหาชื่อแบบไม่สนลำดับคำ: 'ใจดี สมช' ตรงกับ 'สมชาย ใจดี' */
export function matchText(haystack, query) {
    const text = String(haystack || '').toLowerCase().replace(/\s+/g, ' ');
    const tokens = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
    return tokens.every(t => text.includes(t));
}

/* ---------- Avatar ---------- */

const AVATAR_TINTS = ['#d6f5ef', '#dbeafe', '#fde7d3', '#ede4fb', '#fbe1e8', '#e2f0d9', '#fff1c2'];

export function initials(name) {
    const parts = String(name || '').trim().split(/\s+/);
    return (parts[0] || '?').slice(0, 1) + (parts[1] ? parts[1].slice(0, 1) : '');
}

export function avatar(emp, size = 34) {
    if (emp && emp.photo) {
        return `<span class="avatar" style="width:${size}px;height:${size}px"><img src="${emp.photo}" alt=""></span>`;
    }
    const seed = String(emp ? emp.uid : '0').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    const bg = AVATAR_TINTS[seed % AVATAR_TINTS.length];
    return `<span class="avatar" style="width:${size}px;height:${size}px;background:${bg};font-size:${Math.round(size * 0.38)}px">${esc(initials(emp ? emp.name : '?'))}</span>`;
}

/* ---------- Toast ---------- */

export function toast(message, kind = 'ok', ms = 3200) {
    let host = $('#toasts');
    if (!host) { host = el('<div id="toasts" class="toasts" role="status" aria-live="polite"></div>'); document.body.append(host); }
    const ic = kind === 'error' ? 'alert' : kind === 'info' ? 'info' : 'check';
    const t = el(`<div class="toast toast-${kind}">${icon(ic, 18)}<span>${esc(message)}</span></div>`);
    host.append(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}

/* ---------- Modal ---------- */

/**
 * เปิดกล่องโต้ตอบ
 * @param {object} o { title, body (html), size: 'sm'|'md'|'lg', actions: [{label, kind, value, icon}], onMount(root, close) }
 * @returns Promise<value> — ค่า value ของปุ่มที่กด หรือ null เมื่อปิด
 */
export function modal(o) {
    return new Promise(resolve => {
        const actions = (o.actions || [{ label: 'ปิด', kind: 'ghost', value: null }]).map((a, i) =>
            `<button type="button" class="btn btn-${a.kind || 'ghost'}" data-i="${i}">${a.icon ? icon(a.icon, 16) : ''}${esc(a.label)}</button>`).join('');
        const root = el(`
            <div class="modal-backdrop">
              <div class="modal modal-${o.size || 'md'}" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">
                <header class="modal-head">
                  <div>
                    <h2>${esc(o.title)}</h2>
                    ${o.subtitle ? `<p class="muted">${esc(o.subtitle)}</p>` : ''}
                  </div>
                  <button type="button" class="icon-btn" data-close aria-label="ปิด">${icon('x', 18)}</button>
                </header>
                <div class="modal-body">${o.body || ''}</div>
                <footer class="modal-foot">${o.footerLeft || '<span></span>'}<div class="modal-actions">${actions}</div></footer>
              </div>
            </div>`);
        let done = false;
        const close = (value = null) => {
            if (done) return;
            done = true;
            root.classList.remove('show');
            document.removeEventListener('keydown', onKey, true);
            setTimeout(() => root.remove(), 180);
            resolve(value);
        };
        const onKey = (e) => {
            if (e.key === 'Escape') { e.stopPropagation(); close(null); }
        };
        root.addEventListener('mousedown', e => { if (e.target === root) close(null); });
        root.querySelector('[data-close]').addEventListener('click', () => close(null));
        root.querySelectorAll('.modal-actions button').forEach(btn => {
            btn.addEventListener('click', async () => {
                const a = o.actions[+btn.dataset.i];
                if (a.onClick) {
                    const r = await a.onClick(root, close);
                    if (r === false) return;           // onClick คืน false = ยังไม่ปิด (เช่น ข้อมูลไม่ครบ)
                    if (r !== undefined) return close(r);
                }
                close(a.value === undefined ? a.label : a.value);
            });
        });
        document.addEventListener('keydown', onKey, true);
        document.body.append(root);
        requestAnimationFrame(() => root.classList.add('show'));
        if (o.onMount) o.onMount(root, close);
        const first = root.querySelector('[autofocus], .modal-body input:not([type=hidden]):not([type=file]):not(.combo-input), .modal-body select');
        if (first) setTimeout(() => first.focus(), 60);
    });
}

export async function confirmDialog({ title, message, confirmLabel = 'ยืนยัน', danger = false }) {
    const r = await modal({
        title,
        size: 'sm',
        body: `<p class="confirm-text">${message}</p>`,
        actions: [
            { label: 'ยกเลิก', kind: 'ghost', value: false },
            { label: confirmLabel, kind: danger ? 'danger' : 'primary', value: true }
        ]
    });
    return r === true;
}

/* ---------- Employee combobox ---------- */

/**
 * ช่องค้นหาพนักงานพร้อมรายชื่อแนะนำ
 * @param {HTMLElement} host ที่วาง
 * @param {object} o { employees, value (uid), placeholder, onChange(uid), allowEmpty }
 */
export function employeePicker(host, o) {
    const list = o.employees || [];
    const wrap = el(`
        <div class="combo">
          <span class="combo-ic">${icon('search', 16)}</span>
          <input type="text" class="input combo-input" placeholder="${esc(o.placeholder || 'พิมพ์ชื่อหรือรหัส…')}" autocomplete="off" spellcheck="false">
          <button type="button" class="combo-clear" aria-label="ล้าง" hidden>${icon('x', 14)}</button>
          <div class="combo-list" role="listbox" hidden></div>
        </div>`);
    host.replaceChildren(wrap);
    const input = wrap.querySelector('input');
    const box = wrap.querySelector('.combo-list');
    const clear = wrap.querySelector('.combo-clear');
    let value = o.value || '';
    let active = 0;
    let shown = [];

    const label = uid => {
        const e = list.find(x => x.uid === uid);
        return e ? `${e.name} (${e.uid})` : '';
    };
    const set = (uid, fire = true) => {
        value = uid || '';
        input.value = label(value);
        clear.hidden = !value;
        box.hidden = true;
        if (fire && o.onChange) o.onChange(value);
    };
    const render = () => {
        const q = input.value.trim();
        shown = list.filter(e => !q || matchText(`${e.name} ${e.uid} ${e.dept}`, q)).slice(0, 60);
        active = Math.min(active, Math.max(0, shown.length - 1));
        box.innerHTML = shown.length
            ? shown.map((e, i) => `<div class="combo-opt ${i === active ? 'active' : ''}" data-uid="${esc(e.uid)}" role="option">
                    ${avatar(e, 26)}<span class="combo-name">${esc(e.name)}</span><span class="combo-meta">${esc(e.dept || '')} · ${esc(e.uid)}</span></div>`).join('')
            : '<div class="combo-empty">ไม่พบรายชื่อ</div>';
        box.hidden = false;
    };
    input.addEventListener('focus', () => { input.select(); render(); });
    input.addEventListener('input', () => { active = 0; render(); });
    input.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') { active = Math.min(active + 1, shown.length - 1); render(); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); render(); e.preventDefault(); }
        else if (e.key === 'Enter') { if (shown[active]) set(shown[active].uid); e.preventDefault(); }
        else if (e.key === 'Escape' && !box.hidden) { box.hidden = true; input.value = label(value); e.stopPropagation(); }
    });
    input.addEventListener('blur', () => setTimeout(() => {
        box.hidden = true;
        if (!input.value.trim() && o.allowEmpty) set('', value !== '');
        else input.value = label(value);
    }, 150));
    box.addEventListener('mousedown', e => {
        const opt = e.target.closest('.combo-opt');
        if (opt) { e.preventDefault(); set(opt.dataset.uid); input.blur(); }
    });
    clear.addEventListener('click', () => { set(''); input.focus(); });
    set(value, false);
    return { get value() { return value; }, set: uid => set(uid, false), focus: () => input.focus() };
}

/* ---------- Segmented control ---------- */

export function segmented(options, value, name) {
    return `<div class="seg" role="tablist" data-name="${esc(name)}">${options.map(o =>
        `<button type="button" role="tab" class="seg-btn ${o.value === value ? 'on' : ''}" data-value="${esc(o.value)}">${o.icon ? icon(o.icon, 15) : ''}${esc(o.label)}</button>`).join('')}</div>`;
}

export function onSegment(root, name, fn) {
    const seg = root.querySelector(`.seg[data-name="${name}"]`);
    if (!seg) return;
    seg.addEventListener('click', e => {
        const b = e.target.closest('.seg-btn');
        if (!b) return;
        seg.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('on', x === b));
        fn(b.dataset.value);
    });
}

/** อ่านค่าจากฟอร์ม → object */
export function formValues(form) {
    const out = {};
    form.querySelectorAll('[name]').forEach(f => {
        if (f.type === 'checkbox') out[f.name] = f.checked;
        else if (f.type === 'radio') { if (f.checked) out[f.name] = f.value; }
        else out[f.name] = f.value;
    });
    return out;
}

export function showErrors(form, errors) {
    form.querySelectorAll('.field-error').forEach(x => x.remove());
    form.querySelectorAll('.invalid').forEach(x => x.classList.remove('invalid'));
    Object.entries(errors).forEach(([name, msg]) => {
        const f = form.querySelector(`[name="${name}"]`);
        if (!f) return;
        f.classList.add('invalid');
        f.closest('.field')?.append(el(`<div class="field-error">${esc(msg)}</div>`));
    });
    const first = form.querySelector('.invalid');
    if (first) first.focus();
    return Object.keys(errors).length === 0;
}

/** ย่อรูป → JPEG data URL (สี่เหลี่ยมจัตุรัส ตัดกลาง) */
export function resizeImage(file, size = 256) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            const s = Math.min(img.width, img.height);
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = size;
            const ctx = canvas.getContext('2d');
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
            URL.revokeObjectURL(url);
            resolve(canvas.toDataURL('image/jpeg', 0.85));
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('อ่านไฟล์รูปไม่ได้')); };
        img.src = url;
    });
}

/** ปุ่ม/ป้ายสถานะ */
export function statusChip(status, text) {
    const ic = { ontime: 'check', late: 'timer', absent: 'userX', leave: 'leave', holiday: 'sun', nodata: 'info' }[status] || 'info';
    return `<span class="chip chip-${status}">${icon(ic, 13)}${esc(text)}</span>`;
}

export function emptyState(ic, title, text, actionHtml = '') {
    return `<div class="empty">
        <div class="empty-ic">${icon(ic, 30)}</div>
        <h3>${esc(title)}</h3>
        <p>${text}</p>
        ${actionHtml}
    </div>`;
}
