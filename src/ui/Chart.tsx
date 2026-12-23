import { useEffect, useRef } from 'react';
import { ChartView } from '../chart/ChartView.ts';
import { onEngine } from '../client.ts';
import { live, settings } from '../store.ts';

export let view: ChartView | null = null;
export function Chart() {
  const el = useRef<HTMLDivElement>(null), legend = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const v = (view = new ChartView(el.current!, legend.current!, settings.get()));
    if (live.get().info) v.setInfo(live.get().info!);
    let info = live.get().info;
    const off = [onEngine((m) => v.onMsg(m)), settings.on((s) => v.apply(s)), live.on((l) => { if (l.info && l.info !== info) v.setInfo((info = l.info)); })];
    return () => { off.forEach((f) => f()); v.destroy(); view = null; };
  }, []);
  return <div className="chartwrap"><div ref={el} className="chart" /><div ref={legend} className="legend" /><StaleBanner /></div>;
}
function StaleBanner() {
  const st = live.use((s) => s.status);
  const bad = [st.trades === 'stale' || st.trades === 'offline' ? 'trades and price' : '', st.book === 'stale' || st.book === 'offline' ? 'order book' : ''].filter(Boolean);
  if (!bad.length) return null;
  return <div className="stale" role="alert">⚠ Data is not live: {bad.join(' and ')} stopped updating{st.age != null && st.age > 2000 ? ` ${Math.round(st.age / 1000)}s ago` : ''}. Reconnecting.</div>;
}
