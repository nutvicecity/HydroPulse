/**
 * ส่งออกข้อมูลสำรวจถนน/เสาไฟ เป็น CSV และ PDF (พิมพ์ผ่านเบราว์เซอร์ → "บันทึกเป็น PDF")
 * — ทำแบบเดียวกับระบบประปา (ส่งออก CSV + หน้าตัวอย่างพิมพ์ A4 มีแผนที่/สรุป/ตาราง/ช่องลงนาม)
 * ใช้ข้อมูลจาก TKT.Survey.toGeoJSON() เท่านั้น ไม่แตะข้อมูลภายในของ survey.js
 */
TKT.SurveyExport = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = msg => (TKT.toast || alert)(msg);
  const T = id => TKT.roadTypes[id] || TKT.roadTypes.unknown;
  const cond = id => (TKT.roadConditions[id] && TKT.roadConditions[id].label) || "-";
  const fmtLen = m => (m >= 1000 ? `${(m / 1000).toFixed(2)} กม.` : `${Math.round(m)} ม.`);
  const stamp = () => new Date().toISOString().slice(0, 10);
  const fmtDate = iso => iso ? new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" }) : "";

  function data() {
    const fs = TKT.Survey.toGeoJSON().features;
    return { roads: fs.filter(f => f.properties.kind === "road"), poles: fs.filter(f => f.properties.kind === "streetlight_pole") };
  }

  // ---------------------------------------------------------------- CSV
  // เซลล์ข้อความที่ขึ้นต้นด้วย = + - @ จะถูก Excel ตีเป็นสูตร → ใส่ ' นำหน้า (ตัวเลขจริงไม่แตะ)
  function cell(v) {
    if (v == null) return "";
    let s = String(v);
    if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCsv() {
    const { roads, poles } = data();
    const head = ["ประเภท", "ชื่อถนน/ถนนที่เสาอยู่", "จากจุด", "ถึงจุด", "ชนิดผิว", "สภาพ", "ความยาว (ม.)", "วัตต์", "ละติจูด (เริ่มต้น)", "ลองจิจูด (เริ่มต้น)", "ละติจูด (ปลาย)", "ลองจิจูด (ปลาย)", "GPS ±ม.", "บันทึกเมื่อ", "หมายเหตุ"];
    const rows = [head];
    roads.forEach(f => {
      const p = f.properties, c = f.geometry.coordinates, a = c[0], b = c[c.length - 1];
      rows.push(["ถนน", p.name, p.from_point, p.to_point, p.surface_th, cond(p.condition), p.length_m, "", a[1], a[0], b[1], b[0], "", p.surveyed_at, ""]);
    });
    poles.forEach(f => {
      const p = f.properties, c = f.geometry.coordinates;
      rows.push(["เสาไฟ", p.road || "", "", "", "", "", "", p.watt, c[1], c[0], "", "", p.gps_accuracy_m == null ? "" : p.gps_accuracy_m, p.surveyed_at, p.note || ""]);
    });
    return "﻿" + rows.map(r => r.map(cell).join(",")).join("\r\n");
  }

  function exportCsv() {
    const { roads, poles } = data();
    if (!roads.length && !poles.length) { toast("ยังไม่มีข้อมูลที่บันทึก"); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toCsv()], { type: "text/csv;charset=utf-8" }));
    a.download = `tkt-infra-survey-${stamp()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`ส่งออก CSV แล้ว (${roads.length} ช่วงถนน · ${poles.length} เสาไฟ)`);
  }

  // ---------------------------------------------------------------- PDF (หน้าตัวอย่างพิมพ์ A4)
  let ov = null, pmap = null;

  const PRINT_CSS = `
  #svPrint { position: fixed; inset: 0; z-index: 10000; background: #c9ced6; overflow: auto; font-family: "Sarabun", "Noto Sans Thai", system-ui, sans-serif; color: #111; }
  #svPrint .pr-bar { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 10px 14px; background: #0b1220; color: #fff; }
  #svPrint .pr-bar b { margin-right: auto; }
  #svPrint .pr-bar button, #svPrint .pr-bar select { font: inherit; padding: 7px 14px; border-radius: 8px; border: 1px solid #5a6b88; background: #1c2840; color: #fff; cursor: pointer; }
  #svPrint .pr-bar button.go { background: #1fb8e0; border-color: #1fb8e0; color: #04121a; font-weight: 600; }
  #svPrint .pr-bar button:disabled { opacity: .5; cursor: wait; }
  #svPrint .sheet { width: 210mm; max-width: 100%; margin: 14px auto; padding: 12mm; background: #fff; box-shadow: 0 6px 30px rgba(0, 0, 0, .3); box-sizing: border-box; }
  #svPrint h1 { font-size: 20px; margin: 0; } #svPrint h2 { font-size: 14px; margin: 16px 0 6px; border-bottom: 2px solid #14213A; padding-bottom: 3px; }
  #svPrint .hd { display: flex; align-items: center; gap: 12px; border-bottom: 3px solid #14213A; padding-bottom: 8px; }
  #svPrint .hd img { width: 54px; height: 54px; } #svPrint .hd small { display: block; color: #444; font-size: 12px; }
  #svPrint .pmap { height: 105mm; width: 100%; margin-top: 10px; border: 1px solid #777; background: #eee; }
  #svPrint .legend { color: #111; display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 6px; font-size: 12px; }
  #svPrint .legend i { display: inline-block; width: 26px; height: 0; border-top: 5px solid var(--c); vertical-align: middle; margin-right: 5px; }
  #svPrint .legend i.dash { border-top-style: dashed; }
  #svPrint .legend i.pole { width: 11px; height: 11px; border: 2px solid #14213A; border-radius: 50%; background: #FFE29A; }
  #svPrint table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
  #svPrint th, #svPrint td { border: 1px solid #888; padding: 3px 6px; text-align: left; vertical-align: top; }
  #svPrint th { background: #e8ecf3; } #svPrint td.n, #svPrint th.n { text-align: right; white-space: nowrap; }
  #svPrint thead { display: table-header-group; } #svPrint tr { break-inside: avoid; }
  #svPrint .sums { display: flex; gap: 14px; flex-wrap: wrap; } #svPrint .sums > div { flex: 1; min-width: 200px; }
  #svPrint .sign { display: flex; gap: 20px; margin-top: 28px; break-inside: avoid; } #svPrint .sign div { flex: 1; text-align: center; font-size: 12px; }
  #svPrint .sign div span { display: block; border-bottom: 1px dotted #333; height: 34px; margin-bottom: 4px; }
  #svPrint .note { font-size: 11px; color: #555; margin-top: 8px; }
  @media print {
    @page { size: A4 portrait; margin: 10mm; }
    html, body { background: #fff !important; height: auto !important; overflow: visible !important; }
    body > *:not(#svPrint) { display: none !important; }
    #svPrint { position: static !important; background: #fff !important; overflow: visible !important; }
    #svPrint .pr-bar { display: none !important; }
    #svPrint .sheet { width: auto; margin: 0; padding: 0; box-shadow: none; }
    #svPrint { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }`;

  function tableRows(arr, fn) { return arr.map(fn).join("") || `<tr><td colspan="9">—</td></tr>`; }

  function sheetHtml(d) {
    const byType = {};
    d.roads.forEach(f => { const t = f.properties.surface; (byType[t] = byType[t] || { m: 0, n: 0 }); byType[t].m += f.properties.length_m || 0; byType[t].n++; });
    const byCond = {};
    d.roads.forEach(f => { const c = f.properties.condition; byCond[c] = (byCond[c] || 0) + (f.properties.length_m || 0); });
    const total = d.roads.reduce((m, f) => m + (f.properties.length_m || 0), 0);
    const byWatt = {};
    d.poles.forEach(f => { const w = f.properties.watt; byWatt[w] = (byWatt[w] || 0) + 1; });
    const typeRows = Object.keys(byType).map(t => `<tr><td>${esc(T(t).label)}</td><td class="n">${byType[t].n}</td><td class="n">${esc(fmtLen(byType[t].m))}</td></tr>`).join("");
    const condRows = Object.keys(byCond).map(c => `<tr><td>${esc(cond(c))}</td><td class="n">${esc(fmtLen(byCond[c]))}</td></tr>`).join("");
    const wattRows = Object.keys(byWatt).sort((a, b) => a - b).map(w => `<tr><td>${esc(+w === 36 ? "ฟลูออเรสเซนต์ 36W" : "LED " + w + "W")}</td><td class="n">${byWatt[w]} ต้น</td></tr>`).join("");
    const legend = Object.keys(byType).map(t => `<span><i class="${T(t).dash ? "dash" : ""}" style="--c:${T(t).color}"></i>${esc(T(t).label)}</span>`).join("")
      + (d.poles.length ? `<span><i class="pole"></i>เสาไฟ</span>` : "");
    const roadRows = tableRows(d.roads, (f, i) => { const p = f.properties; return `<tr><td class="n">${i + 1}</td><td>${esc(p.name)}</td><td>${esc((p.from_point || "") + " → " + (p.to_point || ""))}</td><td>${esc(p.surface_th)}</td><td>${esc(cond(p.condition))}</td><td class="n">${esc(fmtLen(p.length_m || 0))}</td></tr>`; });
    const poleRows = d.poles.length ? d.poles.map((f, i) => { const p = f.properties, c = f.geometry.coordinates; return `<tr><td class="n">${i + 1}</td><td>${esc(p.road || "")}</td><td class="n">${esc(p.watt)}W</td><td class="n">${c[1].toFixed(6)}, ${c[0].toFixed(6)}</td><td>${esc(p.note || "")}</td></tr>`; }).join("") : `<tr><td colspan="5">—</td></tr>`;
    return `
    <div class="hd"><img src="images/tkt_logo.png" alt="">
      <div><h1>รายงานสำรวจถนนและเสาไฟ</h1><small>กองช่าง เทศบาลตำบลท่าคันโท จ.กาฬสินธุ์ · พิมพ์เมื่อ ${esc(fmtDate(new Date().toISOString()))}</small></div></div>
    <div class="pmap" id="svPrintMap"></div>
    <div class="legend">${legend}</div>
    <h2>สรุป</h2>
    <div class="sums">
      <div><table><thead><tr><th>ชนิดผิว</th><th class="n">ช่วง</th><th class="n">ความยาว</th></tr></thead><tbody>${typeRows || '<tr><td colspan="3">—</td></tr>'}
        <tr><th>รวมถนน</th><th class="n">${d.roads.length}</th><th class="n">${esc(fmtLen(total))}</th></tr></tbody></table></div>
      <div><table><thead><tr><th>สภาพถนน</th><th class="n">ความยาว</th></tr></thead><tbody>${condRows || '<tr><td colspan="2">—</td></tr>'}</tbody></table>
        <table style="margin-top:8px"><thead><tr><th>เสาไฟ</th><th class="n">จำนวน</th></tr></thead><tbody>${wattRows}<tr><th>รวม</th><th class="n">${d.poles.length} ต้น</th></tr></tbody></table></div>
    </div>
    <h2>รายการถนน (${d.roads.length} ช่วง)</h2>
    <table><thead><tr><th class="n">#</th><th>ถนน</th><th>จาก → ถึง</th><th>ชนิดผิว</th><th>สภาพ</th><th class="n">ยาว</th></tr></thead><tbody>${roadRows}</tbody></table>
    <h2>รายการเสาไฟ (${d.poles.length} ต้น)</h2>
    <table><thead><tr><th class="n">#</th><th>ถนน/ซอย</th><th class="n">กำลัง</th><th class="n">พิกัด (ละติจูด, ลองจิจูด)</th><th>หมายเหตุ</th></tr></thead><tbody>${poleRows}</tbody></table>
    <div class="note">ข้อมูลจากการสำรวจภาคสนามด้วย GPS/การปักหมุดบนแผนที่ — ความคลาดเคลื่อนของ GPS มือถือโดยทั่วไป ~3–10 ม.</div>
    <div class="sign"><div><span></span>ผู้สำรวจ</div><div><span></span>หัวหน้าฝ่าย</div><div><span></span>ผู้อำนวยการกองช่าง</div></div>`;
  }

  function drawPrintMap(d, baseKey) {
    if (pmap) { pmap.remove(); pmap = null; }
    pmap = L.map("svPrintMap", { zoomControl: false, attributionControl: true, preferCanvas: false });
    let loading = 0;
    const done = () => { if (--loading <= 0) setReady(true); };
    const base = TKT.baseMaps[baseKey];
    if (base) {
      base.layers.forEach(([u, o]) => {
        const tl = L.tileLayer(u, Object.assign({}, o, { crossOrigin: true })).addTo(pmap);
        loading++; let fired = false;
        const once = () => { if (!fired) { fired = true; done(); } };
        tl.on("load", once); setTimeout(once, 9000);
      });
    }
    const b = L.latLngBounds([]);
    d.roads.forEach(f => {
      const t = T(f.properties.surface), ll = f.geometry.coordinates.map(c => [c[1], c[0]]);
      L.polyline(ll, { color: t.color, weight: 5, opacity: .95, dashArray: t.dash }).addTo(pmap); ll.forEach(x => b.extend(x));
    });
    d.poles.forEach(f => {
      const c = f.geometry.coordinates;
      L.circleMarker([c[1], c[0]], { radius: 3.5, color: "#14213A", weight: 1.5, fillColor: "#FFE29A", fillOpacity: 1 }).addTo(pmap); b.extend([c[1], c[0]]);
    });
    if (b.isValid()) pmap.fitBounds(b, { padding: [24, 24], maxZoom: 18 }); else pmap.setView(TKT.config.center, 15);
    if (!base || !loading) setReady(true);
    setTimeout(() => pmap && pmap.invalidateSize(), 50);
  }

  function setReady(ok) {
    const b = $("svPrintGo"); if (!b) return;
    b.disabled = !ok; b.innerHTML = ok ? '<i class="fas fa-print"></i> พิมพ์ / บันทึกเป็น PDF' : "กำลังโหลดแผนที่…";
  }

  function closePrint() {
    if (pmap) { pmap.remove(); pmap = null; }
    if (ov) { ov.remove(); ov = null; }
    const st = $("svPrintStyle"); if (st) st.remove();
    document.removeEventListener("keydown", onKey);
  }
  const onKey = e => { if (e.key === "Escape") closePrint(); };

  function openPrint() {
    const d = data();
    if (!d.roads.length && !d.poles.length) { toast("ยังไม่มีข้อมูลที่บันทึก"); return; }
    closePrint();
    const st = document.createElement("style"); st.id = "svPrintStyle"; st.textContent = PRINT_CSS; document.head.appendChild(st);
    ov = document.createElement("div"); ov.id = "svPrint";
    const opts = [["light", "พื้นแผนที่เทาอ่อน (ประหยัดหมึก)"], ["hybrid", "ดาวเทียม + ชื่อถนน"], ["", "ไม่มีพื้นแผนที่"]]
      .filter(([k]) => !k || TKT.baseMaps[k]).map(([k, l]) => `<option value="${k}">${l}</option>`).join("");
    ov.innerHTML = `<div class="pr-bar"><b>ตัวอย่างก่อนพิมพ์ (A4 แนวตั้ง)</b>
      <select id="svPrintBase" aria-label="พื้นแผนที่">${opts}</select>
      <button type="button" class="go" id="svPrintGo" disabled>กำลังโหลดแผนที่…</button>
      <button type="button" id="svPrintClose">ปิด</button></div>
      <div class="sheet" id="svPrintSheet">${sheetHtml(d)}</div>`;
    document.body.appendChild(ov);
    document.addEventListener("keydown", onKey);
    $("svPrintClose").addEventListener("click", closePrint);
    $("svPrintGo").addEventListener("click", () => window.print());
    $("svPrintBase").addEventListener("change", e => { setReady(false); drawPrintMap(d, e.target.value); });
    drawPrintMap(d, $("svPrintBase").value);
  }

  window.addEventListener("beforeprint", () => { if (pmap) pmap.invalidateSize(); });
  window.addEventListener("afterprint", () => { if (pmap) pmap.invalidateSize(); });

  function init() {
    const c = $("svExportCsv"), p = $("svExportPdf");
    if (c) c.addEventListener("click", exportCsv);
    if (p) p.addEventListener("click", openPrint);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

  return { toCsv, exportCsv, openPrint, closePrint };
})();
