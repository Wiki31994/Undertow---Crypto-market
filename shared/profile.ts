import type { TradeStore } from './footprint.ts';
import { fix, MIN, type Candle } from './util.ts';
import { pocIndex } from './footprint.ts';

export interface Profile {
  t0: number; t1: number; step: number; lo: number; buy: Float64Array; sell: Float64Array;
  poc: number; val: number; vah: number; hvn: number[]; lvn: number[]; total: number;
  /** Share of volume that came from real trades; below 1 the profile is approximate. */
  tradeShare: number;
}

/** Smallest band around the POC holding `share` of volume, grown toward the heavier pair of rows. */
export function valueArea(vol: ArrayLike<number>, poc: number, share = 0.7): [low: number, high: number] {
  let total = 0; for (let i = 0; i < vol.length; i++) total += vol[i];
  let lo = poc, hi = poc, sum = vol[poc] ?? 0;
  while (sum < total * share - 1e-9 && (lo > 0 || hi < vol.length - 1)) {
    const up = hi < vol.length - 1 ? vol[hi + 1] + (vol[hi + 2] ?? 0) : -1, down = lo > 0 ? vol[lo - 1] + (vol[lo - 2] ?? 0) : -1;
    if (up >= down) { const n = Math.min(2, vol.length - 1 - hi); hi += n; sum += up; }
    else { const n = Math.min(2, lo); lo -= n; sum += down; }
  }
  return [lo, hi];
}

/** Peaks (high-volume nodes) and valleys (low-volume nodes) of the smoothed profile. */
export function nodes(vol: ArrayLike<number>): { hvn: number[]; lvn: number[] } {
  const n = vol.length, r = Math.max(1, Math.round(n / 40)), win = Math.max(2, Math.round(n / 14)), s = new Float64Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) { let a = 0, w = 0; for (let k = -r; k <= r; k++) if (i + k >= 0 && i + k < n) { const c = r + 1 - Math.abs(k); a += vol[i + k] * c; w += c; } s[i] = a / w; mean += vol[i] / n; }
  const pick = (better: (a: number, b: number) => boolean) => {
    const out: number[] = [];
    for (let i = 1; i < n - 1; i++) { let ok = true; for (let k = Math.max(0, i - win); ok && k <= Math.min(n - 1, i + win); k++) if (k !== i && (better(s[k], s[i]) || (s[k] === s[i] && k < i))) ok = false; if (ok) out.push(i); }
    return out;
  };
  const hvn = pick((a, b) => a > b).filter((i) => s[i] > mean * 1.15);
  const lvn = pick((a, b) => a < b).filter((i) => s[i] < mean * 0.7 && hvn.some((h) => h < i) && hvn.some((h) => h > i));
  return { hvn, lvn };
}

/** Volume by price for t0..t1. Minutes held as trades are used exactly; anything else is spread evenly
 *  over the high-low range of its candle, which is only an approximation. */
export function buildProfile(t0: number, t1: number, step: number, store: TradeStore | null, fine: Candle[], coarse: Candle[], coarseMs: number): Profile | null {
  const rows = new Map<number, [number, number]>();
  let exact = 0, total = 0;
  const put = (i: number, b: number, s: number) => { const r = rows.get(i); if (r) { r[0] += b; r[1] += s; } else rows.set(i, [b, s]); total += b + s; };
  const spread = (c: Candle) => {
    const a = Math.floor(c.l / step + 1e-9), z = Math.floor(c.h / step + 1e-9), n = z - a + 1;
    for (let i = a; i <= z; i++) put(i, c.bv / n, (c.v - c.bv) / n);
  };
  const useFine = fine.length > 0 && fine[0].t <= t0;
  let cut = t1; // everything from `cut` on is covered by trades
  if (store && t1 > store.from) {
    cut = Math.max(t0, Math.ceil(store.from / MIN) * MIN); if (store.atStart) cut = t0;
    // Large candles cannot be split, so trades take over only from the next candle boundary.
    if (!useFine && cut > t0) cut = Math.min(t1, Math.ceil(cut / coarseMs) * coarseMs);
    const g = Math.max(1, Math.round(step / store.bin));
    for (const [m, b] of store.minutes) if (m >= cut && m < t1) for (let i = 0; i < b.len; i++) if (b.buy[i] || b.sell[i]) { put(Math.floor((b.lo + i) / g), b.buy[i], b.sell[i]); exact += b.buy[i] + b.sell[i]; }
  }
  if (cut > t0) {
    for (const c of useFine ? fine : coarse) if (c.t >= t0 && c.t < cut) spread(c);
  }
  if (!total) return null;
  let lo = Infinity, hi = -Infinity; for (const k of rows.keys()) { if (k < lo) lo = k; if (k > hi) hi = k; }
  const n = hi - lo + 1, buy = new Float64Array(n), sell = new Float64Array(n), vol = new Float64Array(n);
  for (const [k, [b, s]] of rows) { buy[k - lo] = b; sell[k - lo] = s; vol[k - lo] = b + s; }
  const poc = pocIndex(vol), [val, vah] = valueArea(vol, poc);
  return { t0, t1, step: fix(step), lo, buy, sell, poc, val, vah, ...nodes(vol), total, tradeShare: exact / total };
}
/** Middle price of row i. */
export const rowPrice = (p: { lo: number; step: number }, i: number) => (p.lo + i + 0.5) * p.step;
