/**
 * Tree view (W5, Dec 7) and the text update trace (any n).
 *
 * Tree view — only when capacity <= 16, so every node fits on screen:
 *   segtree  the recursive tree over slots [0, capacity - 1]. Each box shows
 *            the days it covers, its stored sum, and a "+d lazy" badge when a
 *            tag is waiting to be pushed down. Nodes visited by the LAST
 *            operation are highlighted (from COUNTER.trace), so the demo can
 *            show "query visits O(log n) nodes" and "range add stops at fully
 *            covered nodes and leaves a lazy tag".
 *            Children under a pending tag still show their OLD stored sums:
 *            that staleness is exactly what lazy propagation means.
 *   fenwick  the two BITs B1, B2 (two-BIT range-add Fenwick). Cell p is drawn
 *            as a bar over the days it covers, [p - lowbit(p) + 1, p], where
 *            lowbit(p) = p & (-p); bars of the same length share a row. Cells
 *            walked by the last operation are highlighted per tree.
 *   others   a short note (no tree to draw).
 *
 * Text trace — for every n (catalog "update trace"): the visited segment-tree
 * node ids, or the Fenwick walks "B1@3: 3 4 8 16".
 *
 * The view only READS engine arrays (S, LZ, B1, B2); it never changes them.
 */
const SVG = 'http://www.w3.org/2000/svg';
const fmt = new Intl.NumberFormat('en-US');
export const TREE_MAX = 16;

