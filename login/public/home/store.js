/* ===================== DATA (mock) ===================== */
const ICONS = {
  home:'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  report:'M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a3 3 0 0 1 0 6M18 6a7 7 0 0 1 0 12',
  doc:'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M8 13h8M8 17h6',
  users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  receipt:'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6M9 16h3',
  chart:'M3 3v18h18M7 15l4-4 3 3 6-6',
  box:'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  build:'M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6M9 10h.01M15 10h.01',
  bulb:'M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z',
  map:'M9 3L3 6v15l6-3 6 3 6-3V3l-6 3zM9 3v15M15 6v15',
  drop:'M12 2.7l5.7 5.6a8 8 0 1 1-11.4 0z',
  pulse:'M3 12h4l2-5 4 10 2-5h6',
  bell:'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
  smile:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
  book:'M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z',
  health:'M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6C19 16.5 12 21 12 21zM12 10v5M9.5 12.5h5',
  leaf:'M11 20A7 7 0 0 1 4 13c0-6 7-10 16-10 0 9-4 16-10 16zM4 21c3-5 6-8 11-11',
  wallet:'M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14a2 2 0 0 0 2 2h15V7M16 14h.01',
  heart:'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z',
  dash:'M3 3h8v10H3zM13 3h8v6h-8zM13 11h8v10h-8zM3 15h8v6H3z',
  mountain:'M8 3l4 8 5-5 5 15H2z',
  bag:'M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4zM3 6h18M16 10a4 4 0 0 1-8 0',
  check:'M20 6L9 17l-5-5'
};
const svg = (k, cls='') => `<svg class="i ${cls}" viewBox="0 0 24 24"><path d="${ICONS[k]}"/></svg>`;

const DEPTS = [
  {id:'palad',   name:'สำนักปลัดเทศบาล', short:'สำนักปลัด', c:['#5b4bff','#9b6bff'], icon:'build'},
  {id:'finance', name:'กองคลัง', short:'กองคลัง', c:['#0ea5a4','#22d3a6'], icon:'wallet'},
  {id:'eng',     name:'กองช่าง', short:'กองช่าง', c:['#f97316','#fbbf24'], icon:'map'},
  {id:'edu',     name:'กองการศึกษา', short:'การศึกษา', c:['#2563eb','#38bdf8'], icon:'book'},
  {id:'health',  name:'กองสาธารณสุขและสิ่งแวดล้อม', short:'สาธารณสุขฯ', c:['#16a34a','#84cc16'], icon:'health'},
  {id:'welfare', name:'กองสวัสดิการสังคม', short:'สวัสดิการฯ', c:['#e11d74','#fb7185'], icon:'heart'},
  {id:'strategy',name:'กองยุทธศาสตร์และงบประมาณ', short:'ยุทธศาสตร์ฯ', c:['#4f46e5','#818cf8'], icon:'chart'},   // ชื่อเต็มรอผู้ใช้ยืนยัน (พิมพ์มาว่า "กองยุทธ")
  {id:'waterworks', name:'กองการประปา', short:'การประปา', c:['#0891b2','#22d3ee'], icon:'drop'},
  {id:'disaster',name:'งานป้องกันและบรรเทาสาธารณภัย', short:'ป้องกันฯ', c:['#dc2626','#f97316'], icon:'bell'},
  {id:'exec',    name:'ฝ่ายบริหาร / ส่วนกลาง', short:'ผู้บริหาร', c:['#111827','#4b5563'], icon:'dash'},
];
const D = Object.fromEntries(DEPTS.map(d=>[d.id,d]));

