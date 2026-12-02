# Implementation challenges log (for Report §5)

One line per bug or design change, written when it happens.

| Date | Challenge | Solution |
| --- | --- | --- |
| 2026-11-30 | A shared raw array as "single source of truth" would make `rangeAdd` cost O(k) and cancel lazy propagation (Extension 2). | Each engine owns its data; added `pointGet()` and `toArray()` to the contract. The naive reference lives only in the test harness and the GUI checker. |
| 2026-12-01 | Prefix sums: `rangeAdd(l, r, δ)` shifts each prefix P[j] by a different amount. | P[j] += δ × (min(j, r+1) − l) for j > l, in one O(n − l) pass. |
| 2026-12-01 | Append when capacity is full. | Double the capacity and copy (O(n)), giving amortised O(1) appends; counted in `stats().grows`. |
| 2026-12-01 | Counting "elements touched" inside timed code changes the timings. | Global `COUNTER.on` flag: off for timing runs, on for touched-count runs. |
| 2026-12-02 | A single Fenwick tree stores block sums, not values, so a cheap O(n) `rangeAdd` fallback and `toArray()` need the raw values back without keeping an extra array. | `linearUnbuild()`: run the O(n) linear build in reverse (j from n down to 1, `T[j + lowbit(j)] -= T[j]`). Unit test checks it is the exact inverse. |
| 2026-12-02 | Two-BIT Fenwick: after an append, the new slot must read 0 before it is set, but the difference array ended at `len`. | Build writes d[len + 1] = −a[len], so every slot past `len` is 0 and an append is just `rangeAdd(len, len, v)`. |
| 2026-12-02 | Two-BIT Fenwick precision: B2 stores d[p] × (p − 1). | Bounded by 2·10^9 × 10^6 = 2·10^15 < 2^53, so all cells stay exact integers up to the 1M stress size. |
| 2026-12-02 | Segment tree over pre-allocated capacity: empty slots must not affect min/max or argmax. | Inactive leaves hold the identity (sum 0, min +∞, max −∞, argmax −1); a lazy tag is only placed on nodes fully inside [l, r] ⊂ [0, len − 1], so it never lands on an empty slot. |
| 2026-12-02 | Argmax tie rule must match the naive "earliest day" in every engine. | Merges are left-first with `>=` (segment tree, sparse table); left-to-right scans use strict `>` (sqrt, naive). Fuzz test uses values 0..5 to force many ties. |
| 2026-12-02 | Segment tree memory: 4n nodes is the textbook bound. | Allocate 2 × nextPow2(capacity) nodes instead: 262,144 nodes, 9.44 MB measured at n = 100k (proposal estimate was 12.8 MB). |
| 2026-12-03 | Sparse table: a full O(n log n) rebuild after every edit would make X1 far too slow. | Repair only the blocks that contain the changed slots, level by level: Σ 2^k ≈ 2n entries, so a point set is O(n) and an append is O(log n) (one new block per level). Measured 14.4 MB at 100k (estimate 13.6 MB) using Int32 index tables. |
| 2026-12-03 | Sqrt decomposition with a block lazy add: an append into a block that carries a tag would be wrong. | A tag is only placed on blocks whose whole span is inside [l, r] ⊂ active slots, so the block receiving an append never has one; the code still stores a[i] = v − LZ[b] for safety. |
| 2026-12-03 | Large random streams rarely hit boundary cases (capacity doubling at tiny sizes, ties, l = r on block edges). | Added `tests/unit/fuzz.test.mjs`: n = 0..40, 200 ops each, every engine compared with naive after every operation (~16k checks per engine). |
