// ห้องทดลองในหน้าเว็บ: พิมพ์แผ่น (SVG) → ขีดกากบาทด้วยโปรแกรม → จำลอง "ภาพถ่าย" (เอียง/เปอร์สเปกทีฟ/เงา/สัญญาณรบกวน/เบลอ) → ให้ TKTPaperReader อ่าน
window.__lab = (() => {
  const L = TKTPaperLayout;
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const jit = a => (rnd() - 0.5) * 2 * a;

  async function sheetCanvas(page, qr, pxPerMm) {
    const svg = TKTPaperSheet.svgPage(page, { qr, title: "ทดสอบ", printedAt: "วันนี้" });
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement("canvas"); c.width = Math.round(297 * pxPerMm); c.height = Math.round(210 * pxPerMm);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  function stroke(g, px, x1, y1, x2, y2, color, wmm) {
    g.strokeStyle = color; g.lineWidth = wmm * px; g.lineCap = "round";
    g.beginPath(); g.moveTo(x1 * px, y1 * px); g.lineTo(x2 * px, y2 * px); g.stroke();
  }
  function cross(g, px, b, o = {}) {
    const color = o.color || "#1d2f7a", w = o.w || 0.5, j = o.jitter == null ? 0.45 : o.jitter, ov = o.overshoot == null ? 0.2 : o.overshoot;
    stroke(g, px, b.x - ov + jit(j), b.y - ov + jit(j), b.x + b.w + ov + jit(j), b.y + b.h + ov + jit(j), color, w);
    stroke(g, px, b.x + b.w + ov + jit(j), b.y - ov + jit(j), b.x - ov + jit(j), b.y + b.h + ov + jit(j), color, w);
  }
  /** ขีดแถว: spec = { digits:[0-9|null|[a,b]], flags:[ids] } */
  function markRow(g, px, i, spec, o) {
    (spec.digits || []).forEach((v, d) => {
      if (v == null) return;
      (Array.isArray(v) ? v : [v]).forEach(x => cross(g, px, L.digitBox(i, d, x), o));
    });
    (spec.flags || []).forEach(id => cross(g, px, L.flagBox(i, id), o));
  }

  function homog(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const n = 8;
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
    return [...x, 1];
  }

  /** จำลองภาพถ่าย: corners = ตำแหน่งในภาพของมุม [ซ้ายบน, ขวาบน, ขวาล่าง, ซ้ายล่าง] ของกระดาษ */
  function photo(sheet, o) {
    const W = o.W, H = o.H, sw = sheet.width, sh = sheet.height;
    const sd = sheet.getContext("2d").getImageData(0, 0, sw, sh).data;
    const Hinv = homog(o.corners, [[0, 0], [sw, 0], [sw, sh], [0, sh]]);   // ภาพถ่าย → แผ่น
    const out = document.createElement("canvas"); out.width = W; out.height = H;
    const g = out.getContext("2d"), id = g.createImageData(W, H), d = id.data;
    const shade = o.shade == null ? 0.25 : o.shade, noise = o.noise == null ? 8 : o.noise;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dn = Hinv[6] * x + Hinv[7] * y + 1;
      const u = (Hinv[0] * x + Hinv[1] * y + Hinv[2]) / dn, v = (Hinv[3] * x + Hinv[4] * y + Hinv[5]) / dn;
      let r, gg, b;
      if (u < 0 || v < 0 || u >= sw - 1 || v >= sh - 1) { r = 120; gg = 100; b = 80; }   // โต๊ะ
      else {
        const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, i = (y0 * sw + x0) * 4;
        const s = c => (sd[i + c] * (1 - fx) + sd[i + 4 + c] * fx) * (1 - fy) + (sd[i + sw * 4 + c] * (1 - fx) + sd[i + sw * 4 + 4 + c] * fx) * fy;
        r = s(0); gg = s(1); b = s(2);
        // กระดาษไม่ขาวสนิทและมีเงาไล่ระดับ
        r *= 0.93; gg *= 0.92; b *= 0.88;
      }
      const light = 1 - shade * ((x / W) * (o.shadeDir || 1) + (1 - (o.shadeDir || 1)) / 2) - (o.vignette || 0) * Math.hypot(x / W - 0.5, y / H - 0.5);
      const n = (rnd() - 0.5) * 2 * noise, o4 = (y * W + x) * 4;
      d[o4] = Math.max(0, Math.min(255, r * light + n)); d[o4 + 1] = Math.max(0, Math.min(255, gg * light + n)); d[o4 + 2] = Math.max(0, Math.min(255, b * light + n)); d[o4 + 3] = 255;
    }
    g.putImageData(id, 0, 0);
    if (o.blur) {
      const c2 = document.createElement("canvas"); c2.width = W; c2.height = H;
      const g2 = c2.getContext("2d"); g2.filter = `blur(${o.blur}px)`; g2.drawImage(out, 0, 0);
      return c2;
    }
    return out;
  }

  return { sheetCanvas, markRow, photo, cross, seed: s => { seed = s; } };
})();
