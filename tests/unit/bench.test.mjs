// Experiment helpers (Dec 8): budgets, op counts, touched counts, per-kind stats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  countTouched, medianWall, sameState, summarizeByKind, timePerOp, timeWall,
} from '../../src/bench/experiment.js';
import { NaiveEngine } from '../../src/engines/NaiveEngine.js';
import { FenwickEngine } from '../../src/engines/FenwickEngine.js';
import { PrefixSumEngine } from '../../src/engines/PrefixSumEngine.js';
import { generateOps } from '../../src/data/workloads.js';
import { COUNTER } from '../../src/core/counter.js';
import { numList } from '../../scripts/lib.mjs';

const values = Array.from({ length: 1000 }, (_, i) => (i * 37) % 101);
const { ops } = generateOps({ n: 1000, count: 2000, seed: 7, mix: { query: 0.7, pointSet: 0.3 } });

test('timePerOp runs every op when the budget allows, one time per op', () => {
  const r = timePerOp(FenwickEngine, values, ops, { budgetMs: 10_000 });
  assert.equal(r.done, ops.length);
  assert.equal(r.ns.length, ops.length);
  assert.ok(r.ns.every((x) => x >= 0));
});

test('timeWall respects limit and a zero budget stops early', () => {
  assert.equal(timeWall(NaiveEngine, values, ops, { limit: 500 }).done, 500);
  const quick = timeWall(NaiveEngine, values, ops, { budgetMs: 0 });
  assert.ok(quick.done < ops.length && quick.done >= 256);
});

test('medianWall repeats over the same prefix of the stream', () => {
  const r = medianWall(FenwickEngine, values, ops, { reps: 3 });
  assert.equal(r.done, ops.length);
  assert.equal(r.reps, 3);
});

test('countTouched: naive touches k per query and 1 per point set; counting is switched back off', () => {
  const t = countTouched(NaiveEngine, values, ops);
  const q = ops.filter((o) => o.op === 'query');
  const kSum = q.reduce((s, o) => s + o.r - o.l + 1, 0);
  assert.equal(t.get('query').count, q.length);
  assert.equal(t.get('query').touched, kSum);
  assert.equal(t.get('pointSet').touched, t.get('pointSet').count);
  assert.equal(COUNTER.on, false);
});

test('summarizeByKind splits by op kind', () => {
  const ns = Float64Array.from(ops, (o) => (o.op === 'query' ? 10 : 20));
  const s = summarizeByKind(ops, ns);
  assert.equal(s.get('query').mean, 10);
  assert.equal(s.get('pointSet').p95, 20);
  assert.equal(s.get('query').count + s.get('pointSet').count, ops.length);
});

test('sameState compares full value arrays across engines', () => {
  const a = timePerOp(PrefixSumEngine, values, ops).engine;
  const b = timePerOp(NaiveEngine, values, ops).engine;
  assert.ok(sameState(a, b));
  b.pointSet(0, b.pointGet(0) + 1);
  assert.ok(!sameState(a, b));
});

test('numList parses 1k / 1M shorthands', () => {
  assert.deepEqual(numList('1k,10k, 1M,250'), [1000, 10000, 1000000, 250]);
});
