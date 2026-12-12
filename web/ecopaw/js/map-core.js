/**
 * EcoPaw — map-core: ระบบแผนที่ที่ยกมาจากแอปจดมิเตอร์ของระบบประปา TKT
 *   (repo nutvicecity/tkt-water-smart-system, branch production: web/meter/meter.js + web/js/app.js → startGeoPick)
 *   - แผนที่ฐาน 2 แบบสลับได้: "แผนที่" (Esri World Street Map) / "ดาวเทียม" (Esri World Imagery) — จำตัวเลือกไว้ในเครื่อง
 *   - ตำแหน่งฉัน: จุดฟ้า + วงความคลาดเคลื่อน · GPS เปิดตลอด (watchPosition high accuracy)
 *   - GPS "พร้อม" = แม่นยำ ≤ 30 ม. และได้ตำแหน่งภายใน 2 นาที (ค่าเดียวกับแอปจดมิเตอร์)
 *   - จุด = circleMarker ขอบขาว สีตามสถานะ · เดินเข้าใกล้ ≤ 40 ม. ป๊อปอัปเปิดเอง
 *   - parseLatLng: วางพิกัด "16.9386, 103.2494" / ลิงก์ Google Maps / สลับลำดับให้เอง (เหมือน startGeoPick)
 * ไม่มีเน็ต: ภาพแผนที่ไม่โหลด แต่จุดคอก/ตำแหน่งฉันยังแสดงบนพื้นตาราง
 */
window.MapCore = (() => {
  // มุมมองเริ่มต้นของแผนที่ทุกหน้า (ตัวเมืองท่าคันโท–บ้านนาตาล, ซูม 15 — ตามภาพตัวอย่างที่ผู้ใช้เลือก)
  const DEFAULT_VIEW = { center: [16.8997, 103.2260], zoom: 15 };
  const GPS_GOOD_M = 30, GPS_FRESH_MS = 120000, NEAR_POPUP_M = 40;
  const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
  const BASES = {
    street: { label: "แผนที่", url: ESRI + "World_Street_Map/MapServer/tile/{z}/{y}/{x}", opt: { maxZoom: 21, maxNativeZoom: 18, attribution: "Tiles © Esri" } },
    sat: { label: "ดาวเทียม", url: ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", opt: { maxZoom: 21, maxNativeZoom: 17, attribution: "Imagery © Esri, Maxar" } }
  };
  const LS_BASE = "ecopaw.basemap.v1";
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* โหมดส่วนตัว */ } };

  /**
   * สร้างแผนที่ในกรอบ el — opts: { center, zoom, tiles (false = ไม่โหลดภาพแผนที่ เช่นหน้า Artifact) }
   * คืน { map, setBase(kind), base(), toggleBase() }
   */
  function create(el, opts = {}) {
    const map = L.map(el, { zoomControl: opts.zoomControl !== false, attributionControl: true, tap: true, zoomSnap: 0.25, maxZoom: 21 })
      .setView(opts.center || DEFAULT_VIEW.center, opts.zoom || DEFAULT_VIEW.zoom);
    map.attributionControl.setPrefix(false);
    el.classList.add("map-grid");
    let kind = lsGet(LS_BASE) === "sat" ? "sat" : "street", tiles = null;
    function setBase(k) {
      kind = k; lsSet(LS_BASE, k);
      if (opts.tiles === false) return;
      if (tiles) map.removeLayer(tiles);
      tiles = L.tileLayer(BASES[k].url, BASES[k].opt).addTo(map);
      tiles.bringToBack();
    }
    setBase(kind);
    return { map, setBase, base: () => kind, toggleBase: () => { setBase(kind === "sat" ? "street" : "sat"); return kind; } };
  }

  /** จุดตำแหน่งฉัน (ฟ้า + วงความคลาดเคลื่อน) — คืน { update(fix), remove() } */
  function meMarker(map) {
    let dot = null, ring = null;
    return {
      update(f) {
        const ll = [f.lat, f.lng];
        if (!dot) {
          ring = L.circle(ll, { radius: f.acc, color: "#1A73E8", weight: 1, fillColor: "#1A73E8", fillOpacity: 0.12, interactive: false }).addTo(map);
          dot = L.circleMarker(ll, { radius: 8, color: "#fff", weight: 3, fillColor: "#1A73E8", fillOpacity: 1, interactive: false }).addTo(map);
        } else { dot.setLatLng(ll); ring.setLatLng(ll).setRadius(f.acc); }
      },
      remove() { if (dot) { map.removeLayer(dot); map.removeLayer(ring); dot = ring = null; } }
    };
  }

  // ---------- GPS ที่ใช้ร่วมกันทั้งแอป (เปิดตลอด ไม่มีปุ่ม — เหมือนแอปจดมิเตอร์) ----------
  const gps = { state: "wait", fix: null, error: null, watchId: null };
  const gpsSubs = new Set();
  const fresh = () => !!gps.fix && Date.now() - gps.fix.time < GPS_FRESH_MS;
  const ready = () => fresh() && gps.fix.acc <= GPS_GOOD_M;
  function updateState() {
    gps.state = (gps.error === "denied" || gps.error === "unsupported") ? "off" : ready() ? "ok" : "wait";
    gpsSubs.forEach(f => f(gps));
  }
  function startGps() {
    if (!("geolocation" in navigator) || !window.isSecureContext) { gps.error = "unsupported"; updateState(); return; }
    if (gps.watchId != null) navigator.geolocation.clearWatch(gps.watchId);
    try {
      gps.watchId = navigator.geolocation.watchPosition(pos => {
        gps.fix = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy), time: pos.timestamp || Date.now() };
        gps.error = null; updateState();
      }, err => { gps.error = err.code === 1 ? "denied" : "unavailable"; updateState(); },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
    } catch (e) { gps.error = "unsupported"; updateState(); }
  }
  setInterval(updateState, 5000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && gps.state !== "ok" && gps.error !== "unsupported") startGps(); });
  const GPS_TEXT = { ok: "GPS พร้อม", wait: "กำลังหาตำแหน่ง", off: "ไม่พบ GPS" };

  /** ระยะทาง (เมตร) ระหว่าง {lat,lng} 2 จุด */
  function distM(a, b) {
    const R = 6371000, r = x => x * Math.PI / 180;
    const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const fmtDist = d => d < 1000 ? Math.round(d) + " ม." : (d / 1000).toFixed(1) + " กม.";

  /** อ่านพิกัดจากข้อความ: "16.9386, 103.2494" · "16.9386 103.2494" · ลิงก์ Google Maps (.../@16.93,103.24,17z) — ลำดับสลับ (ลองจิจูดก่อน) ก็แก้ให้ */
  function parseLatLng(text) {
    const all = String(text || "").match(/-?\d+(?:\.\d+)?/g) || [];
    const dec = all.filter(n => n.includes("."));
    const nums = (dec.length >= 2 ? dec : all).slice(0, 2).map(Number);
    if (nums.length < 2 || nums.some(n => !Number.isFinite(n))) return null;
    let [lat, lng] = nums, swapped = false;
    if (lat >= 97 && lat <= 106 && lng >= 5 && lng <= 21) { [lat, lng] = [lng, lat]; swapped = true; }   // ประเทศไทย: lat 5–21, lng 97–106
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat, lng, swapped };
  }

  return {
    BASES, DEFAULT_VIEW, GPS_GOOD_M, NEAR_POPUP_M, GPS_TEXT,
    create, meMarker, distM, fmtDist, parseLatLng,
    gps, startGps, gpsReady: ready, onGps: f => { gpsSubs.add(f); return () => gpsSubs.delete(f); }
  };
})();
