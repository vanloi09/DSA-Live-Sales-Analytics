/**
 * CostModel — predicted nanoseconds per operation for each engine.
 *
 * Each (engine, kind) pair has a WORK formula taken from the engine's
 * complexity (n = active length, k = range length, t = tail = slots after
 * the edit position):
 *
 *              query   minmax   minmaxShort  pointSet   append   rangeAdd
 *   naive      k       k        k            1          1        k
 *   prefix     1       —        k (scan a[]) t          1        k + t
 *   fenwick    log n   —        —            log n      log n    log n
 *   segtree    log n   log n    log n        log n      log n    log n
 *
 * and a calibrated line   ns = fixed + perUnit x work.
 * "—" means the engine cannot answer that kind (capability filter):
 * its predicted cost is +Infinity whenever that kind is in the window,
 * so the engine is filtered out of the candidate set for that window.
 *
 * Short-range routing (Dec 6): a min/max query with k <= cutoff(n) is the
 * kind "minmaxShort". Engines with a live value array (naive, prefix)
 * answer it by an O(k) scan, so prefix is NOT filtered out by a few short
 * min/max look-ups. The segment tree still uses its tree (pending lazy
 * tags make its leaves stale) and Fenwick keeps no values at all (review
 * fix #3). cutoff(n) is calibrated, not fixed: the largest k for which a
 * scan is no slower than the cheapest indexed min/max query at size n:
 *     cutoff(n) = max k such that scanFixed + scanPerUnit x k <= cost_segtree_minmax(n)
 * (about 340 at n = 100,000 with the default constants).
 *
 * Because every formula is linear in k and t, the mean cost over the window
 * equals the cost at the window's mean k and mean t, so the monitor only
 * has to keep sums (see WorkloadMonitor).
 *
 * Switching cost: old.toArray() + new.build(), both O(n):
 *   rebuild ns = (toArrayPerElem[old] + buildPerElem[new]) x n
 *
 * calibrate() measures the constants on the current machine with a short
 * micro-benchmark (about 0.35 s in Node with the defaults).
 * Cache matters: a small repeated batch on n = 32,768 stays in the CPU cache
 * and under-predicts large-n costs by 2-5x. For experiments, calibrate at
 * the target size with a larger distinct batch: calibrate({ n, batch: 2048 }). DEFAULT_COEFFS are rounded values from one
 * Node 22 run, used by tests so that decisions are deterministic.
 */
import { NaiveEngine } from '../engines/NaiveEngine.js';
import { PrefixSumEngine } from '../engines/PrefixSumEngine.js';
import { FenwickEngine } from '../engines/FenwickEngine.js';
import { SegmentTreeEngine } from '../engines/SegmentTreeEngine.js';
import { mulberry32, randInt } from '../core/rng.js';
import { COUNTER } from '../core/counter.js';
import { KINDS } from './WorkloadMonitor.js';

/** The four core engines the selector chooses between (Dec 5). */
export const CORE_ENGINES = {
  naive: NaiveEngine,
  prefix: PrefixSumEngine,
  fenwick: FenwickEngine,
  segtree: SegmentTreeEngine,
};

const LOG = (n) => Math.log2(Math.max(2, n));
const ONE = () => 1;
const K = (n, k) => k;

/** work(n, k, t) per engine and kind; null = not supported. */
export const WORK = {
  naive: { query: K, minmax: K, minmaxShort: K, pointSet: ONE, append: ONE, rangeAdd: K },
  prefix: { query: ONE, minmax: null, minmaxShort: K, pointSet: (n, k, t) => t, append: ONE, rangeAdd: (n, k, t) => k + t },
  fenwick: { query: LOG, minmax: null, minmaxShort: null, pointSet: LOG, append: LOG, rangeAdd: LOG },
  segtree: { query: LOG, minmax: LOG, minmaxShort: LOG, pointSet: LOG, append: LOG, rangeAdd: LOG },
};

/**
 * Default constants (ns), rounded from calibrate() on Node 22, n = 32,768
 * (three runs agreed within about 10%). pointSet entries re-measured on
 * Dec 6 after the repeated-batch fix (prefix was 0.07 ns/slot, Fenwick 1.05).
 * [fixed, perUnit] per kind; rebuild constants are ns per element.
 */
