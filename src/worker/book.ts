import { OrderBook, type Snapshot } from '../../shared/orderbook.ts';
import { decodeCols, heatBin, HeatBuilder, HeatStore, SPAN } from '../../shared/heat.ts';
import { LevelTracker } from '../../shared/levels.ts';
import { niceStep } from '../../shared/util.ts';
import type { ConnState } from '../protocol.ts';
import { getJson, now, sleep } from './api.ts';
import { Socket } from './socket.ts';

/** Live order book for the open coin, plus the heatmap and level tracking built from it. */
export class BookFeed {
  book: OrderBook;
  heat = new HeatStore();
  builder: HeatBuilder | null = null;
  levels = new LevelTracker();
  bin = 0;
  note = '';
  private symbol: string; private tick: number; private light: boolean;
  private sock: Socket;
  private dead = false; private fetching = false; private lastSample = 0; private perBin = 1;

  constructor(symbol: string, tick: number, light: boolean) {
    this.symbol = symbol; this.tick = tick; this.light = light;
    this.book = new OrderBook(tick);
    this.sock = new Socket('public', [this.stream()], 10_000, (_s, d) => { if (d.e === 'depthUpdate' && !this.book.event(d)) this.lost('Order book missed an update, resyncing'); if (this.book.state === 'waiting') void this.fetchSnapshot(); },
      (re) => { this.book.reset(); if (re) this.lost('Order book reconnecting'); });
  }
  private stream() { return `${this.symbol.toLowerCase()}@depth@${this.light ? '500ms' : '100ms'}`; }
  setLight(l: boolean) { if (l === this.light) return; this.light = l; this.sock.setStreams([this.stream()]); this.book.reset(); this.lost('Order book changing speed'); }
  private lost(note: string) { this.note = note; this.levels.drop(); const c = this.builder?.current(); if (c) this.heat.push(c); this.builder?.cut(); }

  private async fetchSnapshot() {
    if (this.fetching || this.dead) return;
    this.fetching = true;
    try {
      for (let wait = 1000; !this.dead && this.book.state === 'waiting'; wait = Math.min(15_000, wait * 2)) {
        try { if (this.book.snapshot(await getJson<Snapshot>(`/api/depth?symbol=${this.symbol}`))) { if (this.note) void this.loadPast(0, () => {}); this.note = ''; break; } }
        catch (e) { this.note = `Order book: ${(e as Error).message}`; }
        await sleep(wait);
      }
    } finally { this.fetching = false; }
  }

  /** Load recorded columns, newest hour first. Hours that were never recorded simply stay blank. */
  async loadPast(hours: number, changed: () => void) {
    try {
      const list = (await getJson<number[]>(`/api/heat/hours?symbol=${this.symbol}`)).filter((h) => h > now() - (hours + 1) * 3600_000);
      for (const h of list) {
        const r = await fetch(`/api/heat?symbol=${this.symbol}&hour=${h}`);
        if (this.dead) return;
        if (r.ok) { this.heat.fill(decodeCols(new Uint8Array(await r.arrayBuffer()))); changed(); }
      }
    } catch { /* recordings are optional */ }
  }

  get state(): ConnState { const s = this.sock.state; return s === 'live' && this.book.state === 'waiting' ? 'connecting' : s; }
  binOfPrice(p: number) { return Math.floor(Math.round(p / this.tick) / this.perBin); }

  /** Read the book for the heatmap and levels; returns true if something was added. */
  tickSample(count: number, minUsd: number): boolean {
    const t = Date.now();
    if (t - this.lastSample < (this.light ? 1000 : 500) || !this.book.ready || this.state !== 'live') return false;
    this.lastSample = t;
    if (!this.builder) { this.bin = heatBin(this.book.mid, this.tick); this.perBin = Math.round(this.bin / this.tick); this.builder = new HeatBuilder(this.bin); }
    const s = this.book.sample(this.bin, SPAN), at = now();
    const done = this.builder.add(at, s);
    if (done) this.heat.push(done);
    this.levels.update(at, s, count, minUsd / this.book.mid);
    return true;
  }
  allCols() { const c = this.builder?.current(); return c ? [...this.heat.cols, c] : this.heat.cols; }

  ladder(group: number, rows: number): Ladder | null {
    const b = this.book;
    if (!b.ready) return null;
    const per = Math.max(1, Math.round((group || niceStep(b.mid * 2e-5, this.tick)) / this.tick));
    const lo = Math.floor(b.bestBid / per) - rows, n = rows * 2 + 2, bid = new Float64Array(n), ask = new Float64Array(n);
    for (const [k, q] of b.bids) { const i = Math.floor(k / per) - lo; if (i >= 0 && i < n) bid[i] += q; }
    for (const [k, q] of b.asks) { const i = Math.floor(k / per) - lo; if (i >= 0 && i < n) ask[i] += q; }
    return { lo, group: per * this.tick, bid, ask, bestBid: b.bestBid * this.tick, bestAsk: b.bestAsk * this.tick };
  }
  kick() { this.sock.kick(); }
  dispose() { this.dead = true; this.sock.close(); this.book.reset(); this.heat.cols = []; this.levels.drop(); this.levels.ended = []; }
}
export interface Ladder { lo: number; group: number; bid: Float64Array; ask: Float64Array; bestBid: number; bestAsk: number }
