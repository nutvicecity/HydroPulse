/**
 * TKT Water Smart System - ประวัติการใช้น้ำ + ตรวจการใช้น้ำผิดปกติรายราย (ฝั่งเซิร์ฟเวอร์)
 *
 * แหล่งข้อมูล (หน่วยน้ำเท่านั้น ไม่มีเงิน):
 *   1) <data>/usage-history.json  นำเข้าจาก PrapaGo ด้วย tools/import-usage-history.mjs (ประวัติหลายปี)
 *   2) readings.json              เลขมิเตอร์ที่เจ้าหน้าที่จดในระบบนี้ (ทับรอบเดียวกันของข้อ 1)
 * รอบ (period) = "YYYY-MM" ของเดือนที่จด ตรงกับ TKTBilling.periodOf
 *
 * กฎตรวจ (ตัวเลขเป็นค่าเริ่มต้นเพื่อ "ชี้เป้าให้คนไปตรวจ" ไม่ใช่ตัดสินว่าผิด — ปรับได้ที่ THRESHOLDS):
 *   reading_back  เลขมิเตอร์ย้อนกลับ/หน่วยติดลบ          → จดผิด หรือเปลี่ยนมิเตอร์โดยไม่ได้บันทึก
 *   stopped       ไม่ใช้น้ำติดกัน ≥ 3 รอบ ทั้งที่เคยใช้ปกติ → มิเตอร์หยุด/ถูกข้าม/เลิกใช้
 *   spike         ใช้พุ่งสูงกว่าปกติ ≥ 3 เท่า (และ ≥ 15 หน่วย) → น้ำรั่วหลังมิเตอร์ หรือจดผิด
 *   drop          ใช้ลดฮวบ ≤ 20% ของปกติ                  → มิเตอร์ติดขัด/จดผิด
 * "ปกติ" = ค่ามัธยฐานของ 6 รอบก่อนหน้า (ต้องมีอย่างน้อย 4 รอบ)
 */
import { promises as fs } from "node:fs";
import path from "node:path";

export const THRESHOLDS = {
  baselineRounds: 6,        // นับย้อนหลังกี่รอบเป็นค่าปกติ
  minRounds: 4,             // ต้องมีประวัติอย่างน้อยกี่รอบจึงตัดสินพุ่ง/ลด
  spikeFactor: 3, spikeMin: 15, spikeHighFactor: 5,
  dropFactor: 0.2, dropMinBaseline: 10,
  stoppedRounds: 3, stoppedMinBaseline: 8
};

export const TYPE_LABEL = {
  reading_back: "เลขมิเตอร์ย้อนกลับ",
  stopped: "ไม่ใช้น้ำติดกันหลายรอบ",
  spike: "ใช้น้ำพุ่งสูง",
  drop: "ใช้น้ำลดฮวบ"
};

const median = a => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round1 = n => Math.round(n * 10) / 10;

/** ตรวจผู้ใช้น้ำ 1 ราย ณ รอบ period — series = [{p, u, r}] เรียงเก่า→ใหม่ คืน null ถ้าปกติ/ไม่มีข้อมูลรอบนั้น */
export function analyzeSeries(series, period, T = THRESHOLDS) {
  const i = series.findIndex(e => e.p === period);
  if (i < 0) return null;
  const cur = series[i], prev = i > 0 ? series[i - 1] : null;
  const base = list => list.slice(-T.baselineRounds).map(e => e.u).filter(u => u >= 0);
  const before = base(series.slice(0, i)), med = median(before);

  if (cur.u < 0 || (prev && Number.isFinite(cur.r) && Number.isFinite(prev.r) && cur.r < prev.r)) {
    return { type: "reading_back", severity: "high", current: cur.u, baseline: round1(med) };
  }
  if (cur.u === 0) {
    let streak = 0;
    while (i - streak >= 0 && series[i - streak].u === 0) streak++;
    if (streak >= T.stoppedRounds) {
      const medBefore = median(base(series.slice(0, i - streak + 1)));
      if (medBefore >= T.stoppedMinBaseline) return { type: "stopped", severity: "high", current: 0, baseline: round1(medBefore), streak };
    }
    return null;
  }
  if (before.length >= T.minRounds) {
    const ref = Math.max(med, 3);
    if (cur.u >= Math.max(T.spikeMin, T.spikeFactor * ref)) {
      return { type: "spike", severity: cur.u >= T.spikeHighFactor * ref ? "high" : "medium", current: cur.u, baseline: round1(med) };
    }
    if (med >= T.dropMinBaseline && cur.u <= T.dropFactor * med) {
      return { type: "drop", severity: "medium", current: cur.u, baseline: round1(med) };
    }
  }
  return null;
}

