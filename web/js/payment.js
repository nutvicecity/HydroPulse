/**
 * TKT Water Smart System - รับชำระค่าน้ำด้วย Thai QR
 *
 * บัญชีรับเงิน (Admin → "รับชำระค่าน้ำ"):
 *   promptpay  ทดสอบด้วยบัญชีส่วนตัวระหว่างกองคลังยื่นขอ Biller ID — QR ไม่มีเลขอ้างอิง เจ้าหน้าที่ตรวจยอดในแอปธนาคารแล้วกดยืนยัน
 *   biller     Bill Payment ของเทศบาล — Ref1 = เลขผู้ใช้น้ำ, Ref2 = ปี พ.ศ.+เดือนของรอบบิล
 *              (ตัดยอดอัตโนมัติได้เมื่อมี server รับผลการชำระจากธนาคาร — ยังไม่ได้ทำ ใช้ยืนยันด้วยมือไปก่อน)
 *
 * สถานะบิล: pending (รอชำระ) → notified (ผู้ใช้กด "โอนแล้ว" รอตรวจสอบ) → paid (เจ้าหน้าที่ยืนยัน)
 *
 * ที่เก็บ: เซิร์ฟเวอร์ชั่วคราว (tools/local-server.mjs → data/payment-settings.json, data/payments.json)
 * เพื่อให้คอมและมือถือในวง LAN เห็นชุดเดียวกัน · เซิร์ฟเวอร์ปิด = เก็บในเบราว์เซอร์นี้ แล้วรวมกันเมื่อเปิดใหม่
 * เลขบัญชีไม่อยู่ในโค้ด/git
 */

