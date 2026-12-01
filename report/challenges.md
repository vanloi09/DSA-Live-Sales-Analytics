# Implementation challenges log (for Report §5)

One line per bug or design change, written when it happens.

| Date | Challenge | Solution |
| --- | --- | --- |
| 2026-11-30 | A shared raw array as "single source of truth" would make `rangeAdd` cost O(k) and cancel lazy propagation (Extension 2). | Each engine owns its data; added `pointGet()` and `toArray()` to the contract. The naive reference lives only in the test harness and the GUI checker. |
| 2026-12-01 | Prefix sums: `rangeAdd(l, r, δ)` shifts each prefix P[j] by a different amount. | P[j] += δ × (min(j, r+1) − l) for j > l, in one O(n − l) pass. |
| 2026-12-01 | Append when capacity is full. | Double the capacity and copy (O(n)), giving amortised O(1) appends; counted in `stats().grows`. |
| 2026-12-01 | Counting "elements touched" inside timed code changes the timings. | Global `COUNTER.on` flag: off for timing runs, on for touched-count runs. |
