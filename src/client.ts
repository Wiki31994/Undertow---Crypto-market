import { live, settings } from './store.ts';
import { coin } from './coin.ts';
import type { EngineOpts, FromWorker, ToWorker } from './protocol.ts';

const worker = new Worker(new URL('./worker/engine.ts', import.meta.url), { type: 'module' });
type Handler = (m: FromWorker) => void;
const handlers = new Set<Handler>();
export const onEngine = (h: Handler) => { handlers.add(h); return () => { handlers.delete(h); }; };
export const send = (m: ToWorker) => worker.postMessage(m);
worker.onmessage = (e: MessageEvent<FromWorker>) => handlers.forEach((h) => h(e.data));
worker.onerror = (e) => live.set({ error: `Data engine crashed: ${e.message}. Reload the page.` });

let errTimer: ReturnType<typeof setTimeout> | undefined;
export function showError(error: string) { live.set({ error }); clearTimeout(errTimer); errTimer = setTimeout(() => live.set({ error: '' }), 8000); }

onEngine((m) => {
  if (m.k === 'reset') live.set({ price: null, mark: null, progress: null, fpInfo: null, volCheck: null, bigAuto: 0, oi: null });
  else if (m.k === 'big') { if (m.auto !== live.get().bigAuto) live.set({ bigAuto: m.auto }); }
  else if (m.k === 'oi') { if (m.live) live.set({ oi: m.points[0][1] }); }
  else if (m.k === 'fp') { if (m.fresh) live.set({ fpInfo: { group: m.group, bin: m.bin, minVol: m.minVol } }); }
  else if (m.k === 'progress') live.set({ progress: m.p });
  else if (m.k === 'mini') live.set((s) => { const quotes = { ...s.quotes }; for (const [k, p, c] of m.list) quotes[k] = [p, c, quotes[k]?.[2] ?? 0]; return { quotes }; });
  else if (m.k === 'candles' || m.k === 'candle') { const c = m.list.at(-1); if (c) live.set({ price: c.c }); }
  else if (m.k === 'mark') live.set({ mark: m });
  else if (m.k === 'status') live.set({ status: m.s });
  else if (m.k === 'error') showError(m.msg);
});

const opts = (): EngineOpts => { const s = settings.get(); return { tf: s.tf, favs: s.favs, light: s.saver, paper: s.theme === 'light', heat: s.layers.heatmap, bright: s.bright, heatMin: s.heatMin, levels: s.levelCount, domGroup: s.domGroup[s.symbol] ?? 0, dom: s.layers.dom,
  tapeMin: s.tapeMin[s.symbol] ?? 0, bigMin: s.bigMin[s.symbol] ?? 0,
  alerts: { prices: coin.get().symbol === s.symbol ? coin.get().alerts.filter((a) => a.on) : [], large: s.alertLarge, largeMin: s.alertLargeMin[s.symbol] ?? 0, stacked: s.alertStacked },
  prof: { visible: s.layers.vpVisible, sessions: s.layers.vpSession || s.layers.vpNaked, days: s.saver ? Math.min(2, s.vpDays) : s.vpDays, ranges: s.layers.drawings && coin.get().symbol === s.symbol ? coin.get().drawings.filter((d) => d.kind === 'range').map((d) => ({ id: d.id, t0: d.a.t, t1: d.b!.t })) : [] }, fpHours: s.saver ? Math.min(1, s.fpHours) : s.fpHours, fp: { group: s.group[s.symbol] ?? 0, ratio: s.ratio, minVol: s.minVol[s.symbol] ?? 0, stack: s.stack } }; };
let sent = '';
function push() {
  const s = settings.get(), info = live.get().symbols.find((x) => x.symbol === s.symbol);
  if (!info) return;
  if (live.get().info !== info) { live.set({ info }); sent = JSON.stringify(opts()); send({ k: 'open', info, opts: opts() }); return; }
  const o = JSON.stringify(opts());
  if (o !== sent) { sent = o; send({ k: 'opts', opts: opts() }); }
}
settings.on(push);
coin.on(push);

async function json(url: string) { const r = await fetch(url); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; }
export async function boot() {
  for (;;) {
    try {
      const symbols = await json('/api/symbols');
      live.set({ symbols });
      if (!symbols.some((x: any) => x.symbol === settings.get().symbol)) settings.set({ symbol: 'BTCUSDT' });
      push();
      break;
    } catch (e) { showError(`Coin list: ${(e as Error).message}. Retrying.`); await new Promise((r) => setTimeout(r, 4000)); }
  }
  void refreshQuotes();
}
let quotesAt = 0;
export async function refreshQuotes() {
  if (Date.now() - quotesAt < 15_000) return;
  quotesAt = Date.now();
  try {
    const rows: [string, number, number, number][] = await json('/api/tickers');
    live.set({ quotes: Object.fromEntries(rows.map(([s, p, c, v]) => [s, [p, c, v]])) });
  } catch (e) { quotesAt = 0; showError(`Prices: ${(e as Error).message}`); }
}
