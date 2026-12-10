/**
 * Report figures from the experiment CSVs. No dependencies: reads
 * results/*.csv and writes plain SVG to results/figures/, plus an
 * index.html gallery and a manifest.json that the GUI's "Experiment results"
 * panel reads. Every number drawn comes from a CSV in results/.
 *
 * Conventions (same in every figure, so a reader learns them once):
 *   - one fixed colour AND marker shape per engine, never by rank;
 *     naive (the reference) is grey and dashed
 *   - log axes wherever the values span decades, with decade gridlines
 *   - a legend on every multi-series figure plus labels at line ends,
 *     so identity never depends on colour alone
 *   - hovering a marker in a browser shows its exact value (<title>)
 *   - each figure leads with its finding as the headline (taken from the
 *     caption) and the measured quantity as a small kicker above it
 *   - series the finding is about keep full colour; the others are drawn
 *     lighter (panel option `focus`), so the eye lands on the evidence first
 *   - palette and type match the GUI (css/style.css)
 *
 * Usage: node scripts/make-figures.mjs   (after the run-x*.mjs scripts)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const OUT = 'results/figures';
mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- data
function readCSV(path) {
  if (!existsSync(path)) return null;
  const lines = readFileSync(path, 'utf8').trim().split('\n');
  const split = (line) => {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out;
  };
  const head = split(lines[0]);
  return lines.slice(1).map((l) => {
    const cells = split(l);
    const o = {};
    head.forEach((h, i) => {
      const v = cells[i];
      o[h] = v === '' || v === undefined ? NaN : Number.isNaN(Number(v)) ? v : Number(v);
    });
    return o;
  });
}

// ---------------------------------------------------------------- style
const INK = '#1f2a2e';
const INK2 = '#6b7476';
const GRID = '#ebe5d8';
const AXIS = '#cfc6b4';
const SURFACE = '#fffdf9';
const ACCENT = '#c4572e';
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif";

// One fixed colour and shape per engine, in the GUI's palette (earthy, not neon).
const STYLE = {
  segtree: { color: '#0e6b66', shape: 'circle', label: 'segment tree' },
  fenwick: { color: '#c4572e', shape: 'square', label: 'Fenwick (two-BIT)' },
  prefix: { color: '#b8860b', shape: 'triangle', label: 'prefix sums' },
  sqrt: { color: '#7b4b94', shape: 'diamond', label: 'sqrt decomposition' },
  fenwickPlain: { color: '#d4849a', shape: 'triangleDown', label: 'Fenwick (plain)' },
  sparse: { color: '#3d6c9e', shape: 'cross', label: 'sparse table' },
  auto: { color: '#1f2a2e', shape: 'ring', label: 'Auto (Ext. 1)' },
  naive: { color: '#9a9286', shape: 'squareOpen', label: 'naive (reference)', dash: '5 4' },
  autoNoRouting: { color: '#1f2a2e', shape: 'circle', label: 'Auto, routing off', dash: '2 3' },
};
const ORDER = ['segtree', 'fenwick', 'prefix', 'sqrt', 'fenwickPlain', 'sparse', 'auto', 'autoNoRouting', 'naive'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const r1 = (x) => Math.round(x * 10) / 10;

function marker(shape, x, y, color, title) {
  const s = 3.8; // about 8 px marks
  const ring = `stroke="${SURFACE}" stroke-width="2" paint-order="stroke"`;
  const t = title ? `<title>${esc(title)}</title>` : '';
  switch (shape) {
    case 'circle':
      return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${s}" fill="${color}" ${ring}>${t}</circle>`;
    case 'ring':
      return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${s - 0.5}" fill="${SURFACE}" stroke="${color}" stroke-width="2.5">${t}</circle>`;
    case 'square':
      return `<rect x="${r1(x - s + 0.5)}" y="${r1(y - s + 0.5)}" width="${2 * s - 1}" height="${2 * s - 1}" rx="1" fill="${color}" ${ring}>${t}</rect>`;
    case 'squareOpen':
      return `<rect x="${r1(x - s + 1)}" y="${r1(y - s + 1)}" width="${2 * s - 2}" height="${2 * s - 2}" fill="${SURFACE}" stroke="${color}" stroke-width="2">${t}</rect>`;
    case 'triangle':
      return `<path d="M${r1(x)},${r1(y - s - 1)}L${r1(x + s + 0.5)},${r1(y + s - 0.5)}L${r1(x - s - 0.5)},${r1(y + s - 0.5)}Z" fill="${color}" ${ring}>${t}</path>`;
    case 'triangleDown':
      return `<path d="M${r1(x)},${r1(y + s + 1)}L${r1(x + s + 0.5)},${r1(y - s + 0.5)}L${r1(x - s - 0.5)},${r1(y - s + 0.5)}Z" fill="${color}" ${ring}>${t}</path>`;
    case 'diamond':
      return `<path d="M${r1(x)},${r1(y - s - 1)}L${r1(x + s + 1)},${r1(y)}L${r1(x)},${r1(y + s + 1)}L${r1(x - s - 1)},${r1(y)}Z" fill="${color}" ${ring}>${t}</path>`;
    case 'cross':
      return `<g>${t}<path d="M${r1(x - s)},${r1(y - s)}L${r1(x + s)},${r1(y + s)}M${r1(x - s)},${r1(y + s)}L${r1(x + s)},${r1(y - s)}" stroke="${SURFACE}" stroke-width="5.5" stroke-linecap="round"/><path d="M${r1(x - s)},${r1(y - s)}L${r1(x + s)},${r1(y + s)}M${r1(x - s)},${r1(y + s)}L${r1(x + s)},${r1(y - s)}" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/></g>`;
    default:
      return '';
  }
}

// ---------------------------------------------------------------- number formats
const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
export const fmt = {
  ns(v) {
    if (v >= 1e6) return `${trim(v / 1e6)} ms`;
    if (v >= 1e3) return `${trim(v / 1e3)} µs`;
    return `${trim(v)} ns`;
  },
  ms(v) {
    if (v >= 1000) return `${trim(v / 1000)} s`;
    if (v < 1) return `${trim(v * 1000)} µs`;
    return `${trim(v)} ms`;
  },
  count(v) {
    if (v >= 1e6) return `${trim(v / 1e6)}M`;
    if (v >= 1e3) return `${trim(v / 1e3)}k`;
    return trim(v);
  },
  pow10(v) {
    const e = Math.round(Math.log10(v));
    return e <= 3 ? String(10 ** e) : `10${String(e).split('').map((c) => SUP[c]).join('')}`;
  },
  bytes(v) {
    return `${trim(v)} B`;
  },
  mb(v) {
    return `${trim(v)} MB`;
  },
};
function trim(v) {
  if (v === 0) return '0';
  const a = Math.abs(v);
  const s = a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toPrecision(2);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

// ---------------------------------------------------------------- scales
function logScale(lo, hi, a, b) {
  const L0 = Math.log10(lo);
  const L1 = Math.log10(hi);
  const f = (v) => a + ((Math.log10(v) - L0) / (L1 - L0)) * (b - a);
  f.ticks = () => {
    const out = [];
    for (let e = Math.ceil(L0 - 1e-9); e <= Math.floor(L1 + 1e-9); e++) out.push(10 ** e);
    return out;
  };
  return f;
}
function linScale(lo, hi, a, b) {
  const f = (v) => a + ((v - lo) / (hi - lo)) * (b - a);
  f.ticks = (count = 5) => {
    const step0 = (hi - lo) / count;
    const p = 10 ** Math.floor(Math.log10(step0));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= step0);
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v / step) * step);
    return out;
  };
  return f;
}
function catScale(cats, a, b) {
  const step = (b - a) / cats.length;
  const f = (v) => a + step * (cats.indexOf(v) + 0.5);
  f.ticks = () => cats;
  return f;
}
/** Decade-aligned [lo, hi] around the finite positive values. */
function logDomain(vals, padLo = 1, padHi = 1) {
  const v = vals.filter((x) => Number.isFinite(x) && x > 0);
  return [10 ** Math.floor(Math.log10(Math.min(...v)) - (padLo ? 0 : 0)), 10 ** Math.ceil(Math.log10(Math.max(...v)))];
}

