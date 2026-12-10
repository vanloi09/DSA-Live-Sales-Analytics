/**
 * X4 — Does Auto beat fixed engines? (Extension 1)
 *
 * For each workload (4 phases x `per` ops, n days) this script measures, in
 * Node with process.hrtime.bigint():
 *   - every core engine on every phase, started from the exact data state at
 *     the phase start (Infinity when it cannot answer the phase). Prefix gets
 *     the same short-range scan as Auto for min/max with k <= cutoff, so the
 *     oracle always has at least Auto's options,
 *   - the O(n) rebuild cost between every pair of engines at each phase start,
 *   - the offline ORACLE: best engine per phase by dynamic programming,
 *     including the rebuilds (src/selector/Oracle.js),
 *   - Auto (routing on) and Auto with routing off (ablation) on the whole
 *     stream, rebuilds included because they happen inside its operations,
 *   - every fixed engine on the whole stream (sum of its phase times).
 * Total time = median of `reps` wall-clock runs (no per-op timer inside).
 * p95 = one extra pass timing every operation on its own.
 * Auto's answers are checked against the naive reference, outside timing.
 *
 * Output: a table per workload with REGRET (Auto - oracle), plus
 *   results/x4.csv         one row per (workload, strategy)
 *   results/x4-phases.csv  one row per (workload, phase, engine)
 *   results/x4-switches.csv every Auto switch with predicted vs measured numbers
 *
 * Usage: node scripts/run-x4.mjs [n=100000] [perPhase=25000] [seed=42]
 *          [--reps=5] [--workload=phases4|dashboard|all] [--defaults] [--out=x4]
 *   --defaults uses the fixed DEFAULT_COEFFS instead of calibrating at n.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { AutoEngine } from '../src/selector/AutoEngine.js';
import { CostModel, CORE_ENGINES } from '../src/selector/CostModel.js';
import { offlineOracle, greedyPlan, regret } from '../src/selector/Oracle.js';
import { NaiveEngine } from '../src/engines/NaiveEngine.js';
import { generateSales } from '../src/data/salesGenerator.js';
import { generatePhased, X4_WORKLOADS } from '../src/data/workloads.js';
import { applyOp, compareAgg, supports } from '../src/bench/replay.js';
import { setCounting } from '../src/core/counter.js';
import { nowNs } from '../src/bench/timer.js';
import { median, percentile, toCSV } from '../src/bench/stats.js';

const pos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flag = (name, dflt) => {
  const a = process.argv.find((x) => x.startsWith(`--${name}=`));
  return a ? a.split('=')[1] : dflt;
};
const n = Number(pos[0] ?? 100_000);
const per = Number(pos[1] ?? 25_000);
const seed = Number(pos[2] ?? 42);
const reps = Number(flag('reps', 5)); // median of 5, as in the proposal
const which = flag('workload', 'all');
const useDefaults = process.argv.includes('--defaults');
const outName = flag('out', 'x4'); // file prefix in results/ (run-x4-sweep.mjs uses x4-p<per>)
const START = 'segtree'; // Auto's initial engine; the oracle starts there too
const ENGINE_IDS = Object.keys(CORE_ENGINES);

setCounting(false); // timing runs: no work counters inside timed code

// ---------- helpers ----------
const fmtMs = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');
const fmtNs = (x) => (Number.isFinite(x) ? x.toFixed(0) : 'n/a');
const pad = (s, w) => String(s).padEnd(w);
const lpad = (s, w) => String(s).padStart(w);

/**
 * Fixed engines get the same short-range routing as Auto, so the oracle is
 * never weaker than Auto: on a live-array engine (prefix) a min/max query
 * with k <= cutoff is answered by scan(). Rewritten ops: { op: 'scan' }.
 */
function routeFor(Engine, ops, cutoff) {
  if (!Engine.caps.liveArray || Engine.id === 'naive') return ops;
  return ops.map((o) => (o.op === 'minmax' && o.r - o.l + 1 <= cutoff ? { op: 'scan', l: o.l, r: o.r } : o));
}

