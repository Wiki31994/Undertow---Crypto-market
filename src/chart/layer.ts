import type { ISeriesPrimitive, SeriesAttachedParameter, Time } from 'lightweight-charts';
export type Z = 'bottom' | 'normal' | 'top';
export type DrawFn = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/** A canvas drawing plugged into Lightweight Charts; works on a series or on a whole pane. */
export class Layer implements ISeriesPrimitive<Time> {
  private request: (() => void) | null = null;
  private views: any[];
  constructor(z: Z, draw: DrawFn) {
    const renderer = { draw: (target: any) => target.useMediaCoordinateSpace((s: any) => { s.context.save(); draw(s.context, s.mediaSize.width, s.mediaSize.height); s.context.restore(); }) };
    this.views = [{ zOrder: () => z, renderer: () => renderer }];
  }
  attached(p: SeriesAttachedParameter<Time>) { this.request = p.requestUpdate; }
  detached() { this.request = null; }
  paneViews() { return this.views; }
  update() { this.request?.(); }
}

/** Linear screen mapping for one frame. x = left edge of the candle that contains the time. */
export interface Geo { x: (t: number) => number; y: (p: number) => number; bw: number; i0: number; i1: number; step: number; ph: number }
