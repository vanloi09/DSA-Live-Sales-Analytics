# Live Sales Analytics with Dynamic Range Queries

DSA course project, topic **B16** (IU, VNU-HCM) · **Bùi Văn Lợi** (ITDSIU25021)

A shop keeps one revenue number per day, up to **1,000,000 days**. Users ask for the **total, minimum, maximum and peak day** of any period while past days are **corrected**, whole ranges are **adjusted**, and new days are **appended**. The project implements seven range-query structures behind one interface, checks every answer against a naive reference, measures them from 1k to 1M days, and adds an **adaptive selector** that switches engine while the workload runs. A browser GUI shows every operation live.

Plain JavaScript ES modules, no external DSA libraries, no build step, no dependencies.

- **Report:** [`report/Live Sales Analytics - Technical Report.docx`](report/Live%20Sales%20Analytics%20-%20Technical%20Report.docx)
- **Slides:** [`report/Live Sales Analytics - Presentation.pptx`](report/Live%20Sales%20Analytics%20-%20Presentation.pptx)
- **Code:** <https://github.com/vanloi09/DSA-Live-Sales-Analytics>

## Source code structure

How the modules depend on each other (an arrow means "imports"; GitHub draws this diagram):

```mermaid
flowchart TD
    UI["src/ui<br/>browser GUI"]
    TESTS["tests/ + scripts/<br/>Node.js"]
    ENG["src/engines<br/>7 engines + registry"]
    SEL["src/selector<br/>AutoEngine"]
    DATA["src/data<br/>sales + workload generators"]
    BENCH["src/bench<br/>replay, timer, stats"]
    CORE["src/core<br/>agg, counter, rng, validate"]
    RES["results/<br/>CSV + figures"]
    UI --> ENG
    UI --> SEL
    UI --> DATA
    UI --> BENCH
    UI --> CORE
    TESTS --> ENG
    TESTS --> SEL
    TESTS --> DATA
    TESTS --> BENCH
    TESTS --> CORE
    ENG <-->|"registry creates Auto,<br/>Auto runs the engines"| SEL
    ENG --> CORE
    SEL --> CORE
    DATA --> CORE
    BENCH --> CORE
    TESTS -.writes.-> RES
    UI -.reads figures.-> RES
```

Folder tree:

```
DSA-Live-Sales-Analytics/
├── index.html                 GUI page (3 views)
├── css/style.css              GUI styles
├── package.json               npm scripts (test, x1–x6, figures), no dependencies
├── src/
│   ├── core/                  agg.js, counter.js, rng.js, validate.js
│   ├── engines/               RangeEngine.js (contract), registry.js and 7 engines:
│   │                          NaiveEngine, PrefixSumEngine, FenwickPlainEngine,
│   │                          FenwickEngine, SegmentTreeEngine, SparseTableEngine, SqrtEngine
│   ├── selector/              WorkloadMonitor, CostModel, SwitchPolicy, AutoEngine, Oracle
│   ├── data/                  salesGenerator.js, workloads.js
│   ├── bench/                 experiment.js, replay.js, stats.js, timer.js
│   └── ui/                    app.js (wiring), views.js, controls.js, font.js, timelineChart.js,
│                              rangeTable.js, evidenceCards.js, treeView.js, costChart.js,
│                              selectorLog.js, workloadRunner.js, experimentsPanel.js
├── tests/
│   ├── unit/*.test.mjs        98 tests
│   ├── x1-correctness.mjs     X1: all engines vs naive
│   └── edgeCases.js           13 edge cases used by X1
├── scripts/                   run-x2 … run-x6, run-x4-sweep, make-figures, make-workloads,
│                              selector-demo, lib
├── results/                   x2 … x6 CSV + .meta.json; figures/ (SVG, manifest.json, captions.md)
└── report/                    technical report (.docx), slides (.pptx) and challenges.md
```

The browser loads `index.html`, which imports `src/ui/app.js`; Node runs `tests/` and `scripts/`. Both use the same modules in `src/`.

One query from click to answer: `controls.js` reads the form and `validate.js` checks the range → `app.js` calls `engine.query(l, r)` on the engine chosen in `registry.js` → the engine returns `{sum, count, min, max, argmax}` (built with `agg.js`, elements counted by `counter.js`) → `app.js` runs the same query on a separate `NaiveEngine` → `evidenceCards.js`, `timelineChart.js`, `rangeTable.js` and `treeView.js` show the result.

## Contents

