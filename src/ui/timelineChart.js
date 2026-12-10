/**
 * TimelineChart: canvas time series with per-pixel min/max downsampling
 * and drag-to-select a day range.
 *
 * Downsampling: with n values and W pixel columns, column c covers slots
 * [floor(c*n/W), floor((c+1)*n/W) - 1]. We keep the min and the max of each
 * column and draw the band between them, so a 1,000,000-day series is drawn
 * with about W strokes and no spike is ever hidden (an average would hide
 * the 11.11 / Black Friday peaks).
 *   setData: O(n)   draw: O(W)   memory: 2 x W x 8 bytes for the columns.
 * When n is small (n <= W / 3) every day is drawn as its own bar instead.
 *
 * Drawn on top of the data: the highest day of the series (found in setData,
 * O(n)) with a short callout, the selected range as a shaded band with a
 * bracket and its day numbers, and a crosshair under the pointer.
 *
 * The chart never computes totals: it only draws the values it is given
 * (engine.toArray()) and reports the selected range through onSelect(l, r),
 * 0-based inclusive.
 */
const PAD = { left: 58, right: 16, top: 30, bottom: 40 };
const COLORS = {
  areaTop: 'rgba(14, 107, 102, 0.30)',
  areaBottom: 'rgba(14, 107, 102, 0.03)',
  band: '#0e6b66',
  bar: '#5f9e98',
  barSel: '#c4572e',
  sel: 'rgba(196, 87, 46, 0.10)',
  selEdge: '#c4572e',
  axis: '#858d8f',
  ink: '#1f2a2e',
  grid: '#ebe5d8',
  peak: '#c4572e',
  cross: 'rgba(31, 42, 46, 0.35)',
};
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const full = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** Round step (1, 2, 2.5 or 5 x 10^k) giving about `count` intervals over span. */
function niceStep(span, count) {
  const raw = span / Math.max(1, count);
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw * 0.999);
}

