/**
 * TimelineChart — canvas time series with per-pixel min/max downsampling
 * and drag-to-select a day range.
 *
 * Downsampling: with n values and W pixel columns, column c covers slots
 * [floor(c*n/W), floor((c+1)*n/W) - 1]. We keep the min and the max of each
 * column and draw one vertical stroke from min to max, so a 1,000,000-day
 * series is drawn with about W strokes but no spike is ever hidden
 * (an average would hide the 11.11 / Black Friday peaks).
 *   setData: O(n)   draw: O(W)   memory: 2 x W x 8 bytes for the columns.
 * When n is small (n <= W / 3) every day is drawn as its own bar instead.
 *
 * The chart never computes totals: it only draws the values it is given
 * (engine.toArray()) and reports the selected range through onSelect(l, r),
 * 0-based inclusive.
 */
const PAD = { left: 72, right: 12, top: 12, bottom: 30 };
const COLORS = {
  band: '#9fc3e0',
  line: '#1f5f8b',
  bar: '#4f8fc0',
  sel: 'rgba(240, 160, 30, 0.22)',
  selEdge: '#d9822b',
  axis: '#5b6675',
  grid: '#e8ecf1',
};

export class TimelineChart {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} opts
   * @param {(l: number, r: number) => void} opts.onSelect  called on mouse release
   * @param {(i: number) => string} [opts.label]           x label of slot i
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

    canvas.addEventListener('pointerdown', (e) => this._down(e));
    canvas.addEventListener('pointermove', (e) => this._move(e));
    canvas.addEventListener('pointerup', (e) => this._up(e));
    canvas.addEventListener('pointerleave', () => this.onHover(''));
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
    for (let i = 0; i < n; i++) {
      if (values[i] < lo) lo = values[i];
      if (values[i] > hi) hi = values[i];
    }
    this.yLo = lo;
    this.yHi = hi === lo ? lo + 1 : hi * 1.05;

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

    this._axes(W, H);

    if (this.barMode) {
      const bw = W / n;
      ctx.fillStyle = COLORS.bar;
      const y0 = this._y(0);
      for (let i = 0; i < n; i++) {
        const y = this._y(this.values[i]);
        ctx.fillRect(PAD.left + i * bw + bw * 0.12, Math.min(y, y0), bw * 0.76, Math.abs(y0 - y));
      }
      if (n <= 31) {
        ctx.fillStyle = COLORS.axis;
        ctx.font = '11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        for (let i = 0; i < n; i++) {
          const y = this._y(this.values[i]);
          ctx.fillText(new Intl.NumberFormat('en-US').format(this.values[i]), PAD.left + (i + 0.5) * bw, y - 4);
        }
      }
    } else {
      // light band 0..max, dark stroke min..max per pixel column
      ctx.fillStyle = COLORS.band;
      const y0 = this._y(Math.max(0, this.yLo));
      for (let c = 0; c < W; c++) {
        const yMax = this._y(this.colMax[c]);
        ctx.fillRect(PAD.left + c, yMax, 1, y0 - yMax);
      }
      ctx.strokeStyle = COLORS.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let c = 0; c < W; c++) {
        const x = PAD.left + c + 0.5;
        ctx.moveTo(x, this._y(this.colMin[c]));
        ctx.lineTo(x, this._y(this.colMax[c]) - 0.5);
      }
      ctx.stroke();
    }

    const s = this.drag != null ? this.dragSel : this.sel;
    if (s) {
      const [l, r] = s;
      const x1 = this._x(l);
      const x2 = this._x(r + 1);
      ctx.fillStyle = COLORS.sel;
      ctx.fillRect(x1, PAD.top, Math.max(1, x2 - x1), H);
      ctx.strokeStyle = COLORS.selEdge;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x1, PAD.top, Math.max(1, x2 - x1), H);
    }
  }

  // ---------- geometry ----------
  _resize() {
    this.dpr = window.devicePixelRatio || 1;
    this.cssW = this.canvas.clientWidth || 800;
    this.cssH = this.canvas.clientHeight || 260;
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

  _axes(W, H) {
    const { ctx } = this;
    const fmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
    ctx.font = '11px system-ui, sans-serif';
    ctx.lineWidth = 1;

    // y grid: 4 lines
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let k = 0; k <= 4; k++) {
      const v = this.yLo + ((this.yHi - this.yLo) * k) / 4;
      const y = Math.round(this._y(v)) + 0.5;
      ctx.strokeStyle = COLORS.grid;
      ctx.beginPath();
      ctx.moveTo(PAD.left, y);
      ctx.lineTo(PAD.left + W, y);
      ctx.stroke();
      ctx.fillStyle = COLORS.axis;
      ctx.fillText(fmt.format(v), PAD.left - 6, y);
    }

    // x ticks: up to 6 day labels
    const n = this.values.length;
    const ticks = Math.min(6, n);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let k = 0; k < ticks; k++) {
      const i = ticks === 1 ? 0 : Math.round((k * (n - 1)) / (ticks - 1));
      let x = this._x(i + 0.5);
      ctx.textAlign = 'center';
      if (n > 31 && k === 0) { x = PAD.left; ctx.textAlign = 'left'; }
      if (n > 31 && k === ticks - 1) { x = PAD.left + W; ctx.textAlign = 'right'; }
      ctx.fillStyle = COLORS.axis;
      ctx.fillText(`Day ${i + 1}`, x, PAD.top + H + 4);
      if (n > 31) ctx.fillText(this.label(i), x, PAD.top + H + 16);
    }
    ctx.textBaseline = 'alphabetic';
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
    if (this.drag != null) {
      this.dragSel = [Math.min(this.drag, i), Math.max(this.drag, i)];
      this.draw();
      this.onHover(`Selecting days ${this.dragSel[0] + 1} – ${this.dragSel[1] + 1}`);
    } else if (this.barMode) {
      this.onHover(`Day ${i + 1} (${this.label(i)}): ${new Intl.NumberFormat('en-US').format(this.values[i])}`);
    } else {
      const c = Math.min(this._plotW() - 1, Math.max(0, Math.floor(e.clientX - this.canvas.getBoundingClientRect().left - PAD.left)));
      const fmt = new Intl.NumberFormat('en-US');
      this.onHover(`Around day ${i + 1} (${this.label(i)}): pixel column min ${fmt.format(this.colMin[c])}, max ${fmt.format(this.colMax[c])}`);
    }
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
