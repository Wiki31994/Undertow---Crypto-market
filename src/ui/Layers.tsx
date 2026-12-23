import { live, settings } from '../store.ts';
import { compact } from '../format.ts';
import { fix } from '../../shared/util.ts';
import { Check, LayerToggle, Menu, Num, Pick, Slide } from './controls.tsx';

export function LayersMenu() { return <Menu label="Layers" wide><Body /></Menu>; }

function Body() {
  const s = settings.use((x) => x), info = live.use((l) => l.fpInfo), coin = live.use((l) => l.info), auto = live.use((l) => l.bigAuto);
  const steps = info ? [1, 2, 4, 5, 10, 20, 25, 50, 100, 200, 500].map((m) => fix(info.bin * m)) : [];
  const own = s.group[s.symbol] ?? 0;
  if (own && !steps.includes(own)) steps.push(own);
  return <>
    <section><h3>Chart</h3>
      <LayerToggle l="volume">Volume bars</LayerToggle><LayerToggle l="vwap">Session VWAP</LayerToggle><LayerToggle l="ema">EMA</LayerToggle>
      <EmaField />
      <LayerToggle l="cvd">CVD panel</LayerToggle><Check on={s.cvdDaily} set={(cvdDaily) => settings.set({ cvdDaily })}>Reset CVD each day</Check>
      <LayerToggle l="drawings">Drawings</LayerToggle>
    </section>
    <section><h3>Footprint</h3>
      <LayerToggle l="footprint">Footprint when zoomed in</LayerToggle><LayerToggle l="stats">Stats under candles</LayerToggle><LayerToggle l="imbalances">Imbalances</LayerToggle><LayerToggle l="poc">Candle POC</LayerToggle>
      <Pick label="Numbers" value={s.fpMode} set={(fpMode) => settings.set({ fpMode })} options={[['bidask', 'Bid × ask'], ['delta', 'Delta'], ['total', 'Total volume']] as const} />
      <Pick label="Row size" value={own} set={(g) => settings.set({ group: { ...s.group, [s.symbol]: g } })} options={[[0, `Auto${info && !own ? ` (${info.group})` : ''}`], ...steps.map((g) => [g, String(g)] as [number, string])]} />
      <Num label="Imbalance" value={s.ratio} min={101} max={5000} unit="%" set={(ratio) => settings.set({ ratio })} />
      <Num label="Min volume" value={s.minVol[s.symbol] ?? 0} auto={`Auto${info ? ` ${compact(info.minVol)}` : ''}`} unit={coin?.base} set={(v) => settings.set({ minVol: { ...s.minVol, [s.symbol]: v } })} />
      <Num label="Stacked at" value={s.stack} min={2} max={20} unit="rows" set={(n) => settings.set({ stack: Math.round(n) })} />
      <Pick label="Past trades" value={s.fpHours} set={(fpHours) => settings.set({ fpHours })} options={[1, 2, 4, 8, 12, 24, 48].map((h) => [h, `${h} hours`] as [number, string])} />
    </section>
    <section><h3>Volume profile</h3>
      <LayerToggle l="vpVisible">Visible range</LayerToggle><LayerToggle l="vpSession">Daily sessions (UTC)</LayerToggle><LayerToggle l="vpNaked">Extend untested POCs</LayerToggle><LayerToggle l="vpNodes">High and low volume nodes</LayerToggle>
      <Check on={s.vpSplit} set={(vpSplit) => settings.set({ vpSplit })}>Split buy and sell</Check>
      <Pick label="Sessions" value={s.vpDays} set={(vpDays) => settings.set({ vpDays })} options={[2, 3, 5, 7, 10].map((n) => [n, `${n} days`] as [number, string])} />
      <p className="hint">For a fixed range, pick the last tool on the left and drag across the candles.</p>
    </section>
    <section><h3>Order flow</h3>
      <LayerToggle l="tape">Trade tape</LayerToggle><LayerToggle l="bubbles">Large trade bubbles</LayerToggle><LayerToggle l="liqs">Liquidations</LayerToggle><LayerToggle l="oi">Open interest panel</LayerToggle>
      <Num label="Large trade" value={s.bigMin[s.symbol] ?? 0} auto={auto ? `Auto ${compact(auto)}` : 'Auto'} unit="USD" set={(v) => settings.set({ bigMin: { ...s.bigMin, [s.symbol]: v } })} />
      <p className="hint">On Auto, the chart shows the 50 largest trades in view. Enter an amount to see every trade above it.</p>
      <p className="hint">Binance sends at most one liquidation per second for each coin (the largest), so this is a sample and not every liquidation. ◆ orange = longs, ◆ teal = shorts.</p>
    </section>
    <section><h3>Order book</h3>
      <LayerToggle l="heatmap">Liquidity heatmap</LayerToggle><LayerToggle l="levels">Largest resting levels</LayerToggle><LayerToggle l="dom">Order book ladder</LayerToggle>
      <Slide label="Brightness" value={s.bright} min={0.3} max={4} step={0.1} set={(bright) => settings.set({ bright })} />
      <Num label="Min size" value={s.heatMin} auto="None" unit="USD" set={(heatMin) => settings.set({ heatMin })} />
      <Pick label="Levels per side" value={s.levelCount} set={(levelCount) => settings.set({ levelCount })} options={[1, 2, 3, 4, 5, 8].map((n) => [n, String(n)] as [number, string])} />
      <p className="hint">● filled and ○ pulled are estimates, made by comparing what vanished with trades at that price.</p>
    </section>
  </>;
}
function EmaField() {
  const ema = settings.use((s) => s.ema);
  return <label className="field"><span>EMA lengths</span><input key={ema.join()} defaultValue={ema.join(', ')} onBlur={(e) => {
    const v = e.target.value.split(/[ ,]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 2 && n <= 500).slice(0, 3);
    settings.set({ ema: v.length ? v : ema });
  }} /></label>;
}