- [Source code structure](#source-code-structure)
- [Quick start](#quick-start)
- [Key results](#key-results)
- [Engines](#engines)
- [Additional features](#additional-features)
- [GUI](#gui)
- [Experiments X1–X6](#experiments-x1x6)
- [Folder summary](#folder-summary)
- [Testing](#testing)

## Quick start

Requirements: **Node.js 22** (the experiments were run on v22; Node 18+ runs the tests) and a modern browser. There is nothing to install: no `npm install` step.

```bash
git clone https://github.com/vanloi09/DSA-Live-Sales-Analytics.git
cd DSA-Live-Sales-Analytics
npm test            # 98 unit tests, about 7 s
```

**GUI:** open the folder in VS Code and start **Live Server** on `index.html`. ES modules do not load from `file://`, so double-clicking the file will not work. Any static server works too, for example `python -m http.server` and then <http://localhost:8000>.

On Windows PowerShell, if `npm` is blocked with *"running scripts is disabled"*, use `npm.cmd test` or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

## Key results

Every number comes from a CSV in `results/` (each with a `.meta.json`: parameters, Node version, CPU, date).

| Experiment | Result | Source |
| --- | --- | --- |
| X1 correctness | **0 mismatches**: the six other engines and Auto vs the naive reference, 13 edge cases + 100,000 random operations | `tests/x1-correctness.mjs` |
| X2 scaling | a prefix-sum correction grows **≈ 700×** (765 ns → 546 µs) from 1k to 1M days; the one-tree Fenwick stays ≈ 290 ns and the two-tree Fenwick goes from 288 to 460 ns | `results/x2.csv` |
| X4 adaptive | at 100,000 ops per phase Auto is **2.15×** faster than a fixed segment tree (182 vs 391 ms, phases4) and 1.41× (261 vs 368 ms, dashboard); with 10,000 ops per phase it loses, and at 25,000 the result varies between runs | `results/x4-sweep.csv` |
| X5 lazy range add | adding to all 100,000 days takes **81 ns** (only the root is tagged); a plain loop needs 82 µs | `results/x5.csv` |
| X6 min/max | the sparse table goes **5.3 → 9,072 ms** from 0% to 50% updates, 278× slower than the segment tree at 50% | `results/x6.csv` |
| GUI, 1M days | one query over all days: well under 0.1 µs (24–73 ns between runs, i.e. 1–3 ticks of the 0.1 ms browser timer over 4,096 repeats), 1 node touched, 75.5 MB engine memory | GUI evidence cards |

## Engines

All engines implement the `RangeEngine` contract (`build`, `pointSet`, `append`, `rangeAdd`, `query`) in `src/engines/`. Ranges are 0-based and inclusive in code; the GUI shows 1-based days.

| id | Structure | Point set | Range add | Query | min/max | Bytes at n = 100k |
| --- | --- | --- | --- | --- | --- | --- |
| `naive` | plain array (reference) | O(1) | O(k) | O(k) | yes | 0.80 MB |
| `prefix` | prefix sums | O(n) | O(n) | O(1) | no | 1.60 MB |
| `fenwickPlain` | one Fenwick tree | O(log n) | O(min(k log n, n)) | O(log n) | no | 0.80 MB |
| `fenwick` | two Fenwick trees | O(log n) | O(log n) | O(log n) | no | 1.60 MB |
| `segtree` | lazy segment tree, {sum, min, max, argmax} | O(log n) | O(log n) | O(log n) | yes | 9.44 MB |
| `sparse` | sparse table + prefix sums | O(n) | O(k log n + n) | O(1) | yes | 14.40 MB |
| `sqrt` | square-root decomposition, block lazy | O(√n) | O(√n) | O(√n) | yes | 0.81 MB |
| `auto` | adaptive selector over naive / prefix / fenwick / segtree | active engine + O(1) | | | | |

Appends are O(log n) or better on every engine (sparse table: one new block per level), plus an O(n) rebuild when capacity doubles.

## Additional features

- **Adaptive selector** (`src/selector/`): a `WorkloadMonitor` keeps the last W = 2,000 operations in a ring buffer with O(1) statistics; a `CostModel` predicts ns per operation for each engine (`fixed + perUnit × work`, calibrated on the machine); a `SwitchPolicy` checks every 200 ops (capability first, then dwell ≥ W, ≥ 25% cheaper, and saving > rebuild × 1.2); an offline `Oracle` (dynamic programming over phases, O(P·E²)) gives the best possible plan to measure regret.
- **Lazy range add:** `rangeAdd(l, r, delta)` in O(log n) on `fenwick` and `segtree`.
- **Min / max / peak day:** `query` returns `{sum, count, min, max, argmax}`; the peak day is the earliest maximum.

## GUI

`index.html` + `src/ui/`. Three views:

1. **Explore** – canvas chart (per-pixel min/max, drag to select days), range form, editable table, and a tree view (segment tree or Fenwick, ≤ 16 days) that highlights the nodes each operation visits. Evidence cards show ✓ check against naive, latency, elements touched and memory.
2. **Adaptive selector** – Auto vs a fixed engine on a read-heavy → update-heavy workload (2 × 50,000 ops). The cost chart marks every switch; the log shows the reason, window statistics, candidates, predicted vs measured gain and rebuild time.
3. **Experiment results** – the X2–X6 figures from `results/figures/`, each with its caption and source CSV (measured in Node, not live).

**Demo script (about 3 minutes):**

1. Demo buttons 1–3 on `[5, 2, 7, 3, 4]`: days 2–4 = **12** → set day 3 to 10 → **15** → add +2 to days 2–4 → **21**.
2. Demo button 4 (or the **Adaptive selector** tab → *Run on 100,000 days*) and read the switch log.
3. Load 1,000,000 days and query the full range (1 node touched).
4. Open **Experiment results** and step through X2–X6.

## Experiments X1–X6

Run in Node with `process.hrtime.bigint()`.

| Command | Question | Writes | Time |
| --- | --- | --- | --- |
| `npm run x1` | X1: are all engines exact? `node tests/x1-correctness.mjs [n] [ops] [seed]` | console | ≈ 30 s |
| `npm run x2` | X2: how does each engine scale? n = 1k … 1M, 20,000 ops (90% sums, 10% corrections): mean / median / p95 per op kind, elements touched, build time, exact bytes | `x2.csv`, `x2-build.csv` | ≈ 1 min |
| `npm run x3` | X3: where do engines cross over? n = 100k, 100,000 ops, update share 1–99% × short / medium / long ranges, total time (median of 3; one run for the slowest cells), Auto included | `x3.csv` | ≈ 1.5 min |
| `npm run x4` | X4: Auto vs fixed engines vs offline oracle (4 phases × 25,000 ops) | `x4*.csv` | ≈ 1.5 min |
| `npm run x4-sweep` | X4 phase-length sweep: 10k, 25k, 50k, 100k ops per phase | `x4-p*.csv`, `x4-sweep.csv` | ≈ 10 min |
| `npm run x5` | X5: is lazy propagation worth it? range-add width k = 1 … n on 7 engines, time + touched, final state checked against naive | `x5.csv` | ≈ 1 min |
| `npm run x6` | X6: min/max structure vs update rate 0–50%: total time, per-kind latency, bytes, state checked against naive | `x6.csv` | ≈ 1.5 min |
| `npm run figures` | SVG figures from the CSVs, plus `captions.md` and `manifest.json` (read by the GUI's **Experiment results** panel) | `results/figures/` | 1 s |
| `npm run experiments` | X2 … X6 and the figures, in order | | ≈ 17 min |

Other tools:

- `npm run workloads` writes the standard workload streams to `results/workloads/*.json` (ignored by git).
- `npm run selector` or `node scripts/selector-demo.mjs [n] [opsPerPhase] [seed] [--calibrate]` runs Auto on the 4-phase workload, prints every switch with its reason, predicted vs measured ns/op and rebuild time, and checks every answer against naive.

Every script takes `--name=value` flags (see the header comment of each file), e.g. `node scripts/run-x2.mjs --sizes=1k,10k --ops=5000` for a quick check. Slow combinations (naive or sparse table at 1M) stop at a time budget; the CSV records how many ops ran and flags extrapolated totals. Per-op numbers include the timer's own cost (≈ 80 ns per `hrtime` pair, written to `x2.meta.json`); wall-clock columns do not.

## Folder summary

| Folder | Contents |
| --- | --- |
| `src/core` | seeded RNG, aggregate record, work counter, input checks |
| `src/engines` | `RangeEngine` contract, the seven engines, `registry.js` |
| `src/selector` | `WorkloadMonitor`, `CostModel` (+ `calibrate()`), `SwitchPolicy`, `AutoEngine`, `Oracle` |
| `src/data` | synthetic sales generator, workload generator |
| `src/bench` | replay helpers, timer, stats, `experiment.js` (per-op / wall / touched passes with time budgets) |
| `src/ui` | browser GUI: `app.js` wiring, `views.js`, `controls.js`, `font.js`, `timelineChart.js`, `rangeTable.js`, `evidenceCards.js`, `treeView.js`, `costChart.js`, `selectorLog.js`, `workloadRunner.js`, `experimentsPanel.js` |
| `tests` | `unit/*.test.mjs` (98 tests), `x1-correctness.mjs`, `edgeCases.js` |
| `scripts` | workload and experiment scripts (`run-x2` … `run-x6`, `run-x4-sweep`, `make-figures`, `make-workloads`, `selector-demo`, shared `lib`) |
| `results` | experiment CSVs + `.meta.json`; `figures/` (SVG, `manifest.json`, `captions.md`) |
| `report` | technical report, slides and `challenges.md` (main implementation problems and solutions) |

## Testing

`npm test` runs `node --test` on `tests/unit/`:

| File | What it checks |
| --- | --- |
| `catalog.test.mjs` | the worked example [5, 2, 7, 3, 4] (12 → 15, range add, min/max, ties) on every engine |
| `engines.test.mjs` | per-engine work bounds (nodes touched), lazy tags, sparse-table appends, memory order at n = 100k |
| `fuzz.test.mjs` | random operations on small n against the naive reference |
| `selector.test.mjs` | monitor window, switch-policy rules (capability, dwell, hysteresis, pay-back), Auto exactness and no thrashing, routing, oracle DP |
| `trace.test.mjs` | the visited-node traces used by the tree view |
| `bench.test.mjs`, `data.test.mjs` | timers, time budgets, stats, seeded sales and workload generators |
