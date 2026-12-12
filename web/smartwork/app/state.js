/**
 * สถานะกลางของแอป: ฐานข้อมูล + เครื่องคำนวณ (engine) + การบันทึกอัตโนมัติ
 *   - แก้ข้อมูลผ่าน mutate(fn) เสมอ → ระบบสร้าง engine ใหม่, บันทึกลงดิสก์, และแจ้งหน้าจอให้วาดใหม่
 */
import { createEmptyDb, normalizeDb } from './core/model.js';
import { createEngine } from './core/attendance.js';

const listeners = new Set();
let db = createEmptyDb();
let engine = createEngine(db);
let saveTimer = null;
let dirty = false;   // มีการแก้ไขที่ยังไม่ได้บันทึก
let saving = Promise.resolve();
let lastSave = { ok: true, savedAt: null, error: '' };

export const ui = {
    // ค่าที่จำไว้ข้ามหน้า (วันที่ที่กำลังดู ฯลฯ)
    date: '',
    month: ''
};

export function getDb() { return db; }
export function getEngine() { return engine; }
export function saveStatus() { return lastSave; }

export function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

function emit(reason) {
    listeners.forEach(fn => {
        try { fn(reason); } catch (err) { console.error(err); }
    });
}

export async function load() {
    const text = await window.api.loadDb();
    db = text ? normalizeDb(JSON.parse(text)) : createEmptyDb();
    engine = createEngine(db);
    dirty = !text;
    if (!text) await flush();
    emit('load');
}

/** แก้ไขข้อมูล แล้วบันทึกอัตโนมัติ */
export function mutate(fn, reason = 'change') {
    const result = fn(db);
    engine = createEngine(db);
    dirty = true;
    scheduleSave();
    emit(reason);
    return result;
}

/** แทนที่ฐานข้อมูลทั้งชุด (กู้คืนข้อมูลสำรอง / ล้างข้อมูล) */
export async function replaceDb(raw) {
    db = normalizeDb(raw);
    engine = createEngine(db);
    dirty = true;
    await flush();
    emit('load');
}

function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; flush(); }, 400);
}

export function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!dirty) return saving;           // ไม่มีอะไรเปลี่ยน ไม่ต้องบันทึกซ้ำ (เว็บ: ไม่ยิงเซิร์ฟเวอร์เปล่า ๆ ตอนปิดแท็บ)
    dirty = false;
    const json = JSON.stringify(db);
    saving = saving.then(() => window.api.saveDb(json))
        .then(res => { lastSave = { ok: true, savedAt: res.savedAt, error: '' }; emit('saved'); })
        .catch(err => { dirty = true; lastSave = { ok: false, savedAt: lastSave.savedAt, error: String(err.message || err) }; emit('saved'); });
    return saving;
}

export function exportJson() {
    return JSON.stringify({ app: 'SmartWork', exportedAt: new Date().toISOString(), ...db }, null, 1);
}
