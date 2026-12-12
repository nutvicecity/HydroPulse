/**
 * Log in by Toe — อวตาร์สำเร็จรูป 20 แบบ (SVG วาดเอง) + ตัวช่วยแสดงรูปโปรไฟล์
 * ใช้ร่วมกันทุกหน้า: บัญชีของฉัน · จัดการผู้ใช้ · เว็บสโตร์ · ระบบอื่นที่อยากแสดงรูปผู้ใช้แบบเดียวกัน
 *
 *   LITAvatar.html(user, "m")      → <span class="avatar av-m">…</span>   (ขนาด xs/s/m/l/xl ตาม css/app.css)
 *   LITAvatar.htmlPx(user, 40)     → ขนาดพิกเซลเอง (ใช้ style แบบ inline — เฉพาะหน้าที่ CSP อนุญาต เช่น /store/)
 *   user = ออบเจ็กต์จาก /api/auth/status  (user.avatar = {type:"preset",id} | {type:"photo",url} | null)
 *   ไม่มีรูป → แสดงตัวอักษรแรกของชื่อ
 * ไอดีอวตาร์ (a01–a20) ต้องตรงกับ PRESET_IDS ใน src/auth.mjs
 */
window.LITAvatar = (() => {
  const SK={l:'#f6d5b8',m:'#e9b88c',t:'#d29a68',b:'#b27849',d:'#8a5834',x:'#664126'};
  const frame=(bg,inner)=>`<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false"><rect width="100" height="100" fill="${bg}"/><circle cx="80" cy="18" r="30" fill="#fff" opacity=".16"/>${inner}</svg>`;

  function person(o){
    const s=o.skin,h=o.hair,hs=o.hs||'short',acc=o.acc||[];
    const has=n=>acc.includes(n);
    const fr=`<path d="M31 46c-2-19 8-28 19-28s21 9 19 28c-3-8-9-12-19-12s-16 4-19 12z" fill="${h}"/>`;
    let back='',front='';
    switch(hs){
      case 'short': front=fr; break;
      case 'long': back=`<path d="M27 52c-4-24 8-35 23-35s27 11 23 35v26H27z" fill="${h}"/>`; front=fr; break;
      case 'bob': back=`<path d="M28 48c-3-22 8-31 22-31s25 9 22 31v13H28z" fill="${h}"/>`; front=fr; break;
      case 'bun': back=`<circle cx="50" cy="13" r="8" fill="${h}"/>`; front=fr; break;
      case 'pony': back=`<path d="M66 34c15-1 19 17 8 34-1-11-4-17-9-21z" fill="${h}"/>`; front=fr; break;
      case 'afro': back=`<g fill="${h}"><circle cx="29" cy="42" r="11"/><circle cx="38" cy="27" r="13"/><circle cx="62" cy="27" r="13"/><circle cx="71" cy="42" r="11"/><circle cx="50" cy="22" r="13"/></g>`; front=`<path d="M32 43c2-9 10-13 18-13s16 4 18 13c-4-4-10-7-18-7s-14 3-18 7z" fill="${h}"/>`; break;
      case 'spiky': front=`<path d="M30 46l-3-17 10 7 3-15 9 11 9-11 3 15 10-7-3 17c-3-9-9-13-19-13s-16 4-19 13z" fill="${h}"/>`; break;
      case 'side': front=`<path d="M31 46c-3-20 9-29 20-28 12 1 21 9 18 28-1-6-4-10-8-12-9 4-18 4-26 0-2 2-3 7-4 12z" fill="${h}"/>`; break;
      case 'bald': break;
    }
    let a='';
    if(has('hardhat')) a+=`<path d="M30 40c0-13 9-21 20-21s20 8 20 21z" fill="#ffb703"/><rect x="26" y="38" width="48" height="6" rx="3" fill="#fb8500"/><rect x="46" y="17" width="8" height="10" rx="3" fill="#fb8500"/>`;
    if(has('nurse')) a+=`<path d="M32 38c0-11 8-17 18-17s18 6 18 17z" fill="#fff" stroke="#e5e7eb" stroke-width="1"/><rect x="48" y="25" width="4" height="10" rx="1" fill="#ef4444"/><rect x="45" y="28" width="10" height="4" rx="1" fill="#ef4444"/>`;
    const cap=acc.find(x=>x.startsWith('cap:'));
    if(cap){const c=cap.slice(4); a+=`<path d="M30 41c0-14 9-22 20-22s20 8 20 22z" fill="${c}"/><path d="M28 41h54c0 4-5 6-10 6H30z" fill="${c}"/><path d="M28 41h54c0 4-5 6-10 6H30z" fill="#000" opacity=".22"/>`;}
    if(has('headset')) a+=`<path d="M30 48c0-16 8-24 20-24s20 8 20 24" fill="none" stroke="#1f2937" stroke-width="3"/><rect x="26" y="44" width="7" height="13" rx="3" fill="#1f2937"/><rect x="67" y="44" width="7" height="13" rx="3" fill="#1f2937"/><path d="M33 58q3 8 12 8" fill="none" stroke="#1f2937" stroke-width="2"/><circle cx="46" cy="66" r="2.6" fill="#1f2937"/>`;
    if(has('glasses')) a+=`<g fill="#bfe9ff" fill-opacity=".35" stroke="#1f2937" stroke-width="1.8"><circle cx="43" cy="49" r="6"/><circle cx="57" cy="49" r="6"/></g><path d="M49 49h2" stroke="#1f2937" stroke-width="1.8"/>`;
    if(has('earrings')) a+=`<circle cx="31.5" cy="56" r="2" fill="#fbbf24"/><circle cx="68.5" cy="56" r="2" fill="#fbbf24"/>`;
    const beard=has('beard')?`<path d="M31 52c0 14 8 20 19 20s19-6 19-20c-3 6-8 8-19 8s-16-2-19-8z" fill="${h}"/>`:'';
    const must=has('mustache')?`<path d="M41 56q4-3 9 0 5-3 9 0-4 5-9 2-5 3-9-2z" fill="${h}"/>`:'';
    const tie=has('tie')?`<path d="M45 75h10l-2 5h-6z" fill="#9b0d17"/><path d="M47 80h6l2 16-5 4-5-4z" fill="#c1121f"/>`:'';
    const mouth=o.grin?`<path d="M43 56.5h14q-1 8-7 8t-7-8z" fill="#7a3b2e"/><path d="M45 56.5h10v2.5H45z" fill="#fff"/>`:`<path d="M43.5 57.5q6.5 6 13 0" fill="none" stroke="#7a3b2e" stroke-width="2" stroke-linecap="round"/>`;
    const collar=o.collar?`<path d="M42 73l8 9 8-9" fill="none" stroke="${o.collar}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>`:'';
    return frame(o.bg,`${back}
      <path d="M12 100c0-17 15-27 38-27s38 10 38 27z" fill="${o.shirt}"/>
      <path d="M43 61h14v12l-7 11-7-11z" fill="${s}"/><path d="M43 68q7 6 14 0v-7H43z" fill="#000" opacity=".12"/>${collar}${tie}
      <circle cx="31.5" cy="49" r="4" fill="${s}"/><circle cx="68.5" cy="49" r="4" fill="${s}"/>
      <ellipse cx="50" cy="47" rx="19" ry="21" fill="${s}"/>${beard}
      <circle cx="43" cy="49" r="2.3" fill="#2a2a35"/><circle cx="57" cy="49" r="2.3" fill="#2a2a35"/>
      <circle cx="37.5" cy="55" r="3.2" fill="#ff7a7a" opacity=".22"/><circle cx="62.5" cy="55" r="3.2" fill="#ff7a7a" opacity=".22"/>${mouth}${must}${front}${a}`);
  }

  const eyes=(y=48,dx=8)=>`<circle cx="${50-dx}" cy="${y}" r="2.6" fill="#2a2a35"/><circle cx="${50+dx}" cy="${y}" r="2.6" fill="#2a2a35"/>`;
  const animals={
    cat:()=>frame('#fcd5ce',`<path d="M24 46l2-28 20 13z" fill="#f4a259"/><path d="M76 46l-2-28-20 13z" fill="#f4a259"/><path d="M29 38l1-12 9 6z M71 38l-1-12-9 6z" fill="#f9c6c9"/>
      <path d="M20 100c2-16 14-22 30-22s28 6 30 22z" fill="#f4a259"/><ellipse cx="50" cy="55" rx="28" ry="24" fill="#f4a259"/>
      <path d="M50 32v8M42 33l2 7M58 33l-2 7" stroke="#d9822b" stroke-width="3" stroke-linecap="round"/>
      <ellipse cx="50" cy="63" rx="13" ry="9" fill="#fde4cf"/>${eyes(52,11)}<path d="M46 59h8l-4 4z" fill="#e5446d"/>
      <path d="M50 63q-3 5-8 3M50 63q3 5 8 3" fill="none" stroke="#7a3b2e" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M30 58l-12-2M30 63l-12 3M70 58l12-2M70 63l12 3" stroke="#fff" stroke-width="1.4" stroke-linecap="round" opacity=".9"/>`),
    dog:()=>frame('#bae6fd',`<path d="M20 100c2-16 14-22 30-22s28 6 30 22z" fill="#d9a066"/>
      <ellipse cx="27" cy="50" rx="9" ry="19" fill="#8a5a2b" transform="rotate(12 27 50)"/><ellipse cx="73" cy="50" rx="9" ry="19" fill="#8a5a2b" transform="rotate(-12 73 50)"/>
      <ellipse cx="50" cy="52" rx="24" ry="26" fill="#d9a066"/><path d="M50 27c-7 0-9 8-9 14h18c0-6-2-14-9-14z" fill="#8a5a2b" opacity=".85"/>
      <ellipse cx="50" cy="62" rx="13" ry="10" fill="#f6dcc0"/>${eyes(48,10)}<ellipse cx="50" cy="57" rx="5" ry="3.4" fill="#2a2a35"/>
      <path d="M50 60v4M50 64q-4 4-8 1M50 64q4 4 8 1" fill="none" stroke="#2a2a35" stroke-width="1.8" stroke-linecap="round"/><path d="M47 66q3 8 6 0z" fill="#ff7a8a"/>`),
    elephant:()=>frame('#fde68a',`<path d="M18 100c2-16 14-22 32-22s30 6 32 22z" fill="#9aa5b1"/>
      <circle cx="22" cy="48" r="18" fill="#9aa5b1"/><circle cx="78" cy="48" r="18" fill="#9aa5b1"/><circle cx="23" cy="48" r="11" fill="#f4b8c4"/><circle cx="77" cy="48" r="11" fill="#f4b8c4"/>
      <circle cx="50" cy="48" r="24" fill="#b8c2cc"/>${eyes(44,11)}
      <path d="M50 56v22q0 9 8 9t6-9" fill="none" stroke="#b8c2cc" stroke-width="13" stroke-linecap="round"/><path d="M45 60q5 3 10 0" fill="none" stroke="#9aa5b1" stroke-width="1.6" opacity=".7"/>
      <path d="M38 62q-3 9 2 14M62 62q3 9-2 14" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/>`),
    owl:()=>frame('#ddd6fe',`<path d="M26 40l-4-20 18 10zM74 40l4-20-18 10z" fill="#6d4c41"/><ellipse cx="50" cy="62" rx="31" ry="34" fill="#8d6e63"/>
      <ellipse cx="50" cy="74" rx="19" ry="22" fill="#d7b9a3"/><path d="M40 68q3 3 6 0M54 68q3 3 6 0M40 78q3 3 6 0M54 78q3 3 6 0M47 88q3 3 6 0" fill="none" stroke="#8d6e63" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="38" cy="46" r="12" fill="#fff7e6"/><circle cx="62" cy="46" r="12" fill="#fff7e6"/><circle cx="38" cy="46" r="6.5" fill="#2a2a35"/><circle cx="62" cy="46" r="6.5" fill="#2a2a35"/><circle cx="40" cy="44" r="2" fill="#fff"/><circle cx="64" cy="44" r="2" fill="#fff"/>
      <path d="M46 54h8l-4 9z" fill="#ffb703"/>`),
    robot:()=>frame('#a7f3d0',`<path d="M50 14v10" stroke="#78909c" stroke-width="3" stroke-linecap="round"/><circle cx="50" cy="12" r="4.5" fill="#ff5c8a"/>
      <rect x="30" y="76" width="40" height="30" rx="9" fill="#90a4ae"/><rect x="42" y="82" width="16" height="10" rx="3" fill="#cfd8dc"/>
      <rect x="17" y="43" width="8" height="15" rx="4" fill="#78909c"/><rect x="75" y="43" width="8" height="15" rx="4" fill="#78909c"/>
      <rect x="23" y="24" width="54" height="50" rx="14" fill="#cfd8dc"/><rect x="31" y="35" width="38" height="22" rx="8" fill="#263238"/>
      <rect x="36" y="41" width="9" height="10" rx="3" fill="#22d3ee"/><rect x="55" y="41" width="9" height="10" rx="3" fill="#22d3ee"/>
      <path d="M39 65h22M44 62v6M50 62v6M56 62v6" stroke="#78909c" stroke-width="2" stroke-linecap="round"/>`),
    frog:()=>frame('#fecdd3',`<path d="M18 100c2-15 14-21 32-21s30 6 32 21z" fill="#6bbf5e"/>
      <ellipse cx="50" cy="58" rx="31" ry="22" fill="#7bc96f"/><circle cx="33" cy="36" r="11" fill="#7bc96f"/><circle cx="67" cy="36" r="11" fill="#7bc96f"/>
      <circle cx="33" cy="36" r="8" fill="#fff"/><circle cx="67" cy="36" r="8" fill="#fff"/><circle cx="34" cy="37" r="4.2" fill="#2a2a35"/><circle cx="66" cy="37" r="4.2" fill="#2a2a35"/>
      <path d="M30 62q20 16 40 0" fill="none" stroke="#2f6b2a" stroke-width="2.4" stroke-linecap="round"/><circle cx="46" cy="52" r="1.3" fill="#2f6b2a"/><circle cx="54" cy="52" r="1.3" fill="#2f6b2a"/>
      <circle cx="30" cy="58" r="4" fill="#ff7a7a" opacity=".3"/><circle cx="70" cy="58" r="4" fill="#ff7a7a" opacity=".3"/>`)
  };

  const AVATARS=[
    {id:'a01',name:'ช่างโยธา',svg:person({bg:'#14b8a6',skin:SK.m,hair:'#2b2118',hs:'short',shirt:'#fb923c',acc:['hardhat'],collar:'#fff'})},
    {id:'a02',name:'พยาบาล',svg:person({bg:'#f9a8d4',skin:SK.l,hair:'#4a2c1a',hs:'bob',shirt:'#5eead4',acc:['nurse'],grin:1})},
    {id:'a03',name:'คุณครู',svg:person({bg:'#818cf8',skin:SK.t,hair:'#1f1a17',hs:'bob',shirt:'#3b82f6',acc:['glasses'],collar:'#fff'})},
    {id:'a04',name:'ผู้ใหญ่บ้าน',svg:person({bg:'#fbbf24',skin:SK.b,hair:'#9ca3af',hs:'short',shirt:'#16a34a',acc:['mustache'],collar:'#fff'})},
    {id:'a05',name:'นักพัฒนา',svg:person({bg:'#312e81',skin:SK.l,hair:'#1f2937',hs:'spiky',shirt:'#a855f7',acc:['headset']})},
    {id:'a06',name:'ชาวสวน',svg:person({bg:'#bef264',skin:SK.d,hair:'#2b2118',hs:'short',shirt:'#facc15',acc:['cap:#16a34a'],grin:1})},
    {id:'a07',name:'คุณยาย',svg:person({bg:'#fda4af',skin:SK.m,hair:'#d1d5db',hs:'bun',shirt:'#d946ef',acc:['glasses']})},
    {id:'a08',name:'นักเรียน',svg:person({bg:'#7dd3fc',skin:SK.t,hair:'#1f1a17',hs:'side',shirt:'#f8fafc',acc:[],collar:'#2563eb',grin:1})},
    {id:'a09',name:'ผมยาวสุดเท่',svg:person({bg:'#fdba74',skin:SK.m,hair:'#7c3f1d',hs:'long',shirt:'#ef4444',acc:['earrings']})},
    {id:'a10',name:'ผมหยิก',svg:person({bg:'#c4b5fd',skin:SK.x,hair:'#1a1412',hs:'afro',shirt:'#06b6d4',acc:[],grin:1})},
    {id:'a11',name:'หนวดเท่',svg:person({bg:'#a7f3d0',skin:SK.l,hair:'#3b2a20',hs:'side',shirt:'#1e3a8a',acc:['beard','glasses']})},
    {id:'a12',name:'หางม้า',svg:person({bg:'#fde68a',skin:SK.b,hair:'#1f1a17',hs:'pony',shirt:'#15803d',acc:[],grin:1})},
    {id:'a13',name:'หัวโล้น',svg:person({bg:'#bae6fd',skin:SK.d,hair:'#3b2a20',hs:'bald',shirt:'#ea580c',acc:['mustache']})},
    {id:'a14',name:'ผู้บริหาร',svg:person({bg:'#cbd5e1',skin:SK.l,hair:'#374151',hs:'side',shirt:'#111827',acc:['glasses','tie'],collar:'#fff'})},
    {id:'a15',name:'แมวส้ม',svg:animals.cat()},
    {id:'a16',name:'น้องหมา',svg:animals.dog()},
    {id:'a17',name:'ช้างน้อย',svg:animals.elephant()},
    {id:'a18',name:'นกฮูก',svg:animals.owl()},
    {id:'a19',name:'หุ่นยนต์',svg:animals.robot()},
    {id:'a20',name:'กบเขียว',svg:animals.frog()},
  ];

  const BY = Object.create(null);
  AVATARS.forEach(a => { BY[a.id] = a; });
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const letter = u => ([...((u && (u.displayName || u.username)) || "?")][0] || "?").toUpperCase();
  const PHOTO_URL = /^\/api\/avatar\/[0-9a-f-]{36}\?v=\d+$/;

  function inner(user) {
    const a = user && user.avatar;
    if (a && a.type === "preset" && BY[a.id]) return BY[a.id].svg;
    if (a && a.type === "photo" && typeof a.url === "string" && PHOTO_URL.test(a.url)) return `<img src="${window.litUrl ? window.litUrl(a.url) : a.url}" alt="" draggable="false">`;
    return `<span class="ini">${esc(letter(user))}</span>`;
  }
  const html = (user, size = "m") => `<span class="avatar av-${esc(size)}">${inner(user)}</span>`;
  const htmlPx = (user, px) => `<span class="avatar" style="width:${Number(px)}px;height:${Number(px)}px">${inner(user)}</span>`;
  const presetHtml = (id, size = "m") => `<span class="avatar av-${esc(size)}">${BY[id] ? BY[id].svg : ""}</span>`;

  return { AVATARS, BY, html, htmlPx, presetHtml, letter };
})();
