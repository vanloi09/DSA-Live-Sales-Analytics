/**
 * WorkloadMonitor — sliding window over the last W operations.
 *
 * Idea: a circular buffer stores, for each of the last W operations,
 *   kind  (query, minmax, minmaxShort, pointSet, append, rangeAdd)
 *         minmaxShort = a min/max query with k <= the routing cutoff
 *         (Dec 6). It is a property of the WORKLOAD, not of the engine, so
 *         every candidate is priced on the same window.
 *   k     range length (1 for point operations)
 *   tail  slots after the edit position (len - i or len - l): what a
 *         prefix-sum update has to shift
 * Running totals per kind (count, sum of k, sum of tail) are updated on
 * every record: add the new entry, subtract the evicted one. So the
 * window statistics are always ready in O(1); nothing is rescanned.
 *
 * Complexity: record O(1), snapshot O(number of kinds) = O(1).
 * Memory: W x (1 + 8 + 8) bytes, about 34 KB for W = 2,000.
 */
export const KINDS = ['query', 'minmax', 'minmaxShort', 'pointSet', 'append', 'rangeAdd'];
const KIND_ID = Object.fromEntries(KINDS.map((k, i) => [k, i]));

export class WorkloadMonitor {
  /** @param {number} size window length W */
  constructor(size = 2000) {
    if (!Number.isInteger(size) || size < 1) throw new RangeError('window size must be a positive integer');
    this.size = size;
    this.kind = new Uint8Array(size);
    this.k = new Float64Array(size);
    this.tail = new Float64Array(size);
    this.count = new Float64Array(KINDS.length);
    this.sumK = new Float64Array(KINDS.length);
    this.sumTail = new Float64Array(KINDS.length);
    this.reset();
  }

  reset() {
    this.head = 0; // next slot to write
    this.filled = 0;
    this.seen = 0; // operations ever recorded
    this.count.fill(0);
    this.sumK.fill(0);
    this.sumTail.fill(0);
  }

  /**
   * @param {string} kind one of KINDS
   * @param {number} k    range length (1 for point operations)
   * @param {number} tail slots after the edit position (0 for queries)
   */
  record(kind, k, tail = 0) {
    const id = KIND_ID[kind];
    if (id === undefined) throw new Error(`Unknown operation kind "${kind}"`);
    const h = this.head;
    if (this.filled === this.size) {
      // evict the oldest entry, which sits where we are about to write
      const old = this.kind[h];
      this.count[old] -= 1;
      this.sumK[old] -= this.k[h];
      this.sumTail[old] -= this.tail[h];
    } else {
      this.filled++;
    }
    this.kind[h] = id;
    this.k[h] = k;
    this.tail[h] = tail;
    this.count[id] += 1;
    this.sumK[id] += k;
    this.sumTail[id] += tail;
    this.head = h + 1 === this.size ? 0 : h + 1;
    this.seen++;
  }

  /**
   * Window statistics: share of each kind and mean k / tail per kind.
   * @returns {{ ops: number, share: Record<string, number>, meanK: Record<string, number>, meanTail: Record<string, number> }}
   */
  snapshot() {
    const ops = this.filled;
    const share = {};
    const meanK = {};
    const meanTail = {};
    KINDS.forEach((name, id) => {
      const c = this.count[id];
      share[name] = ops ? c / ops : 0;
      meanK[name] = c ? this.sumK[id] / c : 0;
      meanTail[name] = c ? this.sumTail[id] / c : 0;
    });
    return { ops, share, meanK, meanTail };
  }

  bytes() {
    return this.kind.byteLength + this.k.byteLength + this.tail.byteLength;
  }
}

/** One-line human summary of a snapshot, e.g. "query 92% (k≈48,113) · pointSet 8%". */
export function describeSnapshot(s) {
  const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  return KINDS.filter((name) => s.share[name] > 0)
    .map((name) => {
      const pct = `${name} ${fmt.format(s.share[name] * 100)}%`;
      if (name === 'query' || name === 'minmax' || name === 'minmaxShort' || name === 'rangeAdd') return `${pct} (k≈${fmt.format(s.meanK[name])})`;
      return pct;
    })
    .join(' · ');
}
