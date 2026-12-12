/**
 * บันทึกไฟล์ผ่านกล่อง "บันทึกเป็น" ของระบบ แล้วแจ้งผล (พร้อมปุ่มเปิดโฟลเดอร์)
 */
import { toast } from '../ui/dom.js';

export function xlsxLib() {
    if (!window.XLSX || !window.XLSX.utils) throw new Error('ไลบรารี Excel ยังไม่พร้อม');
    return window.XLSX;
}

/** ชื่อไฟล์ที่ปลอดภัย (ตัดอักขระที่ใช้ไม่ได้ในชื่อไฟล์) */
export function safeName(name) {
    return String(name).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
}

async function save(defaultName, data, filters) {
    const path = await window.api.saveFile({ defaultName: safeName(defaultName), data, filters });
    if (!path) return null;
    toast(`บันทึกไฟล์แล้ว: ${path.split(/[\\/]/).pop()}`, 'ok', 4500);
    window.api.showInFolder(path);
    return path;
}

export function saveWorkbook(wb, defaultName) {
    const X = xlsxLib();
    const data = X.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true });
    return save(defaultName.endsWith('.xlsx') ? defaultName : `${defaultName}.xlsx`, new Uint8Array(data),
        [{ name: 'Excel', extensions: ['xlsx'] }]);
}

export function savePdf(doc, defaultName) {
    const data = new Uint8Array(doc.output('arraybuffer'));
    return save(defaultName.endsWith('.pdf') ? defaultName : `${defaultName}.pdf`, data,
        [{ name: 'PDF', extensions: ['pdf'] }]);
}

export function saveText(text, defaultName, ext, label) {
    return save(defaultName, text, [{ name: label, extensions: [ext] }]);
}
