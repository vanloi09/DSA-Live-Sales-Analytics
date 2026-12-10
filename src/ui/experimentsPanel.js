/**
 * "Experiment results" panel: the X2–X6 report figures inside the
 * main GUI, so the demo needs only one page.
 *
 * These figures are NOT live. They were measured beforehand in Node with
 * process.hrtime.bigint() (scripts/run-x*.mjs, `npm run experiments`) and
 * drawn by scripts/make-figures.mjs. The panel says so, and shows for each
 * figure the CSV it was drawn from and when / where that CSV was measured
 * (results/<name>.meta.json), so nobody mistakes them for the live numbers
 * in the evidence cards above.
 *
 * Reads results/figures/manifest.json; if it is missing (experiments not
 * run yet) the panel tells you which command to run instead of failing.
 */
const BASE = 'results/';

async function getJSON(path) {
  try {
    const res = await fetch(path, { cache: 'no-store' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * Figures grouped by experiment, each with the question it answers
 * (as in the project proposal). A figure missing from the manifest is simply skipped;
 * a figure in the manifest but not listed here goes to "Other".
 */
const GROUPS = [
  { id: 'X2', q: 'How does each engine scale?', ext: '', figs: { 'x2-latency': 'Latency per operation', 'x2-touched': 'Elements touched', 'x2-memory': 'Memory per day' } },
  { id: 'X3', q: 'Where do the engines cross over?', ext: '', figs: { 'x3-crossover': 'Update share × range length' } },
  { id: 'X4', q: 'Does Auto beat a fixed engine?', ext: 'Ext. 1', figs: { 'x4-strategies': 'Auto vs fixed vs oracle', 'x4-sweep': 'Effect of phase length' } },
  { id: 'X5', q: 'Is lazy propagation worth it?', ext: 'Ext. 2', figs: { 'x5-rangeadd': 'Cost of one range add' } },
  { id: 'X6', q: 'Which min/max structure fits which update rate?', ext: 'Ext. 3', figs: { 'x6-minmax': 'Time and memory' } },
];

function fmtDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Build the panel inside `root` (a <section>). */
export async function renderExperimentsPanel(root) {
  const body = root.querySelector('.xbody');
  const manifest = await getJSON(`${BASE}figures/manifest.json`);
  if (!manifest || !manifest.figures?.length) {
    body.innerHTML = `<p class="note">No figures yet. Run <code>npm run experiments</code> (about 17 min) or the single
      scripts <code>npm run x2</code> … <code>npm run x6</code>, then <code>npm run figures</code>, and reload this page.</p>`;
    return;
  }

  // metadata of every source CSV, fetched once
  const names = [...new Set(manifest.figures.flatMap((f) => f.sources))];
  const metas = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await getJSON(`${BASE}${n}.meta.json`)])));

  body.innerHTML = '';
  const layout = document.createElement('div');
  layout.className = 'xlayout';
  const nav = document.createElement('nav');
  nav.className = 'xnav';
  nav.setAttribute('aria-label', 'Experiments');
  const view = document.createElement('div');
  view.className = 'xview';
  layout.append(nav, view);
  body.append(layout);

  const byName = new Map(manifest.figures.map((f) => [f.name, f]));
  const groups = GROUPS.map((g) => ({ ...g, items: Object.entries(g.figs).filter(([n]) => byName.has(n)) })).filter((g) => g.items.length);
  const listed = new Set(GROUPS.flatMap((g) => Object.keys(g.figs)));
  const other = manifest.figures.filter((f) => !listed.has(f.name)).map((f) => [f.name, f.name]);
  if (other.length) groups.push({ id: 'Other', q: '', ext: '', items: other });

  const cache = new Map();
  let shown = null;
  const show = async (fig, btn, group, label) => {
    shown = fig.name;
    for (const b of nav.querySelectorAll('button')) b.setAttribute('aria-selected', String(b === btn));
    const src = fig.sources
      .map((s) => {
        const m = metas[s];
        const where = m ? ` · measured ${fmtDate(m.date)} · Node ${m.node}${m.cpu ? ` · ${m.cpu}` : ''}` : '';
        return `<a href="${BASE}${s}.csv" target="_blank" rel="noopener">results/${s}.csv</a>${where}`;
      })
      .join('<br>');
    // The SVG is inlined (our own generated file), so it scales to the panel
    // and keeps its hover tooltips with exact values.
    if (!cache.has(fig.name)) {
      try {
        const res = await fetch(`${BASE}figures/${fig.name}.svg`, { cache: 'no-store' });
        cache.set(fig.name, res.ok ? await res.text() : null);
      } catch {
        cache.set(fig.name, null);
      }
    }
    if (shown !== fig.name) return; // another figure was clicked while loading
    const svg = cache.get(fig.name);
    view.innerHTML = `
      <h3 class="xq">${group.id}${group.q ? ` · ${group.q}` : ''} <span class="muted">— ${label}</span></h3>
      <div class="xfig">${svg ?? `<p class="note">results/figures/${fig.name}.svg not found — run <code>npm run figures</code>.</p>`}</div>
      <p class="xcap">${fig.caption.replace(/^X\d[^:]*:\s*/, '').replace(/^./, (c) => c.toUpperCase())}</p>
      <p class="xsrc">Source: ${src} · <a href="${BASE}figures/${fig.name}.svg" target="_blank" rel="noopener">open figure</a></p>
      <details class="repro"><summary>How to reproduce</summary>
        <p>Run <code>npm run experiments</code> (about 17 min; or <code>npm run x2</code> … <code>npm run x6</code> one at a time), then
        <code>npm run figures</code> and reload this page. All figures on one page:
        <a href="${BASE}figures/index.html" target="_blank" rel="noopener">results/figures/index.html</a>.</p></details>`;
    const el = view.querySelector('.xfig svg');
    if (el) {
      el.removeAttribute('width');
      el.removeAttribute('height');
    }
  };

  let first = true;
  for (const g of groups) {
    const box = document.createElement('div');
    box.className = 'xgroup';
    box.innerHTML = `<h4>${g.id}${g.ext ? ` <i class="ext">${g.ext}</i>` : ''}</h4>${g.q ? `<p>${g.q}</p>` : ''}`;
    for (const [name, label] of g.items) {
      const fig = byName.get(name);
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => show(fig, b, g, label));
      box.append(b);
      if (first) {
        show(fig, b, g, label);
        first = false;
      }
    }
    nav.append(box);
  }
  document.querySelector('#view-results .xgen').textContent = `Figures drawn ${fmtDate(manifest.generated)}.`;
}
