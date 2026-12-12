// คัดลอก OutSource Pro (repo nutvicecity/OutSource-Pro) เข้า web/outsource/ พร้อมปรับสำหรับระบบของเทศบาล
//   node tools/sync-outsource.mjs <โฟลเดอร์ที่ clone OutSource-Pro>
// ห้ามแก้ web/outsource/index.html ตรง ๆ — แก้ที่ repo ต้นทางหรือในสคริปต์นี้แล้วรันใหม่
// จุดที่ต้นทางเปลี่ยนจนหาไม่เจอ = หยุด ไม่เขียนไฟล์ครึ่ง ๆ กลาง ๆ
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const src = process.argv[2];
if (!src) { console.error("ใช้: node tools/sync-outsource.mjs <โฟลเดอร์ OutSource-Pro>"); process.exit(1); }
const dest = path.join(import.meta.dirname, "..", "web", "outsource");
let html = fs.readFileSync(path.join(src, "index.html"), "utf8").replace(/\r\n/g, "\n");

if (/\b\d{13}\b/.test(html)) { console.error("พบตัวเลข 13 หลักในไฟล์ (อาจเป็นเลขบัตรประชาชน) — ไม่คัดลอก"); process.exit(1); }

function swap(what, pattern, put) {
  if (!pattern.test(html)) { console.error(`ต้นทางเปลี่ยนไป หาไม่เจอ: ${what}`); process.exit(1); }
  html = html.replace(pattern, () => put);
}

// ฟอนต์และไลบรารีใช้ของในเซิร์ฟเวอร์ ไม่โหลดจากเว็บภายนอก (หน้านี้อยู่โดเมนเดียวกับระบบจัดเก็บค่าน้ำ)
swap("Google Fonts", /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">[\s\S]*?display=swap" rel="stylesheet">/,
  '<link rel="stylesheet" href="../vendor/fonts/fonts.css">\n<link rel="icon" href="../images/tkt_logo.png">');
html = html.replace(/<meta name="claude:search"[^>]*>\n/, "");
// html2canvas / jsPDF ใช้เฉพาะตอนเปิดบน claude.ai — บนเซิร์ฟเวอร์ใช้การพิมพ์ของเบราว์เซอร์
swap("ไลบรารีสร้าง PDF", /<script src="https:\/\/cdnjs[^"]*html2canvas[^"]*"><\/script>\n<script src="https:\/\/cdnjs[^"]*jspdf[^"]*"><\/script>\n/, "");
swap("ที่อยู่ pdf.js", /const base = 'https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/pdf\.js\/3\.11\.174\/';/, "const base = 'vendor/pdfjs/';");
// CVE-2024-4367: PDF ที่ทำมาโจมตีรันสคริปต์ได้ใน pdf.js รุ่นนี้ถ้าไม่ปิด eval
swap("การเปิด PDF", /lib\.getDocument\(\{ data: new Uint8Array\(await file\.arrayBuffer\(\)\) \}\)/,
  "lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false })");

// ไฟล์สำรองที่นำเข้าเป็นข้อมูลภายนอก: รับเฉพาะรหัสตัวอักษรธรรมดา ข้อความ และรูปแบบ data:image เท่านั้น
swap("การนำเข้าข้อมูล", /for \(const p of data\.people\) \{ const base = newPerson\(\); await dbPut\(\{ \.\.\.base, \.\.\.p, docs: \{ \.\.\.base\.docs, \.\.\.p\.docs \} \}\); \}/,
  "for (const p of data.people) await dbPut(cleanPerson(p));");
swap("จุดวางตัวตรวจข้อมูลนำเข้า", /\/\* ================= ย่อรูปก่อนเก็บ/, `/* ================= ตรวจข้อมูลจากไฟล์นำเข้า ================= */
const IMAGE_URL = /^data:image\\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+\\/=]+$/;
function cleanPerson(p) {
  const out = newPerson(), from = p && typeof p === 'object' ? p : {};
  if (typeof from.id === 'string' && /^[a-z0-9]{1,40}$/i.test(from.id)) out.id = from.id;
  for (const k of ['name', 'position', 'agency', 'supervisor', 'supervisorPos', 'task']) if (typeof from[k] === 'string') out[k] = from[k].slice(0, 200);
  out.certify = from.certify !== false;
  for (const k of Object.keys(out.docs)) {
    const list = from.docs && Array.isArray(from.docs[k]) ? from.docs[k] : [];
    out.docs[k] = list.filter(s => typeof s === 'string' && IMAGE_URL.test(s));
  }
  return out;
}

/* ================= ย่อรูปก่อนเก็บ`);

