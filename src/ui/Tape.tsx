import { useEffect, useRef } from 'react';
import { onEngine } from '../client.ts';
import { live, settings } from '../store.ts';
import { compact, price } from '../format.ts';
import { C, FONT } from '../theme.ts';
import type { Print } from '../../shared/prints.ts';
import { useCanvas } from './useCanvas.ts';
import { Num } from './controls.tsx';

type Row = Print & { liq?: boolean };
const RH = 16;
export function Tape() {
  const rows = useRef<Row[]>([]), sym = settings.use((s) => s.symbol), min = settings.use((s) => s.tapeMin[s.symbol] ?? 0), mins = settings.use((s) => s.tapeMin), info = live.use((l) => l.info), auto = live.use((l) => l.bigAuto);
  const stale = live.use((l) => l.status.trades !== 'live');
  const [ref, redraw] = useCanvas((ctx, w, h) => {
    ctx.font = `11px ${FONT}`; ctx.textBaseline = 'middle';
    const list = rows.current; if (!list.length) { ctx.fillStyle = C.dim; ctx.fillText('Waiting for trades…', 10, 12); return; }
    for (let i = 0; i < Math.min(list.length, Math.ceil(h / RH)); i++) {
      const r = list[i], y = i * RH, cy = y + RH / 2 + 0.5, big = !!auto && r.usd >= auto, rgb = r.sell ? C.sellRgb : C.buyRgb;
      if (big || r.liq) { ctx.fillStyle = `rgba(${rgb},${r.liq ? 0.45 : 0.25})`; ctx.fillRect(0, y, w, RH - 1); }
      ctx.fillStyle = r.sell ? C.down : C.up; ctx.textAlign = 'left'; ctx.fillText(`${r.liq ? '✕' : r.sell ? '▼' : '▲'} ${price(r.p, info?.decimals ?? 2)}`, 8, cy);
      ctx.fillStyle = C.text; ctx.textAlign = 'right'; ctx.fillText(r.liq ? (r.sell ? 'long liq.' : 'short liq.') : compact(r.q), w * 0.6, cy); ctx.fillText(`$${compact(r.usd)}`, w * 0.79, cy);
      ctx.fillStyle = C.dim; ctx.fillText(new Date(r.t).toISOString().slice(11, 19), w - 6, cy);
    }
  });
  useEffect(() => onEngine((m) => {
    if (m.k === 'reset') rows.current = [];
    else if (m.k === 'tape') rows.current = [...m.list.reverse(), ...rows.current].slice(0, 150);
    else if (m.k === 'liq' && m.live) rows.current = [...m.list.map((l) => ({ ...l, liq: true })), ...rows.current].slice(0, 150);
    else return;
    redraw();
  }), []);
  useEffect(() => { rows.current = rows.current.filter((r) => r.liq || r.usd >= min); redraw(); }, [min]);
  return <section className={`panel tape ${stale ? 'dimmed' : ''}`}>
    <h2>Trades <Num label="From $" value={min} auto="0" set={(v) => settings.set({ tapeMin: { ...mins, [sym]: v } })} /></h2>
    <canvas ref={ref} aria-label="Trade tape" />
  </section>;
}
