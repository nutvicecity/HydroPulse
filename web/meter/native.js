/**
 * แอปจดมิเตอร์ (APK) — ส่วนเฉพาะแอปมือถือ · ใช้เฉพาะตอน build ด้วย apps/meter-app (หน้าเว็บ /meter/ ไม่โหลดไฟล์นี้)
 *
 * ในแอป หน้าจอโหลดจาก https://localhost (ไฟล์อยู่ในเครื่อง เปิดได้แม้ไม่มีเน็ต) จึงต้อง:
 *   - ต่อ /api/... เข้ากับที่อยู่เซิร์ฟเวอร์จริง + แนบ Bearer token (เซิร์ฟเวอร์รับ Origin https://localhost แบบ Bearer เท่านั้น)
 *   - ล็อกอินครั้งเดียวด้วยบัญชีเจ้าหน้าที่ (POST /api/auth/login {client:"app"} — โหมดกลางส่งต่อให้ระบบล็อกอินกลาง)
 *   - โหลดทะเบียนผู้ใช้น้ำจาก GET /api/customers/export ตอนมีสัญญาณ (meter.js เก็บสำเนาไว้ใช้ตอนออฟไลน์)
 * เลขที่จด/พิกัด/แจ้งเสีย เก็บในเครื่องก่อนเสมอ แล้ว meter.js ซิงก์เองเมื่อมีสัญญาณ (ของเดิม ไม่ได้แก้)
 * ไม่มีสัญญาณตอนเปิดแอป = ใช้บัญชี + รายชื่อที่จำไว้ จดต่อได้ทันที
 */
