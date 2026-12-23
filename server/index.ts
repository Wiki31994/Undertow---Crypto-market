import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { binance, clockOffset, HttpError, restStatus, syncClock } from './binance.ts';
import { getSymbols, knownSymbol } from './symbols.ts';
import { TFS } from '../shared/util.ts';
import { extraRoutes } from './routes.ts';
import { startRecorder, stopRecorder } from './recorder.ts';
import { startTradePruning } from './trades.ts';

const PORT = Number(process.env.PORT) || 3000;
const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const dev = process.argv.includes('--dev');
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.map': 'application/json' };

export type Ctx = { q: URLSearchParams; req: IncomingMessage; res: ServerResponse };
export type Route = (c: Ctx) => Promise<unknown>;

let tickers: { at: number; p: Promise<unknown> } | null = null;
const klineCache = new Map<string, unknown>();

const routes: Record<string, Route> = {
  'GET /api/time': async () => ({ offset: clockOffset() }),
  'GET /api/status': async () => restStatus(),
  'GET /api/symbols': () => getSymbols(),
  'GET /api/tickers': () => {
    if (!tickers || Date.now() - tickers.at > 15_000) {
      const p = binance<any[]>('/fapi/v1/ticker/24hr', 40).then((a) => a.map((x) => [x.symbol, +x.lastPrice, +x.priceChangePercent, +x.quoteVolume]));
      tickers = { at: Date.now(), p };
      p.catch(() => { tickers = null; });
    }
    return tickers.p;
  },
  'GET /api/klines': async ({ q }) => {
    const symbol = await knownSymbol(q.get('symbol'));
    const interval = q.get('interval') ?? '';
    if (!(interval in TFS)) throw new HttpError(400, 'Unknown interval');
    const limit = int(q, 'limit', 1, 1500) ?? 500;
    const start = int(q, 'startTime', 0, 1e14), end = int(q, 'endTime', 0, 1e14);
    let path = `/fapi/v1/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
    if (start != null) path += `&startTime=${start}`;
    if (end != null) path += `&endTime=${end}`;
    const hit = klineCache.get(path);
    if (hit) return hit;
    const rows = await binance<any[][]>(path, limit < 100 ? 1 : limit < 500 ? 2 : limit <= 1000 ? 5 : 10);
    const out = rows.map((r) => [r[0], +r[1], +r[2], +r[3], +r[4], +r[5], +r[7], r[8], +r[9], +r[10]]);
    // Only ranges that are fully closed can never change.
    if (end != null && end < Date.now() + clockOffset() - 60_000) {
      klineCache.set(path, out);
      if (klineCache.size > 60) klineCache.delete(klineCache.keys().next().value!);
    }
    return out;
  },
  'GET /api/oi': async ({ q }) => {
    const r = await binance(`/fapi/v1/openInterest?symbol=${await knownSymbol(q.get('symbol'))}`, 1);
    return { t: r.time, oi: +r.openInterest };
  },
  'GET /api/oihist': async ({ q }) => {
    const period = q.get('period') ?? '5m';
    if (!['5m', '15m', '30m', '1h', '4h', '1d'].includes(period)) throw new HttpError(400, 'Unknown period');
    const r = await binance<any[]>(`/futures/data/openInterestHist?symbol=${await knownSymbol(q.get('symbol'))}&period=${period}&limit=500`, 0);
    return r.map((x) => [x.timestamp, +x.sumOpenInterest]);
  },
  ...extraRoutes,
};

export function int(q: URLSearchParams, k: string, min: number, max: number): number | null {
  const s = q.get(k);
  if (s == null) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `Bad ${k}`);
  return n;
}

let vite: any = null;
const server = http.createServer(async (req, res) => {
  // This server is for this computer only. Refusing other Host names blocks DNS-rebinding pages.
  if (!HOSTS.has(req.headers.host ?? '')) { res.writeHead(403).end('Forbidden'); return; }
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    try {
      if (req.method !== 'GET' && req.headers['x-undertow'] !== '1') throw new HttpError(403, 'Forbidden');
      const route = routes[`${req.method} ${url.pathname}`];
      if (!route) throw new HttpError(404, 'Not found');
      const out = await route({ q: url.searchParams, req, res });
      if (res.headersSent) return;
      if (Buffer.isBuffer(out)) res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' }).end(out);
      else res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(out));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: (e as Error).message }));
    }
    return;
  }
  if (vite) return vite.middlewares(req, res);
  let file = normalize(join(DIST, decodeURIComponent(url.pathname)));
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  if (!existsSync(file)) { res.writeHead(503).end('Not built yet. Run "npm run build" first.'); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});

if (dev) {
  const { createServer } = await import('vite');
  vite = await createServer({ root: ROOT, server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => { void stopRecorder().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); });
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is Undertow already running?` : e);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Undertow is running at http://localhost:${PORT}`);
  const sync = () => syncClock().catch((e) => console.warn('Clock sync failed:', e.message));
  void sync();
  startTradePruning();
  void startRecorder();
  setInterval(sync, 10 * 60_000);
});
