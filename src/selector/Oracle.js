/**
 * Offline oracle for X4 (Extension 1 evaluation).
 *
 * The oracle sees the WHOLE workload in advance and the measured cost of
 * every engine on every phase. It picks one engine per phase so that
 *     total = sum of phase costs + measured rebuild costs at every change
 * is minimal. Regret = Auto's total - oracle's total (Auto is online: it
 * only sees the past window, and must notice a phase change before it acts).
 *
 * Picking the cheapest engine in each phase independently (greedy) is NOT
 * optimal: if a phase is short, staying on the previous engine can beat
 * paying an O(n) rebuild. So the oracle is a small dynamic programme over
 * phases (a shortest path in a layered graph, one layer per phase):
 *
 *   best[0][e] = rebuild(start -> e, phase 0) + cost[0][e]
 *   best[p][e] = cost[p][e] + min over e' of ( best[p-1][e'] + rebuild(e' -> e, phase p) )
 *   oracle     = min over e of best[P-1][e]       (rebuild(e -> e) = 0)
 *
 * Engines that cannot answer a phase have cost +Infinity there.
 * Complexity: O(P x E^2) time, O(P x E) space (P phases, E engines).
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
