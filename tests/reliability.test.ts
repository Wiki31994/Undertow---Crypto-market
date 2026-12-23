import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradeFeed } from '../src/worker/trades.ts';
import { prune } from '../server/trades.ts';
afterEach(() => vi.unstubAllGlobals());

it('fills the trades missed during a disconnect, in order and without double counting', async () => {
  const T0 = Date.now() - 3600_000, all = Array.from({ length: 6000 }, (_, i) => ({ a: i + 1, T: T0 + i * 500, p: 100 + (i % 7), q: 1 + (i % 3), m: i % 2 === 0 }));
  const pack = (r: typeof all) => new Response(Float64Array.from(r.flatMap((x) => [x.a, x.T, x.p, x.m ? -x.q : x.q])).buffer);
  let calls = 0;
  vi.stubGlobal('fetch', async (u: string) => {
    const q = new URL(u, 'http://x').searchParams;
    if (u.includes('latest')) return pack(all.slice(3000, 4000));
    if (u.includes('block')) { const i = +q.get('i')!; return pack(all.filter((x) => x.a >= i * 1000 && x.a < i * 1000 + 1000)); }
    calls++; const id = +q.get('id')!; return pack(all.filter((x) => x.a >= id).slice(0, +q.get('limit')!));
  });
  const live: number[] = [], f = new TradeFeed('X', 1, 48, { live: (t) => live.push(t.a), past: () => {}, reset: () => {} });
  await vi.waitFor(() => expect(f.progress.done).toBe(true));
  const s = (x: (typeof all)[0]) => ({ ...x, p: String(x.p), q: String(x.q) });
  f.push(s(all[4000])); f.push(s(all[3990])); // the next one, and an old repeat
  f.push(s(all[5500])); f.push(s(all[5501])); // then 1499 missing
  await vi.waitFor(() => expect(f.store!.lastId).toBe(5502));
  expect(calls).toBe(2); expect(live).toEqual(Array.from({ length: 1502 }, (_, i) => 4001 + i));
  let vol = 0; for (const b of f.store!.minutes.values()) for (let i = 0; i < b.len; i++) vol += b.buy[i] + b.sell[i];
  expect(vol).toBe(all.slice(0, 5502).reduce((n, x) => n + x.q, 0)); f.dispose();
});

it('deletes the oldest recordings first, by size and by age', async () => {
  const d = await mkdtemp(join(tmpdir(), 'undertow-'));
  try {
    for (const [i, n] of ['a', 'b', 'c', 'd'].entries()) { await writeFile(join(d, n), Buffer.alloc(100)); const t = Date.now() / 1000 - (4 - i) * 3600; await utimes(join(d, n), t, t); }
    expect(await prune(d, 250, 1e12)).toBe(200); expect(await readdir(d)).toEqual(['c', 'd']);
    await prune(d, 1e9, 1.5 * 3600_000); expect(await readdir(d)).toEqual(['d']);
  } finally { await rm(d, { recursive: true }); }
});
