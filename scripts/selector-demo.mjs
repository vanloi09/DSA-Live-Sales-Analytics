/**
 * Dec 5 checkpoint: AutoEngine on a 4-phase workload in Node.
 *
 *   phase 1  read-heavy      99.9% long range-sum queries
 *   phase 2  update-heavy    90% point corrections, 10% queries
 *   phase 3  range-add burst 60% range adds, 40% queries
 *   phase 4  min/max browsing 70% min/max queries, 30% queries
 *
 * Every query answer is compared with a naive reference (outside the timing).
 * Prints the switch log: when, from -> to, why, window statistics,
 * predicted vs measured ns/op, and the rebuild time.
 *
 * Usage: node scripts/selector-demo.mjs [n=100000] [opsPerPhase=20000] [seed=42] [--calibrate]
 */
import { AutoEngine } from '../src/selector/AutoEngine.js';
import { CostModel } from '../src/selector/CostModel.js';
import { NaiveEngine } from '../src/engines/NaiveEngine.js';
import { generateSales } from '../src/data/salesGenerator.js';
import { generatePhased } from '../src/data/workloads.js';
import { applyOp, compareAgg } from '../src/bench/replay.js';
import { setCounting } from '../src/core/counter.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const n = Number(args[0] ?? 100_000);
const per = Number(args[1] ?? 20_000);
const seed = Number(args[2] ?? 42);
const calibrate = process.argv.includes('--calibrate');

export const FOUR_PHASES = (count) => [
  { name: 'read-heavy', count, mix: { query: 0.999, pointSet: 0.001 }, rangeDist: 'long' },
  { name: 'update-heavy', count, mix: { query: 0.1, pointSet: 0.9 }, rangeDist: 'mixed' },
  { name: 'range-add burst', count, mix: { query: 0.4, rangeAdd: 0.6 }, rangeDist: 'medium' },
  { name: 'min/max browsing', count, mix: { query: 0.3, minmax: 0.7 }, rangeDist: 'mixed' },
];

setCounting(false);
const values = generateSales(n, seed);
const { ops, boundaries } = generatePhased({ n, seed: seed + 1, phases: FOUR_PHASES(per) });

let model = CostModel.defaults();
if (calibrate) {
  const t0 = performance.now();
  model = CostModel.calibrate({ n, batch: 2048 });
  console.log(`Calibrated cost model in ${(performance.now() - t0).toFixed(0)} ms`);
}

const auto = new AutoEngine({ model }).build(values, n);
const ref = new NaiveEngine().build(values, n);

// 1. Auto alone, so its measured ns/op contain only its own work.
//    Answers go into typed arrays (no 80k live objects -> fewer GC pauses).
const aSum = new Float64Array(ops.length);
const aCount = new Float64Array(ops.length);
const aMin = new Float64Array(ops.length);
const aMax = new Float64Array(ops.length);
const aArg = new Float64Array(ops.length);
const t0 = performance.now();
for (let k = 0; k < ops.length; k++) {
  const res = applyOp(auto, ops[k]);
  if (res) {
    aSum[k] = res.sum;
    aCount[k] = res.count;
    aMin[k] = res.min;
    aMax[k] = res.max;
    aArg[k] = res.argmax;
  }
}
const autoMs = performance.now() - t0;
auto.flushLog();

// 2. the naive reference afterwards, compared answer by answer
let mismatches = 0;
let queries = 0;
for (let k = 0; k < ops.length; k++) {
  const want = applyOp(ref, ops[k]);
  if (want) {
    queries++;
    const got = { sum: aSum[k], count: aCount[k], min: aMin[k], max: aMax[k], argmax: aArg[k] };
    if (compareAgg(got, want, ops[k], auto)) mismatches++;
  }
}

const f0 = (x) => (x == null || Number.isNaN(x) ? '–' : Number.isFinite(x) ? x.toFixed(0) : '∞');
console.log(`AutoEngine, n = ${n}, ${ops.length} ops in ${boundaries.length} phases, start engine: segtree, window W = ${auto.window}`);
console.log(`Phases: ${boundaries.map((b) => `${b.name} [${b.start}..${b.end}]`).join(', ')}\n`);
for (const e of auto.log) {
  const phase = boundaries.find((b) => e.op >= b.start && e.op <= b.end + 1)?.name;
  console.log(`op ${e.op} (${phase}): ${e.from} -> ${e.to}`);
  console.log(`  reason:   ${e.reason}`);
  console.log(`  window:   ${e.window}`);
  console.log(`  predicted ns/op: ${Object.entries(e.predictedNs).map(([id, v]) => `${id} ${f0(v)}`).join(', ')}` + (e.horizonOps ? `   (horizon ${e.horizonOps} ops)` : ''));
  console.log(`  measured ns/op:  before ${f0(e.measuredBeforeNsPerOp)}, after ${f0(e.measuredAfterNsPerOp)}   rebuild ${e.measuredRebuildMs.toFixed(2)} ms (predicted ${e.predictedRebuildMs.toFixed(2)} ms)`);
}
const perPhase = boundaries.map((b) => auto.log.filter((e) => e.op > b.start && e.op <= b.end + 1).length);
console.log(`\nSwitches per phase: ${boundaries.map((b, i) => `${b.name} ${perPhase[i]}`).join(', ')}`);
console.log(`Auto total time ${autoMs.toFixed(0)} ms; final engine: ${auto.active.id}; queries checked against naive ${queries}, mismatches ${mismatches}`);
process.exit(mismatches === 0 ? 0 : 1);
