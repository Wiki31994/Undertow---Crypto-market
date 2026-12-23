import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { binance, type Prio } from './binance.ts';

/** Past trades in fixed blocks of 1000 consecutive ids. A finished block never changes, so it is kept
 *  on disk and costs Binance request weight only once. Rows: id, time, price, quantity (negative = seller aggressor). */
export const DATA = join(import.meta.dirname, '..', 'data');
const DIR = join(DATA, 'trades');
const MAX_BYTES = 1.5e9, MAX_AGE = 3 * 86_400_000;
const inflight = new Map<string, Promise<Buffer>>();

function pack(rows: any[]): Buffer {
  const a = new Float64Array(rows.length * 4);
  rows.forEach((r, i) => { a[i * 4] = r.a; a[i * 4 + 1] = r.T; a[i * 4 + 2] = +r.p; a[i * 4 + 3] = r.m ? -r.q : +r.q; });
  return Buffer.from(a.buffer);
}
const get = (symbol: string, extra: string, prio: Prio) => binance<any[]>(`/fapi/v1/aggTrades?symbol=${symbol}${extra}`, 20, prio);

export const latest = async (symbol: string) => pack(await get(symbol, '&limit=1000', 'high'));
export const fromId = async (symbol: string, id: number, limit: number) => pack(await get(symbol, `&fromId=${id}&limit=${limit}`, 'high'));

export function block(symbol: string, i: number): Promise<Buffer> {
  const key = `${symbol}/${i}`, dir = join(DIR, symbol, String(Math.floor(i / 1000))), file = join(dir, `${i}.gz`);
  let p = inflight.get(key);
  if (!p) {
    p = (async () => {
      try { return gunzipSync(await readFile(file)); } catch { /* not cached yet, or damaged */ }
      const rows = await get(symbol, `&fromId=${i * 1000}&limit=1000`, 'low');
      const buf = pack(rows);
      if (rows.length === 1000 && rows[0].a === i * 1000 && rows[999].a === i * 1000 + 999) {
        await mkdir(dir, { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        await writeFile(tmp, gzipSync(buf, { level: 1 })); await rename(tmp, file);
      }
      return buf;
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

/** Oldest first: delete files past maxAge, then more until the folder is under maxBytes. */
export async function prune(dir: string, maxBytes: number, maxAge: number): Promise<number> {
  const files: { f: string; size: number; at: number }[] = [];
  const names = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const d of names) if (d.isFile()) { const f = join(d.parentPath, d.name), s = await stat(f).catch(() => null); if (s) files.push({ f, size: s.size, at: s.mtimeMs }); }
  files.sort((a, b) => a.at - b.at);
  let total = files.reduce((n, x) => n + x.size, 0);
  for (const x of files) {
    if (total <= maxBytes && Date.now() - x.at < maxAge) break;
    await rm(x.f, { force: true }); total -= x.size;
  }
  return total;
}
export function startTradePruning() {
  const go = () => void prune(DIR, MAX_BYTES, MAX_AGE).catch((e) => console.warn('Cache clean-up failed:', e.message));
  go(); setInterval(go, 30 * 60_000);
}
