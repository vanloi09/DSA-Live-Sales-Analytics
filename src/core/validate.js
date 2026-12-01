/**
 * Input checks shared by all engines, and the 1-based <-> 0-based bridge.
 *
 * Engines use 0-based inclusive ranges [l, r].
 * The GUI shows 1-based days (to match the catalog example); only the GUI
 * and this file convert between the two.
 */

/** Largest allowed |value| of one slot. 1e6 slots x 1e9 = 1e15 < 2^53 (~9.007e15). */
export const MAX_ABS_VALUE = 1e9;

export function checkValue(v) {
  if (!Number.isInteger(v)) {
    throw new TypeError(`Value must be an integer, got ${v}`);
  }
  if (Math.abs(v) > MAX_ABS_VALUE) {
    throw new RangeError(`|value| must be <= ${MAX_ABS_VALUE}, got ${v}`);
  }
}

export function checkIndex(i, len) {
  if (!Number.isInteger(i) || i < 0 || i >= len) {
    throw new RangeError(`Index ${i} out of range [0, ${len - 1}]`);
  }
}

export function checkRange(l, r, len) {
  if (!Number.isInteger(l) || !Number.isInteger(r)) {
    throw new TypeError(`Range bounds must be integers, got [${l}, ${r}]`);
  }
  if (l > r) {
    throw new RangeError(`Invalid range: l (${l}) > r (${r})`);
  }
  if (l < 0 || r >= len) {
    throw new RangeError(`Range [${l}, ${r}] outside [0, ${len - 1}]`);
  }
}

/** GUI day (1-based) -> engine index (0-based). */
export const toIndex = (day) => day - 1;

/** Engine index (0-based) -> GUI day (1-based). */
export const toDay = (index) => index + 1;
