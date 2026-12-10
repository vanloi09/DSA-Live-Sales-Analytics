/**
 * Shared measurement helpers for the experiment scripts X2, X3, X5, X6
 * (Dec 8). No DOM and no node:fs here, so the module also loads in the
 * browser; the scripts in scripts/ do the file writing.
 *
 * Three kinds of pass, always on a FRESH engine built from the same values:
 *   timePerOp()   one hrtime read before and after every op -> per-op ns,
 *                 used for mean / median / p95 by op kind. Includes the
 *                 timer's own cost (see timerOverheadNs()).
 *   timeWall()    one clock read around the whole stream (checked every
 *                 256 ops for the budget) -> total ms with no per-op timer
 *                 inside. Used for "total time per 100k ops" (X3, X6).
 *   countTouched() COUNTER on, no clock -> elements touched per op kind
 *                 (hardware-independent, review fix #15).
 *
 * Budget: a pass stops early when it has spent `budgetMs`, so one slow
 * engine (naive on 1M days, sparse table under updates) cannot stall the
 * whole experiment. The number of ops actually run is returned and written
 * to the CSV; totals are then extrapolated and flagged.
 */
import { applyOp } from './replay.js';
import { nowNs } from './timer.js';
import { COUNTER, resetCounter, setCounting } from '../core/counter.js';
import { mean, median, percentile } from './stats.js';

/** Build a fresh engine of class E from `values` (capacity = values.length). */
export function buildFresh(E, values, options) {
  const e = new E(options);
  e.build(values, Math.max(values.length, 1));
  return e;
}

/** Median cost of one nowNs() pair (ns), to read next to per-op numbers. */
export function timerOverheadNs(samples = 20_000) {
  const xs = new Float64Array(samples);
  for (let i = 0; i < samples; i++) {
    const t0 = nowNs();
    xs[i] = nowNs() - t0;
  }
  return median(xs);
}

/** Run up to `limit` ops untimed so the JIT settles (result discarded). */
export function warmUp(E, values, ops, { limit = 2000, budgetMs = 1000, options } = {}) {
  setCounting(false);
  const e = buildFresh(E, values, options);
  const stop = nowNs() + budgetMs * 1e6;
  const m = Math.min(limit, ops.length);
  for (let k = 0; k < m; k++) {
    applyOp(e, ops[k]);
    if ((k & 63) === 0 && nowNs() > stop) break;
  }
}

/**
 * Per-op timing pass.
 * @returns {{ ns: Float64Array, done: number, engine, buildMs: number }}
 */
export function timePerOp(E, values, ops, { budgetMs = 5000, options } = {}) {
  setCounting(false);
  const b0 = nowNs();
  const e = buildFresh(E, values, options);
  const buildMs = (nowNs() - b0) / 1e6;
  const ns = new Float64Array(ops.length);
  const stop = nowNs() + budgetMs * 1e6;
  let done = 0;
  for (let k = 0; k < ops.length; k++) {
    const t0 = nowNs();
    applyOp(e, ops[k]);
    const t1 = nowNs();
    ns[k] = t1 - t0;
    done = k + 1;
    if (t1 > stop) break;
  }
  return { ns: ns.subarray(0, done), done, engine: e, buildMs };
}

/**
 * Wall-clock pass: total ms for the first `done` ops (no per-op timer).
 * @returns {{ ms: number, done: number, engine }}
 */
export function timeWall(E, values, ops, { budgetMs = 10_000, limit = ops.length, options } = {}) {
  setCounting(false);
  const e = buildFresh(E, values, options);
  const m = Math.min(limit, ops.length);
  const t0 = nowNs();
  const stop = t0 + budgetMs * 1e6;
  let done = m;
  for (let k = 0; k < m; k++) {
    applyOp(e, ops[k]);
    if ((k & 255) === 255 && nowNs() > stop) {
      done = k + 1;
      break;
    }
  }
  return { ms: (nowNs() - t0) / 1e6, done, engine: e };
}

/**
 * Median wall time over `reps` runs. A run slower than `slowMs` is not
 * repeated (its single time is used), and runs never exceed the op count
 * of the first run, so every rep measures the same prefix of the stream.
 */
export function medianWall(E, values, ops, { reps = 3, slowMs = 3000, budgetMs = 10_000, options } = {}) {
  const first = timeWall(E, values, ops, { budgetMs, options });
  const times = [first.ms];
  if (first.ms < slowMs) {
    for (let r = 1; r < reps; r++) times.push(timeWall(E, values, ops, { limit: first.done, budgetMs: Infinity, options }).ms);
  }
  return { ms: median(times), reps: times.length, done: first.done, engine: first.engine };
}

/**
 * Touched-count pass over exactly the first `limit` ops.
 * @returns {Map<string, {count, touched}>} per op kind
 */
export function countTouched(E, values, ops, { limit = ops.length, options } = {}) {
  const e = buildFresh(E, values, options);
  setCounting(true);
  const byKind = new Map();
  try {
    for (let k = 0; k < Math.min(limit, ops.length); k++) {
      resetCounter();
      applyOp(e, ops[k]);
      const kind = ops[k].op;
      const s = byKind.get(kind) ?? { count: 0, touched: 0 };
      s.count++;
      s.touched += COUNTER.touched;
      byKind.set(kind, s);
    }
  } finally {
    setCounting(false);
  }
  return byKind;
}

/** Split per-op ns by op kind -> Map(kind -> {count, mean, median, p95}). */
export function summarizeByKind(ops, ns) {
  const groups = new Map();
  for (let k = 0; k < ns.length; k++) {
    const kind = ops[k].op;
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push(ns[k]);
  }
  const out = new Map();
  for (const [kind, xs] of groups) {
    out.set(kind, { count: xs.length, mean: mean(xs), median: median(xs), p95: percentile(xs, 95) });
  }
  return out;
}

/** Overall {mean, p95} of a per-op ns array. */
export function summarize(ns) {
  return { count: ns.length, mean: mean(ns), median: median(ns), p95: percentile(ns, 95) };
}

/** Same values after the run? (engine vs a reference engine, O(n)). */
export function sameState(a, b) {
  const x = a.toArray();
  const y = b.toArray();
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}