export const DEFAULT_COEFFS = Object.freeze({
  naive: { query: [21, 1.2], minmax: [21, 1.2], minmaxShort: [21, 1.2], pointSet: [8, 0], append: [10, 0], rangeAdd: [8, 1.0], toArrayPerElem: 36, buildPerElem: 6 },
  prefix: { query: [21, 0], minmax: null, minmaxShort: [24, 1.2], pointSet: [9, 0.66], append: [9, 0], rangeAdd: [45, 1.2], toArrayPerElem: 32, buildPerElem: 9 },
  fenwick: { query: [0, 3.5], minmax: null, minmaxShort: null, pointSet: [0, 3.9], append: [0, 2.6], rangeAdd: [0, 3.2], toArrayPerElem: 8, buildPerElem: 10 },
  segtree: { query: [0, 26], minmax: [0, 26], minmaxShort: [0, 26], pointSet: [0, 11.2], append: [0, 15], rangeAdd: [0, 60], toArrayPerElem: 22, buildPerElem: 45 },
});

export class CostModel {
  /** @param {object} coeffs same shape as DEFAULT_COEFFS */
  constructor(coeffs = DEFAULT_COEFFS) {
    this.coeffs = coeffs;
    this.calibrated = coeffs !== DEFAULT_COEFFS;
  }

  static defaults() {
    return new CostModel(DEFAULT_COEFFS);
  }

  /** Can `engine` answer every kind that appears in the window? */
  capable(engine, snapshot) {
    return this.missing(engine, snapshot).length === 0;
  }

  /** Kinds in the window that `engine` cannot answer (capability filter). */
  missing(engine, snapshot) {
    return KINDS.filter((kind) => snapshot.share[kind] > 0 && WORK[engine][kind] === null);
  }

  /**
   * Routing cutoff for min/max queries at size n (see header):
   * the largest k for which a scan on a live-array engine that is not naive
   * (prefix) costs no more than the cheapest indexed min/max query. Clamped
   * to [1, maxCutoff]; 0 when no such candidate exists (nothing to route).
   */
  shortCutoff(n, candidates = Object.keys(CORE_ENGINES), maxCutoff = 4096) {
    let indexed = Infinity;
    let scanFixed = Infinity;
    let scanPer = Infinity;
    for (const id of candidates) {
      if (id === 'naive') continue; // its min/max query already IS the scan; nothing to route
      if (CORE_ENGINES[id].caps.liveArray) {
        const c = this.coeffs[id].minmaxShort;
        if (c && c[1] < scanPer) [scanFixed, scanPer] = c;
      } else if (WORK[id].minmax !== null) {
        indexed = Math.min(indexed, this.opCost(id, 'minmax', n, n, 0));
      }
    }
    if (!Number.isFinite(scanPer)) return 0;
    if (!Number.isFinite(indexed)) return maxCutoff; // nothing indexed can do min/max: scanning is the only way
    if (scanPer <= 0) return maxCutoff;
    return Math.max(1, Math.min(maxCutoff, Math.floor((indexed - scanFixed) / scanPer)));
  }

  /**
   * Sum-query routing for a live-array engine: largest k for which a scan
   * of a[l..r] is cheaper than the engine's own query. 0 = never route
   * (prefix: O(1) query always wins; naive: its query already is the scan).
   */
  sumCutoff(engine, n) {
    if (engine === 'naive' || !CORE_ENGINES[engine].caps.liveArray) return 0;
    const [fixed, per] = this.coeffs[engine].minmaxShort;
    const own = this.opCost(engine, 'query', n, 1, 0);
    if (per <= 0) return 0;
    return Math.max(0, Math.floor((own - fixed) / per));
  }

  /** Predicted ns for ONE operation of `kind`. */
  opCost(engine, kind, n, k, t) {
    const f = WORK[engine][kind];
    if (f === null) return Infinity;
    const [fixed, perUnit] = this.coeffs[engine][kind];
    return fixed + perUnit * f(n, k, t);
  }

