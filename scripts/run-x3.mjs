/**
 * X3 — Where do engines cross over?
 *
 * n = 100,000 days, 100,000 operations per workload. Workloads are the grid
 *   update share {1, 10, 50, 90, 99}%  x  range length {short, medium, long}
 * (updates = point corrections, queries = range sums, uniform positions).
 * Every sum engine runs every workload; Auto runs too, to show it lands on
 * (or near) the winner of each cell without being told the workload.
 *
 * Metric: total wall-clock time for the 100,000 ops (no per-op timer
 * inside), median of `reps` runs. A run that hits the time budget is
 * extrapolated linearly to 100,000 ops and flagged `extrapolated`.
 *
 * Output: results/x3.csv, one row per (update share, range, engine), with
 *   winner = 1 for the fastest fixed engine of that cell, best_candidate = 1
 *   for the fastest of Auto's own candidates, and for Auto vs_winner /
 *   vs_best_candidate = its time divided by theirs.
 *
 * Usage: node scripts/run-x3.mjs [--n=100000] [--ops=100000] [--seed=42]
 *          [--reps=3] [--budget=8000] [--shares=1,10,50,90,99]
 *          [--ranges=short,medium,long] [--engines=a,b,...] [--no-auto]
 */
import { ENGINES } from '../src/engines/registry.js';
import { generateSales } from '../src/data/salesGenerator.js';
import { generateOps } from '../src/data/workloads.js';
import { medianWall, warmUp } from '../src/bench/experiment.js';
import { CORE_ENGINES } from '../src/selector/CostModel.js';
import { fmtMs, lpad, numList, pad, parseArgs, writeResult } from './lib.mjs';

const { flags } = parseArgs();
const n = Number(flags.n ?? 100_000);
const opCount = Number(flags.ops ?? 100_000);
const seed = Number(flags.seed ?? 42);
const reps = Number(flags.reps ?? 3);
const budgetMs = Number(flags.budget ?? 8000);
const shares = numList(flags.shares ?? '1,10,50,90,99');
const ranges = String(flags.ranges ?? 'short,medium,long').split(',');
// sparse table is the min/max baseline (O(n) per correction): it belongs to X6, not here
const fixed = flags.engines ? String(flags.engines).split(',') : ['naive', 'prefix', 'fenwickPlain', 'fenwick', 'segtree', 'sqrt'];
const engineIds = flags['no-auto'] ? fixed : [...fixed, 'auto'];

const values = generateSales(n, seed);
console.log(`X3 crossover: n = ${n}, ${opCount} ops per cell, median of ${reps}, budget ${budgetMs} ms per run (* = extrapolated)`);
console.log(`Auto: default cost constants (no calibration), starts on segtree\n`);
console.log(pad('update %', 10) + pad('range', 8) + engineIds.map((id) => lpad(id, 13)).join('') + '   winner');

const rows = [];
for (const range of ranges) {
  for (const pct of shares) {
    const u = pct / 100;
    const { ops } = generateOps({ n, count: opCount, seed: seed + 1, mix: { query: 1 - u, pointSet: u }, rangeDist: range });
    const cell = [];
    for (const id of engineIds) {
      const E = ENGINES[id];
      warmUp(E, values, ops, { limit: 5000, budgetMs: 500 });
      const r = medianWall(E, values, ops, { reps, budgetMs });
      const extrapolated = r.done < ops.length;
      const total = extrapolated ? (r.ms * ops.length) / r.done : r.ms;
      const row = {
        update_pct: pct, range, engine: id, total_ms: total, ns_per_op: (total * 1e6) / ops.length,
        ops_measured: r.done, reps: r.reps, extrapolated: extrapolated ? 1 : 0, winner: 0,
        final_engine: id === 'auto' ? r.engine.active.id ?? '' : '', switches: id === 'auto' ? r.engine.log.length : '',
        best_candidate: 0, vs_winner: '', vs_best_candidate: '',
      };
      cell.push(row);
      rows.push(row);
    }
    const best = cell.filter((r) => r.engine !== 'auto').reduce((a, b) => (b.total_ms < a.total_ms ? b : a));
    best.winner = 1;
    const auto = cell.find((r) => r.engine === 'auto');
    // Auto may only pick its candidates (naive, prefix, fenwick, segtree; review fix #11):
    // compare it with the best of those too, not only with the overall winner.
    const core = cell.filter((r) => CORE_ENGINES[r.engine]).reduce((a, b) => (b.total_ms < a.total_ms ? b : a));
    core.best_candidate = 1;
    if (auto) {
      auto.vs_winner = auto.total_ms / best.total_ms;
      auto.vs_best_candidate = auto.total_ms / core.total_ms;
    }
    console.log(
      pad(`${pct}%`, 10) + pad(range, 8) +
        cell.map((r) => lpad(fmtMs(r.total_ms) + (r.extrapolated ? '*' : ' '), 13)).join('') +
        `   ${best.engine}` +
        (auto ? `  (auto -> ${auto.final_engine}: ${auto.vs_winner.toFixed(2)}x winner, ${auto.vs_best_candidate.toFixed(2)}x best candidate ${core.engine})` : ''),
    );
  }
}

writeResult('x3', rows, { n, ops: opCount, seed, reps, budgetMs, shares, ranges, engines: engineIds });
