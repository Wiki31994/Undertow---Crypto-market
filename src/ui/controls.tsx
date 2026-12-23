import { useEffect, useRef, useState, type ReactNode } from 'react';
import { setLayer, settings, type Layer } from '../store.ts';

export function LayerToggle({ l, children }: { l: Layer; children: ReactNode }) {
  const on = settings.use((s) => s.layers[l]);
  return <label className="toggle"><input type="checkbox" checked={on} onChange={(e) => setLayer(l, e.target.checked)} />{children}</label>;
}
export function Check({ on, set, children }: { on: boolean; set: (b: boolean) => void; children: ReactNode }) {
  return <label className="toggle"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />{children}</label>;
}
/** Number box that applies on Enter or when you leave it. Empty means automatic when `auto` is given. */
export function Num({ label, value, set, min = 0, max = 1e12, auto, unit }: { label: string; value: number; set: (n: number) => void; min?: number; max?: number; auto?: string; unit?: string }) {
  const show = auto && !value ? '' : String(value);
  const [t, setT] = useState(show);
  useEffect(() => setT(show), [show]);
  const done = () => { const n = t.trim() === '' && auto ? 0 : Number(t); if (Number.isFinite(n) && (n === 0 && auto ? true : n >= min && n <= max)) set(n); else setT(show); };
  return <label className="field"><span>{label}</span><input inputMode="decimal" value={t} placeholder={auto} onChange={(e) => setT(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && done()} />{unit && <i>{unit}</i>}</label>;
}
export function Pick<T extends string | number>({ label, value, options, set }: { label: string; value: T; options: readonly (readonly [T, string])[]; set: (v: T) => void }) {
  return <label className="field"><span>{label}</span><select value={String(value)} onChange={(e) => set(options.find((o) => String(o[0]) === e.target.value)![0])}>{options.map(([v, t]) => <option key={v} value={String(v)}>{t}</option>)}</select></label>;
}
export function Slide({ label, value, min, max, step, set }: { label: string; value: number; min: number; max: number; step: number; set: (n: number) => void }) {
  return <label className="field"><span>{label}</span><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(+e.target.value)} /></label>;
}
export function Menu({ label, children, wide }: { label: ReactNode; children: ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('pointerdown', out); addEventListener('keydown', esc);
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc); };
  }, [open]);
  return <div className="menu" ref={box}><button className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>{label}</button>{open && <div className={wide ? 'pop wide' : 'pop'}>{children}</div>}</div>;
}
