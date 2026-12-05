/**
 * Clocks. Node: process.hrtime.bigint() (nanoseconds, review fix #4).
 * Browser: performance.now() in ms (rounded to ~0.1 ms by browsers, so the
 * GUI times BATCHES of operations and labels them as batch means).
 */
const hasHr = typeof process !== 'undefined' && process.hrtime && typeof process.hrtime.bigint === 'function';

/** Current time in nanoseconds as a Number (exact for ~104 days of uptime). */
export const nowNs = hasHr ? () => Number(process.hrtime.bigint()) : () => performance.now() * 1e6;

/** Current time in milliseconds. */
export const nowMs = () => performance.now();

export const HIGH_RES = hasHr;
