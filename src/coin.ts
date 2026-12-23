import { createStore, settings } from './store.ts';
export type Kind = 'h' | 'trend' | 'rect' | 'text' | 'range';
export interface Point { t: number; p: number }
export interface Drawing { id: string; kind: Kind; a: Point; b?: Point; text?: string }
export interface PriceAlert { id: string; price: number; on: boolean }
interface Coin { symbol: string; drawings: Drawing[]; alerts: PriceAlert[] }
const key = (s: string) => `undertow.coin.${s}`;
function load(symbol: string): Coin {
  try { const x = JSON.parse(localStorage.getItem(key(symbol)) ?? '{}'); return { symbol, drawings: x.drawings ?? [], alerts: x.alerts ?? [] }; } catch { return { symbol, drawings: [], alerts: [] }; }
}
/** Drawings and price alerts of the open coin, saved per coin in this browser. */
export const coin = createStore<Coin>(load(settings.get().symbol), (c) => { try { localStorage.setItem(key(c.symbol), JSON.stringify({ drawings: c.drawings, alerts: c.alerts })); } catch { /* storage full */ } });
settings.on((s) => { if (s.symbol !== coin.get().symbol) coin.set(load(s.symbol)); });
export const uid = () => crypto.randomUUID().slice(0, 8);
export const tools = createStore({ tool: null as Kind | null, selected: null as string | null });
