import { expect, it } from 'vitest';
import { BigTrades, crossed, joinRows } from '../shared/prints.ts';
it('joins fills of one order but keeps other times and sides apart', () => {
  const r = joinRows(Float64Array.of(1, 5, 10, 2, 2, 5, 11, 3, 3, 5, 11, -1, 4, 6, 11, -1));
  expect(r.map((p) => [p.t, p.q, p.usd, p.sell])).toEqual([[5, 5, 53, false], [5, 1, 11, true], [6, 1, 11, true]]);
});
it('picks a large-trade size from the coin itself', () => {
  const b = new BigTrades(); b.past(Array.from({ length: 10_000 }, (_, i) => ({ t: i, p: 1, q: 1, usd: i, sell: false })));
  expect(b.auto).toBe(10_000); expect(b.list.length).toBe(7500);
});
it('detects a price crossing in both directions, once', () => {
  expect(crossed(9, 10, 10)).toBe(true); expect(crossed(11, 9, 10)).toBe(true); expect(crossed(10, 11, 10)).toBe(false); expect(crossed(9, 9.5, 10)).toBe(false);
});
