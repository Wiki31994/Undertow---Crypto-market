import { createStore, settings } from './store.ts';
import { coin } from './coin.ts';
import { onEngine } from './client.ts';

export interface Alert { id: number; at: number; text: string; type: 'price' | 'large' | 'stacked' }
export const alerts = createStore({ log: [] as Alert[], blocked: false });
let ctx: AudioContext | null = null, id = 1;
const TONES = { price: [880, 1175, 880], large: [440, 440], stacked: [587, 740, 988] };

export function beep(type: Alert['type']) {
  const s = settings.get(); if (!s.sound) return;
  ctx ??= new AudioContext(); void ctx.resume();
  // Browsers mute pages until they have been clicked once.
  alerts.set({ blocked: ctx.state === 'suspended' });
  TONES[type].forEach((f, i) => {
    const o = ctx!.createOscillator(), g = ctx!.createGain(), t = ctx!.currentTime + i * 0.13;
    o.frequency.value = f; o.type = 'triangle'; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(s.volume, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + 0.13);
  });
}
addEventListener('pointerdown', () => { ctx ??= new AudioContext(); void ctx.resume().then(() => alerts.set({ blocked: false })); }, { once: true });
let last = 0;
onEngine((m) => {
  if (m.k !== 'alert') return;
  if (m.type === 'price') coin.set((c) => ({ alerts: c.alerts.map((a) => (a.id === m.ref ? { ...a, on: false } : a)) }));
  const a = { id: id++, at: Date.now(), text: m.text, type: m.type };
  alerts.set((s) => ({ log: [a, ...s.log].slice(0, 50) }));
  if (Date.now() - last > 400) { last = Date.now(); beep(m.type); }
});
