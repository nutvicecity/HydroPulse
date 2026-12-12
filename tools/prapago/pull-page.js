(async () => {
  const u = JSON.parse(localStorage.getItem("_wateruser")), tk = localStorage.getItem("_watertoken"), H = { headers: { Authorization: "Bearer " + tk } };
  const API = "https://api.prapago.net/api/v1/";
  const members = (await (await fetch(API + "member/m/" + u.orgid, H)).json()).data;
  const per = (await (await fetch(API + "setting/period/view/" + u.orgid, H)).json()).data;
  const routes = (await (await fetch(API + "setting/route/view/" + u.orgid, H)).json()).data;
  const names = __PERIODS__;
  const curs = names.map(n => per.find(x => x.no === n));
  if (curs.some(c => !c)) return { error: "period not found", names };
  const head = ["เลขสมาชิก", "ชื่อ", "นามสกุล", "บ้านเลขที่", "หมู่ที่", "เส้นทาง", "หมายเลขมาตร", "ประเภทผู้ใช้น้ำ", "ขนาดมิเตอร์", "สูตรคำนวณค่าน้ำ", "ค่าบริการรายเดือน", "ค่ารักษามาตรน้ำ", "สถานะ"];
  const q = v => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  const lines = [head.map(q).join(",")];
  members.forEach(m => lines.push([m.no, m.name, m.lname, m.homeno, m.moono, m.route_name, m.meterId, m.tmm_name, m.tm_name, m.formular_name, m.feeOfuse, m.feeofmeter, "ปกติ"].map(q).join(",")));
  const num = x => { const s = String(x || "").replace(/,/g, "").trim(); return s !== "" && Number.isFinite(Number(s)) ? Number(s) : null; };
  // ไล่จากรอบใหม่ไปเก่า: เลขล่าสุดของแต่ละราย = ช่อง "จดครั้งนี้" ของรอบใหม่สุดที่มีค่า
  const last = {}, cover = {};
  for (const cur of curs) {
    let got = 0, rowsN = 0;
    for (const r of routes) {
      const body = new URLSearchParams({ org: u.orgid, token: tk, period: cur.id, route: r.id, memberstatus: "1" });
      const html = await (await fetch("content/member-management/transaction-list-member-data.php?mod=1.1", { method: "POST", body, credentials: "include" })).text();
      const rows = [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("#rsTable tbody tr")];
      for (const tr of rows) {
        const c = [...tr.children].map(td => td.textContent.trim().replace(/\s+/g, " "));
        if (c.length < 9 || !c[0]) continue;
        rowsN++;
        const curV = num(c[6]);
        if (curV != null) { got++; if (!last[c[0]]) last[c[0]] = { value: curV, period: cur.no, prev: num(c[5]), units: num(c[7]), amount: num(c[8]) }; }
      }
    }
    cover[cur.no] = { rows: rowsN, withReading: got };
  }
  const geo = members.filter(m => Number.isFinite(parseFloat(m.lat)) && Number.isFinite(parseFloat(m.lon)) && parseFloat(m.lat) !== 0).map(m => ({ code: m.no, lat: parseFloat(m.lat), lon: parseFloat(m.lon) }));
  return { nMembers: members.length, csv: lines.join("\n"), last, cover, geo };
})()
