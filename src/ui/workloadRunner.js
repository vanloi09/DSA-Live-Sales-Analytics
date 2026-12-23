/**
 * Replays an operation stream on Auto and one fixed engine in batches,
 * yielding to the browser between chunks so the page stays responsive.
 * Each batch is checked against the naive reference outside timing;
 * queries longer than CHECK_K days are counted as skipped, not as passed.
 */
import { applyOp, compareAgg } from '../bench/replay.js';
import { setCounting, COUNTER } from '../core/counter.js';

export const CHECK_K = 10_000;

/**
 * @param {object} o
 * @param {import('../selector/AutoEngine.js').AutoEngine} o.auto
 * @param {object|null} o.fixed           fixed engine to compare with, or null
 * @param {object} o.reference            NaiveEngine with the same data
 * @param {object[]} o.ops
 * @param {number} [o.batch=500]
 * @param {number} [o.frameMs=40]         work per chunk before yielding
 * @param {(p) => void} o.onBatch         { op, autoNs, fixedNs } after each batch
 * @param {() => void} [o.onProgress]     after each chunk (redraw)
 * @param {() => boolean} [o.cancelled]
 * @returns {Promise<object>} summary
 */
export function runWorkload({ auto, fixed, reference, ops, batch = 500, frameMs = 40, onBatch, onProgress = () => {}, cancelled = () => false }) {
  const wasCounting = COUNTER.on;
  const res = { autoMs: 0, fixedMs: 0, autoBatchNs: [], fixedBatchNs: [], checked: 0, skipped: 0, mismatches: 0, firstMismatch: null, ops: 0 };
  const answers = new Array(batch);
  let k = 0;

  return new Promise((resolve, reject) => {
    const step = () => {
      try {
        setCounting(false);
        const chunkStart = performance.now();
        while (k < ops.length && performance.now() - chunkStart < frameMs) {
          const end = Math.min(ops.length, k + batch);

          auto.resume();
          let t0 = performance.now();
          for (let j = k; j < end; j++) answers[j - k] = applyOp(auto, ops[j]);
          const aMs = performance.now() - t0;
          auto.pause();

          let fMs = NaN;
          if (fixed) {
            t0 = performance.now();
            for (let j = k; j < end; j++) applyOp(fixed, ops[j]);
            fMs = performance.now() - t0;
          }

          // reference check (not timed)
          for (let j = k; j < end; j++) {
            const o = ops[j];
            if (o.op === 'query' || o.op === 'minmax') {
              if (o.r - o.l + 1 > CHECK_K) {
                res.skipped++;
                continue;
              }
              const why = compareAgg(answers[j - k], reference.query(o.l, o.r), o, auto);
              res.checked++;
              if (why) {
                res.mismatches++;
                if (!res.firstMismatch) res.firstMismatch = `op ${j}: ${why}`;
              }
            } else {
              applyOp(reference, o);
            }
          }

          const n = end - k;
          res.autoMs += aMs;
          res.autoBatchNs.push((aMs * 1e6) / n);
          if (fixed) {
            res.fixedMs += fMs;
            res.fixedBatchNs.push((fMs * 1e6) / n);
          }
          onBatch({ op: end, autoNs: (aMs * 1e6) / n, fixedNs: (fMs * 1e6) / n });
          k = end;
          res.ops = k;
        }
        setCounting(wasCounting);
        onProgress(res);
        if (k >= ops.length || cancelled()) resolve(res);
        else setTimeout(step, 0);
      } catch (err) {
        setCounting(wasCounting);
        reject(err);
      }
    };
    setTimeout(step, 0);
  });
}
