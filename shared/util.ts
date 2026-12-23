export const MIN = 60_000;
export const DAY = 86_400_000;
export const TFS = { '1m': 1, '3m': 3, '5m': 5, '15m': 15, '30m': 30, '1h': 60, '4h': 240, '1d': 1440 } as const;
export type Tf = keyof typeof TFS;
export const tfMs = (tf: Tf) => TFS[tf] * MIN;

export interface SymbolInfo { symbol: string; base: string; tick: number; step: number; decimals: number }

/** One candle. v/q = base/quote volume, bv/bq = taker-buy base/quote volume, as published by Binance. */
export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number; q: number; n: number; bv: number; bq: number }

/** Smallest "nice" step (1, 2, 2.5 or 5 x 10^n) that is a whole multiple of the tick and >= target. */
export function niceStep(target: number, tick: number): number {
  const ticks = target / tick;
  if (ticks <= 1) return tick;
  for (let e = Math.floor(Math.log10(ticks)); ; e++) {
    for (const m of [1, 2, 2.5, 5]) {
      const n = m * 10 ** e;
      if (Number.isInteger(n) && n >= ticks * 0.999) return fix(n * tick);
    }
  }
}
/** Remove floating-point dust such as 0.30000000000000004. */
export const fix = (x: number) => Number(x.toPrecision(12));
export const decimalsOf = (step: number) => {
  const s = fix(step).toString();
  const e = s.indexOf('e-');
  if (e > 0) return Number(s.slice(e + 2)) + Math.max(0, s.slice(0, e).length - 2);
  return s.includes('.') ? s.length - s.indexOf('.') - 1 : 0;
};
export function lowerBound(n: number, less: (i: number) => boolean): number {
  let a = 0, b = n;
  while (a < b) { const m = (a + b) >> 1; if (less(m)) a = m + 1; else b = m; }
  return a;
}
