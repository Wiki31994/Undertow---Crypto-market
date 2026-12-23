let offset = 0;
export const now = () => Date.now() + offset;
export async function syncOffset() { try { offset = (await getJson<{ offset: number }>('/api/time')).offset; } catch { /* keep last */ } }
export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `Local server error ${r.status}`);
  return r.json();
}
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
