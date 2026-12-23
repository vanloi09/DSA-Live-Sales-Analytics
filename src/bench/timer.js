/**
 * Clocks: process.hrtime.bigint() in Node, performance.now() in the browser
 * (rounded to ~0.1 ms, so the GUI times batches instead of single ops).
 */
const hasHr = typeof process !== 'undefined' && process.hrtime && typeof process.hrtime.bigint === 'function';

/** Current time in nanoseconds as a Number (exact for ~104 days of uptime). */
export const nowNs = hasHr ? () => Number(process.hrtime.bigint()) : () => performance.now() * 1e6;

/** Current time in milliseconds. */
export const nowMs = () => performance.now();

export const HIGH_RES = hasHr;
