// หน้าปล่อยแอปรุ่นใหม่ — อัปโหลด APK ไป POST /api/appstore/publish (tools/appstore.mjs)
(function () {
  const $ = id => document.getElementById(id);
  let apps = {};
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sel = () => { const [id, name] = $("app").value.split("|"); return { id, name }; };
  function showCurrent() {
    const cur = apps[sel().id];
    $("current").textContent = cur ? `รุ่นที่ปล่อยอยู่: ${cur.versionName} (รหัส ${cur.versionCode}) — รุ่นถัดไปใช้รหัส ${cur.versionCode + 1} ขึ้นไป` : "ยังไม่เคยปล่อยแอปนี้";
    if (cur && !$("vcode").value) $("vcode").placeholder = "อย่างน้อย " + (cur.versionCode + 1);
  }
  async function load() {
    try {
      const r = await fetch("/api/appstore/releases", { credentials: "same-origin" });
      if (!r.ok) throw new Error(r.status === 403 ? "เฉพาะผู้ดูแลระบบ" : "โหลดไม่สำเร็จ (" + r.status + ")");
      apps = (await r.json()).apps || {};
    } catch (e) { $("current").textContent = e.message; return; }
    showCurrent();
    const rows = Object.entries(apps).map(([id, a]) => `<tr><td>${esc(a.name)}<br><small>${esc(id)}</small></td><td>${esc(a.versionName)} (${a.versionCode})</td><td>${esc((a.releasedAt || "").slice(0, 10))}</td><td>${a.size ? (a.size / 1048576).toFixed(1) + " MB" : ""}</td></tr>`);
    $("list").innerHTML = rows.length ? "<tr><th>แอป</th><th>รุ่น</th><th>วันที่</th><th>ขนาด</th></tr>" + rows.join("") : "<tr><td>ยังไม่มี</td></tr>";
  }
  function msg(text, ok) { const m = $("msg"); m.className = "msg " + (ok ? "ok" : "err"); m.textContent = text; }
  $("app").addEventListener("change", showCurrent);
  $("go").addEventListener("click", async () => {
    const f = $("file").files[0], { id, name } = sel();
    if (!f) return msg("ยังไม่ได้เลือกไฟล์ APK", false);
    if (!$("vname").value.trim() || !/^\d+$/.test($("vcode").value.trim())) return msg("ใส่ชื่อรุ่นและรหัสรุ่น (ตัวเลข) ให้ครบ", false);
    const cur = apps[id];
    if (!confirm(`ปล่อย "${name}" รุ่น ${$("vname").value.trim()} (รหัส ${$("vcode").value.trim()})${cur ? " แทนรุ่น " + cur.versionName : ""}?\nแอปที่ติดตั้งไว้จะแจ้งให้อัปเดตทันที`)) return;
    const q = new URLSearchParams({ app: id, name, versionName: $("vname").value.trim(), versionCode: $("vcode").value.trim(), notes: $("notes").value.trim() });
    if ($("min").value.trim()) q.set("minVersionCode", $("min").value.trim());
    $("go").disabled = true; msg("กำลังอัปโหลด…", true);
    try {
      const r = await fetch("/api/appstore/publish?" + q, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/vnd.android.package-archive" }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || "ไม่สำเร็จ (" + r.status + ")");
      msg("ปล่อยแล้ว: " + j.entry.versionName + " (รหัส " + j.entry.versionCode + ") · ลิงก์ " + j.entry.url, true);
      $("file").value = ""; await load();
    } catch (e) { msg(e.message, false); }
    $("go").disabled = false;
  });
  load();
})();
