/**
 * AutoEngine — Extension 1: an adaptive engine selector that is itself a
 * RangeEngine, so the GUI, X1 and the experiments use it like any engine.
 *
 * It wraps one ACTIVE core engine (naive, prefix, fenwick or segtree) and
 * forwards every call to it. After each operation it records
 * (kind, k, tail) in a WorkloadMonitor (O(1)). Every `checkEvery` = W/10
 * operations it asks SwitchPolicy.decide() whether another engine would be
 * cheaper on the last W operations; a switch is a synchronous O(n) rebuild:
 *     values = active.toArray();  next.build(values, active.capacity)
 *
 * Capability rule: a min/max query reaching an engine that keeps sums only
 * (prefix, fenwick) forces an immediate switch to the cheapest engine that
 * can answer it, BEFORE the query runs, so Auto never returns a wrong or
 * missing min/max.
 *
 * Short-range routing (Dec 6): a min/max query with k <= cutoff(n) is
 * recorded as "minmaxShort". If the active engine keeps a live value array
 * (prefix), Auto answers it with active.scan(l, r) in O(k) instead of
 * switching. Long min/max queries still trigger the capability rule. The
 * cutoff is recomputed at every check from the cost model (it grows with
 * log n). Sum queries are routed the same way whenever a scan is predicted
 * cheaper than the active engine's own query (never for prefix, whose
 * query is O(1)). Routing can be turned off ({ routing: false }) for the
 * X4 ablation.
 *
 * Capability filter: at every check, candidates that cannot answer some
 * kind in the window are removed (priced +Infinity); the log lists them
 * with the missing kinds.
 *
 * Every switch is logged with: operation index, from -> to, reason, the
 * window statistics, predicted ns/op of every candidate, predicted saving,
 * rebuild time measured, and the measured mean ns/op before the switch and
 * (once 5W more operations have run, or at flushLog()) after it.
 *
 * Complexity per operation: the active engine's cost + O(1) monitor work;
 * every W/10 operations an O(1) decision; a switch costs O(n).
 * Memory: the active engine + the monitor (about 34 KB at W = 2,000).
 */
import { RangeEngine } from '../engines/RangeEngine.js';
import { checkIndex } from '../core/validate.js';
import { WorkloadMonitor, describeSnapshot } from './WorkloadMonitor.js';
import { CostModel, CORE_ENGINES, WORK } from './CostModel.js';
import { decide, rank, DEFAULT_POLICY } from './SwitchPolicy.js';

const now = () => performance.now();

export class AutoEngine extends RangeEngine {
  static id = 'auto';
  static caps = { sum: true, minmax: true, rangeAdd: true };

  /**
   * @param {object} [o]
   * @param {string[]} [o.candidates]  engine ids from CORE_ENGINES
   * @param {string} [o.initial='segtree']  the only core engine that can answer everything
   * @param {number} [o.window=2000]   W
   * @param {number} [o.checkEvery]    default W / 10
   * @param {CostModel} [o.model]      default: CostModel.defaults() (deterministic)
   * @param {object} [o.policy]        overrides for SwitchPolicy.DEFAULT_POLICY
   * @param {number} [o.measureOps]    ops used for measured ns/op before/after a switch
   *                                   (default 5W: one 2,000-op window lasts ~0.2 ms, so a
   *                                   single GC pause or JIT warm-up would dominate it)
   * @param {(entry) => void} [o.onSwitch]
   * @param {boolean} [o.routing=true] short-range routing on / off
   */
  constructor({
    candidates = Object.keys(CORE_ENGINES),
    initial = 'segtree',
    window = 2000,
    checkEvery = Math.max(1, Math.floor(window / 10)),
    model = CostModel.defaults(),
    policy = {},
    onSwitch = null,
    measureOps = 5 * window,
    routing = true,
  } = {}) {
    super();
    for (const id of [...candidates, initial]) {
      if (!CORE_ENGINES[id]) throw new Error(`AutoEngine: unknown candidate "${id}"`);
    }
    this.candidates = candidates;
    this.initial = initial;
    this.window = window;
    this.checkEvery = checkEvery;
    this.model = model;
    this.policy = policy;
    this.onSwitch = onSwitch;
    this.measureOps = measureOps;
    this.routing = routing;
    this.monitor = new WorkloadMonitor(window);
    this.active = null;
    this.log = [];
  }

  // len / capacity / grows live in the active engine. The base constructor
  // assigns them once; the setters ignore that.
  get len() {
    return this.active ? this.active.len : 0;
  }
  set len(_) {}
  get capacity() {
    return this.active ? this.active.capacity : 0;
  }
  set capacity(_) {}
  get grows() {
    return this.active ? this.active.grows : 0;
  }
  set grows(_) {}

