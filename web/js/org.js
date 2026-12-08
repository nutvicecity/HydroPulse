/**
 * HydroPulse - ข้อมูลหน่วยงานที่นำระบบไปใช้ (ตั้งที่หน้า จัดเก็บค่าน้ำ > ตั้งค่า > ข้อมูลหน่วยงาน — เฉพาะผู้ดูแลระบบ)
 *
 *   name       ชื่อหน่วยงาน (เช่น เทศบาลตำบล… / องค์การบริหารส่วนตำบล… / การประปา…)
 *   division   ชื่อกอง/ฝ่ายที่ดูแลประปา
 *   district / province   อำเภอ / จังหวัด (ใส่คำนำหน้าเอง เช่น "อ.เมือง" "จ.ขอนแก่น")
 *   address / phone / emergency   ที่อยู่ · โทรติดต่อ · โทรแจ้งเหตุฉุกเฉิน
 *   mapLat / mapLng / mapZoom     จุดเริ่มต้นของแผนที่ (ว่าง = มุมมองประเทศไทย)
 *   logo       ตราหน่วยงาน (data URL ย่อเหลือ ≤ 256 px) ใช้บนใบแจ้งค่าน้ำ/ใบเสร็จ/ใบนำส่ง/แผนผัง — ว่าง = ใช้โลโก้ HydroPulse
 *   waterRate  อัตราค่าน้ำ (บาท/ลบ.ม. อัตราเดียว) · serviceFee ค่าบริการรายเดือน · minCharge ค่าน้ำขั้นต่ำ · dueDays วันครบกำหนดหลังจดมิเตอร์ — เริ่มที่ 0 ทั้งหมด
 *   plants     โรงผลิตน้ำ [{ id, name, short, color }] — id คงที่ตามลำดับ (เส้นท่อเก็บ id ไว้)
 *
 * ที่เก็บ: เซิร์ฟเวอร์ /api/doc/org-settings → data/org-settings.json (ผู้ดูแลเขียน ทุกคนที่ล็อกอินอ่าน) + สำเนา localStorage "tkt.org.v1"
 * ใช้ในหน้าเว็บ: get() · label() · logoSrc() · onChange(cb) · ใส่ data-org="name|division|..." ที่แท็กใดก็ได้ = เติมข้อความให้เอง
 */
