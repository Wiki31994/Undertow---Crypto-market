import { lowerBound, niceStep } from './util.ts';
import type { BookSample } from './orderbook.ts';

/** Average resting size per price row over a stretch of time. Row price = (lo + i) * bin. */
export interface HeatCol { t: number; dur: number; bin: number; lo: number; q: Float32Array }
export const COL = 5000, OLD_COL = 30_000, SPAN = 0.025;
const FINE_FOR = 2 * 3600_000, KEEP = 48 * 3600_000;
export const heatBin = (price: number, tick: number) => niceStep(price * 5e-5, tick);

export class HeatBuilder {
  private sum: Float64Array | null = null; private lo = 0; private n = 0; private t = 0;
  private bin: number; private dur: number;
  constructor(bin: number, dur = COL) { this.bin = bin; this.dur = dur; }
  /** Add one reading of the book. Returns the finished column when a new one starts. */
  add(now: number, s: BookSample): HeatCol | null {
    const t = Math.floor(now / this.dur) * this.dur;
    let done: HeatCol | null = null;
    if (t !== this.t) { done = this.current(); this.t = t; this.sum = null; }
    if (!this.sum) { this.sum = new Float64Array(s.bid.length); this.lo = s.lo; this.n = 0; }
    const shift = s.lo - this.lo;
    for (let i = 0; i < s.bid.length; i++) { const k = i + shift; if (k >= 0 && k < this.sum.length) this.sum[k] += s.bid[i] + s.ask[i]; }
    this.n++;
    return done;
  }
  current(): HeatCol | null { return this.sum && this.n ? { t: this.t, dur: this.dur, bin: this.bin, lo: this.lo, q: Float32Array.from(this.sum, (x) => x / this.n) } : null; }
  /** Forget a half-built column, e.g. after the book was lost. */
  cut() { this.sum = null; this.t = 0; }
}

/** Average several columns into one longer column. Time with no data is not averaged in as zero. */
export function mergeCols(cols: HeatCol[], t: number, dur: number): HeatCol {
  const bin = cols[0].bin, same = cols.filter((c) => c.bin === bin);
  const lo = Math.min(...same.map((c) => c.lo)), hi = Math.max(...same.map((c) => c.lo + c.q.length));
  const q = new Float32Array(hi - lo), w = new Float32Array(hi - lo);
  for (const c of same) for (let i = 0; i < c.q.length; i++) { q[c.lo - lo + i] += c.q[i] * c.dur; w[c.lo - lo + i] += c.dur; }
  for (let i = 0; i < q.length; i++) if (w[i]) q[i] /= w[i];
  return { t, dur, bin, lo, q };
}

export class HeatStore {
  cols: HeatCol[] = [];
  push(c: HeatCol) { this.cols.push(c); if (this.cols.length % 120 === 0) this.compact(c.t); }
  /** Add recorded columns wherever this store has nothing. */
  fill(past: HeatCol[]) {
    const out: HeatCol[] = [], all = [...this.cols.map((c) => ({ c, own: 1 })), ...past.map((c) => ({ c, own: 0 }))].sort((a, b) => a.c.t - b.c.t || b.own - a.own);
    for (const { c, own } of all) {
      const last = out.at(-1);
      if (last && c.t < last.t + last.dur - 1) { if (own) out[out.length - 1] = c; continue; }
      out.push(c);
    }
    this.cols = out;
  }
  private compact(now: number) {
    const cut = Math.floor((now - FINE_FOR) / OLD_COL) * OLD_COL;
    const fine = this.cols.filter((c) => c.t >= cut || c.dur >= OLD_COL).filter((c) => c.t > now - KEEP);
    const old = new Map<number, HeatCol[]>();
    for (const c of this.cols) if (c.t < cut && c.dur < OLD_COL) { const k = Math.floor(c.t / OLD_COL) * OLD_COL; (old.get(k) ?? old.set(k, []).get(k)!).push(c); }
    if (!old.size) return;
    for (const [k, v] of old) fine.push(mergeCols(v, k, OLD_COL));
    this.cols = fine.sort((a, b) => a.t - b.t);
  }
}

