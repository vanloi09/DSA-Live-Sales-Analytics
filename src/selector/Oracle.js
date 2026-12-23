/**
 * Offline oracle used to measure Auto's regret in X4.
 *
 * Knows the whole workload and the measured cost of every engine on every
 * phase, and picks one engine per phase minimising
 *     sum of phase costs + rebuild cost at every change.
 * Greedy (cheapest per phase) is not optimal when a short phase does not
 * repay a rebuild, so this is a DP over phases:
 *   best[0][e] = rebuild(start -> e) + cost[0][e]
 *   best[p][e] = cost[p][e] + min over e' ( best[p-1][e'] + rebuild(e' -> e) )
 * O(P x E^2) time, O(P x E) space.
 */

/**
 * @param {object} o
 * @param {string[]} o.engines                 engine ids
 * @param {Record<string, number[]>} o.cost    cost[engine][phase] in ms (Infinity = cannot run it)
 * @param {(from: string, to: string, phase: number) => number} o.rebuild  ms, called only for from != to
 * @param {string} [o.start]                   engine active before phase 0 (Auto's initial engine)
 * @returns {{ totalMs: number, plan: string[], phases: { engine: string, opMs: number, rebuildMs: number }[] }}
 */
export function offlineOracle({ engines, cost, rebuild, start = null }) {
  const P = cost[engines[0]].length;
  const best = []; // best[p][e]
  const from = []; // argmin predecessor, for the backtrack
  for (let p = 0; p < P; p++) {
    best.push({});
    from.push({});
    for (const e of engines) {
      const c = cost[e][p];
      if (p === 0) {
        const rb = start && start !== e ? rebuild(start, e, 0) : 0;
        best[0][e] = c + rb;
        from[0][e] = start;
        continue;
      }
      let bv = Infinity;
      let bp = null;
      for (const prev of engines) {
        const v = best[p - 1][prev] + (prev === e ? 0 : rebuild(prev, e, p));
        if (v < bv) {
          bv = v;
          bp = prev;
        }
      }
      best[p][e] = c + bv;
      from[p][e] = bp;
    }
  }
  // backtrack
  let end = null;
  for (const e of engines) if (end === null || best[P - 1][e] < best[P - 1][end]) end = e;
  const plan = new Array(P);
  plan[P - 1] = end;
  for (let p = P - 1; p > 0; p--) plan[p - 1] = from[p][plan[p]];
  const phases = plan.map((e, p) => {
    const prev = p === 0 ? start : plan[p - 1];
    return { engine: e, opMs: cost[e][p], rebuildMs: prev && prev !== e ? rebuild(prev, e, p) : 0 };
  });
  return { totalMs: best[P - 1][end], plan, phases };
}

/** Greedy baseline: cheapest engine per phase, rebuilds paid afterwards. */
export function greedyPlan({ engines, cost, rebuild, start = null }) {
  const P = cost[engines[0]].length;
  let total = 0;
  let prev = start;
  const plan = [];
  for (let p = 0; p < P; p++) {
    let e = engines[0];
    for (const x of engines) if (cost[x][p] < cost[e][p]) e = x;
    total += cost[e][p] + (prev && prev !== e ? rebuild(prev, e, p) : 0);
    plan.push(e);
    prev = e;
  }
  return { totalMs: total, plan };
}

/** Regret of an online strategy against the oracle, in ms and as a share. */
export function regret(onlineMs, oracleMs) {
  return { ms: onlineMs - oracleMs, pct: oracleMs > 0 ? (onlineMs - oracleMs) / oracleMs : NaN };
}
