/**
 * X2 — How does each engine scale?
 *
 * For n in {1k, 10k, 100k, 1M} and every engine, replay the same seeded
 * stream (90% sum queries with mixed range lengths, 10% point corrections)
 * and measure in Node with process.hrtime.bigint():
 *   - per-op latency by op kind: mean, median, p95 (per-op timer pass)
 *   - wall-clock ns/op over the same ops (no per-op timer inside)
 *   - elements touched per op kind (separate pass, COUNTER on)
 *   - build time and exact structure size (typed-array byteLength), with
 *     process.memoryUsage().arrayBuffers growth as a cross-check
 *     (exact only with --expose-gc, which `npm run x2` passes)
 *
 * Slow combinations (naive / prefix / sparse at 1M) stop at the time
 * budget; `ops` in the CSV says how many operations were measured.
 *
 * Output:
 *   results/x2.csv        one row per (n, engine, op kind)
 *   results/x2-build.csv  one row per (n, engine): build, memory, wall ns/op
 *
 * Usage: node --expose-gc scripts/run-x2.mjs [--sizes=1k,10k,100k,1M]
 *          [--ops=20000] [--seed=42] [--budget=5000] [--engines=a,b,...]
 */
import { ENGINES } from '../src/engines/registry.js';
import { generateSales } from '../src/data/salesGenerator.js';
import { generateOps } from '../src/data/workloads.js';
import {
  buildFresh, countTouched, summarize, summarizeByKind, timePerOp, timeWall, timerOverheadNs, warmUp,
} from '../src/bench/experiment.js';
import { fmtBytes, fmtN, fmtNs, lpad, numList, pad, parseArgs, writeResult } from './lib.mjs';

const { flags } = parseArgs();
const sizes = numList(flags.sizes ?? '1k,10k,100k,1M');
const opCount = Number(flags.ops ?? 20_000);
const seed = Number(flags.seed ?? 42);
const budgetMs = Number(flags.budget ?? 5000);
const engineIds = flags.engines ? String(flags.engines).split(',') : Object.keys(ENGINES).filter((id) => id !== 'auto');
const MIX = { query: 0.9, pointSet: 0.1 };
const gc = globalThis.gc ?? null;

const overhead = timerOverheadNs();
console.log(`X2 scaling: sizes ${sizes.map(fmtN).join(', ')}; ${opCount} ops (query 90% mixed ranges, pointSet 10%); seed ${seed}`);
console.log(`timer overhead (one hrtime pair): ${overhead.toFixed(0)} ns — included in per-op numbers, not in wall ns/op`);
if (!gc) console.log('(run with --expose-gc for a clean arrayBuffers cross-check)');

const rows = [];
const buildRows = [];

for (const n of sizes) {
  const values = generateSales(n, seed);
  const { ops } = generateOps({ n, count: opCount, seed: seed + 1, mix: MIX, rangeDist: 'mixed' });
  console.log(`\n=== n = ${fmtN(n)}`);
  console.log(`${pad('engine', 13)}${lpad('ops', 7)}${lpad('query mean', 12)}${lpad('query p95', 12)}${lpad('set mean', 12)}${lpad('set p95', 12)}${lpad('touched q', 11)}${lpad('touched set', 13)}${lpad('build', 10)}${lpad('bytes', 11)}`);

  for (const id of engineIds) {
    const E = ENGINES[id];
    if (!E) throw new Error(`Unknown engine ${id}`);

    // memory: exact structure size and the arrayBuffers growth of one build
    if (gc) gc();
    const ab0 = process.memoryUsage().arrayBuffers;
    const probe = buildFresh(E, values);
    const abDelta = process.memoryUsage().arrayBuffers - ab0;
    const bytes = probe.bytes();

    warmUp(E, values, ops, { limit: ops.length, budgetMs: Math.min(1500, budgetMs / 3) });
    if (gc) gc();
    const per = timePerOp(E, values, ops, { budgetMs });
    const wall = timeWall(E, values, ops, { limit: per.done, budgetMs: Infinity });
    const touched = countTouched(E, values, ops, { limit: per.done });
    const byKind = summarizeByKind(ops, per.ns);
    const all = summarize(per.ns);

    for (const [kind, s] of byKind) {
      const t = touched.get(kind);
      rows.push({
        n, engine: id, op: kind, ops: s.count,
        mean_ns: s.mean, median_ns: s.median, p95_ns: s.p95,
        touched_mean: t ? t.touched / t.count : NaN,
      });
    }
    rows.push({
      n, engine: id, op: 'all', ops: all.count, mean_ns: all.mean, median_ns: all.median, p95_ns: all.p95,
      touched_mean: [...touched.values()].reduce((s, t) => s + t.touched, 0) / per.done,
    });
    buildRows.push({
      n, engine: id, build_ms: per.buildMs, bytes, bytes_per_slot: bytes / n, arraybuffers_delta: abDelta,
      ops_measured: per.done, ops_requested: ops.length, complete: per.done === ops.length,
      wall_ns_per_op: (wall.ms * 1e6) / per.done, timer_overhead_ns: overhead,
    });

    const q = byKind.get('query');
    const st = byKind.get('pointSet');
    const tq = touched.get('query');
    const ts = touched.get('pointSet');
    console.log(
      `${pad(id, 13)}${lpad(per.done + (per.done < ops.length ? '*' : ''), 7)}` +
        `${lpad(fmtNs(q?.mean), 12)}${lpad(fmtNs(q?.p95), 12)}${lpad(fmtNs(st?.mean), 12)}${lpad(fmtNs(st?.p95), 12)}` +
        `${lpad(tq ? Math.round(tq.touched / tq.count) : '-', 11)}${lpad(ts ? Math.round(ts.touched / ts.count) : '-', 13)}` +
        `${lpad(per.buildMs.toFixed(1) + ' ms', 10)}${lpad(fmtBytes(bytes), 11)}`,
    );
  }
}
console.log('\n* = stopped at the time budget; latency stats cover the ops that ran.');

const params = { sizes, ops: opCount, seed, budgetMs, mix: MIX, rangeDist: 'mixed', engines: engineIds, timerOverheadNs: overhead };
writeResult('x2', rows, params);
writeResult('x2-build', buildRows, params);
