import { live } from '../store.ts';
const LABEL = { live: 'live', connecting: 'connecting', stale: 'STALE', offline: 'offline' };
export function StatusBar() {
  const st = live.use((s) => s.status), err = live.use((s) => s.error);
  return <footer>
    <span className={`dot ${st.trades}`}>Trades {LABEL[st.trades]}</span>
    <span className={`dot ${st.book}`}>Order book {LABEL[st.book]}</span>
    <span title="Time between Binance sending a message and this page receiving it, corrected for your clock">Delay {st.delay == null ? '–' : `${Math.max(0, Math.round(st.delay))} ms`}</span>
    <History />
    {st.note && <span>{st.note}</span>}
    {err && <span className="err">{err}</span>}
    <span className="right">Binance USDⓈ-M public data · times in UTC</span>
  </footer>;
}
const hm = (t: number) => new Date(t).toISOString().slice(11, 16);
function History() {
  const p = live.use((s) => s.progress), v = live.use((s) => s.volCheck);
  if (!p) return null;
  const now = Date.now(), pct = p.from == null ? 0 : Math.min(100, Math.floor((100 * (now - p.from)) / Math.max(1, now - p.target)));
  return <>
    {p.done ? <span title={p.note}>Trades back to {p.from ? hm(p.from) : '–'}{p.note && ` · ${p.note}`}</span>
      : <span className="prog"><i style={{ width: `${pct}%` }} /><b>Loading past trades {pct}%{p.from ? ` (back to ${hm(p.from)})` : ''}{p.note && ` · ${p.note}`}</b></span>}
    {v && <span className={Math.abs(v.total) > 0.1 ? 'warn' : ''} title={`Trade volume compared with Binance's own candle volume over ${v.n} finished candles. Single candles can differ slightly because Binance groups trades over 100 ms, so a group on a candle boundary is counted one candle earlier; the next candle offsets it.`}>Volume vs Binance: total {Math.abs(v.total).toFixed(3)}% off, worst candle {v.worst.toFixed(2)}%</span>}
  </>;
}
