/**
 * TKT Water Smart System - ตัวอ่านรูป "ใบจดมิเตอร์ด้วยมือ" (ไม่ใช้ AI · ทำงานในเครื่อง ออฟไลน์ได้)
 *
 *   TKTPaperReader.detect(canvas)  → { found, quad:[{x,y}×4] (พิกัด 0-1) }   ใช้ตรวจแบบสดตอนเล็งกล้อง (เร็ว)
 *   TKTPaperReader.read(canvas)    → { ok, sheet, rows, error? }               อ่านทั้งแผ่น
 *
 * ขั้นตอน: ① หาสี่เหลี่ยมดำ 4 มุม (ซ้ายบนใหญ่กว่า = บอกทิศ) ② จัดภาพให้ตรง (homography) เป็นภาพ 8 พิกเซล/มม.
 *          ③ อ่าน QR (รหัสแผ่น/รอบ/รายชื่อ) ด้วย jsQR ④ ตัดพื้นหลัง/เงาออกแล้ววัดสัดส่วนหมึกในแต่ละช่อง → ช่องที่มีรอยปากกาเด่นที่สุดของแต่ละหลักคือเลขที่ขีด
 * ไม่เดา: หลักที่ไม่มีรอย / มีสองรอยใกล้เคียงกัน = ส่งกลับเป็น empty / ambiguous ให้คนตรวจ
 * เรขาคณิตของแผ่นอยู่ใน js/paper-layout.js (ใช้ร่วมกับตัวพิมพ์)
 */