// ตราเทศบาล + "by เทศบาลตำบลท่าคันโท" บนหัวหน้าจอ (ไม่พิมพ์ลงเอกสาร)
swap("ชื่อหน้า", /<title>OutSource Pro[^<]*<\/title>/, "<title>OutSource Pro by เทศบาลตำบลท่าคันโท</title>");
swap("หัวหน้าจอ", /<h1>[^\n]*OutSource Pro <span class="hint">[^<]*<\/span><\/h1>/, `<img class="org-logo" src="../images/tkt_logo.png" alt="ตราเทศบาลตำบลท่าคันโท">
  <div class="org-title">
    <h1>OutSource Pro</h1>
    <div class="org-by">by เทศบาลตำบลท่าคันโท</div>
  </div>`);
swap("สไตล์หัวหน้าจอ", /header\.top h1 \{ font-size: 20px; margin: 0; flex: 1; \}/, `header.top h1 { font-size: 20px; margin: 0; line-height: 1.35; }
  .org-logo { width: 56px; height: 56px; object-fit: contain; flex: none; }
  .org-title { flex: 1; min-width: 200px; }
  .org-by { font-size: 14px; font-weight: 600; color: var(--brand); }`);

// ปุ่มเลือกกองมีชุดเดียวที่แถบรายชื่อ (ผู้ใช้สั่ง) — ในฟอร์มเหลือบรรทัดบอกกองของคนนั้น + "ย้ายกอง" เพราะเป็นทางเดียวที่กำหนดกองรายคนได้
swap("ปุ่มกองในฟอร์ม", /<div class="f" style="font-size:14px;color:var\(--muted\)">หน่วยงาน \(กดเลือก\)<\/div>\n\s*<div class="chips" id="agPick">[^\n]*<\/div>/,
  "<div class=\"hint\" style=\"margin:-6px 0 12px\">หน่วยงาน: <b>${esc(p.agency || 'ยังไม่เลือกกอง')}</b> · <button class=\"linkbtn\" id=\"agChange\">${p.agency ? 'ย้ายกอง' : 'เลือกกอง'}</button>\n" +
  "      <select id=\"agSelect\" class=\"btn\" aria-label=\"หน่วยงาน\" hidden><option value=\"\">— เลือกกอง —</option>${AGENCIES.map(a => `<option ${p.agency === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></div>");
swap("ตัวจัดการปุ่มกองในฟอร์ม", /el\.querySelectorAll\('\[data-ag\]'\)\.forEach\(b => b\.onclick = async \(\) => \{[\s\S]*?renderList\(\);\n  \}\);/,
  "$('#agChange').onclick = () => { $('#agChange').hidden = true; $('#agSelect').hidden = false; $('#agSelect').focus(); };\n" +
  "  $('#agSelect').onchange = async e => { p.agency = e.target.value; if (agFilter) agFilter = p.agency; await dbPut(p); render(); };");

// ชื่อเต็มของกอง (ผู้ใช้สั่ง) — รายชื่อที่บันทึกไว้ด้วยชื่อย่อเดิม (ในเครื่องหรือไฟล์สำรอง) แปลงให้ตอนอ่าน
const RENAMED = {
  "สป": "สำนักปลัดเทศบาล", "ยุทธศาสฯ": "กองยุทธศาสตร์และงบประมาณ",
  "กองสาธาฯ": "กองสาธารณสุขและสิ่งแวดล้อม", "กองสวัสดิการฯ": "กองสวัสดิการสังคม"
};
const NAMES = ["สป", "ยุทธศาสฯ", "กองการประปา", "กองการศึกษา", "กองสาธาฯ", "กองสวัสดิการฯ", "กองช่าง", "กองคลัง"];
swap("รายชื่อกอง", new RegExp("const AGENCIES = \\[" + NAMES.map(n => `'${n}'`).join(", ") + "\\];"),
  `const AGENCIES = ${JSON.stringify(NAMES.map(n => RENAMED[n] || n))};\nconst AGENCY_RENAMED = ${JSON.stringify(RENAMED)};\n` +
  "const renameAgency = p => (AGENCY_RENAMED[p.agency] ? { ...p, agency: AGENCY_RENAMED[p.agency] } : p);");
swap("การอ่านรายชื่อตอนเริ่ม", /try \{ people = await dbAll\(\); \} catch/, "try { people = (await dbAll()).map(renameAgency); } catch");
swap("การอ่านรายชื่อหลังนำเข้า", /people = await dbAll\(\); currentId = people\[0\]\?\.id \?\? null; render\(\);/, "people = (await dbAll()).map(renameAgency); currentId = people[0]?.id ?? null; render();");

let version = "?";
try { version = execFileSync("git", ["-C", src, "log", "-1", "--format=%h %s"], { encoding: "utf8" }).trim(); } catch (e) { /* ไม่ใช่ git */ }
fs.mkdirSync(dest, { recursive: true });
fs.writeFileSync(path.join(dest, "index.html"), html);
fs.writeFileSync(path.join(dest, "SOURCE.txt"), `OutSource Pro: ${version}\nคัดลอกด้วย tools/sync-outsource.mjs\n`);
console.log("คัดลอกแล้ว:", version);
