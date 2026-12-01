/**
 * Hardware-independent work counter ("elements touched").
 *
 * Engines add to COUNTER.touched only when COUNTER.on is true.
 * Timing runs set COUNTER.on = false so the extra increments do not
 * change JIT behaviour; touched-count runs set it to true.
 */
export const COUNTER = {
  on: true,
  touched: 0,
};

export function resetCounter() {
  COUNTER.touched = 0;
}

export function setCounting(on) {
  COUNTER.on = !!on;
}
