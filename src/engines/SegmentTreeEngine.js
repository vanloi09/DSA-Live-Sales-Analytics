/**
 * SegmentTreeEngine — lazy propagation + multi-aggregate nodes.
 * The only engine that is O(log n) for EVERY operation (Extensions 2 and 3).
 *
 * Layout: recursive tree over slots [0, capacity - 1], node 1 is the root,
 * children of node x are 2x and 2x + 1. Each node stores, in parallel typed
 * arrays (structure of arrays, no objects per node):
 *
 *   S[x]   sum of its segment          MN[x] minimum
 *   MX[x]  maximum                     AM[x] index of the maximum (earliest on ties)
 *   LZ[x]  pending "add delta" not yet pushed to the children
 *
 * Slots >= len are inactive and hold the identity (sum 0, min +inf,
 * max -inf, argmax -1), so append() is just a point set on slot len.
 *
 * Lazy rule: a node fully inside [l, r] takes the add itself
 *   S += delta * length,  MN += delta,  MX += delta  (argmax does not move),
 * and records delta in LZ. The children are updated only when a later
 * operation has to go below that node (push). A fully-covered node only
 * contains active slots, because [l, r] is always inside [0, len - 1].
 *
 * Merge (left segment first): sum adds, min/max compare, and on equal
 * maxima the LEFT argmax wins -> earliest day, same rule as core/agg.js.
 *
 * Complexity (k = r - l + 1):
 *   build      O(n)
 *   pointGet   O(log n)
 *   pointSet   O(log n)
 *   append     O(log n), amortised O(1) extra for capacity doubling
 *   rangeAdd   O(log n)   (at most 4 nodes per level)
 *   query      O(log n)   -> sum, count, min, max, argmax together
 *   toArray    O(n)
 * Trace (GUI only): with COUNTER.trace set, every visited node id is pushed
 * (pushes of a lazy tag add the two children), for the tree view.
 *
 * Memory: 2 x nextPow2(capacity) nodes x (8 + 8 + 8 + 4 + 8) = 36 bytes per node
 *         (about 9.4 MB at capacity 100,000).
 */
import { RangeEngine, grownCapacity } from './RangeEngine.js';
import { makeAgg } from '../core/agg.js';
import { COUNTER } from '../core/counter.js';

