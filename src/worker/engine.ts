import type { FromWorker, ToWorker } from '../protocol.ts';
import { getJson, syncOffset } from './api.ts';
import { Session } from './session.ts';

let session: Session | null = null;
const post = (m: FromWorker, transfer: Transferable[] = []) => (self as any).postMessage(m, transfer);

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.k === 'open') {
    // Dropping the session closes its streams and frees all of the old coin's data.
    session?.dispose();
    post({ k: 'reset' });
    session = new Session(m.info, m.opts, post);
  } else session?.handle(m);
};
self.addEventListener('online', () => session?.kick());
void syncOffset();
setInterval(syncOffset, 5 * 60_000);
export { getJson };
