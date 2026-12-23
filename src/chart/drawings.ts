import { coin, tools, uid, type Drawing, type Point } from '../coin.ts';
import { C, FONT } from '../theme.ts';
import { price } from '../format.ts';
import type { Geo } from './layer.ts';

interface Host { el: HTMLElement; geo: () => Geo; priceAt: (y: number) => number; size: () => { w: number; h: number }; snap: (p: number) => number; ready: () => boolean; redraw: () => void; dec: () => number }
type Grab = 'a' | 'b' | 'all';

/** Creating, selecting, moving and deleting drawings with the mouse. */
export class DrawTool {
  draft: Drawing | null = null;
  private h: Host; private off: (() => void)[] = [];
  private drag: { d: Drawing; grab: Grab; from: Point } | null = null;
  constructor(h: Host) {
    this.h = h;
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, k: K, f: (e: any) => void) => { t.addEventListener(k, f as any, true); this.off.push(() => t.removeEventListener(k, f as any, true)); };
    on(h.el, 'mousedown', (e) => this.down(e)); on(window, 'mousemove', (e) => this.move(e)); on(window, 'mouseup', () => this.up());
    on(h.el, 'dblclick', (e) => { const hit = this.hit(this.xy(e)); if (hit?.d.kind === 'text') { e.stopPropagation(); this.edit(hit.d); } });
    on(window, 'keydown', (e) => {
      if ((e.target as HTMLElement).matches?.('input,textarea,select')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && tools.get().selected) this.remove(tools.get().selected!);
      if (e.key === 'Escape') { this.draft = null; tools.set({ tool: null, selected: null }); }
    });
    this.off.push(tools.on((t) => { h.el.style.cursor = t.tool ? 'crosshair' : ''; h.redraw(); }), coin.on(() => h.redraw()));
  }
  remove(id: string) { coin.set((c) => ({ drawings: c.drawings.filter((d) => d.id !== id) })); tools.set({ selected: null }); }

  private xy(e: MouseEvent) { const r = this.h.el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private inside(p: { x: number; y: number }) { const s = this.h.size(); return p.x >= 0 && p.x < s.w && p.y >= 0 && p.y < s.h; }
  private point(p: { x: number; y: number }): Point { const g = this.h.geo(), x0 = g.x(0); return { t: Math.round(((p.x - x0) / g.bw) * g.step), p: this.h.snap(this.h.priceAt(p.y)) }; }

  private down(e: MouseEvent) {
    const q = this.xy(e);
    if (e.button !== 0 || !this.h.ready() || !this.inside(q)) return;
    const tool = tools.get().tool;
    if (tool) {
      e.stopPropagation(); e.preventDefault();
      const a = this.point(q);
      if (tool === 'h' || tool === 'text') {
        const d: Drawing = { id: uid(), kind: tool, a, ...(tool === 'text' ? { text: '' } : {}) };
        tools.set({ tool: null, selected: d.id });
        if (tool === 'text') this.edit(d); else coin.set((c) => ({ drawings: [...c.drawings, d] }));
      } else this.draft = { id: uid(), kind: tool, a, b: { ...a } };
      return;
    }
    const hit = this.hit(q);
    if (tools.get().selected !== (hit?.d.id ?? null)) tools.set({ selected: hit?.d.id ?? null });
    if (hit) { e.stopPropagation(); e.preventDefault(); this.drag = { ...hit, from: this.point(q) }; }
  }
  private move(e: MouseEvent) {
    if (!this.draft && !this.drag) { if (!tools.get().tool && this.h.ready() && !e.buttons) { const q = this.xy(e); this.h.el.style.cursor = this.inside(q) && this.hit(q) ? 'move' : ''; } return; }
    e.stopPropagation();
    const p = this.point(this.xy(e));
    if (this.draft) { this.draft.b = p; this.h.redraw(); return; }
    const { d, grab, from } = this.drag!, shift = (o: Point): Point => ({ t: o.t + p.t - from.t, p: this.h.snap(o.p + p.p - from.p) });
    const next: Drawing = grab === 'all' ? { ...d, a: shift(d.a), b: d.b && shift(d.b) } : { ...d, [grab]: p };
    this.moved = next; this.h.redraw();
  }
  moved: Drawing | null = null;
  private up() {
    if (this.draft) {
      const d = this.draft, g = this.h.geo(); this.draft = null;
      if (Math.abs(g.x(d.a.t) - g.x(d.b!.t)) > 4 || Math.abs(g.y(d.a.p) - g.y(d.b!.p)) > 4) { coin.set((c) => ({ drawings: [...c.drawings, this.tidy(d)] })); tools.set({ tool: null, selected: d.id }); }
      this.h.redraw();
    }
    if (this.drag) { const m = this.moved && this.tidy(this.moved); this.drag = null; this.moved = null; if (m) coin.set((c) => ({ drawings: c.drawings.map((x) => (x.id === m.id ? m : x)) })); }
  }
  /** A fixed range always covers whole candles, in time order. */
  private tidy(d: Drawing): Drawing {
    if (d.kind !== 'range') return d;
    const s = this.h.geo().step, t0 = Math.min(d.a.t, d.b!.t), t1 = Math.max(d.a.t, d.b!.t);
    return { ...d, a: { t: Math.floor(t0 / s) * s, p: d.a.p }, b: { t: Math.max(Math.ceil(t1 / s), Math.floor(t0 / s) + 1) * s, p: d.b!.p } };
  }
  private edit(d: Drawing) {
    const g = this.h.geo(), box = document.createElement('input');
    box.className = 'textedit'; box.value = d.text ?? ''; box.placeholder = 'Type a note'; box.maxLength = 200;
    box.style.left = `${g.x(d.a.t)}px`; box.style.top = `${g.y(d.a.p) - 12}px`;
    let done = false;
    const finish = (save: boolean) => { if (done) return; done = true; const text = box.value.trim(); box.remove(); if (save) coin.set((c) => { const rest = c.drawings.filter((x) => x.id !== d.id); return { drawings: text ? [...rest, { ...d, text }] : rest }; }); };
    box.onkeydown = (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); }; box.onblur = () => finish(true);
    this.h.el.parentElement!.append(box); setTimeout(() => box.focus());
  }

  private hit(q: { x: number; y: number }): { d: Drawing; grab: Grab } | null {
    const g = this.h.geo(), near = (x: number, y: number) => Math.hypot(q.x - x, q.y - y) < 7;
    for (const d of [...coin.get().drawings].reverse()) {
      const ax = g.x(d.a.t), ay = g.y(d.a.p);
      if (d.kind === 'h') { if (Math.abs(q.y - ay) < 5) return { d, grab: 'all' }; continue; }
      if (d.kind === 'text') { if (q.x > ax - 4 && q.x < ax + 10 + (d.text?.length ?? 0) * 6.5 && Math.abs(q.y - ay) < 10) return { d, grab: 'all' }; continue; }
      const bx = g.x(d.b!.t), by = g.y(d.b!.p);
      if (near(ax, ay)) return { d, grab: 'a' }; if (near(bx, by)) return { d, grab: 'b' };
      if (d.kind === 'trend') { const l = (bx - ax) ** 2 + (by - ay) ** 2, k = l ? Math.max(0, Math.min(1, ((q.x - ax) * (bx - ax) + (q.y - ay) * (by - ay)) / l)) : 0; if (near(ax + k * (bx - ax), ay + k * (by - ay))) return { d, grab: 'all' }; continue; }
      const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = d.kind === 'range' ? 0 : Math.min(ay, by), y1 = d.kind === 'range' ? 1e9 : Math.max(ay, by);
      const inX = q.x > x0 - 5 && q.x < x1 + 5, inY = q.y > y0 - 5 && q.y < y1 + 5;
      if (inX && inY && (Math.abs(q.x - x0) < 5 || Math.abs(q.x - x1) < 5 || Math.abs(q.y - y0) < 5 || Math.abs(q.y - y1) < 5)) {
        if (d.kind === 'range') { const left = Math.abs(q.x - x0) < Math.abs(q.x - x1); return { d, grab: left === ax <= bx ? 'a' : 'b' }; }
        return { d, grab: 'all' };
      }
    }
    return null;
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const g = this.h.geo(), sel = tools.get().selected;
    const list = coin.get().drawings.map((d) => (this.moved?.id === d.id ? this.moved : d)); if (this.draft) list.push(this.draft);
    for (const d of list) {
      const ax = g.x(d.a.t), ay = g.y(d.a.p), on = d.id === sel || d === this.draft;
      ctx.strokeStyle = on ? C.picked : C.accent; ctx.lineWidth = on ? 1.6 : 1; ctx.fillStyle = C.accent; ctx.font = `12px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      if (d.kind === 'h') { ctx.beginPath(); ctx.moveTo(0, ay); ctx.lineTo(w, ay); ctx.stroke(); ctx.fillText(price(d.a.p, this.h.dec()), 6, ay - 9); continue; }
      if (d.kind === 'text') { ctx.fillStyle = on ? C.picked : C.text; ctx.fillText(d.text ?? '', ax + 4, ay); if (on) ctx.fillRect(ax - 1, ay - 7, 2, 14); continue; }
      const bx = g.x(d.b!.t), by = g.y(d.b!.p);
      if (d.kind === 'trend') { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); }
      if (d.kind === 'rect') { ctx.fillStyle = `rgba(${C.accentRgb},.12)`; ctx.fillRect(ax, ay, bx - ax, by - ay); ctx.strokeRect(ax, ay, bx - ax, by - ay); }
      if (d.kind === 'range') { ctx.fillStyle = `rgba(${C.accentRgb},${d === this.draft ? 0.12 : 0.04})`; ctx.fillRect(ax, 0, bx - ax, h); ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(ax, 0); ctx.lineTo(ax, h); ctx.moveTo(bx, 0); ctx.lineTo(bx, h); ctx.stroke(); ctx.setLineDash([]); continue; }
      if (on) for (const [x, y] of [[ax, ay], [bx, by]]) { ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fillStyle = C.bg; ctx.fill(); ctx.stroke(); }
    }
  }
  destroy() { this.off.forEach((f) => f()); }
}
