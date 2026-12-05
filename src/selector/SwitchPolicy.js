/**
 * SwitchPolicy — when is changing engine worth it?
 *
 * Checked at window boundaries (every `checkEvery` operations; JavaScript is
 * single-threaded, so nothing runs "in the background"). With the current
 * engine C, the cheapest candidate B, predicted ns/op cost(.) on the window,
 * and the O(n) rebuild cost R(C -> B):
 *
 *   1. capability  C cannot answer a kind in the window -> switch now
 *                  (dwell does not apply: the answer would be wrong)
 *   2. dwell       fewer than `dwell` ops since the last switch -> stay
 *   3. hysteresis  cost(B) > (1 - minGain) x cost(C) -> stay
 *                  (B must be clearly cheaper, not 3% cheaper)
 *   4. pay-back    saving = (cost(C) - cost(B)) x horizon
 *                  switch only if saving > R x (1 + margin)
 *
 * horizon = how many more operations we expect in the current regime.
 * Rule ("regime age"): if C has been clearly beaten (some candidate at
 * least minGain cheaper) at every check for the last T operations, expect
 * about T more, and never less than one window:  horizon = max(W, T).
 * (AutoEngine tracks T; the age is of "C is beaten", not of one winner,
 * so two near-equal alternatives taking turns do not reset it.)  A one-window horizon alone is too
 * pessimistic: at n = 100,000 a rebuild costs about 3 ms, which a gain of
 * 0.4 µs/op (segtree -> prefix on long sums) needs ~7,500 ops to repay.
 * With the age rule a regime that keeps going is eventually worth the
 * rebuild, and a short burst never is.
 *
 * Why it cannot thrash: after a switch, (2) blocks any new switch for
 * `dwell` ops; after that a switch back needs a >= minGain advantage AND
 * a saving that repays a full O(n) rebuild, so two engines with similar
 * costs never alternate. Each check is O(number of engines) = O(1).
 */
export const DEFAULT_POLICY = Object.freeze({
  minGain: 0.25, // hysteresis: best must be at least 25% cheaper per op
  margin: 0.2, // predicted saving must exceed the rebuild cost by 20%
  dwell: null, // ops; null -> window size
  horizon: null, // ops; null -> max(window size, regime age of the best engine)
});

/** Predicted ns/op of every candidate and the cheapest one (ties: current wins). */
export function rank({ current, candidates, snapshot, n, model }) {
  const costs = {};
  let best = current;
  costs[current] = model.predict(current, snapshot, n);
  for (const id of candidates) {
    if (!(id in costs)) costs[id] = model.predict(id, snapshot, n);
    if (costs[id] < costs[best]) best = id;
  }
  return { costs, best };
}

/**
 * @param {object} p
 * @param {string} p.current           active engine id
 * @param {string[]} p.candidates
 * @param {object} p.snapshot          WorkloadMonitor.snapshot()
 * @param {number} p.n                 active length
 * @param {import('./CostModel.js').CostModel} p.model
 * @param {number} p.opsSinceSwitch
 * @param {number} p.window            W
 * @param {number} [p.bestAge=0]      ops for which the current engine has been clearly beaten
 * @param {object} [p.policy]
 * @returns {{ action: 'stay'|'switch', to: string, reason: string, costs: Record<string, number>,
 *             gainPerOp: number, saving: number, rebuild: number }}
 */
export function decide({ current, candidates, snapshot, n, model, opsSinceSwitch, window, bestAge = 0, policy = {} }) {
  const pol = { ...DEFAULT_POLICY, ...policy };
  const dwell = pol.dwell ?? window;
  const horizon = pol.horizon ?? Math.max(window, bestAge);

  const { costs, best } = rank({ current, candidates, snapshot, n, model });
  const cur = costs[current];
  const out = (action, reason, extra = {}) => ({
    action,
    to: action === 'switch' ? best : current,
    reason,
    costs,
    gainPerOp: 0,
    saving: 0,
    rebuild: 0,
    horizon,
    ...extra,
  });

  if (snapshot.ops === 0) return out('stay', 'no operations in the window yet');
  if (best === current) return out('stay', `${current} is already the cheapest`);

  if (!Number.isFinite(costs[best])) return out('stay', 'no candidate can answer every operation in the window');
  const rebuild = model.rebuildCost(current, best, n);
  if (!Number.isFinite(cur)) {
    return out('switch', `capability: ${current} cannot answer every operation in the window`, { rebuild, gainPerOp: Infinity, saving: Infinity });
  }

  const gainPerOp = cur - costs[best];
  const saving = gainPerOp * horizon;
  const extra = { gainPerOp, saving, rebuild };

  if (opsSinceSwitch < dwell) return out('stay', `dwell: only ${opsSinceSwitch} of ${dwell} ops since the last switch`, extra);
  if (costs[best] > (1 - pol.minGain) * cur) {
    return out('stay', `hysteresis: ${best} is only ${pct(gainPerOp / cur)} cheaper (needs ${pct(pol.minGain)})`, extra);
  }
  if (saving <= rebuild * (1 + pol.margin)) {
    return out('stay', `pay-back: saving ${ms(saving)} over ${horizon} ops does not repay rebuild ${ms(rebuild)} (+${pct(pol.margin)})`, extra);
  }
  return out(
    'switch',
    `${best} predicted ${pct(gainPerOp / cur)} cheaper per op; saving ${ms(saving)} over ${horizon} ops > rebuild ${ms(rebuild)}`,
    extra,
  );
}

function pct(x) {
  return `${Math.round(x * 100)}%`;
}

function ms(ns) {
  return `${(ns / 1e6).toFixed(3)} ms`;
}
