/**
 * Small-n fuzz test: every engine vs the naive reference after EVERY operation.
 *
 * Big random streams (X1) rarely hit the awkward cases, so this test runs
 * thousands of short streams on tiny arrays: n = 0..40, capacity exactly n
 * (so appends double it) or a little larger, values in 0..5 (many ties for
 * argmax), and negative range-add deltas. After each update it also compares
 * the full toArray() and a random pointGet.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENGINES } from '../../src/engines/registry.js';
import { NaiveEngine } from '../../src/engines/NaiveEngine.js';
import { mulberry32, randInt } from '../../src/core/rng.js';

function randomOp(rng, len) {
  const x = rng();
  if (len === 0 || x < 0.15) return { op: 'append', v: randInt(rng, 0, 5) };
  if (x < 0.35) return { op: 'pointSet', i: randInt(rng, 0, len - 1), v: randInt(rng, 0, 5) };
  const l = randInt(rng, 0, len - 1);
  const r = randInt(rng, l, len - 1);
  if (x < 0.55) return { op: 'rangeAdd', l, r, delta: randInt(rng, -3, 3) };
  return { op: 'query', l, r };
}

for (const [id, Engine] of Object.entries(ENGINES)) {
  if (id === 'naive') continue;

  test(`[${id}] fuzz: n = 0..40, 200 ops each, checked after every op`, () => {
    const rng = mulberry32(2026);
    let checks = 0;
    for (let n = 0; n <= 40; n++) {
      for (const extra of [0, 3]) {
        const start = Array.from({ length: n }, () => randInt(rng, 0, 5));
        const cap = Math.max(1, n + extra);
        const ref = new NaiveEngine().build(start, cap);
        const e = new Engine().build(start, cap);
        for (let s = 0; s < 200; s++) {
          const o = randomOp(rng, ref.len);
          const ctx = `n=${n} cap=${cap} step=${s} ${JSON.stringify(o)}`;
          if (o.op === 'query') {
            const want = ref.query(o.l, o.r);
            const got = e.query(o.l, o.r);
            assert.equal(got.sum, want.sum, `sum ${ctx}`);
            assert.equal(got.count, want.count, `count ${ctx}`);
            if (Engine.caps.minmax) {
              assert.equal(got.min, want.min, `min ${ctx}`);
              assert.equal(got.max, want.max, `max ${ctx}`);
              assert.equal(got.argmax, want.argmax, `argmax ${ctx}`);
            }
          } else {
            if (o.op === 'append') {
              ref.append(o.v);
              e.append(o.v);
            } else if (o.op === 'pointSet') {
              ref.pointSet(o.i, o.v);
              e.pointSet(o.i, o.v);
            } else {
              ref.rangeAdd(o.l, o.r, o.delta);
              e.rangeAdd(o.l, o.r, o.delta);
            }
            assert.equal(e.len, ref.len, `len ${ctx}`);
            assert.deepEqual(e.toArray(), ref.toArray(), `array ${ctx}`);
            const i = randInt(rng, 0, ref.len - 1);
            assert.equal(e.pointGet(i), ref.pointGet(i), `pointGet(${i}) ${ctx}`);
          }
          checks++;
        }
      }
    }
    assert.ok(checks > 16_000);
  });
}
