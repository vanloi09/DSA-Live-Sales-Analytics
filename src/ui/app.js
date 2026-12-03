/**
 * GUI wiring (W4, Dec 4): state, controls, chart, table, evidence cards and
 * the catalog demo buttons.
 *
 *   engine     the engine under test (any registry id, including "auto")
 *   reference  a separate NaiveEngine holding the same data; it is only
 *              used for the ✓ check, outside every timed region
 *
 * Rules (proposal review): chart, table and total card always read the
 * engine; nothing is hard-coded; the reference check shows ✓, ✗ or
 * "skipped", never a false ✓.
 */
import { ENGINES, createEngine } from '../engines/registry.js';
import { NaiveEngine } from '../engines/NaiveEngine.js';
import { generateSales, slotLabel, CATALOG_EXAMPLE } from '../data/salesGenerator.js';
import { COUNTER, resetCounter, setCounting } from '../core/counter.js';
import { $, readInt, readRange, writeRange, setDayLimits, showMessage } from './controls.js';
import { TimelineChart } from './timelineChart.js';
import { renderRangeTable } from './rangeTable.js';
import { renderEvidence, formatLatency } from './evidenceCards.js';

const fmt = new Intl.NumberFormat('en-US');

const ENGINE_NAMES = {
  naive: 'naive — scan (reference)',
  prefix: 'prefix — prefix sums',
  fenwickPlain: 'fenwickPlain — one BIT',
  fenwick: 'fenwick — two BITs (range add)',
  segtree: 'segtree — lazy, sum/min/max',
  sparse: 'sparse — sparse table',
  sqrt: 'sqrt — √n blocks',
  auto: 'auto — adaptive selector (Ext. 1)',
};

/** Above this size a long-range naive check would freeze the page. */
const CHECK_MAX_N = 100_000;
const CHECK_MAX_K = 10_000;

const state = { engine: null, reference: null, sel: [0, 0], log: [], firstLoad: true };

// ---------- setup ----------
for (const id of Object.keys(ENGINES)) $('engine').append(new Option(ENGINE_NAMES[id] ?? id, id));
$('engine').value = 'segtree';

const chart = new TimelineChart($('chart'), {
  label: (i) => slotLabel(i),
  onSelect: (l, r) => {
    writeRange(l, r);
    runQuery();
  },
  onHover: (text) => ($('hover').textContent = text || ' '),
});

function engineLabel() {
  const s = state.engine.stats();
  return s.active ? `auto → ${s.active}` : state.engine.id;
}

// ---------- load ----------
function load(kind = $('dataset').value) {
  try {
    const n = kind === 'catalog' ? CATALOG_EXAMPLE.length : Number(kind);
    showMessage(`Loading ${fmt.format(n)} days…`);
    const values = kind === 'catalog' ? CATALOG_EXAMPLE : generateSales(n, readInt('seed', 'Seed'));
    setCounting(true);
    const id = $('engine').value;
    // Auto reports its switches into the update log (full selector log: Dec 7, W5)
    const options = id === 'auto' ? { onSwitch: (e) => logSwitch(e) } : undefined;
    state.engine = createEngine(id, options).build(values);
    state.reference = new NaiveEngine().build(values);
    state.log = [];
    renderLog();
    setDayLimits(state.engine.len);
    refreshChart();

    // keep the current selection when it still fits, else a sensible default
    let [l, r] = state.firstLoad ? [null, null] : safeRange();
    state.firstLoad = false;
    if (l === null) {
      [l, r] = n <= 5 ? [1, 3] : [Math.max(0, n - 30), n - 1];
      writeRange(l, r);
    }
    showMessage(`Loaded ${fmt.format(n)} days into "${engineLabel()}".`);
    runQuery();
  } catch (err) {
    showMessage(err.message, 'error');
  }
}

function safeRange() {
  try {
    return readRange(state.engine.len);
  } catch {
    return [null, null];
  }
}

