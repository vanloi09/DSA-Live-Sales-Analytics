/**
 * Hardware-independent work counter ("elements touched").
 *
 * Engines add to COUNTER.touched only when COUNTER.on is true.
 * Timing runs set COUNTER.on = false so the extra increments do not
 * change JIT behaviour; touched-count runs set it to true.
 *
 * COUNTER.trace (Dec 7, GUI evidence): when it is an array AND counting is
 * on, the segment tree pushes every node it visits and the Fenwick trees
 * push every cell index they walk. The GUI turns it on for the one real
 * call it shows (tree view, update trace) and leaves it null otherwise, so
 * timing runs never pay for it. Only O(log n) engines trace, so the array
 * stays small even at n = 1,000,000.
 */
export const COUNTER = {
  on: true,
  touched: 0,
  trace: null,
};

export function resetCounter() {
  COUNTER.touched = 0;
}

export function setCounting(on) {
  COUNTER.on = !!on;
}

/** Start recording visited nodes / cells (returns the array being filled). */
export function startTrace() {
  COUNTER.trace = [];
  return COUNTER.trace;
}

/** Stop recording and return what was recorded. */
export function stopTrace() {
  const t = COUNTER.trace ?? [];
  COUNTER.trace = null;
  return t;
}
