/**
 * TKT Water Smart System - ปุ่มย้อนกลับ (ปุ่ม Back ของ Android / ปุ่มย้อนกลับของเบราว์เซอร์) ให้ย้อนทีละขั้นภายในแอป แทนที่จะออกจากแอปทันที
 *
 *   TKTBack.registerTabs(group, firstTab, activate)   ลงทะเบียนกลุ่มแท็บ (เช่น แถบเมนูล่าง) — activate(name) แสดงแท็บนั้น
 *   TKTBack.tab(group, name)                          ผู้ใช้เปลี่ยนแท็บ → จำไว้ ปุ่มย้อนกลับจะกลับแท็บก่อนหน้า
 *   TKTBack.pushLayer(id, close)                      เปิดหน้าซ้อน (หน้าตัวอย่างพิมพ์, สลิป ฯลฯ) → ปุ่มย้อนกลับ = เรียก close()
 *   TKTBack.releaseLayer(id)                          ปิดหน้าซ้อนด้วยปุ่มของหน้านั้นเอง → เก็บประวัติให้เรียบร้อย
 *
 * ทำงานผ่าน history.pushState/popstate: ใน WebView ของ Capacitor ปุ่ม Back เรียก history.back() ก่อนถ้ายังมีประวัติ
 * (ไม่ต้องใช้ปลั๊กอินเพิ่ม) · เหลือหน้าแรกหน้าเดียว = ปุ่ม Back ออกจากแอปตามปกติของ Android
 */
window.TKTBack = (() => {
  const trail = [];            // ลำดับสิ่งที่ผู้ใช้ "เข้าไป": { kind: "layer"|"tab", id | group, name, close }
  const groups = {};           // group → { stack:[แท็บที่เปิดอยู่ล่าสุดท้ายสุด], activate }
  let ignore = 0;              // popstate ที่เกิดจาก history.back() ที่เราเรียกเอง (ปิดหน้าซ้อนด้วยปุ่มของหน้า)
  let deferred = [];           // pushState ที่ต้องรอให้ back ที่ค้างอยู่เสร็จก่อน (กันชนกันเมื่อปิดแล้วเปิดใหม่ทันที)

  const canPush = () => Boolean(window.history && history.pushState);
  // เพิ่มรายการลงประวัติของเบราว์เซอร์ — ถ้ายังมี history.back() ที่เราสั่งค้างอยู่ ต้องรอให้เสร็จก่อน (ไม่งั้น pushState ชนกับ back) ; entry.pushed บอกว่าลงประวัติจริงแล้วหรือยัง
  const record = (entry, marker) => {
    entry.marker = marker; trail.push(entry);
    if (!canPush()) { entry.pushed = false; return; }
    if (ignore > 0) { entry.pushed = false; deferred.push(entry); }
    else { history.pushState(marker, ""); entry.pushed = true; }
  };

  function registerTabs(group, firstTab, activate) { groups[group] = { stack: [firstTab], activate }; }

  function tab(group, name) {
    const g = groups[group];
    if (!g || g.stack[g.stack.length - 1] === name) return;
    g.stack.push(name);
    record({ kind: "tab", group, name }, { tkt: "tab", group, name });
  }

  function pushLayer(id, close) { record({ kind: "layer", id, close }, { tkt: "layer", id }); }

  function releaseLayer(id) {
    const i = trail.map(t => t.kind === "layer" && t.id).lastIndexOf(id);
    if (i < 0) return;
    const entry = trail[i];
    trail.splice(i, 1);
    if (!entry.pushed) { deferred = deferred.filter(d => d !== entry); return; }   // ยังไม่เคยลงประวัติ (เปิดแล้วปิดทันที) — ไม่ต้องถอยประวัติ
    const onTop = !trail.slice(i).some(t => t.pushed);                              // ไม่มีรายการอื่นที่ลงประวัติซ้อนอยู่ข้างบน
    if (onTop && canPush()) { ignore++; history.back(); }
  }

  window.addEventListener("popstate", () => {
    if (ignore > 0) {
      ignore--;
      if (ignore === 0 && deferred.length) { const d = deferred; deferred = []; d.forEach(e => { history.pushState(e.marker, ""); e.pushed = true; }); }
      return;
    }
    const t = trail.pop();
    if (!t) return;                       // ไม่มีอะไรให้ย้อน — เบราว์เซอร์/แอปจัดการเอง
    if (t.kind === "layer") { t.close(); return; }
    const g = groups[t.group];
    if (g && g.stack.length > 1) { g.stack.pop(); g.activate(g.stack[g.stack.length - 1]); }
  });

  return { registerTabs, tab, pushLayer, releaseLayer, _trail: () => trail.map(t => t.kind + ":" + (t.id || t.group + "/" + t.name)) };
})();
