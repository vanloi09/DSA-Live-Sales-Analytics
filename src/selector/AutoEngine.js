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
import { decide, rank } from './SwitchPolicy.js';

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
    this.bestId = null; // cheapest engine at the last check
    this.bestSince = 0; // op index since which it has stayed cheapest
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
    const kind = needMinMax ? 'minmax' : 'query';
    this._checkRange(l, r); // reject bad input before any switch
    if (needMinMax) this._ensure('minmax', l, r);
    const res = this.active.query(l, r);
    this._after(kind, r - l + 1, 0);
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

  _check() {
    const t = now();
    this.periods.push({ ops: this.sinceCheck, ms: t - this.periodStart });
    this.sinceCheck = 0;
    this._fillMeasuredAfter();

    const snapshot = this.monitor.snapshot();
    const ctx = { current: this.active.id, candidates: this.candidates, snapshot, n: this.len, model: this.model };

    // regime age: for how many ops has the same engine been the cheapest?
    const { best } = rank(ctx);
    if (best !== this.bestId) {
      this.bestId = best;
      this.bestSince = this.opIndex;
    }
    const d = decide({
      ...ctx,
      opsSinceSwitch: this.opIndex - this.lastSwitchOp,
      window: this.window,
      bestAge: this.opIndex - this.bestSince,
      policy: this.policy,
    });
    this.lastDecision = d;
    if (d.action === 'switch') this._switchTo(d.to, d);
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
    this._switchTo(best, {
      reason: `capability: ${this.active.id} cannot answer ${kind}; ${best} is the cheapest engine that can`,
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

    const entry = {
      op: this.opIndex,
      from,
      to,
      reason: d.reason,
      window: describeSnapshot(snap),
      share: snap.share,
      predictedNs: d.costs, // ns/op of every candidate on the window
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
    this.sinceCheck = 0;
    this.periods = [];
    this.periodStart = now();
    if (this.onSwitch) this.onSwitch(entry);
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
