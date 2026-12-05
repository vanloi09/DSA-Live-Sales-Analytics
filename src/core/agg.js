/**
 * Aggregate record returned by every engine's query(l, r).
 *
 *   sum     exact integer sum of the range
 *   count   number of slots in the range (r - l + 1)
 *   min/max NaN when the engine does not support min/max (caps.minmax = false)
 *   argmax  0-based index of the maximum; ties -> EARLIEST index; -1 if unsupported
 *
 * avg is derived at display time: sum / count.
 */
import { COUNTER } from './counter.js';

export function makeAgg(sum, count, min = NaN, max = NaN, argmax = -1) {
  return { sum, count, min, max, argmax };
}

/** Identity element for merge(): sum 0, min +inf, max -inf. */
export const IDENTITY = Object.freeze(makeAgg(0, 0, Infinity, -Infinity, -1));

/**
 * Merge two adjacent aggregates, LEFT segment first.
 * On equal max the left argmax wins, which gives the earliest-day tie rule.
 * O(1).
 */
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

/** Average helper for the GUI / report (NaN for an empty range). */
export function avg(agg) {
  return agg.count === 0 ? NaN : agg.sum / agg.count;
}

/**
 * Direct scan of a live value array a[l..r] -> full Agg (sum, count, min,
 * max, argmax with the earliest-day tie rule). O(k), k = r - l + 1.
 * Used by NaiveEngine.query and by short-range routing (Extension 1) on
 * engines that keep a live value array (naive, prefix).
 */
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
      // strict ">" keeps the EARLIEST index on ties
      max = v;
      argmax = i;
    }
  }
  if (COUNTER.on) COUNTER.touched += r - l + 1;
  return makeAgg(sum, r - l + 1, min, max, argmax);
}
