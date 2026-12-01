/**
 * Dec 1 GUI skeleton: proves the engines run in the browser and walks the
 * catalog demo (query days 2-4 = 12, set day 3 to 10, query again = 15).
 * The canvas chart, drag-select and cost chart arrive on Dec 4 (W4).
 *
 * Every number shown comes from the running engines; the reference column
 * comes from a separate NaiveEngine holding the same data.
 */
import { ENGINES, createEngine } from '../engines/registry.js';
import { NaiveEngine } from '../engines/NaiveEngine.js';
import { generateSales, slotLabel, CATALOG_EXAMPLE } from '../data/salesGenerator.js';
import { toIndex, toDay } from '../core/validate.js';
import { COUNTER, resetCounter } from '../core/counter.js';

const $ = (id) => document.getElementById(id);
const fmt = new Intl.NumberFormat('en-US');

let engine = null;
let reference = null;

// engine dropdown from the registry
for (const id of Object.keys(ENGINES)) {
  $('engine').append(new Option(id, id));
}
$('engine').value = 'prefix';

function load() {
  const kind = $('dataset').value;
  const values = kind === 'catalog' ? CATALOG_EXAMPLE : generateSales(Number(kind), Number($('seed').value));
  engine = createEngine($('engine').value).build(values);
  reference = new NaiveEngine().build(values);
  $('to').max = $('from').max = $('editDay').max = engine.len;
  showMessage(`Loaded ${fmt.format(engine.len)} days into "${engine.id}".`, false);
  runQuery();
}

function runQuery() {
  try {
    const l = toIndex(Number($('from').value));
    const r = toIndex(Number($('to').value));

    resetCounter();
    const t0 = performance.now();
    const res = engine.query(l, r);
    const ms = performance.now() - t0;
    const touched = COUNTER.touched;

    const want = reference.query(l, r); // outside the timed region
    const match = want.sum === res.sum && want.count === res.count;

    $('total').textContent = `${fmt.format(res.sum)}`;
    $('days').textContent = fmt.format(res.count);
    $('ref').innerHTML = `${fmt.format(want.sum)} <span class="${match ? 'ok' : 'bad'}">${match ? '✓' : '✗'}</span>`;
    $('time').textContent = `${ms.toFixed(3)} ms`;
    $('touched').textContent = fmt.format(touched);
    $('bytes').textContent = `${fmt.format(engine.bytes())} B`;
    renderTable(l, r);
    showMessage('', false);
  } catch (err) {
    showMessage(err.message, true);
  }
}

function editValue() {
  try {
    const i = toIndex(Number($('editDay').value));
    const v = Number($('editValue').value);
    resetCounter();
    engine.pointSet(i, v);
    reference.pointSet(i, v);
    showMessage(`Day ${toDay(i)} set to ${fmt.format(v)} (update touched ${fmt.format(COUNTER.touched)} elements).`, false);
    runQuery();
  } catch (err) {
    showMessage(err.message, true);
  }
}

function renderTable(l, r) {
  const body = $('rangeTable').querySelector('tbody');
  body.innerHTML = '';
  if (r - l + 1 > 50) {
    body.innerHTML = '<tr><td colspan="3">Range longer than 50 days: table hidden</td></tr>';
    return;
  }
  for (let i = l; i <= r; i++) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${toDay(i)}</td><td>${slotLabel(i)}</td><td>${fmt.format(engine.pointGet(i))}</td>`;
    body.append(tr);
  }
}

function showMessage(text, isError) {
  $('message').textContent = text;
  $('message').style.color = isError ? '#c62828' : '#1a7f37';
}

$('load').addEventListener('click', load);
$('engine').addEventListener('change', load);
$('query').addEventListener('click', runQuery);
$('edit').addEventListener('click', editValue);

load();
