import { autoGroup, type FpCandle, type TradeStore } from '../../shared/footprint.ts';
import { MIN, type Candle } from '../../shared/util.ts';

export interface FpOpts { group: number; ratio: number; minVol: number; stack: number }

/** Decides which footprint candles the screen needs and rebuilds only those that changed. */
export class Footprints {
  private dirty = new Set<number>();
  private sent = new Set<number>();
  private key = '';
  group = 0; minVol = 0;
  view: { from: number; to: number } | null = null;

  touch(minute: number, step: number) { this.dirty.add(Math.floor(minute / step) * step); }
  reset() { this.dirty.clear(); this.sent.clear(); this.key = ''; }

  /** Row size and volume filter for the current settings. Returns true when they changed. */
  setup(s: TradeStore, candles: Candle[], step: number, o: FpOpts) {
    const key = `${step}|${o.group}|${o.ratio}|${o.minVol}|${o.stack}`;
    const fresh = key !== this.key;
    if (fresh) {
      this.key = key; this.sent.clear(); this.dirty.clear();
      this.group = o.group >= s.bin ? o.group : autoGroup(candles, s.bin);
      const recent = candles.slice(-60, -1);
      const rows = Math.max(1, recent.reduce((n, c) => n + (c.h - c.l) / this.group + 1, 0));
      // Automatic filter: half the volume of an average row, so tiny rows never flag.
      this.minVol = o.minVol > 0 ? o.minVol : (recent.reduce((n, c) => n + c.v, 0) / rows) * 0.5;
    }
    return fresh;
  }

  private freshPending = false;
  /** Keep row size and filter current for alerts, without using up the screen's refresh. */
  prepare(s: TradeStore, candles: Candle[], step: number, o: FpOpts) { if (this.setup(s, candles, step, o)) this.freshPending = true; }
  collect(s: TradeStore, candles: Candle[], step: number, o: FpOpts, max: number): { fresh: boolean; list: FpCandle[] } | null {
    if (!candles.length) return null;
    this.prepare(s, candles, step, o);
    if (!this.view) return null;
    const fresh = this.freshPending; this.freshPending = false;
    const imb = { ratio: o.ratio / 100, minVol: this.minVol, stack: o.stack };
    const list: FpCandle[] = [], start = Math.floor(this.view.from / step) * step;
    for (let t = Math.min(Math.ceil(this.view.to / step) * step, candles.at(-1)!.t + step); t >= start && list.length < max; t -= step) {
      if (this.sent.has(t) && !this.dirty.has(t)) continue;
      if (t + step + MIN < s.from) break;
      const c = s.candle(t, step, this.group, imb);
      this.dirty.delete(t);
      if (c) { this.sent.add(t); list.push(c); }
    }
    return fresh || list.length ? { fresh, list } : null;
  }
}