(function () {
  'use strict';
  var SERVER_KEY = 'tkt.server.base.v1', TOKEN_KEY = 'tkt.meter.app.token.v1', USER_KEY = 'tkt.meter.app.user.v1', REG_KEY = 'tkt.meter.registry.v1';
  var DEFAULT_SERVER = window.TKT_METER_SERVER || '';   // ไม่มีค่าเริ่มต้น — ใส่ที่อยู่เซิร์ฟเวอร์ของหน่วยงานตอนเข้าสู่ระบบครั้งแรก (หรือตั้งใน apps/meter-app/app.json ก่อน build)
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* เต็ม */ } }
  var norm = function (u) { return String(u || '').trim().replace(/\/+$/, ''); };
  function base() { return norm(get(SERVER_KEY)) || DEFAULT_SERVER; }

  var token = get(TOKEN_KEY);
  var user = null; try { user = JSON.parse(get(USER_KEY) || 'null'); } catch (e) { user = null; }

  // readings.js / meter-geo.js อ่านที่อยู่ API จาก TKTConfig และชื่อผู้จดจาก TKTAuth
  var DEFAULT_UPDATE = '';   // ระบบเช็กอัปเดตแอป: ว่าง = ปิด (ตั้งค่า localStorage tkt.update.base.v1 ถ้ามีทะเบียนเวอร์ชัน)
  function updateBase() { return norm(get('tkt.update.base.v1')) || DEFAULT_UPDATE; }
  window.TKTConfig = { base: base, updateBase: updateBase, isNative: function () { return true; } };
  window.TKTAuth = { getUser: function () { return user; } };

  // fetch: "/api/..." → <เซิร์ฟเวอร์>/api/... + Bearer · ตั้งเวลา 25 วินาที (สัญญาณอ่อนจะได้ไม่ค้าง ข้อมูลรอส่งรอบหน้า)
  var orig = window.fetch.bind(window);
  window.fetch = function (input, init) {
    if (typeof input === 'string' && input.charAt(0) === '/') input = base() + input;
    var u = typeof input === 'string' ? input : (input && input.url) || '';
    if (u.indexOf(base() + '/') !== 0) return orig(input, init);
    init = Object.assign({}, init || {});
    var h = new Headers(init.headers || {});
    if (token && !h.has('Authorization')) h.set('Authorization', 'Bearer ' + token);
    init.headers = h;
    if (!init.signal && window.AbortController) {
      var c = new AbortController(), t = setTimeout(function () { c.abort(); }, 25000);
      init.signal = c.signal;
      return orig(input, init).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e; });
    }
    return orig(input, init);
  };

  // ---------- หน้าเข้าสู่ระบบ (ซ้อนบนแอป) ----------
  var css = document.createElement('style');
  css.textContent = '#tktLogin{position:fixed;inset:0;z-index:50;background:var(--bg,#F5F3EE);overflow:auto;padding:calc(env(safe-area-inset-top) + 28px) 20px 28px}'
    + '#tktLogin h1{font-size:30px;margin:6px 0 4px}#tktLogin p{font-size:19px;color:#555;margin:0 0 18px}'
    + '#tktLogin label{display:block;font-size:19px;font-weight:700;margin:14px 0 6px}'
    + '#tktLogin input{width:100%;box-sizing:border-box;font:inherit;font-size:22px;padding:14px 16px;border:3px solid #D8D2C6;border-radius:16px;background:#fff}'
    + '#tktLogin input:focus{outline:none;border-color:#0D5BB5}'
    + '#tktLogin .go{width:100%;margin-top:22px;min-height:64px;font:inherit;font-size:24px;font-weight:800;color:#fff;background:#0D5BB5;border:0;border-radius:18px}'
    + '#tktLogin .go:disabled{opacity:.6}#tktLogin .err{color:#B3261E;font-size:19px;font-weight:700;min-height:26px;margin-top:12px}'
    + '#tktLogin .srv{margin-top:26px;font-size:16px;color:#777;word-break:break-all}#tktLogin .srv button{font:inherit;color:#0D5BB5;background:none;border:0;text-decoration:underline;padding:6px}'
    + '.tkt-logout{display:block;margin:10px auto 0;font:inherit;font-size:16px;color:#777;background:none;border:0;text-decoration:underline;padding:8px}';
  document.head.appendChild(css);

  function showLogin(msg) {
    var box = document.getElementById('tktLogin');
    if (!box) { box = document.createElement('div'); box.id = 'tktLogin'; document.body.appendChild(box); }
    box.innerHTML = '<h1>จดมิเตอร์</h1><p>เข้าสู่ระบบครั้งแรกด้วยบัญชีเจ้าหน้าที่ (ทำครั้งเดียว ต่อไปใช้ได้แม้ไม่มีเน็ต)</p>'
      + '<form autocomplete="on"><label for="tkU">ชื่อผู้ใช้</label><input id="tkU" name="username" autocapitalize="off" autocorrect="off" spellcheck="false" required>'
      + '<label for="tkP">รหัสผ่าน</label><input id="tkP" name="password" type="password" required>'
      + '<div class="err" id="tkE"></div><button class="go" type="submit">เข้าสู่ระบบ</button></form>'
      + '<div class="srv">เซิร์ฟเวอร์: <span id="tkS"></span> <button type="button" id="tkC">เปลี่ยน</button></div>';
    document.getElementById('tkS').textContent = base() || 'ยังไม่ได้ตั้ง';
    document.getElementById('tkE').textContent = msg || '';
    if (user && user.username) document.getElementById('tkU').value = user.username;
    document.getElementById('tkC').onclick = function () {
      var v = window.prompt('ที่อยู่เซิร์ฟเวอร์ระบบประปา\n' + (DEFAULT_SERVER ? '(เว้นว่าง = ' + DEFAULT_SERVER + ')' : '(เช่น https://water.example.go.th)'), base());
      if (v === null) return;
      set(SERVER_KEY, norm(v) || null);
      document.getElementById('tkS').textContent = base() || 'ยังไม่ได้ตั้ง';
    };
    box.querySelector('form').onsubmit = function (e) {
      e.preventDefault();
      var btn = box.querySelector('.go'), err = document.getElementById('tkE');
      if (!base()) { err.textContent = 'ตั้งที่อยู่เซิร์ฟเวอร์ของหน่วยงานก่อน (กด "เปลี่ยน" ด้านล่าง)'; return; }
      btn.disabled = true; err.textContent = 'กำลังเข้าสู่ระบบ…';
      orig(base() + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: document.getElementById('tkU').value.trim(), password: document.getElementById('tkP').value, client: 'app' }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); })
        .then(function (x) {
          if (x.s !== 200 || !x.j.ok || !x.j.token) throw new Error(x.j.error || (x.s === 401 ? 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' : 'เข้าสู่ระบบไม่สำเร็จ (' + x.s + ')'));
          var u = x.j.user || {};
          if (['admin', 'collector', 'staff'].indexOf(u.role) < 0) throw new Error('บัญชีนี้ไม่มีสิทธิ์จดมิเตอร์ (ใช้บัญชีเจ้าหน้าที่)');
          if (user && user.username && user.username !== u.username) set(REG_KEY, null);   // คนละบัญชี: ไม่ใช้รายชื่อของคนก่อน
          set(TOKEN_KEY, x.j.token); set(USER_KEY, JSON.stringify({ username: u.username, displayName: u.displayName, role: u.role }));
          location.reload();
        })
        .catch(function (e2) {
          btn.disabled = false;
          err.textContent = e2 && e2.name === 'TypeError' ? 'ติดต่อเซิร์ฟเวอร์ไม่ได้ — ต้องมีสัญญาณตอนเข้าสู่ระบบครั้งแรก' : (e2.message || 'เข้าสู่ระบบไม่สำเร็จ');
        });
    };
  }

  function logout() {
    var n = (window.TKTReadings ? TKTReadings.pendingCount() : 0) + (window.TKTMeterGeo ? TKTMeterGeo.pendingCount() : 0);
    if (!window.confirm(n ? 'ยังมี ' + n + ' รายการที่ยังไม่ได้ส่งเข้าระบบ (จะยังเก็บไว้ในเครื่อง ส่งเองหลังเข้าสู่ระบบใหม่)\n\nออกจากระบบหรือไม่?' : 'ออกจากระบบหรือไม่?')) return;
    var t = token;
    set(TOKEN_KEY, null); set(REG_KEY, null);   // รายชื่อผู้ใช้น้ำเป็นข้อมูลส่วนบุคคล ไม่เก็บค้างหลังออกจากระบบ
    token = null;
    var done = function () { location.reload(); };
    if (t) orig(base() + '/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + t } }).then(done, done); else done();
  }

  window.TKTMeterNative = { loginHref: '#tkt-login', showLogin: showLogin, logout: logout, base: base };
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href="#tkt-login"]');
    if (a) { e.preventDefault(); showLogin('เข้าสู่ระบบใหม่ แล้วรายการที่รอส่งจะส่งเอง'); }
  }, true);

  // ปุ่มย้อนกลับของ Android = ย้อนหน้าจอในแอป (meter.js: TKTMeterBack) · ออกจากแอปเฉพาะตอนกดที่หน้าแรก
  (function () {
    var App = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App;
    if (!App || !App.addListener) return;
    App.addListener('backButton', function () {
      var login = document.getElementById('tktLogin');
      if (login) { App.exitApp(); return; }
      if (window.TKTMeterBack && window.TKTMeterBack()) return;
      App.exitApp();
    });
  })();

  // ---------- เริ่มแอป ----------
  function loadMeter() { var s = document.createElement('script'); s.src = 'meter.js'; document.body.appendChild(s); }
  function boot() {
    if (!token) return showLogin();
    if (!navigator.onLine) return loadMeter();
    fetch('/api/customers/export', { cache: 'no-store' }).then(function (r) {
      if (r.status === 401) {   // token หมดอายุ: ยังเปิดแอปจดต่อได้ด้วยรายชื่อในเครื่อง meter.js จะขึ้นแถบให้เข้าสู่ระบบใหม่
        return loadMeter();
      }
      if (!r.ok) return loadMeter();
      return r.json().then(function (j) {
        if (j && Array.isArray(j.items) && j.items.length) window.TKTCustomers = { items: j.items, importedAt: j.importedAt };
        loadMeter();
      });
    }).catch(loadMeter);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