  build(values, capacity = Math.max(values.length, 1)) {
    this.active = new CORE_ENGINES[this.initial]().build(values, capacity);
    this.monitor.reset();
    this.log = [];
    this.opIndex = 0;
    this.lastSwitchOp = 0;
    this.sinceCheck = 0;
    this.periods = []; // [{ ops, ms }] since the last switch, for measured ns/op
    this.periodStart = now();
    this.beatenSince = null; // op index since which the active engine has been clearly beaten
    this.routed = 0; // queries answered by a short-range scan
    this.lastRouted = false; // was the latest query routed? (GUI evidence)
    this.pausedAt = null;
    this._updateCutoffs();
    return this;
  }

  // ---------- RangeEngine contract ----------
  pointGet(i) {
    return this.active.pointGet(i); // a read of one slot, not a workload operation
  }

  pointSet(i, v) {
    checkIndex(i, this.len);
    const tail = this.len - i;
    this.active.pointSet(i, v);
    this._after('pointSet', 1, tail);
  }

  append(v) {
    this.active.append(v);
    this._after('append', 1, 0);
  }

  rangeAdd(l, r, delta) {
    this._ensure('rangeAdd');
    this.active.rangeAdd(l, r, delta);
    this._after('rangeAdd', r - l + 1, this.len - l);
  }

  /**
   * @param {number} l
   * @param {number} r
   * @param {boolean} [needMinMax=false] the caller needs min/max/argmax
   *        (workload op "minmax"); sum-only engines are switched away first.
   */
  query(l, r, needMinMax = false) {
    this._checkRange(l, r); // reject bad input before any switch
    const k = r - l + 1;
    let kind = 'query';
    if (needMinMax) {
      kind = this.routing && k <= this.cutoff ? 'minmaxShort' : 'minmax';
      this._ensure(kind, l, r);
    }
    // route to a direct scan only on engines with a live value array
    const scan = this.active.caps.liveArray && this.active.id !== 'naive' &&
      (kind === 'minmaxShort' || (kind === 'query' && k <= this.sumCut));
    const res = scan ? this.active.scan(l, r) : this.active.query(l, r);
    if (scan) this.routed++;
    this.lastRouted = scan;
    this._after(kind, k, 0);
    return res;
  }

  toArray() {
    return this.active.toArray();
  }

  bytes() {
    return this.active ? this.active.bytes() : 0;
  }

  stats() {
    return {
      ...super.stats(),
      active: this.active?.id,
      switches: this.log.length,
      routed: this.routed,
      cutoff: this.cutoff,
      monitorBytes: this.monitor.bytes(),
      calibrated: this.model.calibrated,
    };
  }

  // ---------- selector ----------
  /** Record the finished operation; every checkEvery ops, run the policy. */
  _after(kind, k, tail) {
    this.monitor.record(kind, k, tail);
    this.opIndex++;
    if (++this.sinceCheck >= this.checkEvery) this._check();
  }

  /**
   * Stop counting wall time as operation time (the GUI calls this while it
   * waits for the user or redraws between chunks of a workload).
   */
  pause() {
    if (this.pausedAt === null) this.pausedAt = now();
  }

  resume() {
    if (this.pausedAt === null) return;
    this.periodStart += now() - this.pausedAt;
    this.pausedAt = null;
  }

  /** Routing cutoffs depend on n and on the active engine. O(engines). */
  _updateCutoffs() {
    this.cutoff = this.routing ? this.model.shortCutoff(this.len, this.candidates) : 0;
    this.sumCut = this.routing ? this.model.sumCutoff(this.active.id, this.len) : 0;
  }

  _check() {
    const t = now();
    this.periods.push({ ops: this.sinceCheck, ms: t - this.periodStart });
    this.sinceCheck = 0;
    this._fillMeasuredAfter();

    const snapshot = this.monitor.snapshot();
    const ctx = { current: this.active.id, candidates: this.candidates, snapshot, n: this.len, model: this.model };

    // Regime age: for how many ops has the ACTIVE engine been clearly beaten
    // (by at least minGain) by some candidate? Measuring the age of one
    // particular winner instead is fragile: when two alternatives are close
    // (prefix 54 vs Fenwick 58 ns/op on long sums) the winner flips from
    // check to check and the age never grows (found by X4, Dec 6).
    const { costs, best } = rank(ctx);
    const minGain = this.policy.minGain ?? DEFAULT_POLICY.minGain;
    const beaten = best !== this.active.id && costs[best] <= (1 - minGain) * costs[this.active.id];
    if (!beaten) this.beatenSince = null;
    else if (this.beatenSince === null) this.beatenSince = this.opIndex;
    const d = decide({
      ...ctx,
      opsSinceSwitch: this.opIndex - this.lastSwitchOp,
      window: this.window,
      bestAge: beaten ? this.opIndex - this.beatenSince : 0,
      policy: this.policy,
    });
    d.filtered = this._filtered(snapshot);
    this.lastDecision = d;
    if (d.action === 'switch') this._switchTo(d.to, d);
    this._updateCutoffs();
    this.periodStart = now(); // the rebuild is timed separately, not as op time
  }

