/**
 * Data generator and workload generator checks.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSales, slotLabel, calendarFactor } from '../../src/data/salesGenerator.js';
import { generateOps, generatePhased } from '../../src/data/workloads.js';
import { mulberry32 } from '../../src/core/rng.js';

test('mulberry32 is deterministic', () => {
  const a = mulberry32(7);
  const b = mulberry32(7);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});

test('same seed -> identical series; different seed -> different series', () => {
  const x = generateSales(10_000, 42);
  const y = generateSales(10_000, 42);
  const z = generateSales(10_000, 43);
  assert.deepEqual(x, y);
  assert.notDeepEqual(x, z);
});

test('values are non-negative integers within the safe limit', () => {
  const s = generateSales(100_000, 1);
  let sum = 0;
  for (const v of s) {
    assert.ok(Number.isInteger(v) && v >= 0 && v <= 1e9);
    sum += v;
  }
  assert.ok(Number.isSafeInteger(sum));
});

test('calendar effects: weekend > Monday, 11.11 spike, Tet dip', () => {
  const sat = calendarFactor(new Date('2024-06-15T00:00:00Z')); // Saturday
  const mon = calendarFactor(new Date('2024-06-10T00:00:00Z')); // Monday
  const d1111 = calendarFactor(new Date('2024-11-11T00:00:00Z'));
  const d1110 = calendarFactor(new Date('2024-11-04T00:00:00Z')); // also a Monday
  const tet = calendarFactor(new Date('2024-02-10T00:00:00Z'));
  assert.ok(sat > mon);
  assert.ok(d1111 > 2 * d1110);
  assert.ok(tet < 0.6);
});

test('slot labels start at 2000-01-01', () => {
  assert.equal(slotLabel(0), '2000-01-01');
  assert.equal(slotLabel(366), '2001-01-01'); // 2000 is a leap year
});

test('workloads are reproducible and every range is valid', () => {
  const p = { n: 1000, count: 5000, seed: 9, mix: { query: 0.5, minmax: 0.1, pointSet: 0.2, append: 0.1, rangeAdd: 0.1 } };
  const a = generateOps(p);
  const b = generateOps(p);
  assert.deepEqual(a, b);

  let len = p.n;
  for (const o of a.ops) {
    if (o.op === 'append') len++;
    else if (o.op === 'pointSet') assert.ok(o.i >= 0 && o.i < len);
    else assert.ok(o.l >= 0 && o.l <= o.r && o.r < len, JSON.stringify(o));
  }
  assert.equal(len, a.endLength);
});

test('phased workload records phase boundaries', () => {
  const { ops, boundaries } = generatePhased({
    n: 500,
    seed: 3,
    phases: [
      { name: 'read-heavy', count: 100, mix: { query: 0.99, pointSet: 0.01 } },
      { name: 'update-heavy', count: 200, mix: { query: 0.1, pointSet: 0.9 } },
    ],
  });
  assert.equal(ops.length, 300);
  assert.deepEqual(boundaries.map((b) => [b.start, b.end]), [[0, 99], [100, 299]]);
});
