import { describe, expect, it } from 'vitest';
import { autoGroup, Bucket, IMB_BUY, IMB_SELL, imbalances, pocIndex, STACKED, TradeStore } from '../shared/footprint.ts';
import { decimalsOf, niceStep } from '../shared/util.ts';
const o = { ratio: 3, minVol: 0, stack: 3 };

describe('delta', () => {
  it('counts m=false as buying and m=true as selling, with running min and max', () => {
    const s = new TradeStore(0.1, 100);
    s.add(1, 60_000, 100, 5, false); s.add(2, 60_100, 100, 8, true); s.add(3, 60_200, 100.1, 4, false);
    const c = s.candle(60_000, 60_000, 0.1, o)!;
    expect([c.total, c.delta, c.min, c.max]).toEqual([17, 1, -3, 5]);
    expect([...c.buy]).toEqual([5, 4]); expect([...c.sell]).toEqual([8, 0]);
  });
  it('gives the same result whether trades arrive live or as history in pieces', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const rows: number[][] = [];
    for (let i = 1; i <= 5000; i++) rows.push([i, 60_000 + i * 97, 100 + Math.floor(rnd() * 60) / 10, (rnd() < 0.5 ? -1 : 1) * Math.ceil(rnd() * 50)]);
    const a = new TradeStore(0.1, 100), b = new TradeStore(0.1, 100);
    rows.forEach((r) => a.add(r[0], r[1], r[2], Math.abs(r[3]), r[3] < 0));
    for (let end = rows.length; end > 0; end -= 337) b.prepend(new Float64Array(rows.slice(Math.max(0, end - 337), end).flat()));
    for (const tf of [60_000, 300_000]) for (let t = tf; t < 500_000; t += tf) expect(b.candle(t, tf, 0.5, o)).toEqual({ ...a.candle(t, tf, 0.5, o) });
    expect(b.firstId).toBe(1);
  });
  it('marks a candle incomplete unless trades from before its start are held', () => {
    const s = new TradeStore(1, 10);
    s.add(1, 90_000, 10, 1, false); s.add(2, 130_000, 10, 1, false);
    expect(s.candle(60_000, 60_000, 1, o)!.complete).toBe(false);
    expect(s.candle(120_000, 60_000, 1, o)!.complete).toBe(true);
  });
  it('grows a bucket in both directions without losing volume', () => {
    const b = new Bucket();
    [50, 10, 90, 9, 91].forEach((x) => b.add(x, 1, false));
    expect(b.lo).toBe(9); expect(b.buy.reduce((x, y) => x + y)).toBe(5); expect(b.buy[91 - 9]).toBe(1);
  });
  it('does not balloon in memory when price keeps falling', () => {
    const b = new Bucket();
    for (let x = 5000; x > 4000; x--) b.add(x, 1, true);
    expect(b.buy.length).toBeLessThanOrEqual(1500);
  });
});

describe('imbalances', () => {
  it('compares diagonally, not across the same row', () => {
    const f = imbalances([0, 30, 0], [10, 100, 0], o);
    expect(f[1] & IMB_BUY).toBe(IMB_BUY); // 30 bought vs 10 sold one row lower
    expect(f[1] & IMB_SELL).toBe(IMB_SELL); // 100 sold vs 0 bought one row higher
    expect(imbalances([0, 29], [10, 0], o)[1]).toBe(0);
  });
  it('applies the minimum volume filter', () => { expect(imbalances([0, 30], [1, 0], { ...o, minVol: 31 })[1]).toBe(0); });
  it('needs three in a row to count as stacked', () => {
    const two = imbalances([1, 9, 9, 1, 1], [1, 1, 9, 1, 1], o), three = imbalances([1, 9, 9, 9, 1], [1, 1, 1, 9, 1], o);
    expect([...two].some((x) => x & STACKED)).toBe(false);
    expect([...three].map((x) => !!(x & STACKED))).toEqual([false, true, true, true, false]);
  });
});
describe('POC and grouping', () => {
  it('finds the busiest row, breaking ties toward the middle', () => { expect(pocIndex([1, 5, 3])).toBe(1); expect(pocIndex([5, 1, 5, 1, 1])).toBe(2); });
  it('makes clean price steps', () => {
    expect(niceStep(4.7, 0.1)).toBe(5); expect(niceStep(0.0000003, 0.0000001)).toBe(5e-7); expect(niceStep(0.001, 0.01)).toBe(0.01); expect(niceStep(0.021, 0.01)).toBe(0.05);
    expect(decimalsOf(1e-7)).toBe(7); expect(decimalsOf(0.1)).toBe(1); expect(decimalsOf(2.5e-6)).toBe(7);
    expect(autoGroup([{ h: 110, l: 40 }], 0.5)).toBe(5);
  });
});
