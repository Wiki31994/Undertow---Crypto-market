import type { Print } from '../../shared/prints.ts';
import type { PriceAlert } from '../coin.ts';
import { compact, price } from '../format.ts';
import { C, FONT } from '../theme.ts';
import type { Geo } from './layer.ts';

export function drawBubbles(ctx: CanvasRenderingContext2D, w: number, h: number, g: Geo, list: Print[], min: number, most: number) {
  ctx.font = `10px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let seen = list.filter((b) => { const x = g.x(b.t), y = g.y(b.p); return x > -30 && x < w + 30 && y > -30 && y < h + 30; });
  if (seen.length > most) { seen = seen.sort((a, b) => b.usd - a.usd).slice(0, most); min = seen.at(-1)!.usd; }
  for (const b of seen) {
    const x = g.x(b.t), y = g.y(b.p);
    const r = Math.min(26, 4 * Math.sqrt(b.usd / min)), rgb = b.sell ? C.sellRgb : C.buyRgb;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = `rgba(${rgb},.35)`; ctx.fill(); ctx.strokeStyle = `rgba(${rgb},1)`; ctx.lineWidth = 1; ctx.stroke();
    if (r > 13) { ctx.fillStyle = C.strong; ctx.fillText(compact(b.usd), x, y); }
  }
}
/** Diamonds, so liquidations never look like large trades. Orange = longs were force-sold. */
export function drawLiqs(ctx: CanvasRenderingContext2D, w: number, h: number, g: Geo, list: Print[]) {
  ctx.font = `10px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  for (const l of list) {
    const x = g.x(l.t), y = g.y(l.p); if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
    const r = Math.max(4, Math.min(14, Math.log10(Math.max(10, l.usd)) * 2.2 - 3));
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
    ctx.fillStyle = l.sell ? C.sell : C.buy; ctx.fill(); ctx.strokeStyle = C.strong; ctx.lineWidth = 1; ctx.stroke();
    if (l.usd >= 50_000 && g.bw > 20) { ctx.fillStyle = C.text; ctx.fillText(`${l.sell ? 'Long' : 'Short'} liq. $${compact(l.usd)}`, x + r + 4, y); }
  }
}
export function drawAlertLines(ctx: CanvasRenderingContext2D, w: number, h: number, g: Geo, list: PriceAlert[], dec: number) {
  ctx.font = `10px ${FONT}`; ctx.textBaseline = 'bottom'; ctx.textAlign = 'left';
  for (const a of list) { const y = g.y(a.price); if (!a.on || y < 0 || y > h) continue; ctx.strokeStyle = ctx.fillStyle = C.warn; ctx.setLineDash([2, 4]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); ctx.setLineDash([]); ctx.fillText(`Alert ${price(a.price, dec)}`, 6, y - 2); }
}
