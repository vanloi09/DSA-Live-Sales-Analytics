/**
 * X1 — Are all engines exact?
 *
 * 1. Hand-written edge cases (tests/edgeCases.js) on every engine.
 * 2. A seeded random stream of mixed operations replayed on every engine and
 *    on the naive reference; every query result is compared.
 *
 * Usage: node tests/x1-correctness.mjs [n=100000] [ops=100000] [seed=42]
 * Exit code 1 if any mismatch is found.
 */
import { ENGINES } from '../src/engines/registry.js';
import { NaiveEngine } from '../src/engines/NaiveEngine.js';
import { generateSales } from '../src/data/salesGenerator.js';
import { generateOps } from '../src/data/workloads.js';
import { applyOp, supports, compareAgg } from '../src/bench/replay.js';
import { setCounting } from '../src/core/counter.js';
import { EDGE_CASES } from './edgeCases.js';

const n = Number(process.argv[2] ?? 100_000);
const opCount = Number(process.argv[3] ?? 100_000);
const seed = Number(process.argv[4] ?? 42);

setCounting(false);
let failures = 0;

// ---------- 1. edge cases ----------
console.log('X1 part 1 - edge cases');
for (const [id, Engine] of Object.entries(ENGINES)) {
  let passed = 0;
  let skipped = 0;
  for (const c of EDGE_CASES) {
    if (c.needs && !Engine.caps[c.needs]) {
      skipped++;
      continue;
    }
    const e = new Engine().build(c.start, c.capacity);
    let last = null;
    let error = null;
    try {
      for (const o of c.ops) {
        const res = applyOp(e, o);
        if (res) last = res;
      }
    } catch (err) {
      error = err;
    }
    let ok;
    if (c.throws) {
      ok = error instanceof c.throws;
    } else {
      ok = !error && last && Object.entries(c.expect).every(([k, v]) => last[k] === v);
    }
    if (ok) passed++;
    else {
      failures++;
      console.log(`  FAIL [${id}] ${c.name}: got ${error ? error.constructor.name + ': ' + error.message : JSON.stringify(last)}`);
    }
  }
  console.log(`  ${id.padEnd(12)} ${passed} passed, ${skipped} skipped (not supported)`);
}

// ---------- 2. random stream ----------
console.log(`\nX1 part 2 - random stream: n=${n}, ops=${opCount}, seed=${seed}`);
const values = generateSales(n, seed);
const { ops } = generateOps({
  n,
  count: opCount,
  seed: seed + 1,
  mix: { query: 0.55, minmax: 0.1, pointSet: 0.2, append: 0.1, rangeAdd: 0.05 },
  rangeDist: 'mixed',
});

const ref = new NaiveEngine().build(values, n);
const engines = Object.entries(ENGINES)
  .filter(([id]) => id !== 'naive')
  .map(([id, Engine]) => ({ id, e: new Engine().build(values, n), mismatches: 0, queries: 0, first: null, ms: 0 }));

const t0 = performance.now();
for (let k = 0; k < ops.length; k++) {
  const o = ops[k];
  const want = applyOp(ref, o);
  for (const x of engines) {
    if (!supports(x.e, o)) {
      // Keep data identical: an unsupported update would desync the engine.
      // (Every registered engine supports every update kind; this guards new ones.)
      if (o.op === 'rangeAdd') throw new Error(`${x.id} cannot replay rangeAdd`);
      continue;
    }
    const s0 = performance.now();
    const got = applyOp(x.e, o);
    x.ms += performance.now() - s0;
    if (want) {
      x.queries++;
      const why = compareAgg(got, want, o, x.e);
      if (why) {
        x.mismatches++;
        if (!x.first) x.first = `op #${k} ${JSON.stringify(o)}: ${why}`;
      }
    }
  }
}
const ms = performance.now() - t0;

for (const x of engines) {
  failures += x.mismatches;
  const arr = x.e.toArray();
  const refArr = ref.toArray();
  const sameFinal = arr.length === refArr.length && arr.every((v, i) => v === refArr[i]);
  if (!sameFinal) failures++;
  console.log(
    `  ${x.id.padEnd(12)} queries checked: ${x.queries}, mismatches: ${x.mismatches}, final array equal: ${sameFinal}, time: ${x.ms.toFixed(0)} ms` +
      (x.first ? `\n    first mismatch: ${x.first}` : ''),
  );
}
console.log(`  total replay time (incl. naive reference): ${ms.toFixed(0)} ms`);

console.log(failures === 0 ? '\nX1 PASSED: 0 mismatches' : `\nX1 FAILED: ${failures} problem(s)`);
process.exit(failures === 0 ? 0 : 1);
