/**
 * Extension 1 (adaptive selector) unit tests:
 *   WorkloadMonitor circular-buffer statistics,
 *   SwitchPolicy rules (capability, dwell, hysteresis, pay-back),
 *   AutoEngine exactness while it switches, determinism, no thrashing.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorkloadMonitor } from '../../src/selector/WorkloadMonitor.js';
import { CostModel, DEFAULT_COEFFS } from '../../src/selector/CostModel.js';
import { decide } from '../../src/selector/SwitchPolicy.js';
import { AutoEngine } from '../../src/selector/AutoEngine.js';
import { NaiveEngine } from '../../src/engines/NaiveEngine.js';
import { generateSales } from '../../src/data/salesGenerator.js';
import { generatePhased } from '../../src/data/workloads.js';
import { applyOp, compareAgg } from '../../src/bench/replay.js';
import { CATALOG_EXAMPLE } from '../../src/data/salesGenerator.js';

// ---------- WorkloadMonitor ----------
test('monitor: window statistics match a rescan after wrap-around', () => {
  const m = new WorkloadMonitor(7);
  const kinds = ['query', 'pointSet', 'query', 'rangeAdd', 'minmax', 'append'];
  const all = [];
  for (let i = 0; i < 40; i++) {
    const kind = kinds[(i * 5) % kinds.length];
    const k = 1 + ((i * 13) % 50);
    const tail = (i * 7) % 30;
    m.record(kind, k, tail);
    all.push({ kind, k, tail });
    const win = all.slice(-7);
    const s = m.snapshot();
    assert.equal(s.ops, win.length);
    for (const name of kinds) {
      const of = win.filter((x) => x.kind === name);
      assert.equal(s.share[name], of.length / win.length, `share ${name} at ${i}`);
      const mk = of.length ? of.reduce((a, x) => a + x.k, 0) / of.length : 0;
      const mt = of.length ? of.reduce((a, x) => a + x.tail, 0) / of.length : 0;
      assert.equal(s.meanK[name], mk, `meanK ${name} at ${i}`);
      assert.equal(s.meanTail[name], mt, `meanTail ${name} at ${i}`);
    }
  }
});

// ---------- SwitchPolicy ----------
const model = CostModel.defaults();
const snap = (share, meanK = {}, meanTail = {}) => {
  const z = { query: 0, minmax: 0, pointSet: 0, append: 0, rangeAdd: 0 };
  return { ops: 1000, share: { ...z, ...share }, meanK: { ...z, ...meanK }, meanTail: { ...z, ...meanTail } };
};
const ALL = ['naive', 'prefix', 'fenwick', 'segtree'];

test('policy: capability forces a switch even inside the dwell period', () => {
  const d = decide({
    current: 'fenwick', candidates: ALL, n: 100_000, model, window: 2000, opsSinceSwitch: 10,
    snapshot: snap({ minmax: 0.5, query: 0.5 }, { minmax: 100, query: 100 }),
  });
  assert.equal(d.action, 'switch');
  assert.match(d.reason, /capability/);
  assert.ok(['naive', 'segtree'].includes(d.to));
});

test('policy: dwell blocks a profitable switch right after the previous one', () => {
  const s = snap({ query: 1 }, { query: 50_000 });
  const args = { current: 'naive', candidates: ALL, n: 100_000, model, window: 2000, snapshot: s };
  assert.equal(decide({ ...args, opsSinceSwitch: 100 }).action, 'stay');
  assert.match(decide({ ...args, opsSinceSwitch: 100 }).reason, /dwell/);
  assert.equal(decide({ ...args, opsSinceSwitch: 5000 }).action, 'switch');
});

test('policy: hysteresis keeps an engine that is only slightly worse', () => {
  // two candidates with almost equal cost: fenwick vs a 10%-faster copy of it
  const coeffs = structuredClone(DEFAULT_COEFFS);
  coeffs.segtree = { ...coeffs.fenwick, minmax: coeffs.segtree.minmax, query: [0, coeffs.fenwick.query[1] * 0.9] };
  const d = decide({
    current: 'fenwick', candidates: ['fenwick', 'segtree'], n: 100_000, model: new CostModel(coeffs),
    window: 2000, opsSinceSwitch: 1e6, bestAge: 1e6, snapshot: snap({ query: 1 }, { query: 100 }),
  });
  assert.equal(d.action, 'stay');
  assert.match(d.reason, /hysteresis/);
});

test('policy: pay-back — a young regime does not repay the O(n) rebuild, an old one does', () => {
  // segtree -> prefix on long sums: ~0.4 us/op gain vs ~3 ms rebuild at n = 100k
  const args = {
    current: 'segtree', candidates: ALL, n: 100_000, model, window: 2000, opsSinceSwitch: 1e6,
    snapshot: snap({ query: 1 }, { query: 50_000 }),
  };
  const young = decide({ ...args, bestAge: 0 });
  assert.equal(young.action, 'stay');
  assert.match(young.reason, /pay-back/);
  const old = decide({ ...args, bestAge: 20_000 });
  assert.equal(old.action, 'switch');
  assert.equal(old.to, 'prefix');
});

// ---------- AutoEngine ----------
const PHASES = (count) => [
  { name: 'read-heavy', count, mix: { query: 0.999, pointSet: 0.001 }, rangeDist: 'long' },
  { name: 'update-heavy', count, mix: { query: 0.1, pointSet: 0.9 }, rangeDist: 'mixed' },
  { name: 'range-add burst', count, mix: { query: 0.4, rangeAdd: 0.6 }, rangeDist: 'medium' },
  { name: 'min/max browsing', count, mix: { query: 0.3, minmax: 0.7 }, rangeDist: 'mixed' },
  { name: 'appends + sums', count, mix: { query: 0.7, append: 0.3 }, rangeDist: 'short' },
];

function runPhased(n, per, seed, opts) {
  const values = generateSales(n, seed);
  const { ops, boundaries } = generatePhased({ n, seed: seed + 1, phases: PHASES(per) });
  const auto = new AutoEngine(opts).build(values, n);
  const ref = new NaiveEngine().build(values, n);
  let mismatches = 0;
  for (let k = 0; k < ops.length; k++) {
    const got = applyOp(auto, ops[k]);
    const want = applyOp(ref, ops[k]);
    if (want && compareAgg(got, want, ops[k], auto)) mismatches++;
    if (k % 997 === 0) assert.deepEqual(auto.toArray(), ref.toArray(), `arrays differ at op ${k}`);
  }
  assert.deepEqual(auto.toArray(), ref.toArray());
  return { auto, boundaries, mismatches };
}

test('auto: exact on every query while it switches (small window, n = 3000)', () => {
  const { auto, mismatches } = runPhased(3000, 3000, 11, { window: 200 });
  assert.equal(mismatches, 0);
  assert.ok(auto.log.length >= 2, `expected switches, got ${auto.log.length}`);
});

test('auto: switches on the read -> update phase change and never thrashes (n = 100k)', () => {
  const { auto, boundaries, mismatches } = runPhased(100_000, 20_000, 42, {});
  assert.equal(mismatches, 0);
  const [read, update] = boundaries;
  const inRead = auto.log.filter((e) => e.op >= read.start && e.op <= read.end);
  const inUpdate = auto.log.filter((e) => e.op > update.start && e.op <= update.end);
  assert.ok(inRead.some((e) => e.to === 'prefix'), 'read-heavy phase should move to prefix sums');
  assert.ok(inUpdate.some((e) => e.from === 'prefix'), 'update-heavy phase should leave prefix sums');
  // no thrashing: at most one switch per phase plus the forced capability one
  assert.ok(auto.log.length <= boundaries.length + 1, `too many switches: ${auto.log.length}`);
  for (let i = 1; i < auto.log.length; i++) {
    assert.ok(auto.log[i].op - auto.log[i - 1].op >= auto.window || /capability/.test(auto.log[i].reason), 'dwell violated');
  }
});

test('auto: decisions are deterministic with the default cost model', () => {
  const a = runPhased(5000, 2000, 5, { window: 300 }).auto.log.map((e) => `${e.op}:${e.from}>${e.to}`);
  const b = runPhased(5000, 2000, 5, { window: 300 }).auto.log.map((e) => `${e.op}:${e.from}>${e.to}`);
  assert.deepEqual(a, b);
});

test('auto: catalog example 12 -> 15 and min/max on request', () => {
  const e = new AutoEngine().build(CATALOG_EXAMPLE);
  assert.equal(e.query(1, 3).sum, 12);
  e.pointSet(2, 10);
  const r = e.query(1, 3, true);
  assert.equal(r.sum, 15);
  assert.equal(r.min, 2);
  assert.equal(r.max, 10);
  assert.equal(r.argmax, 2);
});

test('auto: a min/max query on a sum-only engine switches first, then answers', () => {
  const e = new AutoEngine({ initial: 'fenwick' }).build([4, 9, 9, 1]);
  const r = e.query(0, 3, true);
  assert.equal(r.max, 9);
  assert.equal(r.argmax, 1); // earliest day on ties
  assert.equal(e.log.length, 1);
  assert.match(e.log[0].reason, /capability/);
  assert.notEqual(e.active.id, 'fenwick');
});

test('auto: bad input is rejected before any switch', () => {
  const e = new AutoEngine({ initial: 'prefix' }).build([1, 2, 3]);
  assert.throws(() => e.query(2, 1, true), RangeError);
  assert.equal(e.log.length, 0);
  assert.equal(e.active.id, 'prefix');
});
