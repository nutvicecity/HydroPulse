/**
 * HydroPulse - แอปจดมิเตอร์ (หน้าเดียว ออกแบบให้ผู้สูงอายุใช้) · web/meter/
 *
 * ใช้ข้อมูลชุดเดียวกับหน้าจัดเก็บ/แอปเจ้าหน้าที่:
 *   ทะเบียนผู้ใช้น้ำจริง  window.TKTCustomers (../js/customers.js — เซิร์ฟเวอร์ให้เฉพาะผู้ที่ล็อกอิน) → สำเนาในเครื่องไว้เปิดตอนออฟไลน์
 *   เลขมิเตอร์           TKTReadings (../js/readings.js) → POST /api/readings/sync (รูปแบบรายการเดียวกับ collect-entry.js)
 *   พิกัดมิเตอร์          TKTMeterGeo (../js/meter-geo.js) → /api/doc/meter-geo — บันทึกเองทุกครั้งที่กดบันทึก (ไม่มีปุ่ม)
 *   ค่าน้ำ               TKTBilling.calc (../js/billing.js)
 *   ค่าปกติไว้เตือน        GET /api/usage/history?code=… (กติกาเดียวกับ collect-entry.js)
 *
 * GPS เปิดตลอด (watchPosition) ไม่มีปุ่มเปิด/ปิด · หน้าจอ: เลือกหมู่บ้าน → รายชื่อบ้าน → แป้นตัวเลข → บันทึกสำเร็จ
 */