// platforms: ios, android, pc, web   status: live | beta | dev   aud: citizen | staff
const APPS = [
 {id:'tkt-plus', name:'ท่าคันโท พลัส', sub:'ซูเปอร์แอปของคนท่าคันโท', dept:'palad', icon:'home', c:['#6d5bff','#a855f7'], plat:['ios','android','web'], status:'live', aud:'citizen', rating:4.8, reviews:2140, dl:18400, size:'86.2 MB', ver:'3.2.0', age:'4+', shot:['home','list','map'],
  desc:'ศูนย์กลางบริการทั้งหมดของเทศบาลในแอปเดียว ติดตามข่าวสาร กิจกรรม ชำระค่าบริการ แจ้งเรื่อง และนัดหมายเจ้าหน้าที่ เข้าสู่ระบบครั้งเดียวด้วย ThaID แล้วใช้ได้ทุกบริการ',
  feat:['เข้าสู่ระบบครั้งเดียวด้วย ThaID','รวมทุกบริการ e-Service ของเทศบาล','แจ้งเตือนข่าวสารและกิจกรรมในชุมชน','กระเป๋าเอกสารดิจิทัลของครอบครัว'],
  news:'หน้าแรกออกแบบใหม่ทั้งหมด เพิ่มวิดเจ็ตบนหน้าจอโฮม และรองรับโหมดมืด'},
 {id:'fix-it', name:'แจ้งเหตุทันใจ', sub:'ถ่ายรูป ปักหมุด ส่งเรื่องถึงกองที่รับผิดชอบ', dept:'palad', icon:'report', c:['#ff5c8a','#ff8a5c'], plat:['ios','android','web'], status:'live', aud:'citizen', rating:4.7, reviews:1580, dl:12900, size:'42.8 MB', ver:'2.5.1', age:'4+', shot:['map','list','home'],
  desc:'พบถนนชำรุด ไฟดับ ท่อแตก หรือขยะตกค้าง ให้ถ่ายรูปแล้วส่งเรื่องได้ทันที ระบบจะส่งต่อให้กองที่รับผิดชอบ และให้ติดตามสถานะได้จนเรื่องเสร็จ',
  feat:['ปักหมุดตำแหน่งจาก GPS อัตโนมัติ','ติดตามสถานะได้แบบเรียลไทม์','ประเมินความพึงพอใจหลังเรื่องเสร็จ','แผนที่จุดที่มีผู้แจ้งในชุมชน'],
  news:'ให้คะแนนเจ้าหน้าที่ได้ และเพิ่มแจ้งเตือนผ่าน LINE'},
 {id:'e-saraban', name:'สารบรรณ ดิจิทัล', sub:'รับ-ส่งหนังสือราชการไร้กระดาษ', dept:'palad', icon:'doc', c:['#334155','#64748b'], plat:['pc','web','ios'], status:'live', aud:'staff', rating:4.5, reviews:96, dl:140, size:'124 MB', ver:'5.0.3', age:'4+', shot:['dash','list','dash'],
  desc:'ลงรับ ส่งต่อ และเสนอหนังสือราชการได้ในระบบเดียว รองรับลายมือชื่ออิเล็กทรอนิกส์ ค้นหาหนังสือย้อนหลังได้ในไม่กี่วินาที',
  feat:['ลงนามด้วยลายมือชื่ออิเล็กทรอนิกส์','เสนอแฟ้มผ่านมือถือ','ค้นหาหนังสือด้วยข้อความ (OCR)','ติดตามเส้นทางของหนังสือ'],
  news:'เพิ่มการเสนอแฟ้มหลายฉบับพร้อมกันบน iPad'},
 {id:'hr', name:'HR ท่าคันโท', sub:'ลางาน สลิปเงินเดือน ลงเวลา', dept:'palad', icon:'users', c:['#0ea5e9','#6366f1'], plat:['ios','android','pc'], status:'beta', aud:'staff', rating:4.6, reviews:72, dl:160, size:'38.4 MB', ver:'1.4.0', age:'4+', shot:['home','list','chart'],
  desc:'บริการบุคลากรสำหรับพนักงานและลูกจ้างเทศบาล ลงเวลาด้วย GPS ยื่นใบลา ดูสลิปเงินเดือน และตรวจสอบวันลาคงเหลือได้ในแอปเดียว',
  feat:['ลงเวลาด้วย GPS และสแกนใบหน้า','อนุมัติใบลาผ่านมือถือ','ดาวน์โหลดสลิปเงินเดือนเป็น PDF','แจ้งเตือนวันหมดอายุของใบอนุญาต'],
  news:'เวอร์ชันเบต้า: เพิ่มระบบขอใช้รถส่วนกลาง'},
 {id:'tax', name:'จ่ายภาษีออนไลน์', sub:'ภาษีที่ดินฯ ป้าย ค่าธรรมเนียม', dept:'finance', icon:'receipt', c:['#10b981','#14b8a6'], plat:['ios','android','web'], status:'live', aud:'citizen', rating:4.8, reviews:1320, dl:9600, size:'36.1 MB', ver:'2.1.4', age:'4+', shot:['home','pay','list'],
  desc:'ตรวจสอบและชำระภาษีที่ดินและสิ่งปลูกสร้าง ภาษีป้าย และค่าธรรมเนียมต่างๆ ผ่าน QR พร้อมเพย์ แล้วรับใบเสร็จอิเล็กทรอนิกส์ได้ทันที',
  feat:['ชำระผ่าน QR พร้อมเพย์และ Mobile Banking','รับใบเสร็จอิเล็กทรอนิกส์ (e-Receipt)','แจ้งเตือนก่อนครบกำหนดชำระ','ดูประวัติการชำระย้อนหลัง'],
  news:'เพิ่มการผ่อนชำระภาษีเป็นงวด'},
 {id:'budget', name:'งบประมาณโปร่งใส', sub:'เปิดดูการใช้จ่ายงบประมาณของเทศบาล', dept:'finance', icon:'chart', c:['#059669','#65a30d'], plat:['web','pc','ios','android'], status:'beta', aud:'citizen', rating:4.4, reviews:210, dl:2300, size:'22.0 MB', ver:'0.9.2', age:'4+', shot:['chart','dash','list'],
  desc:'ให้ประชาชนดูได้ว่างบประมาณใช้ไปกับโครงการใดบ้าง เบิกจ่ายไปแล้วเท่าไร และโครงการถึงขั้นไหน ข้อมูลอัปเดตทุกเดือน',
  feat:['แดชบอร์ดการเบิกจ่ายรายเดือน','แผนที่โครงการก่อสร้าง','ดาวน์โหลดข้อมูลแบบ Open Data','เปรียบเทียบงบประมาณรายปี'],
  news:'เพิ่มส่วนแสดงความคิดเห็นต่อโครงการ'},
 {id:'asset', name:'ครุภัณฑ์ QR', sub:'ตรวจนับพัสดุด้วยการสแกน', dept:'finance', icon:'box', c:['#0891b2','#0e7490'], plat:['android','ios','pc'], status:'live', aud:'staff', rating:4.6, reviews:41, dl:85, size:'28.7 MB', ver:'1.8.0', age:'4+', shot:['list','home','dash'],
  desc:'ติดป้าย QR ที่ครุภัณฑ์ทุกชิ้น แล้วตรวจนับประจำปีได้โดยสแกนผ่านมือถือ บันทึกการซ่อมบำรุงและการโอนย้าย และพิมพ์รายงานได้ทันที',
  feat:['สแกน QR เพื่อดูประวัติครุภัณฑ์','ตรวจนับได้แม้ไม่มีอินเทอร์เน็ต','บันทึกการซ่อมพร้อมรูปถ่าย','ส่งออกรายงานเป็น Excel'],
  news:'ตรวจนับเป็นทีมได้พร้อมกันหลายเครื่อง'},
 {id:'permit', name:'ขออนุญาตก่อสร้าง', sub:'ยื่นแบบ ติดตามผล รับใบอนุญาตออนไลน์', dept:'eng', icon:'build', c:['#f97316','#ef4444'], plat:['web','ios','android'], status:'beta', aud:'citizen', rating:4.3, reviews:180, dl:1900, size:'31.5 MB', ver:'1.0.6', age:'4+', shot:['list','home','map'],
  desc:'ยื่นคำขออนุญาตก่อสร้าง ดัดแปลง หรือรื้อถอนอาคารทางออนไลน์ อัปโหลดแบบแปลน ติดตามขั้นตอนการพิจารณา และรับใบอนุญาตอิเล็กทรอนิกส์',
  feat:['อัปโหลดแบบแปลนเป็น PDF หรือ DWG','ดูขั้นตอนการพิจารณาแบบไทม์ไลน์','นัดวันตรวจสถานที่ออนไลน์','ใบอนุญาตอิเล็กทรอนิกส์พร้อม QR ตรวจสอบ'],
  news:'เพิ่มคำนวณค่าธรรมเนียมอัตโนมัติ'},
 {id:'light', name:'ไฟทางอัจฉริยะ', sub:'แผนที่ไฟส่องสว่างและการซ่อม', dept:'eng', icon:'bulb', c:['#f59e0b','#eab308'], plat:['ios','android','web'], status:'live', aud:'citizen', rating:4.7, reviews:640, dl:5400, size:'25.9 MB', ver:'2.0.2', age:'4+', shot:['map','list','chart'],
  desc:'ดูตำแหน่งไฟทางทุกดวงในเขตเทศบาล แจ้งไฟดับได้ในคลิกเดียว และติดตามคิวซ่อมของทีมช่างไฟฟ้า',
  feat:['แผนที่ไฟทางทุกดวงพร้อมรหัสเสา','แจ้งไฟดับด้วยการสแกน QR ที่เสา','ติดตามคิวซ่อมของทีมช่าง','สถิติการใช้พลังงาน'],
  news:'เชื่อมต่อกับเสาไฟ IoT นำร่องในเขตตลาด'},
 {id:'gis', name:'GIS ผังเมืองท่าคันโท', sub:'แผนที่ภาษี ถนน และสาธารณูปโภค', dept:'eng', icon:'map', c:['#ea580c','#a16207'], plat:['pc','web'], status:'live', aud:'staff', rating:4.5, reviews:38, dl:60, size:'210 MB', ver:'4.2.0', age:'4+', shot:['map','dash','map'],
  desc:'ระบบแผนที่ภูมิสารสนเทศสำหรับเจ้าหน้าที่ รวมชั้นข้อมูลแปลงที่ดิน ถนน ท่อประปา ไฟทาง และจุดเสี่ยงภัย ใช้ทั้งงานวางแผนและงานจัดเก็บภาษี',
  feat:['ซ้อนชั้นข้อมูลได้กว่า 30 ชั้น','เชื่อมโยงทะเบียนทรัพย์สิน','วัดระยะและพื้นที่บนแผนที่','ส่งออกแผนที่ไปใช้งานต่อ'],
  news:'เพิ่มภาพถ่ายทางอากาศจากโดรนปี 2569'},
 {id:'water', name:'ประปาสมาร์ท', sub:'บิลค่าน้ำ จดมิเตอร์ แจ้งท่อแตก', dept:'waterworks', icon:'drop', c:['#0ea5e9','#2563eb'], plat:['ios','android','web','pc'], status:'beta', aud:'citizen', rating:4.6, reviews:870, dl:7200, size:'6.0 MB', ver:'1.6.1', age:'4+', shot:['home','pay','chart'],
  desc:'ดูบิลค่าน้ำประปาและชำระผ่าน QR ดูกราฟการใช้น้ำรายเดือน และรับแจ้งเตือนเมื่อจะมีการปิดซ่อมท่อในพื้นที่ สำหรับเจ้าหน้าที่มีโหมดจดมิเตอร์ ใช้ได้แม้ไม่มีสัญญาณ แล้วซิงก์ภายหลัง',
  feat:['ชำระค่าน้ำผ่าน QR พร้อมเพย์','กราฟการใช้น้ำเทียบเดือนก่อน','แจ้งเตือนน้ำไม่ไหลและการปิดซ่อม','โหมดเจ้าหน้าที่: จดมิเตอร์ออฟไลน์ แล้วซิงก์ภายหลัง'],
  news:'แจ้งเตือนเมื่อการใช้น้ำผิดปกติ ซึ่งอาจเกิดจากท่อรั่ว'},
 {id:'ems', name:'EMS 365', sub:'แจ้งเหตุฉุกเฉินและเรียกรถพยาบาล', dept:'disaster', icon:'pulse', c:['#ef4444','#be123c'], plat:['ios','android','pc'], status:'live', aud:'citizen', rating:4.9, reviews:1960, dl:14100, size:'29.3 MB', ver:'3.0.0', age:'4+', shot:['sos','map','list'],
  desc:'กดปุ่มเดียวเพื่อแจ้งเหตุฉุกเฉิน ระบบส่งพิกัดและข้อมูลสุขภาพของผู้ป่วยถึงศูนย์สั่งการทันที และให้ติดตามตำแหน่งรถพยาบาลได้แบบเรียลไทม์ ศูนย์ปฏิบัติการใช้งานผ่าน PC',
  feat:['ปุ่ม SOS ส่งพิกัดอัตโนมัติ','บัตรข้อมูลสุขภาพฉุกเฉิน','ติดตามรถพยาบาลแบบเรียลไทม์','แดชบอร์ดศูนย์สั่งการบน PC'],
  news:'ศูนย์สั่งการวิดีโอคอลกับผู้แจ้งได้'},
 {id:'alert', name:'เตือนภัยท่าคันโท', sub:'น้ำท่วม ไฟป่า พายุ และฝุ่น PM2.5', dept:'disaster', icon:'bell', c:['#f97316','#dc2626'], plat:['ios','android','web'], status:'live', aud:'citizen', rating:4.7, reviews:920, dl:11300, size:'19.8 MB', ver:'2.3.0', age:'4+', shot:['home','map','chart'],
  desc:'รับแจ้งเตือนภัยพิบัติตามพื้นที่ที่คุณอยู่ ดูระดับน้ำ ค่าฝุ่น และพยากรณ์อากาศ พร้อมแผนที่จุดอพยพและศูนย์พักพิง',
  feat:['แจ้งเตือนเร่งด่วนตามพื้นที่','ระดับน้ำจากสถานีวัดแบบเรียลไทม์','แผนที่จุดอพยพและศูนย์พักพิง','ค่าฝุ่น PM2.5 รายชั่วโมง'],
  news:'เพิ่มวิดเจ็ตค่าฝุ่นบนหน้าจอล็อก'},
 {id:'child', name:'ศพด. คอนเน็กต์', sub:'เชื่อมผู้ปกครองกับศูนย์พัฒนาเด็กเล็ก', dept:'edu', icon:'smile', c:['#3b82f6','#06b6d4'], plat:['ios','android'], status:'live', aud:'citizen', rating:4.9, reviews:540, dl:1800, size:'47.6 MB', ver:'2.0.0', age:'4+', shot:['home','list','chart'],
  desc:'ผู้ปกครองดูรูปกิจกรรม เมนูอาหาร และพัฒนาการของลูกได้ทุกวัน แจ้งลาและรับข่าวจากครูได้ทันที',
  feat:['ไทม์ไลน์รูปภาพกิจกรรมรายวัน','บันทึกพัฒนาการตามช่วงวัย','เมนูอาหารและข้อมูลภูมิแพ้','แจ้งลาและเช็กชื่อรับ-ส่ง'],
  news:'เพิ่มสมุดพกอิเล็กทรอนิกส์'},
 {id:'library', name:'ห้องสมุดดิจิทัล', sub:'อ่าน e-Book และหนังสือเสียงฟรี', dept:'edu', icon:'book', c:['#6366f1','#2563eb'], plat:['ios','android','pc','web'], status:'beta', aud:'citizen', rating:4.5, reviews:310, dl:3600, size:'54.2 MB', ver:'1.2.0', age:'4+', shot:['list','home','list'],
  desc:'ยืม e-Book นิตยสาร และหนังสือเสียงได้ฟรีด้วยบัตรประชาชน มีมุมความรู้สำหรับเด็ก ผู้สูงอายุ และเกษตรกร',
  feat:['ยืมคืน e-Book อัตโนมัติ','หนังสือเสียงสำหรับผู้สูงอายุ','อ่านได้แม้ไม่มีอินเทอร์เน็ต','กิจกรรมส่งเสริมการอ่าน'],
  news:'เพิ่มคลังความรู้ด้านการเกษตร'},
 {id:'health', name:'หมอใกล้บ้าน', sub:'นัดหมาย อสม. และติดตามสุขภาพ', dept:'health', icon:'health', c:['#22c55e','#0d9488'], plat:['ios','android','web'], status:'dev', aud:'citizen', rating:0, reviews:0, dl:0, size:'—', ver:'กำลังพัฒนา', age:'4+', shot:['home','chart','list'],
  desc:'เชื่อมประชาชนกับ อสม. และ รพ.สต. ในพื้นที่ จองคิวฉีดวัคซีน ตรวจคัดกรองโรค และบันทึกค่าความดันและน้ำตาลเพื่อให้เจ้าหน้าที่ติดตาม',
  feat:['นัดหมาย อสม. เยี่ยมบ้าน','บันทึกค่าความดันและน้ำตาล','เตือนเวลากินยาและวันนัดหมอ','ปรึกษาเจ้าหน้าที่ผ่านวิดีโอ'],
  news:'อยู่ระหว่างออกแบบ คาดว่าจะเปิดให้ใช้ในไตรมาส 3'},
 {id:'waste', name:'ธนาคารขยะ', sub:'คัดแยกขยะ สะสมแต้ม แลกของ', dept:'health', icon:'leaf', c:['#84cc16','#16a34a'], plat:['ios','android'], status:'live', aud:'citizen', rating:4.8, reviews:760, dl:6100, size:'27.4 MB', ver:'1.9.0', age:'4+', shot:['home','list','chart'],
  desc:'นำขยะรีไซเคิลมาขายที่ธนาคารขยะชุมชนแล้วสะสมแต้มในแอป ใช้แลกของหรือส่วนลดร้านค้าในชุมชน ดูตารางรถเก็บขยะได้ด้วย',
  feat:['สะสมแต้มจากขยะรีไซเคิล','ตารางรถเก็บขยะรายซอย','คู่มือคัดแยกขยะ 4 ประเภท','ร้านค้าที่ร่วมรายการ'],
  news:'เพิ่มการคำนวณปริมาณคาร์บอนที่ลดได้'},
 {id:'allowance', name:'เบี้ยยังชีพออนไลน์', sub:'ลงทะเบียน ตรวจสอบสิทธิ์ ยืนยันตัวตน', dept:'welfare', icon:'wallet', c:['#ec4899','#f43f5e'], plat:['ios','android','web'], status:'live', aud:'citizen', rating:4.6, reviews:690, dl:5200, size:'24.3 MB', ver:'2.2.0', age:'4+', shot:['home','pay','list'],
  desc:'ลงทะเบียนรับเบี้ยยังชีพผู้สูงอายุและคนพิการ ตรวจสอบวันโอนเงิน และยืนยันตัวตนประจำปีด้วยการสแกนใบหน้าโดยไม่ต้องเดินทางมาเทศบาล',
  feat:['ยืนยันตัวตนด้วยการสแกนใบหน้า','แจ้งเตือนวันโอนเงิน','ให้ลูกหลานดำเนินการแทนได้','ตัวอักษรใหญ่ อ่านง่าย'],
  news:'เพิ่มโหมดผู้ช่วย ให้ลูกหลานช่วยกรอกข้อมูล'},
 {id:'elder', name:'ผู้สูงวัยใส่ใจ', sub:'ดูแลผู้สูงอายุติดบ้านและติดเตียง', dept:'welfare', icon:'heart', c:['#f472b6','#a855f7'], plat:['ios','android','pc'], status:'beta', aud:'staff', rating:4.7, reviews:58, dl:220, size:'31.1 MB', ver:'1.1.0', age:'4+', shot:['list','map','chart'],
  desc:'เครื่องมือของ Care Giver และ อสม. สำหรับบันทึกการเยี่ยมบ้าน ประเมิน ADL และส่งต่อข้อมูลให้หน่วยบริการ ผู้บริหารดูภาพรวมผู้สูงอายุในพื้นที่ผ่าน PC',
  feat:['บันทึกการเยี่ยมบ้านพร้อมพิกัด','แบบประเมิน ADL','แผนที่ผู้สูงอายุกลุ่มเสี่ยง','รายงานส่ง สปสช.'],
  news:'เบต้า: เพิ่มการแจ้งเตือนเมื่อตรวจพบการล้ม'},
 {id:'exec', name:'Smart City Dashboard', sub:'ภาพรวมเมืองแบบเรียลไทม์สำหรับผู้บริหาร', dept:'exec', icon:'dash', c:['#111827','#6d5bff'], plat:['pc','ios','web'], status:'dev', aud:'staff', rating:0, reviews:0, dl:0, size:'—', ver:'กำลังพัฒนา', age:'4+', shot:['dash','chart','map'],
  desc:'รวมข้อมูลจากทุกแอปมาแสดงในจอเดียว ทั้งเรื่องร้องเรียน การจัดเก็บรายได้ การเบิกจ่ายงบ เหตุฉุกเฉิน และคุณภาพอากาศ ช่วยให้ผู้บริหารตัดสินใจจากข้อมูลจริง',
  feat:['KPI ของทุกกองในจอเดียว','แจ้งเตือนเมื่อตัวชี้วัดผิดปกติ','สรุปประเด็นด้วย AI ทุกเช้า','แสดงผลบนจอใหญ่ห้องประชุม'],
  news:'ต้นแบบหน้าจอเสร็จแล้ว อยู่ระหว่างเชื่อมต่อข้อมูล'},
 {id:'travel', name:'เที่ยวท่าคันโท', sub:'ที่เที่ยว ของดี OTOP และงานประเพณี', dept:'palad', icon:'mountain', c:['#14b8a6','#8b5cf6'], plat:['ios','android','web'], status:'dev', aud:'citizen', rating:0, reviews:0, dl:0, size:'—', ver:'กำลังพัฒนา', age:'4+', shot:['home','map','list'],
  desc:'แนะนำแหล่งท่องเที่ยว ร้านอาหาร และสินค้า OTOP ของท่าคันโท พร้อมปฏิทินงานประเพณี ให้สั่งซื้อสินค้าชุมชนได้จากในแอป',
  feat:['แผนที่ท่องเที่ยวพร้อมเส้นทาง','ตลาดออนไลน์สินค้า OTOP','ปฏิทินงานประเพณีและเทศกาล','สะสมแสตมป์เช็กอิน'],
  news:'อยู่ระหว่างรวบรวมข้อมูลร่วมกับกลุ่มวิสาหกิจชุมชน'},
];
const A = Object.fromEntries(APPS.map(a=>[a.id,a]));

