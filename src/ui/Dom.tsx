import { useEffect, useRef } from 'react';
import { onEngine } from '../client.ts';
import { live, settings } from '../store.ts';
import { compact, price } from '../format.ts';
import { C, FONT } from '../theme.ts';
import { decimalsOf, fix, niceStep } from '../../shared/util.ts';
import type { Ladder } from '../worker/book.ts';
import { useCanvas } from './useCanvas.ts';

const RH = 17;
export function Dom() {
  const data = useRef<Ladder | null>(null), centre = useRef<{ g: number; row: number } | null>(null);
  const stale = live.use((l) => l.status.book !== 'live'), info = live.use((l) => l.info), sym = settings.use((s) => s.symbol), groups = settings.use((s) => s.domGroup);
  const [ref, redraw] = useCanvas((ctx, w, h) => {
    const d = data.current; if (!d) { ctx.fillStyle = C.dim; ctx.font = `12px ${FONT}`; ctx.fillText('Syncing order book…', 10, 20); return; }
    const rows = Math.floor(h / RH), bidRow = Math.floor(fix(d.bestBid / d.group) + 1e-9);
    // Keep the ladder still while price moves a little; recentre once it nears the edge.
    if (!centre.current || centre.current.g !== d.group || Math.abs(centre.current.row - bidRow) > rows * 0.3) centre.current = { g: d.group, row: bidRow };
    const top = centre.current.row + Math.floor(rows / 2), dec = Math.max(decimalsOf(d.group), info?.decimals && d.group < 1 ? decimalsOf(d.group) : 0);
    let max = 0; const at = (r: number) => r - d.lo;
    for (let i = 0; i < rows; i++) max = Math.max(max, d.bid[at(top - i)] || 0, d.ask[at(top - i)] || 0);
    const pw = Math.max(64, 14 + ctx.measureText('0').width * 9), mid = w / 2; ctx.font = `11px ${FONT}`; ctx.textBaseline = 'middle';
    for (let i = 0; i < rows; i++) {
      const r = top - i, b = d.bid[at(r)] || 0, a = d.ask[at(r)] || 0, y = i * RH, cy = y + RH / 2;
      if (r === bidRow) { ctx.fillStyle = C.row; ctx.fillRect(0, y, w, RH); }
      const span = mid - pw / 2 - 4;
      if (b) { ctx.fillStyle = `rgba(${C.buyRgb},.38)`; const l = (b / max) * span; ctx.fillRect(mid - pw / 2 - l, y + 1, l, RH - 2); ctx.fillStyle = C.text; ctx.textAlign = 'right'; ctx.fillText(compact(b), mid - pw / 2 - 5, cy); }
      if (a) { ctx.fillStyle = `rgba(${C.sellRgb},.38)`; ctx.fillRect(mid + pw / 2, y + 1, (a / max) * span, RH - 2); ctx.fillStyle = C.text; ctx.textAlign = 'left'; ctx.fillText(compact(a), mid + pw / 2 + 5, cy); }
      ctx.textAlign = 'center'; ctx.fillStyle = r === bidRow ? C.strong : C.dim; ctx.fillText(price(r * d.group, dec), mid, cy);
    }
  });
  useEffect(() => onEngine((m) => { if (m.k === 'dom') { data.current = m.d; redraw(); } else if (m.k === 'reset') { data.current = null; centre.current = null; redraw(); } }), []);
  const base = info ? niceStep((live.get().price ?? 0) * 2e-5 || info.tick, info.tick) : 0;
  const opts = info ? [...new Set([info.tick, ...[1, 2, 5, 10, 20, 50].map((m) => niceStep(base * m, info.tick))])].sort((a, b) => a - b) : [];
  const own = groups[sym] ?? 0; if (own && !opts.includes(own)) opts.push(own);
  return <section className={`panel dom ${stale ? 'dimmed' : ''}`}>
    <h2>Order book <select aria-label="Order book row size" value={own} onChange={(e) => settings.set({ domGroup: { ...groups, [sym]: +e.target.value } })}><option value={0}>Auto</option>{opts.map((o) => <option key={o} value={o}>{o}</option>)}</select></h2>
    <div className="cols"><span>Bids</span><span>Price</span><span>Asks</span></div>
    <canvas ref={ref} aria-label="Order book ladder" />
  </section>;
}
