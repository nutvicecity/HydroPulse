/**
 * TKT Water Smart System - Main Application Logic
 * เทศบาลตำบลท่าคันโท จ.กาฬสินธุ์
 */

// แอปที่ build แล้ว (dist/) โหลดไฟล์นี้หลังล็อกอินเสร็จ (js/auth.js) ซึ่ง DOMContentLoaded ผ่านไปแล้ว จึงเรียกเองถ้าหน้าโหลดเสร็จแล้ว
const tktStartApp = () => {
  // --------------------------------------------------------------------------
  // โหมดการทำงาน
  //   full  = ต้นแบบเว็บ (web/index.html) เปิดได้ทุก view รวม Admin Dashboard
  //   user  = แอปผู้ใช้น้ำ    (build ด้วย tools/build-app.mjs user)
  //   staff = แอปเจ้าหน้าที่  (build ด้วย tools/build-app.mjs staff)
  // ตรวจจาก ?app=user|staff ก่อน (ใช้ทดสอบในเบราว์เซอร์) แล้วจึงดู meta ที่สคริปต์ build ใส่ให้
  // --------------------------------------------------------------------------
  const APP_MODE = (() => {
    const q = new URLSearchParams(location.search).get("app");
    if (q === "user" || q === "staff" || q === "full") return q;
    const meta = document.querySelector('meta[name="tkt-app-mode"]');
    const m = meta ? String(meta.getAttribute("content") || "").trim() : "";
    return m === "user" || m === "staff" ? m : "full";
  })();
  const IS_USER = APP_MODE === "user";
  const IS_STAFF = APP_MODE === "staff";
  const IS_FULL = !IS_USER && !IS_STAFF; // ต้นแบบเว็บ = ทุก view + Dashboard
  document.body.classList.add(`app-mode-${APP_MODE}`);

  // --------------------------------------------------------------------------
  // ทะเบียนผู้ใช้น้ำจริง (web/js/customers.js — นำเข้าจาก export ของ PrapaGo)
  //   ยังไม่มีระบบล็อกอิน: เลือกผู้ใช้น้ำด้วยเลขสมาชิก (จำไว้ใน localStorage / ?member=)
  //   ต้องประกาศก่อนเรียก init ด้านล่าง (const ไม่ถูก hoist)
  // --------------------------------------------------------------------------
  const CUSTOMERS = (window.TKTCustomers && Array.isArray(window.TKTCustomers.items))
    ? window.TKTCustomers
    : { items: [], total: 0 };
  // รายที่ยกเลิกแล้วไม่ขึ้นในแอปเจ้าหน้าที่/แผนที่ (ประวัติและยอดค้างยังดูได้ที่ระบบจัดเก็บ)
  if (CUSTOMERS.items.some(c => c.cancelled)) {
    CUSTOMERS.items = CUSTOMERS.items.filter(c => !c.cancelled);
    CUSTOMERS.total = CUSTOMERS.items.length;
  }
  const customerByCode = new Map(CUSTOMERS.items.map(c => [c.memberCode, c]));
  const MEMBER_KEY = "tktMemberCode";
  const STAFF_LIST_LIMIT = 30; // จำนวนรายชื่อที่แสดงต่อครั้งในแอปเจ้าหน้าที่

  // Global App State
  const state = {
    activeView: IS_STAFF ? "staff" : IS_USER ? "citizen" : "admin", // หน้าหลักเว็บ = admin (แดชบอร์ด) · citizen/staff ใช้ใน ?app= และ APK
    currentHousehold: TKTData.households[0], // นายสมชาย ใจดี (H-46190-001) — ข้อมูลตัวอย่างสำหรับยอดบิล/กราฟ
    currentMember: null, // ผู้ใช้น้ำจริงจากทะเบียน PrapaGo (ตั้งค่าใน initCitizenView)
    selectedStaffMember: null, // ผู้ใช้น้ำที่เจ้าหน้าที่เลือกเพื่อจดมิเตอร์
    staffRole: "meter_reader", // meter_reader, technician, finance, admin
    gisMap: null,
    gisLayers: null,
    staffPage: "home",
    usageChart: null,
    tariffChart: null,
    isCameraScanning: false
  };

  // ซ่อนส่วนที่ผูกกับฟีเจอร์ที่ปิดอยู่ (TKTData.features)
  const alertsOn = TKTData.features.sampleAlerts;
  // ประกาศไว้ก่อนเรียก init*() ด้านล่าง (const ใช้ก่อนบรรทัดประกาศไม่ได้)
  const searchText = new WeakMap();   // แคชข้อความค้นหาต่อผู้ใช้น้ำ
  const syncUi = { busy: false, failed: false, lastOk: null };   // สถานะแถบซิงก์
  // GPS ที่ใช้ร่วมกัน 2 ฟีเจอร์: on = สวิตช์ "บันทึกพิกัดมิเตอร์" · nearby = ปุ่ม "เปิด GPS" (รายชื่อใกล้ฉัน) — ผู้ใช้เปิด/ปิดเองทั้งคู่ ระบบไม่ปิดให้
  const geo = { on: false, nearby: false, watchId: null, fix: null, err: "", denied: false, lastRender: null };
  const NEAR_LIMIT = () => Number(window.TKT_NEAR_LIMIT) || 20;   // จำนวนรายชื่อใกล้ฉันที่แสดงก่อน
  const MAP_VIS_KEY = "tkt.map.vis.v1";                           // เปิด/ปิดชั้นข้อมูลบนแผนที่แดชบอร์ด { hiddenTypes:[...], meters:true }
  const mapVis = (() => { try { const v = JSON.parse(localStorage.getItem(MAP_VIS_KEY)); return { hiddenTypes: Array.isArray(v && v.hiddenTypes) ? v.hiddenTypes : [], meters: !(v && v.meters === false) }; } catch (e) { return { hiddenTypes: [], meters: true }; } })();
  const saveMapVis = () => { try { localStorage.setItem(MAP_VIS_KEY, JSON.stringify(mapVis)); } catch (e) { /* โหมดส่วนตัว */ } };
  document.querySelectorAll("[data-feature]").forEach(el => {
    el.hidden = !TKTData.features[el.getAttribute("data-feature")];
  });

  // ?app=user|staff บนเว็บต้นแบบที่ยังไม่ build: ต้องแสดงเฉพาะ view ของแอปนั้นเอง (แอปที่ build แล้วมี view เดียวและ active อยู่แล้ว)
  // เดิมไม่ได้สลับ จึงเห็นหน้าแอปประชาชนทั้งที่เปิดเป็นแอปเจ้าหน้าที่
  if (!IS_FULL) {
    document.querySelectorAll(".app-view-section").forEach(sec => sec.classList.toggle("active", sec.id === `view-${IS_STAFF ? "staff" : "citizen"}`));
  }

  // Initialize UI & Event Listeners
  // ในโหมดแอป (user/staff) เปิดเฉพาะของแอปนั้น — ไม่มี Dashboard/LINE OA ให้ init
  if (IS_FULL) { initViewSwitcher(); }
  if (IS_FULL || IS_USER) initCitizenView();
  if (IS_FULL || IS_STAFF) initStaffView();
  if (IS_FULL) {
    initAdminDashboard();
    switchView("admin");   // หน้าหลัก = แดชบอร์ด (วาดแผนที่ GIS)
  }

  // --------------------------------------------------------------------------
  // 1. View Switcher (Top Nav)
  // --------------------------------------------------------------------------
  function initViewSwitcher() {
    const btns = document.querySelectorAll(".view-btn[data-view]");
    btns.forEach(btn => {
      btn.addEventListener("click", () => {
        const viewTarget = btn.getAttribute("data-view");
        switchView(viewTarget);
      });
    });
  }

  function switchView(viewName) {
    state.activeView = viewName;
    
    // Update top nav active state
    document.querySelectorAll(".view-btn[data-view]").forEach(btn => {
      btn.classList.toggle("active", btn.getAttribute("data-view") === viewName);
    });

    // Update section visibility
    document.querySelectorAll(".app-view-section").forEach(sec => {
      sec.classList.toggle("active", sec.id === `view-${viewName}`);
    });

    // เปิด GPS เฉพาะตอนอยู่หน้าสำรวจท่อ
    if (viewName === "staff" && state.staffPage === "survey") TKTPipeSurvey.show();
    else TKTPipeSurvey.hide();

    // Lazy load or resize GIS map if switching to Admin
    if (viewName === "admin") {
      setTimeout(() => {
        if (!state.gisMap) {
          renderGISMap();
        } else {
          state.gisMap.invalidateSize();
        }
      }, 200);
    }
  }

  function showStaffPage(page) {
    state.staffPage = page;
    document.querySelectorAll("#staffContent [data-staff-page]").forEach(el => {
      el.hidden = el.getAttribute("data-staff-page") !== page;
    });
    document.getElementById("staffContent").scrollTop = 0;
    if (page === "survey" && state.activeView === "staff") TKTPipeSurvey.show();
    else TKTPipeSurvey.hide();
  }

  // --------------------------------------------------------------------------
  // 2. Citizen App Logic
  // --------------------------------------------------------------------------

  function formatMemberAddress(m) {
    if (!m) return "";
    const parts = [];
    if (m.houseNo) parts.push(m.houseNo);
    if (m.villageNo) parts.push(TKTVillages.label(TKTVillages.keyOf(m)));   // ม.1 ซ้ำกันสองตำบล: ใส่ตำบลคู่กับหมู่เสมอ
    const text = parts.join(" ");
    // เส้นทางที่แค่ซ้ำชื่อหมู่บ้าน ("หมู่ 5", "1 ท่าคันโท", "หมู่ 1 นาตาล") ไม่ใส่ซ้ำ
    const route = m.route && !/^(หมู่\s*)?\d+\s*(ท่าคันโท|นาตาล)?$/.test(String(m.route).trim()) ? m.route : "";
    return route ? `${text} ${route}`.trim() : (text || m.route || "-");
  }

  // ข้อความค้นหา: เลขไทย→เลขอารบิก, ตัวพิมพ์เล็ก, "ม 1"/"หมู่1"/"หมู่ที่ 1" → "ม.1", ช่องว่างซ้ำ → หนึ่งช่อง
  function normalizeSearch(t) {
    return String(t == null ? "" : t)
      .replace(/[๐-๙]/g, d => String(d.charCodeAt(0) - 0x0e50))
      .toLowerCase()
      .replace(/(?:หมู่ที่|หมู่|ม\.?)\s*(\d+)/g, "ม.$1")
      .replace(/\s+/g, " ")
      .trim();
  }
  function searchTextOf(c) {
    let t = searchText.get(c);
    if (t === undefined) {
      t = normalizeSearch([c.memberCode, c.fullName, c.meterNo, c.houseNo, c.villageNo ? "ม." + c.villageNo : "", c.tambon, c.villageKey, c.route, c.userType, c.tariffName].filter(Boolean).join(" "));
      searchText.set(c, t);
    }
    return t;
  }

  /** ค้นหา: ชื่อ / เลขสมาชิก / เลขมาตร / บ้านเลขที่ / หมู่ / ชื่อซอย-สาย / ประเภท — พิมพ์หลายคำได้ (ต้องตรงทุกคำ) เช่น "20/1 ม.1" */
  function searchMembers(keyword, limit = 30) {
    const q = normalizeSearch(keyword);
    if (!q) return { list: CUSTOMERS.items.slice(0, limit), total: CUSTOMERS.items.length };
    const words = q.split(" ");
    const list = [];
    for (const c of CUSTOMERS.items) {
      const t = searchTextOf(c);
      // "ม.1" ต้องตรงเลขหมู่ทั้งตัว (ไม่ไปจับ ม.12) · คำอื่นเทียบแบบมีอยู่ในข้อความ
      if (words.every(w => { const m = /^ม\.(\d+)$/.exec(w); return m ? new RegExp("ม\\." + m[1] + "(?!\\d)").test(t) : t.includes(w); })) {
        list.push(c);
        if (list.length >= limit) break;
      }
    }
    return { list, total: list.length, keyword: q };
  }

  function memberFromUrlOrDefault() {
    const q = new URLSearchParams(location.search).get("member");
    const saved = q || localStorage.getItem(MEMBER_KEY) || "";
    if (saved && customerByCode.has(saved.trim().toUpperCase())) {
      return customerByCode.get(saved.trim().toUpperCase());
    }
    return CUSTOMERS.items[0] || null;
  }
  function initCitizenView() {
    state.currentMember = memberFromUrlOrDefault();
    renderCitizenRegistry();
    initCitizenRegistrySearch();
    renderCitizenDashboard();
    initPaymentModal();
    initLeakReportForm();
    initCitizenNav();
  }

  // การ์ดทะเบียนผู้ใช้น้ำจริง (เลขสมาชิก/หมู่/เส้นทาง/ขนาดมิเตอร์/ค่าธรรมเนียม)
  function renderCitizenRegistry() {
    const grid = document.getElementById("citRegistryGrid");
    const msg = document.getElementById("citMemberSearchMsg");
    if (!grid) return;

    const m = state.currentMember;
    if (!m) {
      grid.innerHTML = `<div style="grid-column:1/-1"><dt>สถานะ</dt><dd>ยังไม่มีข้อมูลทะเบียนผู้ใช้น้ำ</dd></div>`;
      if (msg) msg.textContent = "ไม่พบไฟล์ web/js/customers.js — รัน tools/import-customers.mjs เพื่อนำเข้าข้อมูล";
      return;
    }

    const rows = [
      ["เลขสมาชิก", m.memberCode],
      ["บ้านเลขที่ / หมู่", formatMemberAddress(m)],
      ["เลขมาตร", m.meterNo || "-"],
      ["ขนาดมิเตอร์", m.meterSize ? `${m.meterSize} นิ้ว` : "-"],
      ["ประเภทผู้ใช้น้ำ", m.userType],
      ["สูตรคำนวณค่าน้ำ", m.tariffName],
      ["ค่าบริการรายเดือน", `${(m.serviceFee || 0).toFixed(2)} บาท`],
      ["ค่ารักษามาตรน้ำ", `${(m.meterFee || 0).toFixed(2)} บาท`],
      ["สถานะ", m.status]
    ];
    grid.innerHTML = rows
      .map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`)
      .join("");

    if (msg) {
      msg.classList.remove("is-error");
      msg.textContent = window.TKTOwnRecord
        ? "ข้อมูลของคุณจากทะเบียนเทศบาล — ยอดบิล/กราฟในหน้านี้ยังเป็นข้อมูลตัวอย่าง (รอบบิลจริงมาจากการจดมิเตอร์)"
        : `ทะเบียนจากเทศบาล ${CUSTOMERS.total.toLocaleString("th-TH")} ราย — ยอดบิล/กราฟในหน้านี้ยังเป็นข้อมูลตัวอย่าง (รอบบิลจริงมาจากการจดมิเตอร์)`;
    }
  }

  function selectCitizenMember(member) {
    if (!member) return;
    state.currentMember = member;
    localStorage.setItem(MEMBER_KEY, member.memberCode);
    renderCitizenRegistry();
    renderCitizenDashboard();
  }

  function initCitizenRegistrySearch() {
    const input = document.getElementById("citMemberSearchInput");
    const btn = document.getElementById("btnCitMemberSearch");
    const msg = document.getElementById("citMemberSearchMsg");
    if (!input || !btn) return;

    const doSearch = () => {
      const keyword = input.value.trim();
      if (!keyword) {
        if (msg) { msg.classList.add("is-error"); msg.textContent = "กรอกเลขสมาชิกก่อนค้นหา"; }
        return;
      }
      const code = keyword.toUpperCase();
      const exact = customerByCode.get(code);
      if (exact) { selectCitizenMember(exact); return; }

      const found = searchMembers(keyword, 1).list[0];
      if (found) { selectCitizenMember(found); return; }

      if (msg) {
        msg.classList.add("is-error");
        msg.textContent = `ไม่พบเลขสมาชิก "${keyword}" ในทะเบียน (${CUSTOMERS.total.toLocaleString("th-TH")} ราย)`;
      }
    };

    btn.addEventListener("click", doSearch);
    input.addEventListener("keydown", e => { if (e.key === "Enter") doSearch(); });
  }

  // แถบเมนูล่างของแอปผู้ใช้น้ำ — เลื่อนไปยังส่วนที่เลือก (ในแอปมีหน้าเดียวแบบเลื่อนยาว)
  function initCitizenNav() {
    const nav = document.getElementById("citizenNav");
    const content = document.getElementById("citizenContent");
    if (!nav || !content) return;

    const targets = {
      home: null, // กลับไปบนสุด
      usage: "citizenUsageSection",
      report: "leakReportSection",
      profile: "citizenProfileSection"
    };

    const cBtns = [...nav.querySelectorAll("[data-citizen-tab]")];
    const activateCitizenTab = i => {
      const btn = cBtns[Number(i)];
      cBtns.forEach(b => b.classList.toggle("active", b === btn));
      const tab = btn.getAttribute("data-citizen-tab");
      const el = tab === "home" ? null : document.getElementById(targets[tab]);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      else content.scrollTo({ top: 0, behavior: "smooth" });
    };
    TKTBack.registerTabs("citizen", 0, activateCitizenTab);
    cBtns.forEach((btn, idx) => {
      btn.addEventListener("click", () => { TKTBack.tab("citizen", idx); activateCitizenTab(idx); });
    });
  }

  function renderCitizenDashboard() {
    const hh = state.currentHousehold;
    const mm = state.currentMember;

    // Update user info — ถ้ามีทะเบียนจริง (PrapaGo) ใช้ชื่อ/ที่อยู่/เลขมาตรจริง
    // ส่วนยอดบิล/กราฟ/คะแนน ยังเป็นข้อมูลตัวอย่างจนกว่าจะต่อระบบจดมิเตอร์
    document.getElementById("citUserName").textContent = mm ? mm.fullName : hh.ownerName;
    document.getElementById("citUserAddress").textContent = mm ? formatMemberAddress(mm) : hh.address;
    document.getElementById("citMeterNo").textContent = `มิเตอร์: ${mm ? (mm.meterNo || "-") : hh.meterNo}`;
    document.getElementById("citBillAmount").textContent = `฿${hh.billAmount.toFixed(2)}`;
    document.getElementById("citCurrentUsage").textContent = `${hh.currentUsage} ลบ.ม.`;
    document.getElementById("citForecastAmount").textContent = `฿${hh.forecastAmount.toFixed(2)}`;
    document.getElementById("citSavingScore").textContent = hh.savingScore;
    document.getElementById("citWaterRank").textContent = hh.waterRank;

    // Check Anomaly Alert
    const anomalyBanner = document.getElementById("citAnomalyBanner");
    if (alertsOn && hh.isAnomaly) {
      anomalyBanner.style.display = "flex";
      document.getElementById("citAnomalyText").textContent = hh.anomalyReason;
    } else {
      anomalyBanner.style.display = "none";
    }

    // Render Usage Chart (Chart.js)
    renderCitizenChart(hh.history);
  }

  function renderCitizenChart(historyData) {
    const ctx = document.getElementById("citizenUsageChart").getContext("2d");
    if (state.usageChart) state.usageChart.destroy();

    const labels = ["ส.ค.68","ก.ย.","ต.ค.","พ.ย.","ธ.ค.","ม.ค.69","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.69"];
    
    state.usageChart = new Chart(ctx, {
      type: "bar",
      data: {
        labels: labels,
        datasets: [{
          label: "ปริมาณใช้น้ำ (ลบ.ม.)",
          data: historyData,
          backgroundColor: historyData.map((val, i) => i === 11 && val > 30 ? "#ef4444" : (i === 11 ? "#f26b1d" : "#9aa0a7")),
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false }
        },
        scales: {
          y: { beginAtZero: true, grid: { color: "#f1f5f9" } },
          x: { grid: { display: false } }
        }
      }
    });
  }

  // ชำระค่าน้ำด้วย Thai QR + ตั้งค่าบัญชีรับเงิน/ตรวจรับชำระของ Admin อยู่ใน js/payment.js
  function initPaymentModal() {
    TKTPayment.init({ household: () => state.currentHousehold });
  }

  function initLeakReportForm() {
    const btnSubmit = document.getElementById("btnSubmitLeakReport");
    if (btnSubmit) {
      btnSubmit.addEventListener("click", () => {
        const desc = document.getElementById("leakDescInput").value;
        const loc = document.getElementById("leakLocInput").value;
        
        if (!desc || !loc) {
          alert("กรุณากรอกรายละเอียดและสถานที่เกิดเหตุ");
          return;
        }

        const newReport = {
          id: `LR-2026-0${TKTData.leakReports.length + 40}`,
          reporterName: state.currentHousehold.ownerName,
          reporterPhone: state.currentHousehold.phone,
          locationName: loc,
          lat: 16.8930,
          lng: 103.2380,
          zoneId: 1,
          severity: "high",
          severityTitle: "แจ้งท่อแตกฉุกเฉิน (ประชาชนปักหมุด)",
          description: desc,
          photoUrl: "leak_user_upload.jpg",
          status: "pending",
          assignedStaffId: null,
          assignedStaffName: "- รอรับเรื่อง -",
          createdAt: new Date().toISOString().slice(0, 16).replace("T", " "),
          estimatedLossM3: 20
        };

        TKTData.leakReports.unshift(newReport);
        alert("🎉 ขอบคุณที่ร่วมเป็นหูเป็นตา! ส่งรายงานท่อแตกสำเร็จ คุณได้รับ +50 คะแนนประหยัดน้ำ");
        document.getElementById("leakDescInput").value = "";
        document.getElementById("leakLocInput").value = "";
        
        // Refresh admin if loaded
        if (state.gisMap) renderLeakLayer();
      });
    }
  }

  // --------------------------------------------------------------------------
  // 3. Staff Mobile App Logic (AI OCR & Offline Sync)
  // --------------------------------------------------------------------------
  function initStaffView() {
    TKTPipeSurvey.init();
    // ปุ่มย้อนกลับ (Android) = กลับแท็บก่อนหน้า (TKTBack) — ใช้ลำดับของปุ่มเป็นชื่อแท็บ เพราะหลายปุ่มชี้หน้าเดียวกัน
    const staffBtns = [...document.querySelectorAll("#staffNav [data-staff-tab]")];
    const activateStaffTab = i => {
      staffBtns.forEach((b, k) => b.classList.toggle("active", k === Number(i)));
      showStaffPage(staffBtns[Number(i)].getAttribute("data-staff-tab"));
    };
    TKTBack.registerTabs("staff", 0, activateStaffTab);
    staffBtns.forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        TKTBack.tab("staff", idx);
        activateStaffTab(idx);
        // ปุ่มที่ระบุเป้าหมายไว้ (เช่น "จดมิเตอร์") ให้เลื่อนไปยังส่วนนั้นในหน้าเดียวกัน
        const scrollTarget = btn.getAttribute("data-staff-scroll");
        const target = scrollTarget ? document.getElementById(scrollTarget) : null;
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    initStaffMembers();
    initOCRScanner();
    initMeterGeo();
    initOfflineSyncEngine();
    initSignatureCanvas();
    initStaffAccount();
  }

  // หัวการ์ด = ผู้ใช้ที่ล็อกอินจริง (เดิมเป็นชื่อสมมติ) + ปุ่มบัญชีสำหรับเว็บแอป: เปิดระบบจัดเก็บ / ติดตั้งแอป / ออกจากระบบ
  // (แอป Android มีปุ่มบัญชีของตัวเองอยู่แล้ว จึงไม่แสดงปุ่มนี้)
  function initStaffAccount() {
    const who = document.getElementById("staffWho"), role = document.getElementById("staffRoleText"), btn = document.getElementById("staffAccountBtn");
    const native = !!(window.TKTPwa && TKTPwa.native);
    const fill = u => {
      if (!u) return;
      if (who) who.textContent = "👨‍🔧 " + (u.displayName || u.username);
      if (role) role.textContent = (u.roleLabel || "เจ้าหน้าที่") + " · กองการประปา เทศบาลตำบลท่าคันโท";
    };
    if (window.TKTAuth) TKTAuth.ready(fill);
    if (!btn || native || !window.TKTAuth) return;
    btn.hidden = false;
    btn.addEventListener("click", () => {
      const u = TKTAuth.getUser() || {};
      const pwa = window.TKTPwa;
      const canCollect = !Array.isArray(u.systems) || u.role === "admin" || u.systems.includes("tkt-collect");
      const dlg = document.createElement("div");
      dlg.className = "staff-acct-ov";
      dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-modal", "true");
      dlg.innerHTML = `<div class="staff-acct-box">
        <h3>${escH(u.displayName || u.username || "")}</h3>
        <p class="staff-acct-sub">${escH(u.username || "")} · ${escH(u.roleLabel || "")}</p>
        ${pwa && !pwa.isStandalone() ? `<div class="staff-acct-tip">
          <b><i class="fas fa-mobile-screen-button"></i> ติดตั้งเป็นแอป</b>
          <span>${pwa.canInstall() ? "เปิดจากหน้าจอหลักได้เหมือนแอปทั่วไป และใช้งานต่อได้แม้ไม่มีสัญญาณ" : pwa.isIos() ? "แตะปุ่มแชร์ของ Safari แล้วเลือก \"เพิ่มลงในหน้าจอโฮม\"" : "เมนูเบราว์เซอร์ (⋮) → \"ติดตั้งแอป\" หรือ \"เพิ่มลงในหน้าจอหลัก\""}</span>
          ${pwa.canInstall() ? `<button type="button" class="staff-acct-act pri" data-act="install">ติดตั้งแอปนี้</button>` : ""}
        </div>` : pwa && pwa.isStandalone() ? `<p class="staff-acct-sub"><i class="fas fa-circle-check"></i> ติดตั้งแล้ว — ใช้งานต่อได้แม้ไม่มีสัญญาณ (ทะเบียนผู้ใช้น้ำเก็บในเครื่องนี้ ล้างเมื่อออกจากระบบ)</p>` : ""}
        ${canCollect ? `<a class="staff-acct-act" href="${window.tktUrl("/collect.html")}"><i class="fas fa-cash-register"></i> เปิดระบบจัดเก็บค่าน้ำ</a>` : ""}
        <button type="button" class="staff-acct-act danger" data-act="logout"><i class="fas fa-right-from-bracket"></i> ออกจากระบบ</button>
        <button type="button" class="staff-acct-act" data-act="close">ปิด</button>
      </div>`;
      const close = () => { document.removeEventListener("keydown", onKey, true); dlg.remove(); };
      const onKey = e => { if (e.key === "Escape") close(); };
      document.addEventListener("keydown", onKey, true);
      dlg.addEventListener("click", async e => {
        if (e.target === dlg) return close();
        const act = e.target.closest("[data-act]");
        if (!act) return;
        if (act.dataset.act === "close") close();
        else if (act.dataset.act === "install") { await pwa.install(); close(); }
        else if (act.dataset.act === "logout") {
          const pending = (window.TKTReadings ? TKTReadings.pendingCount() : 0) + (window.TKTMeterGeo ? TKTMeterGeo.pendingCount() : 0);
          if (pending && !window.confirm(`ยังมี ${pending} รายการที่ยังไม่ได้ซิงก์ขึ้นเซิร์ฟเวอร์ — ออกจากระบบตอนนี้รายการเหล่านี้จะค้างในเครื่องจนกว่าจะล็อกอินแล้วซิงก์\n\nออกจากระบบต่อไหม?`)) return;
          close();
          TKTAuth.logout();
        }
      });
      document.body.appendChild(dlg);
      dlg.querySelector(".staff-acct-act")?.focus();
    });
  }

  // --------------------------------------------------------------------------
  // รายชื่อผู้ใช้น้ำจริงในแอปเจ้าหน้าที่ — ค้นหา/เลือกเป้าหมายก่อนจดมิเตอร์
  // --------------------------------------------------------------------------

  function initStaffMembers() {
    const list = document.getElementById("staffMemberList");
    const input = document.getElementById("staffMemberSearch");
    if (!list || !input) return;

    renderStaffMemberList("");

    input.addEventListener("input", () => renderStaffMemberList(input.value));

    const btnClear = document.getElementById("staffMemberClear");
    if (btnClear) {
      btnClear.addEventListener("click", () => {
        input.value = "";
        renderStaffMemberList("");
        input.focus();
      });
    }

    const countEl = document.getElementById("staffMemberCount");
    if (countEl) countEl.textContent = `${CUSTOMERS.total.toLocaleString("th-TH")} ราย`;
  }

  function renderStaffMemberList(keyword) {
    const list = document.getElementById("staffMemberList");
    const hint = document.getElementById("staffMemberHint");
    if (!list) return;

    const kw = String(keyword || "").trim();
    const nearOn = !kw && geo.nearby;                                   // ช่องค้นหาว่าง + เปิด GPS = โชว์ใกล้ฉันก่อน
    const near = nearOn ? nearbyMembers(NEAR_LIMIT()) : null;          // null = ยังไม่ได้ตำแหน่ง
    const nearSet = new Set((near || []).map(x => x.m.memberCode));
    const result = searchMembers(keyword, STAFF_LIST_LIMIT + nearSet.size);
    const rest = result.list.filter(m => !nearSet.has(m.memberCode)).slice(0, STAFF_LIST_LIMIT);
    geo.lastRender = geo.fix ? { lat: geo.fix.lat, lng: geo.fix.lng, t: Date.now() } : null;

    const active = code => (state.selectedStaffMember && state.selectedStaffMember.memberCode === code ? " is-active" : "");
    const row = (m, d) => `
      <li class="member-item${d != null ? " is-near" : ""}${active(m.memberCode)}" data-member="${m.memberCode}">
        <div class="mi-main">
          <div class="mi-name">${m.fullName}</div>
          <div class="mi-sub">${formatMemberAddress(m)} · มาตร ${m.meterNo || "-"}</div>
        </div>
        ${d != null ? `<span class="mi-dist" title="ระยะห่างจากตำแหน่งของคุณ">${fmtDist(d)}</span>` : ""}
        <span class="mi-code">${m.memberCode}</span>
      </li>`;

    let html = "";
    if (nearOn) {
      html += near === null
        ? `<li class="mi-sep">กำลังหาตำแหน่ง GPS…</li>`
        : near.length
          ? `<li class="mi-sep"><i class="fas fa-location-crosshairs"></i> ใกล้ฉันที่สุด ${near.length} รายชื่อ (ค้นหาด้วย GPS · เรียงจากใกล้ไปไกล)</li>` + near.map(x => row(x.m, x.d)).join("")
          : `<li class="mi-sep">ยังไม่มีผู้ใช้น้ำที่บันทึกพิกัดไว้ — กดสวิตช์ "บันทึกพิกัดมิเตอร์" ตอนจดมิเตอร์ เพื่อให้ค้นหาด้วย GPS ได้</li>`;
      if (rest.length) html += `<li class="mi-sep is-rest">รายชื่อทั้งหมด</li>`;
    }
    if (!near?.length && !rest.length) {
      list.innerHTML = html || `<li class="member-item" style="cursor:default"><div class="mi-main"><div class="mi-name">ไม่พบผู้ใช้น้ำ</div><div class="mi-sub">ลองพิมพ์ชื่อ เลขสมาชิก หรือบ้านเลขที่ เช่น 20/2</div></div></li>`;
      if (hint) hint.textContent = "";
      return;
    }

    const st = list.scrollTop;
    list.innerHTML = html + rest.map(m => row(m, null)).join("");
    list.scrollTop = st;
    list.querySelectorAll("[data-member]").forEach(li => {
      li.addEventListener("click", () => selectStaffMember(li.getAttribute("data-member")));
    });

    if (hint) {
      hint.textContent = kw
        ? `พบ ${rest.length} ราย (แสดงสูงสุด ${STAFF_LIST_LIMIT})`
        : near && near.length ? `GPS: ใกล้ที่สุด ${near.length} ราย (จากพิกัดที่บันทึกไว้ ${TKTMeterGeo.all().length.toLocaleString("th-TH")} ราย) แล้วตามด้วยรายชื่อปกติ`
        : `แสดง ${rest.length} รายแรกจาก ${CUSTOMERS.total.toLocaleString("th-TH")} ราย — พิมพ์เพื่อค้นหา`;
    }
  }

  function selectStaffMember(memberCode) {
    const m = customerByCode.get(String(memberCode || "").toUpperCase());
    if (!m) return;
    state.selectedStaffMember = m;

    const box = document.getElementById("staffSelectedMember");
    if (box) {
      box.hidden = false;
      box.innerHTML = `<strong>${m.fullName}</strong> · ${m.memberCode}<br>
        เลขมาตร <strong>${m.meterNo || "-"}</strong> · ${formatMemberAddress(m)}
        · ${m.userType} ${m.meterSize ? `(${m.meterSize} นิ้ว)` : ""}`;
    }

    const inputReading = document.getElementById("staffInputReading");
    if (inputReading) {
      inputReading.value = "";
      inputReading.placeholder = `เลขมิเตอร์ของ ${m.memberCode}`;
    }

    fillPrevReading(m);
    if (window.TKTMeterGeo) updateGeoHint();
    renderStaffMemberList(document.getElementById("staffMemberSearch")?.value || "");
  }

  // เลขมิเตอร์ครั้งก่อนของผู้ใช้น้ำที่เลือก: ดึงจากบันทึกรอบก่อน (หรือข้อมูลตั้งต้นในทะเบียน) แล้ว **ล็อก ห้ามแก้** (ช่องเป็น readonly)
  // ยังไม่เคยมีเลขเลย = โหมด "บันทึกเลขตั้งต้น": เลขที่อ่านครั้งนี้ใช้เป็นฐานของเดือนหน้า ไม่คิดเงิน ไม่ออกบิล
  function fillPrevReading(m) {
    const prevInput = document.getElementById("staffPrevReading");
    const hint = document.getElementById("staffPrevHint");
    const cur = document.getElementById("staffInputReading");
    const btn = document.getElementById("btnSaveMeterReading");
    if (!prevInput) return;
    const p = TKTReadings.prevFor(m, TKTBilling.periodOf().key);
    state.baselineMode = !p;
    prevInput.value = p ? p.prev : "";
    prevInput.placeholder = p ? "" : "ยังไม่มี";
    if (cur && p && p.current != null) cur.value = p.current;   // มีบันทึกรอบนี้แล้ว: แสดงค่าเดิมให้แก้ได้
    if (btn) btn.innerHTML = p
      ? '<i class="fas fa-print"></i> บันทึกค่าจดมิเตอร์ + พิมพ์บิล (ออฟไลน์ได้)'
      : '<i class="fas fa-flag"></i> บันทึกเลขตั้งต้น (ยังไม่คิดเงิน)';
    if (hint) {
      hint.textContent = !p ? "ผู้ใช้น้ำรายนี้ยังไม่มีเลขครั้งก่อน — การจดครั้งนี้จะบันทึกเป็นเลขตั้งต้น (ไม่ออกบิล) เดือนหน้าจึงเริ่มคิดเงิน"
        : p.existing ? "จดรอบนี้ไว้แล้ว (" + p.current + " ลบ.ม.) — บันทึกใหม่จะทับค่าเดิม · เลขครั้งก่อนแก้ไม่ได้"
        : "จากการจดเมื่อ " + p.dateText + " (แก้ไม่ได้)";
    }
  }

  // ===== บันทึกพิกัดมิเตอร์ (สวิตช์ 3 มิติ) =====
  const geoFresh = ms => geo.fix && Date.now() - geo.fix.ts < ms;
  const fmtThai = iso => new Date(iso).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
  function updateGeoHint() {
    const el = document.getElementById("geoHint"), m = state.selectedStaffMember;
    if (!el) return;
    const old = m ? TKTMeterGeo.get(m.memberCode) : null;
    const parts = [];
    if (m) parts.push(old ? "มีพิกัดแล้ว (บันทึกเมื่อ " + fmtThai(old.at) + ")" : "ยังไม่มีพิกัดของรายนี้");
    if (geo.on) parts.push(geo.err ? geo.err : geoFresh(60000) ? "ตำแหน่งพร้อม ±" + Math.round(geo.fix.acc) + " ม." : "กำลังหาตำแหน่ง…");
    else parts.push("เปิดสวิตช์ แล้วกดบันทึกค่าจดมิเตอร์ ตอนยืนอยู่ที่มิเตอร์");
    el.textContent = parts.join(" · ");
  }
  // เปิด/ปิดการติดตามตำแหน่งตามความต้องการของ 2 ฟีเจอร์ (ปิดเมื่อไม่มีใครใช้)
  function gpsSync() {
    const need = geo.on || geo.nearby;
    if (!need) {
      if (geo.watchId != null) { navigator.geolocation.clearWatch(geo.watchId); geo.watchId = null; }
      geo.fix = null; geo.err = ""; geo.denied = false; geo.lastRender = null;
      return;
    }
    if (geo.watchId != null) return;
    geo.err = ""; geo.denied = false; geo.fix = null;
    geo.watchId = navigator.geolocation.watchPosition(
      p => { geo.fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, ts: Date.now() }; geo.err = ""; geo.denied = false; updateGeoHint(); updateNearbyUi(); refreshNearbyList(false); },
      e => { geo.denied = e.code === 1; geo.err = e.code === 1 ? "" : "ยังหาตำแหน่งไม่ได้"; updateGeoHint(); updateNearbyUi(); },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  }
  function geoSetOn(on) {
    const btn = document.getElementById("geoToggle");
    if (!btn) return;
    if (on && !navigator.geolocation) { alert("เครื่องนี้ไม่รองรับการหาตำแหน่ง (GPS)"); on = false; }
    geo.on = on;
    btn.setAttribute("aria-checked", String(on));
    gpsSync();
    updateGeoHint();
  }

  // ----- ปุ่ม "เปิด GPS": ช่องค้นหาว่าง = แสดงผู้ใช้น้ำที่ใกล้ที่สุดก่อน (เรียงจากใกล้ไปไกล) -----
  const fmtDist = d => (d < 1000 ? Math.round(d) + " ม." : (d / 1000).toFixed(1) + " กม.");
  function updateNearbyUi() {
    const btn = document.getElementById("gpsNearbyBtn"), txt = document.getElementById("gpsNearbyText");
    if (!btn || !txt) return;
    btn.setAttribute("aria-pressed", String(geo.nearby));
    btn.classList.toggle("is-on", geo.nearby);
    txt.textContent = !geo.nearby ? "เปิด GPS · ค้นหาผู้ใช้น้ำใกล้ฉัน"
      : geo.denied ? "GPS ถูกปิดกั้น — เปิดสิทธิ์ตำแหน่ง แล้วกดใหม่"
      : geo.fix ? "GPS เปิดอยู่ ±" + Math.round(geo.fix.acc) + " ม. · กดเพื่อปิด"
      : "กำลังหาตำแหน่ง… · กดเพื่อปิด";
  }
  // ผู้ใช้น้ำที่มีพิกัด เรียงจากใกล้ที่สุด (null = ยังไม่รู้ตำแหน่งของเรา)
  function nearbyMembers(limit) {
    if (!geo.nearby || !geo.fix) return null;
    const out = [];
    TKTMeterGeo.all().forEach(g => { const m = customerByCode.get(g.memberCode); if (m) out.push({ m, d: TKTMeterGeo.distanceM(geo.fix, g) }); });
    return out.sort((a, b) => a.d - b.d).slice(0, limit);
  }
  // วาดรายชื่อใหม่เมื่อขยับเกิน 8 ม. หรือทุก 10 วินาที (ไม่วาดทุกครั้งที่ GPS อัปเดต กันรายชื่อกระตุก) — เฉพาะตอนช่องค้นหาว่าง
  function refreshNearbyList(force) {
    const input = document.getElementById("staffMemberSearch");
    if (!geo.nearby || !input || input.value.trim()) return;
    const last = geo.lastRender, f = geo.fix;
    if (!force && last && f && Date.now() - last.t < 10000 && TKTMeterGeo.distanceM(last, f) < 8) return;
    renderStaffMemberList(input.value);
  }
  function nearbySetOn(on) {
    if (on && !navigator.geolocation) { alert("เครื่องนี้ไม่รองรับการหาตำแหน่ง (GPS)"); on = false; }
    geo.nearby = on;
    gpsSync();
    updateNearbyUi();
    if (on && window.TKTMeterGeo) TKTMeterGeo.sync();   // ดึงพิกัดที่เจ้าหน้าที่คนอื่นบันทึกไว้ล่าสุด
    renderStaffMemberList(document.getElementById("staffMemberSearch")?.value || "");
  }
  function getFixOnce() {
    return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, ts: Date.now() }), reject,
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }));
  }
  /** ก่อนบันทึกค่าจดมิเตอร์: ถ้าสวิตช์เปิด หาตำแหน่ง + ถามยืนยัน → { action: "none" | "skip" | "abort" | "record", fix } */
  async function resolveGeo(member) {
    if (!geo.on) return { action: "none" };
    let fix = geoFresh(20000) ? geo.fix : null;
    if (!fix) {
      try { fix = await getFixOnce(); } catch (e) {
        const why = e && e.code === 1 ? "ไม่ได้อนุญาตให้ใช้ตำแหน่ง" : e && e.code === 3 ? "หาตำแหน่งไม่ทัน" : "หาตำแหน่งไม่ได้";
        return confirm(why + " — บันทึกค่าจดมิเตอร์โดยไม่บันทึกพิกัดไหม?\n(ยกเลิก = ยังไม่บันทึกอะไร ไปตรวจตำแหน่ง/สัญญาณ GPS แล้วลองใหม่)") ? { action: "skip" } : { action: "abort" };
      }
    }
    if (fix.acc > 50 && !confirm("ตำแหน่งยังไม่แม่น (คลาดเคลื่อนประมาณ " + Math.round(fix.acc) + " ม.) — บันทึกพิกัดนี้ต่อไหม?\n(ยกเลิก = บันทึกค่าจดมิเตอร์โดยไม่มีพิกัด)")) return { action: "skip" };
    const old = TKTMeterGeo.get(member.memberCode);
    if (old) {
      const d = Math.round(TKTMeterGeo.distanceM(old, fix));
      if (!confirm("⚠️ " + member.memberCode + " มีพิกัดบันทึกไว้แล้ว (เมื่อ " + fmtThai(old.at) + (old.by ? " โดย " + old.by : "") + ")\nตำแหน่งใหม่ห่างจากเดิม " + d + " ม.\n\nต้องการ \"ทับพิกัดเดิม\" ไหม?\n(ยกเลิก = เก็บพิกัดเดิมไว้ และบันทึกค่าจดมิเตอร์ต่อ)")) return { action: "skip" };
    }
    return { action: "record", fix };
  }
  function finishGeo(member, g) {
    if (g.action === "record") TKTMeterGeo.save(member, g.fix);
    updateGeoHint();
  }
  function initMeterGeo() {
    const btn = document.getElementById("geoToggle");
    if (!btn) return;
    btn.addEventListener("click", () => geoSetOn(!geo.on));   // ผู้ใช้เปิด/ปิดเอง (ไม่ปิดอัตโนมัติ)
    document.getElementById("gpsNearbyBtn")?.addEventListener("click", () => nearbySetOn(!geo.nearby));
    TKTMeterGeo.onChange(() => { updateGeoHint(); if (geo.nearby) refreshNearbyList(true); });
    updateGeoHint();
    updateNearbyUi();
  }

  function initOCRScanner() {
    const btnSaveReading = document.getElementById("btnSaveMeterReading");
    if (btnSaveReading) {
      btnSaveReading.addEventListener("click", async () => {
        const member = state.selectedStaffMember;
        if (!member) {
          alert("เลือกผู้ใช้น้ำจากรายการ \"รายชื่อผู้ใช้น้ำ\" ก่อนบันทึกค่ามิเตอร์");
          document.getElementById("staffMemberSection")?.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
        const prevInput = document.getElementById("staffPrevReading");
        const curInput = document.getElementById("staffInputReading");
        const baseline = Boolean(state.baselineMode);
        if (!baseline && prevInput.value === "") { alert("ไม่พบเลขมิเตอร์ครั้งก่อนของรายนี้ — เลือกผู้ใช้น้ำใหม่อีกครั้ง"); return; }
        if (curInput.value === "") { alert("กรุณากรอกค่ามิเตอร์ก่อนบันทึก"); curInput.focus(); return; }
        const reading = Math.round(Number(curInput.value));
        // เลขครั้งก่อนอ่านจากบันทึก/ทะเบียนอีกครั้งตอนกดบันทึก ไม่เชื่อค่าในช่อง (กันการแก้ผ่านเครื่องมือนักพัฒนา)
        const known = TKTReadings.prevFor(member, TKTBilling.periodOf().key);
        if (!baseline && !known) { alert("ไม่พบเลขมิเตอร์ครั้งก่อนของรายนี้ — เลือกผู้ใช้น้ำใหม่อีกครั้ง"); return; }
        const prev = baseline ? reading : Math.round(Number(known.prev));
        if (!Number.isFinite(prev) || !Number.isFinite(reading) || prev < 0 || reading < 0) { alert("เลขมิเตอร์ไม่ถูกต้อง"); return; }
        if (reading < prev) {
          alert(`เลขครั้งนี้ (${reading}) น้อยกว่าครั้งก่อน (${prev}) — ตรวจเลขอีกครั้ง (ยังไม่รองรับมิเตอร์ที่วนรอบ)`);
          curInput.focus();
          return;
        }
        const period = TKTBilling.periodOf();
        const existing = TKTReadings.get(member.memberCode, period.key);
        if (existing && !confirm(`รอบ ${period.label} จดไว้แล้ว (${existing.reading} ลบ.ม.) — บันทึกใหม่ทับค่าเดิม?`)) return;
        const g = await resolveGeo(member);   // สวิตช์ "บันทึกพิกัด" เปิดอยู่: หาตำแหน่ง + ถามยืนยันถ้าซ้ำ/ไม่แม่น/หาไม่ได้
        if (g.action === "abort") return;

        if (baseline) {
          // เลขตั้งต้น: ไม่มีน้ำที่ใช้ ไม่คิดเงิน ไม่พิมพ์บิล — เก็บไว้เป็น "เลขครั้งก่อน" ของรอบถัดไป
          TKTReadings.save({
            memberCode: member.memberCode, memberName: member.fullName, meterNo: member.meterNo || "-",
            period: period.key, prev: reading, reading, usage: 0, total: 0, baseline: true, at: new Date().toISOString()
          });
          finishGeo(member, g);
          updateOfflineQueueUI();
          fillPrevReading(member);
          document.getElementById("meterPhotoBox")?.setAttribute("hidden", "");
          alert("บันทึกเลขตั้งต้น " + reading + " ลบ.ม. ของ " + member.memberCode + " แล้ว — รอบหน้าจะเริ่มคิดเงินจากเลขนี้");
          return;
        }
        const calc = TKTBilling.calc(reading - prev, member);
        const rec = TKTReadings.save({
          memberCode: member.memberCode, memberName: member.fullName, meterNo: member.meterNo || "-",
          period: period.key, prev, reading, usage: calc.usage, total: calc.total, at: new Date().toISOString()
        });
        finishGeo(member, g);
        updateOfflineQueueUI();
        document.getElementById("meterPhotoBox")?.setAttribute("hidden", "");
        TKTReceipt.open({ member, rec, calc });   // เปิดสลิปให้กดพิมพ์ได้เลย
      });
    }
  }

  // แถบสถานะซิงก์ (บนสุดของแอปเจ้าหน้าที่): ข้อมูลเก็บในเครื่องก่อนเสมอ → ซิงก์ขึ้นเซิร์ฟเวอร์เองเมื่อมีเน็ต (เปิดแอป / กลับมามีสัญญาณ / กลับเข้าแอป / ทุก 20 วินาทีที่ยังค้าง)
  function pendingTotal() { return TKTReadings.pendingCount() + TKTMeterGeo.pendingCount() + (window.TKTPipeSurvey && TKTPipeSurvey.hasPending() ? 1 : 0); }
  function updateSyncBar() {
    const bar = document.getElementById("syncBar");
    if (!bar) return;
    const n = TKTReadings.pendingCount(), g = TKTMeterGeo.pendingCount(), pipes = window.TKTPipeSurvey && TKTPipeSurvey.hasPending();
    const what = [n ? n + " รายการจดมิเตอร์" : "", g ? g + " พิกัดมิเตอร์" : "", pipes ? "เส้นท่อที่สำรวจ" : ""].filter(Boolean).join(" + ");
    const online = navigator.onLine !== false;
    let st, text;
    if (syncUi.busy) { st = "syncing"; text = "กำลังซิงก์ขึ้นเซิร์ฟเวอร์…"; }
    else if (!online) { st = "offline"; text = what ? "ออฟไลน์ — เก็บในเครื่อง " + what + " (ซิงก์เองเมื่อมีเน็ต)" : "ออฟไลน์ — ยังไม่มีข้อมูลค้างส่ง จดมิเตอร์ได้ตามปกติ"; }
    else if (what && syncUi.failed) { st = "error"; text = "ยังส่งไม่ได้ — ค้าง " + what + " (ลองใหม่เองอัตโนมัติ)"; }
    else if (what) { st = "pending"; text = "ออนไลน์ — รอซิงก์ " + what; }
    else { st = "synced"; text = "ซิงก์แล้ว ✓" + (syncUi.lastOk ? " " + syncUi.lastOk.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" }) : ""); }
    bar.dataset.state = st;
    document.getElementById("syncText").textContent = text;
  }
  async function syncEverything() {
    if (syncUi.busy || navigator.onLine === false) { updateSyncBar(); return { ok: false, skipped: true }; }
    syncUi.busy = true; updateSyncBar();
    let r = { ok: false };
    try {
      r = await TKTReadings.sync();
      await TKTMeterGeo.sync();
      if (window.TKTPipeSurvey) await TKTPipeSurvey.syncNow();   // มีค้าง = ส่งขึ้น · ไม่มี = ดึงเส้นท่อล่าสุดจากเซิร์ฟเวอร์ (ให้ตรงกับแดชบอร์ด)
    } catch (e) { r = { ok: false }; }
    syncUi.busy = false;
    syncUi.failed = !r.ok || pendingTotal() > 0;
    if (!syncUi.failed) syncUi.lastOk = new Date();
    updateSyncBar();
    return r;
  }
  function initSyncBar() {
    updateSyncBar();
    TKTReadings.onChange(updateSyncBar);
    TKTMeterGeo.onChange(updateSyncBar);
    window.addEventListener("online", () => { syncUi.failed = false; syncEverything(); });
    window.addEventListener("offline", updateSyncBar);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncEverything(); });
    setInterval(() => { if (pendingTotal() && navigator.onLine !== false) syncEverything(); }, 20000);
    setInterval(() => { if (!pendingTotal() && document.visibilityState === "visible" && navigator.onLine !== false) syncEverything(); }, 60000);   // ไม่มีอะไรค้างก็ดึงเส้นท่อ/รายการล่าสุดทุก 1 นาที
    document.getElementById("syncNow")?.addEventListener("click", () => { syncUi.failed = false; syncEverything(); });
    syncEverything();
  }

  function initOfflineSyncEngine() {
    updateOfflineQueueUI();
    TKTReadings.onChange(updateOfflineQueueUI);
    initSyncBar();
    if (window.TKTPayment) TKTPayment.refresh();   // โหลดบัญชีรับเงินจากเซิร์ฟเวอร์ ให้สลิปมี QR ชำระเงิน
    TKTReadings.sync();                            // ดึงรายการที่เครื่องอื่นจดไว้ (ได้เลขครั้งก่อนตรงกัน) + ส่งที่ค้างขึ้น

    const btnSync = document.getElementById("btnSyncOfflineQueue");
    if (btnSync) {
      btnSync.addEventListener("click", async () => {
        const label = btnSync.innerHTML;
        btnSync.disabled = true;
        btnSync.innerHTML = '<i class="fas fa-sync fa-spin"></i> กำลังซิงก์กับเซิร์ฟเวอร์...';
        const r = await syncEverything();
        btnSync.disabled = false;
        btnSync.innerHTML = label;
        updateOfflineQueueUI();
        alert(r.ok
          ? `ซิงก์สำเร็จ — ส่งขึ้น ${r.pushed} รายการ · รับจากเครื่องอื่น ${r.pulled} รายการ`
          : "ติดต่อเซิร์ฟเวอร์ไม่ได้ ข้อมูลยังเก็บในเครื่อง ซิงก์ใหม่ได้เมื่อมีสัญญาณ");
      });
    }

    const list = document.getElementById("offlineQueueList");
    if (list) {
      list.addEventListener("click", e => {
        const btn = e.target.closest("[data-reprint]");
        if (!btn) return;
        const [code, period] = btn.getAttribute("data-reprint").split("|");
        const rec = TKTReadings.get(code, period);
        const member = customerByCode.get(code);
        if (!rec || !member) { alert("ไม่พบข้อมูลผู้ใช้น้ำรายนี้ในทะเบียนของเครื่องนี้"); return; }
        TKTReceipt.open({ member, rec, calc: TKTBilling.calc(rec.reading - rec.prev, member) });
      });
    }
  }

  function updateOfflineQueueUI() {
    const queueBadge = document.getElementById("offlineQueueCountBadge");
    const queueList = document.getElementById("offlineQueueList");
    const pending = TKTReadings.pendingCount();

    if (queueBadge) queueBadge.textContent = pending ? `${pending} รายการค้างส่ง` : "ซิงก์แล้ว";

    if (queueList) {
      const recent = TKTReadings.recent(8);
      if (!recent.length) {
        queueList.innerHTML = '<div class="text-center text-muted py-2" style="font-size:0.8rem">ยังไม่มีรายการจดมิเตอร์</div>';
      } else {
        queueList.innerHTML = recent.map(item => `
          <div style="background:#f1f5f9; padding:6px 10px; border-radius:6px; margin-bottom:4px; display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:0.78rem">
            <div style="min-width:0">
              <strong>${item.memberCode}</strong> — ${item.reading} ลบ.ม. ${item.baseline ? "(เลขตั้งต้น ไม่คิดเงิน)" : `(ใช้ ${item.usage}) · ฿${Number(item.total).toLocaleString("th-TH", { minimumFractionDigits: 2 })}`}
              <div class="text-muted" style="font-size:0.7rem">${item.memberName ? `${item.memberName} · ` : ""}${new Date(item.at).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" })}</div>
            </div>
            <div style="display:flex; align-items:center; gap:6px; flex:none">
              ${TKTReadings.isPending(item) ? '<span class="offline-badge-pill"><i class="fas fa-database"></i> ออฟไลน์</span>' : '<span class="badge badge-success">ซิงก์แล้ว</span>'}
              ${item.baseline ? "" : `<button type="button" class="layer-btn" data-reprint="${item.memberCode}|${item.period}" aria-label="พิมพ์บิล ${item.memberCode}"><i class="fas fa-print"></i></button>`}
            </div>
          </div>
        `).join("");
      }
    }
  }

  function initSignatureCanvas() {
    const canvas = document.getElementById("techSigCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let isDrawing = false;

    canvas.addEventListener("mousedown", e => {
      isDrawing = true;
      ctx.beginPath();
      ctx.moveTo(e.offsetX, e.offsetY);
    });

    canvas.addEventListener("mousemove", e => {
      if (!isDrawing) return;
      ctx.lineTo(e.offsetX, e.offsetY);
      ctx.strokeStyle = document.documentElement.dataset.theme === "dark" ? "#7cc4f5" : "#0d3b66";
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    canvas.addEventListener("mouseup", () => isDrawing = false);

    const btnClear = document.getElementById("btnClearSig");
    if (btnClear) {
      btnClear.addEventListener("click", () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      });
    }
  }

  // --------------------------------------------------------------------------
  // 4. Web Admin Dashboard & GIS Digital Twin Map
  // --------------------------------------------------------------------------
  function initAdminDashboard() {
    renderKPIs();
  }

  function renderKPIs() {
    const a = TKTData.analytics;
    // การ์ดปริมาณน้ำ 3 ใบเติมโดย js/water-balance.js จากข้อมูลจริง
    document.getElementById("kpiActiveLeaks").textContent = `${a.activeLeaksCount} จุด`;
  }

  // สร้างแผนที่ครั้งเดียว — ข้อมูลแต่ละชุดอยู่ใน layer group ของตัวเอง เพื่อเปิด/ปิด และวาดใหม่ได้โดยไม่สร้าง L.map() ซ้ำ
  function renderGISMap() {
    const mapContainer = document.getElementById("gisMap");
    if (!mapContainer || state.gisMap) return;

    const view = TKTData.gisNetwork.defaultView;
    const map = L.map("gisMap").setView(view.center, view.zoom);
    map.attributionControl.addAttribution("เทศบาลตำบลท่าคันโท Smart Water GIS");
    state.gisMap = map;

    const baseLayers = {};
    const baseMaps = TKTData.gisNetwork.baseMaps;
    Object.values(baseMaps).forEach(b => {
      baseLayers[b.label] = L.layerGroup(b.layers.map(([url, opts]) => L.tileLayer(url, opts)));
    });
    baseLayers[baseMaps.hybrid.label].addTo(map);

    state.gisLayers = {
      pipes: L.layerGroup().addTo(map),
      meters: L.layerGroup().addTo(map),
      leaks: L.layerGroup().addTo(map)
    };
    L.control.layers(baseLayers, null, { position: "topright", collapsed: window.innerWidth < 760 }).addTo(map);   // จอมือถือ: พับเป็นไอคอน ไม่บังแผนที่

    // 1. Water Treatment Plants Markers (ทั้ง 2 แห่ง: บ้านนาตาล และ บ้านท่าเมือง) — พิกัดสมมติ ซ่อนไว้จนกว่าจะเก็บพิกัดจริง
    if (TKTData.features.sampleMapData) TKTData.gisNetwork.waterPlants.forEach(plant => {
      const isNaTan = plant.id === "PLANT-NATAN";
      const badgeBg = isNaTan ? "#0077b6" : "#7e22ce";
      
      L.marker([plant.lat, plant.lng], {
        icon: L.divIcon({
          className: 'custom-map-icon',
          html: `<div style="background:${badgeBg}; color:white; padding:6px 10px; border-radius:12px; font-weight:bold; font-size:11px; border:2px solid white; box-shadow:0 2px 10px rgba(0,0,0,0.5); cursor:pointer; white-space:nowrap; width:max-content">🏭 ${plant.name}</div>`
        })
      }).addTo(map).bindPopup(`
        <div style="font-family:Prompt; font-size:12px; min-width:200px">
          <strong style="color:${badgeBg}; font-size:13px">${plant.name}</strong><br>
          <b>กำลังการผลิต:</b> ${plant.capacity}<br>
          <b>ยอดผลิตจริง:</b> ${plant.dailyProduction.toLocaleString()} ลบ.ม./วัน<br>
          <b>แหล่งน้ำดิบ:</b> ${plant.rawWaterSource}<br>
          <b>พื้นที่จ่ายน้ำ:</b> ${plant.zonesServed}<br>
          <span style="color:#10b981; font-weight:bold">● สถานะการเดินเครื่อง: ปกติ</span>
        </div>
      `);
    });

    initMapLegend();
    initMapSearch();
    initPlantBar();
    TKTPipeDraw.init(map, { onChange: renderPipeLayer });
    if (window.TKTAreas) TKTAreas.init(map, { busy: () => (TKTPipeDraw.current() ? "ปิดโหมดวาดเส้นท่อก่อน แล้วค่อยวาดพื้นที่หมู่บ้าน" : window.TKTValves && TKTValves.editing() ? "ปิดแถบวาล์วน้ำก่อน แล้วค่อยวาดพื้นที่หมู่บ้าน" : geoPick ? "ปิดโหมดปักหมุดพิกัดก่อน แล้วค่อยวาดพื้นที่หมู่บ้าน" : "") });
    const otherMode = () => !!(TKTPipeDraw.current() || (window.TKTAreas && TKTAreas.drawing()) || geoPick);
    if (window.TKTValves) TKTValves.init(map, {
      onChange: renderPipeLayer,
      hiddenTypes: () => mapVis.hiddenTypes,
      quiet: otherMode,
      busy: () => (otherMode() ? "ปิดโหมดวาดเส้นท่อ / วาดพื้นที่หมู่ / ปักหมุดพิกัดก่อน แล้วค่อยเพิ่มวาล์ว" : "")
    });
    renderPipeLayer();
    renderMeterLayer();
    renderLeakLayer();
    initMapLayerButtons();
    initMapFullscreen();
    if (!mapVis.meters) setMetersVisible(false);
    TKTMeterGeo.onChange(renderMeterLayer);
    TKTReadings.onChange(renderMeterLayer);   // สีจุด (จดรอบนี้แล้ว/ยังไม่จด) ตามเลขที่จดล่าสุด
    const refreshGeo = () => { TKTMeterGeo.sync(); TKTReadings.sync(); };
    refreshGeo(); setInterval(refreshGeo, 60000);
    TKTPipeSurvey.onChange(renderPipeLayer);
    document.getElementById("mapExportPdf").addEventListener("click", () => TKTPrint.open("map"));
    document.getElementById("reportPrint").addEventListener("click", () => TKTPrint.open("report"));
  }

  // คำอธิบายสัญลักษณ์มุมล่างซ้ายของแผนที่: สีเส้นตามชนิดท่อ + ความยาวที่บันทึกแล้ว (+ สีจุดมิเตอร์/ท่อแตก เมื่อเปิดข้อมูลตัวอย่าง)
  const LEGEND_STORE = "tkt.map.legend.v1";
  function initMapLegend() {
    let collapsed = window.innerWidth < 640;
    try { const v = localStorage.getItem(LEGEND_STORE); if (v) collapsed = v === "collapsed"; } catch (e) { /* โหมดส่วนตัว */ }
    const Legend = L.Control.extend({
      options: { position: "bottomleft" },
      onAdd() {
        const div = L.DomUtil.create("div", "map-legend");
        L.DomEvent.disableClickPropagation(div);   // ไม่ให้คลิกที่กล่องนี้ไปปักจุดตอนวาดเส้นท่อ
        L.DomEvent.disableScrollPropagation(div);
        return div;
      }
    });
    state.legend = new Legend().addTo(state.gisMap);
    const box = state.legend.getContainer();
    box.classList.toggle("is-collapsed", collapsed);
    box.addEventListener("click", e => {
      const swPlant = e.target.closest("[data-plant-sw]");
      if (swPlant) { TKTPlants.toggle(swPlant.getAttribute("data-plant-sw")); return; }
      const swType = e.target.closest("[data-pipe-type]"), swMeters = e.target.closest("[data-meters-toggle]");
      if (swType) {   // เปิด/ปิดแต่ละชนิดท่อ
        const id = swType.getAttribute("data-pipe-type"), i = mapVis.hiddenTypes.indexOf(id);
        if (i >= 0) mapVis.hiddenTypes.splice(i, 1); else mapVis.hiddenTypes.push(id);
        saveMapVis(); renderPipeLayer(); return;
      }
      if (swMeters) { setMetersVisible(!mapVis.meters); return; }
      if (!e.target.closest(".map-legend-head")) return;
      const c = box.classList.toggle("is-collapsed");
      box.querySelector(".map-legend-head").setAttribute("aria-expanded", String(!c));
      try { localStorage.setItem(LEGEND_STORE, c ? "collapsed" : "open"); } catch (e) { /* โหมดส่วนตัว */ }
    });
  }

  // สวิตช์ 3 มิติขนาดเล็ก (สไตล์เดียวกับสวิตช์บันทึกพิกัด) สีตอนเปิด = สีของรายการนั้น
  const miniSwitch = (attr, on, label, color) =>
    `<button type="button" class="tgl3d tgl3d--sm" role="switch" aria-checked="${on}" aria-label="${label}" style="--on:${color}" ${attr}><span class="tgl3d-knob"></span></button>`;

  function setMetersVisible(on) {
    mapVis.meters = on; saveMapVis();
    const group = state.gisLayers && state.gisLayers.meters;
    if (group) { if (on) group.addTo(state.gisMap); else state.gisMap.removeLayer(group); }
    document.querySelectorAll('.map-layer-controls .layer-btn[data-layer="meters"]').forEach(b => b.classList.toggle("active", on));
    renderMapLegend();
  }

  function renderMapLegend() {
    if (!state.legend) return;
    const box = state.legend.getContainer();
    const dots = items => items.map(([color, label]) =>
      `<li><span class="lg-dot" style="background:${color}"></span><span>${label}</span></li>`).join("");
    const lines = TKTPipeSurvey.getLines(), len = TKTPipeSurvey.lengthByType(lines), total = Object.values(len).reduce((a, b) => a + b, 0);
    const hidden = new Set(mapVis.hiddenTypes);
    const typeRows = TKTData.gisNetwork.pipeTypes.map(t => `
      <li class="lg-sw ${len[t.id] ? "" : "is-unused"}">
        <span class="lg-line" style="background:${t.color}; height:${Math.max(3, t.weight)}px"></span>
        <span>${t.label}</span><b>${len[t.id] ? TKTPipeSurvey.fmtLen(len[t.id]) : "–"}</b>
        ${miniSwitch(`data-pipe-type="${t.id}"`, !hidden.has(t.id), "แสดงเส้นท่อ " + t.label, t.color)}
      </li>`).join("");
    const nMeters = TKTMeterGeo.all().length;
    const pst = TKTPlants.stats(lines, l => TKTPipeSurvey.lengthM(l.points));
    const plantRows = [...TKTPlants.PLANTS, ...(pst.none.count ? [TKTPlants.NONE] : [])].map(p => `
      <li class="lg-sw ${pst[p.id].count ? "" : "is-unused"}">
        <span class="lg-line" style="background:${p.color}; height:6px"></span>
        <span>${p.name}</span><b>${pst[p.id].count ? TKTPipeSurvey.fmtLen(pst[p.id].length) : "–"}</b>
        ${miniSwitch(`data-plant-sw="${p.id}"`, !TKTPlants.isHidden(p.id), "แสดงท่อของ " + p.name, p.color)}
      </li>`).join("");
    box.innerHTML = `
      <button type="button" class="map-legend-head" aria-expanded="${!box.classList.contains("is-collapsed")}">
        <i class="fas fa-list-ul"></i> สัญลักษณ์ <i class="fas fa-chevron-down map-legend-chev"></i>
      </button>
      <div class="map-legend-body">
        <div class="map-legend-group">เลเยอร์โรงผลิต · เปิด/ปิดแสดง${TKTPlants.colorBy() === "plant" ? " (สีเส้น = สีโรง)" : ""}</div>
        <ul class="lg-list lg-switches">${plantRows}</ul>
        <div class="map-legend-group">ชนิดท่อ · ความยาวที่บันทึก · เปิด/ปิดแสดง${TKTPlants.colorBy() === "type" ? " (สีเส้น = สีชนิดท่อ)" : ""}</div>
        <ul class="lg-list lg-switches">${typeRows}
          <li class="lg-total"><span></span><span>รวมทั้งหมด</span><b>${total ? TKTPipeSurvey.fmtLen(total) : "–"}</b><span></span></li>
        </ul>
        ${window.TKTValves ? `<div class="map-legend-group">วาล์วน้ำ · ${TKTValves.count().toLocaleString("th-TH")} ตัว</div><ul>${dots(Object.values(TKTValves.STATUS).map(s => [s.color, s.label]))}</ul>` : ""}
        <div class="map-legend-group">พิกัดมิเตอร์ผู้ใช้น้ำ · กดจุดดูข้อมูล</div>
        <ul class="lg-list lg-switches">
          <li class="lg-sw"><span class="lg-dot" style="background:#10b981"></span><span>จดรอบนี้แล้ว</span><b></b><span></span></li>
          <li class="lg-sw"><span class="lg-dot" style="background:#0ea5e9"></span><span>ยังไม่จดรอบนี้</span><b>${nMeters.toLocaleString("th-TH")} จุด</b>${miniSwitch("data-meters-toggle", mapVis.meters, "แสดงพิกัดมิเตอร์", "#0ea5e9")}</li>
        </ul>
        ${TKTData.features.sampleMapData ? `<div class="map-legend-group">มิเตอร์ผู้ใช้น้ำ</div><ul>${dots([
          ["#10b981", "ชำระแล้ว"], ["#3b82f6", "รอชำระ"], ["#f59e0b", "ค้างชำระ"], ...(alertsOn ? [["#ef4444", "ใช้น้ำผิดปกติ"]] : [])
        ])}</ul>` : ""}
        ${alertsOn ? `<div class="map-legend-group">เหตุการณ์</div><ul>${dots([["#dc2626", "จุดแจ้งท่อแตก"]])}</ul>` : ""}
      </div>`;
  }

  function initMapLayerButtons() {
    document.querySelectorAll(".map-layer-controls .layer-btn[data-layer]").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-layer");
        const group = state.gisLayers[key];
        if (!group) return;
        const on = !state.gisMap.hasLayer(group);
        if (on) group.addTo(state.gisMap); else state.gisMap.removeLayer(group);
        btn.classList.toggle("active", on);
        if (key === "meters") { mapVis.meters = on; saveMapVis(); renderMapLegend(); }
      });
    });
  }

  // ขยายกรอบแผนที่ (รวมแถบเครื่องมือ/แถบวาดเส้นท่อ) เต็มจอ — ใช้ Fullscreen API ถ้ามี
  // คลาส is-fullscreen ทำให้เต็มหน้าต่างเสมอ จึงยังใช้ได้บนเบราว์เซอร์ที่ไม่รองรับ (เช่น iPhone)
  function initMapFullscreen() {
    const btn = document.getElementById("mapFullscreen");
    const card = btn.closest(".map-card-wrapper");

    const apply = on => {
      card.classList.toggle("is-fullscreen", on);
      document.body.classList.toggle("map-fullscreen", on);
      btn.setAttribute("aria-pressed", String(on));
      btn.innerHTML = on ? '<i class="fas fa-compress"></i> <span class="lbl">ออกจากเต็มจอ</span>' : '<i class="fas fa-expand"></i> <span class="lbl">เต็มจอ</span>';   // .lbl ซ่อนบนจอมือถือ (เหลือไอคอน)
      btn.setAttribute("aria-label", on ? "ออกจากเต็มจอ" : "ขยายแผนที่เต็มจอ");
      setTimeout(() => state.gisMap.invalidateSize(), 50);
    };

    btn.addEventListener("click", () => {
      const on = !card.classList.contains("is-fullscreen");
      if (on) card.requestFullscreen?.().catch(() => {});
      else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      apply(on);
    });
    // ออกด้วย Esc / ปุ่มของเบราว์เซอร์
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement && card.classList.contains("is-fullscreen")) apply(false);
    });
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && !document.fullscreenElement && card.classList.contains("is-fullscreen")) apply(false);
    });
  }

  // 2. เส้นท่อจากแอปสำรวจท่อ (แอปเจ้าหน้าที่ → สำรวจท่อ) และที่วาดบนแผนที่นี้ — ยังไม่มี = ไม่มีเส้นท่อบนแผนที่
  // ระหว่างวาด: ซ่อนเส้นที่กำลังแก้ และปิดการคลิกเส้นอื่น เพื่อให้คลิกปักจุดทับแนวท่อเดิมได้
  function renderPipeLayer() {
    if (!state.gisLayers) return;
    state.gisLayers.pipes.clearLayers();
    const drawing = TKTPipeDraw.current();
    const lines = TKTPipeSurvey.getLines().filter(l => !drawing || l.id !== drawing.id);
    const view = { hiddenTypes: new Set(mapVis.hiddenTypes), lineFilter: l => TKTPlants.visible(l), lineColor: (l, c) => TKTPlants.color(l, c) };
    // จุดกลมบนเส้นท่อแสดงเฉพาะตอนวาด/แก้เส้นท่อ · ระหว่างวางวาล์วปิด popup เส้นท่อ เพื่อให้คลิกบนท่อได้
    const placing = !!(window.TKTValves && TKTValves.editing());
    TKTPipeSurvey.drawLines(state.gisLayers.pipes, lines, drawing ? { interactive: false, ...view } : placing ? { interactive: false, noPoints: true, ...view } : {
      ...view,
      noPoints: true,
      popupExtra: l => `<br><button type="button" class="layer-btn popup-edit" data-edit-line="${l.id}"><i class="fas fa-pen"></i> แก้ไขเส้นนี้</button>`
    });
    if (window.TKTValves) TKTValves.render();
    renderMapLegend();
    renderPlantBar();
    renderPlantSummary();
  }

  // ----- เลือกดูโรงผลิต (ปุ่ม "ทั้งหมด" / โรงใดโรงหนึ่ง) + เลือกสีตามโรง/ชนิดท่อ -----
  const fmtLenShort = m => (m >= 1000 ? (m / 1000).toFixed(2) + " กม." : Math.round(m) + " ม.");
  function plantStats() { return TKTPlants.stats(TKTPipeSurvey.getLines(), l => TKTPipeSurvey.lengthM(l.points)); }
  function renderPlantBar() {
    const bar = document.getElementById("plantBar");
    if (!bar) return;
    const st = plantStats(), cur = TKTPlants.mode(), total = TKTPipeSurvey.getLines().length;
    const btn = (id, label, color, count) => `<button type="button" class="plant-btn${cur === id ? " is-on" : ""}" data-plant-pick="${id}" aria-pressed="${cur === id}" style="--c:${color}">
      <span class="plant-dot"></span>${label}<span class="plant-count">${count}</span></button>`;
    bar.innerHTML = btn("all", "ทั้งหมด", "#0d3b66", total) +
      TKTPlants.PLANTS.map(p => btn(p.id, p.short, p.color, st[p.id].count)).join("") +
      (st.none.count ? btn("none", "ไม่ระบุโรง", TKTPlants.NONE.color, st.none.count) : "") +
      `<span class="plant-color-seg" role="radiogroup" aria-label="ระบายสีเส้นท่อตาม">
        <span class="plant-seg-label">สีตาม</span>
        <button type="button" role="radio" data-color-by="type" aria-checked="${TKTPlants.colorBy() === "type"}">ชนิดท่อ</button>
        <button type="button" role="radio" data-color-by="plant" aria-checked="${TKTPlants.colorBy() === "plant"}">โรงผลิต</button>
      </span>`;
  }
  function fitToVisibleLines() {
    const pts = TKTPlants.visibleLines(TKTPipeSurvey.getLines()).flatMap(l => l.points.map(p => [p.lat, p.lng]));
    if (pts.length && state.gisMap) state.gisMap.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 18 });
  }
  function initPlantBar() {
    const bar = document.getElementById("plantBar");
    if (!bar) return;
    bar.addEventListener("click", e => {
      const pick = e.target.closest("[data-plant-pick]"), cb = e.target.closest("[data-color-by]");
      if (pick) {
        const id = pick.getAttribute("data-plant-pick");
        if (id === "all") TKTPlants.showAll(); else TKTPlants.solo(id);
        fitToVisibleLines();
      } else if (cb) TKTPlants.setColorBy(cb.getAttribute("data-color-by"));
    });
    // แถบเลื่อนซ้าย-ขวาแถวเดียว: ทำขอบจางด้านที่ยังมีปุ่มซ่อนอยู่ ให้รู้ว่าปัดดูต่อได้
    const edges = () => {
      const max = bar.scrollWidth - bar.clientWidth;
      bar.classList.toggle("more-right", bar.scrollLeft < max - 2);
      bar.classList.toggle("more-left", bar.scrollLeft > 2);
    };
    bar.addEventListener("scroll", edges, { passive: true });
    window.addEventListener("resize", edges);
    new MutationObserver(edges).observe(bar, { childList: true, subtree: true });
    edges();
    TKTPlants.onChange(renderPipeLayer);
  }
  // สรุปโรงผลิต 5 โรงในแผงด้านข้าง
  function renderPlantSummary() {
    const el = document.getElementById("plantSummary");
    if (!el) return;
    const st = plantStats(), all = [...TKTPlants.PLANTS, ...(st.none.count ? [TKTPlants.NONE] : [])];
    el.innerHTML = `<h4><i class="fas fa-industry"></i> โรงผลิตน้ำประปา (5 โรง)</h4>
      <div class="plant-sum-list">${all.map(p => `
        <button type="button" class="plant-sum-row" data-plant-pick="${p.id}" style="--c:${p.color}" title="ดูเฉพาะ ${p.name}">
          <span class="plant-dot"></span><strong>${p.name}</strong>
          <span>${st[p.id].count} เส้น · ${st[p.id].count ? fmtLenShort(st[p.id].length) : "ยังไม่มีข้อมูลท่อ"}</span>
        </button>`).join("")}</div>`;
    el.onclick = e => { const b = e.target.closest("[data-plant-pick]"); if (b) { TKTPlants.solo(b.getAttribute("data-plant-pick")); fitToVisibleLines(); } };
  }

  // 3. Household Meter Markers
  const escH = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // จุดมิเตอร์ที่เจ้าหน้าที่บันทึกพิกัด: เขียว = จดรอบนี้แล้ว · ฟ้า = ยังไม่จดรอบนี้ · กดจุดดูข้อมูล (ชื่อ ค่าจดล่าสุด พิกัด ผู้บันทึก)
  function drawGeoMeters() {
    const period = TKTBilling.periodOf(), all = TKTReadings.all();
    state.geoMarkers = {};
    TKTMeterGeo.all().forEach(g => {
      const mine = all.filter(r => r.memberCode === g.memberCode && !r.baseline).sort((a, b) => (a.period < b.period ? 1 : -1));
      const last = mine[0], doneNow = Boolean(all.find(r => r.memberCode === g.memberCode && r.period === period.key));
      const label = last ? TKTBilling.periodOf(new Date(last.period + "-15")).label : "";
      const marker = L.circleMarker([g.lat, g.lng], { radius: 7, fillColor: doneNow ? "#10b981" : "#0ea5e9", color: "#ffffff", weight: 2, opacity: 1, fillOpacity: 0.95, className: "meter-geo-dot" }).addTo(state.gisLayers.meters);
      marker.bindPopup(`<div style="font-family:Prompt; font-size:12px; min-width:210px">
        <strong style="color:#0d3b66">${escH(g.memberName || g.memberCode)}</strong> (${escH(g.memberCode)})<br>
        ${escH([(window.TKTRegistry && TKTRegistry.byCode(g.memberCode) ? TKTRegistry.addressOf(TKTRegistry.byCode(g.memberCode)) : [g.houseNo, g.villageNo ? "ม." + g.villageNo : ""].filter(Boolean).join(" ")), g.meterNo ? "มิเตอร์ " + g.meterNo : ""].filter(Boolean).join(" · "))}<br>
        ${last ? `ค่าจดล่าสุด: <b>${Number(last.reading).toLocaleString("th-TH")} ลบ.ม.</b> (${escH(label)}) · ใช้ ${Number(last.usage).toLocaleString("th-TH")} ลบ.ม. · ฿${Number(last.total).toLocaleString("th-TH", { minimumFractionDigits: 2 })}` : "ยังไม่มีบันทึกการจดมิเตอร์"}<br>
        <span style="color:${doneNow ? "#047857" : "#0369a1"}">${doneNow ? "● จดรอบนี้แล้ว" : "● ยังไม่จดรอบนี้"}</span><br>
        พิกัด ${g.lat.toFixed(6)}, ${g.lng.toFixed(6)}${g.acc ? " (±" + g.acc + " ม.)" : ""}<br>
        บันทึก ${escH(new Date(g.at).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }))}${g.by ? " โดย " + escH(g.by) : ""}${g.source === "map_pick" ? " · ปักหมุดบนแผนที่" : ""}${g.prev ? '<br><span style="color:#b45309">เคยทับพิกัดเดิม (' + escH(new Date(g.prev.at).toLocaleDateString("th-TH")) + ")</span>" : ""}<br>
        <a href="https://www.google.com/maps?q=${g.lat},${g.lng}" target="_blank" rel="noopener">เปิดใน Google Maps</a>
        ${window.TKTRegistry ? `<button type="button" class="reg-pop-btn" data-reg-detail="${escH(g.memberCode)}"><i class="fas fa-id-card"></i> ดูรายละเอียดผู้ใช้น้ำ</button>` : ""}
        ${window.TKTRegistry && canEditGeo() ? `<button type="button" class="reg-pop-btn alt" data-geo-move="${escH(g.memberCode)}"><i class="fas fa-location-crosshairs"></i> ย้ายพิกัดมิเตอร์</button>` : ""}
      </div>`);
      state.geoMarkers[g.memberCode] = marker;
      // ผูกที่กรอบ popup (ไม่ผูกที่ปุ่ม): Leaflet เขียนเนื้อหาใหม่ทุกครั้งที่ openPopup() ซ้ำ ปุ่มเดิมจึงหาย
      marker.on("popupopen", e => {
        const el = e.popup.getElement();
        if (!el || el.dataset.regBound) return;
        el.dataset.regBound = "1";
        el.addEventListener("click", ev => {
          const b = ev.target.closest("[data-reg-detail]"), mv = ev.target.closest("[data-geo-move]");
          if (b) TKTRegistry.openDetail(b.getAttribute("data-reg-detail"), { actions: geoActions(b.getAttribute("data-reg-detail")) });
          else if (mv) startGeoPick(mv.getAttribute("data-geo-move"));
        });
      });
    });
  }

  // ค้นหาผู้ใช้น้ำบนแผนที่: เลือกผลลัพธ์ → บินไปที่จุดมิเตอร์แล้วเปิด popup (ถ้ามีพิกัด) · ไม่มีพิกัด → เปิดหน้ารายละเอียด
  function initMapSearch() {
    const input = document.getElementById("mapSearchInput"), box = document.getElementById("mapSearchResults"), listBtn = document.getElementById("regListBtn");
    if (!input || !box || !window.TKTRegistry) return;
    TKTRegistry.ensureStyle();
    let hits = [], act = -1, timer;
    const close = () => { box.hidden = true; act = -1; };
    const locate = c => {
      close();
      const g = TKTMeterGeo.get(c.memberCode);
      if (!g) { if (canEditGeo()) startGeoPick(c.memberCode); else TKTRegistry.openDetail(c.memberCode); return; }   // ยังไม่มีพิกัด: เริ่มปักหมุดเลย (ดูรายละเอียดได้จากปุ่ม "รายละเอียด")
      if (!mapVis.meters) setMetersVisible(true);
      const map = state.gisMap, open = () => { const m = state.geoMarkers && state.geoMarkers[c.memberCode]; if (m && !m.isPopupOpen()) m.openPopup(); };
      map.once("moveend", open);
      map.flyTo([g.lat, g.lng], Math.max(map.getZoom(), 19), { duration: 0.8 });
      setTimeout(() => { map.off("moveend", open); open(); }, 1500);   // เผื่อไม่ต้องเลื่อน (อยู่ตำแหน่งเดิม) แล้ว moveend ไม่ยิง
    };
    const paint = () => {
      const q = input.value.trim();
      if (!q) { close(); return; }
      hits = TKTRegistry.search(q, { limit: 12 });
      box.innerHTML = hits.length ? hits.map((c, i) => {
        const has = !!TKTMeterGeo.get(c.memberCode);
        return `<div class="reg-res${i === act ? " act" : ""}" role="option" data-i="${i}">
          <span><b>${escH(c.fullName)}</b> · ${escH(c.memberCode)}<small>${escH(TKTRegistry.addressOf(c) || "–")} · มาตร ${escH(c.meterNo || "–")}</small></span>
          <span style="display:flex;gap:6px;align-items:center"><span class="reg-tag ${has ? "ok" : "no"}">${has ? "มีพิกัด" : "ไม่มีพิกัด"}</span>${canEditGeo() ? `<button type="button" class="reg-info pick" data-pick="${i}">${has ? "ย้ายพิกัด" : "ปักหมุด"}</button>` : ""}<button type="button" class="reg-info" data-info="${i}">รายละเอียด</button></span></div>`;
      }).join("") : `<div class="reg-empty">ไม่พบผู้ใช้น้ำที่ตรงกับ "${escH(q)}"</div>`;
      box.hidden = false;
    };
    input.addEventListener("input", () => { clearTimeout(timer); act = -1; timer = setTimeout(paint, 120); });
    input.addEventListener("focus", () => { if (input.value.trim()) paint(); });
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") { close(); return; }
      if (box.hidden || !hits.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); act = (act + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; paint(); }
      else if (e.key === "Enter") { e.preventDefault(); locate(hits[act >= 0 ? act : 0]); }
    });
    box.addEventListener("mousedown", e => e.preventDefault());   // กดผลลัพธ์แล้วช่องค้นหาไม่เสียโฟกัสก่อน
    box.addEventListener("click", e => {
      const info = e.target.closest("[data-info]"), pick = e.target.closest("[data-pick]"), row = e.target.closest("[data-i]");
      if (pick) { close(); startGeoPick(hits[Number(pick.getAttribute("data-pick"))].memberCode); }
      else if (info) { close(); const code = hits[Number(info.getAttribute("data-info"))].memberCode; TKTRegistry.openDetail(code, { actions: geoActions(code) }); }
      else if (row) locate(hits[Number(row.getAttribute("data-i"))]);
    });
    document.addEventListener("click", e => { if (!e.target.closest("#mapSearch")) close(); });
    if (listBtn) listBtn.addEventListener("click", () => TKTRegistry.openList());
  }

  // ปักหมุดพิกัดมิเตอร์บนแผนที่แดชบอร์ด — ไว้ใส่พิกัดที่รู้อยู่แล้วจากหน้าจอคอม โดยไม่ต้องลงพื้นที่:
  //   คลิกตำแหน่งบนแผนที่ดาวเทียม · ลากหมุดปรับ · หรือวางพิกัด "ละติจูด, ลองจิจูด" (คัดลอกจาก Google Maps ได้) → "บันทึกพิกัด"
  //   บันทึกที่เดียวกับพิกัด GPS ของแอปเจ้าหน้าที่ (TKTMeterGeo) ติดป้าย source="map_pick" · เฉพาะผู้พัฒนาระบบ/ฝ่ายจัดเก็บ (เซิร์ฟเวอร์ตรวจสิทธิ์อีกชั้น)
  // function (ไม่ใช่ const): ถูกเรียกตอนวาดจุดมิเตอร์ ซึ่งอาจเกิดก่อนบรรทัดนี้ทำงาน (กัน TDZ)
  function canEditGeo() { const u = window.TKTAuth && TKTAuth.getUser(); return !!u && (u.role === "admin" || u.role === "collector"); }
  function geoActions(code) { return canEditGeo() ? [{ label: TKTMeterGeo.get(code) ? "ย้ายพิกัดบนแผนที่" : "ปักหมุดพิกัดบนแผนที่", run: c => startGeoPick(c.memberCode) }] : []; }
  let geoPick = null;   // { member, pin, lat, lng, bar, onClick, onKey }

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

  function stopGeoPick() {
    if (!geoPick) return;
    const map = state.gisMap;
    if (map) { map.off("click", geoPick.onClick); if (map.hasLayer(geoPick.pin)) map.removeLayer(geoPick.pin); map.getContainer().style.cursor = ""; }
    document.removeEventListener("keydown", geoPick.onKey, true);
    geoPick.bar.remove();
    geoPick = null;
  }

  function startGeoPick(code) {
    const m = window.TKTRegistry && TKTRegistry.byCode(code), map = state.gisMap;
    if (!m || !map) return;
    if (!canEditGeo()) { alert("บัญชีนี้บันทึกพิกัดมิเตอร์ไม่ได้ (ต้องเป็นผู้พัฒนาระบบหรือฝ่ายจัดเก็บ)"); return; }
    if (window.TKTAreas && TKTAreas.drawing()) { alert("ปิดโหมดวาดพื้นที่หมู่บ้านก่อน แล้วค่อยปักหมุดพิกัดมิเตอร์"); return; }
    if (window.TKTValves && TKTValves.editing()) { alert("ปิดแถบวาล์วน้ำก่อน แล้วค่อยปักหมุดพิกัดมิเตอร์"); return; }
    const drawBar = document.getElementById("drawBar");
    if (drawBar && !drawBar.hidden) { alert("ปิดโหมดวาดเส้นท่อก่อน แล้วค่อยปักหมุดพิกัดมิเตอร์"); return; }
    stopGeoPick();
    if (!mapVis.meters) setMetersVisible(true);
    const old = TKTMeterGeo.get(code);

    const bar = document.createElement("div");
    bar.id = "geoPickBar";
    bar.className = "geo-pick-bar";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "ปักหมุดพิกัดมิเตอร์");
    bar.innerHTML = `<div class="geo-pick-who"><i class="fas fa-location-dot" aria-hidden="true"></i> <b>ปักหมุดพิกัดมิเตอร์</b> — ${escH(m.fullName)} · ${escH(m.memberCode)}<small>${escH(TKTRegistry.addressOf(m) || "–")}${old ? " · มีพิกัดเดิมอยู่แล้ว (ย้ายได้)" : ""}</small></div>
      <div class="geo-pick-row">
        <span class="geo-pick-hint" id="geoPickHint" role="status">คลิกตำแหน่งมิเตอร์บนแผนที่ หรือวางพิกัดในช่องขวา</span>
        <input type="text" id="geoPickInput" class="geo-pick-input" placeholder="วางพิกัด เช่น 16.9386, 103.2494" autocomplete="off" aria-label="พิกัด ละติจูด ลองจิจูด">
        <button type="button" class="layer-btn" id="geoPickGo">ไปที่พิกัด</button>
        <button type="button" class="layer-btn active" id="geoPickSave" disabled><i class="fas fa-check"></i> บันทึกพิกัด</button>
        <button type="button" class="layer-btn" id="geoPickCancel">ยกเลิก</button>
      </div>`;
    const anchor = document.getElementById("mapSearch") || document.getElementById("gisMap");
    anchor.after(bar);

    const hint = bar.querySelector("#geoPickHint"), saveBtn = bar.querySelector("#geoPickSave"), input = bar.querySelector("#geoPickInput");
    const pin = L.marker([0, 0], { draggable: true, zIndexOffset: 2000, icon: L.divIcon({ className: "geo-pick-pin", html: '<i class="fas fa-location-dot"></i>', iconSize: [34, 34], iconAnchor: [17, 32] }) });
    geoPick = { member: m, pin, lat: null, lng: null, bar };

    const place = (lat, lng, fly) => {
      geoPick.lat = lat; geoPick.lng = lng;
      pin.setLatLng([lat, lng]);
      if (!map.hasLayer(pin)) pin.addTo(map);
      hint.textContent = `พิกัด ${lat.toFixed(6)}, ${lng.toFixed(6)} — ลากหมุดเพื่อปรับ แล้วกด "บันทึกพิกัด"`;
      saveBtn.disabled = false;
      if (fly) map.flyTo([lat, lng], Math.max(map.getZoom(), 19), { duration: 0.6 });
    };
    const go = () => {
      const p = parseLatLng(input.value);
      if (!p) { hint.textContent = 'อ่านพิกัดไม่ได้ — พิมพ์เป็น "ละติจูด, ลองจิจูด" เช่น 16.9386, 103.2494'; return; }
      place(p.lat, p.lng, true);
      if (p.swapped) hint.textContent += " (สลับลำดับ ละติจูด/ลองจิจูด ให้แล้ว)";
    };
    geoPick.onClick = e => place(e.latlng.lat, e.latlng.lng, false);
    geoPick.onKey = e => { if (e.key === "Escape" && !document.querySelector(".reg-ov")) { e.stopPropagation(); stopGeoPick(); } };
    map.on("click", geoPick.onClick);
    document.addEventListener("keydown", geoPick.onKey, true);
    pin.on("dragend", () => { const p = pin.getLatLng(); place(p.lat, p.lng, false); });
    map.getContainer().style.cursor = "crosshair";

    bar.querySelector("#geoPickGo").addEventListener("click", go);
    input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); go(); } });
    input.addEventListener("paste", () => setTimeout(go, 0));
    bar.querySelector("#geoPickCancel").addEventListener("click", stopGeoPick);
    saveBtn.addEventListener("click", saveGeoPick);

    if (old) place(old.lat, old.lng, true);
    else bar.scrollIntoView({ block: "nearest", behavior: "smooth" });
    input.focus();
  }

  function saveGeoPick() {
    if (!geoPick || geoPick.lat == null) return;
    const { member, lat, lng } = geoPick, map = state.gisMap, old = TKTMeterGeo.get(member.memberCode);
    const c = TKTData.gisNetwork.defaultView.center;
    const far = TKTMeterGeo.distanceM({ lat: c[0], lng: c[1] }, { lat, lng });
    if (far > 25000 && !window.confirm(`พิกัดนี้อยู่ห่างจากตัวเมืองท่าคันโทประมาณ ${Math.round(far / 1000)} กม. — ถูกต้องไหม?`)) return;
    if (old) {
      const d = Math.round(TKTMeterGeo.distanceM(old, { lat, lng }));
      if (!window.confirm(`${member.fullName} มีพิกัดอยู่แล้ว${old.by ? " (บันทึกโดย " + old.by + ")" : ""} — พิกัดใหม่ห่างจากเดิม ${d} ม.\n\nทับพิกัดเดิมไหม?`)) return;
    }
    TKTMeterGeo.save(member, { lat, lng, acc: 0, source: "map_pick" });
    stopGeoPick();
    // บินไปที่จุดที่เพิ่งบันทึก แล้วเปิด popup (จุดถูกวาดใหม่หลังบันทึก)
    setTimeout(() => {
      const mk = state.geoMarkers && state.geoMarkers[member.memberCode];
      if (mk) { map.flyTo([lat, lng], Math.max(map.getZoom(), 19), { duration: 0.6 }); mk.openPopup(); }
    }, 150);
  }

  function renderMeterLayer() {
    state.gisLayers.meters.clearLayers();
    drawGeoMeters();
    renderMapLegend();
    if (!TKTData.features.sampleMapData) return;
    TKTData.households.forEach(hh => {
      const anomaly = alertsOn && hh.isAnomaly;
      let iconColor = "#10b981"; // paid
      if (anomaly) iconColor = "#ef4444";
      else if (hh.status === "pending") iconColor = "#3b82f6";
      else if (hh.status === "overdue") iconColor = "#f59e0b";

      const marker = L.circleMarker([hh.lat, hh.lng], {
        radius: anomaly ? 9 : 6,
        fillColor: iconColor,
        color: "#ffffff",
        weight: 2,
        opacity: 1,
        fillOpacity: 0.9
      }).addTo(state.gisLayers.meters);

      marker.bindPopup(`
        <div style="font-family:Prompt; font-size:12px">
          <strong style="color:#0d3b66">${hh.ownerName}</strong> (${hh.userCode})<br>
          มิเตอร์: ${hh.meterNo}<br>
          ใช้น้ำเดือนนี้: <b>${hh.currentUsage} ลบ.ม.</b> (฿${hh.billAmount})<br>
          สถานะ: ${anomaly ? '<span style="color:red">⚠️ ใช้น้ำผิดปกติ</span>' : hh.status}
        </div>
      `);
    });
  }

  // 4. Leak Report Markers
  function renderLeakLayer() {
    state.gisLayers.leaks.clearLayers();
    if (!alertsOn) return;
    TKTData.leakReports.forEach(leak => {
      const leakMarker = L.marker([leak.lat, leak.lng], {
        icon: L.divIcon({
          className: 'custom-leak-icon',
          html: `<div style="background:#dc2626; color:white; width:30px; height:30px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:14px; border:2px solid white; box-shadow:0 0 12px rgba(220,38,38,0.6); animation:pulse-dot 1.5s infinite"><i class="fas fa-tint-slash"></i></div>`
        })
      }).addTo(state.gisLayers.leaks);

      leakMarker.bindPopup(`
        <div style="font-family:Prompt; font-size:12px">
          <strong style="color:#dc2626">🚨 แจ้งท่อแตก: ${leak.id}</strong><br>
          <b>สถานที่:</b> ${leak.locationName}<br>
          <b>ระดับความรุนแรง:</b> ${leak.severityTitle}<br>
          <b>รายละเอียด:</b> ${leak.description}<br>
          <b>ผู้รับผิดชอบ:</b> ${leak.assignedStaffName}
        </div>
      `);
    });
  }

};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tktStartApp);
else tktStartApp();
