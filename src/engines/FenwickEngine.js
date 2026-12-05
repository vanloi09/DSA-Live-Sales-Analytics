/**
 * FenwickEngine — two Binary Indexed Trees: range add AND range sum in O(log n).
 *
 * Idea (1-based positions p = i + 1, a[p] = 0 for p > len):
 *   difference array  d[p] = a[p] - a[p-1]
 *   B1 = Fenwick tree over d[p]
 *   B2 = Fenwick tree over d[p] * (p - 1)
 *
 *   a[p]           = prefix_B1(p)
 *   a[1] + .. a[p] = prefix_B1(p) * p - prefix_B2(p)
 *
 * rangeAdd(L..R, delta) changes the difference array in only two places,
 * d[L] += delta and d[R+1] -= delta, so it is four O(log n) tree walks:
 *   B1: +delta at L,             -delta at R+1
 *   B2: +delta*(L-1) at L,       -delta*R at R+1
 * A point correction is rangeAdd(i, i, v - old). An append is a point
 * correction of the first inactive slot (its value is 0 because the
 * difference array already "closes" at len + 1).
 *
 * Precision: |d[p] * (p - 1)| <= 2e9 * 1e6 = 2e15 < 2^53, so every tree cell
 * and every prefix stays an exact integer up to the 1,000,000-slot stress size.
 *
 * Complexity (k = r - l + 1):
 *   build      O(n)
 *   pointGet   O(log n)   (one prefix walk on B1)
 *   pointSet   O(log n)
 *   append     O(log n), amortised O(1) extra for capacity doubling
 *   rangeAdd   O(log n)   independent of k
 *   query      O(log n)   -> sum and count only (min/max are not invertible)
 *   toArray    O(n)
 * Memory: 2 x (capacity + 1) x 8 bytes.
 */
import { RangeEngine, grownCapacity } from './RangeEngine.js';
import { makeAgg } from '../core/agg.js';
import { COUNTER } from '../core/counter.js';
import { prefix, add, linearBuild, linearUnbuild } from './FenwickPlainEngine.js';

export class FenwickEngine extends RangeEngine {
  static id = 'fenwick';
  static caps = { sum: true, minmax: false, rangeAdd: true };

  build(values, capacity = Math.max(values.length, 1)) {
    this._checkValues(values);
    if (capacity < values.length) throw new RangeError('capacity < values.length');
    this.capacity = capacity;
    this.len = values.length;
    const B1 = new Float64Array(capacity + 1);
    const B2 = new Float64Array(capacity + 1);
    let prev = 0;
    // p runs one past len so d[len + 1] = -a[len] closes the active part.
    const last = Math.min(this.len + 1, capacity);
    for (let p = 1; p <= last; p++) {
      const cur = p <= this.len ? values[p - 1] : 0;
      const d = cur - prev;
      B1[p] = d;
      B2[p] = d * (p - 1);
      prev = cur;
    }
    linearBuild(B1, capacity);
    linearBuild(B2, capacity);
    this.B1 = B1;
    this.B2 = B2;
    return this;
  }

  pointGet(i) {
    this._checkIndex(i);
    return prefix(this.B1, i + 1);
  }

  pointSet(i, v) {
    this._checkIndex(i);
    this._checkValue(v);
    if (COUNTER.on && COUNTER.trace) COUNTER.trace.push(`B1:${i + 1}`); // read the old value
    const delta = v - prefix(this.B1, i + 1);
    if (delta !== 0) this._addRange(i + 1, i + 1, delta);
  }

  append(v) {
    this._checkValue(v);
    if (this.len === this.capacity) this._grow();
    if (v !== 0) this._addRange(this.len + 1, this.len + 1, v);
    this.len++;
  }

  rangeAdd(l, r, delta) {
    this._checkRange(l, r);
    this._checkValue(delta);
    if (delta !== 0) this._addRange(l + 1, r + 1, delta);
  }

  query(l, r) {
    this._checkRange(l, r);
    return makeAgg(this._prefixSum(r + 1) - this._prefixSum(l), r - l + 1);
  }

  toArray() {
    const d = this.B1.slice();
    linearUnbuild(d, this.capacity); // d[p] = a[p] - a[p-1]
    const out = new Array(this.len);
    let run = 0;
    for (let p = 1; p <= this.len; p++) {
      run += d[p];
      out[p - 1] = run;
    }
    return out;
  }

  bytes() {
    return (this.B1 ? this.B1.byteLength : 0) + (this.B2 ? this.B2.byteLength : 0);
  }

  /** a[1] + ... + a[p]. O(log n). */
  _prefixSum(p) {
    if (p === 0) return 0;
    const tr = COUNTER.on ? COUNTER.trace : null;
    if (tr) tr.push(`B1:${p}`);
    const b1 = prefix(this.B1, p);
    if (tr) tr.push(`B2:${p}`);
    return b1 * p - prefix(this.B2, p);
  }

  /** 1-based inclusive [L, R]. Four O(log n) walks; R + 1 > capacity is skipped by add(). */
  _addRange(L, R, delta) {
    const n = this.capacity;
    const tr = COUNTER.on ? COUNTER.trace : null; // GUI update trace only
    if (tr) tr.push(`B1@${L}`);
    add(this.B1, n, L, delta);
    if (tr) tr.push(`B1@${R + 1}`);
    add(this.B1, n, R + 1, -delta);
    if (tr) tr.push(`B2@${L}`);
    add(this.B2, n, L, delta * (L - 1));
    if (tr) tr.push(`B2@${R + 1}`);
    add(this.B2, n, R + 1, -delta * R);
  }

  _grow() {
    const values = this.toArray();
    this.build(values, grownCapacity(this.capacity));
    this.grows++;
  }
}