function nextPow2(n) {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

export class SegmentTreeEngine extends RangeEngine {
  static id = 'segtree';
  static caps = { sum: true, minmax: true, rangeAdd: true };

  build(values, capacity = Math.max(values.length, 1)) {
    this._checkValues(values);
    if (capacity < values.length) throw new RangeError('capacity < values.length');
    this.capacity = capacity;
    this.len = values.length;
    const nodes = 2 * nextPow2(capacity);
    this.S = new Float64Array(nodes);
    this.MN = new Float64Array(nodes);
    this.MX = new Float64Array(nodes);
    this.AM = new Int32Array(nodes);
    this.LZ = new Float64Array(nodes);
    this._values = values; // only during build
    this._build(1, 0, capacity - 1);
    this._values = null;
    return this;
  }

  pointGet(i) {
    this._checkIndex(i);
    // Walk root -> leaf, adding the pending tags of the ancestors (no mutation).
    let x = 1;
    let lo = 0;
    let hi = this.capacity - 1;
    let pending = 0;
    let steps = 1;
    while (lo < hi) {
      pending += this.LZ[x];
      const mid = (lo + hi) >> 1;
      if (i <= mid) {
        x = 2 * x;
        hi = mid;
      } else {
        x = 2 * x + 1;
        lo = mid + 1;
      }
      steps++;
    }
    if (COUNTER.on) COUNTER.touched += steps;
    return this.S[x] + pending;
  }

  pointSet(i, v) {
    this._checkIndex(i);
    this._checkValue(v);
    this._set(1, 0, this.capacity - 1, i, v);
  }

  append(v) {
    this._checkValue(v);
    if (this.len === this.capacity) this._grow();
    this._set(1, 0, this.capacity - 1, this.len, v);
    this.len++;
  }

  rangeAdd(l, r, delta) {
    this._checkRange(l, r);
    this._checkValue(delta);
    if (delta !== 0) this._add(1, 0, this.capacity - 1, l, r, delta);
  }

  query(l, r) {
    this._checkRange(l, r);
    this._qS = 0;
    this._qMN = Infinity;
    this._qMX = -Infinity;
    this._qAM = -1;
    this._query(1, 0, this.capacity - 1, l, r);
    return makeAgg(this._qS, r - l + 1, this._qMN, this._qMX, this._qAM);
  }

  toArray() {
    const out = new Array(this.len);
    this._collect(1, 0, this.capacity - 1, 0, out);
    return out;
  }

  bytes() {
    if (!this.S) return 0;
    return this.S.byteLength + this.MN.byteLength + this.MX.byteLength + this.AM.byteLength + this.LZ.byteLength;
  }

  // ---------------- recursive helpers ----------------

  _leaf(x, i, v) {
    this.S[x] = v;
    this.MN[x] = v;
    this.MX[x] = v;
    this.AM[x] = i;
  }

  _empty(x) {
    this.S[x] = 0;
    this.MN[x] = Infinity;
    this.MX[x] = -Infinity;
    this.AM[x] = -1;
  }

  /** Recompute node x from its two children. O(1). */
  _pull(x) {
    const a = 2 * x;
    const b = a + 1;
    this.S[x] = this.S[a] + this.S[b];
    this.MN[x] = this.MN[a] < this.MN[b] ? this.MN[a] : this.MN[b];
    if (this.MX[a] >= this.MX[b]) {
      // ">=": left wins ties -> earliest index
      this.MX[x] = this.MX[a];
      this.AM[x] = this.AM[a];
    } else {
      this.MX[x] = this.MX[b];
      this.AM[x] = this.AM[b];
    }
  }

  /** Add d to the whole segment of node x (all slots active). O(1). */
  _apply(x, lo, hi, d) {
    this.S[x] += d * (hi - lo + 1);
    this.MN[x] += d;
    this.MX[x] += d;
    this.LZ[x] += d;
  }

  /** Hand the pending tag of node x to its children. O(1). */
  _push(x, lo, hi) {
    const d = this.LZ[x];
    if (d !== 0) {
      const mid = (lo + hi) >> 1;
      this._apply(2 * x, lo, mid, d);
      this._apply(2 * x + 1, mid + 1, hi, d);
      this.LZ[x] = 0;
      if (COUNTER.on) {
        COUNTER.touched += 2;
        if (COUNTER.trace) COUNTER.trace.push(2 * x, 2 * x + 1);
      }
    }
  }

  _build(x, lo, hi) {
    this.LZ[x] = 0;
    if (COUNTER.on) COUNTER.touched += 1;
    if (lo === hi) {
      if (lo < this.len) this._leaf(x, lo, this._values[lo]);
      else this._empty(x);
      return;
    }
    // Inactive subtrees are built too (all identity), so later appends
    // find correct nodes; merging two identities gives the identity.
    const mid = (lo + hi) >> 1;
    this._build(2 * x, lo, mid);
    this._build(2 * x + 1, mid + 1, hi);
    this._pull(x);
  }

  _set(x, lo, hi, i, v) {
    if (COUNTER.on) {
      COUNTER.touched += 1;
      if (COUNTER.trace) COUNTER.trace.push(x);
    }
    if (lo === hi) {
      this._leaf(x, i, v);
      return;
    }
    this._push(x, lo, hi);
    const mid = (lo + hi) >> 1;
    if (i <= mid) this._set(2 * x, lo, mid, i, v);
    else this._set(2 * x + 1, mid + 1, hi, i, v);
    this._pull(x);
  }

  _add(x, lo, hi, l, r, d) {
    if (r < lo || hi < l) return;
    if (COUNTER.on) {
      COUNTER.touched += 1;
      if (COUNTER.trace) COUNTER.trace.push(x);
    }
    if (l <= lo && hi <= r) {
      this._apply(x, lo, hi, d);
      return;
    }
    this._push(x, lo, hi);
    const mid = (lo + hi) >> 1;
    this._add(2 * x, lo, mid, l, r, d);
    this._add(2 * x + 1, mid + 1, hi, l, r, d);
    this._pull(x);
  }

  /** Fold the covered nodes into the _q* accumulator, left to right. */
  _query(x, lo, hi, l, r) {
    if (r < lo || hi < l) return;
    if (COUNTER.on) {
      COUNTER.touched += 1;
      if (COUNTER.trace) COUNTER.trace.push(x);
    }
    if (l <= lo && hi <= r) {
      this._qS += this.S[x];
      if (this.MN[x] < this._qMN) this._qMN = this.MN[x];
      if (this.MX[x] > this._qMX) {
        // strict ">": an earlier (left) node keeps the tie
        this._qMX = this.MX[x];
        this._qAM = this.AM[x];
      }
      return;
    }
    this._push(x, lo, hi);
    const mid = (lo + hi) >> 1;
    this._query(2 * x, lo, mid, l, r);
    this._query(2 * x + 1, mid + 1, hi, l, r);
  }

  /** Read leaves 0..len-1 with ancestor tags added; does not change the tree. */
  _collect(x, lo, hi, pending, out) {
    if (lo >= this.len) return;
    if (lo === hi) {
      out[lo] = this.S[x] + pending;
      return;
    }
    const p = pending + this.LZ[x];
    const mid = (lo + hi) >> 1;
    this._collect(2 * x, lo, mid, p, out);
    this._collect(2 * x + 1, mid + 1, hi, p, out);
  }

  _grow() {
    const values = this.toArray();
    this.build(values, grownCapacity(this.capacity));
    this.grows++;
  }
}
