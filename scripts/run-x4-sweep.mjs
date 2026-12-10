/**
 * X4 phase-length sweep (Dec 9). One rebuild at n = 100k costs 3–7 ms, and
 * a 25,000-op phase costs only 2–20 ms, so whether switching pays depends
 * on how long a phase lasts (challenges log, Dec 6). This runs
 * scripts/run-x4.mjs for several phase lengths, each in its own Node
 * process (fresh JIT and heap), and merges the summaries.
 *
 * Output: results/x4-p<per>.csv (+ -phases, -switches) for each length and
 *         results/x4-sweep.csv = all summaries with an ops_per_phase column.
 *
 * Usage: node scripts/run-x4-sweep.mjs [--per=10000,25000,50000,100000]
 *          [--n=100000] [--seed=42] [--reps=3]
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { numList, parseArgs } from './lib.mjs';

const { flags } = parseArgs();
const pers = numList(flags.per ?? '10000,25000,50000,100000');
const n = Number(flags.n ?? 100_000);
const seed = Number(flags.seed ?? 42);
const reps = Number(flags.reps ?? 3);

let header = null;
const lines = [];
for (const per of pers) {
  const out = `x4-p${per}`;
  console.log(`\n##### ${per.toLocaleString('en-US')} ops per phase -> results/${out}.csv`);
  const r = spawnSync(process.execPath, ['scripts/run-x4.mjs', String(n), String(per), String(seed), `--reps=${reps}`, `--out=${out}`], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`run-x4 failed for per = ${per}`);
  // echo only the strategy tables
  const keep = r.stdout.split('\n').filter((l) => /^(strategy|oracle|auto|fixed|=== X4)/.test(l));
  console.log(keep.join('\n'));
  const [h, ...rows] = readFileSync(`results/${out}.csv`, 'utf8').trim().split('\n');
  header ??= h;
  lines.push(...rows);
}
writeFileSync('results/x4-sweep.csv', [header, ...lines].join('\n') + '\n');
writeFileSync('results/x4-sweep.meta.json', JSON.stringify({ experiment: 'x4-sweep', params: { pers, n, seed, reps }, node: process.version, date: new Date().toISOString() }, null, 2) + '\n');
console.log('\nwrote results/x4-sweep.csv');
