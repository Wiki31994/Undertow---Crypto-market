import { useSyncExternalStore } from 'react';
import type { SymbolInfo, Tf } from '../shared/util.ts';
import type { Progress } from './worker/trades.ts';
import type { ConnState, Status } from './protocol.ts';

export function createStore<T extends object>(init: T, onSet?: (s: T) => void) {
  let s = init;
  const subs = new Set<(s: T) => void>();
  return {
    get: () => s,
    set(p: Partial<T> | ((s: T) => Partial<T>)) { s = { ...s, ...(typeof p === 'function' ? p(s) : p) }; onSet?.(s); subs.forEach((f) => f(s)); },
    on(f: (s: T) => void) { subs.add(f); return () => { subs.delete(f); }; },
    use<R>(sel: (s: T) => R): R { return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => sel(s)); },
  };
}

export const DEFAULTS = {
  symbol: 'BTCUSDT', tf: '5m' as Tf, favs: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'], saver: false, theme: 'dark' as 'dark' | 'light',
  layers: { volume: true, vwap: true, ema: true, footprint: true, imbalances: true, poc: true, stats: true, cvd: true, heatmap: true, levels: true, dom: true, vpVisible: false, vpSession: true, vpNaked: true, vpNodes: true, drawings: true, tape: true, bubbles: true, liqs: true, oi: true },
  ema: [21, 55],
  fpMode: 'bidask' as 'bidask' | 'delta' | 'total', ratio: 300, stack: 3, fpHours: 4, cvdDaily: true,
  bright: 1, heatMin: 0, levelCount: 3, domGroup: {} as Record<string, number>,
  vpSplit: false, vpDays: 5,
  alertLarge: false, alertStacked: false, sound: true, volume: 0.2,
  /** Per-coin overrides; 0 or missing means automatic. */
  group: {} as Record<string, number>, minVol: {} as Record<string, number>, tapeMin: {} as Record<string, number>, bigMin: {} as Record<string, number>, alertLargeMin: {} as Record<string, number>,
};
export type Settings = typeof DEFAULTS;
export type Layer = keyof Settings['layers'];
const KEY = 'undertow.settings';
function load(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { ...DEFAULTS, ...s, layers: { ...DEFAULTS.layers, ...s.layers } };
  } catch { return DEFAULTS; }
}
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings.get())); } catch { /* storage full */ } };
export const settings = createStore<Settings>(load(), () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); });
addEventListener('pagehide', save);
export const setLayer = (l: Layer, on: boolean) => settings.set((s) => ({ layers: { ...s.layers, [l]: on } }));

export const live = createStore({
  symbols: [] as SymbolInfo[], info: null as SymbolInfo | null,
  quotes: {} as Record<string, [price: number, change: number, quoteVol: number]>,
  price: null as number | null, mark: null as { mark: number; rate: number; next: number } | null,
  status: { trades: 'connecting' as ConnState, book: 'connecting' as ConnState, delay: null, age: null, note: '' } as Status,
  error: '', bigAuto: 0, oi: null as number | null, progress: null as Progress | null,
  fpInfo: null as { group: number; bin: number; minVol: number } | null,
  volCheck: null as { n: number; worst: number; total: number } | null,
});
