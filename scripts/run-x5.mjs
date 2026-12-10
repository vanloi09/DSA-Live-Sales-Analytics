/**
 * X5 — Is lazy propagation worth it? (Extension 2)
 *
 * n = 100,000 days. For range-add widths k from 1 to n (steps of about
 * x3.16, i.e. half-decades), replay the same number of random
 * rangeAdd(l, r, delta) operations of exactly width k on every engine that
 * can do range adds:
 *   segtree       lazy tags                         O(log n)
 *   fenwick       two Fenwick trees                 O(log n)
 *   sqrt          block lazy                        O(sqrt n)
 *   naive         loop over the k slots             O(k)
 *   fenwickPlain  k point updates                   O(min(k log n, n))
 *   prefix        shift the prefix array            O(n - l)
 *   sparse        repair the tables                 O(k log n + n)
 * Metrics per (k, engine): mean / median / p95 ns per range add
 * (per-op timer), elements touched per range add (separate counting pass),
 * and a correctness check: after the run the engine's values must equal
 * the naive reference's (same ops), checked outside timing.
 *
 * Output: results/x5.csv
 *
 * Usage: node scripts/run-x5.mjs [--n=100000] [--ops=2000] [--seed=42]
 *          [--budget=3000] [--widths=1,3,10,...] [--engines=a,b,...]
 */
import { ENGINES } from '../src/engines/registry.js';
import { NaiveEngine } from '../src/engines/NaiveEngine.js';
import { generateSales } from '../src/data/salesGenerator.js';
import { mulberry32, randInt } from '../src/core/rng.js';
import { applyOp } from '../src/bench/replay.js';
import { buildFresh, countTouched, sameState, summarize, timePerOp, warmUp } from '../src/bench/experiment.js';
import { fmtNs, lpad, numList, pad, parseArgs, writeResult } from './lib.mjs';

const { flags } = parseArgs();
const n = Number(flags.n ?? 100_000);
const opCount = Number(flags.ops ?? 2000);
const seed = Number(flags.seed ?? 42);
const budgetMs = Number(flags.budget ?? 3000);
const engineIds = flags.engines
  ? String(flags.engines).split(',')
  : ['segtree', 'fenwick', 'sqrt', 'naive', 'fenwickPlain', 'prefix', 'sparse'];

/** 1, 3, 10, 32, 100, ... up to n, and n itself. */
function halfDecades(max) {
  const out = [];
  for (let e = 0; ; e += 0.5) {
    const k = Math.round(10 ** e);
    if (k >= max) break;
    out.push(k);
  }
  out.push(max);
  return out;
}
const widths = flags.widths ? numList(flags.widths) : halfDecades(n);

/** `count` range adds of width exactly k at uniform positions; delta in [-5000, 5000] \ {0}. */
function rangeAddOps(k, count, s) {
  const rng = mulberry32(s);
  const ops = [];
  for (let c = 0; c < count; c++) {
    const l = randInt(rng, 0, n - k);
    let delta = randInt(rng, -5000, 5000);
    if (delta === 0) delta = 1;
    ops.push({ op: 'rangeAdd', l, r: l + k - 1, delta });
  }
  return ops;
}

// Values well above 5000 x opCount so random negative deltas never push a
// slot below 0 (validate.js rejects negative values).
const base = generateSales(n, seed);
const values = base.map((v) => v + 20_000_000);

console.log(`X5 range add: n = ${n}, ${opCount} range adds per width, budget ${budgetMs} ms (* = stopped early)`);
console.log(pad('k', 9) + engineIds.map((id) => lpad(id, 14)).join(''));

const rows = [];
for (const k of widths) {
  const ops = rangeAddOps(k, opCount, seed + k);
  const line = [];
  for (const id of engineIds) {
    const E = ENGINES[id];
    warmUp(E, values, ops, { limit: ops.length, budgetMs: 500 });
    const per = timePerOp(E, values, ops, { budgetMs });
    const touched = countTouched(E, values, ops, { limit: per.done }).get('rangeAdd');

    // correctness: same ops on naive, compare full state (untimed)
    const ref = buildFresh(NaiveEngine, values);
    for (let j = 0; j < per.done; j++) applyOp(ref, ops[j]);
    const ok = sameState(per.engine, ref);

    const s = summarize(per.ns);
    rows.push({
      n, k, engine: id, ops: per.done, mean_ns: s.mean, median_ns: s.median, p95_ns: s.p95,
      touched_mean: touched.touched / touched.count, state_matches_naive: ok ? 1 : 0,
    });
    line.push(lpad(fmtNs(s.median) + (per.done < ops.length ? '*' : ' ') + (ok ? '' : '!'), 14));
    if (!ok) console.error(`MISMATCH: ${id} at k = ${k}`);
  }
  console.log(pad(k, 9) + line.join(''));
}
console.log('(median ns per range add; ! = state differs from naive)');

const bad = rows.filter((r) => !r.state_matches_naive).length;
console.log(bad ? `\n${bad} MISMATCHES` : '\nAll engines match the naive reference after every width.');
writeResult('x5', rows, { n, ops: opCount, seed, budgetMs, widths, engines: engineIds, valueOffset: 20_000_000 });
if (bad) process.exitCode = 1;
