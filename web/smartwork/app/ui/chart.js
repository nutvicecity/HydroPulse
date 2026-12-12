/**
 * กราฟแท่งซ้อน (stacked bar) แนวโน้มการลงเวลารายวัน — วาดด้วย SVG
 *   - สีสถานะคงที่ + คำอธิบายสี (legend) เสมอ, ช่องว่าง 2px ระหว่างส่วน, หัวแท่งมน 4px
 *   - ชี้เมาส์ที่แท่งเพื่อดูตัวเลข (hit area เต็มความกว้างคอลัมน์)
 */
import { esc } from './dom.js';

export const SERIES = [
    { key: 'ontime', label: 'ตรงเวลา', color: 'var(--c-ontime)' },
    { key: 'late', label: 'สาย', color: 'var(--c-late)' },
    { key: 'absent', label: 'ขาด', color: 'var(--c-absent)' },
    { key: 'leave', label: 'ลา', color: 'var(--c-leave)' }
];

function niceMax(v) {
    if (v <= 5) return 5;
    const step = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= v) return m * step;
    return 10 * step;
}

/**
 * @param {HTMLElement} host
 * @param {{key:string, label:string, sub?:string, values:object}[]} data
 * @param {{ height?: number, onSelect?: (key)=>void, selected?: string }} opts
 */
export function stackedBars(host, data, opts = {}) {
    const height = opts.height || 230;
    const width = Math.max(host.clientWidth || 640, 320);
    const pad = { top: 12, right: 8, bottom: 26, left: 34 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const totals = data.map(d => SERIES.reduce((s, x) => s + (d.values[x.key] || 0), 0));
    const max = niceMax(Math.max(1, ...totals));
    const n = Math.max(data.length, 1);
    const col = innerW / n;
    const barW = Math.max(4, Math.min(28, col * 0.62));
    const y = v => pad.top + innerH - (v / max) * innerH;
    const ticks = [0, max / 2, max];
    const labelEvery = Math.ceil(n / Math.max(1, Math.floor(innerW / 46)));

    let bars = '';
    data.forEach((d, i) => {
        const cx = pad.left + col * i + col / 2;
        let acc = 0;
        const segs = SERIES.filter(s => d.values[s.key] > 0);
        segs.forEach((s, si) => {
            const v = d.values[s.key];
            const y0 = y(acc);
            const y1 = y(acc + v);
            acc += v;
            const isTop = si === segs.length - 1;
            const gap = si > 0 ? 2 : 0;                    // ช่องว่าง 2px ระหว่างส่วน
            const h = Math.max(0, y0 - y1 - gap);
            if (h <= 0) return;
            const x = cx - barW / 2;
            if (isTop) {
                const r = Math.min(4, h, barW / 2);
                bars += `<path d="M${x},${y1 + h} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 + r} V${y1 + h} Z" fill="${s.color}"/>`;
            } else {
                bars += `<rect x="${x}" y="${y1}" width="${barW}" height="${h}" fill="${s.color}"/>`;
            }
        });
        const sel = opts.selected === d.key ? ' sel' : '';
        bars += `<rect class="hit${sel}" data-i="${i}" x="${pad.left + col * i}" y="${pad.top}" width="${col}" height="${innerH}" rx="6"/>`;
        if (i % labelEvery === 0 || i === n - 1) {
            bars += `<text class="ax" x="${cx}" y="${height - 8}" text-anchor="middle">${esc(d.label)}</text>`;
        }
    });

    const grid = ticks.map(t => `<line class="gl" x1="${pad.left}" x2="${width - pad.right}" y1="${y(t)}" y2="${y(t)}"/>
        <text class="ax" x="${pad.left - 8}" y="${y(t) + 4}" text-anchor="end">${Math.round(t)}</text>`).join('');

    const legend = SERIES.map(s => `<span class="lg"><i style="background:${s.color}"></i>${s.label}</span>`).join('');

    host.innerHTML = `
        <div class="chart-legend">${legend}</div>
        <div class="chart-wrap">
          <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="กราฟแนวโน้มการลงเวลา">
            ${grid}${bars}
          </svg>
          <div class="chart-tip" hidden></div>
        </div>`;

    const tip = host.querySelector('.chart-tip');
    const svg = host.querySelector('svg');
    svg.addEventListener('mousemove', e => {
        const hit = e.target.closest('.hit');
        if (!hit) { tip.hidden = true; return; }
        const d = data[+hit.dataset.i];
        const total = totals[+hit.dataset.i];
        tip.innerHTML = `<b>${esc(d.title || d.label)}</b>${d.sub ? `<div class="tip-sub">${esc(d.sub)}</div>` : ''}` +
            SERIES.map(s => `<div class="tip-row"><i style="background:${s.color}"></i><span>${s.label}</span><b>${d.values[s.key] || 0}</b></div>`).join('') +
            `<div class="tip-row tip-total"><span>รวม</span><b>${total}</b></div>`;
        tip.hidden = false;
        const box = host.querySelector('.chart-wrap').getBoundingClientRect();
        const x = e.clientX - box.left;
        tip.style.left = `${Math.min(Math.max(x + 14, 0), box.width - 170)}px`;
        tip.style.top = `${Math.max(e.clientY - box.top - 40, 0)}px`;
    });
    svg.addEventListener('mouseleave', () => { tip.hidden = true; });
    if (opts.onSelect) {
        svg.addEventListener('click', e => {
            const hit = e.target.closest('.hit');
            if (hit) opts.onSelect(data[+hit.dataset.i].key);
        });
        svg.classList.add('clickable');
    }
}

/** แถบสัดส่วนแนวนอน (ใช้ในการ์ด/ตาราง) */
export function ratioBar(values) {
    const total = SERIES.reduce((s, x) => s + (values[x.key] || 0), 0);
    if (!total) return '<div class="ratio empty"></div>';
    return `<div class="ratio">${SERIES.filter(s => values[s.key]).map(s =>
        `<span style="flex:${values[s.key]};background:${s.color}" title="${s.label} ${values[s.key]}"></span>`).join('')}</div>`;
}
