/**
 * SqrtEngine: square-root decomposition (min/max baseline, supports range add).
 *
 * Idea: cut the slots into blocks of B = ceil(sqrt(capacity)) slots. Each
 * block keeps a summary {sum, min, max, argmax} and a lazy add LZ[b].
 * The true value of slot i in block b is a[i] + LZ[b].
 *
 *   query [l, r]    scan the two partial end blocks slot by slot,
 *                   merge the summaries of the full blocks in between
 *                   -> at most 2B + n/B steps = O(sqrt n)
 *   rangeAdd        partial end blocks: change a[i], recompute the block O(B);
 *                   full blocks: LZ[b] += delta and shift the summary in O(1)
 *   pointSet        change a[i], recompute its block, O(B)
 *                   (min/max are not invertible, so the block must be rescanned)
 *   append          the new slot is the last of its block, so the summary is
 *                   updated in O(1) (a later index never wins a max tie)
 *
 * A "full" block is one whose whole physical span lies inside [l, r];
 * since r < len, such a block is entirely active, so LZ never sits on a
 * block that still has empty slots.
 *
 * Complexity (k = r - l + 1):
 *   build      O(n)
 *   pointGet   O(1)
 *   pointSet   O(sqrt n)
 *   append     O(1), amortised O(1) extra for capacity doubling
 *   rangeAdd   O(sqrt n)
 *   query      O(sqrt n)   -> sum, count, min, max, argmax
 *   toArray    O(n)
 * Memory: capacity x 8 + (n / B) x (8 + 8 + 8 + 4 + 8) bytes
 *         (about 0.81 MB at capacity 100,000).
 */
import { RangeEngine, grownCapacity } from './RangeEngine.js';
import { makeAgg } from '../core/agg.js';
import { COUNTER } from '../core/counter.js';

export class SqrtEngine extends RangeEngine {
  static id = 'sqrt';
  static caps = { sum: true, minmax: true, rangeAdd: true };

  build(values, capacity = Math.max(values.length, 1)) {
    this._checkValues(values);
    if (capacity < values.length) throw new RangeError('capacity < values.length');
    this.capacity = capacity;
    this.len = values.length;
    this.B = Math.max(1, Math.ceil(Math.sqrt(capacity)));
    this.nb = Math.ceil(capacity / this.B);
    this.a = new Float64Array(capacity);
    this.a.set(values);
    this.BS = new Float64Array(this.nb);
    this.BMN = new Float64Array(this.nb);
    this.BMX = new Float64Array(this.nb);
    this.BAM = new Int32Array(this.nb);
    this.LZ = new Float64Array(this.nb);
    for (let b = 0; b < this.nb; b++) this._recompute(b);
    return this;
  }

  pointGet(i) {
    this._checkIndex(i);
    if (COUNTER.on) COUNTER.touched += 1;
    return this.a[i] + this.LZ[(i / this.B) | 0];
  }

  pointSet(i, v) {
    this._checkIndex(i);
    this._checkValue(v);
    const b = (i / this.B) | 0;
    this.a[i] = v - this.LZ[b];
    this._recompute(b);
  }

  append(v) {
    this._checkValue(v);
    if (this.len === this.capacity) this._grow();
    const i = this.len;
    const b = (i / this.B) | 0;
    this.a[i] = v - this.LZ[b]; // LZ[b] is 0 here (block not full), kept for safety
    this.len++;
    this.BS[b] += v;
    if (v < this.BMN[b]) this.BMN[b] = v;
    if (v > this.BMX[b]) {
      // strict: an earlier slot keeps the tie
      this.BMX[b] = v;
      this.BAM[b] = i;
    }
    if (COUNTER.on) COUNTER.touched += 2;
  }

  rangeAdd(l, r, delta) {
    this._checkRange(l, r);
    this._checkValue(delta);
    if (delta === 0) return;
    const B = this.B;
    const bl = (l / B) | 0;
    const br = (r / B) | 0;
    if (bl === br) {
      this._addSlots(l, r, delta);
      this._recompute(bl);
      return;
    }
    this._addSlots(l, (bl + 1) * B - 1, delta);
    this._recompute(bl);
    for (let b = bl + 1; b < br; b++) {
      this.LZ[b] += delta;
      this.BS[b] += delta * B;
      this.BMN[b] += delta;
      this.BMX[b] += delta;
    }
    if (COUNTER.on) COUNTER.touched += Math.max(0, br - bl - 1);
    this._addSlots(br * B, r, delta);
    this._recompute(br);
  }

  query(l, r) {
    this._checkRange(l, r);
    const B = this.B;
    const bl = (l / B) | 0;
    const br = (r / B) | 0;
    this._qS = 0;
    this._qMN = Infinity;
    this._qMX = -Infinity;
    this._qAM = -1;
    if (bl === br) {
      this._scan(l, r, bl);
    } else {
      this._scan(l, (bl + 1) * B - 1, bl);
      for (let b = bl + 1; b < br; b++) {
        this._qS += this.BS[b];
        if (this.BMN[b] < this._qMN) this._qMN = this.BMN[b];
        if (this.BMX[b] > this._qMX) {
          this._qMX = this.BMX[b];
          this._qAM = this.BAM[b];
        }
      }
      if (COUNTER.on) COUNTER.touched += Math.max(0, br - bl - 1);
      this._scan(br * B, r, br);
    }
    return makeAgg(this._qS, r - l + 1, this._qMN, this._qMX, this._qAM);
  }

  toArray() {
    const out = new Array(this.len);
    for (let i = 0; i < this.len; i++) out[i] = this.a[i] + this.LZ[(i / this.B) | 0];
    return out;
  }

  bytes() {
    if (!this.a) return 0;
    return this.a.byteLength + this.BS.byteLength + this.BMN.byteLength + this.BMX.byteLength + this.BAM.byteLength + this.LZ.byteLength;
  }

  // ---------------- helpers ----------------

  _addSlots(from, to, delta) {
    const a = this.a;
    for (let i = from; i <= to; i++) a[i] += delta;
    if (COUNTER.on) COUNTER.touched += to - from + 1;
  }

  /** Fold true values of slots [from, to] (all in block b) into the _q* accumulator. */
  _scan(from, to, b) {
    const a = this.a;
    const lz = this.LZ[b];
    for (let i = from; i <= to; i++) {
      const v = a[i] + lz;
      this._qS += v;
      if (v < this._qMN) this._qMN = v;
      if (v > this._qMX) {
        this._qMX = v;
        this._qAM = i;
      }
    }
    if (COUNTER.on) COUNTER.touched += to - from + 1;
  }

  /** Rebuild the summary of block b from its active slots. O(B). */
  _recompute(b) {
    const a = this.a;
    const lz = this.LZ[b];
    const start = b * this.B;
    const end = Math.min(start + this.B, this.len); // exclusive
    let s = 0;
    let mn = Infinity;
    let mx = -Infinity;
    let am = -1;
    for (let i = start; i < end; i++) {
      const v = a[i] + lz;
      s += v;
      if (v < mn) mn = v;
      if (v > mx) {
        mx = v;
        am = i;
      }
    }
    this.BS[b] = s;
    this.BMN[b] = mn;
    this.BMX[b] = mx;
    this.BAM[b] = am;
    if (COUNTER.on) COUNTER.touched += Math.max(0, end - start);
  }

  _grow() {
    const values = this.toArray();
    this.build(values, grownCapacity(this.capacity));
    this.grows++;
  }
}
