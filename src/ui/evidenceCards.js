/**
 * Evidence cards: every number comes from the running engine.
 *
 *   Total revenue   Agg.sum, formatted in VND (values are thousand VND)
 *   Days covered    Agg.count
 *   Average / Min / Max (day)   Extension 3; "not supported" for sum-only engines
 *   Reference check naive answer computed OUTSIDE the timed region:
 *                   ✓ / ✗ / "skipped" (never a false ✓)
 *   Query latency   mean of a batch of repeated queries (browser timers are
 *                   coarse, see proposal review fix #4)
 *   Elements touched, engine memory (typed-array byteLength), active engine
 */
import { avg } from '../core/agg.js';

const fmt = new Intl.NumberFormat('en-US');
const fmt2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** thousand VND -> readable VND ("1.23 billion VND"). */
export function formatVND(thousands) {
  const vnd = thousands * 1000;
  const abs = Math.abs(vnd);
  if (abs >= 1e12) return `${fmt2.format(vnd / 1e12)} trillion VND`;
  if (abs >= 1e9) return `${fmt2.format(vnd / 1e9)} billion VND`;
  if (abs >= 1e6) return `${fmt2.format(vnd / 1e6)} million VND`;
  return `${fmt.format(vnd)} VND`;
}

export function formatBytes(b) {
  if (b >= 1 << 20) return `${fmt2.format(b / (1 << 20))} MB`;
  if (b >= 1 << 10) return `${fmt2.format(b / (1 << 10))} KB`;
  return `${fmt.format(b)} B`;
}

export function formatLatency(ms) {
  if (ms >= 1) return `${fmt2.format(ms)} ms`;
  if (ms >= 0.001) return `${fmt2.format(ms * 1000)} µs`;
  return `${fmt2.format(ms * 1e6)} ns`;
}

/**
 * @param {(id: string) => HTMLElement} $
 * @param {object} e
 * @param {object} e.res        Agg from engine.query
 * @param {object} e.check      { status: 'ok'|'bad'|'skipped', sum?, why? }
 * @param {number} e.msPerOp
 * @param {number} e.reps
 * @param {number} e.touched
 * @param {number} e.bytes
 * @param {string} e.engine     engine label (for Auto: "auto → segtree")
 * @param {(i: number) => string} e.label
 */
export function renderEvidence($, e) {
  const { res } = e;
  $('total').textContent = fmt.format(res.sum);
  $('totalVnd').textContent = formatVND(res.sum);
  $('days').textContent = fmt.format(res.count);

  const hasMinMax = !Number.isNaN(res.min);
  $('avg').textContent = fmt2.format(avg(res));
  $('min').textContent = hasMinMax ? fmt.format(res.min) : 'not supported';
  $('max').textContent = hasMinMax ? `${fmt.format(res.max)}` : 'not supported';
  $('maxDay').textContent = hasMinMax && res.argmax >= 0 ? `day ${res.argmax + 1} · ${e.label(res.argmax)}` : `${e.engine} keeps sums only`;

  const c = e.check;
  if (c.status === 'ok') $('ref').innerHTML = `${fmt.format(c.sum)} <span class="ok">✓</span>`;
  else if (c.status === 'bad') $('ref').innerHTML = `${fmt.format(c.sum)} <span class="bad">✗ ${c.why}</span>`;
  else $('ref').innerHTML = '<span class="muted">check skipped</span>';
  $('refNote').textContent = c.status === 'skipped' ? 'range too long for a live naive scan' : 'naive scan, not timed';

  $('time').textContent = formatLatency(e.msPerOp);
  $('timeNote').textContent = `mean of ${fmt.format(e.reps)} repeated queries`;
  $('touched').textContent = fmt.format(e.touched);
  $('bytes').textContent = formatBytes(e.bytes);
  $('engineName').textContent = e.engine;
}
