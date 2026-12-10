/**
 * GUI wiring: state, controls, chart, table, evidence cards, the guided
 * demo buttons (steps 1-3 on the worked example), the tree view and text
 * update trace (COUNTER.trace on the one real call), and demo step 4
 * (workload runner, live cost chart, selector log).
 *
 *   engine     the engine under test (any registry id, including "auto")
 *   reference  a separate NaiveEngine holding the same data; it is only
 *              used for the ✓ check, outside every timed region
 *
 * Rules: chart, table and total card always read the engine; nothing is hard-coded; the reference check shows ✓, ✗ or
 * "skipped", never a false ✓.
 */
import { ENGINES, createEngine } from '../engines/registry.js';
import { NaiveEngine } from '../engines/NaiveEngine.js';
import { generateSales, slotLabel, CATALOG_EXAMPLE } from '../data/salesGenerator.js';
import { COUNTER, resetCounter, setCounting, startTrace, stopTrace } from '../core/counter.js';
import { AutoEngine } from '../selector/AutoEngine.js';
import { CostModel } from '../selector/CostModel.js';
import { generatePhased, X4_WORKLOADS, DEMO_STEP4 } from '../data/workloads.js';
import { percentile } from '../bench/stats.js';
import { renderTreeView, traceText } from './treeView.js';
import { CostChart } from './costChart.js';
import { renderSelectorLog } from './selectorLog.js';
import { runWorkload, CHECK_K } from './workloadRunner.js';
import { $, readInt, readRange, writeRange, setDayLimits, showMessage } from './controls.js';
import { TimelineChart } from './timelineChart.js';
import { renderRangeTable } from './rangeTable.js';
import { renderEvidence, formatLatency } from './evidenceCards.js';
import { renderExperimentsPanel } from './experimentsPanel.js';
import { initViews, showView } from './views.js';

const fmt = new Intl.NumberFormat('en-US');

const ENGINE_NAMES = {
  naive: 'Naive scan (reference)',
  prefix: 'Prefix sums',
  fenwickPlain: 'Fenwick tree, one BIT',
  fenwick: 'Fenwick tree, two BITs',
  segtree: 'Segment tree (lazy, min/max)',
  sparse: 'Sparse table',
  sqrt: 'Square-root blocks (√n)',
  auto: 'Auto: adaptive selector (Ext. 1)',
};

/** Above this size a long-range naive check would freeze the page. */
const CHECK_MAX_N = 100_000;
const CHECK_MAX_K = 10_000;

const state = { engine: null, reference: null, sel: [0, 0], log: [], firstLoad: true, phases: [], running: false, stop: false };

/** Run fn with Auto's clock running; idle time between clicks is not op time. */
function live(fn) {
  state.engine.resume?.();
  try {
    return fn();
  } finally {
    state.engine.pause?.();
  }
}

/** The engine that actually did the work (Auto delegates to its active engine). */
const worker = () => state.engine.active ?? state.engine;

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
  if (!s.active) return state.engine.id;
  return `auto → ${s.active}${state.engine.lastRouted ? ' (short-range scan)' : ''}`;
}

