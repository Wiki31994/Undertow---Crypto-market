/** Compares volume added up from trades with Binance's own candle volume.
 *  Usage (with the app running): npm run check:volume -- BTCUSDT SOLUSDT */
const API = 'http://localhost:3000/api', MIN = 60_000;
const coins = process.argv.slice(2).length ? process.argv.slice(2) : ['BTCUSDT', 'SOLUSDT', '1000PEPEUSDT'];
const PAGES = 40;
async function check(sym: string) {
  const bin = async (p: string) => { const r = await fetch(`${API}/trades/${p}symbol=${sym}`); if (!r.ok) throw new Error(await r.text()); return new Float64Array(await r.arrayBuffer()); };
  const last = await bin('latest?'), top = Math.floor(last[0] / 1000);
  const pages = await Promise.all(Array.from({ length: PAGES }, (_, i) => bin(`block?i=${top - 1 - i}&`)));
  const rows = pages.reverse().flatMap((a) => Array.from({ length: a.length / 4 }, (_, i) => a.subarray(i * 4, i * 4 + 4)));
  let gaps = 0;
  for (let i = 1; i < rows.length; i++) if (rows[i][0] !== rows[i - 1][0] + 1) gaps++;
  const from = Math.floor(rows[0][1] / MIN) * MIN + MIN, to = Math.floor(rows.at(-1)![1] / MIN) * MIN;
  const vol = new Map<number, [number, number]>();
  for (const r of rows) { const m = Math.floor(r[1] / MIN) * MIN, v = vol.get(m) ?? [0, 0]; v[0] += Math.abs(r[3]); if (r[3] > 0) v[1] += r[3]; vol.set(m, v); }
  const k: number[][] = await (await fetch(`${API}/klines?symbol=${sym}&interval=1m&startTime=${from}&endTime=${to - 1}&limit=1500`)).json();
  let a = 0, b = 0, da = 0, db = 0, bad = 0, worst = 0, carry = 0, maxCarry = 0; const notes: string[] = [];
  for (const c of k) {
    const [v, buy] = vol.get(c[0]) ?? [0, 0], d = v - c[5];
    a += v; b += c[5]; da += 2 * buy - v; db += 2 * c[8] - c[5]; carry += d; maxCarry = Math.max(maxCarry, Math.abs(carry));
    if (Math.abs(d) > 1e-6 * c[5] + 1e-9) { bad++; worst = Math.max(worst, Math.abs(d) / c[5]); if (notes.length < 6) notes.push(`${new Date(c[0]).toISOString().slice(11, 16)} trades ${v.toFixed(3)} candle ${c[5].toFixed(3)} diff ${d.toFixed(3)}`); }
  }
  console.log(`\n${sym}: ${k.length} one-minute candles, ${rows.length} trades, ${gaps} gaps in trade ids
  total volume: trades ${a.toFixed(3)}  candles ${b.toFixed(3)}  difference ${((a / b - 1) * 100).toFixed(5)}%
  total delta:  trades ${da.toFixed(3)}  candles ${db.toFixed(3)}
  candles that differ: ${bad} (worst ${(worst * 100).toFixed(3)}%), largest running imbalance ${maxCarry.toFixed(3)}${notes.map((n) => '\n    ' + n).join('')}`);
}
for (const r of await Promise.allSettled(coins.map(check))) if (r.status === 'rejected') { console.error(r.reason); process.exitCode = 1; }
export {};
