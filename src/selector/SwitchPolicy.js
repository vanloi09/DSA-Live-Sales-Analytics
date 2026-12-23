/**
 * SwitchPolicy: decides whether changing engine is worth it.
 *
 * Checked every `checkEvery` ops. With current engine C, cheapest candidate B,
 * predicted ns/op cost(.) and rebuild cost R(C -> B):
 *   1. capability  C cannot answer a kind in the window -> switch now
 *   2. dwell       fewer than `dwell` ops since the last switch -> stay
 *   3. hysteresis  cost(B) > (1 - minGain) x cost(C) -> stay
 *   4. pay-back    switch only if (cost(C) - cost(B)) x horizon > R x (1 + margin)
 *
 * horizon = max(W, T), where T is how long C has been clearly beaten
 * ("regime age"). A one-window horizon is too short: at n = 100,000 a rebuild
 * costs ~3 ms, which a gain of 0.4 µs/op needs ~7,500 ops to repay.
 * Dwell + hysteresis + pay-back together prevent thrashing between two
 * engines with similar costs.
 */
export const DEFAULT_POLICY = Object.freeze({
  minGain: 0.25, // hysteresis: best must be at least 25% cheaper per op
  margin: 0.2, // predicted saving must exceed the rebuild cost by 20%
  dwell: null, // ops; null -> window size
  horizon: null, // ops; null -> max(window size, regime age: how long the current engine has been beaten)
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