// ---------- load ----------
function load(kind = $('dataset').value) {
  try {
    const n = kind === 'catalog' ? CATALOG_EXAMPLE.length : Number(kind);
    showMessage(`Loading ${fmt.format(n)} days…`);
    const values = kind === 'catalog' ? CATALOG_EXAMPLE : generateSales(n, readInt('seed', 'Seed'));
    setCounting(true);
    const id = $('engine').value;
    // Auto reports its switches into the update log (full table: selector view)
    const options = id === 'auto' ? { onSwitch: (e) => logSwitch(e) } : undefined;
    state.engine = createEngine(id, options).build(values);
    state.engine.pause?.();
    state.reference = new NaiveEngine().build(values);
    state.log = [];
    state.phases = [];
    renderLog();
    refreshSelectorLog();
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
  const len = state.engine.len;
  $('chartInfo').textContent = len > 1000
    ? `${fmt.format(len)} days · each pixel column shows the lowest and highest day it covers · synthetic dates`
    : `${fmt.format(len)} days`;
}

// ---------- query ----------
function runQuery({ sumOnly = false } = {}) {
  try {
    const { engine, reference } = state;
    const [l, r] = readRange(engine.len);
    const wantMinMax = !sumOnly && $('wantMinMax').checked;
    if (sumOnly) $('wantMinMax').checked = false;

    // 1. the real call, with the work counter on
    setCounting(true);
    resetCounter();
    startTrace();
    const res = live(() => engine.query(l, r, wantMinMax));
    const trace = stopTrace();
    const touched = COUNTER.touched;

    // 2. latency: repeat the same (read-only) query on the engine that
    //    answered, counter off, until the batch lasts >= 2 ms.
    //    For Auto we time its active engine so the batch does not flood
    //    the selector's workload window.
    //    If Auto answered with a short-range scan, time the scan.
    const timed = engine.active ?? engine;
    const routed = !!engine.lastRouted;
    setCounting(false);
    let reps = 1;
    let ms = 0;
    for (;;) {
      const t0 = performance.now();
      if (routed) for (let k = 0; k < reps; k++) timed.scan(l, r);
      else for (let k = 0; k < reps; k++) timed.query(l, r, wantMinMax);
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
    renderTreeView($('treeView'), worker(), trace, `query days ${l + 1}–${r + 1}`);
    refreshSelectorLog();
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
    startTrace();
    engine.resume?.();
    const t0 = performance.now();
    fn(engine);
    const ms = performance.now() - t0;
    engine.pause?.();
    const trace = stopTrace();
    const touched = COUNTER.touched;
    setCounting(false);
    fn(reference);
    setCounting(true);

    const who = worker().id;
    state.log.unshift({ text, engine: engineLabel(), touched, ms, trace: traceText(who, trace) });
    renderTreeView($('treeView'), worker(), trace, text);
    if (state.log.length > 30) state.log.pop();
    renderLog();
    setDayLimits(engine.len);
    refreshChart();
    showMessage(`${text}: ${engineLabel()} touched ${fmt.format(touched)} ${touched === 1 ? 'element' : 'elements'}.`);
    return true;
  } catch (err) {
    showMessage(err.message, 'error');
    return false;
  }
}

function pointSet(i, v) {
  if (v < 0) { showMessage('Daily revenue cannot be negative', 'error'); runQuery(); return false; }
  const ok = update(`Set day ${i + 1} = ${fmt.format(v)}`, (e) => e.pointSet(i, v));
  if (ok) runQuery();
  else runQuery(); // re-render the table so a rejected cell shows the old value
  return ok;
}

/** One update cannot be repeated, and browsers round performance.now() to ~0.1 ms. */
function opTime(ms) {
  return ms <= 0.15 ? '<span class="muted">below browser timer resolution (0.1 ms)</span>' : `${formatLatency(ms)} <span class="muted">(single op)</span>`;
}

function refreshSelectorLog() {
  const box = $('selectorLog');
  if (!(state.engine instanceof AutoEngine)) {
    box.innerHTML = '<p class="note">No switches yet. Press <b>Run on 100,000 days</b> above (or demo step 4), or choose the <b>auto</b> engine in Explore.</p>';
    return;
  }
  renderSelectorLog(box, state.engine.log, { phases: state.phases, stats: state.engine.stats() });
}

function logSwitch(e) {
  state.log.unshift({ cls: 'switch', html: `⇄ <b>Auto switched ${e.from} → ${e.to}</b> after op ${fmt.format(e.op)} · rebuild ${formatLatency(e.measuredRebuildMs)} · <span class="muted">${e.reason}</span>` });
  if (state.log.length > 30) state.log.pop();
  renderLog();
  if (!state.running) refreshSelectorLog();
}

function renderLog() {
  const ol = $('updateLog');
  ol.innerHTML = '';
  if (!state.log.length) {
    ol.innerHTML = '<li class="empty">No updates yet. Edit a value, append a day or run a range add.</li>';
    return;
  }
  for (const x of state.log) {
    const li = document.createElement('li');
    if (x.html) {
      li.className = x.cls ?? '';
      li.innerHTML = x.html;
      ol.append(li);
      continue;
    }
    li.innerHTML = `${x.text} · <code>${x.engine}</code> · touched ${fmt.format(x.touched)} · ${opTime(x.ms)}` +
      (x.trace ? `<span class="trace">trace: ${x.trace}</span>` : '');
    ol.append(li);
  }
}

// ---------- guided demo, steps 1-3 on the worked example ----------
function expectText(res, want) {
  if (!res) return '';
  return res.sum === want ? `engine returned ${res.sum}, expected ${want} ✓` : `engine returned ${res.sum}, expected ${want} ✗`;
}

$('demo1').addEventListener('click', () => {
  $('dataset').value = 'catalog';
  writeRange(1, 3);
  load('catalog');
  const res = runQuery();
  showMessage(`Step 1: sum of days 2–4 = 2 + 7 + 3: ${expectText(res, 12)}`);
});

$('demo2').addEventListener('click', () => {
  if (state.engine.len !== 5) $('demo1').click();
  $('editDay').value = 3;
  $('editValue').value = 10;
  writeRange(1, 3);
  if (!update('Set day 3 = 10', (e) => e.pointSet(2, 10))) return;
  const res = runQuery();
  showMessage(`Step 2: day 3 corrected from 7 to 10, same range: ${expectText(res, 15)}`);
});

$('demo3').addEventListener('click', () => {
  if (state.engine.len !== 5) $('demo1').click();
  writeRange(1, 3);
  const before = live(() => state.engine.query(1, 3)).sum;
  if (!update('Range add +2 on days 2–4', (e) => e.rangeAdd(1, 3, 2))) return;
  const res = runQuery();
  showMessage(`Step 3: +2 on 3 days adds 6 to the sum: ${expectText(res, before + 6)}`);
});

// ---------- demo step 4: adaptive selector on 100,000 days ----------
const costChart = new CostChart($('costChart'));
const STEP4_N = 100_000;
const fmtNs = (ns) => (ns >= 1e6 ? `${(ns / 1e6).toFixed(2)} ms` : ns >= 1e3 ? `${(ns / 1e3).toFixed(2)} µs` : `${ns.toFixed(0)} ns`);

async function runStep4(kind = $('wl').value) {
  if (state.running) return;
  try {
    const seed = readInt('seed', 'Seed');
    const batch = readInt('wlBatch', 'Batch');
    if (batch < 50) throw new RangeError('Batch must be at least 50 operations');
    const fixedId = $('wlCompare').value === 'none' ? null : $('wlCompare').value;
    const phases = kind === 'demo4' ? DEMO_STEP4(50_000) : X4_WORKLOADS[kind](25_000);
    const { ops, boundaries } = generatePhased({ n: STEP4_N, seed: seed + 1, phases });
    if (fixedId && !ENGINES[fixedId].caps.minmax && ops.some((o) => o.op === 'minmax')) {
      throw new Error(`fixed ${fixedId} cannot answer the min/max queries in this workload; compare with segtree or naive`);
    }

    state.running = true;
    state.stop = false;
    for (const id of ['runWl', 'demo1', 'demo2', 'demo3', 'demo4', 'load', 'engine']) $(id).disabled = true;
    $('stopWl').disabled = false;
    $('dataset').value = String(STEP4_N);
    $('engine').value = 'auto';
    showMessage(`Step 4: generating ${fmt.format(STEP4_N)} days and ${fmt.format(ops.length)} operations…`);
    await new Promise((r) => setTimeout(r, 30)); // let the message paint

    const values = generateSales(STEP4_N, seed);
    let model = CostModel.defaults();
    if ($('wlCalibrate').checked) {
      if (!state.browserModel) {
        showMessage('Calibrating the cost model in this browser (once, about 1–3 s)…');
        await new Promise((r) => setTimeout(r, 30));
        state.browserModel = CostModel.calibrate({ n: STEP4_N, batch: 1024 });
      }
      model = state.browserModel;
    }
    const auto = new AutoEngine({ model, routing: $('wlRouting').checked, onSwitch: (e) => logSwitch(e) }).build(values, STEP4_N);
    auto.pause();
    const fixed = fixedId ? createEngine(fixedId).build(values, STEP4_N) : null;
    const reference = new NaiveEngine().build(values, STEP4_N);
    state.engine = auto;
    state.reference = reference;
    state.phases = boundaries;
    state.log = [];
    renderLog();
    setDayLimits(STEP4_N);
    refreshChart();
    costChart.clear(ops.length, boundaries, 'Auto', fixedId ? `fixed ${fixedId}` : null);
    showMessage(`Step 4: replaying ${boundaries.map((b) => b.name).join(' → ')} on auto${fixedId ? ` and fixed ${fixedId}` : ''}…`);

    const summary = (r, done) => {
      const p95a = percentile(r.autoBatchNs, 95);
      const p95f = fixed ? percentile(r.fixedBatchNs, 95) : NaN;
      const ratio = fixed ? r.fixedMs / r.autoMs : NaN;
      const st = auto.stats();
      $('wlSummary').innerHTML =
        `${done ? '<b>Done.</b>' : 'Running…'} ${fmt.format(r.ops)} / ${fmt.format(ops.length)} ops · ` +
        `<b>Auto</b>${model.calibrated ? ' (calibrated here)' : ' (default constants)'}: ${r.autoMs.toFixed(1)} ms total, p95 of batch means ${fmtNs(p95a)}/op, ${st.switches} switch${st.switches === 1 ? '' : 'es'}, ${fmt.format(st.routed)} short-range scans, now on <b>${st.active}</b>` +
        (fixed ? ` · <b>fixed ${fixedId}</b>: ${r.fixedMs.toFixed(1)} ms, p95 ${fmtNs(p95f)}/op · Auto is <b>${ratio >= 1 ? `${ratio.toFixed(2)}× faster` : `${(1 / ratio).toFixed(2)}× slower`}</b>` : '') +
        ` · answers checked against naive: ${fmt.format(r.checked)} ${r.mismatches ? `<span class="bad">✗ ${r.mismatches} mismatches (${r.firstMismatch})</span>` : '<span class="ok">✓ 0 mismatches</span>'}` +
        `, ${fmt.format(r.skipped)} long ranges (k > ${fmt.format(CHECK_K)}) not checked live (X1 covers them in Node)` +
        `<br><span class="muted">Browser timing: batch means of ${batch} ops, because performance.now() is rounded to about 0.1 ms. Totals include Auto's rebuilds. ` +
        `Per-operation percentiles come from the Node benchmark (X4).</span>`;
    };

    const res = await runWorkload({
      auto, fixed, reference, ops, batch,
      onBatch: ({ op, autoNs, fixedNs }) => {
        costChart.push('auto', op, autoNs);
        if (fixed) costChart.push('fixed', op, fixedNs);
      },
      onProgress: (r) => {
        costChart.setSwitches(auto.log.map((e) => ({ op: e.op, from: e.from, to: e.to })));
        costChart.draw();
        summary(r, false);
      },
      cancelled: () => state.stop,
    });
    auto.flushLog();
    costChart.setSwitches(auto.log.map((e) => ({ op: e.op, from: e.from, to: e.to })));
    costChart.draw();
    summary(res, true);
    state.running = false;
    refreshSelectorLog();
    refreshChart();
    writeRange(STEP4_N - 30, STEP4_N - 1);
    const switches = auto.log.length;
    runQuery({ sumOnly: true }); // a min/max request here would force a switch nobody asked for
    showMessage(`Step 4 ${state.stop ? 'stopped' : 'done'}: Auto made ${switches} switch${switches === 1 ? '' : 'es'} (see the selector log); the GUI now continues on this Auto engine. ` +
      `Tick "Also min/max" and query to see the capability rule.`);
  } catch (err) {
    showMessage(err.message, 'error');
  } finally {
    state.running = false;
    for (const id of ['runWl', 'demo1', 'demo2', 'demo3', 'demo4', 'load', 'engine']) $(id).disabled = false;
    $('stopWl').disabled = true;
  }
}

$('runWl').addEventListener('click', () => runStep4());
$('stopWl').addEventListener('click', () => (state.stop = true));
$('demo4').addEventListener('click', () => {
  $('wl').value = 'demo4';
  $('wlCompare').value = 'segtree';
  showView('selector');
  runStep4('demo4');
});

// ---------- buttons ----------
$('load').addEventListener('click', () => load());
$('engine').addEventListener('change', () => load());
$('query').addEventListener('click', () => runQuery());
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
    if (v < 0) throw new RangeError('Daily revenue cannot be negative');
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
    if (d < 0) {
      const low = state.reference.query(a - 1, b - 1, true).min;
      if (low + d < 0) throw new RangeError(`This would make a day negative (lowest day in range: ${low})`);
    }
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

initViews();
load();
renderExperimentsPanel($('experiments')); // static X2–X6 figures, independent of the live engine
