/**
 * Engine registry: the only place (with AutoEngine later) that knows every
 * engine. The GUI, the test harness and the selector look engines up here.
 *
 * Dec 1: naive, prefix.
 * Dec 2: fenwick (two-BIT), fenwickPlain (X2 baseline), segtree (lazy + multi-agg).
 * Dec 3: sparse table, sqrt decomposition (E3 baselines).
 */
import { NaiveEngine } from './NaiveEngine.js';
import { PrefixSumEngine } from './PrefixSumEngine.js';

export const ENGINES = {
  [NaiveEngine.id]: NaiveEngine,
  [PrefixSumEngine.id]: PrefixSumEngine,
};

export function createEngine(id) {
  const Cls = ENGINES[id];
  if (!Cls) throw new Error(`Unknown engine "${id}". Known: ${Object.keys(ENGINES).join(', ')}`);
  return new Cls();
}

/** Engines that can answer a given operation kind. */
export function enginesSupporting(cap) {
  return Object.values(ENGINES).filter((E) => E.caps[cap]).map((E) => E.id);
}
