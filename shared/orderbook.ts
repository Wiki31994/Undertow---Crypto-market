/** Local copy of the Binance futures order book, following the official procedure:
 *  buffer events, load a snapshot, drop events with u < lastUpdateId, require the first one to span
 *  lastUpdateId, then require each event's pu to equal the previous event's u. */
export interface DepthEvent { U: number; u: number; pu: number; b: [string, string][]; a: [string, string][] }
export interface Snapshot { lastUpdateId: number; bids: [string, string][]; asks: [string, string][] }

export class OrderBook {
  readonly bids = new Map<number, number>();
  readonly asks = new Map<number, number>();
  bestBid = -Infinity; bestAsk = Infinity; // in ticks
  state: 'waiting' | 'joining' | 'synced' = 'waiting';
  resyncs = 0;
  private lastU = 0;
  private buffer: DepthEvent[] = [];
  private tick: number;
  constructor(tick: number) { this.tick = tick; }

  /** Start over; the caller must then load a new snapshot. */
  reset() { this.bids.clear(); this.asks.clear(); this.bestBid = -Infinity; this.bestAsk = Infinity; this.state = 'waiting'; this.buffer = []; }

  /** Returns false when an update was missed and a new snapshot is needed. */
  event(e: DepthEvent): boolean {
    if (this.state === 'waiting') { this.buffer.push(e); if (this.buffer.length > 5000) this.buffer.shift(); return true; }
    if (this.state === 'joining') {
      if (e.u < this.lastU) return true;
      if (e.U > this.lastU) return this.lost(e);
      this.state = 'synced';
    } else if (e.pu !== this.lastU) return this.lost(e);
    this.apply(e);
    // A crossed book cannot exist on the exchange, so it means our copy is wrong.
    return this.bestBid < this.bestAsk || this.lost(e);
  }
  private lost(e: DepthEvent) { this.resyncs++; this.reset(); this.buffer.push(e); return false; }

  /** Returns false when the snapshot is older than the buffered events and must be fetched again. */
  snapshot(s: Snapshot): boolean {
    const events = this.buffer.filter((e) => e.u >= s.lastUpdateId);
    if (events.length && events[0].U > s.lastUpdateId) return false;
    this.reset();
    for (const [p, q] of s.bids) this.set(this.bids, p, q);
    for (const [p, q] of s.asks) this.set(this.asks, p, q);
    this.findBest();
    this.lastU = s.lastUpdateId; this.state = 'joining';
    return events.every((e) => this.event(e));
  }

  private set(side: Map<number, number>, p: string, q: string) {
    const k = Math.round(+p / this.tick), n = +q;
    if (n === 0) side.delete(k); else side.set(k, n);
    return k;
  }
  private apply(e: DepthEvent) {
    for (const [p, q] of e.b) { const k = this.set(this.bids, p, q); if (+q > 0 && k > this.bestBid) this.bestBid = k; }
    for (const [p, q] of e.a) { const k = this.set(this.asks, p, q); if (+q > 0 && k < this.bestAsk) this.bestAsk = k; }
    if (!this.bids.has(this.bestBid)) this.bestBid = this.walk(this.bids, this.bestBid, -1);
    if (!this.asks.has(this.bestAsk)) this.bestAsk = this.walk(this.asks, this.bestAsk, 1);
    this.lastU = e.u;
  }
  private walk(m: Map<number, number>, from: number, dir: 1 | -1) {
    for (let i = 1, k = from + dir; i < 500; i++, k += dir) if (m.has(k)) return k;
    let best = -dir * -Infinity;
    for (const k of m.keys()) if (dir === 1 ? k < best : k > best) best = k;
    return best;
  }
  private findBest() {
    this.bestBid = -Infinity; this.bestAsk = Infinity;
    for (const k of this.bids.keys()) if (k > this.bestBid) this.bestBid = k;
    for (const k of this.asks.keys()) if (k < this.bestAsk) this.bestAsk = k;
  }
  get ready() { return this.state !== 'waiting' && Number.isFinite(this.bestBid) && Number.isFinite(this.bestAsk); }
  get mid() { return ((this.bestBid + this.bestAsk) / 2) * this.tick; }

  /** Resting size per price row for prices within `span` (e.g. 0.025 = 2.5%) of the middle. */
  sample(bin: number, span: number): BookSample {
    const per = Math.round(bin / this.tick), midT = (this.bestBid + this.bestAsk) / 2;
    const lo = Math.floor((midT * (1 - span)) / per), n = Math.floor((midT * (1 + span)) / per) - lo + 1;
    const bid = new Float32Array(n), ask = new Float32Array(n);
    for (const [k, q] of this.bids) { const i = Math.floor(k / per) - lo; if (i >= 0 && i < n) bid[i] += q; }
    for (const [k, q] of this.asks) { const i = Math.floor(k / per) - lo; if (i >= 0 && i < n) ask[i] += q; }
    return { lo, bid, ask, mid: midT / per };
  }
}
export interface BookSample { lo: number; bid: Float32Array; ask: Float32Array; mid: number }
