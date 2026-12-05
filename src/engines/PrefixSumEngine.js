/**
 * PrefixSumEngine — O(1) range sums, expensive edits.
 *
 * Idea: P[0] = 0 and P[i] = a[0] + ... + a[i-1], so
 *       sum(l, r) = P[r + 1] - P[l].
 * A correction at slot i shifts every later prefix, so it costs O(n - i).
 *
 * The engine also keeps the value array a[] (n numbers): pointGet and
 * toArray need it, and it lets short ranges be scanned directly
 * (short-range routing in Extension 1).
 *
 * Complexity (k = r - l + 1):
 *   build      O(n)
 *   pointGet   O(1)
 *   pointSet   O(n - i)
 *   append     O(1) amortised (only P[len + 1] is new)
 *   rangeAdd   O(n - l)  (a[l..r] += delta, then every prefix after l shifts)
 *   query      O(1)      -> sum and count only (min/max not supported)
 *   scan       O(k)      -> full Agg from a[] (short-range routing, E1)
 *   toArray    O(n)
 * Memory: (capacity + capacity + 1) x 8 bytes.
 */
import { RangeEngine, grownCapacity } from './RangeEngine.js';
import { makeAgg, scanAgg } from '../core/agg.js';
import { COUNTER } from '../core/counter.js';

export class PrefixSumEngine extends RangeEngine {
  static id = 'prefix';
  // rangeAdd is supported but costs O(n); the cost model prices it.
  // liveArray: a[] is always current, so short ranges can be scanned (E1 routing).
  static caps = { sum: true, minmax: false, rangeAdd: true, liveArray: true };

  build(values, capacity = Math.max(values.length, 1)) {
    this._checkValues(values);
    if (capacity < values.length) throw new RangeError('capacity < values.length');
    this.capacity = capacity;
    this.len = values.length;
    this.a = new Float64Array(capacity);
    this.a.set(values);
    this.P = new Float64Array(capacity + 1);
    this._rebuildFrom(0);
    return this;
  }

  pointGet(i) {
    this._checkIndex(i);
    if (COUNTER.on) COUNTER.touched += 1;
    return this.a[i];
  }

  pointSet(i, v) {
    this._checkIndex(i);
    this._checkValue(v);
    const delta = v - this.a[i];
    this.a[i] = v;
    if (delta === 0) {
      if (COUNTER.on) COUNTER.touched += 1;
      return;
    }
    const P = this.P;
    for (let j = i + 1; j <= this.len; j++) P[j] += delta;
    if (COUNTER.on) COUNTER.touched += 1 + (this.len - i);
  }

  append(v) {
    this._checkValue(v);
    if (this.len === this.capacity) this._grow();
    this.a[this.len] = v;
    this.P[this.len + 1] = this.P[this.len] + v;
    this.len++;
    if (COUNTER.on) COUNTER.touched += 2;
  }

  rangeAdd(l, r, delta) {
    this._checkRange(l, r);
    this._checkValue(delta);
    const a = this.a;
    const P = this.P;
    // a[l..r] += delta
    for (let i = l; i <= r; i++) a[i] += delta;
    // P[j] gains delta * (number of edited slots before j)
    for (let j = l + 1; j <= this.len; j++) {
      const covered = Math.min(j, r + 1) - l;
      P[j] += delta * covered;
    }
    if (COUNTER.on) COUNTER.touched += (r - l + 1) + (this.len - l);
  }

  query(l, r) {
    this._checkRange(l, r);
    if (COUNTER.on) COUNTER.touched += 2;
    return makeAgg(this.P[r + 1] - this.P[l], r - l + 1);
  }

  /**
   * Short-range routing (Extension 1): scan a[l..r] directly, O(k).
   * Gives min/max/argmax as well, so AutoEngine can answer a SHORT min/max
   * query on prefix without an O(n) switch to an engine that supports it.
   */
  scan(l, r) {
    this._checkRange(l, r);
    return scanAgg(this.a, l, r);
  }

  toArray() {
    return Array.from(this.a.subarray(0, this.len));
  }

  bytes() {
    return (this.a ? this.a.byteLength : 0) + (this.P ? this.P.byteLength : 0);
  }

  /** Recompute P[from+1 .. len] from a[]. O(len - from). */
  _rebuildFrom(from) {
    const a = this.a;
    const P = this.P;
    if (from === 0) P[0] = 0;
    for (let i = from; i < this.len; i++) P[i + 1] = P[i] + a[i];
    if (COUNTER.on) COUNTER.touched += this.len - from;
  }

  _grow() {
    const cap = grownCapacity(this.capacity);
    const a = new Float64Array(cap);
    a.set(this.a.subarray(0, this.len));
    const P = new Float64Array(cap + 1);
    P.set(this.P.subarray(0, this.len + 1));
    this.a = a;
    this.P = P;
    this.capacity = cap;
    this.grows++;
    if (COUNTER.on) COUNTER.touched += 2 * this.len + 1;
  }
}
