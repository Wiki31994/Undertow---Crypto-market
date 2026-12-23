import type { BookSample } from './orderbook.ts';

export type LevelState = 'resting' | 'pulled' | 'filled';
export interface Level { id: number; side: 'bid' | 'ask'; bin: number; since: number; until: number | null; peak: number; qty: number; traded: number; state: LevelState; shown: boolean }
interface Track extends Level { goneAt: number | null }
const NEAR = 0.012, LEAVE = 0.02, CONFIRM = 3000, SETTLE = 1000;

/** Follows the largest resting levels near price and ESTIMATES why each one disappears:
 *  "filled" if trades at that price explain at least half of what vanished, otherwise "pulled". */
export class LevelTracker {
  active: Track[] = []; ended: Level[] = [];
  private id = 1;

  /** Trades hit the opposite side: a seller aggressor consumes bids, a buyer aggressor consumes asks. */
  trade(bin: number, isSell: boolean, qty: number) {
    const side = isSell ? 'bid' : 'ask';
    for (const l of this.active) if (l.bin === bin && l.side === side) l.traded += qty;
  }

  update(now: number, s: BookSample, count: number, minQty: number) {
    const a = Math.max(0, Math.floor(s.mid * (1 - NEAR)) - s.lo), b = Math.min(s.bid.length, Math.ceil(s.mid * (1 + NEAR)) - s.lo);
    for (const side of ['bid', 'ask'] as const) {
      const arr = side === 'bid' ? s.bid : s.ask, sizes: number[] = [];
      for (let i = a; i < b; i++) if (arr[i] > 0) sizes.push(arr[i]);
      sizes.sort((x, y) => x - y);
      const floor = Math.max(minQty, 4 * (sizes[sizes.length >> 1] ?? Infinity));
      const top: number[] = [];
      for (let i = a; i < b; i++) if (arr[i] >= floor) top.push(i);
      top.sort((x, y) => arr[y] - arr[x]);
      for (const i of top.slice(0, count)) {
        if (!this.active.some((l) => l.side === side && l.bin === s.lo + i)) this.active.push({ id: this.id++, side, bin: s.lo + i, since: now, until: null, peak: arr[i], qty: arr[i], traded: 0, state: 'resting', shown: false, goneAt: null });
      }
    }
    this.active = this.active.filter((l) => {
      const arr = l.side === 'bid' ? s.bid : s.ask;
      l.qty = arr[l.bin - s.lo] ?? 0;
      if (Math.abs(l.bin / s.mid - 1) > LEAVE) return false; // drifted out of range: no verdict
      if (l.qty >= l.peak) { l.peak = l.qty; l.traded = 0; }
      if (l.qty > l.peak * 0.3) { l.goneAt = null; return true; }
      l.goneAt ??= now;
      if (now - l.goneAt < SETTLE) return true; // trades arrive on another stream; give them time
      if (l.goneAt - l.since < CONFIRM) return false; // too brief to be called a level
      const { goneAt, ...level } = l;
      this.ended.push({ ...level, until: goneAt, state: l.traded >= 0.5 * (l.peak - l.qty) ? 'filled' : 'pulled', shown: true });
      if (this.ended.length > 300) this.ended.shift();
      return false;
    });
    for (const side of ['bid', 'ask']) this.active.filter((l) => l.side === side && now - l.since >= CONFIRM).sort((x, y) => y.qty - x.qty).forEach((l, i) => { l.shown = i < count; });
  }
  /** The book was lost: we did not see what happened, so make no claims about these levels. */
  drop() { this.active = []; }
}
