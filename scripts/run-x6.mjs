/**
 * X6 — Which min/max structure fits which update rate? (Extension 3)
 *
 * n = 100,000 days, 50,000 operations per workload: min/max queries
 * (mixed range lengths) plus point corrections at an update share of
 * 0, 1, 5, 10, 25 or 50%. Engines that answer min/max:
 *   sparse   O(1) query, O(n) correction, O(n log n) memory
 *   segtree  O(log n) query and correction (lazy, multi-aggregate)
 *   sqrt     O(sqrt n) query and correction
 *   naive    O(k) query, O(1) correction
 * Metrics: total wall time (median of reps, extrapolated if the budget
 * stops it), mean / p95 per op kind from a per-op pass, build time and
 * exact structure size (typed-array byteLength). After each per-op pass
 * the engine's values are compared with naive replaying the same updates.
 *
 * Output: results/x6.csv, one row per (update share, engine).
 *
 * Usage: node scripts/run-x6.mjs [--n=100000] [--ops=50000] [--seed=42]
 *          [--reps=3] [--budget=10000] [--shares=0,1,5,10,25,50]
 */
import { ENGINES } from '../src/engines/registry.js';
import { NaiveEngine } from '../src/engines/NaiveEngine.js';
import { generateSales } from '../src/data/salesGenerator.js';
import { generateOps } from '../src/data/workloads.js';
import { applyOp } from '../src/bench/replay.js';
import { buildFresh, medianWall, sameState, summarizeByKind, timePerOp, warmUp } from '../src/bench/experiment.js';
import { fmtBytes, fmtMs, fmtNs, lpad, numList, pad, parseArgs, writeResult } from './lib.mjs';

const { flags } = parseArgs();
const n = Number(flags.n ?? 100_000);
const opCount = Number(flags.ops ?? 50_000);
const seed = Number(flags.seed ?? 42);
const reps = Number(flags.reps ?? 3);
const budgetMs = Number(flags.budget ?? 10_000);
const shares = numList(flags.shares ?? '0,1,5,10,25,50');
const engineIds = flags.engines ? String(flags.engines).split(',') : ['sparse', 'segtree', 'sqrt', 'naive'];

const values = generateSales(n, seed);
console.log(`X6 min/max: n = ${n}, ${opCount} ops per workload (min/max queries, mixed ranges + point corrections)`);
console.log(`total = median of ${reps} wall-clock runs; * = extrapolated from the ops run within ${budgetMs} ms\n`);
console.log(pad('update %', 10) + pad('engine', 9) + lpad('total ms', 11) + lpad('query mean', 12) + lpad('query p95', 12) + lpad('set mean', 12) + lpad('set p95', 12) + lpad('bytes', 11) + lpad('build', 10));

const rows = [];
for (const pct of shares) {
  const u = pct / 100;
  const { ops } = generateOps({ n, count: opCount, seed: seed + 1, mix: { minmax: 1 - u, pointSet: u }, rangeDist: 'mixed' });
  const cell = [];
  for (const id of engineIds) {
    const E = ENGINES[id];
    warmUp(E, values, ops, { limit: ops.length, budgetMs: 500 });
    const wall = medianWall(E, values, ops, { reps, budgetMs });
    const per = timePerOp(E, values, ops, { budgetMs });

    const ref = buildFresh(NaiveEngine, values);
    for (let j = 0; j < per.done; j++) if (ops[j].op === 'pointSet') applyOp(ref, ops[j]);
    const ok = sameState(per.engine, ref);

    const byKind = summarizeByKind(ops, per.ns);
    const q = byKind.get('minmax');
    const st = byKind.get('pointSet');
    const extrapolated = wall.done < ops.length;
    const total = extrapolated ? (wall.ms * ops.length) / wall.done : wall.ms;
    const row = {
      update_pct: pct, engine: id, total_ms: total, ns_per_op: (total * 1e6) / ops.length,
      ops_measured: wall.done, extrapolated: extrapolated ? 1 : 0, reps: wall.reps,
      query_mean_ns: q?.mean ?? NaN, query_p95_ns: q?.p95 ?? NaN,
      update_mean_ns: st?.mean ?? NaN, update_p95_ns: st?.p95 ?? NaN,
      bytes: per.engine.bytes(), build_ms: per.buildMs, state_matches_naive: ok ? 1 : 0, winner: 0,
    };
    cell.push(row);
    rows.push(row);
    console.log(
      pad(`${pct}%`, 10) + pad(id, 9) + lpad(fmtMs(total) + (extrapolated ? '*' : ' '), 11) +
        lpad(fmtNs(row.query_mean_ns), 12) + lpad(fmtNs(row.query_p95_ns), 12) +
        lpad(fmtNs(row.update_mean_ns), 12) + lpad(fmtNs(row.update_p95_ns), 12) +
        lpad(fmtBytes(row.bytes), 11) + lpad(per.buildMs.toFixed(1) + ' ms', 10) + (ok ? '' : '  STATE MISMATCH'),
    );
  }
  const best = cell.reduce((a, b) => (b.total_ms < a.total_ms ? b : a));
  best.winner = 1;
  console.log(`${' '.repeat(10)}-> fastest: ${best.engine}\n`);
}

const bad = rows.filter((r) => !r.state_matches_naive).length;
if (bad) console.log(`${bad} STATE MISMATCHES`);
writeResult('x6', rows, { n, ops: opCount, seed, reps, budgetMs, shares, engines: engineIds, rangeDist: 'mixed' });
if (bad) process.exitCode = 1;
