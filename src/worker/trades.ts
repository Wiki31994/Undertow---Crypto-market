import { TradeStore } from '../../shared/footprint.ts';
import { now, sleep } from './api.ts';

export interface Progress { from: number | null; target: number; done: boolean; note: string }
interface Raw { a: number; T: number; p: number; q: number; m: boolean }

/** Keeps one gap-free run of trades: newest page first, then live trades forward and history backward. */
export class TradeFeed {
  store: TradeStore | null = null;
  progress: Progress = { from: null, target: 0, done: false, note: 'Loading recent trades' };
  private symbol: string; private tick: number; private hours: number;
  private queue: Raw[] = [];
  private filling = false; private dead = false; private run = 0;
  private abort = new AbortController();
  private onLive: (t: Raw) => void; private onPast: (rows: Float64Array, minutes: number[]) => void; private onReset: () => void;

  constructor(symbol: string, tick: number, hours: number, h: { live: (t: Raw) => void; past: (rows: Float64Array, minutes: number[]) => void; reset: () => void }) {
    this.symbol = symbol; this.tick = tick; this.hours = hours;
    this.onLive = h.live; this.onPast = h.past; this.onReset = h.reset;
    void this.start();
  }
  private async bin(path: string): Promise<Float64Array> {
    const r = await fetch(`/api/trades/${path}&symbol=${this.symbol}`, { signal: this.abort.signal });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `Error ${r.status}`);
    return new Float64Array(await r.arrayBuffer());
  }

  private async start() {
    const id = ++this.run;
    this.store = null; this.onReset();
    for (let wait = 1000; ; wait = Math.min(20_000, wait * 2)) {
      try {
        const rows = await this.bin('latest?');
        if (this.dead || id !== this.run) return;
        if (!rows.length) { this.progress.note = 'No trades yet'; await sleep(5000); continue; }
        const s = new TradeStore(this.tick, rows[rows.length - 2]);
        const minutes = s.prepend(rows);
        s.lastId = rows[rows.length - 4];
        this.store = s;
        this.onPast(rows, minutes);
        break;
      } catch (e) { if (this.dead) return; this.progress.note = `Trades: ${(e as Error).message}`; await sleep(wait); }
    }
    void this.drain();
    void this.backfill(id);
  }

  push(d: any) { this.queue.push({ a: d.a, T: d.T, p: +d.p, q: +d.q, m: d.m }); if (!this.filling) void this.drain(); }

  /** Apply queued live trades in id order; fetch whatever is missing before moving on. */
  private async drain() {
    if (this.filling) return;
    this.filling = true;
    try {
      while (this.store && this.queue.length && !this.dead) {
        const s = this.store, t = this.queue[0];
        if (t.a <= s.lastId) { this.queue.shift(); continue; }
        const missing = t.a - s.lastId - 1;
        if (missing > 20_000) { void this.start(); return; } // long outage: rebuild, mostly from the disk cache
        if (missing > 0) {
          try {
            const rows = await this.bin(`from?id=${s.lastId + 1}&limit=${Math.min(1000, missing)}`);
            if (s !== this.store || this.dead) return;
            if (!rows.length || rows[0] !== s.lastId + 1) throw new Error('gap not available');
            for (let i = 0; i < rows.length; i += 4) if (rows[i] === s.lastId + 1) this.apply({ a: rows[i], T: rows[i + 1], p: rows[i + 2], q: Math.abs(rows[i + 3]), m: rows[i + 3] < 0 });
          } catch { await sleep(1500); }
          continue;
        }
        this.queue.shift(); this.apply(t);
      }
    } finally { this.filling = false; }
  }
  private apply(t: Raw) { this.store!.add(t.a, t.T, t.p, t.q, t.m); this.onLive(t); }

  setHours(h: number) { const more = h > this.hours; this.hours = h; if (more && this.store && this.progress.done) void this.backfill(this.run); }

  private async backfill(id: number) {
    const s = this.store!, p = this.progress;
    p.done = false; p.note = '';
    const target = () => { p.target = now() - this.hours * 3600_000; return p.target; };
    let next = Math.floor((s.firstId - 1) / 1000), fails = 0;
    const jobs: { i: number; p: Promise<Float64Array | Error> }[] = [];
    while (!this.dead && id === this.run) {
      p.from = s.from;
      if (s.from <= target() || s.firstId <= 1) { p.done = true; if (s.firstId <= 1) s.atStart = true; return; }
      while (jobs.length < 4 && next >= 0) { const i = next--; jobs.push({ i, p: this.bin(`block?i=${i}`).catch((e) => e as Error) }); }
      const job = jobs.shift();
      if (!job) { p.done = true; return; }
      let rows = await job.p;
      if (this.dead || id !== this.run) return;
      if (rows instanceof Error) {
        if (/2 days|Search window/i.test(rows.message) || ++fails > 6) { p.done = true; p.note = `History stops here: ${rows.message}`; return; }
        await sleep(1500 * fails); jobs.unshift({ i: job.i, p: this.bin(`block?i=${job.i}`).catch((e) => e as Error) }); continue;
      }
      fails = 0;
      let n = rows.length / 4;
      while (n > 0 && rows[(n - 1) * 4] >= s.firstId) n--;
      rows = rows.subarray(0, n * 4);
      // Never join two stretches that do not meet exactly.
      if (!n || rows[(n - 1) * 4] !== s.firstId - 1) { p.done = true; p.note = 'Binance has no older trades'; return; }
      this.onPast(rows, s.prepend(rows));
      if (rows[0] !== job.i * 1000) { p.done = true; p.note = 'Binance has no older trades'; return; }
    }
  }
  dispose() { this.dead = true; this.abort.abort(); this.queue = []; this.store = null; }
}
