import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Socket } from '../src/worker/socket.ts';
class Fake { static all: Fake[] = []; static OPEN = 1; readyState = 0; url: string; sent: any[] = []; onopen: any; onmessage: any; onclose: any;
  constructor(u: string) { this.url = u; Fake.all.push(this); }
  open() { this.readyState = 1; this.onopen?.(); } msg(s = 'x') { this.onmessage?.({ data: JSON.stringify({ stream: s, data: {} }) }); }
  send(x: string) { this.sent.push(JSON.parse(x)); } close() { this.readyState = 3; } }
beforeEach(() => { vi.useFakeTimers(); Fake.all = []; vi.stubGlobal('WebSocket', Fake); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('uses the routed URL, reconnects after a drop and says so', () => {
  const opened: boolean[] = [], s = new Socket('market', ['a@aggTrade'], 5000, () => {}, (re) => opened.push(re));
  expect(Fake.all[0].url).toBe('wss://fstream.binance.com/market/stream?streams=a@aggTrade');
  Fake.all[0].open(); Fake.all[0].msg(); expect(s.state).toBe('live');
  Fake.all[0].onclose(); expect(s.state).toBe('offline');
  vi.advanceTimersByTime(1000); Fake.all[1].open(); Fake.all[1].msg();
  expect(opened).toEqual([false, true]); expect(s.state).toBe('live'); s.close();
});
it('turns stale when messages stop, then reconnects by itself', () => {
  const s = new Socket('public', ['a'], 5000, () => {}, () => {});
  Fake.all[0].open(); Fake.all[0].msg();
  vi.advanceTimersByTime(7000); expect(s.state).toBe('stale');
  vi.advanceTimersByTime(12_000); expect(Fake.all.length).toBeGreaterThan(1); s.close();
});
it('ignores a closed connection and stops for good on close', () => {
  let n = 0; const s = new Socket('market', ['a'], 5000, () => n++, () => {}); const f = Fake.all[0]; f.open();
  s.setStreams(['b']); expect(f.sent.map((x) => x.method)).toEqual(['UNSUBSCRIBE', 'SUBSCRIBE']);
  s.close(); f.msg(); vi.advanceTimersByTime(60_000); expect(n).toBe(0); expect(Fake.all.length).toBe(1);
});