export interface HeatView { t0: number; t1: number; p0: number; p1: number; w: number; h: number }
/** Paint the visible part as RGBA pixels. Times and prices without data stay fully transparent. */
export function renderHeat(cols: HeatCol[], v: HeatView, minQty: number, bright: number, paper = false): Uint8ClampedArray<ArrayBuffer> {
  const { w, h } = v, val = new Float32Array(w * h), out = new Uint8ClampedArray(w * h * 4);
  const dt = (v.t1 - v.t0) / w, dp = (v.p1 - v.p0) / h;
  const seen: number[] = [];
  let i = lowerBound(cols.length, (k) => cols[k].t + cols[k].dur <= v.t0);
  for (; i < cols.length && cols[i].t < v.t1; i++) {
    const c = cols[i];
    const x0 = Math.max(0, Math.floor((c.t - v.t0) / dt)), x1 = Math.min(w, Math.max(x0 + 1, Math.floor((c.t + c.dur - v.t0) / dt)));
    const r0 = Math.max(0, Math.floor(v.p0 / c.bin) - c.lo), r1 = Math.min(c.q.length, Math.ceil(v.p1 / c.bin) - c.lo);
    for (let r = r0; r < r1; r++) {
      const q = c.q[r];
      if (q <= 0 || q < minQty) continue;
      if ((r + i) % 7 === 0) seen.push(q);
      const top = (v.p1 - (c.lo + r + 1) * c.bin) / dp, y0 = Math.max(0, Math.round(top)), y1 = Math.min(h, Math.max(y0 + 1, Math.round(top + c.bin / dp)));
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = y * w + x; if (q > val[k]) val[k] = q; }
    }
  }
  if (!seen.length) return out;
  seen.sort((a, b) => a - b);
  // Full brightness = the top 1% of sizes on screen, scaled by the brightness control.
  const lut = paper ? PAPER : LUT, ref = seen[Math.floor(seen.length * 0.99)] / bright;
  for (let k = 0; k < val.length; k++) {
    if (!val[k]) continue;
    const c = Math.min(255, Math.floor(255 * Math.sqrt(val[k] / ref) ** 1.5)) * 4;
    out[k * 4] = lut[c]; out[k * 4 + 1] = lut[c + 1]; out[k * 4 + 2] = lut[c + 2]; out[k * 4 + 3] = lut[c + 3];
  }
  return out;
}
/** One hue, dark to light violet, so it cannot be confused with the buy and sell colours. */
const ramp = (stops: number[][]) => {
  const t = new Uint8Array(1024);
  for (let i = 0; i < 256; i++) {
    const x = i / 255; let k = 1; while (stops[k][0] < x) k++;
    const a = stops[k - 1], b = stops[k], f = (x - a[0]) / (b[0] - a[0]);
    for (let j = 0; j < 4; j++) t[i * 4 + j] = a[j + 1] + (b[j + 1] - a[j + 1]) * f;
  }
  return t;
};
const LUT = ramp([[0, 40, 32, 90, 0], [0.15, 52, 42, 112, 90], [0.5, 104, 82, 196, 190], [0.8, 168, 146, 246, 225], [1, 240, 234, 255, 245]]);
/** For light backgrounds the scale runs the other way: more orders = darker. */
const PAPER = ramp([[0, 220, 213, 250, 0], [0.15, 212, 203, 249, 100], [0.5, 160, 140, 234, 185], [0.8, 104, 78, 200, 220], [1, 56, 30, 136, 245]]);

/** Binary form used by the recorder: repeated [t f64, dur f64, bin f64, lo i32, n u32, n x f32]. */
export function encodeCol(c: HeatCol): Uint8Array<ArrayBuffer> {
  const b = new ArrayBuffer(32 + c.q.length * 4), d = new DataView(b);
  d.setFloat64(0, c.t, true); d.setFloat64(8, c.dur, true); d.setFloat64(16, c.bin, true); d.setInt32(24, c.lo, true); d.setUint32(28, c.q.length, true);
  new Float32Array(b, 32).set(c.q);
  return new Uint8Array(b);
}
export function decodeCols(u: Uint8Array): HeatCol[] {
  const out: HeatCol[] = [], d = new DataView(u.buffer, u.byteOffset, u.byteLength);
  for (let p = 0; p + 32 <= u.byteLength;) {
    const n = d.getUint32(p + 28, true), end = p + 32 + n * 4;
    if (end > u.byteLength) break; // a half-written last record is ignored
    out.push({ t: d.getFloat64(p, true), dur: d.getFloat64(p + 8, true), bin: d.getFloat64(p + 16, true), lo: d.getInt32(p + 24, true), q: new Float32Array(Uint8Array.prototype.slice.call(u, p + 32, end).buffer) });
    p = end;
  }
  return out;
}
