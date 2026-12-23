import { MIN, tfMs, type Candle, type SymbolInfo, type Tf } from '../../shared/util.ts';
import type { EngineOpts, FromWorker, ToWorker } from '../protocol.ts';
import { getJson, now, sleep } from './api.ts';
import { Socket } from './socket.ts';
import { TradeFeed } from './trades.ts';
import { Footprints } from './footprints.ts';
import { BookFeed } from './book.ts';
import { BigTrades, crossed, joinRows, PrintJoiner, type Print } from '../../shared/prints.ts';
import { IMB_BUY, IMB_SELL, STACKED } from '../../shared/footprint.ts';
import { Profiles } from './profiles.ts';
import { renderHeat } from '../../shared/heat.ts';

export type Post = (m: FromWorker, transfer?: Transferable[]) => void;
const row = (r: number[]): Candle => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5], q: r[6], n: r[7], bv: r[8], bq: r[9] });

/** Everything belonging to the one coin that is open. */
export class Session {
  private info: SymbolInfo;
  private opts: EngineOpts;
  private rawPost: Post;
  private post: Post = (m, t) => { if (!this.dead) this.rawPost(m, t); };
  private dead = false;
  private abort = new AbortController();
  private market: Socket;
  private candles: Candle[] = [];
  private loadId = 0;
  private loadingMore = false;
  private noMore = false;
  private pending = new Map<number, Candle>();
  private minis = new Map<string, [string, number, number]>();
  private delay: number | null = null;
  private lastFlush = 0;
  private timer: ReturnType<typeof setInterval>;
  private trades: TradeFeed;
  private fps = new Footprints();
  private book: BookFeed;
  private view: Extract<ToWorker, { k: 'view' }> | null = null;
  private profiles: Profiles;
  private joiner = new PrintJoiner();
  private big = new BigTrades();
  private bigDirty = false;
  private bigAt = 0;
  private tape: Print[] = [];
  private lastPrice = 0;
  private stackAt = 0;
  private stackSeen = new Set<string>();
  private oiAt = 0;
  private oiPeriod = '';
  private profAt = 0;
  private profDirty = true;
  private heatDirty = false;
  private heatAt = 0;
  private fpOn = false;
  private progressAt = 0;

  constructor(info: SymbolInfo, opts: EngineOpts, post: Post) {
    this.info = info; this.opts = opts; this.rawPost = post;
    this.market = new Socket('market', this.marketStreams(), 5000, (s, d) => this.onMarket(s, d), (re) => { if (re) void this.loadCandles(true); });
    this.trades = new TradeFeed(info.symbol, info.tick, opts.fpHours, {
      live: (t) => this.onTrade(t), past: (rows, minutes) => this.onPast(rows, minutes), reset: () => this.fps.reset(),
    });
    this.profiles = new Profiles(info.symbol);
    this.book = new BookFeed(info.symbol, info.tick, opts.light);
    void this.loadRecorded();
    void this.loadCandles(false);
    this.timer = setInterval(() => this.tick(), 100);
  }

  private async loadRecorded() {
    void this.book.loadPast(this.opts.light ? 6 : 48, () => { this.heatDirty = true; });
    try {
      const l = await getJson<number[][]>(`/api/liqs?symbol=${this.info.symbol}`, this.abort.signal);
      if (l.length) this.post({ k: 'liq', live: false, list: l.map(([t, p, q, s]) => ({ t, p, q, usd: p * q, sell: s === 1 })) });
    } catch { /* recordings are optional */ }
  }

  private marketStreams() {
    const s = this.info.symbol.toLowerCase();
    return [`${s}@aggTrade`, `${s}@markPrice@1s`, `${s}@forceOrder`, `${s}@kline_${this.opts.tf}`, ...this.opts.favs.map((f) => `${f.toLowerCase()}@miniTicker`)];
  }

  handle(m: ToWorker) {
    if (m.k === 'recorded') void this.loadRecorded();
    else if (m.k === 'more') void this.loadMore();
    else if (m.k === 'view') { this.fpOn = m.fp; this.fps.view = m; this.view = m; this.heatDirty = this.profDirty = true; }
    else if (m.k === 'opts') {
      const tfChanged = m.opts.tf !== this.opts.tf;
      this.opts = m.opts;
      this.market.setStreams(this.marketStreams());
      this.trades.setHours(m.opts.fpHours);
      this.book.setLight(m.opts.light);
      this.heatDirty = this.profDirty = this.bigDirty = true;
      if (tfChanged) { this.candles = []; this.pending.clear(); this.noMore = false; void this.loadCandles(false); }
    }
  }

