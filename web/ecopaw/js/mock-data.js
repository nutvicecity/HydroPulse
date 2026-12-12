/**
 * EcoPaw — ข้อมูลสมมติสำหรับต้นแบบเฟส 0
 * ⚠ ทุกชื่อ เบอร์ พิกัด ขอบเขตหมู่บ้าน และจำนวนสัตว์ "สร้างขึ้นเอง" — ไม่ใช่ข้อมูลจริง (PDPA: ห้ามใส่ข้อมูลจริงในต้นแบบ)
 * สุ่มแบบกำหนด seed → ได้ชุดเดิมทุกครั้งที่รีเซ็ต
 */
window.MockData = (() => {
  function rng(seed) {
    return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  const species = {
    cattle:  { th: "โค",     campaign: true },
    buffalo: { th: "กระบือ",  campaign: true },
    goat:    { th: "แพะ" },
    pig:     { th: "สุกร" },
    dog:     { th: "สุนัข" },
    cat:     { th: "แมว" }
  };
  const premiseKinds = ["คอกถาวร", "ปล่อยทุ่ง", "โรงเรือน", "บ้าน"];
  const premiseNames = ["คอกหลังบ้าน", "คอกนาโคก", "คอกริมห้วย", "คอกนาดอน", "คอกโนนสูง", "คอกหัวนา", "คอกท่าน้ำ", "คอกป่าหว้า", "คอกนาทาม", "คอกดอนปู่ตา"];
  const firstNames = ["สมปอง", "บุญมี", "คำผาย", "ทองดี", "สมศรี", "บัวลา", "ประยูร", "คำปุน", "หนูเพียร", "สุดใจ", "บุญเรือง", "แสงจันทร์", "ทองใส", "คำมี", "อุดม", "พรมมา"];
  const lastNames = ["ใจดี", "ทุ่งงาม", "ศรีนา", "คำแสน", "นาดอน", "พรหมมา", "บุญเย็น", "แก้วใส", "สุขสม", "ดอนแก้ว"];

  function build() {
    const r = rng(2569);
    const pick = a => a[Math.floor(r() * a.length)];
    const int = (a, b) => a + Math.floor(r() * (b - a + 1));
    const today = new Date(); today.setHours(9, 0, 0, 0);
    const daysAgo = d => new Date(today.getTime() - d * 864e5).toISOString();

    // หมู่บ้าน 13 แห่ง: ไม่มีขอบเขต (poly) — เจ้าหน้าที่วาดเองบนแผนที่ (แดชบอร์ด → แผนที่ → "สร้างพื้นที่หมู่บ้าน")
    // จุดคอกสมมติกระจายเป็นกลุ่มรอบจุดอ้างอิงที่ไม่เรียงเป็นตาราง — ไม่ใช่ตำแหน่งจริง
    const villages = [];
    const anchors = {
      TK01: [16.9066, 103.2371], TK02: [16.9030, 103.2140], TK03: [16.8985, 103.2425], TK04: [16.9110, 103.2300], TK05: [16.8935, 103.2230],
      TK06: [16.9150, 103.2465], TK07: [16.8890, 103.2330], TK08: [16.9025, 103.2255], TK09: [16.8950, 103.2090],
      NT01: [16.9062, 103.2335], NT02: [16.9100, 103.2395], NT03: [16.9005, 103.2360], NT12: [16.9140, 103.2350]
    };
    const spots = [["ท่าคันโท", 1], ["ท่าคันโท", 2], ["ท่าคันโท", 3], ["ท่าคันโท", 4], ["ท่าคันโท", 5], ["ท่าคันโท", 6], ["ท่าคันโท", 7], ["ท่าคันโท", 8], ["ท่าคันโท", 9],
      ["นาตาล", 1], ["นาตาล", 2], ["นาตาล", 3], ["นาตาล", 12]];
    spots.forEach(([tambon, moo]) => villages.push({ id: (tambon === "ท่าคันโท" ? "TK" : "NT") + String(moo).padStart(2, "0"), tambon, moo }));
    const around = (v) => {   // จุดสุ่มรอบจุดอ้างอิง รัศมีราว 350 ม. (ไม่เป็นสี่เหลี่ยม)
      const [la, ln] = anchors[v.id], ang = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.0032;
      return [la + Math.sin(ang) * d, ln + Math.cos(ang) * d * 1.05];
    };

    const owners = [], premises = [], animals = [], vaccinations = [];
    const campaign = { id: "FMD-2569-2", name: "FMD ปีงบ 2569 รอบ 2", vaccine: "FMD", lot: "6911", species: ["cattle", "buffalo"], targetPct: 80, start: daysAgo(29), end: new Date(today.getTime() + 13 * 864e5).toISOString(), dosesLeft: 140 };
    let tagNo = 400;

    villages.forEach(v => {
      const nOwners = int(5, 10);
      for (let i = 0; i < nOwners; i++) {
        const owner = { id: `${v.id}-O${String(i + 1).padStart(2, "0")}`, name: `${pick(["นาย", "นาง", "นางสาว"])}${pick(firstNames)} ${pick(lastNames)}`, houseNo: String(int(1, 240)), villageId: v.id, phoneLast4: String(int(1000, 9999)) };
        owners.push(owner);
        const nPrem = r() < 0.25 ? 2 : 1;
        for (let p = 0; p < nPrem; p++) {
          const [lat, lng] = around(v);
          const pinned = r() > 0.09;
          const prem = {
            id: `${v.id}-${String(premises.filter(x => x.villageId === v.id).length + 1).padStart(4, "0")}`,
            ownerId: owner.id, villageId: v.id,
            name: p === 0 && r() < 0.4 ? "คอกหลังบ้าน" : pick(premiseNames),
            kind: pick(premiseKinds),
            lat: pinned ? lat : null, lng: pinned ? lng : null, acc: pinned ? int(3, 14) : null
          };
          premises.push(prem);
          // สัตว์ใหญ่ในรอบรณรงค์
          const nCattle = r() < 0.8 ? int(0, 7) : 0, nBuff = r() < 0.4 ? int(1, 4) : 0;
          const add = (sp, extra = {}) => {
            const a = { id: `A${animals.length + 1}`, premiseId: prem.id, species: sp, tag: null, sex: r() < 0.6 ? "เมีย" : "ผู้", ageMonths: int(5, 96), pregnantMonths: 0, status: "alive", ...extra };
            if (sp === "cattle") a.tag = String(++tagNo).padStart(4, "0");
            if (sp === "buffalo") a.tag = "B-" + String(int(10, 99));
            if (a.sex === "เมีย" && (sp === "cattle" || sp === "buffalo") && a.ageMonths > 24 && r() < 0.15) a.pregnantMonths = int(3, 9);
            animals.push(a); return a;
          };
          for (let k = 0; k < nCattle; k++) add("cattle");
          for (let k = 0; k < nBuff; k++) add("buffalo");
          if (nCattle && r() < 0.25) add("cattle", { ageMonths: int(1, 3), sex: r() < 0.5 ? "เมีย" : "ผู้" });
          if (r() < 0.2) for (let k = int(1, 4); k > 0; k--) add("goat");
          if (r() < 0.12) for (let k = int(1, 3); k > 0; k--) add("pig");
          if (r() < 0.55) add("dog", { name: pick(["ด่าง", "ดำ", "ขาว", "บุญมา", "โชค", "ส้ม"]) });
          if (r() < 0.3) add("cat", { name: pick(["มิว", "ส้ม", "ลาย", "สีสวาด"]) });
        }
      }
    });

    // ผลรอบรณรงค์ที่บันทึกไปแล้ว (ประมาณ 2 ใน 3 ของหมู่บ้านคืบหน้าดี)
    const progress = {};
    villages.forEach(v => { progress[v.id] = 0.5 + r() * 0.5; });
    animals.filter(a => species[a.species].campaign).forEach(a => {
      const prem = premises.find(p => p.id === a.premiseId);
      if (r() > progress[prem.villageId]) return;
      const at = daysAgo(int(1, 27));
      let result = "given";
      if (a.ageMonths < 4) result = "skip_young";
      else if (a.pregnantMonths >= 6) result = "skip_pregnant";
      else if (r() < 0.015) result = "skip_uncatchable";
      vaccinations.push({ id: "V" + (vaccinations.length + 1), animalId: a.id, campaignId: campaign.id, result, at, staff: pick(["จนท.1", "จนท.2", "จนท.3"]), synced: true });
    });

    const cases = [];
    const [cLat, cLng] = anchors.NT03;
    cases.push({ id: "C1", disease: "สงสัยลัมปีสกิน", villageId: "NT03", lat: cLat, lng: cLng, radiusM: 2000, openedAt: daysAgo(0), sick: 2, dead: 0 });

    return { version: 3, species, villages, owners, premises, animals, vaccinations, campaign, cases, outbox: [], lastSyncAt: daysAgo(0), createdAt: new Date().toISOString() };
  }

  /** ชุดว่างสำหรับใส่ข้อมูลจริง: เก็บหมู่บ้าน 13 แห่ง ชนิดสัตว์ และโครงรอบรณรงค์ไว้ แต่ไม่มีเจ้าของ/คอก/สัตว์/ประวัติฉีด/เคสโรค */
  function buildEmpty() {
    const d = build();
    d.owners = []; d.premises = []; d.animals = []; d.vaccinations = []; d.cases = []; d.outbox = [];
    d.campaign = { ...d.campaign, lot: "", dosesLeft: 0 };
    d.empty = true;
    return d;
  }

  return { build, buildEmpty };
})();