// ---------------------------------------------------------------- figure frame
class Figure {
  /**
   * @param {object} t
   * @param {string} t.kicker    what is measured (small, above)
   * @param {string} t.title     the finding, in words taken from the caption
   * @param {string} [t.subtitle] setup: n, ops, repetitions
   */
  constructor(width, height, { kicker, title, subtitle }) {
    this.w = width;
    this.h = height + 22;
    this.parts = [];
    this.kicker = kicker;
    this.title = title;
    this.subtitle = subtitle;
  }
  add(s) {
    this.parts.push(s);
  }
  legend(ids, y = 92, x0 = 24) {
    let x = x0;
    let row = y;
    for (const id of ids) {
      const st = STYLE[id];
      const wText = st.label.length * 6.6 + 44;
      if (x + wText > this.w - 16) {
        x = x0;
        row += 20;
      }
      this.add(`<line x1="${x}" y1="${row}" x2="${x + 22}" y2="${row}" stroke="${st.color}" stroke-width="2" stroke-linecap="round" ${st.dash ? `stroke-dasharray="${st.dash}"` : ''}/>`);
      this.add(marker(st.shape, x + 11, row, st.color));
      this.add(`<text x="${x + 28}" y="${row + 4}" font-size="11.5" fill="${INK2}">${esc(st.label)}</text>`);
      x += wText;
    }
    return row;
  }
  note(text, y) {
    this.add(`<text x="24" y="${y}" font-size="11" fill="${INK2}">${esc(text)}</text>`);
  }
  toString() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" width="${this.w}" height="${this.h}" font-family="${FONT}">
<rect width="100%" height="100%" fill="${SURFACE}"/>
<rect x="24" y="18" width="3" height="12" fill="${ACCENT}"/>
<text x="33" y="28" font-size="10.5" font-weight="700" letter-spacing="0.8" fill="${INK2}">${esc(this.kicker.toUpperCase())}</text>
<text x="24" y="54" font-size="20" font-weight="600" font-family="${SERIF}" fill="${INK}">${esc(this.title)}</text>
${this.subtitle ? `<text x="24" y="74" font-size="12" fill="${INK2}">${esc(this.subtitle)}</text>` : ''}
${this.parts.join('\n')}
</svg>\n`;
  }
}

/**
 * One plot panel.
 * opts: { x, y, w, h, title, xs (scale), ys (scale), xTicks, yTicks,
 *         xFmt, yFmt, xLabel, yLabel, series: [{ id, pts: [[xv, yv, tip]] }],
 *         endLabels (bool), yTickCount }
 */
function panel(fig, o) {
  const { x, y, w, h } = o;
  const X = o.xs(x, x + w);
  const Y = o.ys(y + h, y);
  const g = [];
  if (o.title) g.push(`<text x="${x}" y="${y - 14}" font-size="13.5" font-weight="600" font-family="${SERIF}" fill="${INK}">${esc(o.title)}</text>`);
  const dim = (id) => o.focus && !o.focus.includes(id);
  // grid + y ticks
  for (const t of Y.ticks(o.yTickCount)) {
    const yy = r1(Y(t));
    g.push(`<line x1="${x}" y1="${yy}" x2="${x + w}" y2="${yy}" stroke="${GRID}" stroke-width="1" stroke-dasharray="2 4"/>`);
    g.push(`<text x="${x - 6}" y="${yy + 4}" font-size="11" fill="${INK2}" text-anchor="end">${esc(o.yFmt(t))}</text>`);
  }
  // x ticks
  for (const t of X.ticks()) {
    const xx = r1(X(t));
    g.push(`<line x1="${xx}" y1="${y + h}" x2="${xx}" y2="${y + h + 4}" stroke="${AXIS}"/>`);
    g.push(`<text x="${xx}" y="${y + h + 17}" font-size="11" fill="${INK2}" text-anchor="middle">${esc(o.xFmt(t))}</text>`);
  }
  g.push(`<line x1="${x}" y1="${y + h}" x2="${x + w}" y2="${y + h}" stroke="${AXIS}"/>`);
  if (o.xLabel) g.push(`<text x="${x + w / 2}" y="${y + h + 36}" font-size="12" fill="${INK2}" text-anchor="middle">${esc(o.xLabel)}</text>`);
  if (o.yLabel) g.push(`<text transform="translate(${x - (o.yLabelGap ?? 52)},${y + h / 2}) rotate(-90)" font-size="12" fill="${INK2}" text-anchor="middle">${esc(o.yLabel)}</text>`);

  // lines first, then markers on top
  const ends = [];
  const sorted = [...o.series].sort((a, b) => ORDER.indexOf(b.id) - ORDER.indexOf(a.id)); // naive at the back
  for (const s of sorted) {
    const st = STYLE[s.id];
    const pts = s.pts.filter((p) => Number.isFinite(p[1]) && p[1] > 0 || (!o.ys.isLog && Number.isFinite(p[1])));
    if (!pts.length) continue;
    // break the line where a point is missing
    let d = '';
    let pen = false;
    for (const p of s.pts) {
      const ok = Number.isFinite(p[1]) && (p[1] > 0 || !o.ys.isLog);
      if (!ok) { pen = false; continue; }
      d += `${pen ? 'L' : 'M'}${r1(X(p[0]))},${r1(Y(p[1]))}`;
      pen = true;
    }
    g.push(`<path d="${d}" fill="none" stroke="${st.color}" stroke-width="${dim(s.id) ? 1.4 : 2.4}" stroke-linejoin="round" stroke-linecap="round" ${dim(s.id) ? 'opacity="0.3"' : ''} ${st.dash ? `stroke-dasharray="${st.dash}"` : ''}/>`);
    const last = pts[pts.length - 1];
    ends.push({ id: s.id, x: X(last[0]), y: Y(last[1]) });
  }
  // dimmed series first, so the focused ones sit on top
  for (const s of [...sorted].sort((a, b) => Number(!dim(a.id)) - Number(!dim(b.id)))) {
    const st = STYLE[s.id];
    const m = [];
    for (const p of s.pts) {
      if (!(Number.isFinite(p[1]) && (p[1] > 0 || !o.ys.isLog))) continue;
      m.push(marker(st.shape, X(p[0]), Y(p[1]), st.color, `${st.label}: ${p[2] ?? `${o.xFmt(p[0])} → ${o.yFmt(p[1])}`}`));
    }
    g.push(dim(s.id) ? `<g opacity="0.35">${m.join('')}</g>` : m.join(''));
  }
  // end labels, nudged apart (min 13 px)
  if (o.endLabels) {
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
    const over = ends.length ? ends[ends.length - 1].y - (y + h + 6) : 0;
    if (over > 0) for (const e of ends) e.y -= over;
    for (const e of ends) {
      g.push(`<text x="${r1(x + w + 8)}" y="${r1(e.y + 4)}" font-size="11" font-weight="${dim(e.id) ? 400 : 600}" fill="${dim(e.id) ? INK2 : STYLE[e.id].color}" ${dim(e.id) ? 'opacity="0.7"' : ''}>${esc(STYLE[e.id].label)}</text>`);
    }
  }
  fig.add(g.join('\n'));
}
const LOG = (lo, hi) => Object.assign((a, b) => logScale(lo, hi, a, b), { isLog: true });
const LIN = (lo, hi) => Object.assign((a, b) => linScale(lo, hi, a, b), { isLog: false });
const CAT = (cats) => Object.assign((a, b) => catScale(cats, a, b), { isLog: false });

const written = [];
const SOURCES = {
  'x2-latency': ['x2'], 'x2-touched': ['x2'], 'x2-memory': ['x2-build'], 'x3-crossover': ['x3'],
  'x4-strategies': ['x4'], 'x4-sweep': ['x4-sweep'], 'x5-rangeadd': ['x5'], 'x6-minmax': ['x6'],
};
function save(name, fig, caption) {
  writeFileSync(`${OUT}/${name}.svg`, fig.toString());
  written.push({ name, caption, sources: SOURCES[name] ?? [] });
  console.log(`wrote ${OUT}/${name}.svg`);
}
const present = (ids, rows) => ORDER.filter((id) => ids.includes(id) && rows.some((r) => r.engine === id));

// ================================================================ X2
const x2 = readCSV('results/x2.csv');
const x2b = readCSV('results/x2-build.csv');
if (x2 && x2b) {
  const sizes = [...new Set(x2.map((r) => r.n))].sort((a, b) => a - b);
  const engines = present([...new Set(x2.map((r) => r.engine))], x2);
  const get = (e, op, key) => sizes.map((n) => {
    const r = x2.find((q) => q.engine === e && q.op === op && q.n === n);
    return [n, r ? r[key] : NaN, r ? `n = ${fmt.count(n)}: ${fmt.ns(r[key])} (${r.ops} ops)` : ''];
  });
  const xs = LOG(sizes[0], sizes[sizes.length - 1]);

  // latency, two panels sharing one y range
  {
    const vals = x2.filter((r) => r.op === 'query' || r.op === 'pointSet').map((r) => r.median_ns);
    const [lo, hi] = logDomain(vals);
    const fig = new Figure(980, 520, {
      kicker: 'X2 · Median latency per operation as the series grows',
      title: 'Prefix sums and the sparse table pay O(n) for every correction',
      subtitle: 'Node, process.hrtime per op (includes ~timer overhead); 90% range sums with mixed lengths, 10% point corrections',
    });
    const ly = fig.legend(engines);
    const top = ly + 52;
    for (const [i, op, t] of [[0, 'query', 'Range-sum query'], [1, 'pointSet', 'Point correction']]) {
      panel(fig, {
        x: 90 + i * 460, y: top, w: 300, h: 330, title: t,
        xs, ys: LOG(lo, hi), xFmt: fmt.count, yFmt: fmt.ns, xLabel: 'days stored (n, log scale)',
        yLabel: i === 0 ? 'median time per op (log scale)' : '', yLabelGap: 60,
        focus: i === 0 ? ['naive', 'prefix'] : ['prefix', 'sparse'],
        series: engines.map((e) => ({ id: e, pts: get(e, op, 'median_ns') })), endLabels: true,
      });
    }
    save('x2-latency', fig, 'X2: median per-op latency of range-sum queries and point corrections for n = 1k … 1M. Prefix sums and the sparse table pay O(n) per correction; naive pays O(k) per query; Fenwick, segment tree and sqrt stay nearly flat.');
  }
  // touched, hardware independent
  {
    const vals = x2.filter((r) => r.op === 'query' || r.op === 'pointSet').map((r) => r.touched_mean);
    const [lo, hi] = logDomain(vals);
    const fig = new Figure(980, 520, {
      kicker: 'X2 · Elements touched per operation (hardware-independent work)',
      title: 'The slope of each line is its complexity class',
      subtitle: 'Counted inside the engines with timing off; same stream as the latency figure',
    });
    const ly = fig.legend(engines);
    const top = ly + 52;
    for (const [i, op, t] of [[0, 'query', 'Range-sum query'], [1, 'pointSet', 'Point correction']]) {
      panel(fig, {
        x: 90 + i * 460, y: top, w: 300, h: 330, title: t,
        xs, ys: LOG(Math.max(lo, 1), hi), xFmt: fmt.count, yFmt: fmt.pow10, xLabel: 'days stored (n, log scale)',
        yLabel: i === 0 ? 'mean elements touched (log scale)' : '', yLabelGap: 50,
        series: engines.map((e) => ({ id: e, pts: get(e, op, 'touched_mean').map(([n, v]) => [n, v, `n = ${fmt.count(n)}: ${trim(v)} touched`]) })),
        endLabels: true,
      });
    }
    save('x2-touched', fig, 'X2: mean elements touched per operation. The slopes read off the complexity directly: flat = O(1), gentle = O(log n) or O(√n), slope 1 = O(n) or O(k).');
  }
  // memory per slot
  {
    const fig = new Figure(760, 500, {
      kicker: 'X2 · Structure size per stored day',
      title: 'Only the sparse table and segment tree go past 16 B per day',
      subtitle: 'Exact typed-array byteLength divided by n (decimal bytes). Prefix and two-BIT Fenwick overlap at 16 B; naive and plain Fenwick at 8 B',
    });
    const ly = fig.legend(engines);
    const top = ly + 48;
    const vals = x2b.map((r) => r.bytes_per_slot);
    const hi = Math.ceil(Math.max(...vals) / 20) * 20;
    panel(fig, {
      x: 80, y: top, w: 470, h: 320, xs, ys: LIN(0, hi), yTickCount: 6, xFmt: fmt.count, yFmt: fmt.bytes,
      xLabel: 'days stored (n, log scale)', yLabel: 'bytes per day', yLabelGap: 52,
      focus: ['sparse', 'segtree'],
      series: engines.map((e) => ({
        id: e,
        pts: sizes.map((n) => {
          const r = x2b.find((q) => q.engine === e && q.n === n);
          return [n, r ? r.bytes_per_slot : NaN, r ? `n = ${fmt.count(n)}: ${(r.bytes / 1e6).toFixed(2)} MB (${trim(r.bytes_per_slot)} B/day)` : ''];
        }),
      })),
      endLabels: true,
    });
    save('x2-memory', fig, 'X2: memory per stored day. The segment tree uses 2 × nextPow2(n) nodes × 36 B, so its per-day cost moves with how close n is to a power of two (9.44 MB at 100k, 75.5 MB at 1M); the sparse table grows with log n.');
  }
}

// ================================================================ X3
const x3 = readCSV('results/x3.csv');
if (x3) {
  const shares = [...new Set(x3.map((r) => r.update_pct))].sort((a, b) => a - b);
  const ranges = ['short', 'medium', 'long'].filter((r) => x3.some((q) => q.range === r));
  const engines = present([...new Set(x3.map((r) => r.engine))], x3);
  const [lo, hi] = logDomain(x3.map((r) => r.total_ms));
  const meta = JSON.parse(readFileSync('results/x3.meta.json', 'utf8'));
  const fig = new Figure(1180, 540, {
    kicker: 'X3 · Total time for 100,000 operations',
    title: 'Prefix sums win only when updates are rare; Fenwick is close to the best everywhere',
    subtitle: `n = ${meta.params.n.toLocaleString('en-US')} days; queries = range sums, updates = point corrections; median of ${meta.params.reps} runs` +
      (() => {
        const ex = x3.filter((r) => r.extrapolated === 1);
        return ex.length ? `; extrapolated from a partial run: ${ex.map((r) => `${STYLE[r.engine].label} ${r.update_pct}% ${r.range}`).join(', ')}` : '';
      })(),
  });
  const ly = fig.legend(engines);
  const top = ly + 52;
  const desc = { short: 'Short ranges (1–32 days)', medium: 'Medium ranges (≈ √n days)', long: 'Long ranges (n/10 … n days)' };
  ranges.forEach((range, i) => {
    panel(fig, {
      x: 90 + i * 360, y: top, w: 250, h: 340, title: desc[range],
      xs: CAT(shares), ys: LOG(lo, hi), xFmt: (v) => `${v}%`, yFmt: fmt.ms,
      xLabel: 'share of operations that are updates', yLabel: i === 0 ? 'total time (log scale)' : '', yLabelGap: 56,
      series: engines.map((e) => ({
        id: e,
        pts: shares.map((s) => {
          const r = x3.find((q) => q.engine === e && q.range === range && q.update_pct === s);
          return [s, r ? r.total_ms : NaN, r ? `${s}% updates: ${fmt.ms(r.total_ms)}${r.extrapolated ? ' (extrapolated)' : ''}${r.engine === 'auto' ? `, ended on ${r.final_engine}` : ''}` : ''];
        }),
      })),
      endLabels: i === ranges.length - 1,
    });
  });
  save('x3-crossover', fig, 'X3: total time per 100,000 operations across update share and range length. Prefix sums win only when updates are rare; naive wins only for short ranges or near-pure updates; the Fenwick trees are within a few ms of the best everywhere. Auto ends on a sensible engine in every cell but carries its start-up cost (it begins on the segment tree).');
}

// ================================================================ X4
const x4 = readCSV('results/x4.csv');
if (x4) {
  const workloads = [...new Set(x4.map((r) => r.workload))];
  const wTitle = { phases4: 'phases4: read-heavy → update-heavy → range-add burst → min/max', dashboard: 'dashboard: sums + short min/max → corrections → sums → long min/max' };
  const fig = new Figure(900, 110 + workloads.length * 250, {
    kicker: 'X4 · Auto vs fixed engines vs the offline oracle (4 phases × 25,000 ops)',
    title: 'A wrong fixed engine costs 60–120× the oracle, and two cannot run the stream at all',
    subtitle: 'Total time, median of 5 runs, rebuilds included; log scale. Prefix and Fenwick alone cannot answer min/max phases.',
  });
  workloads.forEach((w, wi) => {
    const rows = x4.filter((r) => r.workload === w && Number.isFinite(r.total_ms));
    const cannot = x4.filter((r) => r.workload === w && !Number.isFinite(r.total_ms)).map((r) => r.strategy.replace('fixed ', ''));
    const y0 = 118 + wi * 250;
    const x0 = 200;
    const wPlot = 560;
    const [lo, hi] = logDomain(rows.map((r) => r.total_ms));
    const X = logScale(lo, hi, x0, x0 + wPlot);
    const parts = [];
    parts.push(`<text x="24" y="${y0}" font-size="13.5" font-weight="600" font-family="${SERIF}" fill="${INK}">${esc(wTitle[w] ?? w)}</text>`);
    const rowH = 26;
    const top = y0 + 18;
    const plotH = rows.length * rowH;
    for (const t of X.ticks()) {
      parts.push(`<line x1="${r1(X(t))}" y1="${top}" x2="${r1(X(t))}" y2="${top + plotH}" stroke="${GRID}" stroke-dasharray="2 4"/>`);
      parts.push(`<text x="${r1(X(t))}" y="${top + plotH + 15}" font-size="11" fill="${INK2}" text-anchor="middle">${fmt.ms(t)}</text>`);
    }
    const oracle = rows.find((r) => r.strategy === 'oracle');
    rows.forEach((r, i) => {
      const yy = top + i * rowH + rowH / 2;
      const id = r.strategy === 'oracle' ? null : r.strategy.startsWith('auto') ? 'auto' : r.strategy.replace('fixed ', '');
      const label = r.strategy === 'oracle' ? 'offline oracle' : r.strategy === 'auto' ? 'Auto' : r.strategy === 'auto (no routing)' ? 'Auto, routing off' : STYLE[id]?.label ?? r.strategy;
      parts.push(`<text x="${x0 - 10}" y="${yy + 4}" font-size="12" fill="${INK}" text-anchor="end">${esc(label)}</text>`);
      const isAuto = r.strategy.startsWith('auto') || r.strategy === 'oracle';
      parts.push(`<line x1="${x0}" y1="${yy}" x2="${r1(X(r.total_ms))}" y2="${yy}" stroke="${isAuto ? (id ? STYLE[id].color : INK) : GRID}" stroke-width="${isAuto ? 2 : 3}" stroke-linecap="round" ${isAuto ? 'opacity="0.55"' : ''}/>`);
      const tip = `${label}: ${fmt.ms(r.total_ms)}${r.strategy !== 'oracle' ? `, regret ${fmt.ms(r.regret_ms)} (+${trim(r.regret_pct)}%)` : ` — plan ${r.plan}`}`;
      if (id) parts.push(marker(r.strategy === 'auto (no routing)' ? 'ring' : STYLE[id].shape, X(r.total_ms), yy, STYLE[id].color, tip));
      else parts.push(`<path d="M${r1(X(r.total_ms))},${yy - 6}L${r1(X(r.total_ms) + 6)},${yy}L${r1(X(r.total_ms))},${yy + 6}L${r1(X(r.total_ms) - 6)},${yy}Z" fill="${INK}"><title>${esc(tip)}</title></path>`);
      const extra = r.strategy === 'oracle' ? ` — ${r.plan}` : oracle ? ` (${(r.total_ms / oracle.total_ms).toFixed(2)}× oracle${Number.isFinite(r.switches) && r.switches ? `, ${r.switches} switches` : ''})` : '';
      parts.push(`<text x="${r1(X(r.total_ms) + 12)}" y="${yy + 4}" font-size="11" fill="${INK2}">${esc(fmt.ms(r.total_ms) + extra)}</text>`);
    });
    if (cannot.length) parts.push(`<text x="${x0}" y="${top + plotH + 34}" font-size="11" fill="${INK2}">Cannot answer every phase: ${esc(cannot.map((c) => STYLE[c]?.label ?? c).join(', '))}</text>`);
    fig.add(parts.join('\n'));
  });
  save('x4-strategies', fig, 'X4: total time of each strategy on the two phased workloads (25,000 ops per phase). Regret = Auto − oracle. A wrong fixed choice (naive) costs 60–120× the oracle and two of the four core engines cannot run the stream at all. At this phase length one O(n) rebuild (3–7 ms) is a large share of a phase, so Auto vs fixed segtree is close and can flip between runs (dashboard especially); the phase-length sweep (x4-sweep) shows Auto pulling ahead as phases get longer.');
}

// ================================================================ X4 sweep
const x4s = readCSV('results/x4-sweep.csv');
if (x4s) {
  const pers = [...new Set(x4s.map((r) => r.ops_per_phase))].sort((a, b) => a - b);
  const workloads = [...new Set(x4s.map((r) => r.workload))];
  const map = { auto: 'auto', 'auto (no routing)': 'autoNoRouting', 'fixed segtree': 'segtree' };
  const ratio = (w, strat, per) => {
    const r = x4s.find((q) => q.workload === w && q.strategy === strat && q.ops_per_phase === per);
    const o = x4s.find((q) => q.workload === w && q.strategy === 'oracle' && q.ops_per_phase === per);
    return r && o ? [r.total_ms / o.total_ms, r, o] : [NaN];
  };
  const vals = [];
  for (const w of workloads) for (const st of Object.keys(map)) for (const per of pers) vals.push(ratio(w, st, per)[0]);
  const hi = Math.max(3, Math.ceil(Math.max(...vals.filter(Number.isFinite)) * 2) / 2);
  const fig = new Figure(1000, 540, {
    kicker: 'X4 sweep · Does switching pay as phases get longer?',
    title: 'As phases grow, rebuilds are amortised and Auto approaches the oracle',
    subtitle: 'Total time ÷ offline-oracle time (1 = as good as knowing every phase in advance); n = 100,000, 4 phases, rebuilds included',
  });
  const ly = fig.legend(['auto', 'autoNoRouting', 'segtree']);
  const top = ly + 52;
  workloads.forEach((w, i) => {
    const xs = LOG(pers[0], pers[pers.length - 1]);
    const x0 = 90 + i * 460;
    // oracle reference line at 1
    const Y = linScale(0, hi, top + 340, top);
    fig.add(`<line x1="${x0}" y1="${r1(Y(1))}" x2="${x0 + 300}" y2="${r1(Y(1))}" stroke="${INK}" stroke-width="1" stroke-dasharray="1 3"/><text x="${x0 + 4}" y="${r1(Y(1)) + 14}" font-size="11" fill="${INK2}">offline oracle = 1</text>`);
    panel(fig, {
      x: x0, y: top, w: 300, h: 340, title: w === 'phases4' ? 'phases4 workload' : 'dashboard workload',
      xs, ys: LIN(0, hi), yTickCount: 5, xFmt: fmt.count, yFmt: (v) => `${trim(v)}×`,
      xLabel: 'operations per phase (log scale)', yLabel: i === 0 ? 'time relative to the oracle' : '', yLabelGap: 46,
      focus: ['auto', 'segtree'],
      series: Object.entries(map).map(([st, id]) => ({
        id,
        pts: pers.map((per) => {
          const [v, r, o] = ratio(w, st, per);
          return [per, v, r ? `${fmt.count(per)} ops/phase: ${fmt.ms(r.total_ms)} vs oracle ${fmt.ms(o.total_ms)} (${trim(v)}×${r.switches ? `, ${r.switches} switches` : ''})` : ''];
        }),
      })),
      endLabels: true,
    });
  });
  save('x4-sweep', fig, 'X4 phase-length sweep: each strategy\'s total time divided by the offline oracle\'s. A rebuild costs a fixed 3–7 ms, so with short phases switching barely pays; as phases grow, the rebuilds are amortised and Auto approaches the oracle while fixed segtree does not.');
}

// ================================================================ X5
const x5 = readCSV('results/x5.csv');
if (x5) {
  const ks = [...new Set(x5.map((r) => r.k))].sort((a, b) => a - b);
  const engines = present([...new Set(x5.map((r) => r.engine))], x5);
  const n = x5[0].n;
  const fig = new Figure(980, 540, {
    kicker: 'X5 · Cost of one range add of width k',
    title: 'Lazy segment tree and two-BIT Fenwick stay flat for every width',
    subtitle: `n = ${n.toLocaleString('en-US')} days; 2,000 random range adds per width; all engines' final values equal naive's at every width`,
  });
  const ly = fig.legend(engines);
  const top = ly + 52;
  const xs = LOG(ks[0], ks[ks.length - 1]);
  for (const [i, key, t, yf, yl] of [
    [0, 'median_ns', 'Time per range add', fmt.ns, 'median time (log scale)'],
    [1, 'touched_mean', 'Elements touched per range add', fmt.pow10, 'mean elements touched (log scale)'],
  ]) {
    const [lo, hi] = logDomain(x5.map((r) => r[key]));
    panel(fig, {
      x: 90 + i * 460, y: top, w: 300, h: 340, title: t, xs, ys: LOG(Math.max(lo, 1), hi), xFmt: fmt.pow10, yFmt: yf,
      xLabel: 'range width k (days, log scale)', yLabel: yl, yLabelGap: i === 0 ? 60 : 50,
      focus: ['segtree', 'fenwick', 'naive'],
      series: engines.map((e) => ({
        id: e,
        pts: ks.map((k) => {
          const r = x5.find((q) => q.engine === e && q.k === k);
          return [k, r ? r[key] : NaN, r ? `k = ${k.toLocaleString('en-US')}: ${key === 'median_ns' ? fmt.ns(r[key]) : `${trim(r[key])} touched`}` : ''];
        }),
      })),
      endLabels: true,
    });
  }
  save('x5-rangeadd', fig, 'X5: one range add of width k. The lazy segment tree and the two-BIT Fenwick stay flat (O(log n)) for every k; the naive loop grows with k and crosses them around k ≈ 10³; prefix sums and the sparse table pay O(n) even for k = 1. At k = n the segment tree only tags the root.');
}

// ================================================================ X6
const x6 = readCSV('results/x6.csv');
if (x6) {
  const shares = [...new Set(x6.map((r) => r.update_pct))].sort((a, b) => a - b);
  const engines = present([...new Set(x6.map((r) => r.engine))], x6);
  const meta = JSON.parse(readFileSync('results/x6.meta.json', 'utf8'));
  const fig = new Figure(1000, 540, {
    kicker: 'X6 · Which min/max structure fits which update rate?',
    title: 'The sparse table wins only when nothing changes',
    subtitle: `n = ${meta.params.n.toLocaleString('en-US')} days, ${meta.params.ops.toLocaleString('en-US')} ops (min/max queries over mixed ranges + point corrections); median of ${meta.params.reps} runs`,
  });
  const ly = fig.legend(engines);
  const top = ly + 52;
  const [lo, hi] = logDomain(x6.map((r) => r.total_ms));
  panel(fig, {
    x: 90, y: top, w: 420, h: 340, title: 'Total time', xs: CAT(shares), ys: LOG(lo, hi), xFmt: (v) => `${v}%`, yFmt: fmt.ms,
    xLabel: 'share of operations that are point corrections', yLabel: 'total time (log scale)', yLabelGap: 56,
    focus: ['sparse', 'segtree', 'sqrt'],
    series: engines.map((e) => ({
      id: e,
      pts: shares.map((s) => {
        const r = x6.find((q) => q.engine === e && q.update_pct === s);
        return [s, r ? r.total_ms : NaN, r ? `${s}% updates: ${fmt.ms(r.total_ms)} (query mean ${fmt.ns(r.query_mean_ns)}${Number.isFinite(r.update_mean_ns) ? `, update mean ${fmt.ns(r.update_mean_ns)}` : ''})` : ''];
      }),
    })),
    endLabels: true,
  });
  // memory bars (linear, from zero)
  const mem = engines.map((e) => ({ e, mb: x6.find((r) => r.engine === e).bytes / 1e6 }));
  const bx = 700;
  const bw = 230;
  const maxMb = Math.ceil(Math.max(...mem.map((m) => m.mb)) / 5) * 5;
  const X = linScale(0, maxMb, bx, bx + bw);
  const parts = [`<text x="${bx - 90}" y="${top - 14}" font-size="13.5" font-weight="600" font-family="${SERIF}" fill="${INK}">Structure size</text>`];
  for (const t of X.ticks(3)) {
    parts.push(`<line x1="${r1(X(t))}" y1="${top}" x2="${r1(X(t))}" y2="${top + mem.length * 40}" stroke="${GRID}"/>`);
    parts.push(`<text x="${r1(X(t))}" y="${top + mem.length * 40 + 15}" font-size="11" fill="${INK2}" text-anchor="middle">${fmt.mb(t)}</text>`);
  }
  mem.forEach((m, i) => {
    const yy = top + i * 40 + 10;
    const wBar = Math.max(1, X(m.mb) - bx);
    parts.push(`<text x="${bx - 8}" y="${yy + 14}" font-size="12" fill="${INK}" text-anchor="end">${esc(STYLE[m.e].label)}</text>`);
    parts.push(`<path d="M${bx},${yy}h${r1(Math.max(0, wBar - 4))}a4,4 0 0 1 4,4v12a4,4 0 0 1 -4,4h-${r1(Math.max(0, wBar - 4))}Z" fill="${STYLE[m.e].color}"><title>${esc(`${STYLE[m.e].label}: ${m.mb.toFixed(2)} MB`)}</title></path>`);
    parts.push(`<text x="${r1(bx + wBar + 6)}" y="${yy + 14}" font-size="11" fill="${INK}">${m.mb.toFixed(2)} MB</text>`);
  });
  fig.add(parts.join('\n'));
  save('x6-minmax', fig, 'X6: the sparse table answers min/max in O(1) and wins only when nothing changes; one correction costs it O(n), so from 1% updates on it is the slowest indexed structure and also the largest. The segment tree and sqrt decomposition are close at n = 100k; naive pays O(k) per query.');
}

// ================================================================ gallery
const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Live Sales Analytics · report figures</title>
<style>body{font-family:${FONT};max-width:1200px;margin:24px auto;padding:0 16px;color:${INK}}figure{margin:0 0 40px}img{max-width:100%;border:1px solid #eee}figcaption{font-size:14px;color:${INK2};margin-top:6px;max-width:900px}</style></head>
<body><h1>Live Sales Analytics: report figures</h1>
<p>Generated by <code>node scripts/make-figures.mjs</code> from the CSV files in <code>results/</code>. Hover a marker for its exact value.</p>
${written.map((f) => `<figure><object type="image/svg+xml" data="${f.name}.svg" aria-label="${esc(f.name)}"></object><figcaption><b>${esc(f.name)}.svg</b> — ${esc(f.caption)}</figcaption></figure>`).join('\n')}
</body></html>\n`;
writeFileSync(`${OUT}/index.html`, html);
// manifest for the GUI "Experiment results" panel (src/ui/experimentsPanel.js)
writeFileSync(`${OUT}/manifest.json`, JSON.stringify({ generated: new Date().toISOString(), figures: written }, null, 2) + '\n');
writeFileSync(`${OUT}/captions.md`, `# Figure captions (for the report)\n\n${written.map((f) => `- **${f.name}.svg** — ${f.caption}`).join('\n')}\n`);
console.log(`wrote ${OUT}/index.html and ${OUT}/captions.md (${written.length} figures)`);