  private onMarket(stream: string, d: any) {
    switch (d.e) {
      case 'aggTrade': if (d.s === this.info.symbol) this.trades.push(d); break;
      case 'kline': {
        const k = d.k;
        if (k.i !== this.opts.tf || d.s !== this.info.symbol) return;
        this.pushCandle({ t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v, q: +k.q, n: k.n, bv: +k.V, bq: +k.Q });
        break;
      }
      case 'markPriceUpdate':
        this.delay = now() - d.E;
        this.post({ k: 'mark', mark: +d.p, rate: +d.r, next: d.T });
        break;
      case 'forceOrder': {
        const o = d.o; if (o.s !== this.info.symbol) return;
        const p = +o.ap || +o.p, q = +o.z || +o.q;
        this.post({ k: 'liq', live: true, list: [{ t: o.T, p, q, usd: p * q, sell: o.S === 'SELL' }] });
        break;
      }
      case '24hrMiniTicker':
        this.minis.set(d.s, [d.s, +d.c, (+d.c / +d.o - 1) * 100]);
        break;
    }
  }

  private onTrade(t: { a: number; T: number; p: number; q: number; m: boolean }) {
    this.fps.touch(Math.floor(t.T / MIN) * MIN, tfMs(this.opts.tf));
    for (const a of this.opts.alerts.prices) if (this.lastPrice && crossed(this.lastPrice, t.p, a.price)) this.post({ k: 'alert', type: 'price', ref: a.id, text: `${this.info.base} reached ${a.price}` });
    this.lastPrice = t.p;
    const done = this.joiner.add(t.T, t.p, t.q, t.m);
    if (done) this.onPrint(done);
    this.book.levels.trade(this.book.binOfPrice(t.p), t.m, t.q);
  }
  private onPrint(p: Print) {
    if (p.usd >= this.opts.tapeMin) { this.tape.push(p); if (this.tape.length > 300) this.tape.shift(); }
    if (this.big.add(p)) this.bigDirty = true;
    const o = this.opts.alerts;
    if (o.large && this.big.auto && p.usd >= (o.largeMin || this.big.auto * 4) && now() - p.t < 30_000) this.post({ k: 'alert', type: 'large', text: `${this.info.base}: large ${p.sell ? 'sell' : 'buy'} of $${Math.round(p.usd).toLocaleString('en-US')} at ${p.p}` });
  }

  /** Look for stacked imbalances in the forming candle and the one before it. */
  private checkStacked(t: number) {
    const s = this.trades.store, last = this.candles.at(-1);
    if (!this.opts.alerts.stacked || !s || !last || t - this.stackAt < 1000) return;
    const first = !this.stackAt; this.stackAt = t;
    const step = tfMs(this.opts.tf), o = this.opts.fp;
    for (const at of [last.t - step, last.t]) {
      const c = s.candle(at, step, this.fps.group, { ratio: o.ratio / 100, minVol: this.fps.minVol, stack: o.stack });
      if (!c?.complete) continue;
      for (const side of [IMB_BUY, IMB_SELL]) {
        const i = c.flags.findIndex((f, k) => (f & (STACKED | side)) === (STACKED | side) && (!k || (c.flags[k - 1] & (STACKED | side)) !== (STACKED | side)));
        const key = `${step}|${at}|${side}`;
        if (i < 0 || this.stackSeen.has(key)) continue;
        this.stackSeen.add(key);
        // Whatever was already there when the check began is not news.
        if (!first) this.post({ k: 'alert', type: 'stacked', text: `${this.info.base} ${this.opts.tf}: stacked ${side === IMB_BUY ? 'buy' : 'sell'} imbalance from ${Number(((c.lo + i) * c.group).toPrecision(10))}` });
      }
    }
  }

