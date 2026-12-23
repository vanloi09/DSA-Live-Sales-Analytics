/**
 * Live cost chart for the workload replay: mean ns/op per batch (log scale)
 * for Auto and the fixed engine, phase bands and switch markers.
 * Browser timers are rounded to ~0.1 ms, so points are batch means, not
 * single operations. A switch shows up as a spike (the Θ(n) rebuild).
 */
import { appFont } from './font.js';
const PAD = { left: 60, right: 96, top: 44, bottom: 34 };
const COLORS = {
  auto: '#2e5bba',
  fixed: '#8a96a3',
  grid: '#e4e8ed',
  axis: '#7b8794',
  ink: '#1d2733',
  switch: '#e07b39',
  saved: 'rgba(35, 133, 74, 0.16)',
  lost: 'rgba(192, 57, 43, 0.16)',
  band: ['rgba(46, 91, 186, 0.05)', 'rgba(31, 58, 95, 0.03)'],
  paper: '#ffffff',
};

export class CostChart {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.clear();
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  /**
   * @param {number} totalOps  x range
   * @param {{ name: string, start: number, end: number }[]} phases
   * @param {string} autoLabel
   * @param {string|null} fixedLabel
   */
  clear(totalOps = 1, phases = [], autoLabel = 'Auto', fixedLabel = null) {
    this.totalOps = totalOps;
    this.phases = phases;
    this.labels = { auto: autoLabel, fixed: fixedLabel };
    this.series = { auto: [], fixed: [] }; // [{ op, ns }] op = index of the batch END
    this.switches = []; // [{ op, from, to }]
    this.draw();
  }

  push(name, op, ns) {
    this.series[name].push({ op, ns });
  }

  setSwitches(list) {
    this.switches = list;
  }

