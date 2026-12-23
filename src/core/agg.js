/**
 * Result of query(l, r): { sum, count, min, max, argmax }.
 * min/max are NaN and argmax is -1 on engines without min/max support.
 * On ties argmax is the earliest index.
 */
import { COUNTER } from './counter.js';

export function makeAgg(sum, count, min = NaN, max = NaN, argmax = -1) {
  return { sum, count, min, max, argmax };
}

/** Identity element for merge(): sum 0, min +inf, max -inf. */
export const IDENTITY = Object.freeze(makeAgg(0, 0, Infinity, -Infinity, -1));

/** Merge two adjacent aggregates (left first). On equal max the left one wins. O(1). */
export function merge(left, right) {
  const leftWins = left.max >= right.max;
  return makeAgg(
    left.sum + right.sum,
    left.count + right.count,
    Math.min(left.min, right.min),
    leftWins ? left.max : right.max,
    leftWins ? left.argmax : right.argmax,
  );
}

/** Average of a range (NaN when empty). */
export function avg(agg) {
  return agg.count === 0 ? NaN : agg.sum / agg.count;
}

/** Scan a[l..r] and return the full Agg. O(k). Used by naive and by short-range routing. */
export function scanAgg(a, l, r) {
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  let argmax = -1;
  for (let i = l; i <= r; i++) {
    const v = a[i];
    sum += v;
    if (v < min) min = v;
    if (v > max) {
      // strict > keeps the earliest index on ties
      max = v;
      argmax = i;
    }
  }
  if (COUNTER.on) COUNTER.touched += r - l + 1;
  return makeAgg(sum, r - l + 1, min, max, argmax);
}
