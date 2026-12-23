import { niceStep } from './util.ts';
/** One market order as the tape shows it: neighbouring fills with the same time and side, joined. */
export interface Print { t: number; p: number; q: number; usd: number; sell: boolean }

export class PrintJoiner {
  private cur: Print | null = null;
  /** Returns the finished print when a different order begins. */
  add(t: number, p: number, q: number, sell: boolean): Print | null {
    const c = this.cur;
    if (c && c.t === t && c.sell === sell) { c.q += q; c.usd += p * q; c.p = p; return null; }
    this.cur = { t, p, q, usd: p * q, sell };
    return c;
  }
  flush() { const c = this.cur; this.cur = null; return c; }
}
export function joinRows(rows: Float64Array): Print[] {
  const j = new PrintJoiner(), out: Print[] = [];
  for (let i = 0; i < rows.length; i += 4) { const p = j.add(rows[i + 1], rows[i + 2], Math.abs(rows[i + 3]), rows[i + 3] < 0); if (p) out.push(p); }
  const l = j.flush(); if (l) out.push(l);
  return out;
}

/** Remembers large trades and works out what "large" means for this coin (about 1 order in 400). */
export class BigTrades {
  list: Print[] = []; auto = 0;
  private sizes: number[] = []; private settled = false;
  past(prints: Print[]) {
    if (!this.settled) {
      for (const p of prints) this.sizes.push(p.usd);
      const s = [...this.sizes].sort((a, b) => a - b), old = this.auto;
      this.auto = niceStep(s[Math.floor(s.length * 0.9975)] ?? 1000, 1);
      if (old !== this.auto) this.list = this.list.filter((p) => p.usd >= this.keep);
      if (this.sizes.length > 8000) { this.settled = true; this.sizes = []; }
    }
    for (const p of prints) this.add(p);
  }
  /** Smaller ones are kept too, so the threshold can be lowered without reloading. */
  private get keep() { return this.auto / 4; }
  add(p: Print) {
    if (!this.auto || p.usd < this.keep) return false;
    this.list.push(p);
    if (this.list.length > 40_000) this.list = this.list.sort((a, b) => b.usd - a.usd).slice(0, 30_000);
    return true;
  }
}
/** True when a move from `a` to `b` reaches or passes `level`. */
export const crossed = (a: number, b: number, level: number) => a !== b && (a < level ? b >= level : a > level && b <= level);
