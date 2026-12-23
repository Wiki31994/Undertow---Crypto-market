import { describe, expect, it } from 'vitest';
import { TradeStore } from '../shared/footprint.ts';
import { buildProfile, nodes, valueArea } from '../shared/profile.ts';
const M = 60_000, k = (t: number, l: number, h: number, v: number, bv: number) => ({ t, o: l, h, l, c: h, v, q: 0, n: 1, bv, bq: 0 });

describe('value area', () => {
  it('grows toward the heavier side until it holds 70%', () => {
    const v = [5, 10, 20, 30, 20, 10, 5], [lo, hi] = valueArea(v, 3);
    expect(v.slice(lo, hi + 1).reduce((a, b) => a + b)).toBeGreaterThanOrEqual(70); expect([lo, hi]).toEqual([1, 5]);
  });
  it('is just the POC when that alone is enough', () => expect(valueArea([1, 98, 1], 1)).toEqual([1, 1]));
  it('copes with a POC on the edge and with one row', () => { expect(valueArea([50, 10, 10, 10, 10, 10], 0)).toEqual([0, 2]); expect(valueArea([4], 0)).toEqual([0, 0]); });
});
it('finds two peaks and the valley between them', () => {
  const v = Array.from({ length: 60 }, (_, i) => 100 * Math.exp(-((i - 15) ** 2) / 40) + 80 * Math.exp(-((i - 45) ** 2) / 40) + 2), n = nodes(v);
  expect(n.hvn).toEqual([15, 45]); expect(n.lvn.length).toBe(1); expect(Math.abs(n.lvn[0] - 30)).toBeLessThan(4);
});
describe('building a profile', () => {
  it('uses only trades when they cover the range, split by side', () => {
    const s = new TradeStore(1, 100); s.add(1, M - 1, 90, 9, false); s.add(2, M, 100, 3, false); s.add(3, M + 5, 101, 4, true); s.add(4, 2 * M, 100, 5, true);
    const p = buildProfile(M, 3 * M, 1, s, [], [k(M, 100, 101, 99, 0)], M)!;
    expect([p.total, p.tradeShare, p.lo, p.poc]).toEqual([12, 1, 100, 0]); expect([...p.buy, ...p.sell]).toEqual([3, 0, 5, 4]);
  });
  it('does not count a large candle and its trades together', () => {
    const s = new TradeStore(1, 100); for (let i = 0; i < 8; i++) s.add(i + 1, 2 * M + i * M, 100, 1, false);
    const p = buildProfile(0, 10 * M, 1, s, [], [k(0, 100, 100, 5, 5), k(5 * M, 100, 100, 5, 5)], 5 * M)!;
    expect(p.total).toBeCloseTo(10); expect(p.tradeShare).toBeCloseTo(0.5);
  });
  it('spreads candles evenly where trades are missing, counts nothing twice, and says how much was exact', () => {
    const s = new TradeStore(1, 100); s.add(1, 2 * M - 1, 100, 1, false); s.add(2, 2 * M, 100, 10, false);
    const p = buildProfile(0, 3 * M, 1, s, [k(0, 100, 104, 5, 5), k(M, 100, 104, 25, 0), k(2 * M, 100, 100, 10, 10)], [], M)!;
    expect(p.total).toBeCloseTo(40); expect(p.tradeShare).toBeCloseTo(0.25); expect(p.buy[4]).toBeCloseTo(1); expect(p.sell[4]).toBeCloseTo(5);
  });
});
