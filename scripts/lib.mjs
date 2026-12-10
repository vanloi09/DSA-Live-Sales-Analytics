/**
 * Small Node-only helpers shared by the experiment scripts:
 * argument parsing, CSV + metadata output, console table formatting.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { toCSV } from '../src/bench/stats.js';

/** Positional args (no leading --) and --name=value flags. */
export function parseArgs(argv = process.argv.slice(2)) {
  const pos = argv.filter((a) => !a.startsWith('--'));
  const flags = {};
  for (const a of argv) {
    if (!a.startsWith('--')) continue;
    const [k, v] = a.slice(2).split('=');
    flags[k] = v === undefined ? true : v;
  }
  return { pos, flags };
}

/** "1000,10000" -> [1000, 10000]; also accepts 1k / 1M. */
export function numList(s) {
  return String(s)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const m = /^([\d.]+)\s*([kKmM]?)$/.exec(x);
      if (!m) throw new Error(`Bad number "${x}"`);
      return Math.round(Number(m[1]) * (m[2] === '' ? 1 : /k/i.test(m[2]) ? 1e3 : 1e6));
    });
}

/**
 * Write results/<name>.csv and results/<name>.meta.json (parameters,
 * machine, Node version, date) so every report number can be traced.
 */
export function writeResult(name, rows, params) {
  mkdirSync('results', { recursive: true });
  writeFileSync(`results/${name}.csv`, toCSV(rows));
  const meta = {
    experiment: name,
    params,
    rows: rows.length,
    node: process.version,
    cpu: os.cpus()[0]?.model ?? 'unknown',
    cores: os.cpus().length,
    platform: `${os.platform()} ${os.arch()}`,
    date: new Date().toISOString(),
  };
  writeFileSync(`results/${name}.meta.json`, JSON.stringify(meta, null, 2) + '\n');
  console.log(`\nwrote results/${name}.csv (${rows.length} rows) and results/${name}.meta.json`);
}

export const pad = (s, w) => String(s).padEnd(w);
export const lpad = (s, w) => String(s).padStart(w);

/** 1234 -> "1.23 µs", 2.5e6 -> "2.50 ms". */
export function fmtNs(ns) {
  if (!Number.isFinite(ns)) return 'n/a';
  if (ns < 1e3) return `${ns.toFixed(0)} ns`;
  if (ns < 1e6) return `${(ns / 1e3).toFixed(2)} µs`;
  return `${(ns / 1e6).toFixed(2)} ms`;
}

export function fmtMs(ms) {
  if (!Number.isFinite(ms)) return 'n/a';
  if (ms < 10) return ms.toFixed(2);
  if (ms < 1000) return ms.toFixed(1);
  return ms.toFixed(0);
}

/** Decimal units (1 MB = 10^6 bytes), the same as the README and proposal. */
export function fmtBytes(b) {
  if (b < 1e3) return `${b} B`;
  if (b < 1e6) return `${(b / 1e3).toFixed(1)} kB`;
  return `${(b / 1e6).toFixed(2)} MB`;
}

export const fmtN = (n) => (n >= 1e6 ? `${n / 1e6}M` : n >= 1e3 ? `${n / 1e3}k` : String(n));