  draw() {
    const { canvas, ctx } = this;
    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || 800;
    const cssH = canvas.clientHeight || 300;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const W = cssW - PAD.left - PAD.right;
    const H = cssH - PAD.top - PAD.bottom;
    const x = (op) => PAD.left + (op / Math.max(1, this.totalOps)) * W;

    // y range (log10), from the data, snapped to decades
    const all = [...this.series.auto, ...this.series.fixed].map((p) => p.ns).filter((v) => v > 0);
    let lo = all.length ? Math.min(...all) : 100;
    let hi = all.length ? Math.max(...all) : 100_000;
    lo = Math.pow(10, Math.floor(Math.log10(lo)));
    hi = Math.pow(10, Math.ceil(Math.log10(hi * 1.01)));
    if (hi <= lo) hi = lo * 10;
    const y = (ns) => PAD.top + H - ((Math.log10(Math.max(ns, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * H;

    // phase bands, named along the top
    ctx.font = `600 10.5px ${appFont()}`;
    ctx.textBaseline = 'alphabetic';
    this.phases.forEach((p, i) => {
      const x1 = x(p.start);
      const x2 = x(p.end + 1);
      ctx.fillStyle = COLORS.band[i % 2];
      ctx.fillRect(x1, PAD.top, x2 - x1, H);
      ctx.fillStyle = COLORS.axis;
      ctx.textAlign = 'left';
      ctx.fillText(`Phase ${i + 1}: ${p.name}`, x1 + 6, PAD.top - 8);
    });

    // decade grid + labels
    ctx.font = `11px ${appFont()}`;
    ctx.textAlign = 'right';
    for (let v = lo; v <= hi * 1.001; v *= 10) {
      const yy = Math.round(y(v)) + 0.5;
      ctx.strokeStyle = COLORS.grid;
      ctx.setLineDash(v === lo ? [] : [2, 4]);
      ctx.beginPath();
      ctx.moveTo(PAD.left, yy);
      ctx.lineTo(PAD.left + W, yy);
      ctx.stroke();
      ctx.fillStyle = COLORS.axis;
      ctx.fillText(nsLabel(v), PAD.left - 8, yy + 4);
    }
    ctx.setLineDash([]);
    ctx.textAlign = 'left';
    ctx.fillText('time per operation', 4, PAD.top - 26);
    ctx.textAlign = 'center';
    ctx.fillText('operations replayed →', PAD.left + W / 2, cssH - 6);
    ctx.textAlign = 'left';
    ctx.fillText('0', PAD.left, cssH - 18);
    ctx.textAlign = 'right';
    ctx.fillText(new Intl.NumberFormat('en-US').format(this.totalOps), PAD.left + W, cssH - 18);

    // empty state
    if (!this.series.auto.length && !this.series.fixed.length) {
      ctx.fillStyle = COLORS.axis;
      ctx.textAlign = 'center';
      ctx.font = `13px ${appFont()}`;
      ctx.fillText('No run yet. Choose a workload and press "Run on 100,000 days".', PAD.left + W / 2, PAD.top + H / 2);
      return;
    }

    // gap between the two lines: green where Auto is cheaper, red where dearer
    const A = this.series.auto;
    const F = this.series.fixed;
    const m = Math.min(A.length, F.length);
    for (let i = 0; i + 1 < m; i++) {
      const gain = (F[i].ns - A[i].ns) + (F[i + 1].ns - A[i + 1].ns);
      ctx.fillStyle = gain >= 0 ? COLORS.saved : COLORS.lost;
      ctx.beginPath();
      ctx.moveTo(x(A[i].op), y(A[i].ns));
      ctx.lineTo(x(A[i + 1].op), y(A[i + 1].ns));
      ctx.lineTo(x(F[i + 1].op), y(F[i + 1].ns));
      ctx.lineTo(x(F[i].op), y(F[i].ns));
      ctx.closePath();
      ctx.fill();
    }

    // lines (fixed first, Auto on top)
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const ends = [];
    for (const name of ['fixed', 'auto']) {
      const s = this.series[name];
      if (!s.length) continue;
      ctx.strokeStyle = COLORS[name];
      ctx.lineWidth = name === 'auto' ? 2.2 : 1.3;
      ctx.beginPath();
      s.forEach((p, i) => (i ? ctx.lineTo(x(p.op), y(p.ns)) : ctx.moveTo(x(p.op), y(p.ns))));
      ctx.stroke();
      const last = s[s.length - 1];
      ends.push({ name, x: x(last.op), y: y(last.ns) });
    }

    // labels at the right end of each line, nudged apart
    ctx.font = `600 11.5px ${appFont()}`;
    ctx.textAlign = 'left';
    ends.sort((a, b) => a.y - b.y);
    if (ends.length === 2 && ends[1].y - ends[0].y < 16) {
      const mid = (ends[0].y + ends[1].y) / 2;
      ends[0].y = mid - 8;
      ends[1].y = mid + 8;
    }
    for (const e of ends) {
      ctx.fillStyle = COLORS[e.name];
      ctx.beginPath();
      ctx.arc(e.x, e.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(this.labels[e.name] ?? e.name, e.x + 8, e.y + 4);
    }

    // switch markers: dashed rule, dot on the spike, and a tag
    ctx.font = `600 10.5px ${appFont()}`;
    this.switches.forEach((sw, i) => {
      const xx = Math.round(x(sw.op)) + 0.5;
      ctx.strokeStyle = COLORS.switch;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(xx, PAD.top);
      ctx.lineTo(xx, PAD.top + H);
      ctx.stroke();
      ctx.setLineDash([]);
      const text = `${sw.from} → ${sw.to}`;
      const tw = ctx.measureText(text).width;
      const ty = PAD.top + 8 + (i % 3) * 20;
      const flip = xx + 6 + tw + 10 > PAD.left + W;
      const tx = flip ? xx - 6 - tw - 10 : xx + 6;
      ctx.fillStyle = COLORS.paper;
      ctx.strokeStyle = COLORS.switch;
      roundRect(ctx, tx, ty, tw + 10, 16, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = COLORS.switch;
      ctx.textAlign = 'left';
      ctx.fillText(text, tx + 5, ty + 11.5);
    });
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function nsLabel(ns) {
  if (ns >= 1e6) return `${ns / 1e6} ms`;
  if (ns >= 1e3) return `${ns / 1e3} µs`;
  return `${ns} ns`;
}
