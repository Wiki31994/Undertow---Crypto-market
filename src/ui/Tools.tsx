import { coin, tools, type Kind } from '../coin.ts';
const LIST: [Kind, string, string][] = [
  ['h', 'Horizontal line', 'M1 8h14'], ['trend', 'Trend line', 'M2 13 14 3'], ['rect', 'Rectangle', 'M2 4h12v8H2z'], ['text', 'Text', 'M3 4V3h10v1M8 3v10M6 13h4'], ['range', 'Volume profile over a range: drag across the candles', 'M2 2v12M14 2v12M4 5h4M4 8h7M4 11h3'],
];
export function Tools() {
  const { tool, selected } = tools.use((t) => t), n = coin.use((c) => c.drawings.length);
  return <nav aria-label="Drawing tools">
    {LIST.map(([k, label, d]) => <button key={k} title={label} aria-label={label} aria-pressed={tool === k} onClick={() => tools.set({ tool: tool === k ? null : k, selected: null })}><svg viewBox="0 0 16 16"><path d={d} /></svg></button>)}
    <hr />
    <button title="Delete the selected drawing (Delete key)" aria-label="Delete selected drawing" disabled={!selected} onClick={() => { coin.set((c) => ({ drawings: c.drawings.filter((x) => x.id !== selected) })); tools.set({ selected: null }); }}><svg viewBox="0 0 16 16"><path d="M3 4h10M6 4V2h4v2M4.5 4l.6 10h5.8l.6-10" /></svg></button>
    <button title="Delete all drawings on this coin" aria-label="Delete all drawings" disabled={!n} onClick={() => { if (confirm(`Delete all ${n} drawings on this coin?`)) coin.set({ drawings: [] }); }}><svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>
  </nav>;
}
