import { fix, niceStep, MIN } from './util.ts';

/** Smallest price bin kept in memory: the tick itself, or ~0.001% of price for very fine ticks. */
export const baseBin = (price: number, tick: number) => niceStep(price * 1e-5, tick);

/** Traded volume in one minute, by price bin and aggressor side, plus the running-delta extremes. */
export class Bucket {
  lo = 0; len = 0;
  buy = new Float64Array(0); sell = new Float64Array(0);
  delta = 0; min = 0; max = 0;

  private fit(bin: number) {
    if (this.len && bin >= this.lo && bin < this.lo + this.len) return;
    if (this.len === 0) { this.lo = bin; this.len = 1; if (!this.buy.length) { this.buy = new Float64Array(8); this.sell = new Float64Array(8); } return; }
    const lo = Math.min(this.lo, bin), hi = Math.max(this.lo + this.len - 1, bin), len = hi - lo + 1;
    if (len > this.buy.length || lo < this.lo) {
      const cap = Math.ceil(len * 1.5), // sized from what is used, never from the old capacity
        b = new Float64Array(cap), s = new Float64Array(cap);
      b.set(this.buy.subarray(0, this.len), this.lo - lo); s.set(this.sell.subarray(0, this.len), this.lo - lo);
      this.buy = b; this.sell = s; this.lo = lo;
    }
    this.len = len;
  }
  /** Trades must be added in the order they happened. isSell = Binance's m flag (buyer was the maker). */
  add(bin: number, qty: number, isSell: boolean) {
    this.fit(bin);
    if (isSell) { this.sell[bin - this.lo] += qty; this.delta -= qty; if (this.delta < this.min) this.min = this.delta; }
    else { this.buy[bin - this.lo] += qty; this.delta += qty; if (this.delta > this.max) this.max = this.delta; }
  }
  /** Merge a bucket holding trades that happened BEFORE this one's, keeping min/max delta exact. */
  prepend(e: Bucket) {
    if (!e.len) return;
    this.fit(e.lo); this.fit(e.lo + e.len - 1);
    for (let i = 0; i < e.len; i++) { this.buy[e.lo - this.lo + i] += e.buy[i]; this.sell[e.lo - this.lo + i] += e.sell[i]; }
    this.min = Math.min(e.min, e.delta + this.min);
    this.max = Math.max(e.max, e.delta + this.max);
    this.delta += e.delta;
  }
}

export const IMB_BUY = 1, IMB_SELL = 2, STACKED = 4;
export interface FpCandle {
  t: number; group: number;
  /** Index of the lowest row; row price = (lo + i) * group. */
  lo: number; buy: Float64Array; sell: Float64Array; flags: Uint8Array;
  total: number; delta: number; min: number; max: number; poc: number;
  complete: boolean;
}
export interface ImbOpts { ratio: number; minVol: number; stack: number }

/** Diagonal imbalance: buyers at a price are compared with sellers one row LOWER, and sellers with
 *  buyers one row HIGHER. A row with nothing opposite counts only if it passes the minimum volume. */
export function imbalances(buy: ArrayLike<number>, sell: ArrayLike<number>, o: ImbOpts): Uint8Array {
  const n = buy.length, f = new Uint8Array(n), floor = Math.max(o.minVol, 1e-12);
  for (let i = 0; i < n; i++) {
    if (i > 0 && buy[i] >= floor && buy[i] >= o.ratio * sell[i - 1]) f[i] |= IMB_BUY;
    if (i < n - 1 && sell[i] >= floor && sell[i] >= o.ratio * buy[i + 1]) f[i] |= IMB_SELL;
  }
  for (const side of [IMB_BUY, IMB_SELL]) {
    for (let i = 0, run = 0; i <= n; i++) {
      if (i < n && f[i] & side) { run++; continue; }
      if (run >= o.stack) for (let k = i - run; k < i; k++) f[k] |= STACKED;
      run = 0;
    }
  }
  return f;
}

