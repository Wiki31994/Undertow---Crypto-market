import { rowPrice, type Profile } from '../../shared/profile.ts';
import type { SessionProfile } from '../worker/profiles.ts';
import { price } from '../format.ts';
import { C, FONT } from '../theme.ts';
import type { Geo } from './layer.ts';

interface Opt { split: boolean; nodes: boolean; dec: number; labels: boolean; linesOnly?: boolean }
/** Draw bars from `x` toward dir (1 = right, -1 = left), at most `width` long. */
function bars(ctx: CanvasRenderingContext2D, h: number, g: Geo, p: Profile, x: number, width: number, dir: 1 | -1, o: Opt) {
  let max = 0; for (let i = 0; i < p.buy.length; i++) max = Math.max(max, p.buy[i] + p.sell[i]);
  const rh = Math.abs(g.y(0) - g.y(p.step)), gap = rh > 3 ? 1 : 0;
  if (!o.linesOnly) for (let i = 0; i < p.buy.length; i++) {
    const y = g.y((p.lo + i + 1) * p.step); if (y > h || y + rh < 0) continue;
    const a = i >= p.val && i <= p.vah ? 0.5 : 0.22, wb = (p.buy[i] / max) * width, ws = (p.sell[i] / max) * width, bh = Math.max(1, rh - gap);
    if (o.split) {
      ctx.fillStyle = `rgba(${C.buyRgb},${a + 0.1})`; ctx.fillRect(dir > 0 ? x : x - wb, y, wb, bh);
      ctx.fillStyle = `rgba(${C.sellRgb},${a + 0.1})`; ctx.fillRect(dir > 0 ? x + wb : x - wb - ws, y, ws, bh);
    } else { ctx.fillStyle = `rgba(${C.barRgb},${a})`; ctx.fillRect(dir > 0 ? x : x - wb - ws, y, wb + ws, bh); }
  }
  const line = (i: number, color: string, dash: number[], text: string) => {
    const y = g.y(rowPrice(p, i)); ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dir * width, y); ctx.stroke(); ctx.setLineDash([]);
    if (o.labels && width > 90) tag(ctx, `${text} ${price(rowPrice(p, i), o.dec)}`, x + dir * width, y - 7, dir);
  };
  line(p.vah, `rgba(${C.textRgb},.5)`, [3, 3], 'VAH'); line(p.val, `rgba(${C.textRgb},.5)`, [3, 3], 'VAL'); line(p.poc, C.vwap, [], 'POC');
  if (o.nodes && !o.linesOnly) {
    ctx.font = `9px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = dir > 0 ? 'left' : 'right';
    const mark = (i: number, t: string, solid: boolean) => {
      const y = g.y(rowPrice(p, i)), len = ((p.buy[i] + p.sell[i]) / max) * width, mx = x + dir * (len + 5);
      ctx.beginPath(); ctx.arc(mx, y, 2.5, 0, 7); ctx.strokeStyle = ctx.fillStyle = C.accent; if (solid) ctx.fill(); else ctx.stroke();
      if (width > 90) { ctx.fillStyle = C.dim; ctx.fillText(t, mx + dir * 5, y); }
    };
    p.hvn.forEach((i) => mark(i, 'HVN', true)); p.lvn.forEach((i) => mark(i, 'LVN', false));
  }
}
function tag(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, dir: 1 | -1, color: string = C.text) {
  ctx.font = `10px ${FONT}`; ctx.textBaseline = 'middle'; const w = ctx.measureText(t).width + 6, l = dir > 0 ? x - w : x;
  ctx.fillStyle = `rgba(${C.bgRgb},.8)`; ctx.fillRect(l, y - 6, w, 12); ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.fillText(t, l + 3, y + 0.5);
}
const approx = (p: Profile) => (p.tradeShare > 0.9995 ? '' : `approximate${p.tradeShare > 0.005 ? ` (${Math.round(p.tradeShare * 100)}% from trades)` : ''}`);

export function drawVisible(ctx: CanvasRenderingContext2D, w: number, h: number, g: Geo, p: Profile, o: Opt) {
  bars(ctx, h, g, p, w, Math.min(220, w * 0.18), -1, o);
  const a = approx(p); if (a) tag(ctx, `Visible range: ${a}`, w - 4, h - 10, 1, C.warn);
}
export function drawRange(ctx: CanvasRenderingContext2D, h: number, g: Geo, p: Profile, o: Opt) {
  const x = g.x(p.t0), w = g.x(p.t1) - x; bars(ctx, h, g, p, x, w * 0.75, 1, o);
  const a = approx(p); if (a) tag(ctx, a, x, g.y((p.lo + p.buy.length) * p.step) - 16, -1, C.warn);
}
export function drawSessions(ctx: CanvasRenderingContext2D, w: number, h: number, g: Geo, list: SessionProfile[], show: boolean, naked: boolean, o: Opt) {
  for (const p of list) {
    const x = g.x(p.t0), end = g.x(p.t1), dw = end - x;
    if (show && dw >= 30 && x < w && end > 0) {
      // While a day is only partly on screen, start its bars at the screen edge so they stay in view.
      const left = Math.max(0, x); bars(ctx, h, g, p, left, Math.min(260, Math.max(20, dw * 0.35), Math.max(0, end - left)), 1, o);
      ctx.fillStyle = `rgba(${C.greyRgb},.18)`; ctx.fillRect(x, 0, 1, h);
      const a = approx(p); tag(ctx, `${new Date(p.t0).toISOString().slice(5, 10)}${a ? ` · ${a}` : ''}`, left + 4, h - 10, -1, a ? C.warn : C.dim);
    }
    if (naked && p.t1 <= Date.now() + 60_000 && p.tested == null) {
      const y = g.y(rowPrice(p, p.poc)); if (y < 0 || y > h) continue;
      ctx.strokeStyle = C.accent; ctx.lineWidth = 1; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(Math.max(0, end), y); ctx.lineTo(w, y); ctx.stroke(); ctx.setLineDash([]);
      tag(ctx, `Untested POC ${new Date(p.t0).toISOString().slice(5, 10)}  ${price(rowPrice(p, p.poc), o.dec)}`, Math.max(4, Math.min(end + 4, w - 180)), y - 7, -1);
    }
  }
}