window.TKTOrg = (() => {
  const LS = "tkt.org.v1";
  const api = () => (window.TKTConfig ? window.TKTConfig.base() : "") + "/api/doc/org-settings";
  const PALETTE = ["#0ea5e9", "#22c55e", "#f59e0b", "#ef4444", "#a855f7", "#14b8a6", "#ec4899", "#64748b"];
  const DEFAULT_LOGO = "images/hydropulse_logo.png";
  const EMPTY = { name: "", division: "", district: "", province: "", address: "", phone: "", emergency: "", mapLat: null, mapLng: null, mapZoom: 15, waterRate: 0, serviceFee: 0, minCharge: 0, dueDays: 0, logo: "", plants: [] };
  const listeners = [];

  const num = (v, lo, hi) => { const n = Number(v); return v !== "" && v != null && Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  const str = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

  /** ตรวจ/ล้างข้อมูลที่รับมา (จากเซิร์ฟเวอร์, localStorage หรือฟอร์ม) — ใช้ได้กับข้อมูลที่ไม่น่าเชื่อถือ */
  function clean(v) {
    v = v && typeof v === "object" ? v : {};
    const plants = [];
    (Array.isArray(v.plants) ? v.plants : []).slice(0, 20).forEach((p, i) => {
      const name = str(p && p.name, 60);
      if (!name) return;
      const id = /^[a-z0-9_-]{1,12}$/i.test(String(p && p.id)) ? String(p.id) : "p" + (i + 1);
      if (plants.some(q => q.id === id)) return;
      plants.push({ id, name, short: str(p.short, 24) || name, color: /^#[0-9a-f]{6}$/i.test(String(p.color)) ? p.color : PALETTE[plants.length % PALETTE.length] });
    });
    const logo = typeof v.logo === "string" && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v.logo) && v.logo.length < 400000 ? v.logo : "";
    return {
      name: str(v.name, 120), division: str(v.division, 120), district: str(v.district, 60), province: str(v.province, 60),
      address: str(v.address, 240), phone: str(v.phone, 60), emergency: str(v.emergency, 120),
      mapLat: num(v.mapLat, -90, 90), mapLng: num(v.mapLng, -180, 180), mapZoom: num(v.mapZoom, 3, 19) ?? 15,
      waterRate: num(v.waterRate, 0, 100000) ?? 0, serviceFee: num(v.serviceFee, 0, 100000) ?? 0, minCharge: num(v.minCharge, 0, 100000) ?? 0, dueDays: Math.round(num(v.dueDays, 0, 365) ?? 0),
      logo, plants
    };
  }

  let data = (() => { try { return clean(JSON.parse(localStorage.getItem(LS))); } catch (e) { return clean(null); } })();
  const persist = () => { try { localStorage.setItem(LS, JSON.stringify(data)); } catch (e) { /* โควตาเต็ม/โหมดส่วนตัว */ } };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /** เติมข้อความให้แท็กที่มี data-org="ชื่อฟิลด์" (หลายฟิลด์คั่นด้วย " · " ได้ เช่น "division|name") */
  function fillDom() {
    document.querySelectorAll("[data-org]").forEach(el => {
      const text = el.dataset.org.split("|").map(k => k === "full" ? full() : data[k]).filter(Boolean).join(" · ");
      el.textContent = text || el.dataset.orgEmpty || "";
      if (el.hasAttribute("data-org-hide")) el.hidden = !text;   // บรรทัดที่ไม่มีข้อความ = ซ่อน
    });
    document.querySelectorAll("img[data-org-logo]").forEach(img => { img.src = logoSrc(); });
  }
  const changed = () => { fillDom(); listeners.forEach(cb => { try { cb(data); } catch (e) { /* ผู้ฟังพังไม่ลากตัวอื่น */ } }); };

  function logoSrc() { return data.logo || DEFAULT_LOGO; }
  /** "กอง… ชื่อหน่วยงาน" ใช้บนหัวเอกสาร — ยังไม่ตั้งค่า = ข้อความกลาง ๆ */
  function full() { return [data.division, data.name].filter(Boolean).join(" ") || "ยังไม่ได้ตั้งค่าหน่วยงาน"; }
  function place() { return [data.district, data.province].filter(Boolean).join(" "); }

  async function load() {
    try {
      const r = await fetch(api(), { cache: "no-store" });
      if (!r.ok) return false;
      const out = await r.json();
      const next = clean(out && out.data);
      if (!out.ok) return false;
      if (!same(next, data)) { data = next; persist(); changed(); }
      return true;
    } catch (e) { return false; }   // ติดต่อเซิร์ฟเวอร์ไม่ได้: ใช้สำเนาในเครื่อง
  }

  /** บันทึกข้อมูลหน่วยงาน (เฉพาะแอดมิน — เซิร์ฟเวอร์ตรวจสิทธิ์อีกชั้น) · คืน { ok, error? } */
  async function save(next) {
    const v = clean(next);
    try {
      const r = await fetch(api(), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: v }) });
      const out = await r.json().catch(() => ({}));
      if (!r.ok || !out.ok) return { ok: false, error: r.status === 403 ? "เฉพาะผู้ดูแลระบบเท่านั้นที่แก้ข้อมูลหน่วยงานได้" : "บันทึกไม่สำเร็จ" };
    } catch (e) { return { ok: false, error: "ติดต่อเซิร์ฟเวอร์ไม่ได้" }; }
    data = v; persist(); changed();
    return { ok: true };
  }

  /** ย่อรูปตราให้ ≤ 256 px แล้วคืน data URL (PNG เพื่อคงพื้นโปร่งใส) */
  function logoFromFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error("ใช้ไฟล์ PNG / JPG / WebP เท่านั้น"));
      if (file.size > 6 * 1024 * 1024) return reject(new Error("ไฟล์ใหญ่เกิน 6 MB"));
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const k = Math.min(1, 256 / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/png"));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("เปิดรูปไม่ได้")); };
      img.src = url;
    });
  }

  document.addEventListener("DOMContentLoaded", () => { fillDom(); load(); });

  return {
    get: () => data,
    configured: () => Boolean(data.name),
    full, place, logoSrc, load, save, clean, logoFromFile, PALETTE, DEFAULT_LOGO,
    hasMapView: () => data.mapLat != null && data.mapLng != null,
    onChange: cb => listeners.push(cb)
  };
})();
