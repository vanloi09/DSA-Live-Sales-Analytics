/**
 * Small statistics helpers for the experiments (X2-X6) and the GUI.
 * percentile() uses the nearest-rank method on a sorted copy: O(m log m).
 */
export function mean(xs) {
  if (!xs.length) return NaN;
  let s = 0;
  for (let i = 0; i < xs.length; i++) s += xs[i];
  return s / xs.length;
}

/** Nearest-rank percentile, p in [0, 100]. */
export function percentile(xs, p) {
  if (!xs.length) return NaN;
  const a = Float64Array.from(xs).sort();
  const rank = Math.min(a.length, Math.max(1, Math.ceil((p / 100) * a.length)));
  return a[rank - 1];
}

export const median = (xs) => percentile(xs, 50);

/** CSV text from an array of flat objects (header = keys of the first row). */
export function toCSV(rows) {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]);
  const cell = (v) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1000) / 1000) : '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [keys.join(','), ...rows.map((r) => keys.map((k) => cell(r[k])).join(','))].join('\n') + '\n';
}