export function createUsage({ dataDir, getReadings }) {
  const file = path.join(dataDir, "usage-history.json");
  let cache = { mtime: 0, hist: null };

  async function loadHistory() {
    try {
      const st = await fs.stat(file);
      if (cache.hist && cache.mtime === st.mtimeMs) return cache.hist;
      const hist = JSON.parse(await fs.readFile(file, "utf8"));
      if (!Array.isArray(hist.periods) || !hist.members || typeof hist.members !== "object") throw new Error("รูปแบบไฟล์ประวัติไม่ถูกต้อง");
      cache = { mtime: st.mtimeMs, hist };
      return hist;
    } catch (e) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
  }

  /** สร้างอนุกรมของทุกคน: ประวัติ PrapaGo + เลขที่จดในระบบนี้ (รอบเดียวกัน ระบบนี้ทับ) */
  async function allSeries() {
    const hist = await loadHistory();
    const out = new Map();
    if (hist) {
      for (const [code, arr] of Object.entries(hist.members)) {
        out.set(code, new Map(arr.map(([pi, u, r]) => [hist.periods[pi], { p: hist.periods[pi], u, r }])));
      }
    }
    const recs = (await getReadings()) || {};
    for (const r of Object.values(recs)) {
      if (!r || r.baseline || !r.memberCode || !/^\d{4}-\d{2}$/.test(r.period) || !Number.isFinite(Number(r.usage))) continue;
      if (!out.has(r.memberCode)) out.set(r.memberCode, new Map());
      out.get(r.memberCode).set(r.period, { p: r.period, u: Number(r.usage), r: Number(r.reading) });
    }
    const series = new Map();
    for (const [code, m] of out) series.set(code, [...m.values()].sort((a, b) => (a.p < b.p ? -1 : 1)));
    return { hist, series };
  }

  /** รอบล่าสุดที่มีข้อมูลพอ (≥ 50% ของจำนวนที่จดในรอบที่มากที่สุดช่วง 6 รอบล่าสุด) */
  function defaultPeriod(series) {
    const count = new Map();
    for (const arr of series.values()) for (const e of arr) count.set(e.p, (count.get(e.p) || 0) + 1);
    const periods = [...count.keys()].sort();
    if (!periods.length) return null;
    const maxRecent = Math.max(...periods.slice(-6).map(p => count.get(p)));
    for (let i = periods.length - 1; i >= 0; i--) if (count.get(periods[i]) >= 0.5 * maxRecent) return periods[i];
    return periods[periods.length - 1];
  }

  async function anomalies(period) {
    const { hist, series } = await allSeries();
    if (!series.size) return { ok: true, period: null, periods: [], hasHistory: false, counts: {}, items: [] };
    const P = /^\d{4}-\d{2}$/.test(period || "") ? period : defaultPeriod(series);
    const items = [];
    for (const [code, s] of series) {
      const a = analyzeSeries(s, P);
      if (a) items.push({ memberCode: code, ...a });
    }
    const sev = { high: 0, medium: 1 };
    const ratio = x => (x.baseline > 0 ? x.current / x.baseline : 0);
    items.sort((a, b) => sev[a.severity] - sev[b.severity] || (a.type === "spike" && b.type === "spike" ? ratio(b) - ratio(a) : a.type < b.type ? -1 : 1));
    const counts = {};
    items.forEach(x => { counts[x.type] = (counts[x.type] || 0) + 1; });
    const periods = [...new Set([...series.values()].flatMap(s => s.map(e => e.p)))].sort();
    return { ok: true, period: P, periods: periods.slice(-12), hasHistory: !!hist, importedAt: hist ? hist.importedAt : null, counts, items };
  }

  async function memberHistory(code) {
    const { series } = await allSeries();
    const s = series.get(code) || [];
    const P = s.length ? s[s.length - 1].p : null;
    return { ok: true, code, series: s.slice(-36).map(e => ({ p: e.p, u: e.u })), anomaly: P ? analyzeSeries(s, P) : null };
  }

  /** ปริมาณน้ำที่จดได้รายหมู่รายรอบ (ฝั่ง "จำหน่าย" ของการคำนวณน้ำสูญเสีย — ยังไม่มีฝั่งผลิต) */
  async function villageTotals(villageOf, last = 12) {
    const { series } = await allSeries();
    const periods = [...new Set([...series.values()].flatMap(s => s.map(e => e.p)))].sort().slice(-last);
    const idx = new Map(periods.map((p, i) => [p, i]));
    const villages = {};
    for (const [code, s] of series) {
      const v = villageOf(code);
      if (!v) continue;
      const row = villages[v] || (villages[v] = { units: periods.map(() => 0), members: periods.map(() => 0) });
      for (const e of s) { const i = idx.get(e.p); if (i != null && e.u >= 0) { row.units[i] += e.u; row.members[i]++; } }
    }
    return { ok: true, periods, villages };
  }

  /** ปริมาณน้ำรวมที่จดจากมิเตอร์ผู้ใช้น้ำทุกรายต่อรอบ (การ์ดปริมาณน้ำบนแดชบอร์ด) */
  async function periodTotals(last = 24) {
    const { series } = await allSeries();
    const sum = new Map();
    for (const s of series.values()) for (const e of s) {
      if (!(e.u >= 0)) continue;
      const row = sum.get(e.p) || sum.set(e.p, { period: e.p, units: 0, members: 0 }).get(e.p);
      row.units += e.u; row.members++;
    }
    return { ok: true, defaultPeriod: defaultPeriod(series), rounds: [...sum.values()].sort((a, b) => (a.period < b.period ? -1 : 1)).slice(-last) };
  }

  return { anomalies, memberHistory, villageTotals, periodTotals, loadHistory };
}
