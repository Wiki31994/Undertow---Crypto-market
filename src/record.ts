import { createStore } from './store.ts';
import { send, showError } from './client.ts';
export interface RecInfo { coins: string[]; maxGB: number; days: number; bytes: number; maxCoins: number; state: Record<string, string> }
export const record = createStore({ info: null as RecInfo | null });
async function call(body?: object) {
  const r = await fetch('/api/record', body ? { method: 'PUT', headers: { 'x-undertow': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const j = await r.json(); if (!r.ok) throw new Error(j.error);
  record.set({ info: j });
}
export const refreshRecord = () => call().catch(() => {});
export const changeRecord = (b: object) => call(b).then(() => send({ k: 'recorded' })).catch((e) => showError(e.message));
void refreshRecord(); setInterval(refreshRecord, 15_000);