function el(name, attrs = {}, text) {
  const e = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Short number for small boxes: 1234567 -> 1.23M. */
function short(v) {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(1)}k`;
  return fmt.format(v);
}

/**
 * @param {HTMLElement} box     container (its content is replaced)
 * @param {object} engine       the engine that ran the operation (Auto: auto.active)
 * @param {Array} trace         COUNTER.trace of the last operation
 * @param {string} what         e.g. "query days 2–4"
 */
export function renderTreeView(box, engine, trace, what) {
  box.innerHTML = '';
  const note = (html) => {
    const p = document.createElement('p');
    p.className = 'note';
    p.innerHTML = html;
    box.append(p);
  };
  if (!engine) return;
  if (engine.capacity > TREE_MAX) {
    note(`Tree view is drawn for up to ${TREE_MAX} days (this engine holds ${fmt.format(engine.len)}). The <b>text trace</b> in the update log covers any size.`);
    return;
  }
  if (engine.id === 'segtree') return drawSegTree(box, engine, new Set(trace.filter((x) => typeof x === 'number')), what, note);
  if (engine.id === 'fenwick') return drawFenwick(box, engine, trace, what, note);
  note(`<code>${engine.id}</code> has no tree to draw. Pick <b>segtree</b> or <b>fenwick</b> (or Auto while it uses one) to see visited nodes.`);
}

// ---------- segment tree ----------
function drawSegTree(box, e, visited, what, note) {
  const cap = e.capacity;
  const nodes = [];
  let depthMax = 0;
  (function walk(x, lo, hi, d) {
    nodes.push({ x, lo, hi, d });
    depthMax = Math.max(depthMax, d);
    if (lo === hi) return;
    const mid = (lo + hi) >> 1;
    walk(2 * x, lo, mid, d + 1);
    walk(2 * x + 1, mid + 1, hi, d + 1);
  })(1, 0, cap - 1, 0);

  const colW = 58;
  const rowH = 58;
  const W = Math.max(360, cap * colW);
  const H = (depthMax + 1) * rowH + 8;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'tree' });
  const cx = (n) => (((n.lo + n.hi + 1) / 2) / cap) * W;
  const cy = (n) => n.d * rowH + 26;

  for (const n of nodes) {
    if (n.lo === n.hi) continue;
    for (const c of nodes.filter((m) => m.x === 2 * n.x || m.x === 2 * n.x + 1)) {
      svg.append(el('line', { x1: cx(n), y1: cy(n) + 14, x2: cx(c), y2: cy(c) - 14, class: 'edge' }));
    }
  }
  let count = 0;
  for (const n of nodes) {
    const active = n.lo < e.len;
    const hit = visited.has(n.x);
    if (hit) count++;
    const w = Math.min(((n.hi - n.lo + 1) / cap) * W - 6, 150);
    const g = el('g', { class: `node${hit ? ' hit' : ''}${active ? '' : ' empty'}` });
    g.append(el('rect', { x: cx(n) - w / 2, y: cy(n) - 16, width: w, height: 32, rx: 4 }));
    const days = n.lo === n.hi ? `day ${n.lo + 1}` : `${n.lo + 1}–${Math.min(n.hi, e.len - 1) + 1}`;
    g.append(el('text', { x: cx(n), y: cy(n) - 3, class: 'range' }, active ? days : 'empty'));
    g.append(el('text', { x: cx(n), y: cy(n) + 11, class: 'val' }, active ? short(e.S[n.x]) : '–'));
    if (e.LZ[n.x] !== 0 && n.lo !== n.hi) { // a leaf has no children to push to
      const d = e.LZ[n.x];
      g.append(el('text', { x: cx(n) + w / 2 - 2, y: cy(n) - 19, class: 'lazy' }, `${d > 0 ? '+' : ''}${short(d)} lazy`));
    }
    const mm = active ? `\nsum ${fmt.format(e.S[n.x])}, min ${fmt.format(e.MN[n.x])}, max ${fmt.format(e.MX[n.x])}` +
      (e.AM[n.x] >= 0 ? ` (day ${e.AM[n.x] + 1})` : '') + (e.LZ[n.x] && n.lo !== n.hi ? `\npending lazy tag ${e.LZ[n.x]} for its children` : '') : '\ninactive slot (identity)';
    g.append(el('title', {}, `node ${n.x} · days ${n.lo + 1}–${n.hi + 1}${mm}`));
    svg.append(g);
  }
  box.append(svg);
  note(`Segment tree, capacity ${cap}: <b>${what}</b> visited <b>${count}</b> of ${nodes.length} nodes (highlighted). ` +
    `Orange "lazy" badges are tags not yet pushed down, so the boxes below them still show their older sums. Hover a box for min/max.`);
}

// ---------- Fenwick (two BITs) ----------
function drawFenwick(box, e, trace, what, note) {
  const cap = e.capacity;
  // split the trace into walks per tree: markers "B1@L" (add), "B1:p" (prefix read)
  const hits = { B1: new Set(), B2: new Set() };
  let tree = 'B1';
  for (const t of trace) {
    if (typeof t === 'string') tree = t.slice(0, 2);
    else hits[tree].add(t);
  }
  const lowbit = (p) => p & -p;
  const levels = Math.floor(Math.log2(cap)) + 1;
  const colW = 46;
  const rowH = 22;
  const W = Math.max(360, cap * colW + 40);
  const blockH = levels * rowH + 30;
  const H = 2 * blockH + 8;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'tree' });
  let count = 0;
  ['B1', 'B2'].forEach((name, b) => {
    const top = b * blockH + 16;
    svg.append(el('text', { x: 2, y: top - 4, class: 'label' },
      name === 'B1' ? 'B1 over d[p] (a[p] = prefix_B1(p))' : 'B2 over d[p]·(p−1)'));
    const T = e[name];
    for (let p = 1; p <= cap; p++) {
      const lb = lowbit(p);
      const row = Math.log2(lb);
      const x1 = 40 + (p - lb) * colW + 2;
      const w = lb * colW - 4;
      const y = top + (levels - 1 - row) * rowH;
      const hit = hits[name].has(p);
      if (hit) count++;
      const g = el('g', { class: `node${hit ? ' hit' : ''}${p > e.len + 1 ? ' empty' : ''}` });
      g.append(el('rect', { x: x1, y, width: w, height: rowH - 4, rx: 3 }));
      g.append(el('text', { x: x1 + w / 2, y: y + rowH - 9, class: 'val' }, `${p}: ${short(T[p])}`));
      g.append(el('title', {}, `${name}[${p}] covers positions ${p - lb + 1}..${p} (lowbit ${lb} = ${p} & −${p})\nvalue ${fmt.format(T[p])}`));
      svg.append(g);
    }
  });
  box.append(svg);
  note(`Two-BIT Fenwick, capacity ${cap}: <b>${what}</b> touched <b>${count}</b> cells (highlighted). ` +
    `Cell p covers positions p − lowbit(p) + 1 … p. An update climbs p += p & (−p); a prefix read descends p −= p & (−p).`);
}

// ---------- text trace (any n) ----------
/**
 * One-line trace of the last operation, e.g.
 *   segtree: "visited 18 nodes: 1 2 4 9 19 …"
 *   fenwick: "B1@3: 3 4 8 16 · B1@6: 6 8 16 · …"
 * @returns {string} HTML-free text, or '' when the engine does not trace.
 */
export function traceText(engineId, trace, maxItems = 24) {
  if (!trace || trace.length === 0) return '';
  if (engineId === 'segtree') {
    const ids = trace.filter((x) => typeof x === 'number');
    const shown = ids.slice(0, maxItems).join(' ');
    return `visited ${ids.length} nodes: ${shown}${ids.length > maxItems ? ' …' : ''}`;
  }
  if (engineId === 'fenwick' || engineId === 'fenwickPlain') {
    const parts = [];
    let cur = null;
    for (const t of trace) {
      if (typeof t === 'string') {
        cur = { name: t, cells: [] };
        parts.push(cur);
      } else {
        if (!cur) {
          cur = { name: 'walk', cells: [] };
          parts.push(cur);
        }
        cur.cells.push(t);
      }
    }
    const cells = parts.reduce((s, p) => s + p.cells.length, 0);
    const text = parts.map((p) => `${p.name}: ${p.cells.join(' ')}`).join(' · ');
    return `${cells} cells — ${text.length > 160 ? `${text.slice(0, 160)} …` : text}`;
  }
  return '';
}
