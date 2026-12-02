/**
 * SparseTableEngine — O(1) min/max, built for STATIC data (Extension 3 baseline).
 *
 * Idea: for every level k and start j, store the index of the minimum and
 * of the maximum of the block [j, j + 2^k - 1]:
 *
 *   MX[k][j] = better(MX[k-1][j], MX[k-1][j + 2^(k-1)])
 *
 * A query [l, r] with k = floor(log2(r - l + 1)) covers the range with two
 * overlapping blocks, [l, l + 2^k - 1] and [r - 2^k + 1, r]. Overlap is
 * harmless because min and max are idempotent (max(x, x) = x). Sum is NOT
 * idempotent, so sums come from a prefix array P instead (O(1) as well).
 *
 * Tie rule: on equal maxima the left block wins. The left block starts at l,
 * so if the overall maximum occurs in it, its earliest occurrence is there.
 * Level 0 is not stored (the block [j, j] is just j).
 *
 * Updates are the weak point. A change at slot p only invalidates the blocks
 * that contain p: at level k those are starts j in [p - 2^k + 1, p], i.e.
 * 2^k entries. Recomputing just those, level by level, costs
 * sum_k 2^k ~ 2n, so a point update is O(n) rather than the O(n log n) of a
 * full rebuild. The prefix array also shifts, O(n - p).
 * An append only adds ONE new block per level: O(log n).
 *
 * Complexity (k = r - l + 1, L = floor(log2 n) + 1 levels):
 *   build      O(n log n)
 *   pointGet   O(1)
 *   pointSet   O(n)           (localised table repair + prefix shift)
 *   append     O(log n), plus an O(n log n) rebuild when capacity doubles
 *   rangeAdd   O(k log n + n)
 *   query      O(1)           -> sum, count, min, max, argmax
 *   toArray    O(n)
 * Memory: capacity x (8 values + 8 prefix + 2 x 4 x (L - 1) index tables)
 *         about 14.4 MB at capacity 100,000 (L = 17).
 */
import { RangeEngine, grownCapacity } from './RangeEngine.js';
import { makeAgg } from '../core/agg.js';
import { COUNTER } from '../core/counter.js';

/** floor(log2(x)) for 1 <= x < 2^31, O(1). */
const log2floor = (x) => 31 - Math.clz32(x);

export class SparseTableEngine extends RangeEngine {
  static id = 'sparse';
  // rangeAdd is supported but costs O(n + k log n); the cost model prices it.
  static caps = { sum: true, minmax: true, rangeAdd: true };

  build(values, capacity = Math.max(values.length, 1)) {
    this._checkValues(values);
    if (capacity < values.length) throw new RangeError('capacity < values.length');
    this.capacity = capacity;
    this.len = values.length;
    this.a = new Float64Array(capacity);
    this.a.set(values);
    this.P = new Float64Array(capacity + 1);
    this.levels = log2floor(capacity) + 1;
    this.MN = [null]; // level 0 implicit
    this.MX = [null];
    for (let k = 1; k < this.levels; k++) {
      this.MN.push(new Int32Array(capacity));
      this.MX.push(new Int32Array(capacity));
    }
    this._prefixFrom(0);
    if (this.len > 0) this._repair(0, this.len - 1);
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
    if (this.a[i] === v) return;
    this.a[i] = v;
    this._prefixFrom(i);
    this._repair(i, i);
  }

  append(v) {
    this._checkValue(v);
    if (this.len === this.capacity) this._grow();
    const i = this.len;
    this.a[i] = v;
    this.P[i + 1] = this.P[i] + v;
    this.len++;
    this._repair(i, i); // one new block per level
  }

  rangeAdd(l, r, delta) {
    this._checkRange(l, r);
    this._checkValue(delta);
    if (delta === 0) return;
    for (let i = l; i <= r; i++) this.a[i] += delta;
    if (COUNTER.on) COUNTER.touched += r - l + 1;
    this._prefixFrom(l);
    this._repair(l, r);
  }

  query(l, r) {
    this._checkRange(l, r);
    const a = this.a;
    const sum = this.P[r + 1] - this.P[l];
    if (l === r) {
      if (COUNTER.on) COUNTER.touched += 3;
      return makeAgg(sum, 1, a[l], a[l], l);
    }
    const k = log2floor(r - l + 1);
    const j2 = r - (1 << k) + 1;
    const n1 = this.MN[k][l];
    const n2 = this.MN[k][j2];
    const x1 = this.MX[k][l];
    const x2 = this.MX[k][j2];
    if (COUNTER.on) COUNTER.touched += 6;
    const min = a[n1] <= a[n2] ? a[n1] : a[n2];
    const argmax = a[x1] >= a[x2] ? x1 : x2; // left block wins ties
    return makeAgg(sum, r - l + 1, min, a[argmax], argmax);
  }

  toArray() {
    return Array.from(this.a.subarray(0, this.len));
  }

  bytes() {
    if (!this.a) return 0;
    let b = this.a.byteLength + this.P.byteLength;
    for (let k = 1; k < this.levels; k++) b += this.MN[k].byteLength + this.MX[k].byteLength;
    return b;
  }

  /** P[from+1 .. len] from a[]. O(len - from). */
  _prefixFrom(from) {
    const a = this.a;
    const P = this.P;
    if (from === 0) P[0] = 0;
    for (let i = from; i < this.len; i++) P[i + 1] = P[i] + a[i];
    if (COUNTER.on) COUNTER.touched += this.len - from;
  }

  /**
   * Recompute every block that contains a slot in [lo, hi], level by level
   * (level k reads level k-1, which is already repaired).
   * Blocks at level k: starts j in [lo - 2^k + 1, hi] that fit inside len.
   */
  _repair(lo, hi) {
    const a = this.a;
    let work = 0;
    for (let k = 1; k < this.levels; k++) {
      const size = 1 << k;
      const half = size >> 1;
      const from = Math.max(0, lo - size + 1);
      const to = Math.min(hi, this.len - size);
      if (from > to) {
        if (this.len < size) break; // higher levels have no blocks yet
        continue;
      }
      const MNk = this.MN[k];
      const MXk = this.MX[k];
      if (k === 1) {
        for (let j = from; j <= to; j++) {
          MNk[j] = a[j] <= a[j + 1] ? j : j + 1;
          MXk[j] = a[j] >= a[j + 1] ? j : j + 1;
        }
      } else {
        const MNp = this.MN[k - 1];
        const MXp = this.MX[k - 1];
        for (let j = from; j <= to; j++) {
          const n1 = MNp[j];
          const n2 = MNp[j + half];
          MNk[j] = a[n1] <= a[n2] ? n1 : n2;
          const x1 = MXp[j];
          const x2 = MXp[j + half];
          MXk[j] = a[x1] >= a[x2] ? x1 : x2;
        }
      }
      work += to - from + 1;
    }
    if (COUNTER.on) COUNTER.touched += work;
  }

  _grow() {
    const values = this.toArray();
    this.build(values, grownCapacity(this.capacity));
    this.grows++;
  }
}