function canRun(Engine, ops) {
  const probe = { caps: Engine.caps };
  return ops.every((o) => (o.op === 'scan' ? Engine.caps.liveArray : supports(probe, o)));
}

const run = (e, o) => (o.op === 'scan' ? e.scan(o.l, o.r) : applyOp(e, o));

/** Wall-clock ms of running ops on a fresh engine built from `values`. */
function wallMs(makeEngine, values, ops) {
  const e = makeEngine().build(values, values.length);
  const t0 = nowNs();
  for (let k = 0; k < ops.length; k++) run(e, ops[k]);
  return { ms: (nowNs() - t0) / 1e6, engine: e };
}

/** Per-op ns of one pass (for p95). */
function perOpNs(makeEngine, values, ops, out, offset) {
  const e = makeEngine().build(values, values.length);
  for (let k = 0; k < ops.length; k++) {
    const t0 = nowNs();
    run(e, ops[k]);
    out[offset + k] = nowNs() - t0;
  }
  return e;
}

function medianRun(fn) {
  const ms = [];
  let last = null;
  for (let r = 0; r < reps; r++) {
    last = fn();
    ms.push(last.ms);
  }
  return { ms: median(ms), last };
}

/** Data state at the start of every phase: replay only the updates on naive. */
function phaseStates(values, ops, boundaries) {
  const ref = new NaiveEngine().build(values);
  const states = [];
  let k = 0;
  for (const b of boundaries) {
    states.push(ref.toArray());
    for (; k <= b.end; k++) if (ops[k].op !== 'query' && ops[k].op !== 'minmax') applyOp(ref, ops[k]);
  }
  return states;
}

function rebuildMs(from, to, values) {
  const src = new CORE_ENGINES[from]().build(values, values.length);
  const times = [];
  for (let r = 0; r < Math.max(3, reps); r++) {
    const t0 = nowNs();
    const arr = src.toArray();
    new CORE_ENGINES[to]().build(arr, values.length);
    times.push((nowNs() - t0) / 1e6);
  }
  return median(times);
}

/** Auto's answers vs the naive reference (untimed). Returns the mismatch count. */
function checkAuto(model, routing, values, ops) {
  const auto = new AutoEngine({ model, routing }).build(values, values.length);
  const ref = new NaiveEngine().build(values, values.length);
  let bad = 0;
  for (const o of ops) {
    const got = applyOp(auto, o);
    const want = applyOp(ref, o);
    if (want && compareAgg(got, want, o, auto)) bad++;
  }
  return bad;
}

// ---------- main ----------
const values = generateSales(n, seed);
let model = CostModel.defaults();
let modelNote = 'default constants (DEFAULT_COEFFS)';
if (!useDefaults) {
  const t0 = nowNs();
  model = CostModel.calibrate({ n, batch: 2048 });
  modelNote = `calibrated at n = ${n} in ${((nowNs() - t0) / 1e9).toFixed(1)} s`;
}

const rowsSummary = [];
const rowsPhases = [];
const rowsSwitches = [];
const workloads = which === 'all' ? Object.keys(X4_WORKLOADS) : [which];

