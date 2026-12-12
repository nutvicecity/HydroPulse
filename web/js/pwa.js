/**
 * TKT Water Smart System - เว็บแอปเจ้าหน้าที่ (PWA): ติดตั้งลงหน้าจอหลัก + ใช้งานได้แม้ไม่มีสัญญาณ
 *
 *   TKTPwa.isStandalone()   เปิดจากไอคอนที่ติดตั้งแล้ว (ไม่ใช่แท็บเบราว์เซอร์)
 *   TKTPwa.canInstall()     เบราว์เซอร์พร้อมให้ติดตั้ง (Android/Chrome) · TKTPwa.install() เปิดหน้าต่างติดตั้ง
 *   TKTPwa.isIos()          iPhone/iPad (ติดตั้งด้วยเมนูแชร์ → เพิ่มลงในหน้าจอโฮม)
 *   TKTPwa.onChange(cb)     แจ้งเมื่อสถานะติดตั้งเปลี่ยน
 *
 * ออฟไลน์: ไฟล์ตัวแอปเก็บโดย sw.js · ทะเบียนผู้ใช้น้ำ (ข้อมูลส่วนบุคคล) เก็บใน localStorage "tkt.app.customers.v1" **เฉพาะเมื่อติดตั้งแล้ว**
 *   (ผู้ใช้ตั้งใจใช้เครื่องนี้เป็นแอปของตัวเอง — เหมือน APK) · เปิดในแท็บเบราว์เซอร์ธรรมดาไม่เก็บ · ล้างตอนออกจากระบบ (js/auth.js)
 * ต้องโหลดต่อจาก js/customers.js (ถ้าโหลดไม่ได้เพราะไม่มีสัญญาณ จะใส่ทะเบียนที่เก็บไว้ให้แทน)
 * ไม่ทำอะไรในแอป Android (Capacitor) — มีที่เก็บออฟไลน์ของตัวเองอยู่แล้ว
 */
window.TKTPwa = (() => {
  const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const KEY_CUSTOMERS = "tkt.app.customers.v1";
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } };
  const parse = s => { try { return JSON.parse(s); } catch (e) { return null; } };
  const isStandalone = () => { try { return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true; } catch (e) { return false; } };
  const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  // ---- ติดตั้ง ----
  let deferred = null;
  const listeners = [];
  const changed = () => listeners.forEach(cb => { try { cb(); } catch (e) { /* ไม่เป็นไร */ } });
  if (!native) {
    window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferred = e; changed(); });
    window.addEventListener("appinstalled", () => { deferred = null; changed(); });
  }

  // ---- ทะเบียนสำหรับใช้ออฟไลน์ (เฉพาะแอปที่ติดตั้งแล้ว) ----
  const items = c => c && Array.isArray(c.items) ? c.items : null;
  function syncRegister() {
    if (native || !isStandalone()) return;
    const cur = window.TKTCustomers;
    if (items(cur) && cur.items.length) {
      const old = parse(get(KEY_CUSTOMERS));
      // เขียนเมื่อเปลี่ยนจริง (ไฟล์ ~1.4 MB ไม่เขียนซ้ำทุกครั้งที่เปิด)
      if (!old || old.importedAt !== cur.importedAt || (old.total || 0) !== (cur.total ?? cur.items.length)) {
        set(KEY_CUSTOMERS, JSON.stringify({ importedAt: cur.importedAt || null, total: cur.total ?? cur.items.length, items: cur.items }));
      }
    } else {
      const saved = parse(get(KEY_CUSTOMERS));
      if (items(saved) && saved.items.length) window.TKTCustomers = { importedAt: saved.importedAt, total: saved.total, items: saved.items, offlineCopy: true };
    }
  }
  syncRegister();

  // ---- service worker ----
  if (!native && "serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => {
      // reg.update() ล้มเหลวตอนออฟไลน์ได้ (เช็กรุ่นใหม่ของ sw.js ไม่ได้) — ไม่ใช่ปัญหา ใช้รุ่นที่ติดตั้งไว้ต่อ
      navigator.serviceWorker.register((window.TKT_BASE || "") + "/sw.js", { scope: (window.TKT_BASE || "") + "/" }).then(reg => reg.update().catch(() => {})).catch(() => { /* ไม่รองรับ/ถูกปิด: ใช้เว็บปกติ */ });
    });
  }

  return {
    isStandalone, isIos, native,
    canInstall: () => !!deferred,
    install: async () => { if (!deferred) return false; deferred.prompt(); const r = await deferred.userChoice.catch(() => null); deferred = null; changed(); return !!(r && r.outcome === "accepted"); },
    onChange: cb => listeners.push(cb),
    clearOffline: () => { try { localStorage.removeItem(KEY_CUSTOMERS); localStorage.removeItem("tkt.app.user.v1"); } catch (e) { /* ไม่เป็นไร */ } }
  };
})();
