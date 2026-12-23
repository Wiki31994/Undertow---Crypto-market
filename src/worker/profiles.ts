import { buildProfile, rowPrice, type Profile } from '../../shared/profile.ts';
import type { TradeStore } from '../../shared/footprint.ts';
import { DAY, MIN, niceStep, type Candle } from '../../shared/util.ts';
import { getJson, now, sleep } from './api.ts';

export interface SessionProfile extends Profile { /** When price came back to this POC; null = still untested. */ tested: number | null }
export interface ProfileOpts { visible: boolean; sessions: boolean; days: number; ranges: { id: string; t0: number; t1: number }[] }
const row = (r: number[]): Candle => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5], q: r[6], n: r[7], bv: r[8], bq: r[9] });

/** Keeps one-minute candles for the last few days, used where trades are not loaded. */
export class Profiles {
  minutes: Candle[] = [];
  private symbol: string; private days = 0; private dead = false; private loading = false; private tailAt = 0;
  private cache = new Map<string, Profile>();
  constructor(symbol: string) { this.symbol = symbol; }

  async ensure(days: number) {
    if (this.loading || this.dead) return;
    if (this.days >= days && Date.now() - this.tailAt < 60_000) return;
    this.loading = true;
    try {
      const day = Math.floor(now() / DAY) * DAY, full = this.days < days;
      let from = full ? day - (days - 1) * DAY : this.minutes.at(-1)!.t;
      const got: Candle[] = [];
      for (;;) {
        const need = Math.min(1500, Math.ceil((now() - from) / MIN) + 1);
        const list = (await getJson<number[][]>(`/api/klines?symbol=${this.symbol}&interval=1m&startTime=${from}&limit=${Math.max(1, need)}`)).map(row);
        if (this.dead) return;
        got.push(...list);
        if (list.length < 1500) break;
        from = list.at(-1)!.t + MIN;
      }
      if (full) this.minutes = got;
      else if (got.length) { while (this.minutes.length && this.minutes.at(-1)!.t >= got[0].t) this.minutes.pop(); this.minutes.push(...got); }
      this.days = Math.max(days, this.days); this.tailAt = Date.now(); this.cache.clear();
    } catch { await sleep(3000); } finally { this.loading = false; }
  }

  visible(from: number, to: number, p0: number, p1: number, store: TradeStore | null, candles: Candle[], step: number, tick: number) {
    const bin = store?.bin ?? tick;
    return buildProfile(from, to, niceStep((p1 - p0) / 110, bin), store, this.minutes, candles, step);
  }
  range(t0: number, t1: number, store: TradeStore | null, candles: Candle[], step: number, tick: number) {
    const src = this.minutes.length && this.minutes[0].t <= t0 ? this.minutes : candles;
    let lo = Infinity, hi = -Infinity;
    for (const c of src) if (c.t >= t0 && c.t < t1) { lo = Math.min(lo, c.l); hi = Math.max(hi, c.h); }
    return hi > 0 ? buildProfile(t0, t1, niceStep((hi - lo) / 80, store?.bin ?? tick), store, this.minutes, candles, step) : null;
  }
  sessions(days: number, store: TradeStore | null, tick: number): SessionProfile[] {
    if (!this.minutes.length) return [];
    const today = Math.floor(now() / DAY) * DAY, out: SessionProfile[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const t0 = today - i * DAY, t1 = t0 + DAY;
      if (this.minutes[0].t > t0) continue; // the coin was listed later, or this day is not loaded
      // A finished day only changes while more of its trades are still being loaded.
      const key = `${t0}|${store && store.from < t1 ? Math.floor(store.from / MIN) : 0}`;
      let p = i > 0 ? this.cache.get(key) : undefined;
      if (!p) { const x = this.range(t0, t1, store, [], DAY, tick); if (!x) continue; p = x; if (i > 0) { if (this.cache.size > 40) this.cache.clear(); this.cache.set(key, p); } }
      let tested: number | null = null;
      if (i > 0) { const a = (p.lo + p.poc) * p.step, b = a + p.step; tested = this.minutes.find((c) => c.t >= t1 && c.l <= b && c.h >= a)?.t ?? null; }
      out.push({ ...p, tested });
    }
    return out;
  }
  dispose() { this.dead = true; this.minutes = []; this.cache.clear(); }
}
export { rowPrice };
