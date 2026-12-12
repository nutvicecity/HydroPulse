/**
 * TKT Water Smart System - แถบปุ่มแอปบนหัวเว็บ (แดชบอร์ด · มอนิเตอร์ · ระบบจัดเก็บ …)
 *
 *  - แสดงเฉพาะแอปที่ผู้ใช้คนนั้นเข้าได้ (ตามบทบาท — ตรงกับ PAGE_ROLES ใน tools/local-server.mjs ซึ่งเป็นตัวคุมสิทธิ์จริง
 *    ไฟล์นี้แค่ซ่อนปุ่มที่กดแล้วเข้าไม่ได้) · เพิ่มแอปใหม่ = เติมรายการใน APPS ด้านล่าง
 *  - ผู้ใช้จัดลำดับเองได้: เมาส์ = ลากปุ่ม · จอสัมผัส = กดค้างที่ปุ่มแล้วลาก · คีย์บอร์ด = Alt + ←/→ ที่ปุ่ม
 *    ลำดับผูกกับบัญชี ใช้ได้ทุกเครื่อง (เก็บที่เซิร์ฟเวอร์ GET/PUT /api/prefs/appbar) + จำสำเนาในเครื่องไว้แสดงผลทันที/ใช้ตอนเซิร์ฟเวอร์ติดต่อไม่ได้
 *    ล้างได้จากเมนูบัญชี "คืนลำดับปุ่มแอป"
 *  - ปุ่มเยอะจนแถวเดียวไม่พอ: แถบลงมาเป็นแถวเต็มความกว้างของตัวเองและขึ้นบรรทัดใหม่ — เห็นทุกปุ่มเสมอ ไม่ต้องปัด (วัดอัตโนมัติ ไม่ต้องตั้งค่า)
 *  - ระบบแอดมิน/จัดการผู้ใช้ ไม่อยู่ในแถบนี้ (อยู่ที่เมนูบัญชีเหมือนเดิม)
 *  แอปมือถือที่ build แล้ว (meta tkt-app-mode) ไม่ใช้ไฟล์นี้
 */