window.TKTPaperReader = (() => {
  const L = window.TKTPaperLayout;
  const PX = 8;                       // พิกเซลต่อมม. ของภาพที่จัดตรงแล้ว
  const MARK_MIN = 0.08;              // สัดส่วนพิกเซลที่เป็นหมึกในช่อง ที่ถือว่า "มีรอยขีด"
  const INK_LEVEL = 77;               // ความเข้มหมึก (0-255) ที่นับเป็นรอยปากกา (ตัวเลขจางที่พิมพ์ในช่องอยู่ราว 50)
  const AMBIGUOUS_RATIO = 0.6;        // ช่องที่สองเข้มเกินสัดส่วนนี้ของช่องแรก = สองรอย

  // ---------------------------------------------------------------- ภาพ → เทา
  function grayOf(canvas, maxSide) {
    let w = canvas.width, h = canvas.height;
    const k = Math.min(1, maxSide / Math.max(w, h));
    let src = canvas;
    if (k < 1) {
      w = Math.round(w * k); h = Math.round(h * k);
      src = document.createElement("canvas"); src.width = w; src.height = h;
      src.getContext("2d").drawImage(canvas, 0, 0, w, h);
    }
    const d = src.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const g = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
    return { g, w, h, k };
  }

  function integral(g, w, h) {
    const W = w + 1, I = new Uint32Array(W * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += g[y * w + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row; }
    }
    return { I, W };
  }
  const boxMean = (S, w, h, x, y, r) => {
    const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    return (S.I[y1 * S.W + x1] - S.I[y0 * S.W + x1] - S.I[y1 * S.W + x0] + S.I[y0 * S.W + x0]) / ((x1 - x0) * (y1 - y0));
  };

  // ---------------------------------------------------------------- หาสี่เหลี่ยมมุม
  function candidates(g, w, h) {
    const S = integral(g, w, h), r = Math.max(8, Math.round(w / 24));
    const bin = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = g[y * w + x];
      if (v < 150 && v < boxMean(S, w, h, x, y, r) * 0.62) bin[y * w + x] = 1;
    }
    const lab = new Int32Array(w * h), parent = [0];
    const find = a => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    let next = 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!bin[i]) continue;
      const a = x > 0 ? lab[i - 1] : 0, b = y > 0 ? lab[i - w] : 0;
      if (!a && !b) { lab[i] = next; parent.push(next); next++; }
      else if (a && !b) lab[i] = a;
      else if (!a && b) lab[i] = b;
      else { lab[i] = Math.min(a, b); if (a !== b) { const ra = find(a), rb = find(b); if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb); } }
    }
    const area = new Int32Array(next), minx = new Int32Array(next).fill(1e9), maxx = new Int32Array(next).fill(-1), miny = new Int32Array(next).fill(1e9), maxy = new Int32Array(next).fill(-1);
    const sx = new Float64Array(next), sy = new Float64Array(next);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const l = lab[y * w + x];
      if (!l) continue;
      const f = find(l);
      area[f]++; sx[f] += x; sy[f] += y;
      if (x < minx[f]) minx[f] = x; if (x > maxx[f]) maxx[f] = x; if (y < miny[f]) miny[f] = y; if (y > maxy[f]) maxy[f] = y;
    }
    const out = [], minSide = Math.max(6, w * 0.007);
    for (let f = 1; f < next; f++) {
      if (parent[f] !== f || !area[f]) continue;
      const bw = maxx[f] - minx[f] + 1, bh = maxy[f] - miny[f] + 1;
      if (bw < minSide || bh < minSide) continue;
      const asp = bw / bh, fill = area[f] / (bw * bh);
      if (asp < 0.68 || asp > 1.47 || fill < 0.8) continue;
      if (minx[f] <= 1 || miny[f] <= 1 || maxx[f] >= w - 2 || maxy[f] >= h - 2) continue;   // ติดขอบภาพ = ถูกตัด
      out.push({ x: sx[f] / area[f], y: sy[f] / area[f], area: area[f], side: Math.sqrt(area[f]) });
    }
    return out.sort((a, b) => b.area - a.area).slice(0, 16);
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const M = L.MARKERS, mmDist = (i, j) => Math.hypot(M[i].cx - M[j].cx, M[i].cy - M[j].cy);
  const R_TR = mmDist(0, 1) / mmDist(0, 2), R_BR = mmDist(0, 3) / mmDist(0, 2);
  const AREA_RATIO = (M[1].size / M[0].size) ** 2;

  /** เลือก 4 จุดที่เข้ากับรูปแบบ (ซ้ายบนใหญ่, สัดส่วนกระดาษถูก) → { TL, TR, BL, BR } หรือ null */
  function pickQuad(c) {
    let best = null;
    for (const t of c) {
      const small = c.filter(o => o !== t && o.area / t.area > AREA_RATIO * 0.6 && o.area / t.area < AREA_RATIO * 1.5);
      for (let i = 0; i < small.length; i++) for (let j = i + 1; j < small.length; j++) for (let k = j + 1; k < small.length; k++) {
        const tri = [small[i], small[j], small[k]];
        const aMax = Math.max(...tri.map(o => o.area)), aMin = Math.min(...tri.map(o => o.area));
        if (aMax / aMin > 1.7) continue;
        const s = tri.map(o => ({ o, d: dist(t, o) })).sort((a, b) => a.d - b.d);
        const BL = s[0].o, TR = s[1].o, BR = s[2].o;
        if (cross(t, TR, BR) <= 0 || cross(t, BR, BL) <= 0) continue;     // ต้องเรียง TL→TR→BR→BL ตามเข็ม (ในภาพ y ชี้ลง)
        const par = dist(BR, { x: TR.x + BL.x - t.x, y: TR.y + BL.y - t.y }) / s[0].d;
        const err = Math.abs(s[1].d / s[0].d - R_TR) / R_TR + Math.abs(s[2].d / s[0].d - R_BR) / R_BR + par;
        if (err < 0.5 && (!best || err < best.err)) best = { err, TL: t, TR, BL, BR };
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- homography
  function solve(A, b) {   // เกาส์ n×n
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) {
        const f = A[r][i] / A[i][i];
        for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
    return x;
  }
  /** จุดบนกระดาษ (มม.) → จุดบนภาพถ่าย (พิกเซล) */
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i], { x: u, y: v } = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const h = solve(A, b);
    return [...h, 1];
  }

  // ---------------------------------------------------------------- จัดภาพให้ตรง + ตัดเงา
  function rectify(full, H) {
    const W = Math.round(L.PAGE.w * PX), Hh = Math.round(L.PAGE.h * PX);
    const out = new Uint8Array(W * Hh), { g, w, h } = full;
    for (let v = 0; v < Hh; v++) for (let u = 0; u < W; u++) {
      const X = u / PX, Y = v / PX, d = H[6] * X + H[7] * Y + 1;
      const sx = (H[0] * X + H[1] * Y + H[2]) / d, sy = (H[3] * X + H[4] * Y + H[5]) / d;
      if (sx < 0 || sy < 0 || sx >= w - 1 || sy >= h - 1) { out[v * W + u] = 255; continue; }
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, i = y0 * w + x0;
      out[v * W + u] = (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy;
    }
    return { g: out, w: W, h: Hh };
  }
  function inkOf(rect) {
    const { g, w, h } = rect, S = integral(g, w, h), r = Math.round(PX * 10), ink = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const bg = boxMean(S, w, h, x, y, r), v = g[y * w + x];
      ink[y * w + x] = bg > 40 && v < bg ? Math.min(255, ((bg - v) / bg) * 255 * 1.15) : 0;
    }
    return ink;
  }
  const boxScore = (ink, W, b) => {
    const ins = 0.8, x0 = Math.round((b.x + ins) * PX), x1 = Math.round((b.x + b.w - ins) * PX), y0 = Math.round((b.y + ins) * PX), y1 = Math.round((b.y + b.h - ins) * PX);
    let n = 0, dark = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; if (ink[y * W + x] >= INK_LEVEL) dark++; }
    return n ? dark / n : 0;
  };

  function decideDigit(scores) {
    const s = scores.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
    if (s[0][0] < MARK_MIN) return { digit: null, state: "empty", scores };
    if (s[1][0] >= MARK_MIN && s[1][0] >= AMBIGUOUS_RATIO * s[0][0]) return { digit: null, state: "ambiguous", candidates: [s[0][1], s[1][1]], scores };
    return { digit: s[0][1], state: "ok", scores };
  }

  function parseQr(text) {
    const p = String(text || "").split("|");
    if (p[0] !== "TKT" + L.VERSION || p.length < 5) return null;
    const [pg, pgs] = p[3].split("/").map(Number);
    const entries = p[4].split(",").map(e => {
      if (e === "-") return null;
      const [code, prev, owed] = e.split(":");
      return { code, prev: prev === "" || prev == null ? null : Number(prev), owed: Number(owed) || 0 };
    });
    return { period: p[1], no: p[2], page: pg, pages: pgs, entries };
  }

  function thumb(rect, y, scale = 0.8) {
    // ตัดเฉพาะเลขครั้งก่อน + ช่องหลักทั้ง 4 (ให้เจ้าหน้าที่เทียบด้วยตาบนจอเล็กได้) — ช่องพิเศษแสดงเป็นข้อความแยก
    const x0 = Math.round((L.COL.prev - 1) * PX), x1 = Math.round((L.COL.digitsEnd + 2) * PX), y0 = Math.round(y * PX), y1 = Math.round((y + L.PITCH) * PX);
    const w = x1 - x0, h = y1 - y0, c = document.createElement("canvas");
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const full = document.createElement("canvas"); full.width = w; full.height = h;
    const id = full.getContext("2d").createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = rect.g[(y0 + j) * rect.w + x0 + i], o = (j * w + i) * 4; id.data[o] = id.data[o + 1] = id.data[o + 2] = v; id.data[o + 3] = 255; }
    full.getContext("2d").putImageData(id, 0, 0);
    c.getContext("2d").drawImage(full, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.7);
  }

  // ---------------------------------------------------------------- สาธารณะ
  function detect(canvas) {
    const a = grayOf(canvas, 640);
    const q = pickQuad(candidates(a.g, a.w, a.h));
    if (!q) return { found: false };
    const n = p => ({ x: p.x / a.w, y: p.y / a.h });
    return { found: true, quad: [n(q.TL), n(q.TR), n(q.BR), n(q.BL)], err: q.err };
  }

  function read(canvas, opt = {}) {
    const t0 = performance.now();
    const a = grayOf(canvas, 1400);
    const quad = pickQuad(candidates(a.g, a.w, a.h));
    if (!quad) return { ok: false, error: "no_markers" };
    const full = grayOf(canvas, 3000);
    const up = full.w / a.w;   // พิกัดจากภาพวิเคราะห์ → ภาพเต็ม (สัดส่วนเดียวกัน)
    const pts = ["TL", "TR", "BL", "BR"].map(id => ({ x: quad[id].x * up, y: quad[id].y * up }));
    const page = L.MARKERS.map(m => ({ x: m.cx, y: m.cy }));
    const H = homography(page, pts);
    const rect = rectify(full, H);

    // QR
    const q = L.QR, m = 3, qx = Math.round((q.x - m) * PX), qy = Math.round((q.y - m) * PX), qs = Math.round((q.size + 2 * m) * PX);
    const qd = new Uint8ClampedArray(qs * qs * 4);
    for (let j = 0; j < qs; j++) for (let i = 0; i < qs; i++) { const v = rect.g[(qy + j) * rect.w + qx + i], o = (j * qs + i) * 4; qd[o] = qd[o + 1] = qd[o + 2] = v; qd[o + 3] = 255; }
    const decodeQr = opt.jsQR || window.jsQR;
    let code = decodeQr(qd, qs, qs, { inversionAttempts: "dontInvert" });
    if (!code) {   // เงาเข้ม/แสงไม่สม่ำเสมอ: ใช้ภาพที่ตัดพื้นหลังแล้ว (ขาว = กระดาษ ดำ = หมึก)
      const flat = inkOf(rect);
      for (const gain of [1.6, 1.0]) {
        for (let j = 0; j < qs; j++) for (let i = 0; i < qs; i++) { const v = 255 - Math.min(255, flat[(qy + j) * rect.w + qx + i] * gain), o = (j * qs + i) * 4; qd[o] = qd[o + 1] = qd[o + 2] = v; }
        code = decodeQr(qd, qs, qs, { inversionAttempts: "dontInvert" });
        if (code) break;
      }
    }
    if (!code) return { ok: false, error: "no_qr", markers: true };
    const sheet = parseQr(code.data);
    if (!sheet) return { ok: false, error: "bad_qr" };

    const ink = inkOf(rect), W = rect.w;
    const rows = sheet.entries.map((entry, i) => {
      const digits = [];
      for (let d = 0; d < L.DIGITS; d++) digits.push(decideDigit(Array.from({ length: 10 }, (_, v) => boxScore(ink, W, L.digitBox(i, d, v)))));
      const flags = {};
      L.FLAGS.forEach(f => { flags[f.id] = boxScore(ink, W, L.flagBox(i, f.id)) >= MARK_MIN; });
      const marked = digits.filter(x => x.state !== "empty").length;
      const resolved = digits.every(x => x.state === "ok");
      const reading = resolved ? digits.reduce((s, x) => s * 10 + x.digit, 0) : null;
      let status;
      if (flags.void) status = "void";
      else if (flags.noAccess || flags.broken) status = "unreadable_meter";
      else if (resolved) status = "ok";
      else if (marked === 0 && !flags.leak && !flags.cash) status = "skipped";
      else status = "needs_fix";
      return { index: i, entry, digits, flags, reading, status, thumb: opt.thumbs === false ? null : thumb(rect, L.rowY(i)) };
    });
    return { ok: true, sheet, rows, ms: Math.round(performance.now() - t0), markerErr: quad.err };
  }

  return { detect, read, _internal: { candidates, pickQuad, homography, decideDigit, parseQr, PX, MARK_MIN, INK_LEVEL } };
})();
