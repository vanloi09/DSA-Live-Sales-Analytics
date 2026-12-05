/**
 * FenwickPlainEngine — the classic Binary Indexed Tree (one tree).
 *
 * Idea (1-based tree index j = i + 1):
 *   T[j] = a[j - lowbit(j) + 1 .. j],   lowbit(j) = j & (-j)
 *   prefix(j) walks j -> j - lowbit(j)   (at most log2(n) + 1 cells)
 *   add(j, d) walks j -> j + lowbit(j)   (at most log2(n) + 1 cells)
 *   sum(l, r) = prefix(r + 1) - prefix(l)
 *
 * It stores ONLY the n + 1 tree cells (no copy of the values), which is the
 * whole point of a Fenwick tree: the smallest dynamic range-sum index.
 * Used as the X2/X3 point-update baseline next to the two-BIT FenwickEngine.
 *
 * rangeAdd has no O(log n) form with a single tree, so it picks the cheaper
 * of two fallbacks:
 *   k point adds        O(k log n)   when k * log2(n) < n
 *   unbuild + rebuild   O(n)         otherwise (values recovered in place)
 *
 * Complexity (k = r - l + 1):
 *   build      O(n)   (linear "push to parent" build, not n log n)
 *   pointGet   O(log n)   (prefix(i + 1) - prefix(i))
 *   pointSet   O(log n)
 *   append     O(log n), amortised O(1) extra for capacity doubling
 *   rangeAdd   O(min(k log n, n))
 *   query      O(log n)   -> sum and count only
 *   toArray    O(n)
 * Memory: (capacity + 1) x 8 bytes.
 */
import { RangeEngine, grownCapacity } from './RangeEngine.js';
import { makeAgg } from '../core/agg.js';
import { COUNTER } from '../core/counter.js';

export class FenwickPlainEngine extends RangeEngine {
  static id = 'fenwickPlain';
  static caps = { sum: true, minmax: false, rangeAdd: true };

  build(values, capacity = Math.max(values.length, 1)) {
    this._checkValues(values);
    if (capacity < values.length) throw new RangeError('capacity < values.length');
    this.capacity = capacity;
    this.len = values.length;
    this.T = new Float64Array(capacity + 1);
    for (let i = 0; i < this.len; i++) this.T[i + 1] = values[i];
    linearBuild(this.T, capacity);
    if (COUNTER.on) COUNTER.touched += this.len;
    return this;
  }

  pointGet(i) {
    this._checkIndex(i);
    return prefix(this.T, i + 1) - prefix(this.T, i);
  }

  pointSet(i, v) {
    this._checkIndex(i);
    this._checkValue(v);
    const delta = v - (prefix(this.T, i + 1) - prefix(this.T, i));
    if (delta !== 0) add(this.T, this.capacity, i + 1, delta);
  }

  append(v) {
    this._checkValue(v);
    if (this.len === this.capacity) this._grow();
    // Slot len is still 0 in the tree, so "set" = "add v".
    add(this.T, this.capacity, this.len + 1, v);
    this.len++;
  }

  rangeAdd(l, r, delta) {
    this._checkRange(l, r);
    this._checkValue(delta);
    if (delta === 0) return;
    const k = r - l + 1;
    if (k * Math.log2(this.capacity + 1) < this.capacity) {
      for (let j = l + 1; j <= r + 1; j++) add(this.T, this.capacity, j, delta);
    } else {
      const T = this.T;
      linearUnbuild(T, this.capacity); // T[1..n] now holds the raw values
      for (let j = l + 1; j <= r + 1; j++) T[j] += delta;
      linearBuild(T, this.capacity);
      if (COUNTER.on) COUNTER.touched += k;
    }
  }

  query(l, r) {
    this._checkRange(l, r);
    return makeAgg(prefix(this.T, r + 1) - prefix(this.T, l), r - l + 1);
  }

  toArray() {
    const copy = this.T.slice();
    linearUnbuild(copy, this.capacity);
    return Array.from(copy.subarray(1, this.len + 1));
  }

  bytes() {
    return this.T ? this.T.byteLength : 0;
  }

  _grow() {
    const values = this.toArray();
    this.build(values, grownCapacity(this.capacity));
    this.grows++;
  }
}

// ---------- shared Fenwick helpers (also used by FenwickEngine) ----------

/** Sum of tree positions 1..j. O(log n). */
export function prefix(T, j) {
  let s = 0;
  let steps = 0;
  const tr = COUNTER.on ? COUNTER.trace : null;
  while (j > 0) {
    s += T[j];
    if (tr) tr.push(j);
    j -= j & -j;
    steps++;
  }
  if (COUNTER.on) COUNTER.touched += steps;
  return s;
}

/** Add d at tree position j (1-based) and every cell that covers it. O(log n). */
export function add(T, size, j, d) {
  let steps = 0;
  const tr = COUNTER.on ? COUNTER.trace : null;
  while (j <= size) {
    T[j] += d;
    if (tr) tr.push(j);
    j += j & -j;
    steps++;
  }
  if (COUNTER.on) COUNTER.touched += steps;
}

/**
 * In place: raw values in T[1..size] -> Fenwick tree. O(n).
 * Each cell, once final, pushes its total to its parent j + lowbit(j).
 */
export function linearBuild(T, size) {
  for (let j = 1; j <= size; j++) {
    const p = j + (j & -j);
    if (p <= size) T[p] += T[j];
  }
  if (COUNTER.on) COUNTER.touched += size;
}

/**
 * Exact inverse of linearBuild: Fenwick tree -> raw values. O(n).
 * Walking j downwards undoes the pushes in reverse order.
 */
export function linearUnbuild(T, size) {
  for (let j = size; j >= 1; j--) {
    const p = j + (j & -j);
    if (p <= size) T[p] -= T[j];
  }
  if (COUNTER.on) COUNTER.touched += size;
}
