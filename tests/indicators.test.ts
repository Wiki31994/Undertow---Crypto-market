import { expect, it } from 'vitest';
import { cvd, ema, sessionVwap } from '../shared/indicators.ts';
const c = (t: number, v: number, q: number, bv: number) => ({ t, o: 1, h: 1, l: 1, c: 1, v, q, n: 1, bv, bq: 0 });
const D = 86_400_000;
it('resets VWAP each UTC day and leaves a partly loaded day blank', () => {
  expect(sessionVwap([c(D - 1000, 1, 5, 0), c(D, 1, 10, 0), c(D + 60_000, 3, 60, 0), c(2 * D, 2, 8, 0)])).toEqual([null, 10, 17.5, 4]);
});
it('accumulates CVD from taker-buy volume', () => {
  const x = [c(D, 10, 0, 7), c(D + 1, 10, 0, 2), c(2 * D, 4, 0, 4)];
  expect(cvd(x, false)).toEqual([4, -2, 2]); expect(cvd(x, true)).toEqual([4, -2, 4]);
});
it('seeds EMA with a simple average', () => { expect(ema([1, 2, 3, 4], 3)).toEqual([null, null, 2, 3]); });
