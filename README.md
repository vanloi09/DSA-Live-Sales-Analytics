# B16 Live Sales Analytics with Dynamic Range Queries

DSA course project (IU, VNU-HCM) — Bùi Văn Lợi (ITDSIU25021). Plain JavaScript ES modules, no external DSA libraries, no build step.

## Run

- **GUI:** open the folder in VS Code and start **Live Server** on `index.html` (ES modules do not load from `file://`).
- **Unit tests:** `npm test` (catalog example, demo example, data generator).
- **X1 correctness:** `npm run x1` or `node tests/x1-correctness.mjs [n] [ops] [seed]`.
- **Workload files:** `npm run workloads` → `results/workloads/*.json`.

Requires Node.js 18+ (no `npm install` needed: there are no dependencies).

## Layout

| Folder | Contents |
| --- | --- |
| `src/core` | seeded RNG, aggregate record, work counter, input checks |
| `src/engines` | `RangeEngine` contract and engines (naive, prefix; Fenwick, segment tree, sparse table, sqrt from Dec 2–3) |
| `src/data` | synthetic sales generator, workload generator |
| `src/selector` | adaptive selector (Extension 1, Dec 5–6) |
| `src/bench` | replay helpers, timing and stats |
| `src/ui` | browser GUI |
| `tests` | unit tests, X1 harness, edge cases |
| `scripts` | workload and experiment scripts → `results/` |
| `report` | report notes, challenges log |

Engines use 0-based inclusive ranges; the GUI shows 1-based days to match the catalog.
