/**
 * Seeded synthetic sales series.
 *
 * Each slot t is a product of realistic retail factors, rounded to an
 * integer (unit: thousand VND) and clamped to [0, MAX_ABS_VALUE]:
 *
 *   a_t = round(base * trend(t) * week(t) * month(t) * event(t) * noise_t)
 *
 *   trend  slow growth: 1 + growth * t
 *   week   day-of-week factor (weekend higher, Monday lower)
 *   month  payday bump on day 25 .. end of month
 *   event  9.9, 10.10, 11.11, 12.12, Black Friday spikes; dip around Tet
 *   noise  log-normal (sigma), plus rare outliers (x outlierFactor)
 *
 * Same (n, seed, options) -> identical array in the browser and in Node.
 * Time O(n), memory n x 8 bytes.
 *
 * Note: 100,000 daily slots span about 274 years, so dates are notional
 * ("synthetic dates", allowed by the catalog). Use slotToDate() for labels.
 */
import { mulberry32, randNormal } from '../core/rng.js';
import { MAX_ABS_VALUE } from '../core/validate.js';

export const DEFAULT_SALES_OPTIONS = Object.freeze({
  startDate: '2000-01-01', // slot 0
  base: 50_000, // 50,000 thousand VND = 50 million VND per day
  growth: 0.00002, // +2% per 1,000 days
  weekFactors: [1.25, 0.85, 0.95, 0.95, 1.0, 1.1, 1.35], // Sun..Sat
  paydayFactor: 1.15, // day 25..end of month
  doubleDayFactor: 2.5, // 9.9, 10.10, 11.11, 12.12
  blackFridayFactor: 3.0,
  tetFactor: 0.4, // shops closed / quiet around Tet
  sigma: 0.15, // log-normal noise
  outlierRate: 0.001, // 0.1% of slots
  outlierFactor: 5,
});

const DAY_MS = 86_400_000;

/** Approximate Tet (Lunar New Year) dates; outside this table Feb 1 is used. */
const TET = {
  2000: '02-05', 2001: '01-24', 2002: '02-12', 2003: '02-01', 2004: '01-22',
  2005: '02-09', 2006: '01-29', 2007: '02-17', 2008: '02-07', 2009: '01-26',
  2010: '02-14', 2011: '02-03', 2012: '01-23', 2013: '02-10', 2014: '01-31',
  2015: '02-19', 2016: '02-08', 2017: '01-28', 2018: '02-16', 2019: '02-05',
  2020: '01-25', 2021: '02-12', 2022: '02-01', 2023: '01-22', 2024: '02-10',
  2025: '01-29', 2026: '02-17', 2027: '02-06', 2028: '01-26', 2029: '02-13',
  2030: '02-03',
};

function tetDayOfYear(year) {
  const mmdd = TET[year] ?? '02-01';
  const d = new Date(`${year}-${mmdd}T00:00:00Z`);
  return Math.round((d - Date.UTC(year, 0, 1)) / DAY_MS);
}

/** Friday after the 4th Thursday of November (UTC date number). */
function blackFridayDate(year) {
  const nov1 = new Date(Date.UTC(year, 10, 1)).getUTCDay(); // 0=Sun
  const firstThu = 1 + ((4 - nov1 + 7) % 7);
  return firstThu + 21 + 1;
}

/** Calendar date (UTC) of slot t. */
export function slotToDate(t, startDate = DEFAULT_SALES_OPTIONS.startDate) {
  return new Date(Date.parse(`${startDate}T00:00:00Z`) + t * DAY_MS);
}

/** "YYYY-MM-DD" label of slot t. */
export function slotLabel(t, startDate = DEFAULT_SALES_OPTIONS.startDate) {
  return slotToDate(t, startDate).toISOString().slice(0, 10);
}

/** Calendar multiplier for one date (deterministic, no randomness). */
export function calendarFactor(date, opt = DEFAULT_SALES_OPTIONS) {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1; // 1..12
  const d = date.getUTCDate();
  let f = opt.weekFactors[date.getUTCDay()];

  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d >= 25 && d <= daysInMonth) f *= opt.paydayFactor;

  if ((m === 9 && d === 9) || (m === 10 && d === 10) || (m === 11 && d === 11) || (m === 12 && d === 12)) {
    f *= opt.doubleDayFactor;
  }
  if (m === 11 && d === blackFridayDate(y)) f *= opt.blackFridayFactor;

  const doy = Math.round((date - Date.UTC(y, 0, 1)) / DAY_MS);
  const offset = doy - tetDayOfYear(y);
  if (offset >= -3 && offset <= 4) f *= opt.tetFactor;

  return f;
}

/**
 * Generate n integer sales values.
 * @param {number} n
 * @param {number} seed
 * @param {Partial<typeof DEFAULT_SALES_OPTIONS>} [options]
 * @returns {Float64Array}
 */
export function generateSales(n, seed, options = {}) {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`n must be a non-negative integer, got ${n}`);
  const opt = { ...DEFAULT_SALES_OPTIONS, ...options };
  const rng = mulberry32(seed);
  const out = new Float64Array(n);
  const start = Date.parse(`${opt.startDate}T00:00:00Z`);

  for (let t = 0; t < n; t++) {
    const date = new Date(start + t * DAY_MS);
    let v = opt.base * (1 + opt.growth * t) * calendarFactor(date, opt);
    v *= Math.exp(opt.sigma * randNormal(rng) - (opt.sigma * opt.sigma) / 2); // mean-1 log-normal
    if (rng() < opt.outlierRate) v *= opt.outlierFactor;
    out[t] = Math.min(MAX_ABS_VALUE, Math.max(0, Math.round(v)));
  }
  return out;
}

/** The catalog's worked example: sales [5, 2, 7, 3, 4]. */
export const CATALOG_EXAMPLE = Object.freeze([5, 2, 7, 3, 4]);
