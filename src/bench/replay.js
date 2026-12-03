/**
 * Apply one operation to an engine. Returns the Agg for queries, else null.
 * Shared by the X1 harness, the experiment scripts and the GUI "run workload".
 */
export function applyOp(engine, o) {
  switch (o.op) {
    case 'query':
      return engine.query(o.l, o.r);
    case 'minmax':
      // The third argument tells AutoEngine that min/max is needed; every
      // other engine ignores it and answers what its caps allow.
      return engine.query(o.l, o.r, true);
    case 'pointSet':
      engine.pointSet(o.i, o.v);
      return null;
    case 'append':
      engine.append(o.v);
      return null;
    case 'rangeAdd':
      engine.rangeAdd(o.l, o.r, o.delta);
      return null;
    default:
      throw new Error(`Unknown op "${o.op}"`);
  }
}

/** Can this engine run this operation at all? */
export function supports(engine, o) {
  if (o.op === 'minmax') return engine.caps.minmax;
  if (o.op === 'rangeAdd') return engine.caps.rangeAdd;
  return true;
}

/**
 * Compare an engine's answer with the reference answer.
 * Sum and count always; min/max/argmax only for minmax queries on engines
 * that support them. Returns a reason string, or null when they match.
 */
export function compareAgg(got, want, o, engine) {
  if (got.sum !== want.sum) return `sum ${got.sum} != ${want.sum}`;
  if (got.count !== want.count) return `count ${got.count} != ${want.count}`;
  if (!Number.isSafeInteger(got.sum)) return `sum ${got.sum} is not a safe integer`;
  if (o.op === 'minmax' && engine.caps.minmax) {
    if (got.min !== want.min) return `min ${got.min} != ${want.min}`;
    if (got.max !== want.max) return `max ${got.max} != ${want.max}`;
    if (got.argmax !== want.argmax) return `argmax ${got.argmax} != ${want.argmax}`;
  }
  return null;
}