  /**
   * Predicted mean ns per operation of `engine` on the window `snapshot`,
   * with n active slots. +Infinity if a needed capability is missing.
   */
  predict(engine, snapshot, n) {
    let total = 0;
    for (const kind of KINDS) {
      const p = snapshot.share[kind];
      if (!p) continue;
      total += p * this.opCost(engine, kind, n, snapshot.meanK[kind], snapshot.meanTail[kind]);
    }
    return total;
  }

  /** Predicted ns to move n slots from engine `from` to engine `to`. */
  rebuildCost(from, to, n) {
    return (this.coeffs[from].toArrayPerElem + this.coeffs[to].buildPerElem) * n;
  }

  /**
   * Micro-benchmark the four core engines and fit the constants.
   * Linear kinds (naive scans, prefix shifts) get a two-point fit
   * (small vs large work); constant / log kinds get perUnit = time / work.
   * Each measurement is the best of `rounds` batches after a warm-up batch.
   *
   * @param {object} [o]
   * A whole warm-up pass runs first and is thrown away, so the JIT has
   * compiled every engine method before anything is timed.
   *
   * @param {object} [o]
   * @param {number} [o.n=32768] structure size used for the benchmark
   * @param {number} [o.batch=256] distinct operations per batch
   * @param {number} [o.rounds=3]
   * @param {number} [o.minMs=2] a timed batch is repeated until it lasts
   *        this long (browsers round performance.now() to ~0.1 ms)
   * @param {() => number} [o.now] clock in ms (performance.now by default)
   * @returns {CostModel}
   */
  static calibrate({ n = 32_768, batch = 256, rounds = 3, minMs = 2, now = () => performance.now() } = {}) {
    calibratePass({ n: Math.min(n, 4096), batch: 64, rounds: 1, minMs: 0.2, now }); // warm-up
    return new CostModel(calibratePass({ n, batch, rounds, minMs, now }));
  }
}

function calibratePass({ n, batch, rounds, minMs, now }) {
    const wasCounting = COUNTER.on;
    COUNTER.on = false;
    try {
      const rng = mulberry32(7);
      const values = Array.from({ length: n }, () => randInt(rng, 0, 200_000));
      const coeffs = {};
      for (const [id, Engine] of Object.entries(CORE_ENGINES)) {
        const e = new Engine().build(values, n + 4 * batch * (rounds + 1));
        const ns = (ops) => bestNs(e, ops, rounds, now, minMs);
        const L = LOG(n);
        const c = {};
        const queries = (k) => opsOf(rng, batch, () => {
          const l = randInt(rng, 0, n - k);
          return { op: 'query', l, r: l + k - 1 };
        });
        // Pairs (i, v) then (i, v + 1): repeating the batch must CHANGE values,
        // otherwise every pointSet after the first pass has delta = 0 and
        // prefix / Fenwick take their O(1) early exit (bug found by X4, Dec 6).
        const sets = (lo, hi) => {
          const ops = [];
          while (ops.length < batch) {
            const i = randInt(rng, lo, hi);
            const v = randInt(rng, 0, 200_000);
            ops.push({ op: 'pointSet', i, v }, { op: 'pointSet', i, v: v + 1 });
          }
          return ops;
        };
        let sign = 1;
        const adds = (k, lo, hi) => opsOf(rng, batch, () => {
          const l = randInt(rng, lo, Math.min(hi, n - k));
          sign = -sign; // +1, -1, ... keeps values bounded
          return { op: 'rangeAdd', l, r: l + k - 1, delta: sign };
        });

        // ---- query / minmax ----
        if (id === 'naive') {
          const k1 = 8;
          const k2 = Math.min(n >> 2, 8192); // enough for the slope, keeps calibration fast
          c.query = fit(k1, ns(queries(k1)), k2, ns(queries(k2)));
          c.minmax = c.query;
        } else {
          const t = ns(queries(Math.max(1, n >> 3)));
          const w = WORK[id].query(n, 0, 0);
          c.query = [0, t / w];
          c.minmax = WORK[id].minmax ? c.query : null;
        }
        if (id === 'prefix') c.query = [c.query[1], 0];

        // ---- minmaxShort: live-array engines scan a[l..r]; segtree uses its tree ----
        if (id === 'naive') c.minmaxShort = c.query;
        else if (id === 'prefix') {
          const scans = (k) => opsOf(rng, batch, () => {
            const l = randInt(rng, 0, n - k);
            return { op: 'scan', l, r: l + k - 1 };
          });
          c.minmaxShort = fit(4, ns(scans(4)), 256, ns(scans(256)));
        } else c.minmaxShort = c.minmax;

        // ---- pointSet ----
        if (id === 'prefix') {
          const near = ns(sets(n - 16, n - 1)); // tail <= 16
          const far = ns(sets(0, n >> 4)); // tail about n
          c.pointSet = fit(8, near, n - n / 32, far);
        } else {
          const t = ns(sets(0, n - 1));
          c.pointSet = id === 'naive' ? [t, 0] : [0, t / L];
        }

        // ---- rangeAdd ----
        if (id === 'naive') {
          const k2 = Math.min(n >> 2, 8192);
          c.rangeAdd = fit(8, ns(adds(8, 0, n)), k2, ns(adds(k2, 0, n)));
        } else if (id === 'prefix') {
          const near = ns(adds(8, n - 64, n)); // k + t about 40
          const far = ns(adds(8, 0, n >> 4)); // k + t about n
          c.rangeAdd = fit(40, near, n - n / 32, far);
        } else {
          c.rangeAdd = [0, ns(adds(n >> 3, 0, n)) / L];
        }

        // ---- append (always at the end; fresh engine with room to spare) ----
        const ea = new Engine().build(values, n + 4096 * (rounds + 2));
        const appends = () => opsOf(rng, 4096, () => ({ op: 'append', v: randInt(rng, 0, 200_000) }));
        const ta = bestNs(ea, appends(), rounds, now, 0); // appends cannot be repeated without growing
        c.append = id === 'naive' || id === 'prefix' ? [ta, 0] : [0, ta / L];

        // ---- rebuild (switch) ----
        let tArr = Infinity;
        let tBuild = Infinity;
        for (let k = 0; k < rounds; k++) {
          const t0 = now();
          const arr = e.toArray();
          const t1 = now();
          new Engine().build(arr, n);
          const t2 = now();
          tArr = Math.min(tArr, t1 - t0);
          tBuild = Math.min(tBuild, t2 - t1);
        }
        c.toArrayPerElem = (tArr * 1e6) / n;
        c.buildPerElem = (tBuild * 1e6) / n;
        coeffs[id] = c;
      }
      return coeffs;
    } finally {
      COUNTER.on = wasCounting;
    }
}

