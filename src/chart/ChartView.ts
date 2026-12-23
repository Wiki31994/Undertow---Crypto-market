import { BaselineSeries, CandlestickSeries, HistogramSeries, LineSeries, LineStyle, createChart, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import { cvd, ema, sessionVwap } from '../../shared/indicators.ts';
import { DAY, fix, tfMs, type Candle, type SymbolInfo, type Tf } from '../../shared/util.ts';
import type { FromWorker } from '../protocol.ts';
import type { Settings } from '../store.ts';
import { send } from '../client.ts';
import { live } from '../store.ts';
import { Layer, type Geo } from './layer.ts';
import { drawFootprint, drawStats, FP_MIN } from './footprintLayer.ts';
import { drawHeat, drawLevels, type HeatImage } from './bookLayers.ts';
import type { Level } from '../../shared/levels.ts';
import { drawRange, drawSessions, drawVisible } from './profileLayer.ts';
import { DrawTool } from './drawings.ts';
import { coin } from '../coin.ts';
import { drawAlertLines, drawBubbles, drawLiqs } from './flowLayers.ts';
import type { Print } from '../../shared/prints.ts';
import type { FpCandle } from '../../shared/footprint.ts';
import { C, FONT } from '../theme.ts';
import { compact, price as fmt } from '../format.ts';

const sec = (t: number) => (t / 1000) as UTCTimestamp;

export class ChartView {
  readonly chart: IChartApi;
  readonly series: ISeriesApi<'Candlestick'>;
  private vol: ISeriesApi<'Histogram'>;
  private vwap: ISeriesApi<'Line'>;
  private emas: ISeriesApi<'Line'>[] = [];
  private s: Settings;
  private legend: HTMLElement;
  private hover: number | null = null;
  private cvdSeries: ISeriesApi<'Baseline'>;
  private heatLayer: Layer;
  private levelLayer: Layer;
  private heat: HeatImage | null = null;
  private levels: { bin: number; mid: number; list: Level[] } | null = null;
  private prof: Extract<FromWorker, { k: 'profiles' }> | null = null;
  private profLayer: Layer;
  private drawLayer: Layer;
  private tool: DrawTool;
  private follow: { rows: number; range: string } | null = null;
  private group = 0;
  private big: { min: number; list: Print[] } | null = null;
  private liqs: Print[] = [];
  private oiSeries: ISeriesApi<'Line'>;
  private oi: [number, number][] = [];
  private flowLayer: Layer;
  private sentRange = '';
  private painted = '';
  private fpLayer: Layer;
  private statsLayer: Layer;
  private fps = new Map<number, FpCandle>();
  private drawn = 0;
  private cvdVals: number[] = [];
  private fpOn = false;
  private diffs = new Map<number, [number, number]>();
  private viewTimer: ReturnType<typeof setTimeout> | undefined;
  info: SymbolInfo | null = null;
  candles: Candle[] = [];
  tf: Tf;

  constructor(el: HTMLElement, legend: HTMLElement, s: Settings) {
    this.s = s; this.tf = s.tf; this.legend = legend;
    this.chart = createChart(el, {
      autoSize: true,
      layout: { fontFamily: FONT, fontSize: 11, attributionLogo: true },
      crosshair: { mode: 0 },
      timeScale: { timeVisible: true, secondsVisible: false, rightOffset: 6, barSpacing: 8, maxBarSpacing: 400 },
    });
    this.series = this.chart.addSeries(CandlestickSeries, { borderVisible: false });
    this.vol = this.chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    this.chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.86, bottom: 0 } });
    this.vwap = this.line(C.vwap, LineStyle.Dashed);
    for (let i = 1; i <= 3; i++) this.chart.addPane(true);
    const panes = this.chart.panes();
    [1000, 140, 170, 130].forEach((f, i) => panes[i].setStretchFactor(f));
    this.cvdSeries = this.chart.addSeries(BaselineSeries, { baseValue: { type: 'price', price: 0 }, lineWidth: 1, priceFormat: { type: 'volume' }, priceLineVisible: false }, 2);
    this.heatLayer = new Layer('bottom', (ctx, w, h) => {
      const g = this.geo(), top = this.priceAt(0), bot = this.priceAt(h);
      if (`${top}|${bot}|${w}` !== this.sentRange) this.viewChanged(); // the price scale has no change event
      if (this.heat && this.s.layers.heatmap) drawHeat(ctx, g, this.heat);
    });
    this.levelLayer = new Layer('top', (ctx, w, h) => { if (this.levels && this.s.layers.levels) drawLevels(ctx, w, h, this.geo(), this.levels.list, this.levels.bin, this.levels.mid); });
    this.series.attachPrimitive(this.heatLayer);
    this.profLayer = new Layer('normal', (ctx, w, h) => {
      const p = this.prof, l = this.s.layers; if (!p || !this.info) return;
      const g = this.geo(), o = { split: this.s.vpSplit, nodes: l.vpNodes, dec: this.info.decimals, labels: true };
      if (this.tf !== '1d') drawSessions(ctx, w, h, g, p.sessions, l.vpSession, l.vpNaked, { ...o, linesOnly: this.fpOn });
      if (l.drawings) for (const r of p.ranges) if (coin.get().drawings.some((d) => d.id === r.id)) drawRange(ctx, h, g, r.p, o);
      if (l.vpVisible && p.visible) drawVisible(ctx, w, h, g, p.visible, o);
    });
    this.series.attachPrimitive(this.profLayer);
    this.tool = new DrawTool({ el, geo: () => this.geo(), priceAt: (y) => this.priceAt(y), size: () => { const s = this.chart.paneSize(0); return { w: s.width, h: s.height }; },
      snap: (p) => (this.info ? fix(Math.round(p / this.info.tick) * this.info.tick) : p), ready: () => this.candles.length > 0 && this.s.layers.drawings, redraw: () => this.drawLayer?.update(), dec: () => this.info?.decimals ?? 2 });
    this.drawLayer = new Layer('top', (ctx, w, h) => { if (this.s.layers.drawings && this.candles.length) this.tool.draw(ctx, w, h); });
    this.fpLayer = new Layer('top', (ctx, _w, h) => { if (this.fpOn) drawFootprint(ctx, h, this.geo(), this.candles, this.fps, this.s); });
    this.series.attachPrimitive(this.fpLayer);
    this.series.attachPrimitive(this.levelLayer);
    this.series.attachPrimitive(this.drawLayer);
    this.statsLayer = new Layer('normal', (ctx, w, h) => drawStats(ctx, w, h, this.geo(), this.candles, this.fps, this.cvdVals));
    panes[1].attachPrimitive(this.statsLayer as any);
    this.oiSeries = this.chart.addSeries(LineSeries, { color: C.accent, lineWidth: 1, priceFormat: { type: 'volume' }, priceLineVisible: false }, 3);
    this.oiSeries.attachPrimitive(this.title(() => `Open interest (${this.info?.base ?? ''})`));
    this.flowLayer = new Layer('top', (ctx, w, h) => {
      const g = this.geo(), l = this.s.layers;
      if (l.bubbles && this.big) drawBubbles(ctx, w, h, g, this.big.list, this.big.min, this.s.bigMin[this.s.symbol] ? 2000 : 50); // automatic mode shows the 50 largest in view
      if (l.liqs) drawLiqs(ctx, w, h, g, this.liqs);
      drawAlertLines(ctx, w, h, g, coin.get().alerts, this.info?.decimals ?? 2);
    });
    this.series.attachPrimitive(this.flowLayer);
    this.cvdSeries.attachPrimitive(this.title(() => `CVD ${this.s.cvdDaily ? '(resets 00:00 UTC)' : '(since first loaded candle)'}`));
    this.chart.timeScale().subscribeVisibleLogicalRangeChange((r) => { this.viewChanged(); if (r && r.from < 80 && this.candles.length) send({ k: 'more' }); });
    this.chart.subscribeCrosshairMove((p) => { this.hover = p.logical != null && p.point ? p.logical : null; this.drawLegend(); });
    this.apply(s);
  }

  /** Give every chart part the colours of the current theme. */
  private paint() {
    const line = { color: C.faint, labelBackgroundColor: '#2a3743' };
    this.chart.applyOptions({
      layout: { background: { color: C.bg }, textColor: C.dim, panes: { separatorColor: C.line, separatorHoverColor: C.faint } },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } }, crosshair: { vertLine: line, horzLine: line },
      rightPriceScale: { borderColor: C.line }, timeScale: { borderColor: C.line },
    });
    this.paintCandles();
    this.vol.setData(this.candles.map(this.volBar));
    this.vwap.applyOptions({ color: C.vwap }); this.oiSeries.applyOptions({ color: C.accent });
    this.emas.forEach((e, i) => e.applyOptions({ color: C.ema[i % C.ema.length] }));
    this.cvdSeries.applyOptions({ topLineColor: C.buy, bottomLineColor: C.sell, topFillColor1: `rgba(${C.buyRgb},.25)`, topFillColor2: `rgba(${C.buyRgb},.02)`, bottomFillColor1: `rgba(${C.sellRgb},.02)`, bottomFillColor2: `rgba(${C.sellRgb},.25)` });
  }
  /** Candles are see-through while the footprint is drawn in their place. */
  private paintCandles() {
    const up = this.fpOn ? 'rgba(0,0,0,0)' : C.buy, down = this.fpOn ? 'rgba(0,0,0,0)' : C.sell;
    this.series.applyOptions({ upColor: up, downColor: down, wickUpColor: up, wickDownColor: down });
  }

  private line(color: string, lineStyle = LineStyle.Solid) {
    return this.chart.addSeries(LineSeries, { color, lineWidth: 1, lineStyle, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
  }

  setInfo(info: SymbolInfo) {
    this.info = info;
    const f = { priceFormat: { type: 'price' as const, precision: info.decimals, minMove: info.tick } };
    this.series.applyOptions(f); this.vwap.applyOptions(f);
    this.emas.forEach((e) => e.applyOptions(f));
  }

  apply(s: Settings) {
    this.s = s;
    this.vol.applyOptions({ visible: s.layers.volume });
    this.vwap.applyOptions({ visible: s.layers.vwap && s.tf !== '1d' });
    while (this.emas.length > s.ema.length) this.chart.removeSeries(this.emas.pop()!);
    while (this.emas.length < s.ema.length) this.emas.push(this.line(C.ema[this.emas.length % C.ema.length]));
    this.emas.forEach((e) => e.applyOptions({ visible: s.layers.ema }));
    if (this.painted !== s.theme) { this.painted = s.theme; this.paint(); }
    if (this.info) this.setInfo(this.info);
    const p = this.chart.panes();
    p[1].setVisible(s.layers.stats); p[2].setVisible(s.layers.cvd); p[3].setVisible(s.layers.oi);
    this.setIndicators();
    this.viewChanged();
    this.fpLayer.update();
    this.drawLegend();
  }

  onMsg(m: FromWorker) {
    if (m.k === 'reset') { this.candles = []; this.heat = null; this.levels = null; this.prof = null; this.big = null; this.liqs = []; this.oi = []; this.group = 0; this.follow = null; this.fps.clear(); this.diffs.clear(); this.setAll(); this.series.priceScale().applyOptions({ autoScale: true }); }
    else if (m.k === 'candles') {
      const fresh = !this.candles.length || this.tf !== m.tf;
      if (this.tf !== m.tf) { this.fps.clear(); this.diffs.clear(); }
      this.tf = m.tf; this.candles = m.list; this.setAll(); this.viewChanged();
      if (fresh) { this.series.priceScale().applyOptions({ autoScale: true }); this.chart.timeScale().resetTimeScale(); }
    } else if (m.k === 'candle' && m.tf === this.tf && this.candles.length) {
      for (const c of m.list) {
        const last = this.candles.at(-1)!;
        if (c.t === last.t) this.candles[this.candles.length - 1] = c;
        else if (c.t > last.t) this.candles.push(c);
        else continue;
        this.series.update(this.bar(c)); this.vol.update(this.volBar(c));
      }
      this.updateIndicators();
      this.viewChanged();
      this.track();
      this.drawLegend();
    } else if (m.k === 'heat') {
      const canvas = this.heat?.canvas ?? document.createElement('canvas');
      if (canvas.width !== m.w || canvas.height !== m.h) { canvas.width = m.w; canvas.height = m.h; }
      canvas.getContext('2d')!.putImageData(new ImageData(m.px, m.w, m.h), 0, 0);
      this.heat = { canvas, t0: m.t0, t1: m.t1, p0: m.p0, p1: m.p1 }; this.heatLayer.update();
    } else if (m.k === 'big') { this.big = m; this.flowLayer.update();
    } else if (m.k === 'liq') { { const seen = new Set(this.liqs.map((l) => l.t)); this.liqs = [...this.liqs, ...m.list.filter((l) => !seen.has(l.t))].slice(-5000); } this.flowLayer.update();
    } else if (m.k === 'oi') { this.oi = m.live ? [...this.oi, ...m.points] : m.points; this.setOi();
    } else if (m.k === 'profiles') { this.prof = m; this.profLayer.update();
    } else if (m.k === 'levels') { this.levels = m; this.levelLayer.update();
    } else if (m.k === 'fp' && m.tf === this.tf) {
      if (m.fresh) { this.fps.clear(); this.group = m.group; if (this.follow) this.fitRows(); }
      for (const f of m.list) this.fps.set(f.t, f);
      if (this.fps.size > 3000) for (const k of [...this.fps.keys()].sort((a, b) => a - b).slice(0, 1000)) this.fps.delete(k);
      this.checkVolume(m.list);
      this.fpLayer.update();
    }
  }

  /** Each candle shows the last open interest known by its end; candles before the first reading stay empty. */
  private setOi() {
    let k = -1;
    this.oiSeries.setData(this.candles.map((c) => { while (k + 1 < this.oi.length && this.oi[k + 1][0] < c.t + this.step) k++; return k < 0 ? { time: sec(c.t) } : { time: sec(c.t), value: this.oi[k][1] }; }));
  }
  private priceAt(y: number) { return (this.series.coordinateToPrice(y) as number | null) ?? 0; }

  /** Compare our trade-built volume with Binance's own candle volume, for finished candles only. */
  private checkVolume(list: FpCandle[]) {
    const last = this.candles.at(-1)?.t ?? 0, t0 = this.candles[0]?.t ?? 0;
    for (const f of list) {
      const c = this.candles[Math.round((f.t - t0) / this.step)];
      if (f.complete && c?.t === f.t && f.t < last - this.step) this.diffs.set(f.t, [f.total, c.v]);
    }
    if (!this.diffs.size) { live.set({ volCheck: null }); return; }
    let worst = 0, a = 0, b = 0;
    for (const [x, y] of this.diffs.values()) { a += x; b += y; worst = Math.max(worst, y ? Math.abs(x / y - 1) : x ? 1 : 0); }
    live.set({ volCheck: { n: this.diffs.size, worst: worst * 100, total: b ? (a / b - 1) * 100 : 0 } });
  }

  private title(text: () => string) { return new Layer('top', (ctx) => { ctx.font = `11px ${FONT}`; ctx.fillStyle = C.dim; ctx.textBaseline = 'top'; ctx.fillText(text(), 8, 4); }); }

  geo(): Geo {
    const ts = this.chart.timeScale(), n = this.candles.length, step = this.step, t0 = this.candles[0]?.t ?? 0;
    const x0 = ts.logicalToCoordinate(0 as any) ?? 0, bw = ts.options().barSpacing;
    const r = ts.getVisibleLogicalRange();
    const ref = this.candles.at(-1)?.c ?? 1, y0 = this.series.priceToCoordinate(ref) ?? 0, y1 = this.series.priceToCoordinate(ref * 1.01) ?? 0;
    const k = (y1 - y0) / (ref * 0.01);
    return { x: (t) => x0 + ((t - t0) / step - 0.5) * bw, y: (p) => y0 + (p - ref) * k, bw, step, ph: 0,
      i0: Math.max(0, Math.floor(r?.from ?? 0)), i1: Math.min(n - 1, Math.ceil(r?.to ?? 0)) };
  }

  /** Tell the worker what is on screen, at most ~12 times a second. */
  private viewChanged() {
    const bw = this.chart.timeScale().options().barSpacing, on = this.s.layers.footprint && bw >= FP_MIN;
    if (on !== this.fpOn) {
      this.fpOn = on; this.paintCandles();
    }
    this.viewTimer ??= setTimeout(() => {
      this.viewTimer = undefined;
      if (!this.candles.length) return;
      const g = this.geo();
      const a = this.candles[g.i0], b = this.candles[Math.max(0, g.i1)];
      const size = this.chart.paneSize(0), top = this.priceAt(0), bot = this.priceAt(size.height);
      this.sentRange = `${top}|${bot}|${size.width}`;
      if (a && b) send({ k: 'view', from: a.t, to: b.t + g.step, fp: this.fpOn || this.s.layers.stats, p0: bot, p1: top, w: size.width, h: size.height });
    }, 80);
  }

  /** Jump between a candle overview and a readable footprint at the latest price. */
  zoom(fp: boolean) { this.follow = fp ? { rows: 0, range: '' } : null; this.zoomBars(fp); if (fp) this.fitRows(); }
  /** Choose a price range in which footprint rows are tall enough to read. */
  private fitRows() {
    const c = this.candles.at(-1), ph = this.chart.paneSize(0).height; if (!c || !this.group || !ph) return;
    const half = ((ph / 13) * this.group) / 2;
    this.series.priceScale().setVisibleRange({ from: c.c - half, to: c.c + half });
    this.follow = { rows: ph / 13, range: JSON.stringify(this.series.priceScale().getVisibleRange()) };
  }
  /** Keep price in view after 'Footprint' was pressed, until the user moves the price scale. */
  private track() {
    if (!this.follow?.range) return;
    const r = this.series.priceScale().getVisibleRange(), c = this.candles.at(-1);
    if (!r || !c || JSON.stringify(r) !== this.follow.range) { this.follow = null; return; }
    const pad = (r.to - r.from) * 0.12; if (c.c < r.from + pad || c.c > r.to - pad) this.fitRows();
  }
  private zoomBars(fp: boolean) { this.chart.timeScale().applyOptions({ barSpacing: fp ? 112 : 8, rightOffset: fp ? 1 : 6 }); this.chart.timeScale().scrollToRealTime(); this.series.priceScale().applyOptions({ autoScale: true }); }

  private bar = (c: Candle) => ({ time: sec(c.t), open: c.o, high: c.h, low: c.l, close: c.c });
  private volBar = (c: Candle) => ({ time: sec(c.t), value: c.v, color: `rgba(${c.c >= c.o ? C.buyRgb : C.sellRgb},.35)` });
  private setAll() {
    this.series.setData(this.candles.map(this.bar)); this.vol.setData(this.candles.map(this.volBar));
    this.setIndicators(); this.drawLegend();
  }
  private vwapVals: (number | null)[] = [];
  private emaVals: (number | null)[][] = [];
  private compute() {
    this.vwapVals = sessionVwap(this.candles);
    this.cvdVals = cvd(this.candles, this.s.cvdDaily);
    const closes = this.candles.map((c) => c.c);
    this.emaVals = this.s.ema.map((n) => ema(closes, n));
  }
  private point = (v: number | null, i: number) => (v == null ? { time: sec(this.candles[i].t) } : { time: sec(this.candles[i].t), value: v });
  /** The last point of a session is drawn transparent so two days are never joined by a line. */
  private vwapPoint = (v: number | null, i: number) => { const p = this.point(v, i); return v != null && this.candles[i + 1] && this.candles[i + 1].t % DAY === 0 ? { ...p, color: 'transparent' } : p; };
  private setIndicators() {
    this.compute();
    this.setOi();
    this.cvdSeries.setData(this.cvdVals.map((value, i) => ({ time: sec(this.candles[i].t), value })));
    this.vwap.setData(this.vwapVals.map(this.vwapPoint));
    this.emas.forEach((e, i) => e.setData(this.emaVals[i].map(this.point)));
  }
  private updateIndicators() {
    if (this.candles.length !== this.drawn) { this.drawn = this.candles.length; this.setIndicators(); return; }
    this.compute();
    const i = this.candles.length - 1;
    this.cvdSeries.update({ time: sec(this.candles[i].t), value: this.cvdVals[i] });
    this.vwap.update(this.vwapPoint(this.vwapVals[i], i));
    this.emas.forEach((e, k) => e.update(this.point(this.emaVals[k][i], i)));
  }

  private drawLegend() {
    const n = this.candles.length;
    if (!n || !this.info) { this.legend.textContent = ''; return; }
    const i = this.hover != null && this.hover >= 0 && this.hover < n ? this.hover : n - 1;
    const c = this.candles[i], d = this.info.decimals, up = c.c >= c.o ? 'up' : 'down';
    const part = (k: string, v: string, cls = '') => `<span><i>${k}</i> <b class="${cls}">${v}</b></span>`;
    let h = part('O', fmt(c.o, d), up) + part('H', fmt(c.h, d), up) + part('L', fmt(c.l, d), up) + part('C', fmt(c.c, d), up) + part('Vol', compact(c.v)) + part('Delta', compact(2 * c.bv - c.v), 2 * c.bv >= c.v ? 'up' : 'down');
    const key = (color: string, k: string, v: number | null | undefined) => (v == null ? '' : `<span><em style="background:${color}"></em><i>${k}</i> <b>${fmt(v, d)}</b></span>`);
    if (this.s.layers.vwap && this.tf !== '1d') h += key(C.vwap, 'VWAP', this.vwapVals[i]);
    if (this.s.layers.ema) this.s.ema.forEach((len, k) => { h += key(C.ema[k % C.ema.length], `EMA ${len}`, this.emaVals[k]?.[i]); });
    this.legend.innerHTML = h;
  }

  get step() { return tfMs(this.tf); }
  destroy() { this.tool.destroy(); clearTimeout(this.viewTimer); this.chart.remove(); }
}
