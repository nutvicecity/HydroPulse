// รันในแท็บ PrapaGo ที่ผู้ใช้ล็อกอินไว้ (เรียกโดย pull-all.mjs) — GET อย่างเดียว ไม่แตะ invoice-api.php / receipt-api.php
// ไม่ดึงเลขบัตรประชาชน/เบอร์โทร
(async () => {
  const u = JSON.parse(localStorage.getItem("_wateruser")), tk = localStorage.getItem("_watertoken");
  const get = async p => {
    const r = await fetch("https://api.prapago.net/api/v1/" + p, { headers: { Authorization: "Bearer " + tk } });
    if (!r.ok) throw new Error(r.status + " " + p);
    return (await r.json()).data;
  };
  const pick = keys => r => Object.fromEntries(keys.split(" ").map(k => [k, r[k]]));
  const bill = pick("id memberId period no last current unit amount metermafee trashfee penalty_fee ivno ivdate recorddate rtno paynet");
  const periods = await get("setting/period/view/" + u.orgid);
  const members = await get("member/m/" + u.orgid);
  const invoices = [], receipts = [];
  for (const p of periods) {
    for (const x of await get(`finance/invoice-filter/${u.orgid}/${p.id}/all`)) invoices.push(bill(x));   // ใบแจ้งหนี้ที่ยังไม่ชำระ
    for (const x of await get(`finance/receipt-filter/${u.orgid}/${p.id}/all`)) receipts.push(bill(x));   // ที่ชำระแล้ว (ใช้หาเลขมิเตอร์ล่าสุด)
  }
  return {
    pulledAt: new Date().toISOString(),
    periods: periods.map(pick("id no byear bmonth")),
    members: members.map(pick("id no name lname homeno moono tambon meterId status route_name tm_name tmm_name formular_name feeOfuse feeofmeter")),
    invoices, receipts
  };
})()
