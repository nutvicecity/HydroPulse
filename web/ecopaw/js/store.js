/**
 * EcoPaw — ที่เก็บข้อมูลของต้นแบบ (ทุกอย่างอยู่ในเครื่อง)
 * ต้นแบบใช้ localStorage; ของจริงจะเป็น IndexedDB เข้ารหัสด้วย PIN (docs/OFFLINE.md ข้อ 5)
 * ทุกการบันทึกเข้า outbox ก่อนเสมอ → ซิงก์เมื่อมีเน็ต (ต้นแบบจำลองการส่ง ไม่มี server)
 */
/** สถานะเน็ต: ของจริง + สวิตช์ "จำลองไม่มีสัญญาณ" สำหรับสาธิตคิวออฟไลน์ */
window.Net = {
  sim: false,
  online() { return navigator.onLine && !this.sim; }
};

window.Store = (() => {
  const KEY = "ecopaw.proto.v1";   // เว็บแอปกับแดชบอร์ดเปิดจากเว็บเดียวกัน = ใช้ข้อมูลชุดเดียวกัน (จำลองการซิงก์ผ่าน server)
  let db = migrate(load()) || MockData.buildEmpty();
  const subs = [];
  save();

  /** ข้อมูลรุ่นเก่า (version 1) มีขอบเขตหมู่บ้านเป็นตารางสี่เหลี่ยมสมมติ และจุดคอกเรียงตามตารางนั้น → ทิ้งแล้วสร้างชุดสมมติใหม่ (เป็นข้อมูลสมมติทั้งหมด ไม่มีของจริง) */
  function migrate(d) {
    if (!d) return null;
    if ((d.version || 1) >= 3) return d;
    // รุ่นเก่า = ข้อมูลสมมติทั้งหมด → ล้างเป็นชุดว่างเพื่อใส่ข้อมูลจริง แต่เก็บขอบเขตหมู่บ้านที่วาดเองไว้
    const e = MockData.buildEmpty();
    (d.villages || []).forEach(v => { const t = v.poly && e.villages.find(x => x.id === v.id); if (t) { t.poly = v.poly; t.boundaryAt = v.boundaryAt; } });
    return e;
  }
  function load() { try { const s = localStorage.getItem(KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* โหมดส่วนตัว: ใช้ต่อได้แต่ไม่จำ */ } }
  function changed() { save(); subs.forEach(f => f()); }
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now() + "-" + Math.random().toString(16).slice(2));
  const DAY = 864e5;

  // ---------- อ่าน ----------
  const sp = code => db.species[code];
  const village = id => db.villages.find(v => v.id === id);
  const premise = id => db.premises.find(p => p.id === id);
  const owner = id => db.owners.find(o => o.id === id);
  const animalsAt = pid => db.animals.filter(a => a.premiseId === pid && a.status === "alive");
  const inCampaign = a => db.campaign.species.includes(a.species) && a.status === "alive";

  // ผลล่าสุดของสัตว์ในรอบนี้
  let vaxIndex = null;
  function indexVax() {
    vaxIndex = {};
    db.vaccinations.forEach(v => { if (v.campaignId === db.campaign.id) { const p = vaxIndex[v.animalId]; if (!p || p.at <= v.at) vaxIndex[v.animalId] = v; } });
  }
  const lastVax = aid => { if (!vaxIndex) indexVax(); return vaxIndex[aid] || null; };

  /** นัดฉีดซ้ำ: คำนวณจากเหตุผลที่ไม่ได้ฉีด */
  function followupOf(a) {
    const v = lastVax(a.id);
    if (!v || v.result === "given") return null;
    const at = new Date(v.at).getTime();
    let due;
    // อายุน้อย: นับจากวันที่บันทึก (ไม่ใช่วันนี้ — ไม่อย่างนั้นวันนัดเลื่อนไปเรื่อย ๆ และไม่มีวันเลยนัด) · ไม่ทราบอายุ (นำเข้าจาก Excel) = นัดอีก 30 วัน
    if (v.result === "skip_young") due = at + (a.ageMonths == null ? 1 : Math.max(0, 4 - a.ageMonths)) * 30 * DAY;
    else if (v.result === "skip_pregnant") due = at + (Math.max(0, 9.5 - a.pregnantMonths) + 1) * 30 * DAY;
    else if (v.result === "skip_uncatchable") due = at + 7 * DAY;
    else due = at + 14 * DAY;
    return { animal: a, reason: v.result, due: new Date(due), overdue: due < Date.now() };
  }

  function statsFor(animals) {
    const s = { eligible: 0, given: 0, skip: 0, pending: 0, reasons: { skip_pregnant: 0, skip_young: 0, skip_uncatchable: 0, skip_sick: 0 } };
    animals.filter(inCampaign).forEach(a => {
      s.eligible++;
      const v = lastVax(a.id);
      if (!v) s.pending++;
      else if (v.result === "given") s.given++;
      else { s.skip++; s.reasons[v.result]++; }
    });
    s.pct = s.eligible ? (s.given / s.eligible) * 100 : 0;
    return s;
  }
  const premiseIdsIn = vid => new Set(db.premises.filter(p => p.villageId === vid).map(p => p.id));
  function villageStats(vid) {
    const ids = premiseIdsIn(vid);
    return statsFor(db.animals.filter(a => ids.has(a.premiseId)));
  }
  function premiseStatus(pid) {
    const animals = animalsAt(pid);
    const s = statsFor(animals);
    const overdue = animals.some(a => { const f = followupOf(a); return f && f.overdue; });
    if (overdue) return "hot";
    if (!s.eligible) return "none";
    if (s.pending === 0) return s.skip ? "followup" : "done";
    return s.given + s.skip > 0 ? "partial" : "todo";
  }
  function overview() {
    const alive = db.animals.filter(a => a.status === "alive");
    const s = statsFor(alive);
    const fus = alive.map(followupOf).filter(Boolean);
    return {
      alive: alive.length, ...s,
      followups: fus.length, overdue: fus.filter(f => f.overdue).length,
      cases: db.cases.length, unpinned: db.premises.filter(p => p.lat == null).length,
      premises: db.premises.length
    };
  }

  // ---------- เขียน (ทุกครั้งเข้า outbox) ----------
  function queue(type, payload) { db.outbox.push({ id: uuid(), type, payload, at: new Date().toISOString() }); }

  function recordVaccination(pid, animalIds, result, gps) {
    const at = new Date().toISOString();
    animalIds.forEach(aid => {
      const v = { id: uuid(), animalId: aid, campaignId: db.campaign.id, result, at, staff: "ฉัน", lat: gps?.lat ?? null, lng: gps?.lng ?? null, acc: gps?.acc ?? null, synced: false };
      db.vaccinations.push(v);
      queue("vaccination", { id: v.id });
    });
    if (result === "given") db.campaign.dosesLeft = Math.max(0, db.campaign.dosesLeft - animalIds.length);
    vaxIndex = null;
    changed();
  }
  function undoVaccination(aid) {
    const v = lastVax(aid);
    if (!v || v.synced) return false;
    db.vaccinations = db.vaccinations.filter(x => x.id !== v.id);
    db.outbox = db.outbox.filter(o => o.payload.id !== v.id);
    if (v.result === "given") db.campaign.dosesLeft++;
    vaxIndex = null; changed(); return true;
  }
  function addAnimal(pid, data) {
    const a = { id: uuid(), premiseId: pid, status: "alive", pregnantMonths: 0, ...data };
    db.animals.push(a); queue("animal", { id: a.id }); changed(); return a;
  }
  /** เพิ่มคอก (พร้อมเจ้าของ) ใหม่ — เก็บเฉพาะชื่อเจ้าของ+บ้านเลขที่ (ไม่เก็บเบอร์/เลขบัตรในต้นแบบ) */
  function addPremise({ villageId, ownerName, houseNo, name, kind }) {
    if (!village(villageId) || !String(ownerName || "").trim()) return null;
    const next = pre => 1 + Math.max(0, ...db.premises.map(p => p.id).filter(i => i.startsWith(pre)).map(i => parseInt(i.slice(pre.length), 10) || 0));
    const oid = `${villageId}-O${String(1 + Math.max(0, ...db.owners.filter(o => o.villageId === villageId).map(o => parseInt(o.id.split("-O")[1], 10) || 0))).padStart(2, "0")}`;
    db.owners.push({ id: oid, name: String(ownerName).trim(), houseNo: String(houseNo || "").trim(), villageId });
    const prem = { id: `${villageId}-${String(next(villageId + "-")).padStart(4, "0")}`, ownerId: oid, villageId, name: String(name || "").trim() || "คอก", kind: kind || "คอกถาวร", lat: null, lng: null, acc: null };
    db.premises.push(prem); queue("premise", { id: prem.id }); changed(); return prem;
  }
  /** นำเข้าไฟล์ ecopaw-import (จาก tools/xls-to-import.py) แทนที่คอก/เจ้าของ/สัตว์/ประวัติฉีดทั้งหมด · คงขอบเขตหมู่บ้านและการตั้งค่ารอบไว้ */
  function importData(j) {
    if (!j || j.format !== "ecopaw-import" || !["owners", "premises", "animals", "vaccinations"].every(k => Array.isArray(j[k]))) return { ok: false, msg: "ไฟล์ไม่ใช่รูปแบบนำเข้าของ EcoPaw" };
    const vids = new Set(db.villages.map(v => v.id)), pids = new Set(j.premises.map(p => p.id)), aids = new Set(j.animals.map(a => a.id)), oids = new Set(j.owners.map(o => o.id));
    if (j.premises.some(p => !vids.has(p.villageId) || !oids.has(p.ownerId)) || j.animals.some(a => !pids.has(a.premiseId)) || j.vaccinations.some(v => !aids.has(v.animalId)))
      return { ok: false, msg: "ไฟล์อ้างอิงหมู่บ้าน/คอก/สัตว์ที่ไม่มีอยู่ — ตรวจไฟล์อีกครั้ง" };
    const str = x => String(x ?? "").slice(0, 120);
    db.owners = j.owners.map(o => ({ id: o.id, name: str(o.name), houseNo: str(o.houseNo), villageId: o.villageId }));
    db.premises = j.premises.map(p => ({ id: p.id, ownerId: p.ownerId, villageId: p.villageId, name: str(p.name) || "คอก", kind: str(p.kind) || "คอกถาวร", lat: Number.isFinite(p.lat) ? p.lat : null, lng: Number.isFinite(p.lng) ? p.lng : null, acc: p.acc ?? null }));
    db.animals = j.animals.map(a => ({ ...a, status: a.status || "alive", pregnantMonths: a.pregnantMonths || 0 }));
    db.vaccinations = j.vaccinations.map(v => ({ ...v, campaignId: db.campaign.id, synced: true }));
    db.cases = []; db.outbox = [];
    delete db.empty; vaxIndex = null; changed();
    return { ok: true, msg: `นำเข้า ${db.owners.length} ราย · ${db.premises.length} คอก · ${db.animals.length} ตัว` };
  }
  /** บันทึกพิกัดคอก (แบบเดียวกับพิกัดมิเตอร์ของ TKT): ทับของเดิม = เก็บพิกัดเดิมไว้ใน prev · source = "gps" | "map_pick" */
  function pinPremise(pid, lat, lng, acc, source = "gps") {
    const p = premise(pid);
    if (p.lat != null) p.prev = { lat: p.lat, lng: p.lng, acc: p.acc, source: p.geoSource || null, at: p.geoAt || null };
    p.lat = lat; p.lng = lng; p.acc = acc ?? null; p.geoSource = source; p.geoAt = new Date().toISOString();
    queue("premise_pin", { id: pid }); changed();
  }
  /** ขอบเขตหมู่บ้านที่เจ้าหน้าที่วาดเอง: poly = [[lat,lng], ...] อย่างน้อย 3 จุด · null = ลบขอบเขต */
  function setBoundary(vid, poly) {
    const v = village(vid); if (!v) return false;
    if (poly == null) delete v.poly;
    else {
      if (!Array.isArray(poly) || poly.length < 3 || poly.some(q => !Array.isArray(q) || !Number.isFinite(q[0]) || !Number.isFinite(q[1]))) return false;
      v.poly = poly.map(q => [Math.round(q[0] * 1e6) / 1e6, Math.round(q[1] * 1e6) / 1e6]);
    }
    v.boundaryAt = new Date().toISOString();
    queue("village_boundary", { id: vid }); changed(); return true;
  }
  /** งานค้าง: สัตว์ที่ไม่ได้ฉีดและมีวันนัดซ้ำ เรียงวันนัดก่อน */
  function followups() {
    return db.animals.filter(a => a.status === "alive").map(followupOf).filter(Boolean)
      .map(f => ({ ...f, premise: premise(f.animal.premiseId) })).sort((a, b) => a.due - b.due);
  }

  // ---------- ซิงก์ (จำลอง) ----------
  let syncing = false;
  async function sync() {
    if (syncing) return { ok: false, msg: "กำลังซิงก์อยู่" };
    if (!Net.online()) return { ok: false, msg: "ไม่มีสัญญาณ — เก็บไว้ในเครื่องก่อน" };
    if (!db.outbox.length) { db.lastSyncAt = new Date().toISOString(); changed(); return { ok: true, msg: "ไม่มีรายการค้าง" }; }
    syncing = true; subs.forEach(f => f());
    await new Promise(r => setTimeout(r, 900));          // ของจริง: POST /api/sync ทีละชุด, server ตรวจ UUID กันซ้ำ
    const n = db.outbox.length;
    db.vaccinations.forEach(v => { v.synced = true; });
    db.outbox = []; db.lastSyncAt = new Date().toISOString(); syncing = false;
    changed();
    return { ok: true, msg: `ส่งแล้ว ${n} รายการ` };
  }

  // ข้อมูลเริ่มต้นของหน่วยงาน: เซิร์ฟเวอร์ที่ใช้งานจริงเสิร์ฟ ../data/seed.json (ต้องล็อกอิน; ไฟล์อยู่ในโฟลเดอร์ข้อมูลของเซิร์ฟเวอร์ ไม่อยู่ใน git)
  // ใช้เฉพาะเมื่อเครื่องนี้ยังว่าง · กด "ล้างข้อมูล" แล้ว (db.noSeed) จะไม่โหลดซ้ำ · ไม่มีไฟล์/เปิดจากที่อื่น = ใช้ชุดว่างตามเดิม
  if (db.empty && !db.noSeed && !db.premises.length && location.protocol !== "file:" && !window.IN_ARTIFACT) {
    fetch(new URL("../data/seed.json", document.currentScript ? document.currentScript.src : location.href), { credentials: "same-origin", cache: "no-store" })
      .then(r => (r.ok && /json/.test(r.headers.get("content-type") || "") ? r.json() : null))
      .then(j => { if (j && !db.premises.length && importData(j).ok) location.reload(); })
      .catch(() => {});
  }

  // อีกแท็บ (เช่น แดชบอร์ด ↔ เว็บแอป) บันทึก = โหลดใหม่ เห็นข้อมูลล่าสุดทันที
  window.addEventListener("storage", e => { if (e.key === KEY && e.newValue) { db = JSON.parse(e.newValue); vaxIndex = null; subs.forEach(f => f()); } });

  // รีเซ็ตข้อมูลสมมติ แต่เก็บ "ขอบเขตหมู่บ้านที่วาดเอง" ไว้ (เป็นงานจริงของเจ้าหน้าที่ ไม่ใช่ข้อมูลสมมติ)
  function reset(demo) {
    const keep = {}; db.villages.forEach(v => { if (v.poly) keep[v.id] = { poly: v.poly, boundaryAt: v.boundaryAt }; });
    db = demo ? MockData.build() : MockData.buildEmpty();
    if (!demo) db.noSeed = true;
    db.villages.forEach(v => { if (keep[v.id]) Object.assign(v, keep[v.id]); });
    vaxIndex = null; changed();
  }

  return {
    get db() { return db; }, get syncing() { return syncing; },
    sp, village, premise, owner, animalsAt, inCampaign, lastVax, followupOf,
    statsFor, villageStats, premiseStatus, overview,
    recordVaccination, undoVaccination, addAnimal, addPremise, importData, pinPremise, setBoundary, followups, sync, reset,
    subscribe: f => subs.push(f)
  };
})();