(() => {
  if (document.querySelector('meta[name="tkt-app-mode"]')) return;

  // key ห้ามเปลี่ยนหลังใช้งานแล้ว (ใช้เก็บลำดับของผู้ใช้) · ลำดับในรายการนี้ = ลำดับเริ่มต้น
  const APPS = [
    { key: "dashboard", href: "/", icon: "fa-chart-line", label: "แดชบอร์ด", roles: ["admin", "director"], system: "tkt-water" },
    { key: "monitor", href: "/wsp.html", icon: "fa-tower-broadcast", label: "มอนิเตอร์", roles: ["admin", "director"], system: "tkt-water" },
    { key: "collect", href: "/collect.html", icon: "fa-cash-register", label: "ระบบจัดเก็บ", roles: ["admin", "collector", "director"], system: "tkt-collect" },
    { key: "staff", href: "/?app=staff", icon: "fa-mobile-screen-button", label: "แอปเจ้าหน้าที่", roles: ["admin", "collector"], system: "tkt-collect", local: true },   // เว็บแอปจดมิเตอร์สำหรับมือถือ (ติดตั้งลงหน้าจอหลักได้)
    { key: "smartwork", href: "/smartwork/", icon: "fa-user-clock", label: "SmartWork", roles: ["admin"], system: "smartwork", local: true },   // เว็บแอปบันทึกเวลาเข้างาน (web/smartwork/) เฉพาะแอดมิน
    { key: "toenews", href: "/toenews/", icon: "fa-newspaper", label: "Khanthonews", roles: ["admin"], system: "khanthonews", local: true },   // แดชบอร์ดบอทไลน์ประชาสัมพันธ์ (web/toenews/) เฉพาะแอดมิน
    { key: "ecopaw", href: "/ecopaw/", icon: "fa-paw", label: "EcoPaw", roles: ["admin"], system: "ecopaw" },   // EcoPaw งานควบคุมโรค (web/ecopaw/ ต้นแบบ) อยู่ใต้ระบบประปา (/water/ecopaw/ บน www)
    { key: "outsource", href: "/outsource/", icon: "fa-print", label: "OutSource Pro", roles: ["admin"], system: "outsource" },
    { key: "infra", href: "/infra/", icon: "fa-road", label: "TKT Infra", roles: ["admin"], system: "infra" }   // พิมพ์เอกสารจ้างเหมาบริการ (web/outsource/)
  ];
  // window.TKT_APP_ORIGIN: หน้าที่เปิดผ่านชื่ออื่น (เช่น www) ตั้งไว้เพื่อให้ปุ่มแอปประปาชี้ไปที่เซิร์ฟเวอร์ประปา · local:true = แอปที่อยู่บนชื่อเดียวกับหน้านี้
  const HOLD_MS = 350;      // จอสัมผัส: กดค้างเท่านี้ถึงเริ่มลาก (ก่อนหน้านั้นคือการปัดเลื่อนแถบ)
  const MOVE_PX = 6;        // เมาส์: ขยับเกินนี้ถึงนับเป็นการลาก (ไม่ใช่การคลิก)
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* โหมดส่วนตัว/เต็ม: ใช้ต่อได้ แต่ลำดับไม่ถูกจำ */ } },
    del: k => { try { localStorage.removeItem(k); } catch (e) { /* ไม่สำคัญ */ } }
  };

  // ลิงก์ของแต่ละแอป: SmartWork/Khanthonews อยู่ที่ราก · ระบบประปาอยู่ใต้ /water เมื่อเปิดผ่าน www (หรืออยู่ที่รากบน water.thakhantho.com)
  const hrefOf = a => a.local ? a.href : (window.TKT_APP_ORIGIN || "") + (window.TKT_APP_ORIGIN ? "" : (window.TKT_WATER_BASE || "")) + a.href;
  const currentKey = () => {
    const path = location.pathname.slice((window.TKT_BASE || "").length).replace(/\/index\.html$/, "/") || "/";
    const staff = new URLSearchParams(location.search).get("app") === "staff";
    if (path === "/" && staff) return null;   // แอปเจ้าหน้าที่บนเว็บ ไม่อยู่ในแถบนี้
    return (APPS.find(a => a.href === path) || {}).key || null;
  };

  function mount(user) {
    const header = document.querySelector(".top-navbar");
    if (!header) return;
    const orderKey = `tkt.appbar.order.v1:${user.id || user.username}`;
    // เซิร์ฟเวอร์ล็อกอินกลางส่ง user.systems มาด้วย = แสดงตามสิทธิ์ "ระบบ" ที่ผู้ดูแลติ๊กให้ (แอดมินเห็นทุกแอป) · โหมดในเครื่องไม่มี systems = ใช้บทบาทเหมือนเดิม
    const canSee = a => user.role === "admin" || (Array.isArray(user.systems) ? user.role !== "user" && user.systems.includes(a.system) : a.roles.includes(user.role));
    const visible = APPS.filter(canSee);
    if (!visible.length) return;

    const savedOrder = () => { try { const o = JSON.parse(store.get(orderKey) || "[]"); return Array.isArray(o) ? o : []; } catch (e) { return []; } };
    const ordered = () => {
      const saved = savedOrder();
      const rank = a => { const i = saved.indexOf(a.key); return i < 0 ? 1000 + APPS.indexOf(a) : i; };   // แอปใหม่ที่ยังไม่เคยจัด ไปต่อท้ายตามลำดับเริ่มต้น
      return [...visible].sort((a, b) => rank(a) - rank(b));
    };

    // ใช้ตัวครอบเดิมถ้ามี (index/wsp) ไม่งั้นสร้างใหม่ต่อจากโลโก้ (collect)
    let bar = header.querySelector(".view-switcher-container");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "view-switcher-container";
      const brand = header.querySelector(".brand-container");
      if (brand) brand.after(bar); else header.prepend(bar);
    }
    bar.classList.add("appbar");
    bar.setAttribute("role", "navigation");
    bar.setAttribute("aria-label", "แอปของฉัน");
    const here = currentKey();
    bar.innerHTML = ordered().map(a =>
      `<a class="view-btn${a.key === here ? " active" : ""}" href="${esc(hrefOf(a))}" data-app="${esc(a.key)}"${a.key === here ? ' aria-current="page"' : ""} title="${esc(a.label)} — ลากเพื่อจัดลำดับ"><i class="fas ${esc(a.icon)}"></i> <span>${esc(a.label)}</span></a>`).join("");

    const items = () => [...bar.querySelectorAll("a.view-btn")];
    // ---- ลำดับตามบัญชี: เซิร์ฟเวอร์เป็นหลัก · สำเนาในเครื่อง (localStorage) แสดงผลทันทีและใช้ตอนออฟไลน์ ----
    const remote = async (method, body) => {
      const r = await fetch("/api/prefs/appbar", { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    };
    let pushTimer = null;
    const pushRemote = order => { clearTimeout(pushTimer); pushTimer = setTimeout(() => remote("PUT", { order }).catch(() => { /* ส่งไม่ได้: สำเนาในเครื่องยังอยู่ ครั้งหน้าจะลองใหม่ตอนเปลี่ยนลำดับ */ }), 400); };
    const save = () => { const o = items().map(a => a.dataset.app); store.set(orderKey, JSON.stringify(o)); pushRemote(o); };
    const applyOrder = () => {
      if (drag && drag.on) return;   // กำลังลากอยู่ ไม่สลับใต้นิ้ว
      const by = Object.fromEntries(items().map(a => [a.dataset.app, a]));
      ordered().forEach(a => by[a.key] && bar.appendChild(by[a.key]));
      edges();
    };
    const pull = async () => {
      try {
        const { order } = await remote("GET");
        if (order) { store.set(orderKey, JSON.stringify(order)); applyOrder(); }   // มีลำดับที่เซิร์ฟเวอร์ = ใช้ตามนั้น (ตามบัญชีข้ามเครื่อง)
        else { const local = savedOrder(); if (local.length) pushRemote(local); }   // เครื่องนี้เคยจัดไว้แต่เซิร์ฟเวอร์ยังไม่มี → ส่งขึ้นไป
      } catch (e) { /* ติดต่อเซิร์ฟเวอร์ไม่ได้: ใช้สำเนาในเครื่อง */ }
    };

    // ---- เงาขอบเมื่อแถบยาวกว่าที่เห็น (ปัดซ้าย-ขวาได้) ----
    // ---- ปุ่มเยอะ: ถ้าแถวเดียวไม่พอ → ขึ้นบรรทัดใหม่เต็มความกว้าง (วัดจากสถานะแถวเดียวทุกครั้ง ไม่ค้างค่าเก่า) ----
    const fit = () => {
      if (drag && drag.on) return;
      bar.classList.remove("wrapall");
      if (bar.scrollWidth > bar.clientWidth + 1) bar.classList.add("wrapall");
      edges();
    };
    let fitRaf = 0;
    const fitSoon = () => { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(fit); };
    if (window.ResizeObserver) new ResizeObserver(fitSoon).observe(header); else addEventListener("resize", fitSoon);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSoon);
    addEventListener("load", fitSoon);

    const edges = () => {
      bar.classList.toggle("can-left", bar.scrollLeft > 2);
      bar.classList.toggle("can-right", bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 2);
    };
    bar.addEventListener("scroll", edges, { passive: true });
    addEventListener("resize", edges);
    requestAnimationFrame(() => { fitSoon(); bar.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "nearest" }); });

    // ---- กดปุ่มที่กำลังเปิดอยู่ = ไม่โหลดซ้ำ ----
    bar.addEventListener("click", e => {
      if (suppressClick) { e.preventDefault(); e.stopPropagation(); return; }
      const a = e.target.closest("a.view-btn");
      if (a && a.classList.contains("active")) e.preventDefault();
    }, true);

    // ---- ลากจัดลำดับ (เมาส์/นิ้ว) ----
    let suppressClick = false, drag = null;
    const startDrag = () => {
      drag.on = true;
      drag.el.classList.add("dragging");
      bar.classList.add("is-dragging");
      try { drag.el.setPointerCapture(drag.id); } catch (e) { /* บางเบราว์เซอร์ไม่รองรับ */ }
      if (navigator.vibrate) navigator.vibrate(12);
    };
    const endDrag = cancel => {
      if (!drag) return;
      clearTimeout(drag.timer);
      const was = drag.on;
      drag.el.classList.remove("dragging");
      bar.classList.remove("is-dragging");
      try { drag.el.releasePointerCapture(drag.id); } catch (e) { /* ไม่เป็นไร */ }
      drag = null;
      if (was) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); if (!cancel) save(); }
    };
    bar.addEventListener("dragstart", e => e.preventDefault());   // ลิงก์ลากไปวางที่อื่นแบบเดิมของเบราว์เซอร์ ไม่ต้องการ
    bar.addEventListener("pointerdown", e => {
      const el = e.target.closest("a.view-btn");
      if (!el || (e.pointerType === "mouse" && e.button !== 0)) return;
      drag = { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, touch: e.pointerType !== "mouse", on: false, timer: null };
      if (drag.touch) drag.timer = setTimeout(() => { if (drag) startDrag(); }, HOLD_MS);
    });
    bar.addEventListener("pointermove", e => {
      if (!drag || e.pointerId !== drag.id) return;
      const moved = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
      if (!drag.on) {
        if (drag.touch) { if (moved > MOVE_PX * 1.5) { clearTimeout(drag.timer); drag = null; } return; }   // นิ้วขยับก่อนกดค้าง = ปัดเลื่อนแถบ
        if (moved > MOVE_PX) startDrag(); else return;
      }
      e.preventDefault();
      // เลื่อนแถบเองเมื่อลากชิดขอบ
      const r = bar.getBoundingClientRect();
      if (e.clientX < r.left + 28) bar.scrollLeft -= 10; else if (e.clientX > r.right - 28) bar.scrollLeft += 10;
      // สลับตำแหน่งกับปุ่มที่ชี้อยู่
      for (const other of items()) {
        if (other === drag.el) continue;
        const b = other.getBoundingClientRect();
        const wrapped = bar.classList.contains("wrapall");   // หลายแถว: ต้องดูทั้งแนวนอนและแนวตั้ง
        if (e.clientX > b.left && e.clientX < b.right && (!wrapped || (e.clientY > b.top && e.clientY < b.bottom))) {
          const mine = items().indexOf(drag.el), theirs = items().indexOf(other);
          bar.insertBefore(drag.el, mine < theirs ? other.nextSibling : other);   // ลากไปขวา = วางหลังปุ่มนั้น · ลากไปซ้าย = วางก่อน
          break;
        }
      }
    });
    // ขณะลากด้วยนิ้ว ห้ามเบราว์เซอร์เลื่อนหน้า/แถบ
    bar.addEventListener("touchmove", e => { if (drag && drag.on) e.preventDefault(); }, { passive: false });
    bar.addEventListener("pointerup", e => { if (drag && e.pointerId === drag.id) endDrag(false); });
    bar.addEventListener("pointercancel", e => { if (drag && e.pointerId === drag.id) endDrag(true); });
    bar.addEventListener("contextmenu", e => { if (drag && drag.touch) e.preventDefault(); });   // กดค้างบนมือถือไม่ให้เมนูคลิกขวา/ดูตัวอย่างลิงก์เด้ง

    // ---- คีย์บอร์ด: Alt + ←/→ ----
    bar.addEventListener("keydown", e => {
      const a = e.target.closest("a.view-btn");
      if (!a || !e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      const list = items(), i = list.indexOf(a), j = i + (e.key === "ArrowLeft" ? -1 : 1);
      if (j < 0 || j >= list.length) return;
      bar.insertBefore(a, e.key === "ArrowLeft" ? list[j] : list[j].nextSibling);
      a.focus(); save(); edges();
    });

    // ---- เมนูบัญชี: คืนลำดับเริ่มต้น ----
    const menu = document.getElementById("authMenuList");
    if (menu && !menu.querySelector("[data-appbar-reset]")) {
      const btn = document.createElement("button");
      btn.type = "button"; btn.dataset.appbarReset = "1";
      btn.innerHTML = '<i class="fas fa-arrow-rotate-left"></i> คืนลำดับปุ่มแอป';
      btn.addEventListener("click", () => {
        store.del(orderKey);
        pushRemote([]);   // ว่าง = ลบลำดับที่เซิร์ฟเวอร์ → กลับไปลำดับเริ่มต้นทุกเครื่อง
        const by = Object.fromEntries(items().map(a => [a.dataset.app, a]));
        visible.forEach(a => by[a.key] && bar.appendChild(by[a.key]));   // ลำดับเริ่มต้น = ลำดับใน APPS
        edges();
      });
      const first = menu.querySelector('[data-auth="password"]');
      menu.insertBefore(btn, first || null);
    }

    pull();   // ดึงลำดับตามบัญชีจากเซิร์ฟเวอร์ (ถ้ามี) มาจัดเรียงทับ
  }

  const go = () => (window.TKTAuth ? window.TKTAuth.ready(mount) : null);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
})();