  private async pollOi(t: number) {
    const tf = this.opts.tf, period = tf === '1m' || tf === '3m' ? '5m' : tf, sym = this.info.symbol;
    if (period === this.oiPeriod && t - this.oiAt < (this.opts.light ? 30_000 : 10_000)) return;
    const hist = period !== this.oiPeriod; this.oiAt = t; this.oiPeriod = period;
    try {
      if (hist) this.post({ k: 'oi', live: false, points: await getJson(`/api/oihist?symbol=${sym}&period=${period}`, this.abort.signal) });
      const r = await getJson<{ t: number; oi: number }>(`/api/oi?symbol=${sym}`, this.abort.signal);
      this.post({ k: 'oi', live: true, points: [[r.t, r.oi]] });
    } catch { if (hist) this.oiPeriod = ''; }
  }

  private onPast(rows: Float64Array, minutes: number[]) {
    this.big.past(joinRows(rows)); this.bigDirty = true;
    const step = tfMs(this.opts.tf);
    for (const m of minutes) { this.fps.touch(m, step); this.fps.touch(m + step, step); }
  }

  private pushCandle(c: Candle) {
    const last = this.candles.at(-1);
    if (!last) return; // history is still loading; it will include this candle
    const step = tfMs(this.opts.tf);
    if (c.t > last.t + step) { void this.loadCandles(true); return; }
    if (c.t === last.t) this.candles[this.candles.length - 1] = c;
    else if (c.t > last.t) this.candles.push(c);
    else return;
    this.pending.set(c.t, c);
  }

  /** Full load, or (refill) only the stretch missed while disconnected. */
  private async loadCandles(refill: boolean) {
    const id = ++this.loadId, tf = this.opts.tf, step = tfMs(tf);
    for (let wait = 1000; !this.dead && id === this.loadId; wait = Math.min(15_000, wait * 2)) {
      try {
        const last = refill ? this.candles.at(-1) : undefined;
        const need = last ? Math.ceil((now() - last.t) / step) + 2 : 1000;
        const full = !last || need > 1000;
        const list = (await getJson<number[][]>(`/api/klines?symbol=${this.info.symbol}&interval=${tf}&limit=${full ? 1000 : need}`, this.abort.signal)).map(row);
        if (this.dead || id !== this.loadId) return;
        if (full) {
          this.candles = list; this.pending.clear();
          this.post({ k: 'candles', tf, list, more: false });
        } else {
          const at = this.candles.findIndex((c) => c.t >= list[0].t);
          const live = this.candles.at(-1)!;
          this.candles.splice(at < 0 ? this.candles.length : at, Infinity, ...list);
          const end = this.candles.at(-1)!;
          if (live.t === end.t && live.n > end.n) this.candles[this.candles.length - 1] = live;
          this.post({ k: 'candles', tf, list: this.candles, more: false });
        }
        return;
      } catch (e) {
        if (this.dead) return;
        this.post({ k: 'error', msg: `Candles: ${(e as Error).message}. Retrying.` });
        await sleep(wait);
      }
    }
  }

  private async loadMore() {
    const first = this.candles[0];
    if (!first || this.loadingMore || this.noMore || this.candles.length > 20_000) return;
    this.loadingMore = true;
    const tf = this.opts.tf;
    try {
      const list = (await getJson<number[][]>(`/api/klines?symbol=${this.info.symbol}&interval=${tf}&limit=1000&endTime=${first.t - 1}`, this.abort.signal)).map(row);
      if (this.dead || tf !== this.opts.tf || this.candles[0] !== first) return;
      if (list.length < 1000) this.noMore = true;
      this.candles.unshift(...list);
      this.post({ k: 'candles', tf, list: this.candles, more: true });
    } catch { /* scrolling again retries */ } finally { this.loadingMore = false; }
  }

