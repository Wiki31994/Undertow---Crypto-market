import { DAY, type Candle } from './util.ts';

export function ema(values: number[], len: number): (number | null)[] {
  const k = 2 / (len + 1), out: (number | null)[] = [];
  let e = 0, sum = 0;
  values.forEach((v, i) => {
    if (i < len) { sum += v; e = sum / (i + 1); } else e = v * k + e * (1 - k);
    out.push(i >= len - 1 ? e : null);
  });
  return out;
}

/** Session VWAP, reset at 00:00 UTC. Quote volume / base volume is the exact traded average.
 *  A session whose start is not loaded is left blank instead of being guessed. */
export function sessionVwap(c: Candle[]): (number | null)[] {
  const out: (number | null)[] = [];
  let day = -1, pv = 0, v = 0, whole = false;
  for (const x of c) {
    const d = Math.floor(x.t / DAY);
    if (d !== day) { day = d; pv = v = 0; whole = x.t % DAY === 0; }
    pv += x.q; v += x.v;
    out.push(whole && v > 0 ? pv / v : null);
  }
  return out;
}

/** Cumulative volume delta from Binance's own taker-buy volume; optionally reset each UTC day. */
export function cvd(c: Candle[], daily: boolean): number[] {
  let s = 0, day = -1;
  return c.map((x) => {
    const d = Math.floor(x.t / DAY);
    if (daily && d !== day) s = 0;
    day = d;
    return (s += 2 * x.bv - x.v);
  });
}