const PLAT = {
  ios:{label:'iOS', long:'iPhone / iPad', path:'M6 4a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v16a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3zM11 19h2'},
  android:{label:'Android', long:'Android', path:'M5 4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM5 6h14M5 18h14'},
  pc:{label:'PC', long:'Windows / macOS', path:'M2 6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM8 21h8M12 17v4'},
  web:{label:'เว็บ', long:'เว็บเบราว์เซอร์', path:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20'},
};
const pIcon = p => `<svg class="i" viewBox="0 0 24 24" aria-label="${PLAT[p].label}"><path d="${PLAT[p].path}"/></svg>`;
const STATUS = {live:['live','พร้อมใช้งาน'], beta:['beta','เบต้า'], dev:['dev','กำลังพัฒนา']};

/* ===================== helpers ===================== */
const $ = s => document.querySelector(s);
const fmt = n => n>=1000 ? (n/1000).toFixed(n>=10000?0:1).replace('.0','')+'K' : String(n);
const grad = c => `linear-gradient(145deg,${c[0]},${c[1]})`;
const icon = (a, size) => `<div class="ic" style="background:${grad(a.c)}${size?`;width:${size}px;height:${size}px`:''}">${svg(a.icon)}</div>`;
const stars = r => '★★★★★'.slice(0,Math.round(r)) + '☆☆☆☆☆'.slice(0,5-Math.round(r));
/* ไฟล์ติดตั้งจริง (Android APK) — แอปที่ไม่อยู่ในรายการนี้ยังเป็นข้อมูลจำลอง · ไฟล์เสิร์ฟจากโดเมนเดียวกับระบบประปา (Caddy → /srv/appstore) */
/* ภาพหน้าจอจริงของแอป (ถ่ายจากแอปที่รันด้วยข้อมูลตัวอย่างล้วน) — แอปที่ไม่อยู่ในรายการนี้ยังใช้ภาพจำลอง */
const SHOTS = { water: ['/home/shots/water-1.jpg','/home/shots/water-2.jpg','/home/shots/water-3.jpg'].map(litUrl) };
const SHOT_ALT = { water: ['หน้างานประจำวัน รายชื่อผู้ใช้น้ำ','จดมิเตอร์ ถ่ายรูปให้ AI อ่านเลข','สำรวจแนวท่อบนแผนที่'] };
const APK_INFO = { water: { file:'prapasmart-staff.apk', who:'เจ้าหน้าที่กองการประปา (ต้องมีบัญชีที่ผู้ดูแลระบบให้)' } };
const APK = { water: 'https://167-172-66-22.sslip.io/store/apps/prapasmart-staff.apk' };
const getBtn = a => a.status==='dev' ? `<span class="get soon">เร็วๆ นี้</span>`
  : APK[a.id] ? `<a class="get" href="${APK[a.id]}" download data-apk="${a.id}" title="ดาวน์โหลดไฟล์ติดตั้ง Android (APK)">รับ</a>` : `<span class="get">รับ</span>`;
const tag = a => `<span class="tag ${STATUS[a.status][0]}">${STATUS[a.status][1]}</span>`;

function toast(msg){
  const t=$('#toast'); t.innerHTML=msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h=setTimeout(()=>t.classList.remove('show'),2600);
}

/* ===================== render: home ===================== */
function renderStats(){
  const total = APPS.reduce((s,a)=>s+a.dl,0);
  const live = APPS.filter(a=>a.status!=='dev').length;
  const items = [
    [APPS.length,'แอปพลิเคชันในระบบ'],
    [DEPTS.filter(d=>APPS.some(a=>a.dept===d.id)).length,'หน่วยงานที่มีแอปของตนเอง'],
    [fmt(total)+'+','ยอดดาวน์โหลด (จำลอง)'],
    [Math.round(live/APPS.length*100)+'%','เปิดให้ใช้แล้ว / เบต้า'],
  ];
  $('#stats').innerHTML = items.map(([b,s])=>`<div class="stat"><b class="en" data-count="${b}">${b}</b><span>${s}</span></div>`).join('');
}

function renderOrbit(){
  const picks=['tkt-plus','ems','tax','water','waste','alert','child','fix-it'];
  const o=$('#orbit');
  picks.forEach((id,i)=>{
    const ang = (i/picks.length)*Math.PI*2 - Math.PI/2;
    const r = i%2 ? 34 : 50;
    const el=document.createElement('div'); el.className='o';
    el.style.left=(50+Math.cos(ang)*r*0.92)+'%'; el.style.top=(50+Math.sin(ang)*r*0.92)+'%';
    el.style.animationDelay=(i*-.7)+'s';
    el.innerHTML=icon(A[id]); el.title=A[id].name; el.style.cursor='pointer';
    el.onclick=()=>openApp(id);
    o.appendChild(el);
  });
}

function renderStories(){
  const S=[
    {id:'tkt-plus', k:'แอปเด่นประจำสัปดาห์', h:'ท่าคันโท พลัส ซูเปอร์แอปของเมือง', p:'รวมทุกบริการไว้ในแอปเดียว เข้าสู่ระบบครั้งเดียวแล้วใช้ได้ทุกเรื่อง ตั้งแต่จ่ายภาษีไปจนถึงแจ้งเรื่องร้องเรียน', bg:'linear-gradient(135deg,#3b2bd9 0%,#7c3aed 55%,#db2777 120%)'},
    {id:'ems', k:'ช่วยชีวิต', h:'ฉุกเฉิน? กดปุ่มเดียว', p:'ส่งพิกัดถึงศูนย์สั่งการภายในไม่กี่วินาที', bg:'linear-gradient(160deg,#b91c1c,#ef4444 60%,#fb923c)'},
    {id:'exec', k:'กำลังจะมา', h:'ดูทั้งเมืองได้ในจอเดียว', p:'แดชบอร์ดสำหรับผู้บริหาร', bg:'linear-gradient(160deg,#0b0b12,#1e1b4b 60%,#4338ca)'},
  ];
  $('#stories').innerHTML = S.map(s=>{const a=A[s.id];return `
    <article class="story reveal" style="background:${s.bg}" data-app="${a.id}">
      <div class="deco">${svg(a.icon)}</div>
      <div><div class="k">${s.k}</div><h3>${s.h}</h3><p>${s.p}</p></div>
      <div class="foot">${icon(a)}<div><b>${a.name}</b><small>${D[a.dept].short}</small></div>${a.status==='dev'?'<span class="get" style="background:rgba(255,255,255,.85)">เร็วๆ นี้</span>':'<span class="get">รับ</span>'}</div>
    </article>`}).join('');
}

function renderCharts(){
  const top=[...APPS].filter(a=>a.dl).sort((a,b)=>b.dl-a.dl).slice(0,9);
  // column-major order so ranks read down each column
  const cols=3, rows=Math.ceil(top.length/cols), ordered=[];
  for(let r=0;r<rows;r++) for(let c=0;c<cols;c++){const i=c*rows+r; if(top[i]) ordered.push([top[i],i+1]);}
  const mq=matchMedia('(max-width:1080px)').matches;
  const list = mq ? top.map((a,i)=>[a,i+1]) : ordered;
  $('#charts').innerHTML = list.map(([a,n])=>`
    <div class="row" data-app="${a.id}"><div class="rk">${n}</div>${icon(a)}
      <div class="tx"><div class="nm">${a.name}</div><div class="sub">${a.sub}</div></div>${getBtn(a)}</div>`).join('');
}

function tileHTML(a){return `
  <div class="tile" data-app="${a.id}">
    ${icon(a)}
    <div><div class="nm">${a.name}</div><div class="sub">${D[a.dept].name}</div></div>
    <div class="desc2">${a.sub}</div>
    <div class="meta"><div class="chips-mini">${a.plat.map(pIcon).join('')}</div>${getBtn(a)}</div>
  </div>`}
function renderShelves(){
  $('#shelf-citizen').innerHTML = APPS.filter(a=>a.aud==='citizen').map(tileHTML).join('');
  $('#shelf-staff').innerHTML = APPS.filter(a=>a.aud==='staff').map(tileHTML).join('');
}

function renderDepts(){
  $('#dept-grid').innerHTML = DEPTS.map(d=>{
    const apps=APPS.filter(a=>a.dept===d.id);
    return `<div class="dept" data-dept="${d.id}">
      <div class="glow" style="background:${grad(d.c)}"></div>
      <div class="badge" style="background:${grad(d.c)}">${svg(d.icon)}</div>
      <b>${d.name}</b><span>${apps.length} แอป</span>
      <div class="stack">${apps.map(a=>icon(a)).join('')}</div>
    </div>`}).join('');
}

/* ===================== all apps w/ filters ===================== */
const F = {plat:'all', aud:'all', dept:'all', q:''};
function renderFilters(){
  const plats=[['all','ทั้งหมด'],...Object.entries(PLAT).map(([k,v])=>[k,v.label])];
  $('#seg-plat').innerHTML = plats.map(([k,l])=>`<button data-plat="${k}" class="${F.plat===k?'on':''}">${k!=='all'?pIcon(k):''}${l}</button>`).join('');
  $('#seg-aud').innerHTML = [['all','ทุกกลุ่ม'],['citizen','ประชาชน'],['staff','เจ้าหน้าที่']].map(([k,l])=>`<button data-aud="${k}" class="${F.aud===k?'on':''}">${l}</button>`).join('');
  $('#chips').innerHTML = `<button class="chip ${F.dept==='all'?'on':''}" data-dept-f="all">ทุกหน่วยงาน</button>` +
    DEPTS.map(d=>`<button class="chip ${F.dept===d.id?'on':''}" data-dept-f="${d.id}"><span class="dot" style="background:${d.c[0]}"></span>${d.short}</button>`).join('');
}
function renderGrid(){
  const q=F.q.trim().toLowerCase();
  const list=APPS.filter(a=>
    (F.plat==='all'||a.plat.includes(F.plat)) &&
    (F.aud==='all'||a.aud===F.aud) &&
    (F.dept==='all'||a.dept===F.dept) &&
    (!q || (a.name+a.sub+a.desc+D[a.dept].name).toLowerCase().includes(q)));
  $('#count').textContent = `พบ ${list.length} จาก ${APPS.length} แอป` + (q?` สำหรับ “${F.q}”`:'');
  $('#grid').innerHTML = list.length ? list.map(a=>`
    <div class="card" data-app="${a.id}">${icon(a)}
      <div class="tx"><div class="nm">${a.name}</div><div class="sub">${a.sub}</div>
        <div class="plats">${a.plat.map(pIcon).join('')}<span style="margin-left:4px">${tag(a)}</span></div></div>
      ${getBtn(a)}</div>`).join('')
    : `<div class="empty">ไม่พบแอปที่ตรงกับเงื่อนไข ลองเปลี่ยนตัวกรองดูอีกครั้ง</div>`;
}

/* ===================== executive overview ===================== */
function renderOverview(){
  const max=Math.max(...DEPTS.map(d=>APPS.filter(a=>a.dept===d.id).length));
  $('#bars').innerHTML = DEPTS.map(d=>{const n=APPS.filter(a=>a.dept===d.id).length;return `
    <div class="bar"><span class="lb" title="${d.name}">${d.short}</span><div class="track"><div class="fill" data-w="${n/max*100}" style="width:0;background:${grad(d.c)}"></div></div><b>${n}</b></div>`}).join('');

  const cnt={live:0,beta:0,dev:0}; APPS.forEach(a=>cnt[a.status]++);
  const col={live:'#12b76a',beta:'#2e90fa',dev:'#f79009'};
  let acc=0; const C=2*Math.PI*42;
  const arcs=Object.keys(cnt).map(k=>{const f=cnt[k]/APPS.length; const s=`<circle r="42" cx="60" cy="60" fill="none" stroke="${col[k]}" stroke-width="16" stroke-dasharray="${f*C-2} ${C}" stroke-dashoffset="${-acc*C}" transform="rotate(-90 60 60)"/>`; acc+=f; return s}).join('');
  $('#donut').innerHTML = `<svg viewBox="0 0 120 120"><circle r="42" cx="60" cy="60" fill="none" stroke="var(--surface-2)" stroke-width="16"/>${arcs}<text x="60" y="58" text-anchor="middle" font-family="Plus Jakarta Sans" font-weight="800" font-size="24" fill="var(--text)">${APPS.length}</text><text x="60" y="75" text-anchor="middle" font-size="10" fill="var(--muted)">แอป</text></svg>
    <div class="legend">${Object.keys(cnt).map(k=>`<div><i style="background:${col[k]}"></i>${STATUS[k][1]}<b>${cnt[k]}</b></div>`).join('')}</div>`;

  const groups=[['ประชาชน','citizen'],['เจ้าหน้าที่','staff']];
  $('#matrix').innerHTML = `<tr><th>แพลตฟอร์ม</th>${groups.map(g=>`<th>${g[0]}</th>`).join('')}<th>รวม</th></tr>` +
    Object.entries(PLAT).map(([k,v])=>{const row=groups.map(([,g])=>APPS.filter(a=>a.aud===g&&a.plat.includes(k)).length);
      return `<tr><td>${pIcon(k)} ${v.long}</td>${row.map(n=>`<td class="${n?'y':'n'}">${n}</td>`).join('')}<td><b>${row[0]+row[1]}</b></td></tr>`}).join('');

  const phases=[
    ['PHASE 1','พร้อมใช้งานแล้ว','live'],
    ['PHASE 2','ทดสอบกับผู้ใช้จริง (เบต้า)','beta'],
    ['PHASE 3','กำลังพัฒนา','dev'],
  ];
  $('#roadmap').innerHTML = phases.map(([p,h,s])=>`<div class="phase"><div class="ph">${p}</div><h5>${h}</h5><ul>${APPS.filter(a=>a.status===s).map(a=>`<li data-app="${a.id}">${icon(a)}<span>${a.name}</span><span style="margin-left:auto;color:var(--muted);font-size:12.5px">${D[a.dept].short}</span></li>`).join('')}</ul></div>`).join('');
}

/* ===================== mock screenshots ===================== */
function screen(a, type, pc){
  const g=grad(a.c), c0=a.c[0];
  const lines=(n)=>Array.from({length:n},(_,i)=>`<div class="bk li"><div class="av" style="background:${i%2?c0+'33':g}"></div><div class="grow"><div class="ln m"></div><div class="ln s"></div></div><span class="pill" style="background:${c0}22;color:${c0}">${['ใหม่','กำลังดำเนินการ','เสร็จสิ้น'][i%3]}</span></div>`).join('');
  const bars=`<div class="bars">${[40,62,48,80,56,90,72].map((h,i)=>`<i style="height:${h}%;background:${i===5?g:c0+'40'}"></i>`).join('')}</div>`;
  const map=`<div class="mapbox"><div class="water"></div>${[[20,30],[55,22],[70,60],[35,65],[80,35]].map(([x,y],i)=>`<span class="pin" style="left:${x}%;top:${y}%;background:${i===2?'#ef4444':c0}"></span>`).join('')}</div>`;
  const kpis=`<div class="kpis">${['1,284','96%','42'].map((n,i)=>`<div class="bk"><small style="color:#888">${['รายการ','สำเร็จ','รอดำเนินการ'][i]}</small><b style="color:${i===0?c0:'#111'}">${n}</b></div>`).join('')}</div>`;
  let body='';
  switch(type){
    case 'home': body=`<div class="bk" style="background:${g};color:#fff"><small>ยินดีต้อนรับ</small><div class="big-n" style="font-size:17px">สวัสดีครับ คุณสมชาย</div><small>มี 2 รายการที่ต้องดำเนินการ</small></div>
      <div class="kpis" style="grid-template-columns:repeat(4,1fr)">${['home','receipt','report','bell'].map(k=>`<div class="bk" style="display:grid;place-items:center;padding:8px;color:${c0}">${svg(k)}</div>`).join('')}</div>${lines(3)}`; break;
    case 'list': body=lines(6); break;
    case 'chart': body=`<div class="bk"><small style="color:#888">ภาพรวมเดือนนี้</small><div class="big-n" style="color:${c0}">+24%</div>${bars}</div>${kpis}${lines(2)}`; break;
    case 'map': body=`${map}<div class="bk li"><div class="av" style="background:${g}"></div><div class="grow"><div class="ln m"></div><div class="ln s"></div></div></div>`; break;
    case 'pay': body=`<div class="bk" style="text-align:center"><small style="color:#888">ยอดที่ต้องชำระ</small><div class="big-n" style="color:${c0}">฿ 1,250.00</div><small style="color:#888">ครบกำหนด 30 พ.ย.</small>
      <div style="width:90px;height:90px;margin:10px auto;border-radius:8px;background:repeating-conic-gradient(#111 0 25%,#fff 0 50%) 0 0/18px 18px;border:6px solid #fff;outline:1px solid #eee"></div></div><div class="btnm" style="background:${g}">ชำระด้วย QR</div>${lines(1)}`; break;
    case 'sos': body=`<div style="flex:1;display:grid;place-items:center"><div style="width:120px;height:120px;border-radius:50%;background:${g};display:grid;place-items:center;color:#fff;font:800 26px 'Plus Jakarta Sans';box-shadow:0 0 0 14px ${c0}22,0 0 0 28px ${c0}11">SOS</div></div><div class="bk" style="text-align:center"><small style="color:#888">ตำแหน่งปัจจุบัน</small><div class="ln m" style="margin:6px auto"></div></div>`; break;
    case 'dash': body=`${kpis}<div class="bk">${bars}</div>${pc?map:lines(2)}`; break;
  }
  if(pc){
    return `<div class="scr"><div class="side" style="background:${g}"><b style="font-size:11px;margin-bottom:8px">${a.name}</b>${[1,0,0,0,0].map(o=>`<i class="${o?'on':''}" style="width:${60+Math.random()*30}%"></i>`).join('')}</div>
      <div class="main"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:12px">${a.sub}</b><span class="pill" style="background:${c0}22;color:${c0}">ท่าคันโท</span></div>${body}</div></div>`;
  }
  return `<div class="scr"><div style="background:${g}"><div class="sb"><span>9:41</span><span>●●● ▮</span></div><div class="hd"><b>${a.name}</b><small>${a.sub}</small></div></div>
    <div class="ct">${body}</div><div class="tb">${[0,1,2,3].map(i=>`<i style="${i===0?'background:'+c0:''}"></i>`).join('')}</div></div>`;
}

/* ===================== detail sheet ===================== */
let curDevice='phone';
function openApp(id, push=true){
  const a=A[id]; if(!a) return;
  const d=D[a.dept];
  const hasPhone=a.plat.some(p=>p==='ios'||p==='android');
  const hasPC=a.plat.some(p=>p==='pc'||p==='web');
  curDevice = hasPhone ? 'phone' : 'pc';
  const dlBtns = a.status==='dev'
    ? `<button data-notify="${a.id}">${svg('bell')}<span><small>ยังไม่เปิดให้ใช้</small>แจ้งเตือนเมื่อพร้อม</span></button>`
    : a.plat.map((p,i)=>APK[a.id]&&p==='android'
      ? `<a class="dlb ${i?'alt':''}" href="${APK[a.id]}" download data-apk="${a.id}">${pIcon(p)}<span><small>ดาวน์โหลดไฟล์ติดตั้ง (APK)</small>${PLAT[p].long}</span></a>`
      : `<button class="${i?'alt':''}" data-dl="${p}">${pIcon(p)}<span><small>${p==='web'?'เปิดใช้งานบน':'ดาวน์โหลดสำหรับ'}</small>${PLAT[p].long}</span></button>`).join('');
  const dist=[.72,.18,.06,.02,.02];
  const reviews = a.status==='dev' ? '' : `
    <div class="d-sec"><h3>คะแนนและรีวิว</h3>
      <div class="rating"><div class="big">${a.rating.toFixed(1)}<small>จาก 5 · ${a.reviews.toLocaleString('th-TH')} คะแนน</small></div>
        <div>${dist.map((v,i)=>`<div class="rb"><span class="stars" style="font-size:9px">${'★'.repeat(5-i)}</span><div class="track"><i style="width:${v*100}%"></i></div></div>`).join('')}</div></div>
      <div class="reviews">
        <div class="review"><div class="t">ใช้ง่ายมาก<span class="stars">★★★★★</span></div><div class="who">ประชาชน ต.ท่าคันโท · 2 สัปดาห์ที่แล้ว</div><p>ไม่ต้องเดินทางมาเทศบาลแล้ว ทำเสร็จในไม่กี่นาที เจ้าหน้าที่ตอบกลับเร็วมาก</p></div>
        <div class="review"><div class="t">อยากให้เพิ่มฟีเจอร์<span class="stars">★★★★☆</span></div><div class="who">ผู้ใช้งาน · 1 เดือนที่แล้ว</div><p>ใช้งานดีครับ อยากให้รองรับการแจ้งเตือนผ่าน LINE มากขึ้น</p></div>
      </div></div>`;
  const related=APPS.filter(x=>x.dept===a.dept&&x.id!==a.id);
  const others = related.length?related:APPS.filter(x=>x.aud===a.aud&&x.id!==a.id).slice(0,3);
  $('#sheet-body').innerHTML = `
    <div class="d-head"><div class="bg" style="background:${grad(a.c)}"></div>${icon(a)}
      <div class="tx"><div class="dp">${d.name}</div><h2>${a.name}</h2><div class="s">${a.sub}</div>${tag(a)}
        <div class="dl">${dlBtns}</div></div></div>
    <div class="d-stats">
      <div><small>คะแนน</small><b>${a.rating?a.rating.toFixed(1):'—'}</b><span class="stars">${a.rating?stars(a.rating):'ยังไม่มีคะแนน'}</span></div>
      <div><small>ดาวน์โหลด</small><b>${a.dl?fmt(a.dl):'—'}</b><span>ครั้ง</span></div>
      <div><small>ผู้ใช้</small><b style="font-size:16px;padding:3px 0">${a.aud==='citizen'?'ประชาชน':'เจ้าหน้าที่'}</b><span>กลุ่มเป้าหมาย</span></div>
      <div><small>แพลตฟอร์ม</small><b style="display:flex;gap:6px;justify-content:center;font-size:18px;padding:3px 0">${a.plat.map(pIcon).join('')}</b><span>${a.plat.length} ระบบ</span></div>
      <div><small>อายุ</small><b>${a.age}</b><span>ปีขึ้นไป</span></div>
    </div>
    <div class="d-sec">
      <div class="dev-tabs"><h3>ตัวอย่างหน้าจอ</h3>
        ${hasPhone&&hasPC?`<div class="seg" id="dev-seg"><button data-dev="phone" class="on">${pIcon('ios')}มือถือ</button><button data-dev="pc">${pIcon('pc')}คอมพิวเตอร์</button></div>`:''}</div>
      <div class="shots" id="shots"></div>
    </div>
    <div class="d-sec prose"><h3>เกี่ยวกับแอปนี้</h3><p>${a.desc}</p>
      <div class="feat">${a.feat.map(f=>`<div>${svg('check')}<span>${f}</span></div>`).join('')}</div></div>
    <div class="d-sec"><h3>มีอะไรใหม่</h3><div class="news"><div class="v"><span>เวอร์ชัน ${a.ver}</span><span>${a.status==='dev'?'แผนงาน':'อัปเดตล่าสุด'}</span></div>${a.news}</div></div>
    ${reviews}
    <div class="d-sec"><h3>ข้อมูล</h3><div class="info">
      <div><small>ผู้พัฒนา</small><b>เทศบาลตำบลท่าคันโท</b></div>
      <div><small>หน่วยงานรับผิดชอบ</small><b>${d.name}</b></div>
      <div><small>ขนาด</small><b>${a.size}</b></div>
      <div><small>เวอร์ชัน</small><b>${a.ver}</b></div>
      <div><small>ภาษา</small><b>ไทย, อังกฤษ</b></div>
      <div><small>ราคา</small><b>ฟรี</b></div>
      <div><small>รองรับ</small><b>${a.plat.map(p=>PLAT[p].long).join(', ')}</b></div>
      <div><small>ความเป็นส่วนตัว</small><b>เป็นไปตาม PDPA</b></div>
      <div><small>สถานะ</small><b>${STATUS[a.status][1]}</b></div>
    </div></div>
    <div class="d-sec"><h3>${related.length?'แอปอื่นจาก'+d.short:'แอปที่คุณอาจสนใจ'}</h3><div class="related">${others.map(x=>`
      <div class="card" data-app="${x.id}">${icon(x,56)}<div class="tx"><div class="nm">${x.name}</div><div class="sub">${x.sub}</div></div>${getBtn(x)}</div>`).join('')}</div></div>`;
  renderShots(a);
  $('#sheet').classList.add('open'); $('#scrim').classList.add('open');
  document.body.style.overflow='hidden';
  $('#sheet-body').scrollTop=0;
  if(push && location.hash!=='#app/'+id) history.pushState({app:id},'', '#app/'+id);
}
function renderShots(a){
  const pc=curDevice==='pc';
  // มีภาพจริง + ดูแบบมือถือ → ใช้ภาพจริงของแอป · แบบคอมพิวเตอร์ไม่มีภาพจริง จึงยังใช้ภาพจำลอง
  if(SHOTS[a.id] && !pc){
    $('#shots').innerHTML = SHOTS[a.id].map((src,i)=>`<div class="shot phone real"><img src="${src}" alt="${SHOT_ALT[a.id][i]}" loading="lazy"></div>`).join('');
    return;
  }
  $('#shots').innerHTML = a.shot.map(t=>`<div class="shot ${pc?'pc':'phone'}">${screen(a,t,pc)}</div>`).join('');
}
function closeApp(push=true){
  $('#sheet').classList.remove('open'); $('#scrim').classList.remove('open');
  document.body.style.overflow='';
  if(push && location.hash.startsWith('#app/')) history.pushState({},'',location.pathname+location.search);
}

/* ===================== ยืนยันก่อนดาวน์โหลด APK ===================== */
function confirmApk(id, opener){
  const a=A[id], info=APK_INFO[id]||{}, url=APK[id];
  if(!a||!url) return;
  document.getElementById('apkPop')?.remove();
  const isAndroid=/Android/i.test(navigator.userAgent);
  const el=document.createElement('div');
  el.id='apkPop'; el.className='apk-pop';
  el.innerHTML=`<div class="apk-card" role="alertdialog" aria-modal="true" aria-labelledby="apkT" aria-describedby="apkD">
    <div class="apk-head">${icon(a,44)}<div><h3 id="apkT">ดาวน์โหลดไฟล์ติดตั้ง (APK)</h3><small>${a.name} · ${a.size}</small></div></div>
    <div id="apkD">
      <p><b>นี่คือไฟล์ APK</b> — ไฟล์ติดตั้งแอปสำหรับ Android ที่ดาวน์โหลดตรงจากเทศบาล ไม่ได้ผ่าน Google Play</p>
      <ul>
        <li>ใช้ได้เฉพาะโทรศัพท์/แท็บเล็ต <b>Android</b> (iPhone ติดตั้งไม่ได้)</li>
        <li>แอปนี้สำหรับ ${info.who||'ผู้ที่ได้รับสิทธิ์'}</li>
        <li>ดาวน์โหลดเสร็จ เปิดไฟล์ แล้วกด “อนุญาต” ติดตั้งจากแหล่งที่ไม่รู้จัก ถ้าระบบถาม</li>
        <li>รับไฟล์ <b>จากหน้านี้ของเทศบาลเท่านั้น</b> อย่าติดตั้ง APK ที่ส่งต่อมาจากที่อื่น</li>
      </ul>
      ${isAndroid?'':'<p class="apk-warn">ตอนนี้คุณไม่ได้เปิดจากอุปกรณ์ Android — ดาวน์โหลดเก็บไว้แล้วนำไปติดตั้งบนมือถือ Android ได้</p>'}
    </div>
    <div class="apk-act"><button type="button" data-apk-cancel>ยกเลิก</button><button type="button" class="go" data-apk-go>ดาวน์โหลด APK</button></div>
  </div>`;
  document.body.appendChild(el);
  const close=()=>{ el.remove(); document.removeEventListener('keydown',onKey,true); opener?.focus?.(); };
  const onKey=e=>{ if(e.key==='Escape'){ e.stopPropagation(); close(); } };
  document.addEventListener('keydown',onKey,true);
  el.addEventListener('click',e=>{ if(e.target===el||e.target.closest('[data-apk-cancel]')) close(); });
  el.querySelector('[data-apk-go]').addEventListener('click',()=>{
    const l=document.createElement('a'); l.href=url; l.download=info.file||''; document.body.appendChild(l); l.click(); l.remove();   // เริ่มดาวน์โหลดหลังกดยืนยันเท่านั้น
    el.remove(); document.removeEventListener('keydown',onKey,true);
    toast('⬇️ เริ่มดาวน์โหลดแล้ว — ดูไฟล์ในโฟลเดอร์ดาวน์โหลดของเครื่อง');
  });
  el.querySelector('[data-apk-go]').focus();
}

/* ===================== events ===================== */
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-apk],[data-app],[data-dept],[data-plat],[data-aud],[data-dept-f],[data-dl],[data-notify],[data-dev]');
  if(!t) return;
  if(t.dataset.apk){ e.preventDefault(); e.stopPropagation(); confirmApk(t.dataset.apk, t); return; }   // ต้องยืนยันก่อนทุกครั้ง — นี่คือไฟล์ติดตั้ง ไม่ใช่การเปิดหน้าเว็บ
  if(t.dataset.dl){ toast(`📦 นี่คือเว็บจำลอง ยังไม่มีไฟล์ติดตั้งจริงสำหรับ ${PLAT[t.dataset.dl].long}`); return; }
  if(t.dataset.notify){ toast(`🔔 เราจะแจ้งเตือนเมื่อ “${A[t.dataset.notify].name}” เปิดให้ใช้งาน`); return; }
  if(t.dataset.dev){ curDevice=t.dataset.dev; document.querySelectorAll('#dev-seg button').forEach(b=>b.classList.toggle('on',b===t)); renderShots(A[location.hash.slice(5)]||APPS[0]); return; }
  if(t.dataset.app){ e.preventDefault(); openApp(t.dataset.app); return; }
  if(t.dataset.dept){ F.dept=t.dataset.dept; renderFilters(); renderGrid(); $('#all').scrollIntoView(); return; }
  if(t.dataset.plat){ F.plat=t.dataset.plat; renderFilters(); renderGrid(); return; }
  if(t.dataset.aud){ F.aud=t.dataset.aud; renderFilters(); renderGrid(); return; }
  if(t.dataset.deptF){ F.dept=t.dataset.deptF; renderFilters(); renderGrid(); return; }
});
$('#close').onclick=()=>closeApp(); $('#scrim').onclick=()=>closeApp();
document.addEventListener('keydown',e=>{ if(e.key==='Escape') closeApp(); if(e.key==='/'&&document.activeElement!==$('#q')){e.preventDefault();$('#q').focus();} });
window.addEventListener('popstate',()=>route());
function route(){ const m=location.hash.match(/^#app\/(.+)$/); if(m&&A[m[1]]) openApp(m[1],false); else closeApp(false); }

let qT; $('#q').addEventListener('input',e=>{ F.q=e.target.value; renderGrid(); clearTimeout(qT); qT=setTimeout(()=>{ if(F.q) $('#all').scrollIntoView({behavior:'smooth'}); },350); });

// theme
const root=document.documentElement;
try{ const s=localStorage.getItem('lit-theme'); if(s) root.dataset.theme=s; }catch(_){}
$('#theme').onclick=()=>{
  const dark = root.dataset.theme ? root.dataset.theme==='dark' : matchMedia('(prefers-color-scheme:dark)').matches;
  root.dataset.theme = dark?'light':'dark';
  try{ localStorage.setItem('lit-theme',root.dataset.theme); }catch(_){}
};

// nav highlight
const secs=['today','top','depts','all','overview'].map(id=>document.getElementById(id));
const spy=new IntersectionObserver(es=>{es.forEach(en=>{ if(en.isIntersecting){ const id=en.target.id;
  document.querySelectorAll('#nav a,#tabbar a').forEach(a=>a.classList.toggle('on',a.getAttribute('href')==='#'+id)); }})},{rootMargin:'-45% 0px -50% 0px'});
secs.forEach(s=>s&&spy.observe(s));

// reveal + bars animation
const rv=new IntersectionObserver(es=>es.forEach(en=>{ if(en.isIntersecting){ en.target.classList.add('in');
  en.target.querySelectorAll('.fill').forEach(f=>f.style.width=f.dataset.w+'%'); rv.unobserve(en.target);} }),{threshold:.12});

/* ===================== บัญชีผู้ใช้ — ใช้ล็อกอินกลางของ Log in by Toe (คุกกี้เซสชันของโดเมนเดียวกัน) =====================
   สโตร์ไม่มีโปรไฟล์ รูปโปรไฟล์ หรือเมนูบัญชีของตัวเอง — ทุกอย่างเกี่ยวกับบัญชีอยู่ที่หน้า /account.html ของระบบกลางที่เดียว
   ที่นี่มีแค่ปุ่มเดียว: ยังไม่ล็อกอิน = "เข้าสู่ระบบ" · ล็อกอินอยู่ = "บัญชีของฉัน" (พาไปหน้าบัญชี) */
const Session=(()=>{
  const box=$('#acct');
  const ICON='<svg class="i" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"/></svg>';
  const loginHref=()=>litUrl('/login.html')+'?next='+encodeURIComponent(location.pathname+location.search);
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // ล็อกอินอยู่ = รูปโปรไฟล์ + ชื่อ (กดไปหน้าบัญชี) · โหลดสคริปต์อวตาร์เฉพาะตอนล็อกอินแล้ว (ไฟล์นี้ต้องล็อกอินก่อนถึงโหลดได้)
  const loadAvatars=()=>window.LITAvatar?Promise.resolve():new Promise(res=>{ const s=document.createElement('script'); s.src=litUrl('/js/avatars.js'); s.onload=s.onerror=()=>res(); document.head.appendChild(s); });
  const av=(user,size)=>window.LITAvatar?LITAvatar.html(user,size):ICON;
  let registration=false, popOpen=false;
  const post=async(path,body)=>{
    const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'same-origin'});
    const out=await r.json().catch(()=>({ok:false}));
    if(!out.ok) throw new Error(out.error||'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง');
    return out;
  };
  // popup การ์ดเดียว: ยังไม่ล็อกอิน = ฟอร์มชื่อผู้ใช้/รหัสผ่าน + ลิงก์สมัคร · ล็อกอินแล้ว = รายละเอียดโปรไฟล์ย่อ + ลิงก์ + ออกจากระบบ
  const cardOut=()=>`<form class="ap-form" id="apForm" novalidate>
      <b class="ap-title">เข้าสู่ระบบ</b>
      <label>ชื่อผู้ใช้<input id="apUser" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
      <label>รหัสผ่าน<input id="apPass" type="password" autocomplete="current-password" required></label>
      <p class="ap-err" id="apErr" role="alert"></p>
      <button class="ap-go" id="apGo" type="submit">เข้าสู่ระบบ</button>
      ${registration?'<a class="ap-sub" href="'+litUrl('/login.html?tab=signup')+'">ยังไม่มีบัญชี? สร้างบัญชีใหม่</a>':''}
    </form>`;
  const cardIn=user=>`<div class="ap-head">${av(user,'m')}<div><b>${esc(user.displayName||user.username)}</b><small>@${esc(user.username)}</small><span class="ap-role">${esc(user.roleLabel||user.role)}</span></div></div>
    <div class="ap-links">
      <a href="${litUrl('/portal.html')}">ระบบของฉัน</a>
      <a href="${litUrl('/account.html')}">บัญชีของฉัน / แก้ไขโปรไฟล์</a>
      ${user.role==='admin'?`<a href="${litUrl('/admin.html')}">จัดการผู้ใช้</a>`:''}
      <button type="button" id="acctOut" class="ap-out">ออกจากระบบ</button>
    </div>`;
  const render=user=>{
    box.innerHTML=`<div class="acct-wrap${popOpen?' open':''}">
      <button type="button" class="acct-btn${user?' me':''}" aria-haspopup="true" aria-expanded="${popOpen}" aria-controls="acctPop">${user?av(user,'xs')+`<span class="lbl">${esc(user.displayName||user.username)}</span>`:ICON+'<span class="lbl">เข้าสู่ระบบ</span>'}</button>
      <div class="acct-pop" id="acctPop"><div class="ap-card">${user?cardIn(user):cardOut()}</div></div></div>`;
    const wrap=box.querySelector('.acct-wrap'), btn=wrap.querySelector('.acct-btn');
    const set=on=>{ popOpen=on; wrap.classList.toggle('open',on); btn.setAttribute('aria-expanded',String(on)); };
    btn.addEventListener('click',()=>{ set(!popOpen); if(popOpen&&!user) $('#apUser').focus(); });   // มือถือ/คีย์บอร์ด: กดสลับเปิด-ปิด
    wrap.addEventListener('keydown',e=>{ if(e.key==='Escape'){ set(false); btn.focus(); } });
    if(!user){
      $('#apForm').addEventListener('submit',async e=>{
        e.preventDefault();
        const username=$('#apUser').value.trim(), password=$('#apPass').value, err=$('#apErr'), go=$('#apGo');
        if(!username||!password){ err.textContent='กรอกชื่อผู้ใช้และรหัสผ่าน'; return; }
        err.textContent=''; go.disabled=true; go.textContent='กำลังตรวจสอบ…';
        try{
          const out=await post('/api/auth/login',{username,password});
          if(out.user?.mustChange){ location.href=litUrl('/account.html'); return; }   // รหัสชั่วคราวต้องเปลี่ยนก่อน
          popOpen=false; await load();                                          // ล็อกอินแล้วอยู่หน้าเดิม
        }catch(ex){
          err.textContent=ex instanceof TypeError?'ติดต่อเซิร์ฟเวอร์ไม่ได้':ex.message;
          go.disabled=false; go.textContent='เข้าสู่ระบบ'; $('#apPass').value=''; $('#apPass').focus();
        }
      });
      $('#apForm').addEventListener('input',()=>{ $('#apErr').textContent=''; });
    }else{
      $('#acctOut').addEventListener('click',async()=>{
        try{ await post('/api/auth/logout',{}); }catch(e){}
        popOpen=false; load();   // ออกแล้วกลับเป็นปุ่ม "เข้าสู่ระบบ" ในหน้าเดิม
      });
    }
  };
  document.addEventListener('click',e=>{ if(popOpen&&!box.contains(e.target)){ popOpen=false; box.querySelector('.acct-wrap')?.classList.remove('open'); box.querySelector('.acct-btn')?.setAttribute('aria-expanded','false'); } });
  async function load(){
    let user=null;
    try{ const r=await fetch('/api/auth/status',{cache:'no-store',credentials:'same-origin'}); const s=await r.json(); user=s.user||null; registration=!!s.registration; }catch(e){}
    if(user) await loadAvatars();
    render(user);
  }
  window.addEventListener('pageshow',e=>{ if(e.persisted) load(); });   // กดย้อนกลับมาจากหน้าล็อกอิน/บัญชี → อัปเดตสถานะ
  render(null); load();
})();

/* ===================== init ===================== */
renderStats(); renderOrbit(); renderStories(); renderCharts(); renderShelves(); renderDepts();
renderFilters(); renderGrid(); renderOverview();
$('#today-date').textContent = new Date().toLocaleDateString('th-TH',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
document.querySelectorAll('.reveal').forEach(el=>rv.observe(el));
matchMedia('(max-width:1080px)').addEventListener('change',renderCharts);
route();