function refreshChart() {
  chart.setData(state.engine.toArray()); // O(n), outside every timed region
  $('chartInfo').textContent =
    state.engine.len > 1000 ? `(${fmt.format(state.engine.len)} days, per-pixel min/max)` : `(${fmt.format(state.engine.len)} days)`;
}

// ---------- query ----------
function runQuery() {
  try {
    const { engine, reference } = state;
    const [l, r] = readRange(engine.len);
    const wantMinMax = $('wantMinMax').checked;

    // 1. the real call, with the work counter on
    setCounting(true);
    resetCounter();
    const res = engine.query(l, r, wantMinMax);
    const touched = COUNTER.touched;

    // 2. latency: repeat the same (read-only) query on the engine that
    //    answered, counter off, until the batch lasts >= 2 ms.
    //    For Auto we time its active engine so the batch does not flood
    //    the selector's workload window.
    const timed = engine.active ?? engine;
    setCounting(false);
    let reps = 1;
    let ms = 0;
    for (;;) {
      const t0 = performance.now();
      for (let k = 0; k < reps; k++) timed.query(l, r, wantMinMax);
      ms = performance.now() - t0;
      if (ms >= 2 || reps >= 4096) break;
      reps *= 2;
    }
    setCounting(true);

    // 3. reference check (not timed)
    const check = referenceCheck(reference, res, l, r);

    state.sel = [l, r];
    chart.setSelection(l, r);
    renderEvidence($, {
      res,
      check,
      msPerOp: ms / reps,
      reps,
      touched,
      bytes: engine.bytes(),
      engine: engineLabel(),
      label: slotLabel,
    });
    renderRangeTable($('rangeTable').querySelector('tbody'), {
      l,
      r,
      get: (i) => engine.pointGet(i),
      label: slotLabel,
      argmax: Number.isNaN(res.min) ? -1 : res.argmax,
      onEdit: (i, v) => pointSet(i, v),
    });
    return res;
  } catch (err) {
    showMessage(err.message, 'error');
    return null;
  }
}

function referenceCheck(reference, res, l, r) {
  const k = r - l + 1;
  if (reference.len > CHECK_MAX_N && k > CHECK_MAX_K) return { status: 'skipped' };
  setCounting(false);
  const want = reference.query(l, r);
  setCounting(true);
  let why = null;
  if (want.sum !== res.sum) why = 'sum differs';
  else if (want.count !== res.count) why = 'count differs';
  else if (!Number.isNaN(res.min) && (want.min !== res.min || want.max !== res.max || want.argmax !== res.argmax)) {
    why = 'min/max differs';
  }
  return { status: why ? 'bad' : 'ok', sum: want.sum, why };
}

// ---------- updates ----------
/**
 * Run one update on the engine (timed, counted) and then on the reference.
 * @param {string} text   log text
 * @param {(e) => void} fn
 */
function update(text, fn) {
  try {
    const { engine, reference } = state;
    setCounting(true);
    resetCounter();
    const t0 = performance.now();
    fn(engine);
    const ms = performance.now() - t0;
    const touched = COUNTER.touched;
    setCounting(false);
    fn(reference);
    setCounting(true);

    state.log.unshift({ text, engine: engineLabel(), touched, ms });
    if (state.log.length > 30) state.log.pop();
    renderLog();
    setDayLimits(engine.len);
    refreshChart();
    showMessage(`${text}: ${engineLabel()} touched ${fmt.format(touched)} elements.`);
    return true;
  } catch (err) {
    showMessage(err.message, 'error');
    return false;
  }
}

function pointSet(i, v) {
  const ok = update(`Set day ${i + 1} = ${fmt.format(v)}`, (e) => e.pointSet(i, v));
  if (ok) runQuery();
  else runQuery(); // re-render the table so a rejected cell shows the old value
  return ok;
}

