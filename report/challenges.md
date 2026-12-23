# Implementation challenges

Main problems met during implementation and how they were solved.

| Challenge | Solution |
| --- | --- |
| A shared raw array next to every engine would make `rangeAdd` cost O(k) and cancel lazy propagation. | Each engine owns its data; `pointGet()` and `toArray()` were added to the contract. The naive reference lives only in the tests, the experiment checks and the GUI checker. |
| Prefix sums: `rangeAdd(l, r, δ)` shifts each prefix P[j] by a different amount. | P[j] += δ × (min(j, r+1) − l) for j > l, in one O(n − l) pass. |
| Appending when the capacity is full. | Double the capacity and rebuild (O(n)), so growing adds only amortised O(1) to each append. |
| Counting "elements touched" inside timed code changes the timings. | Global `COUNTER.on` flag: off for timing runs, on for counting runs. |
| A single Fenwick tree stores partial sums, so `toArray()` and the O(n) `rangeAdd` fallback need the values back. | `linearUnbuild()` runs the O(n) linear build in reverse; a unit test checks it is the exact inverse. |
| Two-BIT Fenwick precision: B2 stores d[p] × (p − 1). | Bounded by 2·10^9 × 10^6 = 2·10^15 < 2^53, so all cells stay exact integers up to 1M days. |
| Segment tree with pre-allocated capacity: empty slots must not affect min/max or argmax. | Inactive leaves hold the identity (0, +∞, −∞, −1); lazy tags are only placed on nodes fully inside [l, r] ⊂ [0, len − 1]. |
| Argmax ties must give the same day in every engine. | Left-first merges with `>=` (segment tree, sparse table), strict `>` in left-to-right scans (sqrt, naive). The fuzz test uses values 0..5 to force many ties. |
| Segment tree memory: the textbook 4n nodes is about 160 MB at 1M days. | 2 × nextPow2(capacity) nodes in typed arrays: 9.44 MB at 100k, 75.5 MB at 1M. |
| Sparse table: a full O(n log n) rebuild after every edit is too slow. | Repair only the blocks containing the changed slot, level by level (Σ 2^k ≈ 2n): O(n) per point set, O(log n) per append. |
| Browsers round `performance.now()` to about 0.1 ms. | The latency card repeats the same read-only query until the batch lasts ≥ 2 ms (at most 4,096 repeats) and shows the mean; single updates are shown as "below browser timer resolution". |
| A 1M-day chart cannot draw one point per day, and averaging would hide the event spikes. | Per-pixel min/max downsampling: O(n) once, O(width) per redraw. |
| `query(l, r)` cannot tell Auto whether min/max is needed. | Optional third argument `query(l, r, needMinMax)`; on prefix/Fenwick a min/max request makes Auto switch before answering, unless the range is short enough to scan the live array (prefix only). |
| At n = 100,000, leaving the segment tree for prefix sums saves only ≈ 1.6–2.5 ms in one window (2,000 ops), less than the ≈ 3–4 ms rebuild, so Auto never left its starting engine. | "Regime age" horizon: if the active engine has been clearly beaten for T ops, expect about T more (horizon = max(W, T)). |
| Two near-equal candidates (prefix vs Fenwick on long sums) kept resetting the regime age. | Measure how long the active engine has been beaten by any candidate, not how long one winner has led. |
| Calibration repeated identical point sets, so prefix/Fenwick hit their delta = 0 early exit and were predicted 3–9× too cheap. | Point-set batches use pairs (v, v + 1), so every repeat changes data. |
| Calibrating on a small batch at n = 32k stays in cache and under-predicts n = 100k costs. | Experiments calibrate at the target size with a larger batch: `calibrate({ n, batch: 2048 })`. |
| Short-range routing cannot scan the segment tree (pending tags) or Fenwick (no values). | Route only on engines with a live value array (`caps.liveArray`); the cutoff comes from the cost model instead of a fixed constant. |
| Greedy per-phase choice is not the best offline plan: a short phase may not repay two rebuilds. | Offline oracle = dynamic programme over phases, O(P·E²), with measured rebuild costs. |
| One `hrtime` pair costs ≈ 80 ns, as much as a Fenwick query. | Separate per-op pass (distribution) and wall-clock pass (no timer inside); the overhead is written to `x2.meta.json`. |
| Slow combinations at 1M days (naive long queries, sparse-table corrections) would take minutes. | Time budget per pass; the CSV records how many ops ran and flags extrapolated totals. |
| At 25,000 ops per phase X4 results for `dashboard` changed between runs. | Reported as noise-sensitive; the phase-length sweep shows Auto clearly ahead from 50,000 ops per phase. |
