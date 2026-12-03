/**
 * Form controls: read inputs, convert GUI days (1-based) to engine indexes
 * (0-based), and keep the inputs inside [1, len]. No engine calls here.
 */
import { toIndex, toDay } from '../core/validate.js';

export const $ = (id) => document.getElementById(id);

/** Integer value of an input, or a clear error. */
export function readInt(id, what) {
  const raw = $(id).value.trim();
  const v = Number(raw);
  if (raw === '' || !Number.isInteger(v)) throw new TypeError(`${what} must be a whole number (got "${raw}")`);
  return v;
}

/** Selected range as 0-based [l, r]; checks 1 <= from <= to <= len. */
export function readRange(len) {
  const from = readInt('from', 'From day');
  const to = readInt('to', 'To day');
  if (from > to) throw new RangeError(`From day (${from}) is after To day (${to})`);
  if (from < 1 || to > len) throw new RangeError(`Days must be between 1 and ${len}`);
  return [toIndex(from), toIndex(to)];
}

/** Show a 0-based range in the From/To inputs. */
export function writeRange(l, r) {
  $('from').value = toDay(l);
  $('to').value = toDay(r);
}

/** Update the max attribute of every day input after load / append. */
export function setDayLimits(len) {
  for (const id of ['from', 'to', 'editDay', 'addFrom', 'addTo']) $(id).max = len;
  $('lenNote').textContent = `${new Intl.NumberFormat('en-US').format(len)} days loaded`;
}

let msgTimer = null;
export function showMessage(text, kind = 'info') {
  const el = $('message');
  el.textContent = text;
  el.className = `msg ${kind}`;
  clearTimeout(msgTimer);
  if (kind === 'info' && text) msgTimer = setTimeout(() => (el.textContent = ''), 12000);
}
