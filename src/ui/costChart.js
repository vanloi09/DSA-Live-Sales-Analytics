/**
 * CostChart (W5, Dec 7) — live cost of the replayed workload.
 *
 * x = operation index, y = mean ns per operation of each BATCH (log scale).
 * Browsers round performance.now() to about 0.1 ms, so single operations
 * cannot be timed: every point is one batch of B operations (proposal review
 * fix #4), and the summary reports the "p95 of batch means", not a per-op p95.
 *
 * Drawn: one line per series (Auto and the fixed engine it is compared
 * with), shaded phase bands with their names, and a dashed vertical marker
 * at every Auto switch labelled "from → to". A batch that contains a switch
 * includes its O(n) rebuild, so the switch shows up as a spike on the Auto
 * line — the cost the switch rule has to repay.
 */
const PAD = { left: 64, right: 14, top: 22, bottom: 30 };
const COLORS = { auto: '#1f5f8b', fixed: '#9aa5b1', grid: '#e8ecf1', axis: '#5b6675', switch: '#d9822b', band: ['rgba(31,95,139,0.05)', 'rgba(0,0,0,0)'] };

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
  clear(totalOps = 1, phases = [], autoLabel = 'auto', fixedLabel = null) {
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
    const cssH = canvas.clientHeight || 240;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const W = cssW - PAD.left - PAD.right;
    const H = cssH - PAD.top - PAD.bottom;
    const x = (op) => PAD.left + (op / Math.max(1, this.totalOps)) * W;

    // y range (log10), from the data with a little headroom
    const all = [...this.series.auto, ...this.series.fixed].map((p) => p.ns).filter((v) => v > 0);
    let lo = all.length ? Math.min(...all) : 10;
    let hi = all.length ? Math.max(...all) : 10_000;
    lo = Math.pow(10, Math.floor(Math.log10(lo)));
    hi = Math.pow(10, Math.ceil(Math.log10(hi * 1.01)));
    if (hi <= lo) hi = lo * 10;
    const y = (ns) => PAD.top + H - ((Math.log10(Math.max(ns, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * H;

    // phase bands
    ctx.font = '11px system-ui, sans-serif';
    this.phases.forEach((p, i) => {
      ctx.fillStyle = COLORS.band[i % 2];
      ctx.fillRect(x(p.start), PAD.top, x(p.end + 1) - x(p.start), H);
      ctx.fillStyle = COLORS.axis;
      ctx.textAlign = 'left';
      ctx.fillText(p.name, x(p.start) + 4, PAD.top - 7);
      if (i > 0) {
        ctx.strokeStyle = '#c9d2dc';
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x(p.start) + 0.5, PAD.top);
        ctx.lineTo(x(p.start) + 0.5, PAD.top + H);
        ctx.stroke();
      }
    });

    // grid + y labels (decades)
    ctx.strokeStyle = COLORS.grid;
    ctx.fillStyle = COLORS.axis;
    ctx.textAlign = 'right';
    for (let v = lo; v <= hi * 1.001; v *= 10) {
      const yy = Math.round(y(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(PAD.left, yy);
      ctx.lineTo(PAD.left + W, yy);
      ctx.stroke();
      ctx.fillText(nsLabel(v), PAD.left - 6, yy + 4);
    }
    ctx.save();
    ctx.translate(12, PAD.top + H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText('time per op (batch mean, log)', 0, 0);
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.fillText('operation', PAD.left + W / 2, cssH - 6);
    ctx.textAlign = 'left';
    ctx.fillText('0', PAD.left, cssH - 16);
    ctx.textAlign = 'right';
    ctx.fillText(new Intl.NumberFormat('en-US').format(this.totalOps), PAD.left + W, cssH - 16);

    // empty state: say what to do instead of showing a blank 0..1 axis
    if (!this.series.auto.length && !this.series.fixed.length) {
      ctx.fillStyle = COLORS.axis;
      ctx.textAlign = 'center';
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText('No run yet. Choose a workload and press "Run on 100,000 days".', PAD.left + W / 2, PAD.top + H / 2);
      return;
    }

    // lines (fixed first, Auto on top)
    for (const name of ['fixed', 'auto']) {
      const s = this.series[name];
      if (!s.length) continue;
      ctx.strokeStyle = COLORS[name];
      ctx.lineWidth = name === 'auto' ? 1.8 : 1.4;
      ctx.setLineDash([]);
      ctx.beginPath();
      s.forEach((p, i) => (i ? ctx.lineTo(x(p.op), y(p.ns)) : ctx.moveTo(x(p.op), y(p.ns))));
      ctx.stroke();
    }

    // switch markers
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = COLORS.switch;
    ctx.fillStyle = COLORS.switch;
    ctx.lineWidth = 1.2;
    ctx.textAlign = 'left';
    this.switches.forEach((sw, i) => {
      const xx = Math.round(x(sw.op)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(xx, PAD.top);
      ctx.lineTo(xx, PAD.top + H);
      ctx.stroke();
      ctx.fillText(`${sw.from}→${sw.to}`, xx + 3, PAD.top + 12 + (i % 3) * 12);
    });
    ctx.setLineDash([]);

    // legend
    const items = [['auto', this.labels.auto], ['fixed', this.labels.fixed]].filter(([, l]) => l);
    let lx = PAD.left + W - 8;
    ctx.textAlign = 'right';
    for (const [name, label] of items.reverse()) {
      const w = ctx.measureText(label).width;
      ctx.fillStyle = COLORS.axis;
      ctx.fillText(label, lx, PAD.top - 7);
      ctx.fillStyle = COLORS[name];
      ctx.fillRect(lx - w - 16, PAD.top - 12, 12, 3);
      lx -= w + 30;
    }
  }
}

function nsLabel(ns) {
  if (ns >= 1e6) return `${ns / 1e6} ms`;
  if (ns >= 1e3) return `${ns / 1e3} µs`;
  return `${ns} ns`;
}
