import { IMB_BUY, IMB_SELL, STACKED, type FpCandle } from '../../shared/footprint.ts';
import { compact } from '../format.ts';
import type { Settings } from '../store.ts';
import type { Candle } from '../../shared/util.ts';
import { C, FONT } from '../theme.ts';
import type { Geo } from './layer.ts';

/** Candle width in pixels at which footprint cells replace normal candles. */
export const FP_MIN = 30;

export function drawFootprint(ctx: CanvasRenderingContext2D, h: number, g: Geo, candles: Candle[], fps: Map<number, FpCandle>, s: Settings) {
  const mode = s.fpMode;
  for (let i = g.i0; i <= g.i1; i++) {
    const c = candles[i]; if (!c) continue;
    const x = g.x(c.t), up = c.c >= c.o, col = up ? C.buy : C.sell, f = fps.get(c.t);
    const cw = f ? 4 : Math.max(3, g.bw * 0.6), cx = f ? x + 4 : x + g.bw / 2;
    ctx.fillStyle = col;
    ctx.fillRect(cx - 0.5, g.y(c.h), 1, Math.max(1, g.y(c.l) - g.y(c.h)));
    ctx.fillRect(cx - cw / 2, Math.min(g.y(c.o), g.y(c.c)), cw, Math.max(1, Math.abs(g.y(c.o) - g.y(c.c))));
    if (!f) continue;
    const left = x + 10, w = g.bw - 14, rh = Math.abs(g.y(0) - g.y(f.group)), half = w / 2;
    let max = 0, maxD = 0;
    for (let r = 0; r < f.buy.length; r++) { max = Math.max(max, mode === 'bidask' ? Math.max(f.buy[r], f.sell[r]) : f.buy[r] + f.sell[r]); maxD = Math.max(maxD, Math.abs(f.buy[r] - f.sell[r])); }
    const text = rh >= 9 && w >= (mode === 'bidask' ? 62 : 34), fs = Math.min(11, Math.max(8, rh - 2, 0));
    if (text) { ctx.font = `${Math.min(fs, w / 7.2)}px ${FONT}`; ctx.textBaseline = 'middle'; }
    for (let r = 0; r < f.buy.length; r++) {
      const top = g.y((f.lo + r + 1) * f.group), y = top + 0.5, bh = Math.max(1, rh - 1);
      if (top > h || top + rh < 0) continue;
      const b = f.buy[r], a = f.sell[r], fl = f.flags[r];
      if (!b && !a) continue;
      if (mode === 'bidask') {
        ctx.fillStyle = `rgba(${C.sellRgb},${0.06 + 0.5 * (a / max)})`; ctx.fillRect(left, y, half - 0.5, bh);
        ctx.fillStyle = `rgba(${C.buyRgb},${0.06 + 0.5 * (b / max)})`; ctx.fillRect(left + half + 0.5, y, half - 0.5, bh);
      } else if (mode === 'delta') {
        const d = b - a; ctx.fillStyle = `rgba(${d >= 0 ? C.buyRgb : C.sellRgb},${0.06 + 0.55 * (Math.abs(d) / (maxD || 1))})`; ctx.fillRect(left, y, w, bh);
      } else {
        ctx.fillStyle = `rgba(${C.greyRgb},.08)`; ctx.fillRect(left, y, w, bh);
        ctx.fillStyle = `rgba(${C.greyRgb},.4)`; ctx.fillRect(left, y, w * ((a + b) / max), bh);
      }
      const imb = s.layers.imbalances;
      if (text) {
        const put = (v: number, tx: number, align: CanvasTextAlign, hot: number) => { ctx.textAlign = align; ctx.fillStyle = hot && imb ? C.strong : C.cell; ctx.fillText(compact(v), tx, y + bh / 2 + 0.5); };
        if (mode === 'bidask') { put(a, left + half - 4, 'right', fl & IMB_SELL); put(b, left + half + 5, 'left', fl & IMB_BUY); }
        else put(mode === 'delta' ? b - a : a + b, left + w / 2, 'center', fl & 3);
      }
      if (imb && fl & 3) {
        // Marker sits on the aggressor's side: left = sellers, right = buyers. Wide bar = stacked.
        const mw = fl & STACKED ? 4 : 2;
        if (fl & IMB_SELL) { ctx.fillStyle = C.sell; ctx.fillRect(left, y, mw, bh); }
        if (fl & IMB_BUY) { ctx.fillStyle = C.buy; ctx.fillRect(left + w - mw, y, mw, bh); }
      }
      if (s.layers.poc && r === f.poc) { ctx.strokeStyle = C.vwap; ctx.lineWidth = 1; ctx.strokeRect(left + 0.5, y + 0.5, w - 1, bh - 1); }
    }
    if (!f.complete) {
      const yb = Math.min(h - 8, g.y(c.l) + 10);
      ctx.fillStyle = C.warn; ctx.font = `10px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(g.bw > 80 ? '⚠ incomplete' : '⚠', x + g.bw / 2, yb);
    }
  }
}

export function drawStats(ctx: CanvasRenderingContext2D, w: number, h: number, g: Geo, candles: Candle[], fps: Map<number, FpCandle>, cvd: number[]) {
  const rows = ['Volume', 'Delta', 'Min Δ', 'Max Δ', 'CVD'], rh = h / 5;
  let maxV = 0, maxD = 0;
  for (let i = g.i0; i <= g.i1; i++) { const c = candles[i]; if (c) { maxV = Math.max(maxV, c.v); maxD = Math.max(maxD, Math.abs(2 * c.bv - c.v)); } }
  const size = Math.min(11, Math.max(8, rh - 4)); ctx.font = `${size}px ${FONT}`; ctx.textBaseline = 'middle';
  for (let i = g.i0; i <= g.i1; i++) {
    const c = candles[i]; if (!c) continue;
    const x = g.x(c.t), f = fps.get(c.t), d = 2 * c.bv - c.v, ok = f?.complete;
    const v = [c.v, d, ok ? f.min : null, ok ? f.max : null, cvd[i]];
    for (let r = 0; r < 5; r++) {
      const n = v[r];
      if (r === 0) ctx.fillStyle = `rgba(${C.greyRgb},${0.05 + 0.35 * (c.v / maxV)})`;
      else if (n == null) ctx.fillStyle = `rgba(${C.greyRgb},.04)`;
      else ctx.fillStyle = `rgba(${n >= 0 ? C.buyRgb : C.sellRgb},${r === 4 ? 0.15 : 0.08 + 0.45 * Math.min(1, Math.abs(n) / (maxD || 1))})`;
      ctx.fillRect(x + (g.bw > 6 ? 0.5 : 0), r * rh + 0.5, g.bw - (g.bw > 6 ? 1 : 0), rh - 1);
      if (g.bw >= 44) { ctx.fillStyle = n == null ? C.faint : C.text; ctx.textAlign = 'center'; ctx.fillText(n == null ? '–' : compact(n), x + g.bw / 2, r * rh + rh / 2 + 0.5); }
    }
  }
  ctx.textAlign = 'left';
  rows.forEach((t, r) => { ctx.fillStyle = `rgba(${C.bgRgb},.85)`; ctx.fillRect(0, r * rh + 0.5, 46, rh - 1); ctx.fillStyle = C.dim; ctx.fillText(t, 5, r * rh + rh / 2 + 0.5); });
  void w;
}
