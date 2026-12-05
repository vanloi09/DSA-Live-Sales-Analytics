/**
 * Selector log (W5, Dec 7): every Auto switch with
 *   when (operation, phase), from → to, the reason in words,
 *   the window statistics that drove it,
 *   which candidates the capability filter removed,
 *   predicted ns/op of every candidate,
 *   predicted vs MEASURED gain per op (measured = mean ns/op over up to 5W
 *   ops before the switch minus the same after it), and the saving over the
 *   horizon, predicted vs measured,
 *   predicted vs measured rebuild time.
 * All numbers are read from AutoEngine.log; nothing is computed here except
 * the measured saving = measured gain x horizon.
 */
const fmt0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const fmt2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

const ns = (v) => (v === null || v === undefined || Number.isNaN(v) ? '–' : Number.isFinite(v) ? `${fmt0.format(v)} ns` : '∞');
const ms = (v) => (v === null || v === undefined || Number.isNaN(v) ? '–' : Number.isFinite(v) ? `${fmt2.format(v)} ms` : '∞');

/**
 * @param {HTMLElement} box
 * @param {object[]} log            AutoEngine.log
 * @param {object} [o]
 * @param {{ name: string, start: number, end: number }[]} [o.phases]
 * @param {object} [o.stats]        AutoEngine.stats() (routed scans, cutoff, active engine)
 */
export function renderSelectorLog(box, log, { phases = [], stats = null } = {}) {
  box.innerHTML = '';
  if (stats) {
    const p = document.createElement('p');
    p.className = 'note';
    p.innerHTML = `Active engine: <b>${stats.active}</b> · switches: <b>${log.length}</b> · ` +
      `short-range scans: <b>${fmt0.format(stats.routed)}</b> (min/max with k ≤ cutoff <b>${fmt0.format(stats.cutoff)}</b> answered from prefix's value array without a switch)`;
    box.append(p);
  }
  if (!log.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'No switches yet. Auto checks the last W = 2,000 operations every 200 operations.';
    box.append(p);
    return;
  }
  const table = document.createElement('table');
  table.className = 'sel';
  table.innerHTML = `<thead><tr>
    <th>#</th><th>op</th><th>switch</th><th class="l">why</th><th class="l">window (last W ops)</th>
    <th>predicted ns/op</th><th>gain / op<br><span class="muted">pred · measured</span></th>
    <th>saving<br><span class="muted">pred · measured</span></th><th>rebuild<br><span class="muted">pred · measured</span></th></tr></thead>`;
  const tb = document.createElement('tbody');
  log.forEach((e, i) => {
    const phase = phases.find((p) => e.op >= p.start && e.op <= p.end + 1)?.name;
    const measGain = e.measuredBeforeNsPerOp !== null && e.measuredAfterNsPerOp !== null ? e.measuredBeforeNsPerOp - e.measuredAfterNsPerOp : null;
    const measSaving = measGain !== null && e.horizonOps ? (measGain * e.horizonOps) / 1e6 : null;
    const cands = Object.entries(e.predictedNs)
      .map(([id, v]) => `<span class="${id === e.to ? 'win' : id === e.from ? 'was' : ''}">${id} ${ns(v)}</span>`)
      .join('<br>');
    const filt = e.filtered?.length ? `<br><span class="muted">filtered out: ${e.filtered.map((f) => `${f.id} (${f.missing.join(', ')})`).join(', ')}</span>` : '';
    const forced = /capability/.test(e.reason);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${i + 1}</td>
      <td>${fmt0.format(e.op)}${phase ? `<br><span class="muted">${phase}</span>` : ''}</td>
      <td><b>${e.from} → ${e.to}</b>${forced ? '<br><span class="tag">forced</span>' : ''}</td>
      <td class="l">${e.reason}</td>
      <td class="l">${e.window || '–'}${filt}</td>
      <td class="l small">${cands}</td>
      <td>${forced ? '–' : ns(e.predictedGainNsPerOp)}<br>${ns(measGain)}${e.measuredAfterOps ? `<br><span class="muted">over ${fmt0.format(e.measuredAfterOps)} ops</span>` : ''}</td>
      <td>${forced ? '–' : ms(e.predictedSavingMs)}<br>${forced ? '–' : ms(measSaving)}${e.horizonOps && !forced ? `<br><span class="muted">horizon ${fmt0.format(e.horizonOps)} ops</span>` : ''}</td>
      <td>${ms(e.predictedRebuildMs)}<br>${ms(e.measuredRebuildMs)}</td>`;
    tb.append(tr);
  });
  table.append(tb);
  box.append(table);
}
