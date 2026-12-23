/**
 * Engine registry used by the GUI, the tests and the experiment scripts.
 *   naive         reference scan
 *   prefix        prefix sums
 *   fenwickPlain  one Fenwick tree (point updates)
 *   fenwick       two Fenwick trees, O(log n) range add
 *   segtree       lazy segment tree with sum/min/max/argmax
 *   sparse        sparse table, O(1) min/max
 *   sqrt          square-root decomposition
 *   auto          adaptive selector over naive/prefix/fenwick/segtree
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
