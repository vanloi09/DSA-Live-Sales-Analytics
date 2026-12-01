/**
 * NaiveEngine — the exact reference.
 *
 * Idea: store the values in a plain array and loop over l..r on every query.
 * It is obviously correct, so every other engine is checked against it (X1).
 *
 * Complexity (k = r - l + 1):
 *   build      O(n)
 *   pointGet   O(1)
 *   pointSet   O(1)
 *   append     O(1) amortised (O(n) when capacity doubles)
 *   rangeAdd   O(k)
 *   query      O(k)  -> sum, count, min, max, argmax in one pass
 *   toArray    O(n)
 * Memory: capacity x 8 bytes (Float64Array).
 */
import { RangeEngine, grownCapacity } from './RangeEngine.js';
import { makeAgg } from '../core/agg.js';
import { COUNTER } from '../core/counter.js';

export class NaiveEngine extends RangeEngine {
  static id = 'naive';
  static caps = { sum: true, minmax: true, rangeAdd: true };

  build(values, capacity = Math.max(values.length, 1)) {
    this._checkValues(values);
    if (capacity < values.length) throw new RangeError('capacity < values.length');
    this.capacity = capacity;
    this.len = values.length;
    this.a = new Float64Array(capacity);
    this.a.set(values);
    if (COUNTER.on) COUNTER.touched += this.len;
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
    this.a[i] = v;
    if (COUNTER.on) COUNTER.touched += 1;
  }

  append(v) {
    this._checkValue(v);
    if (this.len === this.capacity) this._grow();
    this.a[this.len++] = v;
    if (COUNTER.on) COUNTER.touched += 1;
  }

  rangeAdd(l, r, delta) {
    this._checkRange(l, r);
    this._checkValue(delta);
    const a = this.a;
    for (let i = l; i <= r; i++) a[i] += delta;
    if (COUNTER.on) COUNTER.touched += r - l + 1;
  }

  query(l, r) {
    this._checkRange(l, r);
    const a = this.a;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    let argmax = -1;
    for (let i = l; i <= r; i++) {
      const v = a[i];
      sum += v;
      if (v < min) min = v;
      if (v > max) { // strict ">" keeps the EARLIEST index on ties
        max = v;
        argmax = i;
      }
    }
    if (COUNTER.on) COUNTER.touched += r - l + 1;
    return makeAgg(sum, r - l + 1, min, max, argmax);
  }

  toArray() {
    return Array.from(this.a.subarray(0, this.len));
  }

  bytes() {
    return this.a ? this.a.byteLength : 0;
  }

  _grow() {
    const next = new Float64Array(grownCapacity(this.capacity));
    next.set(this.a.subarray(0, this.len));
    this.a = next;
    this.capacity = next.length;
    this.grows++;
    if (COUNTER.on) COUNTER.touched += this.len;
  }
}
