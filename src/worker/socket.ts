import type { ConnState } from '../protocol.ts';
const HOST = 'wss://fstream.binance.com';
const ROTATE = 23 * 3600_000; // Binance drops every connection after 24 hours

/** One self-healing combined-stream connection on a routed path (/public or /market). */
export class Socket {
  private ws: WebSocket | null = null;
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private watchdog: ReturnType<typeof setInterval>;
  private openedAt = 0;
  private closed = false;
  private id = 1;
  lastMsg = 0;
  state: ConnState = 'connecting';
  private route: 'public' | 'market';
  private streams: string[];
  private staleMs: number;
  private onMsg: (stream: string, data: any) => void;
  private onOpen: (reconnect: boolean) => void;

  constructor(route: 'public' | 'market', streams: string[], staleMs: number, onMsg: (stream: string, data: any) => void, onOpen: (reconnect: boolean) => void) {
    this.route = route; this.streams = streams; this.staleMs = staleMs; this.onMsg = onMsg; this.onOpen = onOpen;
    this.connect(false);
    this.watchdog = setInterval(() => this.check(), 1000);
  }

  private connect(re: boolean) {
    if (this.closed) return;
    this.state = 'connecting';
    const ws = new WebSocket(`${HOST}/${this.route}/stream?streams=${this.streams.join('/')}`);
    this.ws = ws;
    this.openedAt = Date.now();
    ws.onopen = () => { if (ws !== this.ws) return; this.openedAt = this.lastMsg = Date.now(); this.onOpen(re); };
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      const m = JSON.parse(e.data);
      if (!m.stream) return;
      this.lastMsg = Date.now(); this.state = 'live'; this.tries = 0;
      this.onMsg(m.stream, m.data);
    };
    ws.onclose = () => { if (ws === this.ws) this.retry(); };
  }

  private retry() {
    this.drop();
    if (this.closed) return;
    this.state = 'offline';
    const wait = Math.min(30_000, 500 * 2 ** this.tries++) * (0.75 + Math.random() * 0.5);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.connect(true), wait);
  }

  private check() {
    if (!this.ws) return;
    const quiet = Date.now() - Math.max(this.lastMsg, this.openedAt);
    if (this.state === 'live' && quiet > this.staleMs) this.state = 'stale';
    if (quiet > this.staleMs * 3 || Date.now() - this.openedAt > ROTATE) this.retry();
  }

  private drop() {
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; try { ws.close(); } catch { /* already closed */ } }
  }

  /** Force a reconnect, e.g. when the computer comes back online. */
  kick() { this.tries = 0; this.retry(); }

  setStreams(next: string[]) {
    const add = next.filter((s) => !this.streams.includes(s)), del = this.streams.filter((s) => !next.includes(s));
    this.streams = next;
    if (this.ws?.readyState === WebSocket.OPEN) {
      if (del.length) this.ws.send(JSON.stringify({ method: 'UNSUBSCRIBE', params: del, id: this.id++ }));
      if (add.length) this.ws.send(JSON.stringify({ method: 'SUBSCRIBE', params: add, id: this.id++ }));
    } else if (this.ws && (add.length || del.length)) { this.drop(); this.connect(true); }
  }

  close() { this.closed = true; clearInterval(this.watchdog); clearTimeout(this.timer); this.drop(); }
}
