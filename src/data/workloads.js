/**
 * Seeded operation streams (the data the experiments really depend on).
 *
 * An operation is a plain object, 0-based, inclusive ranges:
 *   { op: 'query',    l, r }          sum (+ count) query
 *   { op: 'minmax',   l, r }          min/max query (Extension 3)
 *   { op: 'pointSet', i, v }
 *   { op: 'append',   v }
 *   { op: 'rangeAdd', l, r, delta }   (Extension 2)
 *
 * The generator tracks the active length, so appends make later ranges
 * longer exactly as they would in the GUI. Every stream can be saved as
 * JSON ({ meta, ops }) and replayed in the browser or in Node.
 */
import { mulberry32, randInt } from '../core/rng.js';

export const DEFAULT_MIX = Object.freeze({
  query: 0.9,
  pointSet: 0.1,
  append: 0,
  rangeAdd: 0,
  minmax: 0,
});

/**
 * Range-length distributions (n = current length):
 *   short  1 .. 32
 *   medium about sqrt(n) (between sqrt(n)/2 and 2*sqrt(n))
 *   long   n/10 .. n
 *   mixed  one of the three above, chosen uniformly per operation
 */
function pickLength(rng, n, dist) {
  if (dist === 'mixed') dist = ['short', 'medium', 'long'][randInt(rng, 0, 2)];
  let k;
  switch (dist) {
    case 'short':
      k = randInt(rng, 1, 32);
      break;
    case 'medium': {
      const s = Math.sqrt(n);
      k = randInt(rng, Math.max(1, Math.floor(s / 2)), Math.max(1, Math.ceil(2 * s)));
      break;
    }
    case 'long':
      k = randInt(rng, Math.max(1, Math.floor(n / 10)), n);
      break;
    default:
      throw new Error(`Unknown range distribution "${dist}"`);
  }
  return Math.min(k, n);
}

/**
 * Pick [l, r] of length k.
 * locality 'uniform': any start.
 * locality 'recent' : 80% of ranges end inside the most recent 10% of slots.
 */
function pickRange(rng, n, k, locality) {
  let l;
  if (locality === 'recent' && rng() < 0.8) {
    const recentStart = Math.floor(n * 0.9);
    const r = randInt(rng, Math.max(recentStart, k - 1), n - 1);
    l = r - k + 1;
  } else {
    l = randInt(rng, 0, n - k);
  }
  return [l, l + k - 1];
}

function pickOp(rng, mix) {
  const x = rng();
  let acc = 0;
  for (const [name, p] of Object.entries(mix)) {
    acc += p;
    if (x < acc) return name;
  }
  return 'query';
}

/**
 * One phase of operations.
 * @param {object} p
 * @param {number} p.n          active length at the start of the phase
 * @param {number} p.count      number of operations
 * @param {number} p.seed
 * @param {object} [p.mix]      probabilities, must sum to 1
 * @param {string} [p.rangeDist='mixed']
 * @param {string} [p.locality='uniform']
 * @param {number} [p.maxValue=200000] new values / corrections in [0, maxValue]
 * @param {number} [p.maxDelta=5000]   rangeAdd delta in [-maxDelta, maxDelta]
 * @returns {{ ops: object[], endLength: number }}
 */
export function generateOps({
  n,
  count,
  seed,
  mix = DEFAULT_MIX,
  rangeDist = 'mixed',
  locality = 'uniform',
  maxValue = 200_000,
  maxDelta = 5_000,
}) {
  const total = Object.values(mix).reduce((s, p) => s + p, 0);
  if (Math.abs(total - 1) > 1e-9) throw new Error(`mix must sum to 1, got ${total}`);
  if (n < 1) throw new RangeError('n must be >= 1');

  const rng = mulberry32(seed);
  const ops = [];
  let len = n;

  for (let c = 0; c < count; c++) {
    const kind = pickOp(rng, mix);
    if (kind === 'append') {
      ops.push({ op: 'append', v: randInt(rng, 0, maxValue) });
      len++;
    } else if (kind === 'pointSet') {
      ops.push({ op: 'pointSet', i: randInt(rng, 0, len - 1), v: randInt(rng, 0, maxValue) });
    } else {
      const k = pickLength(rng, len, rangeDist);
      const [l, r] = pickRange(rng, len, k, locality);
      if (kind === 'rangeAdd') {
        ops.push({ op: 'rangeAdd', l, r, delta: randInt(rng, -maxDelta, maxDelta) });
      } else {
        ops.push({ op: kind, l, r }); // 'query' or 'minmax'
      }
    }
  }
  return { ops, endLength: len };
}

/**
 * Several phases back to back (X4). Each phase: { count, mix, rangeDist?, locality?, name? }.
 * Phase i uses seed + i so phases differ but stay reproducible.
 */
export function generatePhased({ n, seed, phases }) {
  const ops = [];
  const boundaries = [];
  let len = n;
  phases.forEach((ph, idx) => {
    const { ops: part, endLength } = generateOps({ ...ph, n: len, seed: seed + idx });
    boundaries.push({ name: ph.name ?? `phase${idx + 1}`, start: ops.length, end: ops.length + part.length - 1 });
    ops.push(...part);
    len = endLength;
  });
  return { ops, boundaries, endLength: len };
}

/** Wrap a stream with its parameters so it can be saved and replayed. */
export function toWorkloadJSON(meta, ops) {
  return JSON.stringify({ meta, ops });
}
