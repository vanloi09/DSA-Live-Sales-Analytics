/**
 * Work counter ("elements touched"), independent of hardware.
 * Engines only count when COUNTER.on is true; timing runs turn it off.
 * When COUNTER.trace is an array, the segment tree and Fenwick trees also
 * record the nodes/cells they visit (used by the GUI tree view).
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