// ---------- calibration helpers ----------
function opsOf(rng, count, make) {
  const ops = new Array(count);
  for (let i = 0; i < count; i++) ops[i] = make();
  return ops;
}

function runOps(e, ops) {
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    switch (o.op) {
      case 'query': e.query(o.l, o.r); break;
      case 'scan': e.scan(o.l, o.r); break;
      case 'pointSet': e.pointSet(o.i, o.v); break;
      case 'rangeAdd': e.rangeAdd(o.l, o.r, o.delta); break;
      case 'append': e.append(o.v); break;
      default: throw new Error(o.op);
    }
  }
}

/**
 * Best-of-rounds mean ns per op. Each round repeats the batch until it lasts
 * at least minMs. Repeating is safe only if a repeat does the same WORK:
 * queries are read-only; point sets come in pairs (v, v + 1) so every
 * repeat changes the value (a repeated identical set would be a no-op);
 * range-add batches alternate +1 / -1 (even length).
 */
function bestNs(e, ops, rounds, now, minMs) {
  runOps(e, ops); // warm-up batch
  let reps = 1;
  let best = Infinity;
  for (let k = 0; k < rounds; k++) {
    for (;;) {
      const t0 = now();
      for (let j = 0; j < reps; j++) runOps(e, ops);
      const ms = now() - t0;
      if (ms >= minMs || reps >= 1 << 16) {
        best = Math.min(best, ms / reps);
        break;
      }
      reps *= 2;
    }
  }
  return (best * 1e6) / ops.length;
}

/** Line through (w1, t1) and (w2, t2) -> [fixed, perUnit], both >= 0. */
function fit(w1, t1, w2, t2) {
  const perUnit = Math.max(0, (t2 - t1) / (w2 - w1));
  const fixed = Math.max(0, t1 - perUnit * w1);
  return [fixed, perUnit];
}
