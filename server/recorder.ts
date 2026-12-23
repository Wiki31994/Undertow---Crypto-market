import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { OrderBook } from '../shared/orderbook.ts';
import { decodeCols, encodeCol, heatBin, HeatBuilder, mergeCols, OLD_COL, SPAN, type HeatCol } from '../shared/heat.ts';
import { Socket } from '../src/worker/socket.ts';
import { binance, HttpError, serverNow } from './binance.ts';
import { getSymbols } from './symbols.ts';
import { DATA, prune } from './trades.ts';

/** Saves order book snapshots and liquidations for marked coins while this server runs,
 *  whether or not the page is open. One file per coin per hour. */
const HEAT = join(DATA, 'heat'), CONFIG = join(DATA, 'record.json'), HOUR = 3600_000, MAX_COINS = 5;
interface Config { coins: string[]; maxGB: number; days: number }
let config: Config = { coins: [], maxGB: 2, days: 7 }, bytes = 0;
const running = new Map<string, CoinRecorder>();

class CoinRecorder {
  state = 'starting';
  private dir: string; private symbol: string; private book: OrderBook;
  private builder: HeatBuilder | null = null; private bin = 0; private fetching = false; private stopped = false;
  private depth: Socket; private market: Socket; private timer: NodeJS.Timeout; private queue: Promise<unknown> = Promise.resolve(); private hour = 0;

  constructor(symbol: string, tick: number) {
    this.symbol = symbol; this.dir = join(HEAT, symbol); this.book = new OrderBook(tick);
    const s = symbol.toLowerCase();
    this.depth = new Socket('public', [`${s}@depth@500ms`], 10_000, (_n, d) => { if (!this.book.event(d)) this.lost(); if (this.book.state === 'waiting') void this.snapshot(); }, () => { this.book.reset(); this.lost(); });
    this.market = new Socket('market', [`${s}@forceOrder`, `${s}@markPrice@1s`], 5000, (_n, d) => {
      if (d.e !== 'forceOrder') return;
      const o = d.o, p = +o.ap || +o.p, q = +o.z || +o.q;
      this.write(`${Math.floor(o.T / 86_400_000)}.liq`, JSON.stringify([o.T, p, q, o.S === 'SELL' ? 1 : 0]) + '\n');
    }, () => {});
    this.timer = setInterval(() => {
      if (!this.book.ready || this.depth.state !== 'live') { this.state = 'connecting'; return; }
      this.state = 'recording';
      if (!this.builder) { this.bin = heatBin(this.book.mid, tick); this.builder = new HeatBuilder(this.bin); }
      this.save(this.builder.add(serverNow(), this.book.sample(this.bin, SPAN)));
    }, 1000);
  }
  /** End the current column early so no reading is stretched over time we did not see. */
  private lost() { if (this.builder) { this.save(this.builder.current()); this.builder.cut(); } }
  private async snapshot() {
    if (this.fetching) return; this.fetching = true;
    for (let wait = 1000; !this.stopped && this.book.state === 'waiting'; wait = Math.min(30_000, wait * 2)) {
      try { if (this.book.snapshot(await binance(`/fapi/v1/depth?symbol=${this.symbol}&limit=1000`, 20))) break; } catch { /* try again */ }
      await new Promise((r) => setTimeout(r, wait));
    }
    this.fetching = false;
  }
  private save(c: HeatCol | null) {
    if (!c) return;
    for (let i = 0; i < c.q.length; i++) c.q[i] = Number(c.q[i].toPrecision(3)); // compresses about twice as well
    const h = Math.floor(c.t / HOUR) * HOUR;
    this.write(`${h}.bin`, encodeCol(c));
    if (this.hour && h !== this.hour) { const old = this.hour; this.queue = this.queue.then(() => squeeze(this.dir, `${old}.bin`)); }
    this.hour = h;
  }
  private write(name: string, data: Uint8Array | string) { this.queue = this.queue.then(async () => { await mkdir(this.dir, { recursive: true }); await appendFile(join(this.dir, name), data); }).catch((e) => console.warn('Recording failed:', e.message)); }
  async stop() { this.stopped = true; clearInterval(this.timer); this.lost(); this.depth.close(); this.market.close(); await this.queue; }
}
async function squeeze(dir: string, name: string) {
  try { const f = join(dir, name), z = gzipSync(await readFile(f)); await writeFile(`${f}.tmp`, z); await rename(`${f}.tmp`, `${f}.gz`); await rm(f); } catch (e) { console.warn('Could not compress', name, (e as Error).message); }
}