  /** Switch BEFORE an operation the active engine cannot do. */
  _ensure(kind, l, r) {
    if (WORK[this.active.id][kind] !== null) return;
    const snap = this.monitor.snapshot();
    let best = null;
    let bestCost = Infinity;
    for (const id of this.candidates) {
      if (WORK[id][kind] === null) continue;
      // price the window as it will be once this operation is added
      const c = this.model.predict(id, snap, this.len) + this.model.opCost(id, kind, this.len, l === undefined ? 1 : r - l + 1, 0);
      if (best === null || c < bestCost) {
        best = id;
        bestCost = c;
      }
    }
    if (best === null) throw new Error(`AutoEngine: no candidate supports ${kind}`);
    const costs = Object.fromEntries(this.candidates.map((id) => [id, this.model.predict(id, snap, this.len)]));
    const what = kind === 'minmax' && this.routing ? `a long min/max (k = ${r - l + 1} > cutoff ${this.cutoff})` : kind;
    this._switchTo(best, {
      filtered: this.candidates.filter((id) => WORK[id][kind] === null).map((id) => ({ id, missing: [kind] })),
      reason: `capability: ${this.active.id} cannot answer ${what}; ${best} is the cheapest engine that can`,
      costs,
      gainPerOp: NaN,
      saving: NaN,
      rebuild: this.model.rebuildCost(this.active.id, best, this.len),
    });
  }

  _switchTo(to, d) {
    const from = this.active.id;
    const snap = this.monitor.snapshot();
    const before = this._measuredNsPerOp();

    const t0 = now();
    const values = this.active.toArray();
    const next = new CORE_ENGINES[to]().build(values, this.active.capacity);
    const rebuildMs = now() - t0;
    this.active = next;
    this._updateCutoffs();

    const entry = {
      op: this.opIndex,
      from,
      to,
      reason: d.reason,
      window: describeSnapshot(snap),
      share: snap.share,
      predictedNs: d.costs, // ns/op of every candidate on the window
      filtered: d.filtered ?? [], // capability filter: [{ id, missing: [kinds] }]
      cutoff: this.cutoff,
      routedSoFar: this.routed,
      predictedGainNsPerOp: d.gainPerOp,
      predictedSavingMs: d.saving / 1e6,
      horizonOps: d.horizon ?? null,
      predictedRebuildMs: d.rebuild / 1e6,
      measuredRebuildMs: rebuildMs,
      measuredBeforeNsPerOp: before,
      measuredAfterNsPerOp: null, // filled after measureOps more ops
      n: this.len,
    };
    this._fillMeasuredAfter(true); // close the previous entry, if still open
    this.log.push(entry);
    this.lastSwitchOp = this.opIndex;
    this.beatenSince = null;
    this.sinceCheck = 0;
    this.periods = [];
    this.periodStart = now();
    if (this.onSwitch) this.onSwitch(entry);
  }

  /** Candidates removed by the capability filter for this window. */
  _filtered(snapshot) {
    const out = [];
    for (const id of this.candidates) {
      const missing = this.model.missing(id, snapshot);
      if (missing.length) out.push({ id, missing });
    }
    return out;
  }

  /** Mean measured ns/op over the last measureOps ops since the last switch (null if none). */
  _measuredNsPerOp() {
    let ops = 0;
    let ms = 0;
    for (let i = this.periods.length - 1; i >= 0 && ops < this.measureOps; i--) {
      ops += this.periods[i].ops;
      ms += this.periods[i].ms;
    }
    return ops ? (ms * 1e6) / ops : null;
  }

  /** Once measureOps ops have run after the latest switch (or the next switch comes), store its measured ns/op. */
  _fillMeasuredAfter(force = false) {
    const last = this.log[this.log.length - 1];
    if (!last || last.measuredAfterNsPerOp !== null) return;
    const ops = this.periods.reduce((s, p) => s + p.ops, 0);
    if (ops >= this.measureOps || (force && ops > 0)) {
      last.measuredAfterNsPerOp = this._measuredNsPerOp();
      last.measuredAfterOps = Math.min(ops, this.measureOps);
    }
  }

  /** Close the latest log entry at the end of a run (fills measured-after from what ran). */
  flushLog() {
    this._fillMeasuredAfter(true);
    return this.log;
  }
}
