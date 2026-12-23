import type { IncomingMessage } from 'node:http';
import { heatHour, heatHours, liqs, recordInfo, setRecord } from './recorder.ts';
import { int, type Route } from './index.ts';
import { binance, HttpError } from './binance.ts';
import { knownSymbol } from './symbols.ts';
import { block, fromId, latest } from './trades.ts';

const need = (n: number | null, k: string) => { if (n == null) throw new HttpError(400, `Missing ${k}`); return n; };
async function body(req: IncomingMessage) {
  let s = ''; for await (const c of req) { s += c; if (s.length > 10_000) throw new HttpError(413, 'Too large'); }
  try { return JSON.parse(s); } catch { throw new HttpError(400, 'Bad request'); }
}
export const extraRoutes: Record<string, Route> = {
  'GET /api/record': async () => recordInfo(),
  'PUT /api/record': async ({ req }) => { const b = await body(req); if (b.coin) await knownSymbol(b.coin); return setRecord(b); },
  'GET /api/heat/hours': async ({ q }) => heatHours(await knownSymbol(q.get('symbol'))),
  'GET /api/heat': async ({ q }) => heatHour(await knownSymbol(q.get('symbol')), need(int(q, 'hour', 0, 1e14), 'hour')),
  'GET /api/liqs': async ({ q }) => liqs(await knownSymbol(q.get('symbol')), Date.now() - 48 * 3600_000),
  'GET /api/depth': async ({ q }) => binance(`/fapi/v1/depth?symbol=${await knownSymbol(q.get('symbol'))}&limit=1000`, 20),
  'GET /api/trades/latest': async ({ q }) => latest(await knownSymbol(q.get('symbol'))),
  'GET /api/trades/block': async ({ q }) => block(await knownSymbol(q.get('symbol')), need(int(q, 'i', 0, 1e12), 'i')),
  'GET /api/trades/from': async ({ q }) => fromId(await knownSymbol(q.get('symbol')), need(int(q, 'id', 0, 1e15), 'id'), int(q, 'limit', 1, 1000) ?? 1000),
};
