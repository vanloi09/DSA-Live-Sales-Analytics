# B16 Live Sales Analytics with Dynamic Range Queries

DSA course project (IU, VNU-HCM) — Bùi Văn Lợi (ITDSIU25021). Plain JavaScript ES modules, no external DSA libraries, no build step.

## Run

- **GUI:** open the folder in VS Code and start **Live Server** on `index.html` (ES modules do not load from `file://`). Catalog demo buttons 1–3, drag across the chart to select days, edit values in the table, `auto` engine in the dropdown.
- **Unit tests:** `npm test` (catalog and demo examples on every engine, small-n fuzz against the naive reference, cost and memory checks, data generator).
- **X1 correctness:** `npm run x1` or `node tests/x1-correctness.mjs [n] [ops] [seed]`.
- **Workload files:** `npm run workloads` → `results/workloads/*.json`.
- **Selector demo (Node):** `npm run selector` — Auto on the 4-phase workload, switch log.
- **X4 (Auto vs fixed engines vs offline oracle):** `npm run x4` or `node scripts/run-x4.mjs [n] [opsPerPhase] [seed] [--reps=5] [--workload=phases4|dashboard|all] [--defaults]` → prints regret, writes `results/x4.csv`, `x4-phases.csv`, `x4-switches.csv` (about 1–2 min at the defaults).

### GUI demo script

1–3. Catalog buttons: [5, 2, 7, 3, 4] → days 2–4 = 12; day 3 := 10 → 15; range add +2 → 21 (Ext. 2). The tree view (segment tree or Fenwick, ≤ 16 days) highlights the nodes each operation visits; the update log prints a text trace for any size.
4. "Scale to 100,000 days": Auto vs fixed segtree on read-heavy → update-heavy (2 × 50,000 ops). The cost chart marks every switch; the selector log shows the reason, window statistics, filtered candidates, predicted vs measured gain, saving and rebuild.
- **Adaptive selector demo (Extension 1):** `npm run selector` or `node scripts/selector-demo.mjs [n] [opsPerPhase] [seed] [--calibrate]` — 4-phase workload, prints every switch with its reason, predicted vs measured ns/op and rebuild time, and checks every answer against naive.

Requires Node.js 18+ (no `npm install` needed: there are no dependencies).

## Layout

| Folder | Contents |
| --- | --- |
| `src/core` | seeded RNG, aggregate record, work counter, input checks |
| `src/engines` | `RangeEngine` contract and seven engines: naive, prefix, fenwickPlain, fenwick (two-BIT), segtree (lazy, multi-aggregate), sparse, sqrt |
| `src/data` | synthetic sales generator, workload generator |
| `src/selector` | Extension 1: `WorkloadMonitor` (O(1) sliding window), `CostModel` (work formulas + `calibrate()`), `SwitchPolicy` (capability, dwell, hysteresis, pay-back), `AutoEngine` |
| `src/bench` | replay helpers, timing and stats |
| `src/ui` | browser GUI: `app.js` wiring, `controls.js`, `timelineChart.js` (canvas, per-pixel min/max, drag-select), `rangeTable.js` (editable), `evidenceCards.js` |
| `tests` | unit tests, X1 harness, edge cases |
| `scripts` | workload and experiment scripts → `results/` |
| `report` | report notes, challenges log |

Engines use 0-based inclusive ranges; the GUI shows 1-based days to match the catalog.

## Engines

| id | Structure | Point set | Range add | Query | min/max | Bytes at n = 100k |
| --- | --- | --- | --- | --- | --- | --- |
| `naive` | plain array (reference) | O(1) | O(k) | O(k) | yes | 0.80 MB |
| `prefix` | prefix sums | O(n) | O(n) | O(1) | no | 1.60 MB |
| `fenwickPlain` | one Fenwick tree | O(log n) | O(min(k log n, n)) | O(log n) | no | 0.80 MB |
| `fenwick` | two Fenwick trees | O(log n) | O(log n) | O(log n) | no | 1.60 MB |
| `segtree` | lazy segment tree, {sum, min, max, argmax} | O(log n) | O(log n) | O(log n) | yes | 9.44 MB |
| `sparse` | sparse table + prefix sums | O(n) | O(k log n + n) | O(1) | yes | 14.40 MB |
| `sqrt` | square-root decomposition, block lazy | O(√n) | O(√n) | O(√n) | yes | 0.81 MB |

Appends are O(log n) or better on every engine (sparse table: one new block per level), plus an O(n) rebuild when capacity doubles.