for (const wname of workloads) {
  if (!X4_WORKLOADS[wname]) throw new Error(`Unknown workload "${wname}"`);
  const { ops, boundaries } = generatePhased({ n, seed: seed + 1, phases: X4_WORKLOADS[wname](per) });
  const states = phaseStates(values, ops, boundaries);
  const phaseOps = boundaries.map((b) => ops.slice(b.start, b.end + 1));
  console.log(`\n=== X4 workload "${wname}": n = ${n}, ${boundaries.length} phases x ${per} ops, seed ${seed}, reps ${reps}`);
  console.log(`    cost model: ${modelNote}; Auto starts on ${START}, window W = 2000`);

  // 1. every engine on every phase
  const cost = Object.fromEntries(ENGINE_IDS.map((id) => [id, []]));
  const opNs = Object.fromEntries(ENGINE_IDS.map((id) => [id, new Float64Array(ops.length)]));
  for (const id of ENGINE_IDS) {
    const E = CORE_ENGINES[id];
    boundaries.forEach((b, p) => {
      const pops = routeFor(E, phaseOps[p], model.shortCutoff(states[p].length));
      if (!canRun(E, pops)) {
        cost[id][p] = Infinity;
        opNs[id].fill(NaN, b.start, b.end + 1);
      } else {
        cost[id][p] = medianRun(() => wallMs(() => new E(), states[p], pops)).ms;
        perOpNs(() => new E(), states[p], pops, opNs[id], b.start);
      }
      rowsPhases.push({ workload: wname, phase: b.name, engine: id, ms: cost[id][p] });
    });
  }

  // 2. rebuild matrix at every phase start, then the oracle
  const rb = new Map();
  const rebuild = (from, to, p) => {
    const key = `${from}>${to}@${p}`;
    if (!rb.has(key)) rb.set(key, rebuildMs(from, to, states[p]));
    return rb.get(key);
  };
  const oracle = offlineOracle({ engines: ENGINE_IDS, cost, rebuild, start: START });
  const greedy = greedyPlan({ engines: ENGINE_IDS, cost, rebuild, start: START });

  // 3. Auto (routing on / off): whole stream, median wall time, one per-op pass
  const autoRuns = {};
  for (const routing of [true, false]) {
    const make = () => new AutoEngine({ model, routing });
    const { ms, last } = medianRun(() => wallMs(make, values, ops));
    const ns = new Float64Array(ops.length);
    perOpNs(make, values, ops, ns, 0);
    const auto = last.engine;
    auto.flushLog();
    autoRuns[routing ? 'auto' : 'auto (no routing)'] = { ms, p95: percentile(ns, 95), auto, mismatches: checkAuto(model, routing, values, ops) };
  }

  // ---------- print ----------
  const W = 12;
  console.log(`\nPer-phase time (ms, median of ${reps}); * = oracle's pick`);
  console.log(pad('phase', 18) + ENGINE_IDS.map((id) => lpad(id, W)).join(''));
  boundaries.forEach((b, p) => {
    console.log(pad(b.name, 18) + ENGINE_IDS.map((id) => lpad(fmtMs(cost[id][p]) + (oracle.plan[p] === id ? '*' : ' '), W)).join(''));
  });
  const planText = (plan) => [START, ...plan].filter((e, i, a) => i === 0 || e !== a[i - 1]).join(' -> ');
  console.log(`\nOracle (DP over phases, measured rebuilds included): ${planText(oracle.plan)} = ${fmtMs(oracle.totalMs)} ms`);
  console.log(`  rebuilds paid: ${oracle.phases.map((x) => fmtMs(x.rebuildMs)).join(' + ')} ms`);
  console.log(`Greedy per-phase best (for comparison): ${planText(greedy.plan)} = ${fmtMs(greedy.totalMs)} ms`);

  console.log(`\n${pad('strategy', 20)}${lpad('total ms', 11)}${lpad('p95 ns', 9)}${lpad('switches', 10)}${lpad('scans', 8)}${lpad('regret ms', 11)}${lpad('regret', 9)}  check`);
  const row = (name, ms, p95, sw, scans, check) => {
    const rg = Number.isFinite(ms) ? regret(ms, oracle.totalMs) : { ms: NaN, pct: NaN };
    console.log(`${pad(name, 20)}${lpad(fmtMs(ms), 11)}${lpad(fmtNs(p95), 9)}${lpad(sw, 10)}${lpad(scans, 8)}${lpad(fmtMs(rg.ms), 11)}${lpad(Number.isFinite(rg.pct) ? `${(rg.pct * 100).toFixed(0)}%` : 'n/a', 9)}  ${check}`);
    rowsSummary.push({ workload: wname, strategy: name, total_ms: ms, p95_ns: p95, switches: sw, scans, regret_ms: rg.ms, regret_pct: rg.pct * 100, check, plan: name === 'oracle' ? planText(oracle.plan) : '' });
  };
  row('oracle', oracle.totalMs, NaN, oracle.plan.filter((e, i) => e !== (i ? oracle.plan[i - 1] : START)).length, '–', 'offline');
  for (const [name, r] of Object.entries(autoRuns)) {
    row(name, r.ms, r.p95, r.auto.log.length, r.auto.routed, r.mismatches === 0 ? '0 mismatches' : `${r.mismatches} MISMATCHES`);
  }
  for (const id of ENGINE_IDS) {
    const total = cost[id].reduce((s, x) => s + x, 0);
    row(`fixed ${id}`, total, Number.isFinite(total) ? percentile(opNs[id], 95) : NaN, 0, '–', Number.isFinite(total) ? '' : 'cannot answer every phase');
  }

  const a = autoRuns.auto.auto;
  console.log(`\nAuto switch log (routing on):`);
  for (const e of a.log) {
    const ph = boundaries.find((b) => e.op >= b.start && e.op <= b.end + 1)?.name;
    console.log(`  op ${e.op} (${ph}): ${e.from} -> ${e.to} · ${e.reason}`);
    if (e.filtered.length) console.log(`      capability filter removed: ${e.filtered.map((f) => `${f.id} (${f.missing.join(', ')})`).join(', ')}`);
    rowsSwitches.push({
      workload: wname, op: e.op, phase: ph, from: e.from, to: e.to, reason: e.reason,
      predicted_gain_ns_per_op: e.predictedGainNsPerOp, measured_before_ns: e.measuredBeforeNsPerOp, measured_after_ns: e.measuredAfterNsPerOp,
      predicted_rebuild_ms: e.predictedRebuildMs, measured_rebuild_ms: e.measuredRebuildMs, cutoff: e.cutoff,
    });
  }
  const auto = autoRuns.auto;
  if (auto.mismatches !== 0) process.exitCode = 1;
  const best = ENGINE_IDS.filter((id) => cost[id].every(Number.isFinite)).sort((x, y) => cost[x].reduce((s, v) => s + v, 0) - cost[y].reduce((s, v) => s + v, 0))[0];
  const bestMs = cost[best].reduce((s, v) => s + v, 0);
  console.log(`\nREGRET (${wname}): Auto ${fmtMs(auto.ms)} ms - oracle ${fmtMs(oracle.totalMs)} ms = ${fmtMs(auto.ms - oracle.totalMs)} ms ` +
    `(${(((auto.ms - oracle.totalMs) / oracle.totalMs) * 100).toFixed(0)}%); best fixed engine: ${best} ${fmtMs(bestMs)} ms ` +
    `-> Auto is ${(bestMs / auto.ms).toFixed(2)}x ${auto.ms <= bestMs ? 'faster' : 'slower'}`);
}

mkdirSync('results', { recursive: true });
writeFileSync(`results/${outName}.csv`, toCSV(rowsSummary.map((r) => ({ ...r, n, ops_per_phase: per }))));
writeFileSync(`results/${outName}-phases.csv`, toCSV(rowsPhases));
writeFileSync(`results/${outName}-switches.csv`, toCSV(rowsSwitches));
writeFileSync(
  `results/${outName}.meta.json`,
  JSON.stringify({ experiment: outName, params: { n, opsPerPhase: per, seed, reps, workloads, cost: modelNote }, node: process.version, cpu: os.cpus()[0]?.model ?? 'unknown', cores: os.cpus().length, date: new Date().toISOString() }, null, 2) + '\n',
);
console.log(`\nWrote results/${outName}.csv, results/${outName}-phases.csv, results/${outName}-switches.csv`);
