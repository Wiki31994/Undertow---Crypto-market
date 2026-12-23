import { binance, HttpError } from './binance.ts';
import { decimalsOf, type SymbolInfo } from '../shared/util.ts';

let cache: { at: number; list: SymbolInfo[] } | null = null, loading: Promise<SymbolInfo[]> | null = null;

/** USDT-margined crypto perpetuals that are currently trading. */
export function getSymbols(): Promise<SymbolInfo[]> {
  if (cache && Date.now() - cache.at < 3600_000) return Promise.resolve(cache.list);
  loading ??= binance('/fapi/v1/exchangeInfo', 1).then((r) => {
    const list = r.symbols
      .filter((s: any) => s.contractType === 'PERPETUAL' && s.quoteAsset === 'USDT' && s.status === 'TRADING')
      .map((s: any) => {
        const f = (t: string) => s.filters.find((x: any) => x.filterType === t);
        const tick = +f('PRICE_FILTER').tickSize;
        return { symbol: s.symbol, base: s.baseAsset, tick, step: +f('LOT_SIZE').stepSize, decimals: decimalsOf(tick) };
      });
    cache = { at: Date.now(), list };
    return list;
  }).catch((e) => { if (cache) return cache.list; throw e; }).finally(() => { loading = null; });
  return loading!;
}
export async function knownSymbol(s: string | null): Promise<string> {
  if (s && (await getSymbols()).some((x) => x.symbol === s)) return s;
  throw new HttpError(400, 'Unknown coin');
}
