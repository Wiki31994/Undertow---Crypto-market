import { useEffect, useMemo, useRef, useState } from 'react';
import { live, settings } from '../store.ts';
import { refreshQuotes } from '../client.ts';
import { TFS, type SymbolInfo, type Tf } from '../../shared/util.ts';
import { view } from './Chart.tsx';
import { LayersMenu } from './Layers.tsx';
import { AlertsMenu } from './Alerts.tsx';
import { RecordMenu } from './Record.tsx';
import { compact, pct, price } from '../format.ts';

export function searchSymbols(list: SymbolInfo[], q: string, vol: (s: string) => number): SymbolInfo[] {
  const t = q.trim().toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
  const rank = (s: SymbolInfo) => (!t ? 2 : s.base === t || s.symbol === t ? 0 : s.base.replace(/^1000+/, '') === t ? 1 : s.symbol.startsWith(t) || s.base.replace(/^1000+/, '').startsWith(t) ? 2 : s.symbol.includes(t) ? 3 : 9);
  return list.map((s) => ({ s, r: rank(s) })).filter((x) => x.r < 9).sort((a, b) => a.r - b.r || vol(b.s.symbol) - vol(a.s.symbol)).slice(0, 40).map((x) => x.s);
}

export function TopBar() {
  const { symbol, tf, favs, saver, theme } = settings.use((s) => s);
  return <header>
    <div className="brand"><svg viewBox="0 0 16 16" aria-hidden><path d="M1 5q3.5-4 7 0t7 0M1 11q3.5 4 7 0t7 0" /></svg>Undertow</div>
    <Search />
    <Headline symbol={symbol} />
    <div className="seg" role="group" aria-label="Candle length">{(Object.keys(TFS) as Tf[]).map((t) => <button key={t} aria-pressed={t === tf} onClick={() => settings.set({ tf: t })}>{t === '1d' ? '1D' : t}</button>)}</div>
    <div className="seg" role="group" aria-label="Zoom"><button title="Zoom out to normal candles" onClick={() => view?.zoom(false)}>Candles</button><button title="Zoom in to footprint numbers" onClick={() => view?.zoom(true)}>Footprint</button></div>
    <LayersMenu /><AlertsMenu /><RecordMenu />
    <button className="btn" aria-pressed={theme === 'light'} title="Switch between light and dark colours" onClick={() => settings.set({ theme: theme === 'light' ? 'dark' : 'light' })}>Light mode</button>
    <button className="btn" aria-pressed={saver} title="Slower updates, less history and less data use" onClick={() => settings.set({ saver: !saver })}>Data saver</button>
    <div className="favs">{favs.map((f) => <Fav key={f} s={f} on={f === symbol} />)}</div>
  </header>;
}

function Fav({ s, on }: { s: string; on: boolean }) {
  const q = live.use((l) => l.quotes[s]), info = live.use((l) => l.symbols.find((x) => x.symbol === s));
  return <button className="fav" aria-pressed={on} onClick={() => settings.set({ symbol: s })}>
    <b>{info?.base ?? s.replace('USDT', '')}</b>{q && info && <span>{price(q[0], info.decimals)} <em className={q[1] >= 0 ? 'up' : 'down'}>{pct(q[1])}</em></span>}
  </button>;
}

function Headline({ symbol }: { symbol: string }) {
  const p = live.use((l) => l.price), info = live.use((l) => l.info), q = live.use((l) => l.quotes[symbol]);
  useEffect(() => { document.title = p != null && info ? `${price(p, info.decimals)} ${info.base} · Undertow` : 'Undertow'; }, [p, info]);
  return <div className="headline"><strong>{p != null && info ? price(p, info.decimals) : '–'}</strong>{q && <em className={q[1] >= 0 ? 'up' : 'down'}>{pct(q[1])}</em>}<Funding /></div>;
}

function Search() {
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), [at, setAt] = useState(0);
  const symbols = live.use((l) => l.symbols), quotes = live.use((l) => l.quotes), symbol = settings.use((s) => s.symbol), favs = settings.use((s) => s.favs);
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => (open ? searchSymbols(symbols, q, (s) => quotes[s]?.[2] ?? 0) : []), [open, symbols, q, quotes]);
  useEffect(() => {
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === '/' && !(e.target as HTMLElement).matches('input,textarea,select')) { e.preventDefault(); input.current?.focus(); } };
    addEventListener('pointerdown', out); addEventListener('keydown', key);
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', key); };
  }, []);
  const pick = (s: string) => { settings.set({ symbol: s }); setOpen(false); setQ(''); input.current?.blur(); };
  const toggle = (s: string) => settings.set((x) => ({ favs: x.favs.includes(s) ? x.favs.filter((f) => f !== s) : [...x.favs, s].slice(-12) }));
  return <div className="search" ref={box}>
    <input ref={input} aria-label="Search coins" placeholder={symbol} value={open ? q : symbol} spellCheck={false}
      onFocus={() => { setOpen(true); setQ(''); setAt(0); void refreshQuotes(); }} onChange={(e) => { setQ(e.target.value); setAt(0); }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(hits.length - 1, a + 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); }
        else if (e.key === 'Enter' && hits[at]) pick(hits[at].symbol);
        else if (e.key === 'Escape') { setOpen(false); input.current?.blur(); }
      }} />
    {open && <div className="results">
      {hits.map((s, i) => { const x = quotes[s.symbol]; return <div key={s.symbol} className={i === at ? 'hit on' : 'hit'} onPointerEnter={() => setAt(i)}>
        <button className="star" aria-label={`Favourite ${s.symbol}`} aria-pressed={favs.includes(s.symbol)} onClick={() => toggle(s.symbol)}>{favs.includes(s.symbol) ? '★' : '☆'}</button>
        <button className="pick" onClick={() => pick(s.symbol)}><b>{s.symbol}</b><span>{x ? price(x[0], s.decimals) : ''}</span><em className={x && x[1] < 0 ? 'down' : 'up'}>{x ? pct(x[1]) : ''}</em><i>{x ? `$${compact(x[2])}` : ''}</i></button>
      </div>; })}
      {!hits.length && <p>{symbols.length ? 'No USDT perpetual matches that name.' : 'Loading coins…'}</p>}
    </div>}
  </div>;
}

function Funding() {
  const m = live.use((l) => l.mark), oi = live.use((l) => l.oi), info = live.use((l) => l.info);
  if (!m || !info) return null;
  const s = Math.max(0, Math.floor((m.next - Date.now()) / 1000)), hms = [s / 3600, (s / 60) % 60, s % 60].map((x) => String(Math.floor(x)).padStart(2, '0')).join(':');
  return <span className="fund"><span title="Funding rate for the current period, and time until it is paid"><i>Funding</i> <b className={m.rate >= 0 ? 'up' : 'down'}>{(m.rate * 100).toFixed(4)}%</b> {hms}</span>{oi != null && <span title={`Open interest: ${oi.toLocaleString('en-US')} ${info.base}`}><i>OI</i> <b>${compact(oi * m.mark)}</b></span>}</span>;
}
