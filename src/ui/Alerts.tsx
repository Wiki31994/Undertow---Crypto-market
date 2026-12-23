import { useEffect, useState } from 'react';
import { alerts, beep } from '../alerts.ts';
import { coin, uid } from '../coin.ts';
import { live, settings } from '../store.ts';
import { compact, price } from '../format.ts';
import { Check, Menu, Num, Slide } from './controls.tsx';

export function AlertsMenu() { const n = coin.use((c) => c.alerts.filter((a) => a.on).length); return <Menu label={n ? `Alerts (${n})` : 'Alerts'}><Body /></Menu>; }
function Body() {
  const list = coin.use((c) => c.alerts), info = live.use((l) => l.info), s = settings.use((x) => x), log = alerts.use((a) => a.log), auto = live.use((l) => l.bigAuto);
  const [t, setT] = useState(() => { const p = live.get().price; return p && info ? p.toFixed(info.decimals) : ''; });
  const add = () => { const p = Number(t.replace(/,/g, '')); if (p > 0) coin.set((c) => ({ alerts: [...c.alerts, { id: uid(), price: p, on: true }] })); };
  return <>
    <h3>Price alerts on {info?.base}</h3>
    <form className="row" onSubmit={(e) => { e.preventDefault(); add(); }}><input aria-label="Alert price" inputMode="decimal" value={t} onChange={(e) => setT(e.target.value)} /><button className="btn">Add</button></form>
    {list.map((a) => <div className="row" key={a.id}><Check on={a.on} set={(on) => coin.set((c) => ({ alerts: c.alerts.map((x) => (x.id === a.id ? { ...x, on } : x)) }))}>{price(a.price, info?.decimals ?? 2)}{a.on ? '' : ' (off)'}</Check><button className="x" aria-label="Delete alert" onClick={() => coin.set((c) => ({ alerts: c.alerts.filter((x) => x.id !== a.id) }))}>×</button></div>)}
    <h3>Order flow alerts</h3>
    <Check on={s.alertLarge} set={(alertLarge) => settings.set({ alertLarge })}>Large trade</Check>
    <Num label="At least" value={s.alertLargeMin[s.symbol] ?? 0} auto={auto ? `Auto ${compact(auto * 4)}` : 'Auto'} unit="USD" set={(v) => settings.set({ alertLargeMin: { ...s.alertLargeMin, [s.symbol]: v } })} />
    <Check on={s.alertStacked} set={(alertStacked) => settings.set({ alertStacked })}>Stacked imbalance</Check>
    <h3>Sound</h3>
    <Check on={s.sound} set={(sound) => settings.set({ sound })}>Play a sound</Check>
    <Slide label="Volume" value={s.volume} min={0.02} max={0.6} step={0.02} set={(volume) => settings.set({ volume })} />
    <button className="btn" onClick={() => beep('price')}>Test sound</button>
    {log.length > 0 && <><h3>Recent</h3><ul className="log">{log.slice(0, 8).map((a) => <li key={a.id}><i>{new Date(a.at).toISOString().slice(11, 19)}</i> {a.text}</li>)}</ul></>}
    <p className="hint">Alerts work only while this page is open, and only for the coin on screen.</p>
  </>;
}
export function Toasts() {
  const log = alerts.use((a) => a.log), blocked = alerts.use((a) => a.blocked), [, tick] = useState(0);
  useEffect(() => { if (!log.length) return; const t = setTimeout(() => tick((n) => n + 1), 6100); return () => clearTimeout(t); }, [log]);
  const show = log.filter((a) => Date.now() - a.at < 6000).slice(0, 4);
  return <div className="toasts" aria-live="polite">{show.map((a) => <div key={a.id}>{a.text}</div>)}{blocked && show.length > 0 && <div>Click anywhere on the page to allow sound.</div>}</div>;
}
