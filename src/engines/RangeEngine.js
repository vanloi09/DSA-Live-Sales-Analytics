/**
 * RangeEngine — the contract every engine implements.
 *
 * Design rule (proposal review, fix #1): each engine OWNS its data.
 * There is no shared raw array, because keeping one current on
 * rangeAdd(l, r, delta) would cost O(k) and cancel lazy propagation.
 * When the adaptive selector switches engines it calls toArray() on the
 * old engine (O(n)) and build() on the new one (O(n)).
 *
 * All indexes are 0-based, ranges are inclusive [l, r].
 *
 * Capacity is pre-allocated. append() on a full engine doubles capacity
 * and rebuilds in O(n), so appends are amortised O(1) extra.
 */
import { checkIndex, checkRange, checkValue } from '../core/validate.js';

export class RangeEngine {
  /**
   * What the engine can answer. Subclasses override.
   * liveArray: the engine keeps every current value in a plain array, so
   * scan(l, r) is a valid O(k) answer (short-range routing, Extension 1).
   * The segment tree is NOT live (pending lazy tags), nor are the Fenwick
   * trees (they store block sums) — proposal review fix #3.
   */
  static caps = { sum: true, minmax: false, rangeAdd: false, liveArray: false };

  /** Short id used by the registry, GUI and CSV files. */
  static id = 'base';

  constructor() {
    this.len = 0;
    this.capacity = 0;
    this.grows = 0; // how many times append() had to double capacity
  }

  get caps() {
    return this.constructor.caps;
  }

  get id() {
    return this.constructor.id;
  }

  /**
   * Build from a plain array / typed array of integers.
   * @param {ArrayLike<number>} values
   * @param {number} [capacity] defaults to max(values.length, 1)
   */
  build(values, capacity) {
    throw new Error(`${this.id}.build() not implemented`);
  }

  /** Value of slot i. */
  pointGet(i) {
    throw new Error(`${this.id}.pointGet() not implemented`);
  }

  /** Set slot i to v (a correction of one day). */
  pointSet(i, v) {
    throw new Error(`${this.id}.pointSet() not implemented`);
  }

  /** Add a new slot at the end. */
  append(v) {
    throw new Error(`${this.id}.append() not implemented`);
  }

  /** Add delta to every slot in [l, r] (Extension 2). */
  rangeAdd(l, r, delta) {
    throw new Error(`${this.id} does not support rangeAdd`);
  }

  /** Aggregate of [l, r] as an Agg record (see core/agg.js). */
  query(l, r) {
    throw new Error(`${this.id}.query() not implemented`);
  }

  /** Direct O(k) scan of the live value array; only when caps.liveArray. */
  scan(l, r) {
    throw new Error(`${this.id} keeps no live value array to scan`);
  }

  /** Current values as a plain array, length = len. O(n). */
  toArray() {
    throw new Error(`${this.id}.toArray() not implemented`);
  }

  /** Bytes held by the engine's typed arrays (exact structure size). */
  bytes() {
    return 0;
  }

  stats() {
    return {
      engine: this.id,
      len: this.len,
      capacity: this.capacity,
      bytes: this.bytes(),
      grows: this.grows,
    };
  }

  // ---- shared input checks (call at the top of each public method) ----
  _checkIndex(i) {
    checkIndex(i, this.len);
  }

  _checkRange(l, r) {
    checkRange(l, r, this.len);
  }

  _checkValue(v) {
    checkValue(v);
  }

  _checkValues(values) {
    for (let i = 0; i < values.length; i++) checkValue(values[i]);
  }
}

/** Next capacity when an append hits the limit. */
export function grownCapacity(capacity) {
  return Math.max(1, capacity * 2);
}