(function () {
  'use strict';

  var REG_KEY = 'tkt.meter.registry.v1';     // สำเนาทะเบียน (เฉพาะฟิลด์ที่ใช้) ไว้เปิดตอนออฟไลน์ — ล้างเมื่อพบว่าไม่ได้ล็อกอิน
  var VILLAGE_KEY = 'tkt.meter.village.v1';  // หมู่บ้านที่เลือกล่าสุด
  var MAX_DIGITS = 7;
  var GPS_GOOD_M = 30, GPS_FRESH_MS = 120000;
  var THAI_MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];

  var $ = function (id) { return document.getElementById(id); };
  var all = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
  var int = function (n) { return Math.round(Number(n)).toLocaleString('en-US'); };
  var baht = function (n) { return Number(n).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var url = function (p) { return window.tktUrl ? window.tktUrl(p) : p; };
  function lsGet(k) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* เต็ม/โหมดส่วนตัว */ } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ไม่เป็นไร */ } }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function icon(d, color, size) {
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
    [['width', size || 24], ['height', size || 24], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', color], ['stroke-width', '3.2'],
      ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']].forEach(function (a) { s.setAttribute(a[0], a[1]); });
    var p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); s.appendChild(p); return s;
  }
  var CHECK = 'm4 12 5 5L20 6', CHEV = 'm9 5 7 7-7 7', WARN = 'M12 3 2 20h20L12 3zM12 10v4M12 17h.01',
    PIN = 'M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 7.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', CLOCK = 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
    BAHT = 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6.5 12h.01M17.5 12h.01';

  // ---------- รอบบิล ----------
  var now = new Date();
  var period = window.TKTBilling ? TKTBilling.periodOf(now).key : now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  var periodText = 'รอบ ' + THAI_MONTHS[now.getMonth()] + ' ' + (now.getFullYear() + 543);
  all('[data-period]').forEach(function (e) { e.textContent = periodText; });

  // ---------- ทะเบียนผู้ใช้น้ำ ----------
  var FIELDS = ['memberCode', 'fullName', 'houseNo', 'villageNo', 'villageKey', 'tambon', 'route', 'meterNo', 'userType', 'serviceFee', 'meterFee', 'status', 'prevReading', 'prevReadingDate', 'meterChangedAt', 'meterStart'];
  var members = [], fromCopy = false;
  function slim(c) { var o = {}; FIELDS.forEach(function (f) { if (c[f] != null && c[f] !== '') o[f] = c[f]; }); return o; }
  function loadRegister() {
    var live = window.TKTCustomers && Array.isArray(window.TKTCustomers.items) ? window.TKTCustomers.items : null;
    if (live) {
      members = live.filter(function (c) { return c && c.memberCode && !c.cancelled; }).map(slim);
      lsSet(REG_KEY, { at: new Date().toISOString(), items: members });
      return true;
    }
    var copy = lsGet(REG_KEY);
    if (copy && Array.isArray(copy.items) && copy.items.length) { members = copy.items; fromCopy = true; return true; }
    return false;
  }
  var byCode = {};
  var villageOf = function (m) { return window.TKTVillages ? TKTVillages.keyOf(m) : String(m.villageNo || ''); };
  var villageLabel = function (k) { return window.TKTVillages ? TKTVillages.label(k) : (k ? 'ม.' + k : 'ไม่ระบุ'); };

  // เรียงตามสาย แล้วบ้านเลขที่ (เลขหน้า "/" ก่อน เลขหลัง) แล้วเลขสมาชิก
  function houseParts(h) { var m = /^(\d+)(?:\/(\d+))?/.exec(String(h || '')); return m ? [Number(m[1]), Number(m[2] || 0)] : [1e9, 0]; }
  var collator = new Intl.Collator('th', { numeric: true });
  function compareMembers(a, b) {
    var r = collator.compare(a.route || '', b.route || '');
    if (r) return r;
    var x = houseParts(a.houseNo), y = houseParts(b.houseNo);
    return x[0] - y[0] || x[1] - y[1] || collator.compare(a.memberCode, b.memberCode);
  }

  var villages = [];      // [{ key, label, items: [member…] }]
  function buildVillages() {
    var map = {};
    members.forEach(function (m) { byCode[m.memberCode] = m; var k = villageOf(m); (map[k] = map[k] || []).push(m); });
    var keys = Object.keys(map);
    keys.sort(window.TKTVillages ? TKTVillages.sortKeys : collator.compare);
    villages = keys.map(function (k) { return { key: k, label: villageLabel(k), items: map[k].sort(compareMembers) }; });
  }
  var rec = function (m) { return window.TKTReadings ? TKTReadings.get(m.memberCode, period) : null; };
  var doneCount = function (items) { return items.filter(rec).length; };

  // ---------- แจ้งมิเตอร์เสีย (/api/doc/meter-issues · key "<เลขสมาชิก>|<รอบ>" · หน้าจัดเก็บแสดงให้ฝ่ายจัดเก็บ) ----------
  var REASONS = [['broken_face', 'หน้าปัดแตก / อ่านเลขไม่ได้'], ['stopped', 'มิเตอร์ไม่หมุน / หยุดเดิน'], ['leak', 'น้ำรั่วที่มิเตอร์'],
    ['not_found', 'หามิเตอร์ไม่เจอ / ถูกบัง'], ['other', 'อื่น ๆ']];
  var reasonText = function (k) { for (var i = 0; i < REASONS.length; i++) if (REASONS[i][0] === k) return REASONS[i][1]; return k; };
  var Issues = (function () {
    var LS = 'tkt.meter.issues.v1';
    var db = lsGet(LS) || { records: {}, pending: [] };
    if (!db.records) db = { records: {}, pending: [] };
    var persist = function () { lsSet(LS, db); };
    var key = function (code) { return code + '|' + period; };
    var running = null;
    function sync() {
      if (running) return running;
      running = fetch(url('/api/doc/meter-issues'), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (out) {
        if (!out.ok) throw new Error(out.error || 'sync');
        var server = (out.data && out.data.records) || {}, merged = {}, k;
        for (k in server) merged[k] = server[k];
        for (k in db.records) if (!merged[k] || (db.records[k].updatedAt || '') > (merged[k].updatedAt || '')) merged[k] = db.records[k];
        var push = Object.keys(merged).some(function (x) { return JSON.stringify(merged[x]) !== JSON.stringify(server[x]); });
        var done = function () { db.records = merged; db.pending = []; persist(); return { ok: true }; };
        if (!push) return done();
        return fetch(url('/api/doc/meter-issues'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { records: merged } }) })
          .then(function (r) { return r.json(); }).then(function (o) { if (!o.ok) throw new Error(o.error || 'save'); return done(); });
      }).catch(function () { return { ok: false }; }).then(function (r) { running = null; return r; });
      return running;
    }
    return {
      get: function (code) { return db.records[key(code)] || null; },
      save: function (r) { var k = key(r.memberCode); db.records[k] = r; if (db.pending.indexOf(k) < 0) db.pending.push(k); persist(); sync(); return r; },
      sync: sync,
      pendingCount: function () { return db.pending.length; }
    };
  })();
  var issue = function (m) { var x = Issues.get(m.memberCode); return x && x.status === 'open' && !rec(m) ? x : null; };
  var handled = function (m) { return rec(m) || issue(m); };
  var issueCount = function (items) { return items.filter(issue).length; };

  // ---------- GPS (เปิดตลอด ไม่มีปุ่ม) ----------
  var gps = { state: 'wait', fix: null, error: null, watchId: null };
  function startGps() {
    if (!('geolocation' in navigator) || !window.isSecureContext) { gps.state = 'off'; gps.error = 'unsupported'; renderGps(); return; }
    if (gps.watchId != null) navigator.geolocation.clearWatch(gps.watchId);
    if (!gps.fix) gps.state = 'wait';
    renderGps();
    gps.watchId = navigator.geolocation.watchPosition(function (pos) {
      gps.fix = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy), time: pos.timestamp };
      gps.error = null; updateGpsState(); onFix();
    }, function (err) {
      gps.error = err.code === 1 ? 'denied' : 'unavailable';
      if (err.code === 1) gps.state = 'off'; else if (!gps.fix) gps.state = 'wait';
      renderGps();
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  }
  var fixFresh = function () { return gps.fix && Date.now() - gps.fix.time < GPS_FRESH_MS; };
  function updateGpsState() {
    if (gps.error === 'denied' || gps.error === 'unsupported') gps.state = 'off';
    else gps.state = fixFresh() && gps.fix.acc <= GPS_GOOD_M ? 'ok' : 'wait';
    renderGps();
  }
  function renderGps() {
    var text = { ok: 'GPS พร้อม', wait: 'กำลังหาตำแหน่ง', off: 'ไม่พบ GPS' }[gps.state];
    all('[data-gps]').forEach(function (b) {
      b.className = 'gps ' + gps.state;
      b.querySelector('[data-gps-text]').textContent = text;
      b.setAttribute('aria-label', 'สถานะตำแหน่ง: ' + text + (gps.fix ? ' แม่นยำประมาณ ' + gps.fix.acc + ' เมตร' : ''));
    });
  }
  setInterval(updateGpsState, 5000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && gps.state !== 'ok') startGps(); });

  // ---------- เสียง/สั่น/จอไม่ดับ ----------
  var audioCtx = null;
  function feedback() {
    try { if (navigator.vibrate) navigator.vibrate(80); } catch (e) { /* ไม่รองรับ */ }
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = 1320; g.gain.setValueAtTime(0.18, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.25);
      o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.26);
    } catch (e) { /* ไม่มีเสียงก็ไม่เป็นไร */ }
  }
  var wakeLock = null;
  document.addEventListener('pointerdown', function () {
    if (!('wakeLock' in navigator) || wakeLock) return;
    navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; l.addEventListener('release', function () { wakeLock = null; }); }).catch(function () {});
  });

  // ---------- สถานะเข้าระบบ / ซิงก์ ----------
  var auth = { checked: false, user: null, loginUrl: null, offline: false };
  // readings.js / meter-geo.js ใส่ชื่อผู้จดจาก TKTAuth.getUser() — หน้านี้ไม่โหลด auth.js จึงให้เฉพาะส่วนนั้น
  if (!window.TKTAuth) window.TKTAuth = { getUser: function () { return auth.user; } };
  function loginHref() {
    if (window.TKTMeterNative) return window.TKTMeterNative.loginHref;   // แอป APK: หน้าเข้าสู่ระบบของแอปเอง (native.js)
    return url(auth.loginUrl || '/login.html') + '?next=' + encodeURIComponent(location.pathname);
  }
  function paintScanBtns() { var on = typeof Pay !== 'undefined' && Pay && Pay.can(); all('[data-scan]').forEach(function (b) { b.hidden = !on; }); }
  function checkAuth() {
    return fetch(url('/api/auth/status'), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (s) {
      auth.checked = true; auth.offline = false;
      auth.user = s && s.user ? s.user : null;
      auth.loginUrl = s && s.central && s.central.loginUrl ? s.central.loginUrl : null;
      if (!auth.user) lsDel(REG_KEY);   // ไม่ได้ล็อกอินแล้ว: ไม่เก็บรายชื่อผู้ใช้น้ำค้างไว้ในเครื่อง
      paintScanBtns();
      return auth;
    }).catch(function () { auth.offline = true; return auth; });
  }
  function syncAll() {
    if (!window.TKTReadings) return Promise.resolve();
    // พิกัดมิเตอร์ดึงทุกครั้ง: พิกัดที่บันทึกจากแอปเดิม/แผนที่ ใช้ร่วมกัน (ค้นหาใกล้ฉัน + ไม่บันทึกทับ)
    var jobs = [TKTReadings.sync(), Issues.sync()];
    if (window.TKTMeterGeo) jobs.push(TKTMeterGeo.sync());
    if (Pay.can()) { jobs.push(Pay.sync()); ppLoad(); }
    return Promise.all(jobs).then(function (res) {
      if (res[0] && res[0].ok === false && navigator.onLine) return checkAuth();
    }).then(paintChrome, paintChrome);
  }
  window.addEventListener('online', syncAll);
  setInterval(function () { if ((window.TKTReadings && TKTReadings.pendingCount()) || Issues.pendingCount() || (window.TKTMeterGeo && TKTMeterGeo.pendingCount())) syncAll(); }, 30000);
  setInterval(function () { if (!document.hidden && navigator.onLine) syncAll(); }, 120000);   // ดึงของเครื่องอื่นมารวมเป็นระยะ

  // แถบเตือน + ท้ายหน้า (ทุกหน้าจอรายชื่อ)
  function paintChrome() {
    all('[data-banner]').forEach(function (b) {
      b.textContent = ''; b.hidden = true;
      if (auth.checked && !auth.user && !auth.offline) {
        b.className = 'banner err'; b.hidden = false;
        b.appendChild(el('span', '', 'หมดเวลาเข้าระบบ — เลขที่จดไว้ยังอยู่ในเครื่อง จะส่งเข้าระบบหลังเข้าสู่ระบบใหม่'));
        var a = el('a', 'btn primary', 'เข้าสู่ระบบใหม่'); a.href = loginHref(); b.appendChild(a);
      } else if (fromCopy) {
        b.className = 'banner warn'; b.hidden = false;
        b.textContent = 'ไม่มีสัญญาณ — ใช้รายชื่อที่เก็บไว้ในเครื่อง จดต่อได้ตามปกติ';
      }
    });
    var pending = (window.TKTReadings ? TKTReadings.pendingCount() : 0) + Issues.pendingCount();
    all('[data-foot]').forEach(function (f) {
      f.textContent = '';
      var s = el('div', 'sync' + (pending ? ' pending' : ''));
      s.appendChild(icon(pending ? CLOCK : CHECK, pending ? '#9A4A00' : '#17763A', 20));
      s.appendChild(document.createTextNode(pending ? 'รอส่งเข้าระบบ ' + pending + ' บ้าน (ส่งเองเมื่อมีสัญญาณ)' : 'ส่งเข้าระบบแล้วทั้งหมด'));
      f.appendChild(s);
      var me = auth.user || (window.TKTMeterNative && window.TKTAuth.getUser());   // แอป APK ออฟไลน์: ชื่อจากบัญชีที่จำไว้
      if (me) f.appendChild(el('div', 'who', 'ผู้จด: ' + (me.displayName || me.username || '')));
      if (window.TKTMeterNative) { var lo = el('button', 'tkt-logout', 'ออกจากระบบ'); lo.type = 'button'; lo.onclick = window.TKTMeterNative.logout; f.appendChild(lo); }
    });
  }

  // ---------- หน้าจอ ----------
  var SCREENS = ['screenState', 'screenVillage', 'screenList', 'screenRead', 'screenDone'];
  var curVillage = null, current = null, value = '', typical = null, lastSaved = null;
  // ประวัติการย้อนกลับของแอปเอง (ไม่พึ่งประวัติของ WebView): ปุ่มย้อนกลับ = ย้อนหน้าจอ · ออกจากแอปเฉพาะตอนกดย้อนที่หน้าแรก
  var navStack = [];
  function curScreen() { for (var i = 0; i < SCREENS.length; i++) if (!$(SCREENS[i]).hidden) return SCREENS[i]; return null; }
  function show(id, mode) {
    var from = curScreen();
    if (mode === 'push' && from && from !== id && from !== 'screenState') navStack.push(from);
    SCREENS.forEach(function (s) { $(s).hidden = s !== id; });
    if (id === 'screenVillage') { mapShown(); setTimeout(autoPopup, 80); }
    window.scrollTo(0, 0);
    try { if (mode === 'push') history.pushState({ s: id }, ''); else if (mode === 'replace') history.replaceState({ s: id }, ''); } catch (e) { /* ไม่เป็นไร */ }
  }
  // คืน true = จัดการแล้ว (ย้อนหน้า/ปิดป๊อปอัป) · false = อยู่หน้าแรกแล้ว ให้ออกจากแอปได้
  function goBack() {
    if (!$('sheet').hidden) { closeSheet(); return true; }
    if (map.m && $('mapBox').classList.contains('big')) { $('mapBig').click(); return true; }
    var cur = curScreen();
    if (cur === 'screenVillage' || cur === 'screenState' || !cur) {
      if (cur === 'screenVillage' && $('vSearch').value) { $('vSearch').value = ''; renderVillages(); return true; }
      return false;
    }
    pendingGeo = null;
    var target = navStack.pop();
    if (cur === 'screenList' && $('searchInput').value) { $('searchInput').value = ''; renderList(); return true; }
    if (target === 'screenList' && curVillage) { renderList(); show('screenList'); }
    else if (target === 'screenRead' || target === 'screenDone') { if (curVillage) { renderList(); show('screenList'); } else { renderVillages(); show('screenVillage'); } }
    else { renderVillages(); show('screenVillage'); }
    return true;
  }
  window.TKTMeterBack = goBack;
  window.addEventListener('popstate', function () { if (!goBack()) { try { history.pushState({ s: 'screenVillage' }, ''); } catch (e) { /* ไม่เป็นไร */ } } });

  function stateScreen(title, text, btn) {
    var box = $('stateBox'); box.textContent = '';
    box.appendChild(el('h2', '', title));
    if (text) box.appendChild(el('p', '', text));
    if (btn) box.appendChild(btn);
    show('screenState');
  }

  // ---------- 0. เลือกหมู่บ้าน ----------
  function renderVillages() {
    paintScanBtns();
    var q = $('vSearch').value.trim();
    toggleClear();
    $('villageList').hidden = !!q; $('vLead').hidden = !!q; $('vResults').hidden = !q;
    if (q) { $('vNear').hidden = true; return renderSearch(q, members, $('vResults'), true); }
    renderNear('vNear');
    mapMarkers();
    var list = $('villageList'); list.textContent = '';
    var last = lsGet(VILLAGE_KEY);
    villages.forEach(function (v) {
      var done = doneCount(v.items), pct = v.items.length ? Math.round(done * 100 / v.items.length) : 0;
      var b = el('button', 'village' + (v.key === last ? ' last' : '') + (done === v.items.length ? ' full' : ''));
      b.type = 'button';
      var row = el('div', 'vrow');
      row.appendChild(el('span', 'vname', v.label));
      row.appendChild(el('span', 'vcount', done === v.items.length ? 'จดครบแล้ว' : 'จดแล้ว ' + done + '/' + v.items.length));
      var bar = el('div', 'bar'), fill = el('i'); fill.style.width = pct + '%'; bar.appendChild(fill);
      b.appendChild(row); b.appendChild(bar);
      b.setAttribute('aria-label', v.label + ' จดแล้ว ' + done + ' จาก ' + v.items.length + ' บ้าน');
      b.addEventListener('click', function () { openVillage(v.key, 'push'); });
      list.appendChild(b);
    });
    paintChrome();
  }
  function openVillage(key, mode) {
    curVillage = villages.filter(function (v) { return v.key === key; })[0] || null;
    if (!curVillage) return;
    lsSet(VILLAGE_KEY, key);
    $('searchInput').value = '';
    renderList();
    show('screenList', mode);
  }
  $('listBack').addEventListener('click', function () { goBack(); });

  // ---------- 1. รายชื่อบ้าน ----------
  function nextInVillage(afterCode) {
    if (!curVillage) return null;
    var hs = curVillage.items, start = 0;
    if (afterCode) { for (var i = 0; i < hs.length; i++) if (hs[i].memberCode === afterCode) { start = i + 1; break; } }
    for (var k = 0; k < hs.length; k++) { var h = hs[(start + k) % hs.length]; if (!handled(h)) return h; }
    return null;
  }
  function houseCard(m, isNext, showVillage, dist) {
    var r = rec(m), bad = issue(m);
    var b = el('button', 'house' + (isNext ? ' next' : '') + (r || bad ? ' done' : '') + (dist != null ? ' near' : ''));
    b.type = 'button';
    var info = el('div', 'info');
    if (isNext) info.appendChild(el('div', 'tag', 'บ้านถัดไป'));
    info.appendChild(el('div', 'no', m.houseNo ? m.houseNo : m.memberCode));
    info.appendChild(el('div', 'name', m.fullName || '-'));
    if (showVillage) info.appendChild(el('div', 'vtag', villageLabel(villageOf(m))));
    var meta = r ? (r.baseline ? 'จดเลขตั้งต้น ' + int(r.reading) : 'จดแล้ว ' + int(r.reading) + ' · ใช้ ' + int(r.usage) + ' หน่วย')
      : bad ? 'แจ้งเสีย: ' + reasonText(bad.reason)
      : [m.route ? 'สาย ' + m.route : '', 'มาตร ' + (m.meterNo || '–')].filter(Boolean).join(' · ');
    info.appendChild(el('div', 'meta', meta));
    b.appendChild(info);
    if (dist != null) b.appendChild(el('div', 'dist', fmtDist(dist)));
    if (r) {
      var due = Pay.owed(m), paid = Pay.paid(m);
      var badge = el('div', 'done-badge' + (due ? ' flag-badge' : ''));
      if (due) { badge.appendChild(icon(BAHT, '#9A4A00', 26)); badge.appendChild(document.createTextNode('ค้าง ฿' + int(due))); }
      else { badge.appendChild(icon(CHECK, '#17763A', 26)); badge.appendChild(document.createTextNode(paid ? 'ชำระแล้ว' : 'จดแล้ว')); }
      b.appendChild(badge);
    } else if (bad) {
      var bb = el('div', 'done-badge flag-badge');
      bb.appendChild(icon(WARN, '#9A4A00', 24)); bb.appendChild(document.createTextNode('แจ้งเสีย'));
      b.appendChild(bb);
    } else {
      var c = el('div', 'chev'); c.appendChild(icon(CHEV, '#1B1F24', 22)); b.appendChild(c);
    }
    b.setAttribute('aria-label', (m.houseNo ? 'บ้านเลขที่ ' + m.houseNo : m.memberCode) + ' ' + (m.fullName || '') + (r ? (Pay.paid(m) ? ' ชำระแล้ว' : Pay.owed(m) ? ' ค้างชำระ ' + int(Pay.owed(m)) + ' บาท' : ' จดแล้ว') : ''));
    b.addEventListener('click', function () {
      if (showVillage) { var k = villageOf(m); curVillage = villages.filter(function (v) { return v.key === k; })[0] || curVillage; lsSet(VILLAGE_KEY, k); }
      openReading(m, 'push');
    });
    return b;
  }
  // ค้นหาแบบเดียวกับแอปเจ้าหน้าที่ (js/app.js searchMembers): เลขไทย→อารบิก, "หมู่1"/"ม 1" = "ม.1" (ไม่ไปจับ ม.12), หลายคำต้องตรงทุกคำ
  // เพิ่ม: คำที่เป็นบ้านเลขที่ (150, 20/2) → ถ้ามีบ้านเลขที่ตรงตัว แสดงเฉพาะหลังนั้น ไม่ปนกับเลขสมาชิก/เลขมาตรที่บังเอิญมีเลขนี้
  function normalizeSearch(t) {
    return String(t == null ? '' : t).replace(/[๐-๙]/g, function (d) { return String(d.charCodeAt(0) - 0x0E50); }).toLowerCase()
      .replace(/(?:หมู่ที่|หมู่|ม\.?)\s*(\d+)/g, 'ม.$1').replace(/\s+/g, ' ').trim();
  }
  var hayCache = {};
  function hayOf(m) {
    var h = hayCache[m.memberCode];
    if (h === undefined) h = hayCache[m.memberCode] = normalizeSearch([m.memberCode, m.fullName, m.meterNo, m.houseNo, m.villageNo ? 'ม.' + m.villageNo : '',
      m.tambon, m.villageKey, m.route, m.userType].filter(Boolean).join(' '));
    return h;
  }
  function wordHit(t, w) { var v = /^ม\.(\d+)$/.exec(w); return v ? new RegExp('ม\\.' + v[1] + '(?!\\d)').test(t) : t.indexOf(w) >= 0; }
  var HOUSE_WORD = /^\d+(\/\d+)?$/;
  function houseHit(m, w) { var h = normalizeSearch(m.houseNo); return h === w || (w.indexOf('/') < 0 && h.indexOf(w + '/') === 0); }
  function searchMembers(q, pool) {
    var words = normalizeSearch(q).split(' ').filter(Boolean);
    var hits = pool.filter(function (m) { var t = hayOf(m); return words.every(function (w) { return wordHit(t, w); }); });
    var hw = words.filter(function (w) { return HOUSE_WORD.test(w); });
    if (hw.length) {
      var exact = hits.filter(function (m) { return hw.some(function (w) { return houseHit(m, w); }); });
      if (exact.length) hits = exact;
    }
    return hits;
  }
  function renderSearch(q, pool, box, showVillage) {
    box.textContent = '';
    var hits = searchMembers(q, pool);
    hits.slice(0, 40).forEach(function (m) { box.appendChild(houseCard(m, false, showVillage)); });
    if (!hits.length) box.appendChild(el('div', 'empty', 'ไม่พบบ้านที่ค้นหา'));
    else if (hits.length > 40) box.appendChild(el('div', 'empty', 'พบ ' + hits.length + ' ราย แสดง 40 รายแรก — พิมพ์เพิ่มให้ชัดขึ้น'));
  }
  function renderList() {
    if (!curVillage) return;
    var hs = curVillage.items, done = doneCount(hs), pct = hs.length ? Math.round(done * 100 / hs.length) : 0;
    $('villageTitle').textContent = curVillage.label;
    var bad = issueCount(hs);
    $('progressText').textContent = 'จดแล้ว ' + done + ' จาก ' + hs.length + ' บ้าน' + (bad ? ' · แจ้งเสีย ' + bad : '');
    $('progressPct').textContent = pct + '%';
    $('progressBar').style.width = pct + '%';
    toggleClear();
    var list = $('houseList'), q = $('searchInput').value.trim();
    if (q) { $('lNear').hidden = true; renderSearch(q, hs, list, false); paintChrome(); return; }
    list.textContent = '';
    renderNear('lNear');
    var next = nextInVillage();
    if (!next && hs.length) { var full = el('div', 'progress'); full.appendChild(el('div', 't', 'จดครบทุกบ้านในหมู่นี้แล้ว')); list.appendChild(full); }
    var todo = hs.filter(function (m) { return !handled(m); }), doneList = hs.filter(handled);
    todo.forEach(function (m) { list.appendChild(houseCard(m, next && m.memberCode === next.memberCode, false)); });
    if (doneList.length) {
      list.appendChild(el('div', 'section-label', 'จดแล้ว / แจ้งเสีย (แตะเพื่อแก้ไข)'));
      doneList.forEach(function (m) { list.appendChild(houseCard(m, false, false)); });
    }
    paintChrome();
  }
  function toggleClear() {
    all('[data-clear]').forEach(function (b) { b.hidden = !$(b.getAttribute('data-clear')).value; });
  }
  $('vSearch').addEventListener('input', renderVillages);
  $('searchInput').addEventListener('input', renderList);
  all('[data-clear]').forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.preventDefault();
      var inp = $(b.getAttribute('data-clear')); inp.value = ''; inp.dispatchEvent(new Event('input')); inp.focus();
    });
  });

  // ---------- บ้านใกล้ฉัน (GPS เปิดเองตั้งแต่เข้าแอป ไม่มีปุ่ม) ----------
  // ช่องค้นหาว่าง = แสดงมิเตอร์ที่ใกล้โทรศัพท์ที่สุดก่อน + ถัดไปอีก 3 รายการ (รวม NEAR_LIMIT) จากพิกัดมิเตอร์ที่บันทึกไว้
  // (ข้อมูลชุดเดียวกับแผนที่/ระบบจัดเก็บ/แอปเดิม: TKTMeterGeo ↔ /api/doc/meter-geo) · ค้นจากทุกหมู่ ไม่จำกัดเฉพาะหมู่ที่เปิดอยู่
  var NEAR_LIMIT = 4;
  var near = { last: null };
  function fmtDist(d) { return d < 1000 ? Math.round(d) + ' ม.' : (d / 1000).toFixed(1) + ' กม.'; }
  function distM(a, b) {
    var R = 6371000, rad = function (x) { return x * Math.PI / 180; };
    var dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function nearList() {
    if (!gps.fix || !window.TKTMeterGeo) return null;
    var byCode = {}; members.forEach(function (m) { byCode[m.memberCode] = m; });
    return TKTMeterGeo.all().filter(function (g) { return byCode[g.memberCode] && isFinite(g.lat) && isFinite(g.lng); })
      .map(function (g) { return { m: byCode[g.memberCode], d: distM(gps.fix, g) }; })
      .sort(function (a, b) { return a.d - b.d; }).slice(0, NEAR_LIMIT);
  }
  function renderNear(boxId) {
    var box = $(boxId); box.textContent = '';
    var list = nearList();
    near.last = gps.fix ? { lat: gps.fix.lat, lng: gps.fix.lng, t: Date.now() } : null;
    box.hidden = !list || !list.length;   // ยังไม่มีตำแหน่ง/ไม่มีบ้านที่มีพิกัด = ไม่แสดงอะไร (ป้าย GPS มุมขวาบนบอกสถานะอยู่แล้ว)
    if (box.hidden) return;
    box.appendChild(el('div', 'near-head', 'ใกล้ฉันที่สุด'));
    list.forEach(function (x) { box.appendChild(houseCard(x.m, false, true, x.d)); });
    box.appendChild(el('div', 'section-label', boxId === 'vNear' ? 'หมู่บ้านทั้งหมด' : 'รายชื่อในหมู่นี้'));
  }
  function refreshNear(force) {
    var moved = !near.last || !gps.fix || distM(near.last, gps.fix) > 8 || Date.now() - near.last.t > 10000;
    if (!force && !moved) return;
    if (!$('screenVillage').hidden && !$('vSearch').value.trim()) renderNear('vNear');
    else if (!$('screenList').hidden && !$('searchInput').value.trim() && curVillage) renderNear('lNear');
  }
  // ---------- แผนที่หน้าแรก: แผนที่ฐาน + ตำแหน่งฉัน + พิกัดมิเตอร์ (พิกัดชุดเดียวกับแผนที่ระบบประปา TKTMeterGeo) ----------
  // ไม่มีเส้นท่อ/ชั้นข้อมูลอื่น · เดินเข้าใกล้มิเตอร์ (≤ NEAR_POPUP_M) = ป๊อปอัปของมิเตอร์นั้นเปิดเอง → กดเข้าไปจดได้ทันที
  // ไม่มีเน็ต: ภาพแผนที่ไม่โหลด แต่จุดมิเตอร์/ตำแหน่งฉันยังแสดง
  var NEAR_POPUP_M = 40;
  var map = { m: null, layer: null, me: null, meAcc: null, markers: {}, autoCode: null, followed: false, popupCode: null };
  function mapColor(m) { return rec(m) ? '#17763A' : issue(m) ? '#C96A00' : '#0B5CAD'; }
  function mapInit() {
    if (map.m || !window.L || !$('map')) { if (!window.L && $('mapBox')) $('mapBox').hidden = true; return; }
    var cfg = (window.TKTData && TKTData.gisNetwork) || {};
    var view = cfg.defaultView || { center: [16.9367, 103.2390], zoom: 15 };
    map.m = L.map('map', { zoomControl: true, attributionControl: true, tap: true }).setView(view.center, view.zoom);
    map.m.attributionControl.setPrefix(false);
    // สลับได้ 2 แบบ: แผนที่ (ถนน ชั้นเดียว เบา) / ดาวเทียม (ภาพถ่ายชั้นเดียว) — จำตัวเลือกไว้ในเครื่อง
    var ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
    var BASES = {
      street: [ESRI + 'World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 18, attribution: 'Tiles © Esri' }],
      sat: [ESRI + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 21, maxNativeZoom: 17, attribution: 'Imagery © Esri, Maxar' }]
    };
    map.kind = lsGet('tkt.meter.basemap.v1') === 'sat' ? 'sat' : 'street';
    function setBase(kind) {
      if (map.tiles) map.m.removeLayer(map.tiles);
      map.kind = kind; lsSet('tkt.meter.basemap.v1', kind);
      map.tiles = L.tileLayer(BASES[kind][0], BASES[kind][1]).addTo(map.m);
      map.tiles.bringToBack();
      var bt = $('mapBase'); if (bt) { bt.textContent = kind === 'sat' ? 'แผนที่' : 'ดาวเทียม'; bt.setAttribute('aria-label', kind === 'sat' ? 'เปลี่ยนเป็นแผนที่ถนน' : 'เปลี่ยนเป็นภาพดาวเทียม'); }
    }
    setBase(map.kind);
    $('mapBase').addEventListener('click', function () { setBase(map.kind === 'sat' ? 'street' : 'sat'); });
    map.layer = L.layerGroup().addTo(map.m);
    map.m.on('popupopen', function (e) { map.popupCode = e.popup.options.code || null; });
    // ผูกที่กรอบแผนที่ (capture) ไม่ผูกที่ปุ่ม: เนื้อหาป๊อปอัปถูกเขียนใหม่ทุกครั้งที่ตำแหน่งเปลี่ยน ปุ่มที่ผูกไว้จะหาย
    $('map').addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('.mp-go');
      if (b) { e.preventDefault(); e.stopPropagation(); openFromMap(b.getAttribute('data-code')); }
    }, true);
    map.m.on('popupclose', function () { map.popupCode = null; });
    $('mapMe').addEventListener('click', function () {
      if (gps.fix) map.m.setView([gps.fix.lat, gps.fix.lng], Math.max(map.m.getZoom(), 18));
      else openGpsSheet();
    });
    $('mapBig').addEventListener('click', function () {
      var big = !$('mapBox').classList.contains('big');
      $('mapBox').classList.toggle('big', big);
      $('mapBig').textContent = big ? 'ย่อแผนที่' : 'ขยายแผนที่';
      setTimeout(function () { map.m.invalidateSize(); }, 60);
    });
    mapMarkers(); mapMe();
    if (!gps.fix) { var b = mapBounds(); if (b) map.m.fitBounds(b, { maxZoom: 17, padding: [24, 24] }); }
  }
  function mapBounds() {
    var pts = Object.keys(map.markers).map(function (k) { return map.markers[k].getLatLng(); });
    return pts.length ? L.latLngBounds(pts) : null;
  }
  function memberByCode(code) { for (var i = 0; i < members.length; i++) if (members[i].memberCode === code) return members[i]; return null; }
  function popupHtml(m, g) {
    var r = rec(m), bad = issue(m), d = gps.fix ? distM(gps.fix, g) : null;
    var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var st = r ? (r.baseline ? 'จดเลขตั้งต้นแล้ว ' + int(r.reading) : 'จดแล้ว ' + int(r.reading) + ' · ใช้ ' + int(r.usage) + ' หน่วย')
      : bad ? 'แจ้งเสีย: ' + reasonText(bad.reason) : 'ยังไม่จดรอบนี้';
    return '<div class="mp"><div class="mp-h">บ้าน ' + esc(m.houseNo || m.memberCode) + (d != null ? ' <span class="mp-d">' + fmtDist(d) + '</span>' : '') + '</div>'
      + '<div class="mp-n">' + esc(m.fullName || '-') + '</div>'
      + '<div class="mp-m">' + esc(villageLabel(villageOf(m))) + ' · มาตร ' + esc(m.meterNo || '–') + '</div>'
      + '<div class="mp-s' + (r ? ' ok' : bad ? ' bad' : '') + '">' + esc(st) + '</div>'
      + '<button class="mp-go" type="button" data-code="' + esc(m.memberCode) + '">' + (r ? 'ดู/แก้ไขเลขบ้านนี้ ›' : 'จดมิเตอร์บ้านนี้ ›') + '</button></div>';
  }
  function openFromMap(code) {
    var m = memberByCode(code); if (!m) return;
    if (map.m) map.m.closePopup();
    var k = villageOf(m); curVillage = villages.filter(function (v) { return v.key === k; })[0] || curVillage; lsSet(VILLAGE_KEY, k);
    openReading(m, 'push');
  }
  function mapMarkers() {
    if (!map.m || !window.TKTMeterGeo) return;
    var seen = {};
    TKTMeterGeo.all().forEach(function (g) {
      var m = memberByCode(g.memberCode);
      if (!m || !isFinite(g.lat) || !isFinite(g.lng)) return;
      seen[g.memberCode] = true;
      var mk = map.markers[g.memberCode], color = mapColor(m);
      if (!mk) {
        mk = L.circleMarker([g.lat, g.lng], { radius: 10, color: '#fff', weight: 3, fillColor: color, fillOpacity: 1 });
        mk.bindPopup('', { code: g.memberCode, autoPanPadding: [20, 60], maxWidth: 260, closeButton: true });
        mk.on('click', function () { mk.setPopupContent(popupHtml(memberByCode(g.memberCode), mk.getLatLng())); });
        mk.addTo(map.layer); map.markers[g.memberCode] = mk;
      } else { mk.setLatLng([g.lat, g.lng]); mk.setStyle({ fillColor: color }); }
      if (map.popupCode === g.memberCode && mk.isPopupOpen()) mk.setPopupContent(popupHtml(m, mk.getLatLng()));
    });
    Object.keys(map.markers).forEach(function (k) { if (!seen[k]) { map.layer.removeLayer(map.markers[k]); delete map.markers[k]; } });
    var n = Object.keys(map.markers).length;
    if ($('mapCount')) $('mapCount').textContent = n ? 'มีพิกัด ' + int(n) + ' มิเตอร์' : 'ยังไม่มีมิเตอร์ที่บันทึกพิกัด';
    autoPopup();
  }
  function mapMe() {
    if (!map.m || !gps.fix) return;
    var ll = [gps.fix.lat, gps.fix.lng];
    if (!map.me) {
      map.meAcc = L.circle(ll, { radius: gps.fix.acc, color: '#1A73E8', weight: 1, fillColor: '#1A73E8', fillOpacity: 0.12, interactive: false }).addTo(map.m);
      map.me = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1A73E8', fillOpacity: 1, interactive: false }).addTo(map.m);
    } else { map.me.setLatLng(ll); map.meAcc.setLatLng(ll).setRadius(gps.fix.acc); }
    if (!map.followed) { map.followed = true; map.m.setView(ll, 18); }
    autoPopup();
  }
  // ป๊อปอัปเปิดเองเมื่อเข้าใกล้มิเตอร์ (เปิดครั้งเดียวต่อมิเตอร์ จนกว่าจะเข้าใกล้มิเตอร์อื่น)
  function autoPopup() {
    if (!map.m || !gps.fix || $('screenVillage').hidden) return;
    var best = null, bd = Infinity;
    Object.keys(map.markers).forEach(function (k) { var d = distM(gps.fix, map.markers[k].getLatLng()); if (d < bd) { bd = d; best = k; } });
    if (best && bd <= NEAR_POPUP_M && best !== map.autoCode) {
      map.autoCode = best;
      var mk = map.markers[best];
      mk.setPopupContent(popupHtml(memberByCode(best), mk.getLatLng())); mk.openPopup();
    } else if (map.popupCode && map.markers[map.popupCode]) {
      var open = map.markers[map.popupCode]; open.setPopupContent(popupHtml(memberByCode(map.popupCode), open.getLatLng()));
    }
  }
  function mapShown() { if (map.m) setTimeout(function () { map.m.invalidateSize(); }, 30); }
  function onFix() { refreshNear(false); tryPendingGeo(); mapMe(); }

  // ---------- 2. จดเลข ----------
  var known = null;   // { prev, existing? } จาก TKTReadings.prevFor — null = ยังไม่มีเลขครั้งก่อน (บันทึกเป็นเลขตั้งต้น)
  function openReading(m, mode) {
    current = m; typical = null; pendingGeo = null; setGeoForce(false);
    known = TKTReadings.prevFor(m, period);
    var r = rec(m);
    if (r && r.baseline) known = null;   // แก้เลขตั้งต้นของรอบนี้ = ยังเป็นเลขตั้งต้น
    value = r ? String(r.reading) : '';
    var hn = $('rHouseNo'); hn.textContent = '';
    if (m.houseNo) { hn.appendChild(el('span', 'pre', 'บ้าน ')); hn.appendChild(document.createTextNode(m.houseNo)); } else hn.textContent = m.memberCode;
    $('rName').textContent = m.fullName || '-';
    $('rMeter').textContent = 'มาตร ' + (m.meterNo || '–');
    $('saveLabel').textContent = r ? 'บันทึกการแก้ไข' : 'บันทึก';
    renderValue();
    paintPayBox($('payBar'), m);
    show('screenRead', mode);
    loadTypical(m.memberCode);
  }
  // ค่าปกติ = มัธยฐานการใช้น้ำ 6 รอบล่าสุด (มีอย่างน้อย 4 รอบ) — ไม่มี/ออฟไลน์ ก็จดได้ตามปกติ
  function loadTypical(code) {
    fetch(url('/api/usage/history?code=' + encodeURIComponent(code)), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (h) {
        if (!h || !h.ok || !current || current.memberCode !== code) return;
        var units = (h.series || []).map(function (e) { return e.u; }).filter(function (u) { return u >= 0; }).slice(-6).sort(function (a, b) { return a - b; });
        if (units.length >= 4) { var mid = units.length >> 1; typical = units.length % 2 ? units[mid] : (units[mid - 1] + units[mid]) / 2; }
      }).catch(function () { /* ไม่เป็นไร */ });
  }
  var usageOf = function () { return Number(value) - Number(known.prev); };

  function renderValue(err) {
    var num = $('rValue'), u = $('rUsage');
    num.textContent = ''; u.textContent = ''; u.removeAttribute('role');
    if (!value) { num.className = 'num placeholder'; num.textContent = 'กดตัวเลข'; }
    else { num.className = 'num' + (value.length >= 5 ? ' d' + Math.min(7, value.length) : ''); num.textContent = int(value); num.appendChild(el('span', 'cur')); }
    if (err) { u.className = 'usage err'; u.setAttribute('role', 'alert'); u.textContent = err; }
    else if (!known) {
      u.className = 'usage none';
      u.appendChild(el('span', 'pv', 'ยังไม่มีเลขครั้งก่อน')); u.appendChild(el('span', '', 'เลขตั้งต้น'));
    } else if (!value) {
      u.className = 'usage none';
      u.appendChild(el('span', 'pv', 'ครั้งก่อน ' + int(known.prev))); u.appendChild(el('span', '', 'ใช้ – หน่วย'));
    } else {
      var use = usageOf();
      u.className = 'usage ' + (use < 0 ? 'warn' : 'good');
      u.appendChild(el('span', 'pv', 'ครั้งก่อน ' + int(known.prev)));
      u.appendChild(el('span', '', use < 0 ? 'เลขลดลง' : 'ใช้ ' + int(use) + ' หน่วย'));
    }
    $('saveBtn').setAttribute('aria-disabled', value ? 'false' : 'true');
  }
  function press(k) {
    if (k === 'clear') value = '';
    else if (k === 'back') value = value.slice(0, -1);
    else if (value.length < MAX_DIGITS) value = (value === '0' ? '' : value) + k;
    renderValue();
  }
  $('pad').addEventListener('click', function (e) { var b = e.target.closest('[data-k]'); if (b) press(b.getAttribute('data-k')); });
  document.addEventListener('keydown', function (e) {
    if ($('screenRead').hidden || !$('sheet').hidden) return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('back');
    else if (e.key === 'Enter') trySave();
  });
  $('backBtn').addEventListener('click', function () { goBack(); });

  // กติกาเตือนเดียวกับหน้าจัดเก็บ (collect-entry.js)
  var spikeLimit = function (t) { return Math.max(15, 3 * Math.max(t || 0, 3)); };
  var BIG_USE = 100;   // ไม่มีประวัติให้เทียบ: ใช้เกินนี้ในรอบเดียวถือว่าสูงผิดปกติสำหรับบ้านทั่วไป
  function trySave() {
    if (!value) { renderValue('กรุณากดตัวเลขก่อนบันทึก'); return; }
    if (!known) return commit();
    var use = usageOf();
    if (use < 0) return openLowSheet();          // เซิร์ฟเวอร์ไม่รับเลขที่น้อยกว่าครั้งก่อน
    if (typical != null && use >= spikeLimit(typical)) return openWarnSheet('high', use);
    if (typical != null && use === 0 && typical >= 8) return openWarnSheet('zero', use);
    if (typical == null && use >= BIG_USE) return openWarnSheet('big', use);
    commit();
  }
  $('saveBtn').addEventListener('click', trySave);

  function commit() {
    var m = current, at = new Date().toISOString();
    var base = { memberCode: m.memberCode, memberName: m.fullName || '-', meterNo: m.meterNo || '-', period: period, at: at };
    var saved, reading = Number(value);
    if (!known) saved = TKTReadings.save(Object.assign({}, base, { prev: reading, reading: reading, usage: 0, total: 0, baseline: true }));
    else {
      var use = reading - Number(known.prev);
      saved = TKTReadings.save(Object.assign({}, base, { prev: Number(known.prev), reading: reading, usage: use, total: TKTBilling.calc(use, m).total }));
    }
    var geo = saveGeo(m);
    closeSheet();
    lastSaved = { member: m, rec: saved, geo: geo };
    feedback();
    renderDone();
    show('screenDone', 'replace');
  }

  // พิกัดมิเตอร์: บันทึกเองตอนจดเฉพาะมิเตอร์ที่ยังไม่มีพิกัด — มีพิกัดแล้วไม่ทับ (รวมพิกัดจากแอปเดิม/ปักหมุดบนแผนที่)
  // ยกเว้นกดปุ่ม "พิกัด" บนหน้าจดเลข (ปิดเป็นค่าเริ่มต้น ต้องกดเองทุกครั้ง) = บันทึกตำแหน่งตอนนี้แทนพิกัดเดิม (ของเดิมเก็บใน prev)
  // GPS ยังไม่แม่นตอนกดบันทึก = รอต่อบนหน้าบันทึกสำเร็จได้ถึง 90 วินาที (ยกเลิกทันทีเมื่อไปบ้านอื่น กันพิกัดผิดหลัง)
  var pendingGeo = null, GEO_WAIT_MS = 90000, geoForce = false;
  function setGeoForce(on) {
    geoForce = !!on;
    var b = $('geoBtn'); if (!b) return;
    b.setAttribute('aria-pressed', geoForce ? 'true' : 'false');
    $('geoBtnText').textContent = geoForce ? 'พิกัดใหม่' : 'พิกัด';
  }
  $('geoBtn').addEventListener('click', function () { setGeoForce(!geoForce); });
  function geoReady() { return fixFresh() && gps.fix.acc <= GPS_GOOD_M; }
  function saveGeo(m) {
    var force = geoForce; setGeoForce(false);
    if (!window.TKTMeterGeo) return { state: 'none' };
    var had = !!TKTMeterGeo.get(m.memberCode);
    if (had && !force) return { state: 'kept' };
    if (!geoReady()) { pendingGeo = { code: m.memberCode, member: m, force: force, until: Date.now() + GEO_WAIT_MS }; return { state: 'waiting' }; }
    TKTMeterGeo.save(m, { lat: gps.fix.lat, lng: gps.fix.lng, acc: gps.fix.acc, source: 'gps' });
    return { state: had ? 'moved' : 'saved', acc: gps.fix.acc };
  }
  function tryPendingGeo() {
    if (!pendingGeo || !lastSaved || $('screenDone').hidden || lastSaved.member.memberCode !== pendingGeo.code) return;
    if (Date.now() > pendingGeo.until) { pendingGeo = null; lastSaved.geo = { state: 'none', acc: gps.fix ? gps.fix.acc : null }; paintLoc(); return; }
    var had = !!TKTMeterGeo.get(pendingGeo.code);
    if (!geoReady() || (had && !pendingGeo.force)) return;
    TKTMeterGeo.save(pendingGeo.member, { lat: gps.fix.lat, lng: gps.fix.lng, acc: gps.fix.acc, source: 'gps' });
    lastSaved.geo = { state: had ? 'moved' : 'saved', acc: gps.fix.acc }; pendingGeo = null; paintLoc();
  }
  setInterval(tryPendingGeo, 3000);

  // ---------- bottom sheets ----------
  function sheetBase(kind, iconPath, color, title) {
    var s = $('sheet'); s.textContent = '';
    var ico = el('div', 'sheet-ico ' + kind); ico.appendChild(icon(iconPath, color, 40)); s.appendChild(ico);
    var h2 = el('h2', '', title); h2.id = 'sheetTitle'; s.appendChild(h2);
    return s;
  }
  function cmpBox(aLabel, aVal, bLabel, bVal) {
    var cmp = el('div', 'cmp'), a = el('div', 'hi'), b = el('div');
    a.appendChild(document.createTextNode(aLabel)); a.appendChild(el('b', '', aVal));
    b.appendChild(document.createTextNode(bLabel)); b.appendChild(el('b', '', bVal));
    cmp.appendChild(a); cmp.appendChild(b); return cmp;
  }
  function sheetButton(cls, text, fn) { var b = el('button', 'btn ' + cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function openLowSheet() {
    var s = sheetBase('red', WARN, '#B42318', 'เลขน้อยกว่าครั้งก่อน บันทึกไม่ได้');
    s.appendChild(cmpBox('เดือนนี้', int(value), 'ครั้งก่อน', int(known.prev)));
    s.appendChild(el('p', '', 'กรุณาดูเลขบนหน้าปัดอีกครั้ง ถ้ามิเตอร์ถูกเปลี่ยนใหม่ ให้แจ้งฝ่ายจัดเก็บ'));
    var fix = sheetButton('primary', 'แก้ไขตัวเลข', closeSheet);
    s.appendChild(fix);
    openSheet(fix);
  }
  function openWarnSheet(kind, use) {
    var s = sheetBase('amber', WARN, '#9A4A00', kind === 'zero' ? 'ไม่มีการใช้น้ำเลย กรุณาดูเลขอีกครั้ง' : 'ใช้น้ำมากกว่าปกติ กรุณาดูเลขอีกครั้ง');
    s.appendChild(kind === 'big' ? cmpBox('ใช้น้ำ', int(use) + ' หน่วย', 'เลขครั้งก่อน', int(known.prev))
      : cmpBox('เดือนนี้', int(use) + ' หน่วย', 'ปกติประมาณ', int(typical) + ' หน่วย'));
    s.appendChild(el('p', '', kind !== 'zero' ? 'ถ้าอ่านเลขถูกแล้ว กด “ถูกต้อง บันทึกเลย” (อาจมีท่อรั่วในบ้าน)' : 'ถ้าอ่านเลขถูกแล้ว กด “ถูกต้อง บันทึกเลย” (บ้านอาจไม่มีคนอยู่ หรือมิเตอร์หยุด)'));
    var fix = sheetButton('primary', 'แก้ไขตัวเลข', closeSheet);
    s.appendChild(fix);
    s.appendChild(sheetButton('ghost', 'ถูกต้อง บันทึกเลย', commit));
    openSheet(fix);
  }
  function openIssueSheet() {
    var s = sheetBase('amber', WARN, '#9A4A00', 'แจ้งมิเตอร์เสีย');
    s.appendChild(el('p', '', 'บ้าน ' + (current.houseNo || current.memberCode) + ' · เลือกอาการ แล้วระบบจะส่งถึงฝ่ายจัดเก็บ'));
    var first = null;
    REASONS.forEach(function (r) { var b = sheetButton('ghost opt', r[1], function () { commitIssue(r[0]); }); s.appendChild(b); first = first || b; });
    s.appendChild(sheetButton('link-btn', 'ยกเลิก', closeSheet));
    openSheet(first);
  }
  $('issueBtn').addEventListener('click', openIssueSheet);
  function commitIssue(reason) {
    var m = current, now = new Date().toISOString(), fix = fixFresh() && gps.fix.acc <= 50 ? gps.fix : null;
    var r = Issues.save({ memberCode: m.memberCode, memberName: m.fullName || '-', meterNo: m.meterNo || '', houseNo: m.houseNo || '', villageKey: villageOf(m) || '',
      period: period, reason: reason, note: '', status: 'open', lat: fix ? +fix.lat.toFixed(6) : null, lng: fix ? +fix.lng.toFixed(6) : null,
      by: auth.user ? auth.user.username : '', at: now, updatedAt: now });
    var geo = saveGeo(m);
    closeSheet();
    lastSaved = { member: m, issue: r, geo: geo };
    feedback();
    renderDone();
    show('screenDone', 'replace');
  }
  function openGpsSheet() {
    var off = gps.state === 'off';
    var s = sheetBase(off ? 'red' : 'amber', PIN, off ? '#B42318' : '#9A4A00', gps.state === 'ok' ? 'GPS พร้อมใช้งาน' : off ? 'ยังใช้ตำแหน่งไม่ได้' : 'กำลังหาตำแหน่ง');
    if (gps.state === 'ok') s.appendChild(el('p', '', 'แม่นยำประมาณ ' + gps.fix.acc + ' เมตร ตำแหน่งมิเตอร์จะบันทึกเองทุกครั้งที่กดบันทึก'));
    else if (off) {
      var ol = el('ol');
      ol.appendChild(el('li', '', 'เปิด “ตำแหน่ง (Location)” ในมือถือ'));
      ol.appendChild(el('li', '', 'อนุญาตให้เว็บนี้ใช้ตำแหน่ง'));
      ol.appendChild(el('li', '', 'กดปุ่ม “ลองอีกครั้ง” ด้านล่าง'));
      s.appendChild(ol);
      s.appendChild(el('p', '', 'ระหว่างนี้จดเลขมิเตอร์ได้ตามปกติ'));
    } else s.appendChild(el('p', '', 'ยืนในที่โล่ง ห่างหลังคาสักครู่ ระหว่างนี้จดเลขได้ตามปกติ'));
    var btn = sheetButton('primary', off ? 'ลองอีกครั้ง' : 'ตกลง', function () { closeSheet(); if (off) startGps(); });
    s.appendChild(btn);
    openSheet(btn);
  }
  all('[data-gps]').forEach(function (b) { b.addEventListener('click', openGpsSheet); });
  var lastFocus = null;
  function openSheet(f) { lastFocus = document.activeElement; $('dim').hidden = false; $('sheet').hidden = false; if (f) f.focus(); }
  function closeSheet() { $('dim').hidden = true; $('sheet').hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  $('dim').addEventListener('click', closeSheet);

  // ---------- รับชำระค่าน้ำ (เฉพาะผู้ดูแลระบบ / เจ้าหน้าที่จัดเก็บ — เซิร์ฟเวอร์ตรวจสิทธิ์อีกชั้นที่ POST /api/collect/receipts) ----------
  // เจ้าหน้าที่ทั่วไป (staff) ไม่เห็นปุ่มรับเงินเลย · ยอดเงินคำนวณที่เซิร์ฟเวอร์จากเลขมิเตอร์ที่ซิงก์ขึ้นไปแล้ว (ส่งยอดมาเองไม่ได้)
  var PAY_ROLES = ['admin', 'collector'];
  var RC_KEY = 'tkt.meter.receipts.v1';
  var METHODS = [['cash', 'เงินสด'], ['transfer', 'โอน / EDC']];
  var Pay = (function () {
    var db = lsGet(RC_KEY) || { by: {} };          // "<member>|<รอบ>" → { no, amount, method }
    var persist = function () { lsSet(RC_KEY, db); };
    var key = function (m) { return m.memberCode + '|' + period; };
    function can() { return !!(auth.user && (auth.user.canPay === undefined ? PAY_ROLES.indexOf(auth.user.role) >= 0 : auth.user.canPay)); }
    function paid(m) { return can() ? db.by[key(m)] || null : null; }
    function owed(m) {                               // ยอดค้าง (0 = ไม่มี/ชำระแล้ว/ไม่ได้สิทธิ์)
      if (!can()) return 0;
      var r = rec(m);
      return r && !r.baseline && Number(r.total) > 0 && !db.by[key(m)] ? Number(r.total) : 0;
    }
    function sync() {                                // ใบเสร็จที่ออกแล้ว (รวมที่ออกจากเครื่องอื่น/ระบบจัดเก็บ) — ดึงไว้ให้ป้ายชำระแล้วตรงกัน
      return fetch(url('/api/collect'), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (o) {
        if (!o || !o.ok || !o.receipts) return { ok: false };
        var by = {};
        Object.keys(o.receipts).forEach(function (n) {
          var x = o.receipts[n];
          if (x.status === 'active' && x.period === period) by[x.memberCode + '|' + x.period] = { no: x.no, amount: x.amount, method: x.method, auto: x.by === 'bank' };
        });
        db.by = by; persist(); return { ok: true };
      }).catch(function () { return { ok: false }; });
    }
    function issue(m, method) {
      return TKTReadings.sync().then(function () {   // เลขมิเตอร์ต้องขึ้นเซิร์ฟเวอร์ก่อน (ยอดเงินคำนวณจากที่นั่น)
        return fetch(url('/api/collect/receipts'), { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ memberCode: m.memberCode, period: period, method: method, channel: 'meter' }) });
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (j) { return { s: res.status, j: j }; });
      }).then(function (x) {
        if (x.s === 409) return sync().then(function () { throw new Error('บ้านนี้ชำระแล้ว'); });
        if (x.s === 403) throw new Error('บัญชีนี้ไม่มีสิทธิ์รับชำระเงิน');
        if (x.s === 401) throw new Error('หมดเวลาเข้าสู่ระบบ ให้เข้าสู่ระบบใหม่แล้วลองอีกครั้ง');
        if (!x.j.ok || !x.j.receipt) throw new Error(x.j.error || 'รับเงินไม่สำเร็จ ลองอีกครั้ง');
        var rc = x.j.receipt;
        db.by[key(m)] = { no: rc.no, amount: rc.amount, method: rc.method }; persist();
        return rc;
      }, function () { throw new Error('ติดต่อเซิร์ฟเวอร์ไม่ได้ — ต้องมีสัญญาณเน็ตตอนรับเงิน'); });
    }
    return { can: can, paid: paid, owed: owed, sync: sync, issue: issue };
  })();

  // บัญชีรับเงิน (ตั้งที่หน้าระบบจัดเก็บ) ใช้สร้าง PromptPay QR — เก็บสำเนาไว้ในเครื่อง เปิดแอปตอนไม่มีเน็ตก็ยังโชว์ QR ได้
  var PP_KEY = 'tkt.meter.paysettings.v1';
  var ppSet = lsGet(PP_KEY) || null;
  function ppLoad() {
    fetch(url('/api/doc/payment-settings'), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (o) {
      if (o && o.ok && o.data) { ppSet = o.data; lsSet(PP_KEY, ppSet); }
    }).catch(function () {});
  }
  // ข้อมูล QR ของบ้านนี้ → { payload, name, id, bill } หรือ null (ยังไม่ได้ตั้งบัญชีรับเงิน / ไลบรารีไม่พร้อม)
  function ppFor(m, amt) {
    var Q = window.TKTThaiQR; if (!Q || !ppSet || !window.QRCode) return null;
    try {
      if (ppSet.mode === 'biller') {
        if (Q.billerError(ppSet.billerId)) return null;
        var r2 = window.TKTBilling ? TKTBilling.periodOf(new Date()).ref2 : '';
        return { payload: Q.billPayment({ billerId: ppSet.billerId, ref1: m.memberCode, ref2: r2, amount: amt }), name: ppSet.payeeName || '', id: 'Ref.1 ' + Q.cleanRef(m.memberCode), bill: true };
      }
      var t = Q.promptPayTarget(ppSet.promptpayId); if (t.error) return null;
      return { payload: Q.promptPay(ppSet.promptpayId, amt), name: ppSet.payeeName || '', id: 'PromptPay ' + t.display, bill: false };
    } catch (e) { return null; }
  }

  // กล่องรับเงินบนหน้าจดเลข (#payBar) และหน้าบันทึกสำเร็จ (#dPay): ค้าง = ปุ่มใหญ่ "รับชำระ" · ชำระแล้ว = ข้อความ + เลขที่ใบเสร็จ
  function paintPayBox(box, m) {
    box.textContent = '';
    var r = m && rec(m);
    if (!m || !Pay.can() || !r || r.baseline) { box.hidden = true; return; }
    var paid = Pay.paid(m), due = Pay.owed(m);
    box.hidden = false;
    box.className = 'paybox ' + (paid ? 'paid' : due ? 'due' : 'none');
    if (paid) {
      box.appendChild(icon(CHECK, '#17763A', 28));
      box.appendChild(el('span', '', 'ชำระแล้ว ฿' + baht(paid.amount) + ' · ใบเสร็จ ' + paid.no + (paid.auto ? ' (โอน ตัดยอดอัตโนมัติ)' : '')));
    } else if (due) {
      var b = el('button', 'btn primary paybtn', 'รับชำระ ฿' + baht(due));
      b.type = 'button'; b.addEventListener('click', function () { openPaySheet(m); });
      box.appendChild(b);
    } else {
      box.appendChild(el('span', '', 'ยังไม่มียอดค่าน้ำให้รับ (ตรวจอัตราค่าน้ำในหน้าตั้งค่า)'));
    }
  }
  function repaintPay() {
    paintScanBtns();
    if (current && !$('screenRead').hidden) paintPayBox($('payBar'), current);
    if (lastSaved && !$('screenDone').hidden) paintPayBox($('dPay'), lastSaved.issue ? null : lastSaved.member);
    rerender();
  }
  function openPaySheet(m) {
    var amt = Pay.owed(m); if (!amt) return;
    var method = 'cash', busy = false;
    var s = sheetBase('green', BAHT, '#17763A', 'รับเงินจาก ' + (m.fullName || m.memberCode));
    s.appendChild(cmpBox('ยอดที่ต้องรับ', '฿' + baht(amt), 'บ้านเลขที่', m.houseNo || m.memberCode));
    var seg = el('div', 'paymeth'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'วิธีรับเงิน');
    var segBtns = METHODS.map(function (x) {
      var b = el('button', 'meth', x[1]); b.type = 'button'; b.setAttribute('aria-pressed', x[0] === method ? 'true' : 'false');
      b.addEventListener('click', function () { if (busy) return; method = x[0]; segBtns.forEach(function (o, i) { o.setAttribute('aria-pressed', METHODS[i][0] === method ? 'true' : 'false'); }); paintQr(); });
      seg.appendChild(b); return b;
    });
    s.appendChild(seg);
    var qr = el('div', 'ppqr'); qr.hidden = true; s.appendChild(qr);
    function paintQr() {
      qr.textContent = '';
      if (method !== 'transfer') { qr.hidden = true; return; }
      var q = ppFor(m, amt); qr.hidden = false;
      if (!q) { qr.appendChild(el('small', '', 'ยังไม่ได้ตั้งบัญชีรับเงิน (PromptPay) — ใช้เครื่อง EDC หรือให้ผู้ดูแลตั้งที่หน้าระบบจัดเก็บ')); return; }
      var box = el('div', 'qrbox'); qr.appendChild(box);
      new QRCode(box, { text: q.payload, width: 240, height: 240, colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
      qr.appendChild(el('b', '', '฿' + baht(amt)));
      qr.appendChild(el('small', '', (q.name ? q.name + ' · ' : '') + q.id));
      qr.appendChild(el('small', '', q.bill ? 'ให้ผู้ใช้น้ำสแกนจ่าย แล้วกดยืนยันเมื่อเห็นเงินเข้า' : 'ให้ผู้ใช้น้ำสแกนจ่าย — ตรวจยอดเข้าในแอปธนาคารก่อนกดยืนยัน'));
    }
    var msg = el('p', 'payerr'); msg.setAttribute('role', 'alert'); s.appendChild(msg);
    var ok = sheetButton('primary', 'ยืนยันรับเงิน ฿' + baht(amt), function () {
      if (busy) return; busy = true; ok.disabled = true; ok.textContent = 'กำลังบันทึก…'; msg.textContent = '';
      Pay.issue(m, method).then(function (rc) { feedback(); repaintPay(); openPaidSheet(m, rc); })
        .catch(function (e) { busy = false; ok.disabled = false; ok.textContent = 'ยืนยันรับเงิน ฿' + baht(amt); msg.textContent = e.message; repaintPay(); });
    });
    if (!navigator.onLine) { ok.disabled = true; msg.textContent = 'ไม่มีสัญญาณเน็ต — รับเงินได้เมื่อมีสัญญาณ (จดเลขเก็บไว้ก่อนได้)'; }
    s.appendChild(ok);
    s.appendChild(sheetButton('link-btn', 'ยกเลิก', closeSheet));
    openSheet(ok);
  }
  function openPaidSheet(m, rc) {
    var s = sheetBase('green', CHECK, '#17763A', 'รับเงินแล้ว');
    s.appendChild(cmpBox('ใบเสร็จเลขที่', rc.no, 'ยอดที่รับ', '฿' + baht(rc.amount)));
    var done = sheetButton('primary', 'เสร็จสิ้น', closeSheet);
    s.appendChild(done);
    if (!window.TKTMeterNative) s.appendChild(sheetButton('ghost', 'พิมพ์ใบเสร็จ', function () { printReceipt(m, rc); }));
    openSheet(done);
  }
  function printReceipt(m, rc) {
    var box = $('rcptPrint'); box.textContent = '';
    var org = window.TKTOrg && TKTOrg.full ? TKTOrg.full() : '';
    box.appendChild(el('h1', '', 'ใบเสร็จรับเงิน'));
    if (org) box.appendChild(el('p', '', org));
    [['เลขที่', rc.no], ['วันที่', new Date(rc.issuedAt || Date.now()).toLocaleString('th-TH')], ['ผู้ใช้น้ำ', m.fullName || m.memberCode],
     ['บ้านเลขที่', m.houseNo || '-'], ['รอบบิล', periodText.replace('รอบ ', '')], ['ใช้น้ำ', int(rc.usage || 0) + ' หน่วย'],
     ['วิธีชำระ', (METHODS.filter(function (x) { return x[0] === rc.method; })[0] || ['', rc.method])[1]], ['รวมเงิน', '฿' + baht(rc.amount)],
     ['ผู้รับเงิน', rc.byName || rc.by || '']].forEach(function (x) { var row = el('div', 'rr'); row.appendChild(el('span', '', x[0])); row.appendChild(el('b', '', x[1])); box.appendChild(row); });
    box.hidden = false;
    var done = function () { box.hidden = true; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
  }

  // ---------- สแกน QR ชำระเงิน (QR เดียวกับที่ผู้ใช้น้ำสแกนจ่าย) → ขึ้นรายละเอียดผู้ใช้ + ปุ่ม "ชำระแล้ว" ----------
  // QR แบบ Bill Payment บอกเลขผู้ใช้น้ำ (Ref1) + รอบบิล (Ref2) → เปิดบ้านนั้นได้ตรง ๆ · QR แบบ PromptPay ไม่มีเลขอ้างอิง → หาบ้านที่ยอดค้างเท่ากับยอดใน QR
  var scanStream = null, scanTimer = 0;
  var jsqrSrc = (function () { var q = document.querySelector('script[src*="qrcodejs"]'); return q ? q.getAttribute('src').replace('qrcodejs/qrcode.min.js', 'jsqr/jsQR.js') : ''; })();
  function stopScan() {
    clearTimeout(scanTimer);
    if (scanStream) { scanStream.getTracks().forEach(function (t) { t.stop(); }); scanStream = null; }
    $('scanVideo').srcObject = null; $('scan').hidden = true;
  }
  function loadJsQR() {
    if (window.jsQR) return Promise.resolve();
    return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = jsqrSrc; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  }
  function openScan() {
    var hint = $('scanHint'), video = $('scanVideo');
    hint.textContent = 'เล็งกล้องที่ QR บนใบแจ้งค่าน้ำ'; $('scan').hidden = false;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { hint.textContent = 'เครื่องนี้เปิดกล้องไม่ได้ (ต้องเปิดผ่านลิงก์ https)'; return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }).then(function (stream) {
      scanStream = stream; video.srcObject = stream; video.play().catch(function () {});
      var det = window.BarcodeDetector ? new BarcodeDetector({ formats: ['qr_code'] }) : null;
      var cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
      var next = function () { if (scanStream) scanTimer = setTimeout(tick, 140); };
      function tick() {
        if (!scanStream) return;
        if (video.readyState < 2 || !video.videoWidth) return next();
        if (det) { det.detect(video).then(function (r) { if (r && r.length) onScan(r[0].rawValue); else next(); }, next); return; }
        var w = Math.min(640, video.videoWidth), h = Math.round(video.videoHeight * w / video.videoWidth);
        cv.width = w; cv.height = h; cx.drawImage(video, 0, 0, w, h);
        var c = window.jsQR(cx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
        if (c && c.data) onScan(c.data); else next();
      }
      (det ? Promise.resolve() : loadJsQR()).then(next, function () { hint.textContent = 'โหลดตัวอ่าน QR ไม่ได้ ลองใหม่'; });
    }, function () { hint.textContent = 'เปิดกล้องไม่ได้ — ให้สิทธิ์ใช้กล้องกับแอป/เบราว์เซอร์ แล้วลองใหม่'; });
  }
  function onScan(text) {
    stopScan(); feedback();
    Pay.sync().then(function () { handleQr(String(text)); });   // ดึงใบเสร็จล่าสุดก่อน — ถ้าธนาคารตัดยอดอัตโนมัติไปแล้วจะขึ้น "ชำระแล้ว"
  }
  function noticeSheet(title, text) {
    var s = sheetBase('amber', WARN, '#9A4A00', title); s.appendChild(el('p', 'payerr', text));
    var b = sheetButton('primary', 'ตกลง', closeSheet); s.appendChild(b); openSheet(b);
  }
  function handleQr(text) {
    var P = null; try { P = window.TKTThaiQR && TKTThaiQR.parse(text); } catch (e) { P = null; }
    if (!P || !P.crcOk) return noticeSheet('ไม่ใช่ QR ชำระเงิน', 'QR นี้อ่านไม่ได้หรือไม่ใช่ QR ชำระเงินของไทย ลองสแกนใหม่');
    var f = function (t) { for (var i = 0; i < P.fields.length; i++) if (P.fields[i].tag === t) return P.fields[i]; return {}; };
    var sub = function (fld, t) { var l = fld.sub || []; for (var i = 0; i < l.length; i++) if (l[i].tag === t) return l[i].value; return ''; };
    var amount = f('54').value ? Number(f('54').value) : null, q = { amount: amount, ref2: '' };
    if (f('30').sub) {
      var ref1 = sub(f('30'), '02'); q.ref2 = sub(f('30'), '03');
      var m = members.filter(function (x) { return TKTThaiQR.cleanRef(x.memberCode) === ref1; })[0];
      return m ? openScanResult(m, q) : noticeSheet('ไม่พบผู้ใช้น้ำ', 'ไม่พบเลขผู้ใช้น้ำ ' + ref1 + ' ในทะเบียนของเครื่องนี้');
    }
    if (amount == null) return noticeSheet('QR ไม่มียอดเงิน', 'QR นี้ไม่ระบุยอด ให้ผู้ใช้น้ำเปิด QR จากใบแจ้งค่าน้ำ');
    var hit = members.filter(function (x) { return Math.abs(Pay.owed(x) - amount) < 0.005; });
    if (hit.length === 1) return openScanResult(hit[0], q);
    if (!hit.length) return noticeSheet('ไม่พบบ้านที่ค้าง ฿' + baht(amount), 'QR แบบ PromptPay ไม่มีเลขผู้ใช้น้ำ ระบบหาจากยอดค้าง — ไม่พบบ้านที่ค้างยอดนี้ (ยังไม่ได้จดมิเตอร์ หรือชำระไปแล้ว)');
    var s = sheetBase('green', BAHT, '#17763A', 'มี ' + hit.length + ' บ้านที่ค้าง ฿' + baht(amount) + ' — เลือกบ้าน');
    hit.slice(0, 8).forEach(function (x) { s.appendChild(sheetButton('ghost', (x.houseNo || '-') + ' · ' + (x.fullName || x.memberCode), function () { openScanResult(x, q); })); });
    var c = sheetButton('link-btn', 'ยกเลิก', closeSheet); s.appendChild(c); openSheet(c);
  }
  function openScanResult(m, q) {
    var r = rec(m), cur = window.TKTBilling ? TKTBilling.periodOf(new Date()).ref2 : '';
    var s = sheetBase('green', BAHT, '#17763A', m.fullName || m.memberCode);
    var info = el('p', 'payerr'); info.style.color = 'var(--muted)';
    info.textContent = 'เลขสมาชิก ' + m.memberCode + ' · บ้านเลขที่ ' + (m.houseNo || '-') + ' · ' + villageLabel(villageOf(m)) + (m.meterNo ? ' · มาตร ' + m.meterNo : '');
    s.appendChild(info);
    var close = function () { return sheetButton('link-btn', 'ปิด', closeSheet); };
    var paid = Pay.paid(m), owe = Pay.owed(m), msg = el('p', 'payerr'); msg.setAttribute('role', 'alert');
    if (q.ref2 && cur && q.ref2 !== cur) {
      msg.textContent = 'QR นี้เป็นของรอบบิล ' + q.ref2 + ' ไม่ใช่รอบปัจจุบัน — รับเงินได้เฉพาะรอบ ' + cur;
      s.appendChild(msg); var c0 = close(); s.appendChild(c0); return openSheet(c0);
    }
    if (paid) {
      s.appendChild(cmpBox('ชำระแล้ว', '฿' + baht(paid.amount), 'ใบเสร็จเลขที่', paid.no));
      if (paid.auto) s.appendChild(el('p', '', 'ผู้ใช้น้ำโอนแล้ว ระบบตัดยอดอัตโนมัติ — ไม่ต้องรับเงินซ้ำ'));
      var c1 = sheetButton('primary', 'เสร็จสิ้น', closeSheet); s.appendChild(c1); return openSheet(c1);
    }
    if (!owe) {
      msg.textContent = r && !r.baseline ? 'ไม่มียอดค่าน้ำที่ต้องรับ' : 'ยังไม่ได้จดมิเตอร์รอบนี้ — จดมิเตอร์ก่อนจึงจะรับเงินได้';
      s.appendChild(msg);
      var c2 = sheetButton('primary', r && !r.baseline ? 'ตกลง' : 'ไปจดมิเตอร์', function () { closeSheet(); if (!(r && !r.baseline)) openReading(m); });
      s.appendChild(c2); return openSheet(c2);
    }
    s.appendChild(cmpBox('ยอดที่ต้องรับ', '฿' + baht(owe), 'ใช้น้ำ', int(r.usage || 0) + ' หน่วย'));
    if (q.amount != null && Math.abs(q.amount - owe) > 0.005) { msg.textContent = 'ยอดใน QR ฿' + baht(q.amount) + ' ไม่ตรงกับยอดในระบบ — ตรวจใบแจ้งค่าน้ำอีกครั้ง'; }
    s.appendChild(msg);
    var busy = false;
    function go(method, btn, label) {
      if (busy) return; busy = true; btn.disabled = true; btn.textContent = 'กำลังบันทึก…'; msg.textContent = '';
      Pay.issue(m, method).then(function (rc) { feedback(); repaintPay(); openPaidSheet(m, rc); })
        .catch(function (e) { busy = false; btn.disabled = false; btn.textContent = label; msg.textContent = e.message; repaintPay(); });
    }
    var cash = sheetButton('primary', 'ชำระแล้ว (รับเงินสด) ฿' + baht(owe), function () { go('cash', cash, 'ชำระแล้ว (รับเงินสด) ฿' + baht(owe)); });
    var tr = sheetButton('ghost', 'ผู้ใช้น้ำโอนแล้ว (ตรวจเงินเข้าแล้ว)', function () { go('transfer', tr, 'ผู้ใช้น้ำโอนแล้ว (ตรวจเงินเข้าแล้ว)'); });
    if (!navigator.onLine) { cash.disabled = tr.disabled = true; msg.textContent = 'ไม่มีสัญญาณเน็ต — รับเงินได้เมื่อมีสัญญาณ'; }
    s.appendChild(cash); s.appendChild(tr); s.appendChild(close()); openSheet(cash);
  }
  all('[data-scan]').forEach(function (b) { b.addEventListener('click', openScan); });
  $('scanClose').addEventListener('click', stopScan);

  // ---------- 3. บันทึกสำเร็จ ----------
  function paintLoc() {
    var g = lastSaved.geo, loc = $('dLoc'); loc.textContent = '';
    var ok = g.state === 'saved' || g.state === 'kept' || g.state === 'moved';
    loc.className = 'loc ' + (ok ? 'ok' : 'miss');
    loc.appendChild(icon(PIN, ok ? '#17763A' : '#9A4A00', 22));
    loc.appendChild(document.createTextNode(g.state === 'saved' ? 'บันทึกพิกัดมิเตอร์แล้ว (±' + g.acc + ' ม.)'
      : g.state === 'moved' ? 'บันทึกพิกัดใหม่แทนของเดิมแล้ว (±' + g.acc + ' ม.)'
      : g.state === 'kept' ? 'มีพิกัดมิเตอร์นี้อยู่แล้ว'
      : g.state === 'waiting' ? 'กำลังหาตำแหน่งเพื่อบันทึกพิกัด… ยืนที่มิเตอร์สักครู่'
      : 'ยังไม่ได้พิกัด จะบันทึกเองครั้งหน้าที่จด'));
  }
  function renderDone() {
    var r = lastSaved.rec, bad = lastSaved.issue, m = lastSaved.member;
    $('dCheck').classList.toggle('warn', !!bad);
    $('dTitle').classList.toggle('warn', !!bad);
    $('dTitle').textContent = bad ? 'แจ้งมิเตอร์เสียแล้ว' : r.baseline ? 'บันทึกเลขตั้งต้นแล้ว' : 'บันทึกแล้ว';
    $('dHouseNo').textContent = m.houseNo || m.memberCode;
    $('dReadingL').textContent = bad ? 'อาการ' : 'เลขมิเตอร์';
    $('dReading').textContent = bad ? reasonText(bad.reason) : int(r.reading);
    $('dUsageL').textContent = bad ? 'เลขมิเตอร์' : 'ใช้น้ำ';
    $('dUsage').textContent = bad ? 'ไม่ได้จด' : r.baseline ? 'เลขตั้งต้น' : int(r.usage) + ' หน่วย';
    $('dTotalL').textContent = bad ? 'ส่งถึง' : 'ค่าน้ำ';
    $('dTotal').textContent = bad ? 'ฝ่ายจัดเก็บ' : r.baseline ? 'ไม่คิดเงิน' : '฿' + baht(r.total);
    $('editBtn').textContent = bad ? 'จดเลขบ้านนี้แทน' : 'แก้ไขเลขบ้านนี้';
    paintPayBox($('dPay'), bad ? null : m);
    paintLoc();
    var nb = $('nextBtn'), nh = nextInVillage(m.memberCode); nb.textContent = '';
    if (nh) {
      nb.appendChild(document.createTextNode('ไปบ้านถัดไป ›'));
      nb.appendChild(el('small', '', (nh.houseNo || nh.memberCode) + ' · ' + (nh.fullName || '')));
      nb.onclick = function () { openReading(nh, 'replace'); };
    } else {
      nb.appendChild(document.createTextNode('ครบทุกบ้านในหมู่นี้แล้ว'));
      nb.appendChild(el('small', '', 'กลับหน้ารายชื่อ'));
      nb.onclick = function () { goBack(); };
    }
  }
  $('editBtn').addEventListener('click', function () { openReading(lastSaved.member, 'replace'); });

  // ---------- เริ่มต้น ----------
  var rerender = function () { if (!$('screenList').hidden) renderList(); else if (!$('screenVillage').hidden) renderVillages(); };
  if (window.TKTReadings) TKTReadings.onChange(rerender);
  if (window.TKTMeterGeo) TKTMeterGeo.onChange(function () { refreshNear(true); mapMarkers(); });

  function start() {
    if (!window.TKTReadings || !window.TKTBilling) {
      return stateScreen('เปิดแอปไม่สำเร็จ', 'โหลดไฟล์ของระบบไม่ครบ ลองเปิดใหม่อีกครั้งตอนมีสัญญาณ', sheetButton('primary', 'ลองอีกครั้ง', function () { location.reload(); }));
    }
    if (!loadRegister()) {
      return checkAuth().then(function () {
        if (auth.checked && !auth.user) {
          var a = el('a', 'btn primary', 'เข้าสู่ระบบ'); a.href = loginHref();
          return stateScreen('กรุณาเข้าสู่ระบบ', 'ใช้บัญชีเจ้าหน้าที่ฝ่ายจัดเก็บ', a);
        }
        stateScreen('ยังไม่มีรายชื่อผู้ใช้น้ำในเครื่อง', auth.offline ? 'เปิดแอปตอนมีสัญญาณอย่างน้อยหนึ่งครั้ง' : 'ติดต่อผู้ดูแลระบบ (ทะเบียนผู้ใช้น้ำบนเซิร์ฟเวอร์ว่าง)',
          sheetButton('primary', 'ลองอีกครั้ง', function () { location.reload(); }));
      });
    }
    buildVillages();
    try { history.replaceState({ s: 'screenVillage' }, ''); } catch (e) { /* ไม่เป็นไร */ }
    renderVillages();
    show('screenVillage');
    mapInit();
    var last = lsGet(VILLAGE_KEY);
    if (last && villages.some(function (v) { return v.key === last; })) openVillage(last, 'push');
    startGps();
    checkAuth().then(syncAll);
  }
  start();

  if (!window.TKTMeterNative && 'serviceWorker' in navigator && window.isSecureContext) {   // แอป APK มีไฟล์อยู่ในเครื่องแล้ว ไม่ต้องใช้ service worker
    navigator.serviceWorker.register('sw.js').then(function (r) { r.update().catch(function () {}); }).catch(function () { /* ใช้แบบเว็บปกติ */ });
  }
})();
