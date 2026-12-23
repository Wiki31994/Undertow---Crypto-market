import { useEffect, useRef } from 'react';
import { settings } from '../store.ts';
/** Canvas that redraws at most once per screen refresh, only when asked to. */
export function useCanvas(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const ref = useRef<HTMLCanvasElement>(null), fn = useRef(draw), raf = useRef(0);
  fn.current = draw;
  const redraw = useRef(() => {
    raf.current ||= requestAnimationFrame(() => {
      raf.current = 0;
      const c = ref.current; if (!c) return;
      const w = c.clientWidth, h = c.clientHeight, r = devicePixelRatio;
      if (!w || !h) return;
      if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
      const ctx = c.getContext('2d')!; ctx.setTransform(r, 0, 0, r, 0, 0); ctx.clearRect(0, 0, w, h); fn.current(ctx, w, h);
    });
  }).current;
  useEffect(() => { const o = new ResizeObserver(redraw); o.observe(ref.current!); return () => { o.disconnect(); cancelAnimationFrame(raf.current); raf.current = 0; }; }, []);
  useEffect(() => settings.on(redraw), []); // colours may have changed
  return [ref, redraw] as const;
}