/** Row with the most volume; ties go to the row nearest the middle of the range. */
export function pocIndex(vol: ArrayLike<number>): number {
  let best = 0; const mid = (vol.length - 1) / 2;
  for (let i = 1; i < vol.length; i++) if (vol[i] > vol[best] || (vol[i] === vol[best] && Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  return best;
}

export class TradeStore {
  readonly bin: number;
  private tick: number; private binTicks: number;
  minutes = new Map<number, Bucket>();
  firstId = 0; lastId = 0;
  /** Time of the oldest trade held. Everything after it is covered without gaps. */
  from = Infinity;
  /** True when Binance has nothing older than what is held. */
  atStart = false;

  constructor(tick: number, price: number) { this.tick = tick; this.bin = baseBin(price, tick); this.binTicks = Math.round(this.bin / tick); }
  binOf(p: number) { return Math.floor(Math.round(p / this.tick) / this.binTicks); }

  add(id: number, t: number, p: number, q: number, isSell: boolean) {
    const m = Math.floor(t / MIN) * MIN;
    let b = this.minutes.get(m);
    if (!b) this.minutes.set(m, (b = new Bucket()));
    b.add(this.binOf(p), q, isSell);
    if (!this.firstId) { this.firstId = id; this.from = t; }
    this.lastId = id;
    return m;
  }
  /** Older trades, oldest first, ending right before firstId. Returns the minutes that changed. */
  prepend(rows: Float64Array): number[] {
    const part = new Map<number, Bucket>();
    for (let i = 0; i < rows.length; i += 4) {
      const m = Math.floor(rows[i + 1] / MIN) * MIN;
      let b = part.get(m);
      if (!b) part.set(m, (b = new Bucket()));
      b.add(this.binOf(rows[i + 2]), Math.abs(rows[i + 3]), rows[i + 3] < 0);
    }
    for (const [m, b] of part) { const cur = this.minutes.get(m); if (cur) cur.prepend(b); else this.minutes.set(m, b); }
    if (rows.length) { this.firstId = rows[0]; this.from = rows[1]; }
    return [...part.keys()];
  }
  covers(t: number) { return this.atStart ? t >= this.from - MIN : this.from < t; }

  /** Combine minutes into one candle with rows of `group` price (a whole multiple of the bin). */
  candle(t: number, tf: number, group: number, imb: ImbOpts): FpCandle | null {
    const g = Math.max(1, Math.round(group / this.bin));
    let lo = Infinity, hi = -Infinity;
    const parts: Bucket[] = [];
    for (let m = t; m < t + tf; m += MIN) {
      const b = this.minutes.get(m);
      if (!b?.len) continue;
      parts.push(b); lo = Math.min(lo, Math.floor(b.lo / g)); hi = Math.max(hi, Math.floor((b.lo + b.len - 1) / g));
    }
    if (!parts.length) return null;
    const n = hi - lo + 1, buy = new Float64Array(n), sell = new Float64Array(n), vol = new Float64Array(n);
    let delta = 0, min = 0, max = 0, total = 0;
    for (const b of parts) {
      for (let i = 0; i < b.len; i++) { const r = Math.floor((b.lo + i) / g) - lo; buy[r] += b.buy[i]; sell[r] += b.sell[i]; }
      min = Math.min(min, delta + b.min); max = Math.max(max, delta + b.max); delta += b.delta;
    }
    for (let i = 0; i < n; i++) { vol[i] = buy[i] + sell[i]; total += vol[i]; }
    return { t, group: fix(g * this.bin), lo, buy, sell, flags: imbalances(buy, sell, imb), total, delta, min, max, poc: pocIndex(vol), complete: this.covers(t) };
  }
}

/** Row size giving roughly 14 rows in a typical candle of this coin and candle length. */
export function autoGroup(candles: { h: number; l: number }[], bin: number): number {
  const r = candles.slice(-60).map((c) => c.h - c.l).sort((a, b) => a - b);
  return niceStep(Math.max(bin, (r[Math.floor(r.length / 2)] ?? 0) / 14), bin);
}