/** One update cannot be repeated, and browsers round performance.now() to ~0.1 ms. */
function opTime(ms) {
  return ms <= 0.1 ? '<span class="muted">below browser timer resolution (0.1 ms)</span>' : `${formatLatency(ms)} <span class="muted">(single op)</span>`;
}

function logSwitch(e) {
  state.log.unshift({ html: `⇄ <b>Auto switched ${e.from} → ${e.to}</b> after op ${fmt.format(e.op)} · rebuild ${formatLatency(e.measuredRebuildMs)} · <span class="muted">${e.reason}</span>` });
  if (state.log.length > 30) state.log.pop();
  renderLog();
}

function renderLog() {
  const ol = $('updateLog');
  ol.innerHTML = '';
  if (!state.log.length) {
    ol.innerHTML = '<li class="muted">No updates yet. Edit a value, append a day or run a range add.</li>';
    return;
  }
  for (const x of state.log) {
    const li = document.createElement('li');
    if (x.html) {
      li.innerHTML = x.html;
      ol.append(li);
      continue;
    }
    li.innerHTML = `${x.text} · <code>${x.engine}</code> · touched ${fmt.format(x.touched)} · ${opTime(x.ms)}`;
    ol.append(li);
  }
}

// ---------- catalog demo (steps 1-3) ----------
function expectText(res, want) {
  if (!res) return '';
  return res.sum === want ? `engine returned ${res.sum} ✓ (catalog expects ${want})` : `engine returned ${res.sum}, catalog expects ${want} ✗`;
}

$('demo1').addEventListener('click', () => {
  $('dataset').value = 'catalog';
  writeRange(1, 3);
  load('catalog');
  const res = runQuery();
  showMessage(`Step 1 — sum of days 2–4 = 2 + 7 + 3: ${expectText(res, 12)}`);
});

$('demo2').addEventListener('click', () => {
  if (state.engine.len !== 5) $('demo1').click();
  $('editDay').value = 3;
  $('editValue').value = 10;
  writeRange(1, 3);
  if (!update('Set day 3 = 10', (e) => e.pointSet(2, 10))) return;
  const res = runQuery();
  showMessage(`Step 2 — day 3 corrected 7 → 10, same range: ${expectText(res, 15)}`);
});

$('demo3').addEventListener('click', () => {
  if (state.engine.len !== 5) $('demo1').click();
  writeRange(1, 3);
  const before = state.engine.query(1, 3).sum;
  if (!update('Range add +2 on days 2–4', (e) => e.rangeAdd(1, 3, 2))) return;
  const res = runQuery();
  showMessage(`Step 3 (Extension 2) — +2 on 3 days adds 6: ${expectText(res, before + 6)}`);
});

// ---------- buttons ----------
$('load').addEventListener('click', () => load());
$('engine').addEventListener('change', () => load());
$('query').addEventListener('click', runQuery);
$('edit').addEventListener('click', () => {
  try {
    pointSet(readInt('editDay', 'Day') - 1, readInt('editValue', 'New value'));
  } catch (err) {
    showMessage(err.message, 'error');
  }
});
$('append').addEventListener('click', () => {
  try {
    const v = readInt('appendValue', 'Append value');
    if (update(`Append day ${state.engine.len + 1} = ${fmt.format(v)}`, (e) => e.append(v))) runQuery();
  } catch (err) {
    showMessage(err.message, 'error');
  }
});
$('rangeAdd').addEventListener('click', () => {
  try {
    const a = readInt('addFrom', 'Add from day');
    const b = readInt('addTo', 'Add to day');
    const d = readInt('addDelta', 'Delta');
    if (update(`Range add ${d >= 0 ? '+' : ''}${fmt.format(d)} on days ${a}–${b}`, (e) => e.rangeAdd(a - 1, b - 1, d))) runQuery();
  } catch (err) {
    showMessage(err.message, 'error');
  }
});
for (const id of ['from', 'to']) {
  $(id).addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runQuery();
  });
}

load();
