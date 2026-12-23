import type { Level } from '../../shared/levels.ts';
import { compact } from '../format.ts';
import { C, FONT } from '../theme.ts';
import type { Geo } from './layer.ts';

export interface HeatImage { canvas: HTMLCanvasElement; t0: number; t1: number; p0: number; p1: number }
export function drawHeat(ctx: CanvasRenderingContext2D, g: Geo, img: HeatImage) {
  ctx.imageSmoothingEnabled = false;
  const x = g.x(img.t0), y = g.y(img.p1);
  ctx.drawImage(img.canvas, x, y, g.x(img.t1) - x, g.y(img.p0) - y);
}

export function drawLevels(ctx: CanvasRenderingContext2D, w: number, h: number, g: Geo, levels: Level[], bin: number, mid: number) {
  ctx.font = `11px ${FONT}`; ctx.textBaseline = 'middle';
  const used: number[] = [];
  const live = levels.filter((l) => l.state === 'resting').sort((a, b) => b.qty - a.qty);
  for (const l of levels) {
    if (l.state === 'resting' || l.until == null) continue;
    const y = g.y((l.bin + 0.5) * bin), x0 = Math.max(0, g.x(l.since)), x1 = g.x(l.until);
    if (y < 0 || y > h || x1 < 0 || x0 > w) continue;
    ctx.strokeStyle = l.state === 'filled' ? `rgba(${C.textRgb},.55)` : `rgba(${C.greyRgb},.45)`; ctx.setLineDash(l.state === 'filled' ? [] : [3, 3]);
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(x1, y, 3, 0, 7); ctx.fillStyle = C.bg; ctx.fill();
    if (l.state === 'filled') { ctx.fillStyle = C.text; ctx.fill(); } else ctx.stroke();
    if (g.bw >= 40 && !used.some((u) => Math.abs(u - y) < 11)) { used.push(y); label(ctx, `${l.state} ~${compact(l.peak)}`, x1 + 7, y, C.dim, 'left'); }
  }
  used.length = 0;
  for (const l of live) {
    const y = g.y((l.bin + 0.5) * bin), col = l.side === 'bid' ? C.buy : C.sell;
    if (y < 0 || y > h) continue;
    ctx.fillStyle = col; ctx.fillRect(Math.max(0, g.x(l.since)), y - 0.75, w, 1.5);
    if (used.some((u) => Math.abs(u - y) < 14)) continue;
    used.push(y);
    label(ctx, `${l.side === 'bid' ? 'Bid' : 'Ask'} ${compact(l.qty)}  $${compact(l.qty * mid)}`, w - 6, y, C.text, 'right', col);
  }
}
function label(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, color: string, align: 'left' | 'right', edge?: string) {
  const tw = ctx.measureText(t).width + 10, left = align === 'left' ? x : x - tw;
  ctx.fillStyle = `rgba(${C.bgRgb},.88)`; ctx.fillRect(left, y - 7.5, tw, 15);
  if (edge) { ctx.fillStyle = edge; ctx.fillRect(left, y - 7.5, 2, 15); }
  ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.fillText(t, left + 6, y + 0.5);
}
