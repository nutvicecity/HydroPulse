/**
 * ตัวต่อสำหรับ "เว็บแอป" — ทำหน้าที่แทน preload.js ของ Electron (window.api) เมื่อรันในเบราว์เซอร์
 *   ข้อมูลเก็บที่เซิร์ฟเวอร์ TKT (GET/PUT /api/smartwork/db เฉพาะแอดมิน) แทนไฟล์ db.json ในเครื่อง
 *   เปิดไฟล์ = กล่องเลือกไฟล์ของเบราว์เซอร์ · บันทึกไฟล์ = ดาวน์โหลด
 * ใช้เฉพาะรุ่นเว็บ (tools/build-web.mjs ใส่ไว้ใน index.html) — แอป Mac/PC ใช้ preload.js เดิม ไม่แตะไฟล์นี้
 */
(() => {
    if (window.api) return;

    const DB_URL = '/api/smartwork/db';
    let version = null;   // รุ่นของข้อมูลที่โหลดมา ส่งกลับตอนบันทึก — ถ้าอีกเครื่อง/แท็บบันทึกไปก่อน เซิร์ฟเวอร์จะปฏิเสธ (ไม่เขียนทับ)

    // ล็อกอินกลางเข้าที่ /sso/login ตรง ๆ (ไม่ผ่านหน้า login.html ของแอปประปา) — ใช้ได้ทั้ง water.thakhantho.com และ www.thakhantho.com
    // (แอปอยู่ใน iframe ใต้แถบ TKT — พาทั้งหน้ากลับไปล็อกอิน แล้วกลับมาที่ /smartwork/)
    const gotoLogin = () => { (window.top || window).location.href = '/sso/login?next=' + encodeURIComponent('/smartwork/'); };

    async function call(method, body) {
        let res;
        try {
            res = await fetch(DB_URL, {
                method,
                headers: body ? { 'Content-Type': 'application/json' } : {},
                body: body ? JSON.stringify(body) : undefined,
                credentials: 'same-origin',
                cache: 'no-store'
            });
        } catch (err) {
            throw new Error('ติดต่อเซิร์ฟเวอร์ไม่ได้ (ตรวจอินเทอร์เน็ต) — ข้อมูลยังไม่ถูกบันทึก');
        }
        if (res.status === 401) { gotoLogin(); throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'); }
        if (res.status === 403) throw new Error('บัญชีนี้ไม่มีสิทธิ์ใช้ SmartWork (เฉพาะผู้ดูแลระบบ)');
        const json = await res.json().catch(() => null);
        if (res.status === 409) throw new Error('ข้อมูลถูกแก้ไขจากเครื่องหรือแท็บอื่นแล้ว — โหลดหน้านี้ใหม่ก่อนแก้ไขต่อ (ข้อมูลของอีกฝั่งยังอยู่ครบ)');
        if (res.status === 413) throw new Error('ข้อมูลใหญ่เกินที่เซิร์ฟเวอร์รับได้');
        if (!res.ok || !json || !json.ok) throw new Error((json && json.error) || `เซิร์ฟเวอร์ตอบผิดพลาด (${res.status})`);
        return json;
    }

    function pickFiles({ multiple, filters }) {
        return new Promise(resolve => {
            const input = document.createElement('input');
            input.type = 'file';
            input.multiple = !!multiple;
            const exts = (filters || []).flatMap(f => f.extensions || []).filter(e => e !== '*');
            if (exts.length) input.accept = exts.map(e => '.' + e).join(',');
            input.style.display = 'none';
            const done = list => { input.remove(); resolve(list); };
            input.addEventListener('change', async () => {
                const out = [];
                for (const f of input.files) out.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
                done(out);
            });
            input.addEventListener('cancel', () => done([]));
            document.body.appendChild(input);
            input.click();
        });
    }

    function download(name, data) {
        const blob = new Blob([data]);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        return name;
    }

    window.api = {
        platform: 'web',
        async loadDb() {
            const json = await call('GET');
            version = json.version || null;
            return json.db || null;
        },
        async saveDb(text) {
            const json = await call('PUT', { db: text, baseVersion: version });
            version = json.version;
            return { ok: true, bytes: text.length, savedAt: json.savedAt };
        },
        appInfo: async () => ({ version: 'เว็บ', dataDir: 'เซิร์ฟเวอร์ TKT (เก็บบนเซิร์ฟเวอร์ สำรองอัตโนมัติวันละไฟล์)', platform: 'web' }),
        openFiles: opts => pickFiles(opts || {}),
        saveFile: async opts => download(opts.defaultName || 'export', opts.data),
        async readAsset(rel) {
            const res = await fetch(new URL(`assets/${rel}`, location.href), { credentials: 'same-origin' });
            if (!res.ok) throw new Error('โหลดไฟล์ฟอนต์/โลโก้ไม่สำเร็จ');
            return new Uint8Array(await res.arrayBuffer());
        },
        showInFolder: () => {},
        openDataDir: () => {},
        // ปิดแท็บ/รีเฟรช: ส่งบันทึกที่ค้างให้ทันที (state.flush ข้ามเองถ้าไม่มีอะไรเปลี่ยน)
        onBeforeClose: handler => window.addEventListener('beforeunload', () => { handler(); }),
        closeReady: () => {}
    };
})();
