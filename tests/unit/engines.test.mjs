/**
 * Structure-specific checks for the Dec 2-3 engines: the invariants and the
 * cost claims (elements touched) that the report's complexity table relies on.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '../../src/engines/registry.js';
import { linearBuild, linearUnbuild } from '../../src/engines/FenwickPlainEngine.js';
import { COUNTER, resetCounter, setCounting } from '../../src/core/counter.js';
import { generateSales } from '../../src/data/salesGenerator.js';

/** Elements touched by fn(). */
function touched(fn) {
  setCounting(true);
  resetCounter();
  fn();
  return COUNTER.touched;
}

test('Fenwick: linearUnbuild is the exact inverse of linearBuild', () => {
  const raw = Float64Array.from([0, 5, 2, 7, 3, 4, 9, 1, 6, 8, 2, 3, 7]); // T[0] unused
  const T = raw.slice();
  linearBuild(T, 12);
  // T[j] covers a[j - lowbit(j) + 1 .. j]
  assert.equal(T[4], 5 + 2 + 7 + 3);
  assert.equal(T[8], 5 + 2 + 7 + 3 + 4 + 9 + 1 + 6);
  assert.equal(T[12], 8 + 2 + 3 + 7);
  linearUnbuild(T, 12);
  assert.deepEqual(Array.from(T), Array.from(raw));
});

test('two-BIT Fenwick: rangeAdd cost does not depend on the range width', () => {
  const n = 100_000;
  const e = createEngine('fenwick').build(generateSales(n, 1));
  const narrow = touched(() => e.rangeAdd(10, 10, 5));
  const wide = touched(() => e.rangeAdd(0, n - 1, 5));
  const logn = Math.ceil(Math.log2(n)) + 1;
  assert.ok(narrow <= 4 * logn && wide <= 4 * logn, `narrow ${narrow}, wide ${wide}`);
});

test('segment tree: point update and query touch O(log n) nodes; lazy add on the full range is O(1)', () => {
  const n = 100_000;
  const e = createEngine('segtree').build(generateSales(n, 2));
  const logn = Math.ceil(Math.log2(n)) + 1;
  assert.ok(touched(() => e.pointSet(54_321, 7)) <= 4 * logn);
  assert.ok(touched(() => e.query(123, 98_765)) <= 8 * logn);
  assert.ok(touched(() => e.rangeAdd(17, 77_777, -3)) <= 8 * logn);
  assert.ok(touched(() => e.rangeAdd(0, n - 1, 1)) <= 8 * logn);
  setCounting(false);
});

test('segment tree: lazy tags survive a later point set inside the tagged range', () => {
  const e = createEngine('segtree').build([1, 1, 1, 1, 1, 1, 1, 1]);
  e.rangeAdd(0, 7, 10); // tag sits on the root
  e.pointSet(5, 0); // forces the tag down along one path
  assert.deepEqual(e.toArray(), [11, 11, 11, 11, 11, 0, 11, 11]);
  const r = e.query(2, 7);
  assert.deepEqual([r.sum, r.min, r.max, r.argmax], [55, 0, 11, 2]);
});

test('sparse table: append across powers of two adds one block per level', () => {
  const e = createEngine('sparse').build([], 1);
  const vals = [];
  for (let v = 0; v < 70; v++) {
    const x = (v * 37) % 11;
    e.append(x);
    vals.push(x);
    const q = e.query(0, vals.length - 1);
    assert.equal(q.max, Math.max(...vals));
    assert.equal(q.argmax, vals.indexOf(Math.max(...vals)));
    assert.equal(q.min, Math.min(...vals));
  }
  // with spare capacity, one append repairs at most one entry per level
  const big = createEngine('sparse').build(generateSales(1000, 3), 2048);
  assert.ok(touched(() => big.append(5)) <= 11);
  setCounting(false);
});

test('sparse table: query is O(1) at any width', () => {
  const e = createEngine('sparse').build(generateSales(100_000, 4));
  assert.ok(touched(() => e.query(0, 99_999)) <= 6);
  assert.ok(touched(() => e.query(500, 501)) <= 6);
  setCounting(false);
});

test('sqrt decomposition: block size is ceil(sqrt(capacity)) and work is O(sqrt n)', () => {
  const n = 100_000;
  const e = createEngine('sqrt').build(generateSales(n, 5));
  assert.equal(e.B, 317);
  const bound = 3 * e.B + e.nb;
  assert.ok(touched(() => e.query(1, n - 2)) <= bound);
  assert.ok(touched(() => e.rangeAdd(1, n - 2, 4)) <= bound);
  assert.ok(touched(() => e.pointSet(50_000, 1)) <= bound);
  setCounting(false);
});

test('memory order at n = 100,000: fenwickPlain < sqrt < fenwick < segtree < sparse', () => {
  const v = generateSales(100_000, 6);
  const b = (id) => createEngine(id).build(v).bytes();
  assert.equal(b('fenwickPlain'), 100_001 * 8);
  assert.equal(b('fenwick'), 2 * 100_001 * 8);
  assert.ok(b('fenwickPlain') < b('sqrt') && b('sqrt') < b('fenwick'));
  assert.ok(b('fenwick') < b('segtree'));
  assert.ok(b('segtree') < b('sparse'));
});
