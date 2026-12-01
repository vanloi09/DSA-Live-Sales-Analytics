/**
 * Catalog and demo examples, run on every registered engine.
 * Run: npm test   (or: node --test tests/unit/)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENGINES } from '../../src/engines/registry.js';
import { toIndex } from '../../src/core/validate.js';
import { CATALOG_EXAMPLE } from '../../src/data/salesGenerator.js';
import { avg } from '../../src/core/agg.js';

for (const [id, Engine] of Object.entries(ENGINES)) {
  test(`[${id}] catalog p.2: [5,2,7,3,4], days 2-4 = 12; set day 3 to 10 -> 15`, () => {
    const e = new Engine().build(CATALOG_EXAMPLE);
    const q = () => e.query(toIndex(2), toIndex(4));

    assert.equal(q().sum, 12);
    assert.equal(q().count, 3); // "number of days covered"

    e.pointSet(toIndex(3), 10);
    assert.equal(q().sum, 15);
    assert.equal(e.pointGet(toIndex(3)), 10);
    assert.deepEqual(e.toArray(), [5, 2, 10, 3, 4]); // table and chart read this
  });

  test(`[${id}] catalog p.1 illustration (0-based): [2,4,6,8], sum(1,3) = 18; set index 2 to 10 -> 22`, () => {
    const e = new Engine().build([2, 4, 6, 8]);
    assert.equal(e.query(1, 3).sum, 18);
    e.pointSet(2, 10);
    assert.equal(e.query(1, 3).sum, 22);
    assert.equal(e.query(0, 3).sum, 24); // root of the catalog's segment-tree view
  });

  if (Engine.caps.rangeAdd) {
    test(`[${id}] demo: rangeAdd(days 1-3, +1) -> days 2-4 sum 17, avg 5.67`, () => {
      const e = new Engine().build([5, 2, 10, 3, 4]);
      e.rangeAdd(toIndex(1), toIndex(3), 1);
      assert.deepEqual(e.toArray(), [6, 3, 11, 3, 4]);
      const r = e.query(toIndex(2), toIndex(4));
      assert.equal(r.sum, 17);
      assert.equal(Math.round(avg(r) * 100) / 100, 5.67);
    });
  }

  if (Engine.caps.minmax) {
    test(`[${id}] demo: min 3, max 11 on day 3`, () => {
      const e = new Engine().build([6, 3, 11, 3, 4]);
      const r = e.query(toIndex(2), toIndex(4));
      assert.equal(r.min, 3);
      assert.equal(r.max, 11);
      assert.equal(r.argmax + 1, 3); // 1-based day
    });

    test(`[${id}] argmax tie -> earliest day`, () => {
      const e = new Engine().build([1, 9, 4, 9, 2]);
      assert.equal(e.query(0, 4).argmax, 1);
    });
  } else {
    test(`[${id}] sum-only engine reports min/max as NaN`, () => {
      const e = new Engine().build([1, 2, 3]);
      const r = e.query(0, 2);
      assert.ok(Number.isNaN(r.min) && Number.isNaN(r.max));
      assert.equal(r.argmax, -1);
    });
  }

  test(`[${id}] append grows capacity and keeps sums exact`, () => {
    const e = new Engine().build([1, 2], 2);
    for (let v = 3; v <= 10; v++) e.append(v);
    assert.equal(e.len, 10);
    assert.ok(e.capacity >= 10);
    assert.ok(e.grows >= 1);
    assert.equal(e.query(0, 9).sum, 55);
  });
}
