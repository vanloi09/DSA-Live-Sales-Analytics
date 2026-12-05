/**
 * Engine registry: the only place (with AutoEngine later) that knows every
 * engine. The GUI, the test harness and the selector look engines up here.
 *
 *   naive         reference scan                       (Dec 1)
 *   prefix        prefix sums                          (Dec 1)
 *   fenwickPlain  one Fenwick tree, point updates      (Dec 2, X2/X3 baseline)
 *   fenwick       two Fenwick trees, O(log n) rangeAdd (Dec 2, E2)
 *   segtree       lazy segment tree, sum/min/max/argmax (Dec 2, E2 + E3)
 *   sparse        sparse table, O(1) min/max           (Dec 3, E3 baseline)
 *   sqrt          square-root decomposition            (Dec 3, E3 baseline)
 *   auto          adaptive selector over naive/prefix/fenwick/segtree (Dec 5, E1;
 *                 short-range routing + capability filter log, Dec 6)
 *
 * AutoEngine imports the four core engines itself (not this file), so there
 * is no import cycle.
 */
import { NaiveEngine } from './NaiveEngine.js';
import { PrefixSumEngine } from './PrefixSumEngine.js';
import { FenwickPlainEngine } from './FenwickPlainEngine.js';
import { FenwickEngine } from './FenwickEngine.js';
import { SegmentTreeEngine } from './SegmentTreeEngine.js';
import { SparseTableEngine } from './SparseTableEngine.js';
import { SqrtEngine } from './SqrtEngine.js';
import { AutoEngine } from '../selector/AutoEngine.js';

export const ENGINES = {
  [NaiveEngine.id]: NaiveEngine,
  [PrefixSumEngine.id]: PrefixSumEngine,
  [FenwickPlainEngine.id]: FenwickPlainEngine,
  [FenwickEngine.id]: FenwickEngine,
  [SegmentTreeEngine.id]: SegmentTreeEngine,
  [SparseTableEngine.id]: SparseTableEngine,
  [SqrtEngine.id]: SqrtEngine,
  [AutoEngine.id]: AutoEngine,
};

export function createEngine(id, options) {
  const Cls = ENGINES[id];
  if (!Cls) throw new Error(`Unknown engine "${id}". Known: ${Object.keys(ENGINES).join(', ')}`);
  return new Cls(options);
}

/** Engines that can answer a given operation kind. */
export function enginesSupporting(cap) {
  return Object.values(ENGINES).filter((E) => E.caps[cap]).map((E) => E.id);
}
