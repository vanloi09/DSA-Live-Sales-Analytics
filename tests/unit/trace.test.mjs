/**
 * Dec 7: update trace for the GUI (COUNTER.trace) and its text form.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTER, startTrace, stopTrace, setCounting } from '../../src/core/counter.js';
import { SegmentTreeEngine } from '../../src/engines/SegmentTreeEngine.js';
import { FenwickEngine } from '../../src/engines/FenwickEngine.js';
import { CATALOG_EXAMPLE } from '../../src/data/salesGenerator.js';
import { traceText } from '../../src/ui/treeView.js';

test('trace is off by default: engines record nothing', () => {
  assert.equal(COUNTER.trace, null);
  const e = new SegmentTreeEngine().build(CATALOG_EXAMPLE);
  e.query(1, 3);
  assert.equal(COUNTER.trace, null);
});

test('trace is skipped when counting is off (timing runs)', () => {
  setCounting(false);
  startTrace();
  new SegmentTreeEngine().build(CATALOG_EXAMPLE).query(1, 3);
  assert.deepEqual(stopTrace(), []);
  setCounting(true);
});

test('segment tree: a point set visits one root-to-leaf path', () => {
  const e = new SegmentTreeEngine().build(CATALOG_EXAMPLE); // capacity 5: depth <= 3
  startTrace();
  e.pointSet(2, 10);
  const t = stopTrace();
  assert.equal(t[0], 1, 'starts at the root');
  assert.ok(t.length <= 4, `path length ${t.length}`);
  for (let k = 1; k < t.length; k++) assert.equal(t[k] >> 1, t[k - 1], 'each node is a child of the previous one');
  assert.match(traceText('segtree', t), /^visited \d+ nodes: 1 /);
});

test('fenwick: a point set climbs p += p & -p in both trees', () => {
  const e = new FenwickEngine().build(new Array(16).fill(1));
  startTrace();
  e.pointSet(2, 5); // position 3: read B1 at 3, then rangeAdd(3, 3)
  const t = stopTrace();
  const text = traceText('fenwick', t);
  assert.match(text, /B1@3: 3 4 8 16/);
  assert.match(text, /B1@4: 4 8 16/);
  assert.match(text, /B2@3: 3 4 8 16/);
  assert.equal(e.query(2, 2).sum, 5);
});
