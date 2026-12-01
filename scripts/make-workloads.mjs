/**
 * Generate and save the standard workload streams to results/workloads/.
 * The GUI "run workload" button and the experiment scripts replay these files,
 * so both always use exactly the same operations.
 *
 * Usage: node scripts/make-workloads.mjs [seed=42]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { generateOps, generatePhased, toWorkloadJSON } from '../src/data/workloads.js';

const seed = Number(process.argv[2] ?? 42);
const dir = new URL('../results/workloads/', import.meta.url);
mkdirSync(dir, { recursive: true });

function save(name, meta, ops) {
  writeFileSync(new URL(`${name}.json`, dir), toWorkloadJSON(meta, ops));
  console.log(`  ${name}.json  (${ops.length} ops)`);
}

console.log(`Writing workloads with seed ${seed}:`);

// X1: mixed stream over every operation kind
{
  const meta = { n: 100_000, count: 100_000, seed, mix: { query: 0.55, minmax: 0.1, pointSet: 0.2, append: 0.1, rangeAdd: 0.05 }, rangeDist: 'mixed' };
  save('x1-mixed-100k', meta, generateOps(meta).ops);
}

// X3: update share 1% .. 99%, each with short / medium / long ranges
for (const share of [0.01, 0.1, 0.5, 0.9, 0.99]) {
  for (const rangeDist of ['short', 'medium', 'long']) {
    const meta = { n: 100_000, count: 100_000, seed, mix: { query: 1 - share, pointSet: share }, rangeDist };
    save(`x3-upd${Math.round(share * 100)}-${rangeDist}`, meta, generateOps(meta).ops);
  }
}

// X4: four phases of 25,000 operations (Extension 1)
{
  const phases = [
    { name: 'night-browsing', count: 25_000, mix: { query: 0.99, pointSet: 0.01 }, rangeDist: 'mixed', locality: 'recent' },
    { name: 'month-end-corrections', count: 25_000, mix: { query: 0.1, pointSet: 0.9 }, rangeDist: 'short' },
    { name: 'bulk-adjustments', count: 25_000, mix: { query: 0.5, rangeAdd: 0.5 }, rangeDist: 'medium' },
    { name: 'min-max-analysis', count: 25_000, mix: { query: 0.4, minmax: 0.5, pointSet: 0.1 }, rangeDist: 'mixed' },
  ];
  const { ops, boundaries } = generatePhased({ n: 100_000, seed, phases });
  save('x4-phased', { n: 100_000, seed, phases, boundaries }, ops);
}
