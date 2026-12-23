/** Every REST call to Binance goes through here, so one budget covers the whole app.
 *  Limit: 2400 weight per minute per IP. Low-priority work (trade history) may use at most
 *  LOW_CAP of it, leaving room for snapshots and candles. */
const BASE = 'https://fapi.binance.com';
const HARD_CAP = 2200, LOW_CAP = 1500;
const MAX_PARALLEL = 6;

export type Prio = 'high' | 'low';
interface Job { path: string; weight: number; prio: Prio; resolve: (v: any) => void; reject: (e: Error) => void; tries: number }

let used = 0, minute = 0, active = 0, banUntil = 0, timer: NodeJS.Timeout | null = null;
let offset = 0;
const queue: Job[] = [];
export const serverNow = () => Date.now() + offset;
export const restStatus = () => ({ used: roll(), limit: 2400, queued: queue.length, bannedMs: Math.max(0, banUntil - Date.now()) });

function roll() {
  const m = Math.floor(serverNow() / 60_000);
  if (m !== minute) { minute = m; used = 0; }
  return used;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
}

export function binance<T = any>(path: string, weight: number, prio: Prio = 'high'): Promise<T> {
  return new Promise((resolve, reject) => {
    if (queue.length > 500) return reject(new HttpError(503, 'Too many queued requests'));
    queue.push({ path, weight, prio, resolve, reject, tries: 0 });
    pump();
  });
}

function pump() {
  if (timer) { clearTimeout(timer); timer = null; }
  while (queue.length && active < MAX_PARALLEL) {
    const now = Date.now();
    if (now < banUntil) return wake(banUntil - now);
    roll();
    let i = queue.findIndex((j) => j.prio === 'high');
    if (i < 0) i = 0;
    const j = queue[i];
    if (used + j.weight > (j.prio === 'high' ? HARD_CAP : LOW_CAP)) return wake(60_000 - (serverNow() % 60_000) + 250);
    queue.splice(i, 1);
    used += j.weight;
    active++;
    void run(j).finally(() => { active--; pump(); });
  }
}
function wake(ms: number) { timer = setTimeout(pump, ms); }

async function run(j: Job) {
  try {
    const sentMinute = minute;
    const r = await fetch(BASE + j.path, { signal: AbortSignal.timeout(15_000) });
    const w = Number(r.headers.get('x-mbx-used-weight-1m'));
    if (w && roll() >= 0 && sentMinute === minute) used = Math.max(used, w);
    if (r.status === 429 || r.status === 418) {
      const wait = Number(r.headers.get('retry-after')) || (r.status === 418 ? 300 : 60);
      banUntil = Date.now() + wait * 1000;
      console.warn(`Binance asked us to slow down (${r.status}); pausing REST for ${wait}s`);
      return retry(j, new HttpError(r.status, 'Rate limited by Binance'), 0);
    }
    if (r.status >= 500) return retry(j, new HttpError(502, `Binance error ${r.status}`), 400 * 2 ** j.tries);
    const body = await r.json();
    if (!r.ok) return j.reject(new HttpError(r.status, body?.msg ?? `Binance error ${r.status}`));
    j.resolve(body);
  } catch (e) {
    retry(j, new HttpError(502, `Cannot reach Binance: ${(e as Error).message}`), 500 * 2 ** j.tries);
  }
}
function retry(j: Job, err: Error, wait: number) {
  if (++j.tries > 3) return j.reject(err);
  setTimeout(() => { queue.unshift(j); pump(); }, wait);
}

export async function syncClock() {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const a = Date.now();
    const { serverTime } = await binance<{ serverTime: number }>('/fapi/v1/time', 1);
    const b = Date.now();
    if (b - a < best) { best = b - a; offset = Math.round(serverTime - (a + b) / 2); }
  }
  return offset;
}
export const clockOffset = () => offset;
