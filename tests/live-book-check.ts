/** Follows the live book for ~20s per coin (all at once), then compares it with fresh Binance snapshots.
 *  Usage: node tests/live-book-check.ts BTCUSDT SOLUSDT */
import { OrderBook, type Snapshot } from '../shared/orderbook.ts';
const coins = process.argv.slice(2).length ? process.argv.slice(2) : ['BTCUSDT', 'SOLUSDT', '1000PEPEUSDT'];
const info: any[] = await (await fetch('http://localhost:3000/api/symbols')).json();
const snap = async (s: string): Promise<Snapshot> => (await fetch(`http://localhost:3000/api/depth?symbol=${s}`)).json();
async function check(s: string) {
  const tick = info.find((x) => x.symbol === s).tick, book = new OrderBook(tick);
  let events = 0, loading = false; const out: string[] = [];
  // Copies of the book after each recent update, so a snapshot can be compared with the exact moment it describes.
  const past: { U: number; u: number; bids: Map<number, number>; asks: Map<number, number> }[] = [];
  const ws = new WebSocket(`wss://fstream.binance.com/public/stream?streams=${s.toLowerCase()}@depth@100ms`);
  const sync = async () => { if (loading) return; loading = true; while (!book.snapshot(await snap(s))) await new Promise((r) => setTimeout(r, 500)); loading = false; };
  ws.onmessage = (e) => {
    const d = JSON.parse(e.data).data; events++;
    if (!book.event(d) || book.state === 'waiting') return void sync();
    past.push({ U: d.U, u: d.u, bids: new Map(book.bids), asks: new Map(book.asks) }); if (past.length > 40) past.shift();
  };
  await new Promise((r) => setTimeout(r, 6000));
  for (let i = 0; i < 4; i++) {
    const x = await snap(s); await new Promise((r) => setTimeout(r, 500));
    const k = past.findIndex((h) => h.u >= x.lastUpdateId);
    if (k < 1 || past[k].U > x.lastUpdateId + 1) out.push('no matching moment');
    else {
      // The snapshot falls inside one update, so a level is right if it matches just before or just after it.
      const test = (side: [string, string][], m: 'bids' | 'asks') => side.slice(0, 300).map(([p, q]) => [k - 1, k].some((j) => past[j][m].get(Math.round(+p / tick)) === +q));
      const r = [...test(x.bids, 'bids'), ...test(x.asks, 'asks')]; out.push(`${r.filter(Boolean).length}/${r.length}`);
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  ws.close();
  console.log(`${s}: ${events} updates, ${book.resyncs} missed, levels matching fresh snapshots: ${out.join(', ')}; book holds ${book.bids.size + book.asks.size} levels`);
}
await Promise.all(coins.map(check));
export {};