  private tick() {
    const t = Date.now();
    if (t - this.lastFlush < (this.opts.light ? 490 : 90)) return;
    this.lastFlush = t;
    if (this.pending.size) { this.post({ k: 'candle', tf: this.opts.tf, list: [...this.pending.values()] }); this.pending.clear(); }
    if (this.trades.store && this.candles.length && !this.fpOn && this.opts.alerts.stacked) this.fps.prepare(this.trades.store, this.candles, tfMs(this.opts.tf), this.opts.fp);
    if (this.fpOn && this.trades.store) {
      const f = this.fps.collect(this.trades.store, this.candles, tfMs(this.opts.tf), this.opts.fp, 80);
      if (f) this.post({ k: 'fp', tf: this.opts.tf, fresh: f.fresh, group: this.fps.group, bin: this.trades.store.bin, minVol: this.fps.minVol, list: f.list });
    }
    if (this.book.tickSample(this.opts.levels, this.opts.heatMin)) {
      this.heatDirty = true;
      const l = this.book.levels;
      this.post({ k: 'levels', bin: this.book.bin, mid: this.book.book.mid, list: [...l.ended, ...l.active.filter((x) => x.shown)] });
    }
    if (this.opts.dom) { const d = this.book.ladder(this.opts.domGroup, 60); if (d) this.post({ k: 'dom', d }); }
    this.sendHeat(t);
    this.sendProfiles(t);
    // A print is finished once its 100 ms have passed.
    const open = this.joiner.flush(); if (open) this.onPrint(open);
    if (this.tape.length) { this.post({ k: 'tape', list: this.tape }); this.tape = []; }
    if (this.bigDirty && t - this.bigAt > 500) {
      this.bigDirty = false; this.bigAt = t; const min = this.opts.bigMin || this.big.auto;
      this.post({ k: 'big', auto: this.big.auto, min, list: this.big.list.filter((p) => p.usd >= min) });
    }
    this.checkStacked(t);
    void this.pollOi(t);
    if (t - this.progressAt > 400) { this.progressAt = t; this.post({ k: 'progress', p: { ...this.trades.progress } }); }
    if (this.minis.size) { this.post({ k: 'mini', list: [...this.minis.values()] }); this.minis.clear(); }
    this.post({ k: 'status', s: { trades: this.market.state, book: this.book.state, delay: this.delay, age: this.market.lastMsg ? t - this.market.lastMsg : null, note: this.book.note } });
  }

  /** Recalculate soon after a change on screen, otherwise every couple of seconds. */
  private sendProfiles(t: number) {
    const o = this.opts.prof, v = this.view;
    if (!v || !this.candles.length || t - this.profAt < (this.profDirty ? 250 : this.opts.light ? 6000 : 2000)) return;
    const any = o.visible || o.sessions || o.ranges.length > 0;
    if (!any && !this.profDirty) return;
    this.profAt = t; this.profDirty = false;
    if (any) void this.profiles.ensure(Math.max(2, o.sessions ? o.days : 0));
    const s = this.trades.store, step = tfMs(this.opts.tf), tick = this.info.tick;
    this.post({ k: 'profiles',
      visible: o.visible ? this.profiles.visible(v.from, v.to, v.p0, v.p1, s, this.candles, step, tick) : null,
      sessions: o.sessions ? this.profiles.sessions(o.days, s, tick) : [],
      ranges: o.ranges.flatMap((r) => { const p = this.profiles.range(r.t0, r.t1, s, this.candles, step, tick); return p ? [{ id: r.id, p }] : []; }) });
  }

  /** Paint the heatmap here so the page itself never does the heavy work. */
  private sendHeat(t: number) {
    const v = this.view;
    if (!this.opts.heat || !v || !this.heatDirty || v.w < 10 || v.h < 10 || t - this.heatAt < (this.opts.light ? 1000 : 180)) return;
    this.heatDirty = false; this.heatAt = t;
    const pad = (v.to - v.from) * 0.25, dp = (v.p1 - v.p0) * 0.25;
    const hv = { t0: v.from - pad, t1: v.to + pad, p0: v.p0 - dp, p1: v.p1 + dp, w: Math.min(1800, Math.round(v.w * 1.5)), h: Math.min(1200, Math.round(v.h * 1.5)) };
    const px = renderHeat(this.book.allCols(), hv, this.opts.heatMin / ((v.p0 + v.p1) / 2), this.opts.bright, this.opts.paper);
    this.post({ k: 'heat', ...hv, px }, [px.buffer]);
  }

  kick() { this.market.kick(); this.book.kick(); }
  dispose() { this.dead = true; this.abort.abort(); clearInterval(this.timer); this.market.close(); this.trades.dispose(); this.book.dispose(); this.profiles.dispose(); this.fps.reset(); this.candles = []; }
}