window.TKTPayment = (() => {
  const API = (window.TKTConfig ? TKTConfig.base() : (location.protocol === "file:" ? "http://localhost:8787" : "")) + "/api/doc/";
  const LS_SETTINGS = "tkt.payment.settings.v1";
  const LS_LEDGER = "tkt.payment.ledger.v1";
  const TEST_AMOUNT = 1;

  const $ = id => document.getElementById(id);
  const Q = () => TKTThaiQR;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const baht = n => Number(n).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const now = () => new Date().toISOString();

  let settings = load(LS_SETTINGS, null) || { mode: "promptpay", promptpayId: "", billerId: "", payeeName: "", updatedAt: "" };
  let ledger = load(LS_LEDGER, {});   // "<ref1>-<ref2>" → { ref1, ref2, householdId, amount, status, updatedAt, notifiedAt?, paidAt? }
  let online = false;
  let getHousehold = () => null;
  let currentQr = null;
  const listeners = [];

  function load(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function store(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* โหมดส่วนตัว */ }
  }
  const changed = () => listeners.forEach(cb => cb());

  // ---------------------------------------------------------------------------
  // เซิร์ฟเวอร์ชั่วคราว
  // ---------------------------------------------------------------------------
  async function getDoc(name) {
    const res = await fetch(API + name, { cache: "no-store" });
    const out = await res.json();
    if (!out.ok) throw new Error(out.error);
    return out.data;
  }
  async function putDoc(name, data) {
    const res = await fetch(API + name, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data }) });
    const out = await res.json().catch(() => ({ ok: false }));
    if (!out.ok) throw Object.assign(new Error(out.error || "save failed"), { status: res.status });
  }

  // รายการเดียวกันใช้ฉบับที่แก้ล่าสุด (คอมยืนยันรับเงิน + มือถือแจ้งโอน ไม่ทับกัน)
  function mergeLedger(a, b) {
    const out = { ...a };
    Object.entries(b || {}).forEach(([k, v]) => { if (!out[k] || (v.updatedAt || "") > (out[k].updatedAt || "")) out[k] = v; });
    return out;
  }

  async function sync() {
    // ดึงแยกกัน: ผู้ใช้น้ำ (แอปมือถือ) อ่านได้แค่บัญชีรับเงินเพื่อสร้าง QR — สมุดรับชำระเป็นของเจ้าหน้าที่ (403) ต้องไม่ทำให้ QR ใช้ไม่ได้
    const [s, l] = await Promise.allSettled([getDoc("payment-settings"), getDoc("payments")]);
    online = s.status === "fulfilled" || l.status === "fulfilled";
    if (s.status === "fulfilled") {
      const srvSettings = s.value;
      if (srvSettings && (srvSettings.updatedAt || "") >= (settings.updatedAt || "")) settings = srvSettings;
      else if (settings.updatedAt) await putDoc("payment-settings", settings).catch(() => {});
    }
    if (l.status === "fulfilled") {
      try {
        const srvLedger = l.value;
        const merged = mergeLedger(srvLedger || {}, ledger);
        ledger = merged;
        if (JSON.stringify(merged) !== JSON.stringify(srvLedger || {})) await putDoc("payments", merged);
      } catch (e) {
        online = false;
      }
    }
    store(LS_SETTINGS, settings);
    store(LS_LEDGER, ledger);
    changed();
  }

  // อ่านของล่าสุดจากเซิร์ฟเวอร์ก่อนเขียน เพื่อไม่ทับรายการที่อีกเครื่องเพิ่งบันทึก
  async function saveLedgerEntry(entry) {
    const key = `${entry.ref1}-${entry.ref2}`;
    ledger = { ...ledger, [key]: { ...entry, updatedAt: now() } };
    store(LS_LEDGER, ledger);
    try {
      ledger = mergeLedger(await getDoc("payments") || {}, ledger);
      await putDoc("payments", ledger);
      online = true;
    } catch (e) {
      online = false;
    }
    store(LS_LEDGER, ledger);
    changed();
  }

  // ---------------------------------------------------------------------------
  // บิล + QR
  // ---------------------------------------------------------------------------
  function billOf(hh) {
    const [y, m] = TKTData.billing.period.split("-");
    const ref1 = Q().cleanRef(hh.userCode), ref2 = `${+y + 543}${m}`;
    const entry = ledger[`${ref1}-${ref2}`];
    // ยังไม่มีในบันทึกรับชำระ = ใช้สถานะตั้งต้นของข้อมูลตัวอย่าง (overdue ยังถือว่ารอชำระ)
    const status = entry?.status || (hh.status === "paid" ? "paid" : "pending");
    return { hh, ref1, ref2, amount: hh.billAmount, status, entry };
  }

  function configured() {
    if (settings.mode === "biller") return !Q().billerError(settings.billerId);
    return !Q().promptPayTarget(settings.promptpayId).error;
  }

  function payloadFor(amount, refs) {
    return settings.mode === "biller"
      ? Q().billPayment({ billerId: settings.billerId, ref1: refs?.ref1 || "TEST", ref2: refs?.ref2 || "", amount })
      : Q().promptPay(settings.promptpayId, amount);
  }

  function drawQr(el, payload, size) {
    el.innerHTML = "";
    new QRCode(el, { text: payload, width: size, height: size, colorDark: "#000000", colorLight: "#ffffff", correctLevel: QRCode.CorrectLevel.M });
  }

  // ข้อมูล QR สำหรับพิมพ์บนใบแจ้งค่าน้ำ (js/billing.js) — null = ยังไม่ได้ตั้งค่าบัญชีรับเงิน
  function qrInfo(bill) {
    if (!configured()) return null;
    return {
      payload: payloadFor(bill.amount, bill), mode: settings.mode, payeeName: settings.payeeName,
      promptpay: settings.mode === "promptpay" ? Q().promptPayTarget(settings.promptpayId).display : null
    };
  }

  // QR สำหรับบิลที่ออกหน้างาน (js/receipt.js): ผู้ใช้น้ำจริงจากทะเบียน ไม่ใช่ครัวเรือนตัวอย่าง · null = ยังไม่ได้ตั้งบัญชีรับเงิน
  function qrFor({ ref1, ref2, amount }) {
    return qrInfo({ ref1: Q().cleanRef(ref1), ref2, amount });
  }

  const STATUS = {
    pending: { text: "รอชำระ", cls: "badge-warning" },
    notified: { text: "แจ้งโอนแล้ว รอตรวจสอบ", cls: "badge-info" },
    paid: { text: "ชำระแล้ว", cls: "badge-success" }
  };

  // ---------------------------------------------------------------------------
  // หน้าประชาชน: หน้าต่างชำระเงิน
  // ---------------------------------------------------------------------------
  function openPay() {
    const bill = billOf(getHousehold());
    const ready = configured();
    $("payReady").hidden = !ready;
    $("payNotReady").hidden = ready;
    $("payTestBanner").hidden = !ready || settings.mode !== "promptpay";
    $("paymentModal").classList.add("active");
    if (!ready) return;

    currentQr = { payload: payloadFor(bill.amount, bill), bill };
    drawQr($("promptpayQrContainer"), currentQr.payload, 180);
    $("qrAmountText").textContent = `จำนวนเงิน ฿${baht(bill.amount)}`;
    const target = settings.mode === "promptpay" ? Q().promptPayTarget(settings.promptpayId) : null;
    $("payPayee").innerHTML = `ผู้รับเงิน: <b>${esc(settings.payeeName || "—")}</b>` +
      (target ? `<br><span>PromptPay ${esc(target.display)}</span>` : "");
    $("payRefs").innerHTML = `<dt>เลขผู้ใช้น้ำ${settings.mode === "biller" ? " (Ref.1)" : ""}</dt><dd>${esc(bill.ref1)}</dd>
      <dt>เลขที่บิล${settings.mode === "biller" ? " (Ref.2)" : ""}</dt><dd>${esc(bill.ref2)}</dd>`;
    renderPayButton(bill);
  }

  function renderPayButton(bill) {
    const btn = $("btnConfirmPay");
    btn.disabled = bill.status !== "pending";
    btn.innerHTML = bill.status === "paid" ? '<i class="fas fa-check-circle"></i> ชำระแล้ว ขอบคุณครับ'
      : bill.status === "notified" ? '<i class="fas fa-hourglass-half"></i> แจ้งโอนแล้ว รอเจ้าหน้าที่ตรวจสอบ'
      : '<i class="fas fa-check-circle"></i> โอนแล้ว — แจ้งชำระ';
    $("payNote").textContent = settings.mode === "promptpay"
      ? "ตรวจชื่อผู้รับในแอปธนาคารให้ตรงก่อนกดโอน · หลังโอนกด \"โอนแล้ว\" เจ้าหน้าที่จะตรวจยอดและยืนยันให้"
      : "ตรวจชื่อผู้รับในแอปธนาคารให้ตรงก่อนกดโอน · เจ้าหน้าที่ยืนยันยอดตามเลขผู้ใช้น้ำและเลขที่บิล";
  }

  async function notifyPaid() {
    const bill = billOf(getHousehold());
    if (bill.status !== "pending") return;
    $("btnConfirmPay").disabled = true;
    await saveLedgerEntry({ ref1: bill.ref1, ref2: bill.ref2, householdId: bill.hh.id, amount: bill.amount, status: "notified", notifiedAt: now(), mode: settings.mode });
    renderPayButton(billOf(getHousehold()));
  }

  function saveQrImage() {
    const canvas = $("promptpayQrContainer").querySelector("canvas");
    if (!canvas || !currentQr) return;
    // วาดลงพื้นขาวมีขอบ (quiet zone) ให้แอปธนาคารอ่านจากรูปได้แน่นอน
    const pad = 24, out = document.createElement("canvas");
    out.width = canvas.width + pad * 2;
    out.height = canvas.height + pad * 2;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, pad, pad);
    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    a.download = `ค่าน้ำ-${currentQr.bill.ref1}-${currentQr.bill.ref2}.png`;
    a.click();
  }

  function renderCitizenBill() {
    const hh = getHousehold();
    if (!hh) return;
    const bill = billOf(hh);
    const s = STATUS[bill.status];
    $("citBillPeriod").textContent = TKTData.billing.periodLabel;
    $("citBillStatus").className = `badge ${s.cls}`;
    $("citBillStatus").textContent = bill.status === "pending" ? `รอชำระ (ครบกำหนด ${TKTData.billing.dueLabel})` : s.text;
    if ($("paymentModal").classList.contains("active") && configured()) renderPayButton(bill);
  }

  // ---------------------------------------------------------------------------
  // Admin: ตั้งค่าบัญชีรับเงิน + ตรวจรับชำระ
  // ---------------------------------------------------------------------------
  function openAdmin() {
    const f = $("paySettingsForm");
    if (!f || !$("payAdminModal")) return;  // แอปที่ไม่มีหน้าตั้งค่าบัญชี (เช่นแอปผู้ใช้น้ำ)
    f.payMode.value = settings.mode;
    $("payPromptpayId").value = settings.promptpayId || "";
    $("payBillerId").value = settings.billerId || "";
    $("payPayeeName").value = settings.payeeName || "";
    $("paySettingsMsg").textContent = "";
    $("payTestBox").hidden = true;
    showMode();
    renderLedger();
    $("payAdminModal").classList.add("active");
    sync();
  }

  function showMode() {
    const form = $("paySettingsForm");
    if (!form) return;
    const mode = form.payMode.value;
    document.querySelectorAll("#paySettingsForm [data-mode]").forEach(el => { el.hidden = el.dataset.mode !== mode; });
  }

  function readForm() {
    return {
      mode: $("paySettingsForm").payMode.value,
      promptpayId: $("payPromptpayId").value.trim(),
      billerId: $("payBillerId").value.replace(/\D/g, ""),
      payeeName: $("payPayeeName").value.trim()
    };
  }

  function formError(s) {
    if (s.mode === "promptpay") { const t = Q().promptPayTarget(s.promptpayId); if (t.error) return t.error; }
    else { const e = Q().billerError(s.billerId); if (e) return e; }
    if (!s.payeeName) return "กรอกชื่อบัญชีที่จะขึ้นตอนสแกน เพื่อให้ผู้จ่ายตรวจได้ว่าโอนถูกบัญชี";
    return null;
  }

  function setMsg(text, kind) {
    const el = $("paySettingsMsg");
    el.textContent = text;
    el.dataset.kind = kind || "";
  }

  async function saveSettings(e) {
    e.preventDefault();
    const s = readForm();
    const err = formError(s);
    if (err) { setMsg(err, "error"); return; }
    const previous = settings;
    settings = { ...s, updatedAt: now() };
    store(LS_SETTINGS, settings);
    try {
      await putDoc("payment-settings", settings);
      online = true;
      setMsg("บันทึกแล้ว — ใช้ได้ทุกเครื่องที่เปิดผ่านเซิร์ฟเวอร์นี้", "ok");
    } catch (err) {
      online = err.status ? online : false;
      if (err.status === 401 || err.status === 403) {
        // เซิร์ฟเวอร์ปฏิเสธ: ห้ามเก็บเลขบัญชีนี้ไว้ในเบราว์เซอร์ ไม่อย่างนั้น QR จะออกเป็นบัญชีที่ไม่ได้รับอนุมัติ
        settings = previous;
        store(LS_SETTINGS, settings);
        setMsg(err.status === 401 ? "เซสชันหมดอายุ ยังไม่ได้บันทึก — เข้าสู่ระบบใหม่" : "ยังไม่ได้บันทึก — แก้บัญชีรับเงินได้เฉพาะผู้ดูแลระบบ", "error");
      } else {
        setMsg("บันทึกในเบราว์เซอร์นี้แล้ว (เซิร์ฟเวอร์ไม่ได้เปิด — เครื่องอื่นยังไม่เห็นบัญชีนี้)", "warn");
      }
    }
    changed();
  }

  function testQr() {
    const s = readForm();
    const err = formError(s);
    if (err) { setMsg(err, "error"); return; }
    const payload = s.mode === "biller"
      ? Q().billPayment({ billerId: s.billerId, ref1: "TEST", ref2: "", amount: TEST_AMOUNT })
      : Q().promptPay(s.promptpayId, TEST_AMOUNT);
    drawQr($("payTestQr"), payload, 170);
    $("payTestPayee").textContent = s.payeeName;
    const NAMES = { "00": "รูปแบบข้อมูล", "01": "ชนิด QR (12 = ใช้ครั้งเดียว)", "29": "PromptPay", "30": "Bill Payment", "53": "สกุลเงิน (764 = บาท)", "54": "จำนวนเงิน", "58": "ประเทศ", "63": "CRC" };
    const SUB = { "29": { "00": "AID", "01": "เบอร์มือถือ", "02": "เลขบัตร/ผู้เสียภาษี", "03": "e-Wallet" }, "30": { "00": "AID", "01": "Biller ID", "02": "Ref1", "03": "Ref2" } };
    const p = Q().parse(payload);
    $("payTestTlv").innerHTML = p.fields.map(f => `<tr><td>${f.tag}</td><td>${NAMES[f.tag] || ""}</td><td>${f.sub ? "" : esc(f.value)}</td></tr>` +
      (f.sub || []).map(x => `<tr class="sub"><td>${f.tag}.${x.tag}</td><td>${SUB[f.tag]?.[x.tag] || ""}</td><td>${esc(x.value)}</td></tr>`).join("")).join("") +
      `<tr><td colspan="3">${p.crcOk ? "✔ CRC ถูกต้อง" : "✘ CRC ไม่ถูกต้อง"}</td></tr>`;
    $("payTestBox").hidden = false;
  }

  function renderSync() {
    const el = $("paySync");
    if (!el) return;
    el.dataset.state = online ? "saved" : "offline";
    el.textContent = online ? "เก็บที่เซิร์ฟเวอร์บนเครื่องนี้" : "เซิร์ฟเวอร์ไม่ได้เปิด — เก็บในเบราว์เซอร์นี้";
  }

  function renderLedger() {
    if (!$("payLedgerRows")) return;
    renderSync();
    $("payPeriod").textContent = TKTData.billing.periodLabel;
    $("payLedgerHint").textContent = settings.mode === "promptpay"
      ? "โหมดทดสอบ PromptPay: เงินเข้าไม่มีเลขอ้างอิง — เปิดแอปธนาคารดูยอดและเวลาที่เข้า ให้ตรงกับรายการที่ \"แจ้งโอนแล้ว\" ก่อนกดยืนยันรับเงิน"
      : "Bill Payment: ตรวจรายการเงินเข้าตาม Ref1 (เลขผู้ใช้น้ำ) และ Ref2 (เลขที่บิล) ในรายงานของธนาคาร แล้วกดยืนยันรับเงิน";
    const order = { notified: 0, pending: 1, paid: 2 };
    const bills = TKTData.households.map(billOf).sort((a, b) => order[a.status] - order[b.status]);
    $("payLedgerRows").innerHTML = bills.map(b => {
      const s = STATUS[b.status];
      const when = b.status === "paid" ? b.entry?.paidAt : b.status === "notified" ? b.entry?.notifiedAt : null;
      const action = b.status === "paid"
        ? `<button type="button" class="layer-btn" data-pay="undo" data-key="${b.ref1}-${b.ref2}">ยกเลิก</button>`
        : `<button type="button" class="layer-btn active" data-pay="confirm" data-key="${b.ref1}-${b.ref2}">ยืนยันรับเงิน</button>`;
      return `<tr>
        <td>${esc(b.ref1)}</td><td>${esc(b.hh.ownerName)}</td><td class="r">${baht(b.amount)}</td>
        <td><span class="badge ${s.cls}">${s.text}</span>${when ? `<br><small>${new Date(when).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" })}</small>` : ""}</td>
        <td class="r"><button type="button" class="layer-btn" data-bill="${esc(b.hh.id)}" title="ใบแจ้งค่าน้ำ" aria-label="ใบแจ้งค่าน้ำ ${esc(b.hh.ownerName)}"><i class="fas fa-file-invoice"></i></button> ${action}</td></tr>`;
    }).join("");
  }

  async function onLedgerClick(e) {
    const billBtn = e.target.closest("button[data-bill]");
    if (billBtn) { TKTBilling.open([TKTData.households.find(h => h.id === billBtn.dataset.bill)]); return; }
    const btn = e.target.closest("button[data-pay]");
    if (!btn) return;
    // กดสองครั้งเพื่อยืนยัน — กันกดพลาดในเรื่องเงิน
    if (btn.dataset.armed !== "1") {
      btn.dataset.armed = "1";
      btn.textContent = btn.dataset.pay === "confirm" ? "กดอีกครั้งเพื่อยืนยัน" : "กดอีกครั้งเพื่อยกเลิก";
      setTimeout(() => { if (btn.isConnected) renderLedger(); }, 3000);
      return;
    }
    const bill = TKTData.households.map(billOf).find(b => `${b.ref1}-${b.ref2}` === btn.dataset.key);
    if (!bill) return;
    btn.disabled = true;
    const base = { ref1: bill.ref1, ref2: bill.ref2, householdId: bill.hh.id, amount: bill.amount, mode: settings.mode, notifiedAt: bill.entry?.notifiedAt };
    await saveLedgerEntry(btn.dataset.pay === "confirm"
      ? { ...base, status: "paid", paidAt: now() }
      : { ...base, status: "pending" });
  }

  // ผูก event แบบไม่พังถ้าไม่มี element นั้นในหน้า
  // (แอปที่ build ด้วย tools/build-app.mjs จะมีแค่บางส่วน เช่นแอปผู้ใช้น้ำไม่มีหน้าตั้งค่าบัญชีของ Admin)
  function on(id, event, handler) {
    const el = $(id);
    if (el) el.addEventListener(event, handler);
    return el;
  }

  function closeModal(id) {
    const el = $(id);
    if (el) el.classList.remove("active");
  }

  // ---------------------------------------------------------------------------
  function init(opts) {
    getHousehold = opts.household;
    on("btnOpenPayModal", "click", openPay);
    on("btnClosePayModal", "click", () => closeModal("paymentModal"));
    on("btnConfirmPay", "click", notifyPaid);
    on("btnSaveQr", "click", saveQrImage);
    on("btnViewBill", "click", () => TKTBilling.open([getHousehold()]));
    on("payPrintAll", "click", () => TKTBilling.open(TKTData.households));

    on("payAdminOpen", "click", openAdmin);
    on("payAdminClose", "click", () => closeModal("payAdminModal"));
    on("paySettingsForm", "change", e => { if (e.target.name === "payMode") showMode(); });
    on("paySettingsForm", "submit", saveSettings);
    on("payTestBtn", "click", testQr);
    on("payLedgerRows", "click", onLedgerClick);
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape" || document.body.classList.contains("print-open")) return;   // Esc ในหน้าตัวอย่างพิมพ์ ปิดแค่หน้าตัวอย่าง
      closeModal("paymentModal");
      closeModal("payAdminModal");
    });

    listeners.push(renderCitizenBill, renderLedger);
    renderCitizenBill();
    sync();
    // กลับมาที่หน้าต่างนี้ → โหลดสถานะล่าสุด (เช่น มือถือแจ้งโอน / คอมยืนยันรับเงิน)
    window.addEventListener("focus", sync);
  }

  return { init, billOf, qrInfo, qrFor, refresh: sync, onChange: cb => listeners.push(cb) };
})();
