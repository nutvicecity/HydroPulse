/**
 * TKT Water Smart System - WSP Sensor Monitor
 * โรงผลิตน้ำประปาบ้านนาตาล (เฟส 1)
 *
 * ตอนนี้ข้อมูลมาจากตัวจำลองในเบราว์เซอร์ (ส่วนที่ 2) และตรวจกฎในเบราว์เซอร์ (ส่วนที่ 3)
 * เมื่อ server พร้อม: ส่วนที่ 2–3 ย้ายไป Node-RED แล้วหน้านี้รับ readings/alerts จาก API แทน
 * ส่วนแสดงผล (ส่วนที่ 4–6) ใช้ต่อได้เหมือนเดิม
 */

document.addEventListener("DOMContentLoaded", () => {
  const cfg = window.WSPConfig;
  const MINUTE = 60 * 1000;

  const STATUS = {
    normal:   { label: "ปกติ",          icon: "fa-check-circle",         rank: 0 },
    offline:  { label: "ขาดการติดต่อ",   icon: "fa-plug",                 rank: 1 },
    warning:  { label: "เฝ้าระวัง",       icon: "fa-exclamation-circle",   rank: 2 },
    critical: { label: "วิกฤต",          icon: "fa-exclamation-triangle", rank: 3 }
  };

  const startTime = new Date();
  startTime.setHours(8, 0, 0, 0);

  const state = {
    simTime: startTime,
    minutesPerTick: 1,
    paused: false,
    history: {},        // nodeId -> metric -> [{ t, v }]
    lastSeen: {},       // nodeId -> Date
    scenarios: {},      // scenarioId -> start Date
    alerts: [],
    nextAlertId: 1,
    suppressed: new Set(), // "nodeId:rule" ของ latch ที่รับทราบแล้ว — ไม่แจ้งซ้ำจนกว่าเงื่อนไขจะหายไปก่อน
    selectedNode: null,
    timer: null,
    // ค่าที่เจ้าหน้าที่ตั้งในแผงคำนวณการเติมสารเคมี (ตัวจำลองใช้ค่านี้คำนวณคุณภาพน้ำด้วย)
    dosing: {
      alumMgL: cfg.dosing.alum.doseMgL,
      alumPct: cfg.dosing.alum.solutionPct,
      clMgL: cfg.dosing.chlorine.doseMgL,
      clTarget: cfg.dosing.chlorine.targetMgL,
      clProduct: cfg.dosing.chlorine.product
    }
  };

  cfg.nodes.forEach(node => {
    state.history[node.id] = {};
    [...node.metrics, "battery_v"].forEach(m => { state.history[node.id][m] = []; });
  });

  // --------------------------------------------------------------------------
  // 1. Helpers
  // --------------------------------------------------------------------------
  const nodeById = id => cfg.nodes.find(n => n.id === id);

  function fmtTime(d) {
    return d.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false });
  }

  function fmtValue(metric, v) {
    return v.toFixed(cfg.metrics[metric].digits);
  }

  function withUnit(metric, v) {
    const unit = cfg.metrics[metric].unit;
    return unit ? `${fmtValue(metric, v)} ${unit}` : fmtValue(metric, v);
  }

  function latest(nodeId, metric) {
    const s = state.history[nodeId][metric];
    return s.length ? s[s.length - 1] : null;
  }

  function pointsSince(nodeId, metric, from, to = state.simTime) {
    return state.history[nodeId][metric].filter(p => p.t >= from && p.t <= to);
  }

  // --------------------------------------------------------------------------
  // 2. Simulator — สร้างค่าที่ใกล้เคียงหน้างานจริง + สถานการณ์ผิดปกติ
  // --------------------------------------------------------------------------
  const noise = a => (Math.random() * 2 - 1) * a;

  function demandAt(t) {
    const h = t.getHours() + t.getMinutes() / 60;
    const curve = cfg.demandCurve;
    for (let i = 1; i < curve.length; i++) {
      const [h1, d1] = curve[i];
      const [h0, d0] = curve[i - 1];
      if (h <= h1) return d0 + (d1 - d0) * ((h - h0) / (h1 - h0));
    }
    return curve[curve.length - 1][1];
  }

  // 0 → 1 ตามเวลาที่สถานการณ์เริ่ม (ramp เป็นนาที)
  function effect(id, t, rampMin) {
    const start = state.scenarios[id];
    if (!start || t < start) return 0;
    return Math.min(1, (t - start) / (rampMin * MINUTE) + 1 / rampMin);
  }

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const ease = (from, to, rate) => from + (to - from) * rate;   // ค่าที่ตามหลังเพราะน้ำต้องใช้เวลาไหลผ่านถัง

  // แบบจำลองโรงประปาอย่างง่าย (ใช้ในตัวจำลองเท่านั้น — สูตรไม่ใช่ค่าทางวิศวกรรม)
  //   ปั๊มน้ำดิบเปิด-ปิดตามระดับถังน้ำใส → อัตราไหล N1 เป็นจังหวะเหมือนหน้างาน
  //   ปริมาณสารส้ม/คลอรีนจากแผงคำนวณมีผลต่อความขุ่นหลังตกตะกอนและคลอรีนคงเหลือ
  const RAW_PUMP_M3H = 95;
  const T1_CAPACITY_M3 = 400;
  const T2_CAPACITY_M3 = 120;
  const plant = { t1: 80, t2: 85, rawPumpOn: true, clOut: 0.9, clEnd: 0.45, turbOut: 0.35 };

  function simulatePlant(t) {
    const d = demandAt(t);
    const burst = effect("pipe_burst", t, 2);
    const storm = effect("raw_turbid", t, 20);
    const filterFail = effect("filter_fail", t, 30);
    const clFault = effect("chlorine_fault", t, 15);
    const pumpStopped = !!state.scenarios.pump_stop && t >= state.scenarios.pump_stop;
    const odDose = effect("chlorine_overdose", t, 10);
    const overflow = effect("tank_overflow", t, 25);
    const battLow = effect("battery_low", t, 30);

    // ถังน้ำใส: น้ำเข้าจากปั๊มน้ำดิบ (ผ่านระบบผลิต) − น้ำออกไปจ่าย
    if (plant.t1 > 92) plant.rawPumpOn = false;
    if (plant.t1 < 75) plant.rawPumpOn = true;
    const rawFlow = pumpStopped || !plant.rawPumpOn ? 0 : RAW_PUMP_M3H + noise(2);
    const outFlow = Math.max(0, 80 * d + noise(3) + burst * 35 + effect("night_leak", t, 10) * 30);
    const fromT1 = plant.t1 > 3 ? outFlow : 0;
    plant.t1 = clamp(plant.t1 + ((rawFlow - fromT1) / 60 / T1_CAPACITY_M3) * 100, 0, 100);
    // หอถังสูงเติมจากถังน้ำใสจนเต็ม ถ้าถังน้ำใสแห้งจะค่อย ๆ ลดลง
    plant.t2 = fromT1 > 0
      ? ease(plant.t2, 88 - 12 * (d - 0.4) + overflow * 20, 0.15)
      : clamp(plant.t2 - (outFlow / 60 / T2_CAPACITY_M3) * 100, 0, 100);
    const head = Math.min(1, plant.t2 / 60);   // แรงดันจ่ายลดลงเมื่อหอถังสูงพร่อง

    // ความขุ่น: น้ำดิบ → หลังตกตะกอน (ขึ้นกับว่าสารส้มใกล้ค่าที่เหมาะแค่ไหน) → หลังกรอง
    const rawTurb = Math.max(0, 25 + noise(2) + storm * 155);
    const bestAlum = 20 + rawTurb / 5;
    const alumMiss = 1 + (Math.abs(state.dosing.alumMgL - bestAlum) / bestAlum) * 2;
    const settled = 1.5 + rawTurb * 0.04 * alumMiss + noise(0.15);
    const filtered = Math.max(0.05, 0.15 + settled * 0.04 + filterFail * 1.4 + noise(0.02));
    plant.turbOut = ease(plant.turbOut, filtered + 0.08, 0.05);

    // คลอรีน: คงเหลือ = ที่เติม − ความต้องการคลอรีนของน้ำ (สูงขึ้นเมื่อน้ำขุ่น) แล้วลดลงอีกระหว่างทางในท่อ
    const demand = 0.6 + storm * 0.4 + filterFail * 0.3;
    const applied = rawFlow > 0 || plant.t1 > 3 ? state.dosing.clMgL * (1 - clFault * 0.9 + odDose * 1.1) : 0;
    plant.clOut = ease(plant.clOut, Math.max(0, applied - demand), 0.06);
    plant.clEnd = ease(plant.clEnd, plant.clOut * 0.5, 0.03);

    return {
      N1: { turbidity_ntu: rawTurb, ph: 7.1 - storm * 0.4 + noise(0.04), flow_m3h: rawFlow, battery_v: 3.95 - battLow * 0.45 + noise(0.01) },
      N4: { turbidity_ntu: Math.max(0, settled) },
      N5: { turbidity_ntu: filtered },
      T1: { level_pct: plant.t1 + noise(0.3) },
      T2: { level_pct: plant.t2 + noise(0.3) },
      N2: {
        chlorine_mgl: Math.max(0, plant.clOut + noise(0.02)),
        pressure_mpa: (0.34 - 0.045 * (d - 0.4) - burst * 0.06) * head + noise(0.004),
        turbidity_ntu: Math.max(0, plant.turbOut + noise(0.03)),
        ph: 7.3 + noise(0.03) + effect("ph_fault", t, 30) * 1.8,
        flow_m3h: outFlow
      },
      N3: {
        pressure_mpa: Math.max(0.02, (0.20 - 0.055 * (d - 0.4) - burst * 0.12) * head + noise(0.004)),
        chlorine_mgl: Math.max(0, plant.clEnd + noise(0.02)),
        battery_v: 3.72 + noise(0.01)
      }
    };
  }

  function recordMinute(t) {
    const readings = simulatePlant(t);
    cfg.nodes.forEach(node => {
      if (node.id === "N3" && state.scenarios.node_silent) return;
      const reading = readings[node.id] || {};
      Object.entries(reading).forEach(([metric, v]) => {
        const series = state.history[node.id][metric];
        series.push({ t, v });
        // เก็บย้อนหลังพอสำหรับกราฟ + baseline ของกฎ
        while (series.length && series[0].t < t - (cfg.historyMinutes + 60) * MINUTE) series.shift();
      });
      state.lastSeen[node.id] = t;
    });
  }

  function advanceMinute(evaluate = true) {
    state.simTime = new Date(state.simTime.getTime() + MINUTE);
    recordMinute(state.simTime);
    if (evaluate) evaluateRules();
  }

  // --------------------------------------------------------------------------
  // 3. Rule engine — ตรงกับ CLAUDE.md หัวข้อ 7 / ตาราง thresholds + alerts
  //    คืนค่า { severity: "warning"|"critical", message, value } หรือ null
  // --------------------------------------------------------------------------
  function checkAbove(node, r) {
    const p = latest(node.id, r.metric);
    if (!p) return null;
    const what = `${cfg.metrics[r.metric].label} ${withUnit(r.metric, p.v)}`;
    if (p.v > r.critAbove) return { severity: "critical", value: p.v, message: `${what} เกินเกณฑ์วิกฤต ${r.critAbove}` };
    if (p.v > r.warnAbove) return { severity: "warning", value: p.v, message: `${what} เกินเกณฑ์ ${r.warnAbove}` };
    return null;
  }

  function checkBelow(node, r) {
    const p = latest(node.id, r.metric);
    if (!p) return null;
    const what = `${cfg.metrics[r.metric].label} ${withUnit(r.metric, p.v)}`;
    if (p.v < r.critBelow) return { severity: "critical", value: p.v, message: `${what} ต่ำกว่าเกณฑ์วิกฤต ${r.critBelow}` };
    if (p.v < r.warnBelow) return { severity: "warning", value: p.v, message: `${what} ต่ำกว่าเกณฑ์ ${r.warnBelow}` };
    return null;
  }

  const RULES = {
    turbidity_high: checkAbove,
    chlorine_high: checkAbove,
    chlorine_low: checkBelow,
    level_low: checkBelow,
    level_high: checkAbove,
    battery_low: checkBelow,

    ph_out_of_range(node, r) {
      const p = latest(node.id, r.metric);
      if (!p) return null;
      const [cLo, cHi] = r.critOutside;
      const [wLo, wHi] = r.warnOutside;
      if (p.v < cLo || p.v > cHi) return { severity: "critical", value: p.v, message: `pH ${fmtValue("ph", p.v)} นอกช่วงปลอดภัย ${cLo}–${cHi}` };
      if (p.v < wLo || p.v > wHi) return { severity: "warning", value: p.v, message: `pH ${fmtValue("ph", p.v)} นอกช่วง ${wLo}–${wHi}` };
      return null;
    },

    pressure_low(node, r) {
      const from = new Date(state.simTime - r.sustainedMin * MINUTE);
      const pts = pointsSince(node.id, r.metric, from);
      if (pts.length < r.sustainedMin / cfg.reportIntervalMin) return null;
      if (!pts.every(p => p.v < r.below)) return null;
      const p = pts[pts.length - 1];
      return { severity: "warning", value: p.v, message: `แรงดัน ${withUnit(r.metric, p.v)} ต่ำกว่า ${r.below} ต่อเนื่อง ${r.sustainedMin} นาที` };
    },

    pressure_drop(node, r) {
      const now = latest(node.id, r.metric);
      if (!now) return null;
      const to = new Date(state.simTime - r.windowMin * MINUTE);
      const from = new Date(to - r.baselineMin * MINUTE);
      const base = pointsSince(node.id, r.metric, from, to);
      if (base.length < r.baselineMin / cfg.reportIntervalMin / 2) return null;
      const avg = base.reduce((s, p) => s + p.v, 0) / base.length;
      const dropPct = (1 - now.v / avg) * 100;
      if (dropPct < r.dropPct) return null;
      return { severity: "critical", value: now.v, message: `แรงดันตก ${dropPct.toFixed(0)}% ภายใน ${r.windowMin} นาที (${fmtValue(r.metric, avg)} → ${withUnit(r.metric, now.v)}) — สงสัยท่อแตก` };
    },

    night_flow(node, r) {
      const [hFrom, hTo] = r.hours;
      const h = state.simTime.getHours();
      if (h < hFrom || h >= hTo) return null;
      const from = new Date(state.simTime - r.sustainedMin * MINUTE);
      const pts = pointsSince(node.id, r.metric, from).filter(p => p.t.getHours() >= hFrom);
      if (pts.length < r.sustainedMin / cfg.reportIntervalMin) return null;
      if (!pts.every(p => p.v > r.above)) return null;
      const p = pts[pts.length - 1];
      return { severity: "warning", value: p.v, message: `น้ำไหล ${withUnit(r.metric, p.v)} ช่วง 0${hFrom}:00–0${hTo}:00 สูงกว่า ${r.above} — สงสัยท่อรั่ว` };
    }
  };

  function silentCheck(node) {
    const seen = state.lastSeen[node.id];
    const missed = Math.floor((state.simTime - seen) / (cfg.reportIntervalMin * MINUTE));
    if (missed <= cfg.silentAfterIntervals) return null;
    return { severity: "offline", value: null, message: `ไม่มีข้อมูล ${missed} รอบส่ง (ล่าสุด ${fmtTime(seen)}) — โหนดหลุด/แบตหมด` };
  }

  function evaluateRules() {
    cfg.nodes.forEach(node => {
      const checks = node.rules.map(r => ({ def: r, result: RULES[r.rule](node, r) }));
      checks.push({ def: { rule: "node_silent", metric: null }, result: silentCheck(node) });

      checks.forEach(({ def, result }) => {
        const key = `${node.id}:${def.rule}`;
        if (!result) state.suppressed.delete(key);
        if (result && state.suppressed.has(key)) return;

        const open = state.alerts.find(a => a.nodeId === node.id && a.rule === def.rule && a.active);
        if (result) {
          if (open) {
            if (STATUS[result.severity].rank > STATUS[open.severity].rank) {
              open.severity = result.severity;
              if (TKTLine.autoNotify()) sendToLine(open);   // เฝ้าระวัง → วิกฤต แจ้งไลน์อีกครั้ง
            }
            open.message = result.message;
            open.value = result.value;
            open.lastSeenAt = state.simTime;
          } else {
            raiseAlert(node, def, result);
          }
        } else if (open && !def.latch) {
          open.active = false;
          open.resolvedAt = state.simTime;
        }
      });
    });
  }

  function raiseAlert(node, def, result) {
    const alert = {
      id: state.nextAlertId++,
      nodeId: node.id,
      rule: def.rule,
      metric: def.metric,
      severity: result.severity,
      message: result.message,
      value: result.value,
      latch: !!def.latch,
      startedAt: state.simTime,
      lastSeenAt: state.simTime,
      active: true,
      acknowledged: false,
      resolvedAt: null,
      line: null          // ผลส่งเข้าไลน์กลุ่ม: sending | sent | skipped | error
    };
    state.alerts.unshift(alert);

    const title = `${cfg.ruleLabels[def.rule]} — ${node.id} ${node.name}`;
    toast(`<strong>${title}</strong><br>${result.message}`, result.severity === "critical" ? "critical" : "warning");
    if (TKTLine.autoNotify() && (result.severity === "warning" || result.severity === "critical")) sendToLine(alert);
  }

  // ส่งแจ้งเตือนเข้าไลน์กลุ่มกองการประปาผ่านบอท Toe News — บอทกันส่งซ้ำด้วย key + ระดับ
  // key ใช้ช่วงเวลา 2 ชม. ไม่ใช่เวลาเริ่มแจ้งเตือน: ค่าที่แกว่งรอบเกณฑ์ทำให้แจ้งเตือนเปิด-ปิดซ้ำ จะได้ไม่ส่งไลน์ทุกรอบ
  const LINE_DEDUPE_MS = 2 * 60 * MINUTE;
  async function sendToLine(alert) {
    if (alert.severity !== "warning" && alert.severity !== "critical") return;
    const node = nodeById(alert.nodeId);
    alert.line = "sending";
    render();
    const res = await TKTLine.sendAlert({
      key: `${alert.nodeId}:${alert.rule}:${Math.floor(alert.startedAt / LINE_DEDUPE_MS)}`,
      severity: alert.severity,
      title: cfg.ruleLabels[alert.rule],
      message: alert.message,
      node: `${node.id} ${node.name}`,
      test: true   // หน้านี้ยังใช้ตัวจำลอง — บอทจะติดป้าย "ทดสอบระบบ" ในไลน์
    });
    alert.line = res.ok ? (res.skipped ? "skipped" : "sent") : "error";
    if (res.ok && !res.skipped) {
      toast(`<i class="fab fa-line"></i> ส่งแจ้งเตือนเข้าไลน์กลุ่มกองการประปาแล้ว: ${cfg.ruleLabels[alert.rule]} (${alert.nodeId})`, "line");
    } else if (!res.ok) {
      const why = res.error === "network" ? "เชื่อมต่อบอทไม่ได้" : TKTLine.errorText(res.error);
      toast(`<i class="fab fa-line"></i> ส่งเข้าไลน์กลุ่มไม่สำเร็จ — ${why}`, "warning");
    }
    render();
  }

  function acknowledge(alertId) {
    const a = state.alerts.find(x => x.id === alertId);
    if (!a) return;
    a.acknowledged = true;
    // แจ้งเตือนแบบ latch (แรงดันตกกะทันหัน) ปิดเมื่อเจ้าหน้าที่รับทราบ
    if (a.latch && a.active) {
      a.active = false;
      a.resolvedAt = state.simTime;
      state.suppressed.add(`${a.nodeId}:${a.rule}`);
    }
    render();
  }

  function nodeStatus(nodeId) {
    const active = state.alerts.filter(a => a.nodeId === nodeId && a.active);
    if (!active.length) return { status: "normal", alerts: [] };
    active.sort((a, b) => STATUS[b.severity].rank - STATUS[a.severity].rank);
    return { status: active[0].severity, alerts: active };
  }

  // --------------------------------------------------------------------------
  // 4. Diagram — markers, warning symbols, pipe colors
  // --------------------------------------------------------------------------
  const svgNS = "http://www.w3.org/2000/svg";

  function initPipes() {
    document.querySelectorAll("#pipeLayer .pipe").forEach(pipe => {
      const flow = document.createElementNS(svgNS, "path");
      flow.setAttribute("d", pipe.getAttribute("d"));
      flow.setAttribute("class", "pipe-flow");
      flow.dataset.pipe = pipe.id;
      pipe.after(flow);
    });
  }

  function renderPipes() {
    document.getElementById("impeller").classList.toggle("is-stopped", !(latest("N1", "flow_m3h")?.v > 1));
    document.querySelectorAll("#pipeLayer .pipe, #pipeLayer .pipe-flow").forEach(el => {
      el.classList.remove("pipe--warning", "pipe--critical");
    });
    cfg.nodes.forEach(node => {
      const { status } = nodeStatus(node.id);
      if (status !== "warning" && status !== "critical") return;
      node.pipes.forEach(id => {
        document.querySelectorAll(`#${id}, [data-pipe="${id}"]`).forEach(el => el.classList.add(`pipe--${status}`));
      });
    });
  }

  function estimateTextWidth(text, px) {
    // ตัดสระ/วรรณยุกต์ที่ไม่กินที่ออกก่อนประมาณความกว้าง
    const visible = text.replace(/[ัิ-ฺ็-๎]/g, "");
    return visible.length * px * 0.56;
  }

  function renderMarkers() {
    const layer = document.getElementById("sensorLayer");
    layer.innerHTML = cfg.nodes.map(node => {
      const { status, alerts } = nodeStatus(node.id);
      const hasProblem = status !== "normal";
      const pulsing = alerts.some(a => !a.acknowledged);
      const label = `${node.id} ${node.name}: ${STATUS[status].label}`;

      let badge = "";
      let callout = "";
      if (hasProblem) {
        // ห่อด้วย <g> ชั้นนอกเพราะ CSS animation ของ .warn-badge จะทับ transform attribute
        badge = status === "offline"
          ? `<g transform="translate(0 -38)"><g class="warn-badge"><circle r="14"/><text y="6">?</text></g></g>`
          : `<g transform="translate(0 -40)"><g class="warn-badge"><path d="M0 -16 L17 12 L-17 12 Z"/><text y="9">!</text></g></g>`;

        const top = alerts[0];
        const title = `${node.id} · ${cfg.ruleLabels[top.rule]}${alerts.length > 1 ? ` (+${alerts.length - 1})` : ""}`;
        const body = top.value !== null ? `ค่าปัจจุบัน ${withUnit(top.metric, top.value)}` : top.message.split(" — ")[0];
        const w = Math.max(estimateTextWidth(title, 15), estimateTextWidth(body, 14)) + 28;
        const { dx, dy } = node.callout;
        callout = `
          <line class="callout-line" x1="0" y1="-24" x2="${dx + w / 2}" y2="${dy > 0 ? dy : dy + 54}"/>
          <g class="callout" transform="translate(${dx} ${dy})">
            <rect width="${w.toFixed(0)}" height="54" rx="8"/>
            <text class="callout-title" x="14" y="22">${title}</text>
            <text class="callout-body" x="14" y="43">${body}</text>
          </g>`;
      }

      return `
        <g class="sensor sensor--${status}${pulsing ? " is-pulsing" : ""}${state.selectedNode === node.id ? " is-selected" : ""}"
           transform="translate(${node.x} ${node.y})" data-node="${node.id}"
           tabindex="0" role="button" aria-label="${label}">
          <title>${label}</title>
          ${callout}
          <circle class="sensor-halo" r="16" style="animation-delay:-${(Date.now() % 2600) / 1000}s"/>
          <rect class="sensor-dot" x="-18" y="-12" width="36" height="24" rx="12"/>
          <text class="sensor-id" y="4.5">${node.id}</text>
          ${badge}
        </g>`;
    }).join("");
  }

  // --------------------------------------------------------------------------
  // 5. KPI strip + alert list
  // --------------------------------------------------------------------------
  function renderKPIs() {
    const statuses = cfg.nodes.map(n => nodeStatus(n.id).status);
    const worst = statuses.reduce((w, s) => (STATUS[s].rank > STATUS[w].rank ? s : w), "normal");
    const overall = worst === "offline" ? "warning" : worst;

    const kpi = document.getElementById("kpiOverall");
    kpi.dataset.status = overall;
    kpi.querySelector(".wsp-kpi-value").innerHTML =
      `<i class="fas ${STATUS[overall].icon}"></i> <span>${STATUS[overall].label}</span>`;

    const online = statuses.filter(s => s !== "offline").length;
    document.getElementById("kpiOnline").textContent = `${online} / ${cfg.nodes.length}`;

    const unack = state.alerts.filter(a => a.active && !a.acknowledged).length;
    document.getElementById("kpiUnack").textContent = unack;

    const d = state.simTime;
    document.getElementById("kpiClock").textContent =
      `${d.toLocaleDateString("th-TH", { day: "numeric", month: "short" })} ${fmtTime(d)}`;
    document.getElementById("kpiOverallSub").textContent =
      { normal: "ทุกค่าอยู่ในเกณฑ์ที่ตั้งไว้", warning: "มีจุดที่ต้องเฝ้าระวัง", critical: "ต้องตรวจสอบทันที" }[overall];
    document.getElementById("kpiOnlineBar").style.width = `${(online / cfg.nodes.length) * 100}%`;
    document.getElementById("kpiUnackSub").textContent = unack ? `${unack} รายการรอเจ้าหน้าที่` : "ไม่มีรายการค้าง";
    renderCcp();
  }

  // ด่านควบคุมสำคัญ 2 จุดของแผน WSP
  function renderCcp() {
    document.getElementById("ccpTiles").innerHTML = [["CCP-1 การกรอง (N5)", "N5", "turbidity_ntu"], ["CCP-2 การฆ่าเชื้อ (N2)", "N2", "chlorine_mgl"]].map(([label, node, metric]) =>
      `<div class="chamber"><span>${label}</span><b class="mono ${isMetricAlerting(node, metric) ? "is-alert" : ""}">${valueText(node, metric)}</b></div>`).join("");
  }

  function renderAlerts() {
    const list = document.getElementById("alertList");
    const active = state.alerts.filter(a => a.active);
    const resolved = state.alerts.filter(a => !a.active).slice(0, 8);

    const countPill = document.getElementById("alertCount");
    countPill.textContent = active.length;
    countPill.classList.toggle("has-alerts", active.length > 0);

    if (!active.length && !resolved.length) {
      list.innerHTML = `<li class="wsp-empty"><span class="shield"><i class="fas fa-shield-halved"></i></span><b>ทุกจุดตรวจวัดทำงานปกติ</b>เซ็นเซอร์ทั้ง ${cfg.nodes.length} จุดส่งข้อมูลครบ และค่าอยู่ในเกณฑ์</li>`;
      return;
    }

    list.innerHTML = [...active, ...resolved].map(a => {
      const node = nodeById(a.nodeId);
      const sev = a.active ? a.severity : "resolved";
      const icon = a.active ? STATUS[a.severity].icon : "fa-circle-check";
      const iconClass = a.active ? `st-${a.severity}` : "st-good";
      const stateText = a.active
        ? (a.acknowledged ? "รับทราบแล้ว — รอแก้ไข" : "ยังไม่รับทราบ")
        : a.latch && a.acknowledged
          ? `เจ้าหน้าที่รับทราบและปิด ${fmtTime(a.resolvedAt)}`
          : `กลับสู่ปกติ ${fmtTime(a.resolvedAt)}`;
      const ackBtn = a.active && (!a.acknowledged || a.latch)
        ? `<button class="wsp-btn" data-ack="${a.id}"><i class="fas fa-check"></i> ${a.latch ? "รับทราบและปิด" : "รับทราบ"}</button>`
        : "";
      const woBtn = a.active
        ? `<button class="wsp-btn" data-wo="${a.id}"><i class="fas fa-screwdriver-wrench"></i> เปิดใบงานซ่อม</button>`
        : "";
      const lineState = {
        sending: '<i class="fas fa-spinner fa-spin"></i> กำลังส่งเข้าไลน์กลุ่ม…',
        sent: '<i class="fab fa-line"></i> ส่งเข้าไลน์กลุ่มแล้ว',
        skipped: '<i class="fab fa-line"></i> ไลน์กลุ่มได้รับแจ้งเรื่องนี้แล้ว',
        error: '<i class="fab fa-line"></i> ส่งเข้าไลน์กลุ่มไม่สำเร็จ'
      }[a.line] || "";
      const lineBtn = a.active && TKTLine.configured() && a.line !== "sent" && a.line !== "sending" && a.severity !== "offline"
        ? `<button class="wsp-btn" data-line-alert="${a.id}"><i class="fab fa-line"></i> ส่งเข้าไลน์กลุ่ม</button>`
        : "";

      return `
        <li class="wsp-alert wsp-alert--${sev}">
          <div class="wsp-alert-top">
            <span class="wsp-alert-title"><i class="fas ${icon} ${iconClass}"></i> ${cfg.ruleLabels[a.rule]}</span>
            <span class="wsp-alert-time">${fmtTime(a.startedAt)}</span>
          </div>
          <div class="wsp-alert-node">${node.id} · ${node.name} · ${a.active ? STATUS[a.severity].label : "ปิดแล้ว"}</div>
          <div class="wsp-alert-msg">${a.message}</div>
          <div class="wsp-alert-state">${stateText}${lineState ? ` · <span class="wsp-alert-line wsp-alert-line--${a.line}">${lineState}</span>` : ""}</div>
          ${ackBtn || woBtn || lineBtn ? `<div class="wsp-alert-actions">${ackBtn}${lineBtn}${woBtn}</div>` : ""}
        </li>`;
    }).join("");
  }

  // --------------------------------------------------------------------------
  // 6. Node cards + sparklines
  // --------------------------------------------------------------------------
  const SPARK_W = 300;
  const SPARK_H = 48;

  const sparkSvg = m => `<svg class="sparkline" data-spark="${m}" viewBox="0 0 ${SPARK_W} ${SPARK_H}" preserveAspectRatio="none"
      role="img" aria-label="${cfg.metrics[m].label} ย้อนหลัง ${cfg.historyMinutes / 60} ชั่วโมง"></svg>`;

  function cardBody(node) {
    const [first] = node.metrics;
    // ถัง: แท่งระดับน้ำ + กราฟ · จุดที่วัดค่าเดียว: ตัวเลขใหญ่ · หลายค่า: แถวละค่า
    if (first === "level_pct") return `
      <div class="chamber tank-row">
        <div class="tank-gauge" aria-hidden="true"><i data-role="tankbar"></i></div>
        <div class="tank-side">
          <div class="wsp-metric-label">${cfg.metrics[first].label}ในถัง</div>
          <div class="wsp-metric-value big mono" data-value="${first}">–</div>
          ${sparkSvg(first)}
        </div>
      </div>`;
    if (node.metrics.length === 1) return `
      <div class="chamber solo">
        <div class="wsp-metric-label">${cfg.metrics[first].label}</div>
        <div class="wsp-metric-value big mono" data-value="${first}">–</div>
        ${sparkSvg(first)}
      </div>`;
    return node.metrics.map(m => `
      <div class="chamber wsp-metric">
        <div>
          <div class="wsp-metric-label">${cfg.metrics[m].label}</div>
          <div class="wsp-metric-value mono" data-value="${m}">–</div>
        </div>
        ${sparkSvg(m)}
      </div>`).join("");
  }

  function initNodeCards() {
    document.getElementById("nodeCards").innerHTML = cfg.nodes.map(node => {
      const ccp = node.wspStage.includes("CCP");
      return `
      <article class="wsp-card glass wsp-node" id="card-${node.id}" data-node="${node.id}">
        <div class="wsp-node-head">
          <div>
            <div class="wsp-node-title"><b class="mono">${node.id}</b> · ${node.name}${node.phase ? ` <span class="wsp-phase-tag">เฟส ${node.phase}</span>` : ""}</div>
            <div class="wsp-node-sub">${node.location} · <em>WSP ขั้น ${node.wspStage}</em></div>
            ${node.purpose && !ccp ? `<div class="wsp-node-purpose">${node.purpose}</div>` : ""}
          </div>
          <span class="wsp-status-pill" data-role="status"></span>
        </div>
        ${ccp ? `<div class="ccp-note"><i class="fas fa-shield-halved"></i> ${node.purpose}</div>` : ""}
        <div class="wsp-node-body">${cardBody(node)}</div>
        <div class="wsp-node-foot">
          <span data-role="battery"></span>
          <span data-role="seen"></span>
        </div>
      </article>`;
    }).join("");
  }

  // เส้นเกณฑ์ของ metric นี้ (ใช้วาดเส้นประบนกราฟ)
  function limitsFor(node, metric) {
    const out = [];
    node.rules.filter(r => r.metric === metric).forEach(r => {
      if (r.warnAbove !== undefined) out.push({ v: r.warnAbove, kind: "warning" });
      if (r.critAbove !== undefined) out.push({ v: r.critAbove, kind: "critical" });
      if (r.warnBelow !== undefined) out.push({ v: r.warnBelow, kind: "warning" });
      if (r.critBelow !== undefined) out.push({ v: r.critBelow, kind: "critical" });
      if (r.below !== undefined) out.push({ v: r.below, kind: "warning" });
      if (r.above !== undefined) out.push({ v: r.above, kind: "warning" });
      if (r.warnOutside) r.warnOutside.forEach(v => out.push({ v, kind: "warning" }));
    });
    return out;
  }

  function isMetricAlerting(nodeId, metric) {
    return state.alerts.some(a => a.nodeId === nodeId && a.metric === metric && a.active);
  }

  function renderSparkline(svg, node, metric) {
    const from = new Date(state.simTime - cfg.historyMinutes * MINUTE);
    const pts = pointsSince(node.id, metric, from);
    if (pts.length < 2) { svg.innerHTML = ""; return; }

    const limits = limitsFor(node, metric);
    const values = pts.map(p => p.v);
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    // แสดงเส้นเกณฑ์ที่อยู่ใกล้ข้อมูล เพื่อให้เห็นว่าเข้าใกล้เกณฑ์แค่ไหน
    const reach = Math.max((hi - lo) * 1.5, Math.abs(hi));
    const near = limits.filter(l => l.v >= lo - reach && l.v <= hi + reach);
    near.forEach(l => { lo = Math.min(lo, l.v); hi = Math.max(hi, l.v); });
    const pad = (hi - lo) * 0.12 || Math.abs(hi) * 0.1 || 1;
    lo -= pad; hi += pad;

    const x = t => ((t - from) / (cfg.historyMinutes * MINUTE)) * SPARK_W;
    const y = v => SPARK_H - ((v - lo) / (hi - lo)) * SPARK_H;

    const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
    const lines = near.map(l =>
      `<line class="spark-limit spark-limit--${l.kind}" x1="0" x2="${SPARK_W}" y1="${y(l.v).toFixed(1)}" y2="${y(l.v).toFixed(1)}" vector-effect="non-scaling-stroke"/>`
    ).join("");

    svg.innerHTML = `
      ${lines}
      <path class="spark-area" d="${d} L${x(pts[pts.length - 1].t).toFixed(1)} ${SPARK_H} L${x(pts[0].t).toFixed(1)} ${SPARK_H} Z"/>
      <path class="spark-line" d="${d}" vector-effect="non-scaling-stroke"/>
      <line class="spark-cross" y1="0" y2="${SPARK_H}" visibility="hidden" vector-effect="non-scaling-stroke"/>
      <rect class="spark-hit" x="0" y="0" width="${SPARK_W}" height="${SPARK_H}"/>`;

    svg._spark = { pts, x, metric };
  }

  function bindSparkHover() {
    const tip = document.getElementById("wspTooltip");
    const nodeCards = document.getElementById("nodeCards");

    nodeCards.addEventListener("mousemove", e => {
      const svg = e.target.closest(".sparkline");
      if (!svg || !svg._spark) { tip.hidden = true; return; }
      const { pts, x, metric } = svg._spark;
      const box = svg.getBoundingClientRect();
      const px = ((e.clientX - box.left) / box.width) * SPARK_W;
      let best = pts[0];
      pts.forEach(p => { if (Math.abs(x(p.t) - px) < Math.abs(x(best.t) - px)) best = p; });

      const cross = svg.querySelector(".spark-cross");
      cross.setAttribute("x1", x(best.t));
      cross.setAttribute("x2", x(best.t));
      cross.setAttribute("visibility", "visible");

      tip.innerHTML = `${fmtTime(best.t)} · <strong>${withUnit(metric, best.v)}</strong>`;
      tip.hidden = false;
      tip.style.left = `${Math.min(e.clientX + 12, window.innerWidth - tip.offsetWidth - 8)}px`;
      tip.style.top = `${e.clientY - 34}px`;
    });

    nodeCards.addEventListener("mouseleave", () => {
      tip.hidden = true;
      nodeCards.querySelectorAll(".spark-cross").forEach(c => c.setAttribute("visibility", "hidden"));
    });
  }

  function renderNodeCards() {
    cfg.nodes.forEach(node => {
      const card = document.getElementById(`card-${node.id}`);
      const { status } = nodeStatus(node.id);
      card.dataset.status = status;
      card.classList.toggle("is-selected", state.selectedNode === node.id);
      card.classList.toggle("is-dimmed", !!state.selectedNode && state.selectedNode !== node.id);
      const bar = card.querySelector('[data-role="tankbar"]');
      if (bar) bar.style.height = `${Math.min(100, Math.max(0, latest(node.id, "level_pct")?.v ?? 0))}%`;

      const pill = card.querySelector('[data-role="status"]');
      pill.className = `wsp-status-pill st-${status === "normal" ? "good" : status}`;
      pill.innerHTML = `<i class="fas ${STATUS[status].icon}"></i> ${STATUS[status].label}`;

      node.metrics.forEach(m => {
        const p = latest(node.id, m);
        const el = card.querySelector(`[data-value="${m}"]`);
        el.innerHTML = p ? `${fmtValue(m, p.v)}<small>${cfg.metrics[m].unit}</small>` : "–";
        el.classList.toggle("is-alert", isMetricAlerting(node.id, m));
        renderSparkline(card.querySelector(`[data-spark="${m}"]`), node, m);
      });

      const batt = latest(node.id, "battery_v");
      card.querySelector('[data-role="battery"]').innerHTML = node.power === "mains"
        ? `<i class="fas fa-plug"></i> ไฟบ้าน 12V`
        : `<i class="fas fa-battery-three-quarters"></i> ${batt ? withUnit("battery_v", batt.v) : "–"}`;
      card.querySelector('[data-role="seen"]').textContent =
        state.lastSeen[node.id] ? `ข้อมูลล่าสุด ${fmtTime(state.lastSeen[node.id])}` : "";
    });
  }

  // --------------------------------------------------------------------------
  // 7. แผงคำนวณอัตราเติมสารเคมี (flow-paced dosing)
  //    กรัม/ชม. = อัตราไหลน้ำดิบ (ลบ.ม./ชม.) × ความเข้มข้นที่ต้องเติม (mg/L)
  // --------------------------------------------------------------------------
  const fmtNum = (v, digits = 1) => v.toLocaleString("th-TH", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const clProduct = () => cfg.dosing.chlorine.products.find(p => p.id === state.dosing.clProduct);

  function initDosing() {
    const form = document.getElementById("dosingPanel");
    document.getElementById("doseAlumMgL").value = state.dosing.alumMgL;
    document.getElementById("doseAlumPct").value = state.dosing.alumPct;
    document.getElementById("doseClMgL").value = state.dosing.clMgL;
    document.getElementById("doseClTarget").value = state.dosing.clTarget;
    const sel = document.getElementById("doseClProduct");
    sel.innerHTML = cfg.dosing.chlorine.products.map(p => `<option value="${p.id}">${p.label}</option>`).join("");
    sel.value = state.dosing.clProduct;

    form.addEventListener("input", e => {
      const key = e.target.dataset.dose;
      if (!key) return;
      if (key === "clProduct") state.dosing.clProduct = e.target.value;
      else if (e.target.value !== "" && Number(e.target.value) >= 0) state.dosing[key] = Number(e.target.value);
      renderDosing();
    });
    form.addEventListener("click", e => {
      const btn = e.target.closest("[data-apply-cl]");
      if (!btn) return;
      state.dosing.clMgL = Number(btn.dataset.applyCl);
      document.getElementById("doseClMgL").value = state.dosing.clMgL;
      toast(`<i class="fas fa-pump-medical"></i> ปรับเครื่องจ่ายคลอรีนเป็น ${state.dosing.clMgL} mg/L แล้ว — รอ 30–60 นาทีให้น้ำผ่านถังน้ำใสก่อนดูผลที่ ${cfg.dosing.chlorine.checkNode}`);
      renderDosing();
    });
  }

  function avgFlow(nodeId, minutes) {
    const pts = pointsSince(nodeId, "flow_m3h", new Date(state.simTime - minutes * MINUTE));
    return pts.length ? pts.reduce((s, p) => s + p.v, 0) / pts.length : 0;
  }

  function renderDosing() {
    const flowNode = cfg.dosing.flowNode;
    const flow = latest(flowNode, "flow_m3h")?.v ?? 0;
    const flowAvg = avgFlow(flowNode, cfg.historyMinutes);   // ปั๊มเปิด-ปิดเป็นรอบ → ประมาณการรายวันใช้ค่าเฉลี่ย
    const pumpOff = flow < 1;
    const d = state.dosing;

    document.getElementById("doseFlow").innerHTML = pumpOff
      ? `<i class="fas fa-power-off"></i> ${flowNode} ปั๊มน้ำดิบหยุด — เครื่องจ่ายสารต้องหยุดตามปั๊ม`
      : `<i class="fas fa-water"></i> ${flowNode} อัตราไหลน้ำดิบ <b>${fmtNum(flow, 0)}</b> ลบ.ม./ชม. · เฉลี่ย ${cfg.historyMinutes / 60} ชม. ${fmtNum(flowAvg, 0)}`;
    document.getElementById("doseFlow").classList.toggle("is-off", pumpOff);

    // สารส้ม
    const alumKgH = (flow * d.alumMgL) / 1000;
    const alumKgDay = (flowAvg * 24 * d.alumMgL) / 1000;
    const alumLH = d.alumPct > 0 ? alumKgH / (d.alumPct / 100) : 0;   // % w/v → กก./ลิตร
    const settledAlert = isMetricAlerting("N4", "turbidity_ntu");
    document.getElementById("doseAlumOut").innerHTML = `
      <div class="dose-big">${fmtNum(alumLH, 0)} <small>ลิตร/ชม.</small></div>
      <div class="dose-sub">อัตราปั๊มสารละลายสารส้ม ${d.alumPct}%</div>
      <dl class="dose-list">
        <dt>สารส้ม (ของแห้ง)</dt><dd>${fmtNum(alumKgH, 2)} กก./ชม.</dd>
        <dt>ใช้ต่อวันโดยประมาณ</dt><dd>${fmtNum(alumKgDay, 0)} กก./วัน</dd>
        <dt>ความขุ่น น้ำดิบ → หลังตกตะกอน</dt><dd>${valueText("N1", "turbidity_ntu")} → ${valueText("N4", "turbidity_ntu")}</dd>
      </dl>
      ${settledAlert ? `<p class="dose-hint dose-hint--warn"><i class="fas fa-vial"></i> น้ำหลังตกตะกอนขุ่นเกินเกณฑ์ — ทำ Jar test ใหม่ตามความขุ่นน้ำดิบตอนนี้ แล้วแก้ค่า mg/L ด้านบน</p>` : ""}`;

    // คลอรีน
    const prod = clProduct();
    const clGH = flow * d.clMgL;                       // กรัมคลอรีนที่ใช้ได้ / ชม.
    const clGDay = flowAvg * 24 * d.clMgL;
    const prodHour = prod.form === "solid" ? clGH / 1000 / (prod.availablePct / 100) : clGH / prod.gClPerL;
    const prodDay = prod.form === "solid" ? clGDay / 1000 / (prod.availablePct / 100) : clGDay / prod.gClPerL;
    const unit = prod.form === "solid" ? "กก." : "ลิตร";

    const check = latest(cfg.dosing.chlorine.checkNode, "chlorine_mgl");
    let feedback = "";
    if (check && !pumpOff) {
      const gap = d.clTarget - check.v;
      const next = Math.max(0, Math.round((d.clMgL + gap) * 10) / 10);
      // เติมอยู่แต่วัดแทบไม่ได้ = เครื่องจ่ายเสีย/สารหมด — เพิ่มอัตราไม่ช่วย
      feedback = check.v < 0.1 && d.clMgL > 0
        ? `<p class="dose-hint dose-hint--warn"><i class="fas fa-screwdriver-wrench"></i>
             คลอรีนที่ ${cfg.dosing.chlorine.checkNode} แทบเป็นศูนย์ทั้งที่ตั้งเติม ${d.clMgL} mg/L — ตรวจเครื่องจ่ายคลอรีน/ถังสารก่อน
             (สารหมด, สายอุดตัน, ปั๊มไม่ทำงาน) แล้ววัดด้วยชุด DPD ยืนยัน</p>`
        : Math.abs(gap) < 0.1
        ? `<p class="dose-hint dose-hint--ok"><i class="fas fa-circle-check"></i> คลอรีนที่ ${cfg.dosing.chlorine.checkNode} ${fmtNum(check.v, 2)} mg/L ใกล้เป้าหมาย ${d.clTarget} — คงอัตราเดิม</p>`
        : `<p class="dose-hint dose-hint--warn"><i class="fas fa-arrow-${gap > 0 ? "up" : "down"}"></i>
             คลอรีนที่ ${cfg.dosing.chlorine.checkNode} ${fmtNum(check.v, 2)} mg/L ${gap > 0 ? "ต่ำกว่า" : "สูงกว่า"}เป้าหมาย ${d.clTarget} →
             แนะนำปรับเป็น <b>${next} mg/L</b>
             ${next !== d.clMgL ? `<button type="button" class="wsp-btn" data-apply-cl="${next}">ใช้ค่านี้</button>` : ""}</p>`;
    }
    document.getElementById("doseClOut").innerHTML = `
      <div class="dose-big">${fmtNum(prodHour, prod.form === "solid" ? 2 : 1)} <small>${unit}/ชม.</small></div>
      <div class="dose-sub">${prod.label}</div>
      <dl class="dose-list">
        <dt>คลอรีนที่ใช้ได้</dt><dd>${fmtNum(clGH, 0)} กรัม/ชม.</dd>
        <dt>ใช้ต่อวันโดยประมาณ</dt><dd>${fmtNum(prodDay, 1)} ${unit}/วัน</dd>
        <dt>คลอรีนคงเหลือ ทางออก → ปลายท่อ</dt><dd>${valueText("N2", "chlorine_mgl")} → ${valueText("N3", "chlorine_mgl")}</dd>
      </dl>
      ${feedback}`;
  }

  function valueText(nodeId, metric) {
    const p = latest(nodeId, metric);
    return p ? withUnit(metric, p.v) : "–";
  }

  // --------------------------------------------------------------------------
  // 8. Controls, toasts, main loop
  // --------------------------------------------------------------------------
  function toast(html, kind = "info") {
    const stack = document.getElementById("toastStack");
    const el = document.createElement("div");
    el.className = `wsp-toast wsp-toast--${kind}`;
    el.innerHTML = html;
    stack.appendChild(el);
    while (stack.children.length > 4) stack.firstChild.remove();
    setTimeout(() => el.remove(), 7000);
  }

  function selectNode(nodeId) {
    state.selectedNode = nodeId;
    render();
    document.getElementById(`card-${nodeId}`).scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function initScenarioButtons() {
    const wrap = document.getElementById("scenarioButtons");
    wrap.innerHTML = cfg.scenarios.map(s => `
      <button class="wsp-btn" data-scenario="${s.id}" title="${s.hint}">
        <i class="fas ${s.icon}"></i> ${s.label} <small>${s.hint}</small>
      </button>`).join("") +
      `<button class="wsp-btn" data-scenario="reset"><i class="fas fa-rotate-left"></i> คืนค่าปกติ</button>`;

    wrap.addEventListener("click", e => {
      const btn = e.target.closest("[data-scenario]");
      if (!btn) return;
      const id = btn.dataset.scenario;

      if (id === "reset") {
        state.scenarios = {};
      } else if (state.scenarios[id]) {
        delete state.scenarios[id];
      } else {
        if (id === "night_leak") fastForwardTo(1);
        state.scenarios[id] = state.simTime;
      }
      wrap.querySelectorAll("[data-scenario]").forEach(b => b.classList.toggle("is-active", !!state.scenarios[b.dataset.scenario]));
      render();
    });
  }

  // ข้ามเวลาไปชั่วโมงที่กำหนด (วันถัดไปถ้าเลยมาแล้ว) โดยจำลองทุกนาทีระหว่างทาง
  function fastForwardTo(hour) {
    const target = new Date(state.simTime);
    target.setHours(hour, 0, 0, 0);
    if (target <= state.simTime) target.setDate(target.getDate() + 1);
    while (state.simTime < target) advanceMinute(true);
    toast(`<i class="fas fa-forward"></i> ข้ามเวลาไป ${fmtTime(state.simTime)}`);
  }

  function initControls() {
    const pauseBtn = document.getElementById("btnPause");
    pauseBtn.addEventListener("click", () => {
      state.paused = !state.paused;
      pauseBtn.innerHTML = state.paused ? '<i class="fas fa-play"></i> เล่นต่อ' : '<i class="fas fa-pause"></i> หยุด';
    });

    document.getElementById("speedSelect").addEventListener("change", e => {
      state.minutesPerTick = Number(e.target.value);
    });

    document.getElementById("alertList").addEventListener("click", e => {
      const ack = e.target.closest("[data-ack]");
      if (ack) acknowledge(Number(ack.dataset.ack));
      const lineBtn = e.target.closest("[data-line-alert]");
      if (lineBtn) sendToLine(state.alerts.find(x => x.id === Number(lineBtn.dataset.lineAlert)));
      const wo = e.target.closest("[data-wo]");
      if (wo) {
        const a = state.alerts.find(x => x.id === Number(wo.dataset.wo));
        toast(`<i class="fas fa-screwdriver-wrench"></i> เปิดใบงานซ่อมจาก "${cfg.ruleLabels[a.rule]}" ที่ ${a.nodeId} แล้ว (จำลอง — จะบันทึกลงตาราง work_orders เมื่อมี API)`);
      }
    });

    document.getElementById("nodeCards").addEventListener("click", e => {
      const card = e.target.closest(".wsp-node");
      if (card) { state.selectedNode = card.dataset.node; render(); }
    });
    document.getElementById("btnShowAll").addEventListener("click", () => { state.selectedNode = null; render(); });

    const layer = document.getElementById("sensorLayer");
    layer.addEventListener("click", e => {
      const g = e.target.closest(".sensor");
      if (g) selectNode(g.dataset.node);
    });
    layer.addEventListener("keydown", e => {
      const g = e.target.closest(".sensor");
      if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); selectNode(g.dataset.node); }
    });
  }

  // ปุ่มเลือกโรงผลิต 1–5 — ตอนนี้เปลี่ยนเฉพาะชื่อบนหน้าจอ/ผัง ข้อมูลจำลองยังเป็นชุดเดียว
  const NATAN_ZONES = ["โซน 1 ตลาดสด (ปลายท่อ)", "โซน 2 ท่าคันโทเหนือ", "โซน 6 เขตขยาย"];
  const PLANT_LIST = [
    { name: "โรงผลิตนาตาล 1" },
    { name: "โรงผลิตนาตาล 2" },
    { name: "โรงผลิตนาตาล 3" },
    { name: "โรงผลิตท่าเมือง 4", source: "", zones: ["โซน 3 ท่าคันโทใต้", "โซน 4 ศรีสมบูรณ์", "โซน 5 หนองกุง"] },
    { name: "โรงผลิตนาตาล 5" }
  ];
  const PLANT_KEY = "tkt.wsp.plant.v1";

  function initPlants() {
    const wrap = document.getElementById("plantKeys");
    wrap.innerHTML = PLANT_LIST.map((p, i) =>
      `<button type="button" class="plant-key" data-plant="${i}" title="${p.name}" aria-label="${p.name}">${i + 1}</button>`).join("");

    const select = i => {
      const p = PLANT_LIST[i];
      wrap.querySelectorAll(".plant-key").forEach((b, n) => b.setAttribute("aria-pressed", String(n === i)));
      document.getElementById("plantName").textContent = p.name;
      document.getElementById("plantSubtitle").textContent = p.name;
      document.getElementById("plantStage").textContent = `🏭 ${p.name}`;
      document.getElementById("plantSource").textContent = p.source ?? "หนองนาตาล";
      document.querySelectorAll("#wspDiagram [data-zone]").forEach((el, n) => { el.textContent = (p.zones || NATAN_ZONES)[n]; });
      try { localStorage.setItem(PLANT_KEY, i); } catch (e) { /* โหมดส่วนตัว */ }
    };

    wrap.addEventListener("click", e => {
      const btn = e.target.closest(".plant-key");
      if (btn) select(Number(btn.dataset.plant));
    });
    let saved = 0;
    try { saved = Number(localStorage.getItem(PLANT_KEY)) || 0; } catch (e) { /* โหมดส่วนตัว */ }
    select(PLANT_LIST[saved] ? saved : 0);
  }

  function initTabs() {
    const tabs = [...document.querySelectorAll(".wsp-tab[data-tab]")];
    tabs.forEach(tab => tab.addEventListener("click", () => {
      tabs.forEach(t => {
        const on = t === tab;
        t.classList.toggle("is-active", on);
        t.setAttribute("aria-selected", String(on));
        document.getElementById(`panel-${t.dataset.tab}`).hidden = !on;
      });
      TKTLine.setActive(tab.dataset.tab === "line");
    }));
  }

  function render() {
    document.getElementById("btnShowAll").hidden = !state.selectedNode;
    renderPipes();
    renderMarkers();
    renderKPIs();
    renderAlerts();
    renderNodeCards();
    renderDosing();
  }

  function tick() {
    if (!state.paused) {
      for (let i = 0; i < state.minutesPerTick; i++) advanceMinute(true);
      render();
    }
  }

  // เติมข้อมูลย้อนหลังให้กราฟและ baseline ของกฎมีข้อมูลตั้งแต่เปิดหน้า
  function prefillHistory() {
    const total = cfg.historyMinutes + 60;
    state.simTime = new Date(startTime - total * MINUTE);
    for (let i = 0; i < total; i++) advanceMinute(false);
  }

  initPlants();
  initPipes();
  initNodeCards();
  initScenarioButtons();
  initDosing();
  initControls();
  initTabs();
  TKTLine.init({ toast });
  bindSparkHover();
  prefillHistory();
  evaluateRules();
  render();
  state.timer = setInterval(tick, 1000);
});
