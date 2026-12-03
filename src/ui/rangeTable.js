/**
 * Range table: the actual values of a small selected range (catalog:
 * "show the actual values of a small range"), with editable cells.
 *
 * Every value is read from the engine with pointGet(i), so the table shows
 * what the engine holds, not a GUI copy. Ranges longer than MAX_ROWS days
 * are not listed (the chart and the cards still cover them).
 * Editing a cell calls onEdit(i, v) with a 0-based index; the caller runs
 * pointSet on the engine and the reference, then re-renders everything.
 */
export const MAX_ROWS = 50;

const fmt = new Intl.NumberFormat('en-US');

/**
 * @param {HTMLTableSectionElement} tbody
 * @param {object} p
 * @param {number} p.l  0-based
 * @param {number} p.r  0-based, inclusive
 * @param {(i: number) => number} p.get
 * @param {(i: number) => string} p.label
 * @param {(i: number, v: number) => void} p.onEdit
 * @param {number} [p.argmax]  0-based index to highlight, -1 for none
 */
export function renderRangeTable(tbody, { l, r, get, label, onEdit, argmax = -1 }) {
  tbody.innerHTML = '';
  const k = r - l + 1;
  if (k > MAX_ROWS) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td colspan="3" class="muted">${fmt.format(k)} days selected — the table lists at most ${MAX_ROWS}. Select a shorter range on the chart to edit values here.</td>`;
    tbody.append(tr);
    return;
  }
  for (let i = l; i <= r; i++) {
    const tr = document.createElement('tr');
    if (i === argmax) tr.className = 'peak';
    const v = get(i);
    tr.innerHTML = `<td>${i + 1}</td><td>${label(i)}</td><td><input type="number" step="1" value="${v}" aria-label="Sales of day ${i + 1}" /></td>`;
    const input = tr.querySelector('input');
    input.addEventListener('change', () => {
      const nv = Number(input.value);
      if (nv !== v) onEdit(i, nv);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
    });
    tbody.append(tr);
  }
}