export class TimelineChart {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} opts
   * @param {(l: number, r: number) => void} opts.onSelect  called on mouse release
   * @param {(i: number) => string} [opts.label]           date label of slot i
   * @param {(text: string) => void} [opts.onHover]
   */
  constructor(canvas, { onSelect, label = (i) => String(i + 1), onHover = () => {} }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSelect = onSelect;
    this.label = label;
    this.onHover = onHover;
    this.values = [];
    this.sel = null; // [l, r]
    this.drag = null; // anchor slot while dragging
    this.hoverX = null;

    canvas.addEventListener('pointerdown', (e) => this._down(e));
    canvas.addEventListener('pointermove', (e) => this._move(e));
    canvas.addEventListener('pointerup', (e) => this._up(e));
    canvas.addEventListener('pointerleave', () => {
      this.hoverX = null;
      this.onHover('');
      this.draw();
    });
    new ResizeObserver(() => this.setData(this.values)).observe(canvas);
  }

  /** Replace the series (any array-like of numbers). O(n). */
  setData(values) {
    this.values = values;
    this._resize();
    const n = values.length;
    const W = this._plotW();
    this.barMode = n <= W / 3;

    let lo = 0;
    let hi = 0;
    let peak = -1;
    for (let i = 0; i < n; i++) {
      if (values[i] < lo) lo = values[i];
      if (values[i] > hi) {
        hi = values[i];
        peak = i;
      }
    }
    this.peak = peak;
    const step = niceStep(Math.max(1, hi - lo), 4);
    this.yStep = step;
    this.yLo = Math.floor(lo / step) * step;
    this.yHi = Math.max(this.yLo + step, Math.ceil((hi * 1.08) / step) * step);

    if (!this.barMode) {
      this.colMin = new Float64Array(W);
      this.colMax = new Float64Array(W);
      for (let c = 0; c < W; c++) {
        const a = Math.floor((c * n) / W);
        const b = Math.max(a, Math.floor(((c + 1) * n) / W) - 1);
        let mn = Infinity;
        let mx = -Infinity;
        for (let i = a; i <= b; i++) {
          const v = values[i];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
        this.colMin[c] = mn;
        this.colMax[c] = mx;
      }
    }
    this.draw();
  }

  /** Highlight [l, r] (0-based inclusive) without firing onSelect. */
  setSelection(l, r) {
    this.sel = [l, r];
    this.draw();
  }

  draw() {
    const { ctx } = this;
    const n = this.values.length;
    const W = this._plotW();
    const H = this._plotH();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cssW, this.cssH);
    if (n === 0) return;

    const s = this.drag != null ? this.dragSel : this.sel;
    this._grid(W, H);
    if (s) this._selectionBand(s, H);

    if (this.barMode) this._bars(W, s);
    else this._area(W, H);

    this._xAxis(W, H);
    if (s) this._selectionBracket(s);
    if (!this.barMode && this.peak >= 0) this._peakCallout(W);
    this._crosshair(H);
  }

  // ---------- layers ----------
  _grid(W, H) {
    const { ctx } = this;
    ctx.font = `11px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let v = this.yLo; v <= this.yHi + this.yStep / 2; v += this.yStep) {
      const y = Math.round(this._y(v)) + 0.5;
      ctx.strokeStyle = COLORS.grid;
      ctx.lineWidth = 1;
      ctx.setLineDash(v === 0 ? [] : [2, 4]);
      ctx.beginPath();
      ctx.moveTo(PAD.left, y);
      ctx.lineTo(PAD.left + W, y);
      ctx.stroke();
      ctx.fillStyle = COLORS.axis;
      ctx.fillText(v === 0 ? '0' : compact.format(v), PAD.left - 8, y);
    }
    ctx.setLineDash([]);
    // unit, written once above the axis instead of rotated
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = COLORS.axis;
    ctx.fillText('thousand VND per day', PAD.left - 50, PAD.top - 14);
  }

  _area(W, H) {
    const { ctx } = this;
    const base = this._y(Math.max(0, this.yLo));
    // soft area under the daily maximum
    const grad = ctx.createLinearGradient(0, PAD.top, 0, PAD.top + H);
    grad.addColorStop(0, COLORS.areaTop);
    grad.addColorStop(1, COLORS.areaBottom);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(PAD.left, base);
    for (let c = 0; c < W; c++) ctx.lineTo(PAD.left + c + 0.5, this._y(this.colMax[c]));
    ctx.lineTo(PAD.left + W, base);
    ctx.closePath();
    ctx.fill();
    // the min..max band of each pixel column, in the solid colour
    ctx.strokeStyle = COLORS.band;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c < W; c++) {
      const x = PAD.left + c + 0.5;
      ctx.moveTo(x, this._y(this.colMin[c]) + 0.5);
      ctx.lineTo(x, this._y(this.colMax[c]) - 0.5);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  _bars(W, s) {
    const { ctx } = this;
    const n = this.values.length;
    const bw = W / n;
    const y0 = this._y(Math.max(0, this.yLo));
    const gap = Math.min(10, bw * 0.22);
    for (let i = 0; i < n; i++) {
      const v = this.values[i];
      const y = this._y(v);
      const inSel = s && i >= s[0] && i <= s[1];
      ctx.fillStyle = inSel ? COLORS.barSel : COLORS.bar;
      const x = PAD.left + i * bw + gap / 2;
      const w = Math.max(1, bw - gap);
      const h = Math.abs(y0 - y);
      const r = Math.min(4, w / 2, h);
      ctx.beginPath();
      if (v >= 0) {
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y0);
      } else {
        ctx.rect(x, y0, w, h);
      }
      ctx.fill();
    }
    if (n <= 31) {
      ctx.font = `600 11px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      for (let i = 0; i < n; i++) {
        const inSel = s && i >= s[0] && i <= s[1];
        ctx.fillStyle = inSel ? COLORS.barSel : COLORS.ink;
        ctx.fillText(full.format(this.values[i]), PAD.left + (i + 0.5) * bw, this._y(this.values[i]) - 6);
      }
    }
  }

  _xAxis(W, H) {
    const { ctx } = this;
    const n = this.values.length;
    const yAxis = PAD.top + H;
    ctx.strokeStyle = '#cfc6b4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD.left, yAxis + 0.5);
    ctx.lineTo(PAD.left + W, yAxis + 0.5);
    ctx.stroke();

    ctx.font = `11px ${FONT}`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    if (n <= 31) {
      const bw = W / n;
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = COLORS.axis;
        ctx.fillText(`Day ${i + 1}`, PAD.left + (i + 0.5) * bw, yAxis + 6);
      }
      return;
    }
    // round day numbers (every 20,000 days, 2,000 days, ...) with their year below
    const step = niceStep(n, Math.max(3, Math.floor(W / 150)));
    for (let d = step; d <= n; d += step) {
      const x = Math.round(this._x(d - 1) + 0.5) + 0.5;
      if (x > PAD.left + W - 20) break;
      ctx.strokeStyle = '#cfc6b4';
      ctx.beginPath();
      ctx.moveTo(x, yAxis);
      ctx.lineTo(x, yAxis + 4);
      ctx.stroke();
      ctx.fillStyle = COLORS.ink;
      ctx.fillText(`Day ${full.format(d)}`, x, yAxis + 7);
      ctx.fillStyle = COLORS.axis;
      ctx.fillText(this.label(d - 1).slice(0, n > 2000 ? 4 : 7), x, yAxis + 21);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.axis;
    ctx.fillText(this.label(0).slice(0, 4), PAD.left, yAxis + 21);
  }

  _selectionBand([l, r], H) {
    const { ctx } = this;
    const x1 = this._x(l);
    const x2 = Math.max(x1 + 2, this._x(r + 1));
    ctx.fillStyle = COLORS.sel;
    ctx.fillRect(x1, PAD.top, x2 - x1, H);
  }

  /** A bracket above the plot with the selected days, the way you would mark a printout. */
  _selectionBracket([l, r]) {
    const { ctx } = this;
    const x1 = this._x(l);
    const x2 = Math.max(x1 + 2, this._x(r + 1));
    const y = PAD.top - 4;
    ctx.strokeStyle = COLORS.selEdge;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x1, y + 5);
    ctx.lineTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.lineTo(x2, y + 5);
    ctx.stroke();
    const text = l === r ? `day ${full.format(l + 1)}` : `days ${full.format(l + 1)}–${full.format(r + 1)}`;
    ctx.font = `600 11px ${FONT}`;
    const tw = ctx.measureText(text).width;
    let tx = (x1 + x2) / 2 - tw / 2;
    tx = Math.min(Math.max(tx, PAD.left + 120), PAD.left + this._plotW() - tw);
    ctx.fillStyle = '#fffdf9';
    ctx.fillRect(tx - 4, y - 15, tw + 8, 14);
    ctx.fillStyle = COLORS.selEdge;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, tx, y - 4);
  }

  _peakCallout(W) {
    const { ctx } = this;
    const i = this.peak;
    const x = this._x(i + 0.5);
    const y = this._y(this.values[i]);
    ctx.fillStyle = COLORS.peak;
    ctx.strokeStyle = '#fffdf9';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const text = `highest day: ${full.format(this.values[i])} on ${this.label(i)}`;
    ctx.font = `11px ${FONT}`;
    const tw = ctx.measureText(text).width;
    const left = x + 14 + tw > PAD.left + W;
    const tx = left ? x - 14 - tw : x + 14;
    const ty = y + 4;
    ctx.strokeStyle = COLORS.peak;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + (left ? -5 : 5), y);
    ctx.lineTo(left ? tx + tw + 3 : tx - 3, ty - 4);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,253,249,0.9)';
    ctx.fillRect(tx - 3, ty - 12, tw + 6, 16);
    ctx.fillStyle = COLORS.peak;
    ctx.textAlign = 'left';
    ctx.fillText(text, tx, ty);
  }

  _crosshair(H) {
    if (this.hoverX == null || this.drag != null) return;
    const { ctx } = this;
    ctx.strokeStyle = COLORS.cross;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(Math.round(this.hoverX) + 0.5, PAD.top);
    ctx.lineTo(Math.round(this.hoverX) + 0.5, PAD.top + H);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // ---------- geometry ----------
  _resize() {
    this.dpr = window.devicePixelRatio || 1;
    this.cssW = this.canvas.clientWidth || 800;
    this.cssH = this.canvas.clientHeight || 280;
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
  }

  _plotW() {
    return Math.max(10, Math.floor((this.cssW ?? this.canvas.clientWidth) - PAD.left - PAD.right));
  }

  _plotH() {
    return Math.max(10, this.cssH - PAD.top - PAD.bottom);
  }

  /** Left edge (css px) of slot i; i may equal n for the right edge. */
  _x(i) {
    return PAD.left + (i / this.values.length) * this._plotW();
  }

  _y(v) {
    const H = this._plotH();
    return PAD.top + H - ((v - this.yLo) / (this.yHi - this.yLo)) * H;
  }

  /** Slot under a css x coordinate, clamped to [0, n - 1]. */
  _slotAt(clientX) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left - PAD.left;
    const i = Math.floor((x / this._plotW()) * this.values.length);
    return Math.min(this.values.length - 1, Math.max(0, i));
  }

  // ---------- drag-select ----------
  _down(e) {
    if (!this.values.length) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.drag = this._slotAt(e.clientX);
    this.dragSel = [this.drag, this.drag];
    this.draw();
  }

  _move(e) {
    if (!this.values.length) return;
    const i = this._slotAt(e.clientX);
    const px = e.clientX - this.canvas.getBoundingClientRect().left;
    this.hoverX = Math.min(PAD.left + this._plotW(), Math.max(PAD.left, px));
    if (this.drag != null) {
      this.dragSel = [Math.min(this.drag, i), Math.max(this.drag, i)];
      this.onHover(`Selecting days ${full.format(this.dragSel[0] + 1)} – ${full.format(this.dragSel[1] + 1)}`);
    } else if (this.barMode) {
      this.onHover(`Day ${i + 1} · ${this.label(i)} · ${full.format(this.values[i])} thousand VND`);
    } else {
      const c = Math.min(this._plotW() - 1, Math.max(0, Math.floor(px - PAD.left)));
      this.onHover(`Around day ${full.format(i + 1)} · ${this.label(i)} · this pixel covers values from ${full.format(this.colMin[c])} to ${full.format(this.colMax[c])}`);
    }
    this.draw();
  }

  _up() {
    if (this.drag == null) return;
    const [l, r] = this.dragSel;
    this.drag = null;
    this.sel = [l, r];
    this.draw();
    this.onSelect(l, r);
  }
}