async function apply() {
  const list = await getSymbols();
  for (const [s, r] of running) if (!config.coins.includes(s)) { running.delete(s); await r.stop(); }
  for (const s of config.coins) { const i = list.find((x) => x.symbol === s); if (i && !running.has(s)) running.set(s, new CoinRecorder(s, i.tick)); }
}
const clean = async () => { bytes = await prune(HEAT, config.maxGB * 1e9, config.days * 86_400_000); };

export async function startRecorder() {
  try { config = { ...config, ...JSON.parse(await readFile(CONFIG, 'utf8')) }; } catch { /* first run */ }
  // Compress hours left over from the last run.
  for (const s of await readdir(HEAT).catch(() => [])) for (const f of await readdir(join(HEAT, s)).catch(() => [])) if (f.endsWith('.bin') && Number(f.slice(0, -4)) < Date.now() - HOUR) await squeeze(join(HEAT, s), f);
  const go = () => apply().catch((e) => { console.warn('Recorder is waiting for Binance:', e.message); setTimeout(go, 15_000); });
  await go(); await clean(); setInterval(() => void clean(), 10 * 60_000);
}
export async function stopRecorder() { await Promise.all([...running.values()].map((r) => r.stop())); }
export const recordInfo = () => ({ ...config, bytes, maxCoins: MAX_COINS, state: Object.fromEntries([...running].map(([s, r]) => [s, r.state])) });

export async function setRecord(b: { coin?: string; on?: boolean; maxGB?: number; days?: number }) {
  const c = { ...config, coins: [...config.coins] };
  if (b.coin) {
    c.coins = c.coins.filter((x) => x !== b.coin);
    if (b.on) { if (c.coins.length >= MAX_COINS) throw new HttpError(400, `Only ${MAX_COINS} coins can be recorded at once. Stop one first.`); c.coins.push(b.coin); }
  }
  if (b.maxGB != null) { if (!(b.maxGB >= 0.1 && b.maxGB <= 100)) throw new HttpError(400, 'The limit must be between 0.1 and 100 GB'); c.maxGB = b.maxGB; }
  if (b.days != null) { if (!(b.days >= 1 && b.days <= 90)) throw new HttpError(400, 'Days must be between 1 and 90'); c.days = b.days; }
  config = c;
  await mkdir(DATA, { recursive: true }); await writeFile(CONFIG, JSON.stringify(config, null, 2));
  await apply(); await clean();
  return recordInfo();
}

export async function heatHours(symbol: string) {
  const names = await readdir(join(HEAT, symbol)).catch(() => [] as string[]);
  return [...new Set(names.filter((n) => /^\d+\.bin(\.gz)?$/.test(n)).map((n) => Number(n.split('.')[0])))].sort((a, b) => b - a);
}
export async function heatHour(symbol: string, hour: number): Promise<Buffer> {
  const f = join(HEAT, symbol, `${hour}.bin`);
  const raw = await readFile(f).catch(async () => gunzipSync(await readFile(`${f}.gz`))).catch(() => { throw new HttpError(404, 'Not recorded'); });
  if (hour > Date.now() - 3 * HOUR) return raw;
  const groups = new Map<number, HeatCol[]>();
  for (const c of decodeCols(raw)) { const k = `${Math.floor(c.t / OLD_COL)}`; (groups.get(+k) ?? groups.set(+k, []).get(+k)!).push(c); }
  return Buffer.concat([...groups].map(([k, v]) => encodeCol(mergeCols(v, k * OLD_COL, OLD_COL))));
}
export async function liqs(symbol: string, from: number) {
  const out: number[][] = [];
  for (let d = Math.floor(from / 86_400_000); d <= Math.floor(serverNow() / 86_400_000); d++) {
    const text = await readFile(join(HEAT, symbol, `${d}.liq`), 'utf8').catch(() => '');
    for (const l of text.split('\n')) try { const r = JSON.parse(l); if (r[0] >= from) out.push(r); } catch { /* blank or half-written line */ }
  }
  return out;
}
