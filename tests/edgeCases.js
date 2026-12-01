/**
 * Hand-written X1 edge cases, run before the random stream.
 *
 * Each case starts from `start` (0-based engine indexes), applies `ops`,
 * and expects either a value (`expect`: query result fields to check)
 * or an error type (`throws`).
 */
export const EDGE_CASES = [
  {
    name: 'single slot l = r (first day)',
    start: [5, 2, 7, 3, 4],
    ops: [{ op: 'query', l: 0, r: 0 }],
    expect: { sum: 5, count: 1 },
  },
  {
    name: 'single slot l = r (last day)',
    start: [5, 2, 7, 3, 4],
    ops: [{ op: 'query', l: 4, r: 4 }],
    expect: { sum: 4, count: 1 },
  },
  {
    name: 'full range',
    start: [5, 2, 7, 3, 4],
    ops: [{ op: 'query', l: 0, r: 4 }],
    expect: { sum: 21, count: 5 },
  },
  {
    name: 'edit first day then full range',
    start: [5, 2, 7, 3, 4],
    ops: [{ op: 'pointSet', i: 0, v: 100 }, { op: 'query', l: 0, r: 4 }],
    expect: { sum: 116, count: 5 },
  },
  {
    name: 'edit last day then last day',
    start: [5, 2, 7, 3, 4],
    ops: [{ op: 'pointSet', i: 4, v: 0 }, { op: 'query', l: 4, r: 4 }],
    expect: { sum: 0, count: 1 },
  },
  {
    name: 'negative delta range add',
    start: [5, 2, 7, 3, 4],
    ops: [{ op: 'rangeAdd', l: 1, r: 3, delta: -2 }, { op: 'query', l: 0, r: 4 }],
    expect: { sum: 15, count: 5 },
    needs: 'rangeAdd',
  },
  {
    name: 'append at capacity grows (capacity = 5)',
    start: [5, 2, 7, 3, 4],
    capacity: 5,
    ops: [{ op: 'append', v: 9 }, { op: 'append', v: 1 }, { op: 'query', l: 3, r: 6 }],
    expect: { sum: 17, count: 4 },
  },
  {
    name: 'append to empty engine',
    start: [],
    capacity: 1,
    ops: [{ op: 'append', v: 8 }, { op: 'query', l: 0, r: 0 }],
    expect: { sum: 8, count: 1 },
  },
  {
    name: 'invalid range l > r',
    start: [5, 2, 7, 3, 4],
    ops: [{ op: 'query', l: 3, r: 1 }],
    throws: RangeError,
  },
  {
    name: 'range past the active length',
    start: [5, 2, 7, 3, 4],
    capacity: 10,
    ops: [{ op: 'query', l: 2, r: 5 }],
    throws: RangeError,
  },
  {
    name: 'negative index',
    start: [5, 2, 7, 3, 4],
    ops: [{ op: 'pointSet', i: -1, v: 3 }],
    throws: RangeError,
  },
  {
    name: 'non-integer value',
    start: [5, 2, 7, 3, 4],
    ops: [{ op: 'pointSet', i: 1, v: 2.5 }],
    throws: TypeError,
  },
  {
    name: 'value above the safe limit',
    start: [5, 2, 7, 3, 4],
    ops: [{ op: 'append', v: 2e9 }],
    throws: RangeError,
  },
];
