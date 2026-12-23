import { describe, expect, it } from 'vitest';
import { OrderBook, type DepthEvent } from '../shared/orderbook.ts';
import { LevelTracker } from '../shared/levels.ts';
import { decodeCols, encodeCol, HeatBuilder, HeatStore, renderHeat } from '../shared/heat.ts';
const ev = (U: number, u: number, pu: number, b: any[] = [], a: any[] = []): DepthEvent => ({ U, u, pu, b, a });
const snap = { lastUpdateId: 100, bids: [['10', '1'], ['9', '2']] as any, asks: [['11', '1'], ['12', '2']] as any };

describe('order book sync', () => {
  it('buffers, drops old events, joins on the one spanning the snapshot, then follows pu', () => {
    const b = new OrderBook(1);
    b.event(ev(80, 90, 79, [['10', '99']])); b.event(ev(95, 105, 90, [['10', '5']])); b.event(ev(106, 110, 105, [], [['11', '0']]));
    expect(b.snapshot(snap)).toBe(true);
    expect(b.state).toBe('synced'); expect(b.bids.get(10)).toBe(5); expect(b.bestAsk).toBe(12);
    expect(b.event(ev(111, 115, 110, [['9', '0'], ['7', '0']]))).toBe(true); // removing an unknown price is normal
    expect(b.bids.has(9)).toBe(false);
  });
  it('asks for a new snapshot when an update is missed', () => {
    const b = new OrderBook(1); b.snapshot(snap); b.event(ev(95, 105, 90));
    expect(b.event(ev(120, 125, 119))).toBe(false); expect(b.state).toBe('waiting'); expect(b.bids.size).toBe(0);
    expect(b.snapshot({ ...snap, lastUpdateId: 122 })).toBe(true); expect(b.state).toBe('synced');
  });
  it('rejects a snapshot older than the first buffered event', () => { const b = new OrderBook(1); b.event(ev(150, 160, 149)); expect(b.snapshot(snap)).toBe(false); expect(b.state).toBe('waiting'); });
  it('accepts an event where u equals lastUpdateId and one that arrives after the snapshot', () => {
    const b = new OrderBook(1); expect(b.snapshot(snap)).toBe(true); expect(b.state).toBe('joining');
    expect(b.event(ev(90, 100, 89))).toBe(true); expect(b.event(ev(101, 102, 100))).toBe(true);
  });
  it('treats a crossed book as broken', () => { const b = new OrderBook(1); b.snapshot(snap); expect(b.event(ev(95, 105, 90, [['11', '3']]))).toBe(false); });
  it('finds the next best price across a wide hole', () => {
    const b = new OrderBook(1); b.snapshot({ lastUpdateId: 1, bids: [['9000', '1'], ['10', '1']], asks: [['9001', '1'], ['20000', '1']] });
    b.event(ev(1, 2, 0, [['9000', '0']], [['9001', '0']])); expect([b.bestBid, b.bestAsk]).toEqual([10, 20000]);
  });
});

describe('levels', () => {
  const S = (wall: number) => { const bid = new Float32Array(41).fill(1), ask = new Float32Array(41); bid[10] = wall; return { lo: 980, bid, ask, mid: 1000 }; };
  const run = (traded: number) => {
    const l = new LevelTracker(); for (let t = 0; t <= 5000; t += 500) l.update(t, S(50), 3, 0);
    expect(l.active.filter((x) => x.shown).map((x) => x.bin)).toEqual([990]);
    if (traded) l.trade(990, true, traded);
    for (let t = 5500; t <= 8000; t += 500) l.update(t, S(1), 3, 0);
    return l.ended.map((x) => x.state);
  };
  it('calls a level filled when trades explain it and pulled when they do not', () => { expect(run(45)).toEqual(['filled']); expect(run(0)).toEqual(['pulled']); expect(run(10)).toEqual(['pulled']); });
  it('ignores trades from the wrong side and makes no claim after losing the book', () => {
    const l = new LevelTracker(); for (let t = 0; t <= 5000; t += 500) l.update(t, S(50), 3, 0);
    l.trade(990, false, 99); expect(l.active[0].traded).toBe(0); l.drop(); for (let t = 5500; t < 9000; t += 500) l.update(t, S(1), 3, 0); expect(l.ended).toEqual([]);
  });
});

describe('heatmap', () => {
  const col = (t: number, q: number[], lo = 10) => ({ t, dur: 5000, bin: 1, lo, q: Float32Array.from(q) });
  it('averages readings inside a column', () => {
    const h = new HeatBuilder(1), s = (x: number) => ({ lo: 10, bid: Float32Array.of(x), ask: Float32Array.of(0), mid: 10 });
    h.add(5000, s(2)); h.add(6000, s(4)); expect(h.add(10_000, s(9))!.q[0]).toBe(3);
  });
  it('leaves time without data fully transparent', () => {
    const px = renderHeat([col(0, [5, 1]), col(15_000, [5, 1])], { t0: 0, t1: 20_000, p0: 10, p1: 12, w: 4, h: 2 }, 0, 1);
    const alpha = (x: number, y: number) => px[(y * 4 + x) * 4 + 3];
    expect(alpha(0, 1)).toBeGreaterThan(alpha(0, 0)); expect(alpha(0, 0)).toBeGreaterThan(0); expect([alpha(1, 1), alpha(2, 1)]).toEqual([0, 0]); expect(alpha(3, 1)).toBeGreaterThan(0);
  });
  it('draws more orders lighter on dark, darker on light, and leaves gaps blank in both', () => {
    const paint = (paper: boolean) => renderHeat([col(0, [5, 1])], { t0: 0, t1: 20_000, p0: 10, p1: 12, w: 4, h: 2 }, 0, 1, paper);
    const dark = paint(false), light = paint(true), at = (x: number, y: number) => (y * 4 + x) * 4;
    expect(dark[at(0, 1)]).toBeGreaterThan(dark[at(0, 0)]); expect(light[at(0, 1)]).toBeLessThan(light[at(0, 0)]);
    expect([dark[at(3, 1) + 3], light[at(3, 1) + 3]]).toEqual([0, 0]);
  });
  it('survives a save and load, even with a cut-off last record', () => {
    const a = encodeCol(col(5, [1, 2, 3])), b = encodeCol(col(10_005, [4]));
    expect(decodeCols(Buffer.concat([a, b]))).toEqual([col(5, [1, 2, 3]), col(10_005, [4])]);
    expect(decodeCols(Buffer.concat([a, b.subarray(0, 34)])).length).toBe(1);
  });
  it('fills only the holes with recorded data', () => {
    const s = new HeatStore(); s.cols = [col(10_000, [7])]; s.fill([col(5000, [1]), col(10_000, [1])]); expect(s.cols.map((c) => c.q[0])).toEqual([1, 7]);
  });
});
