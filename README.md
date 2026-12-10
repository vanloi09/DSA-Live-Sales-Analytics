# B16 Live Sales Analytics with Dynamic Range Queries

DSA course project (IU, VNU-HCM) — Bùi Văn Lợi (ITDSIU25021). Plain JavaScript ES modules, no external DSA libraries, no build step.

## Run

- **GUI:** open the folder in VS Code and start **Live Server** on `index.html` (ES modules do not load from `file://`). Catalog demo buttons 1–3, drag across the chart to select days, edit values in the table, `auto` engine in the dropdown.
- **Unit tests:** `npm test` (catalog and demo examples on every engine, small-n fuzz against the naive reference, cost and memory checks, data generator).
- **X1 correctness:** `npm run x1` or `node tests/x1-correctness.mjs [n] [ops] [seed]`.
- **Workload files:** `npm run workloads` → `results/workloads/*.json`.
- **Selector demo (Node):** `npm run selector` — Auto on the 4-phase workload, switch log.
- **X4 (Auto vs fixed engines vs offline oracle):** `npm run x4` or `node scripts/run-x4.mjs [n] [opsPerPhase] [seed] [--reps=5] [--workload=phases4|dashboard|all] [--defaults] [--out=x4]` → prints regret, writes `results/x4.csv`, `x4-phases.csv`, `x4-switches.csv` (about 1–2 min at the defaults).

### Experiments X2–X6 (Node, `process.hrtime.bigint()`)

Every report number comes from a CSV in `results/`; each CSV has a `.meta.json` next to it (parameters, Node version, CPU, date).

| Command | Question | Writes | Time |
| --- | --- | --- | --- |
| `npm run x2` | X2 — how does each engine scale? n = 1k … 1M, 20,000 ops (90% sums, 10% corrections): mean / median / p95 per op kind, elements touched, build time, exact bytes | `x2.csv`, `x2-build.csv` | ≈ 1 min |
| `npm run x3` | X3 — where do engines cross over? n = 100k, 100,000 ops, update share 1–99% × short / medium / long ranges, total time (median of 3), Auto included | `x3.csv` | ≈ 1.5 min |
| `npm run x4` | X4 — Auto vs fixed engines vs offline oracle (4 phases × 25,000 ops) | `x4*.csv` | ≈ 1.5 min |
| `npm run x4-sweep` | X4 phase-length sweep: 10k, 25k, 50k, 100k ops per phase | `x4-p*.csv`, `x4-sweep.csv` | ≈ 10 min |
| `npm run x5` | X5 — is lazy propagation worth it? range-add width k = 1 … n on 7 engines, time + touched, final state checked against naive | `x5.csv` | ≈ 1 min |
| `npm run x6` | X6 — min/max structure vs update rate 0–50%: total time, per-kind latency, bytes, state checked against naive | `x6.csv` | ≈ 1.5 min |
| `npm run figures` | SVG figures for the report from the CSVs, plus `index.html` gallery, `captions.md` and `manifest.json` (read by the GUI's **Experiment results** panel) | `results/figures/` | 1 s |
| `npm run experiments` | all of the above in order | | ≈ 17 min |

Every script takes `--name=value` flags (see the header comment of each file), e.g. `node scripts/run-x2.mjs --sizes=1k,10k --ops=5000` for a quick check. Slow combinations (naive or sparse table at 1M) stop at a time budget; the CSV records how many ops ran and flags extrapolated totals. Per-op numbers include the timer's own cost (≈ 80 ns per `hrtime` pair, written to `x2.meta.json`); wall-clock columns do not.

### GUI demo script

1–3. Catalog buttons: [5, 2, 7, 3, 4] → days 2–4 = 12; day 3 := 10 → 15; range add +2 → 21 (Ext. 2). The tree view (segment tree or Fenwick, ≤ 16 days) highlights the nodes each operation visits; the update log prints a text trace for any size.
4. "Scale to 100,000 days": Auto vs fixed segtree on read-heavy → update-heavy (2 × 50,000 ops). The cost chart marks every switch; the selector log shows the reason, window statistics, filtered candidates, predicted vs measured gain, saving and rebuild.
5. **Experiment results X2–X6** (bottom of the page): the report figures as tabs, each with its caption and source CSV. They are measured beforehand in Node (`npm run experiments`), not live, and the panel says so.
- **Adaptive selector demo (Extension 1):** `npm run selector` or `node scripts/selector-demo.mjs [n] [opsPerPhase] [seed] [--calibrate]` — 4-phase workload, prints every switch with its reason, predicted vs measured ns/op and rebuild time, and checks every answer against naive.

Requires Node.js 18+ (no `npm install` needed: there are no dependencies).

## Layout

| Folder | Contents |
| --- | --- |
| `src/core` | seeded RNG, aggregate record, work counter, input checks |
| `src/engines` | `RangeEngine` contract and seven engines: naive, prefix, fenwickPlain, fenwick (two-BIT), segtree (lazy, multi-aggregate), sparse, sqrt |
| `src/data` | synthetic sales generator, workload generator |
| `src/selector` | Extension 1: `WorkloadMonitor` (O(1) sliding window), `CostModel` (work formulas + `calibrate()`), `SwitchPolicy` (capability, dwell, hysteresis, pay-back), `AutoEngine` |
| `src/bench` | replay helpers, timing and stats, `experiment.js` (per-op / wall / touched passes with time budgets) |
| `src/ui` | browser GUI: `app.js` wiring, `controls.js`, `timelineChart.js` (canvas, per-pixel min/max, drag-select), `rangeTable.js` (editable), `evidenceCards.js`, `treeView.js`, `costChart.js`, `selectorLog.js`, `experimentsPanel.js` (static X2–X6 figures, labelled not live) |
| `tests` | unit tests, X1 harness, edge cases |
| `scripts` | workload and experiment scripts (`run-x2` … `run-x6`, `run-x4-sweep`, `make-figures`) → `results/` |
| `results` | experiment CSVs + `.meta.json`, `figures/` (SVG for the report) |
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
