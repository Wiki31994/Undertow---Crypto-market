import { settings } from '../store.ts';
import { changeRecord, record } from '../record.ts';
import { Menu, Num } from './controls.tsx';
export function RecordMenu() {
  const i = record.use((r) => r.info), sym = settings.use((s) => s.symbol), on = !!i?.coins.includes(sym);
  return <Menu label={<><span className={on ? 'rec on' : 'rec'} />{on ? 'Recording' : 'Record'}</>}>
    {!i ? <p className="hint">Local server not reached.</p> : <>
      <h3>Record the order book</h3>
      <button className="btn" onClick={() => changeRecord({ coin: sym, on: !on })}>{on ? `Stop recording ${sym}` : `Record ${sym}`}</button>
      {i.coins.map((c) => <div className="row" key={c}><span>{c} <i className="dim">{i.state[c] ?? 'starting'}</i></span><button className="x" aria-label={`Stop recording ${c}`} onClick={() => changeRecord({ coin: c, on: false })}>×</button></div>)}
      <h3>Storage: {(i.bytes / 1e6).toFixed(0)} MB used</h3>
      <Num label="Size limit" value={i.maxGB} min={0.1} max={100} unit="GB" set={(maxGB) => maxGB !== i.maxGB && changeRecord({ maxGB })} />
      <Num label="Keep for" value={i.days} min={1} max={90} unit="days" set={(days) => days !== i.days && changeRecord({ days })} />
      <p className="hint">Up to {i.maxCoins} coins. Recording continues with the page closed, for as long as the Undertow window stays open. The oldest data is deleted first.</p>
    </>}
  </Menu>;
}
