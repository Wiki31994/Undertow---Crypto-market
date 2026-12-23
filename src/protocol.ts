import type { Candle, SymbolInfo, Tf } from '../shared/util.ts';
import type { FpCandle } from '../shared/footprint.ts';
import type { Level } from '../shared/levels.ts';
import type { Ladder } from './worker/book.ts';
import type { FpOpts } from './worker/footprints.ts';
import type { ProfileOpts, SessionProfile } from './worker/profiles.ts';
import type { Profile } from '../shared/profile.ts';
import type { Print } from '../shared/prints.ts';
import type { Progress } from './worker/trades.ts';
export interface EngineOpts { tf: Tf; favs: string[]; light: boolean; paper: boolean; fp: FpOpts; fpHours: number; heat: boolean; bright: number; heatMin: number; levels: number; domGroup: number; dom: boolean; prof: ProfileOpts; tapeMin: number; bigMin: number; alerts: { prices: { id: string; price: number }[]; large: boolean; largeMin: number; stacked: boolean } }
export type ToWorker =
  | { k: 'open'; info: SymbolInfo; opts: EngineOpts }
  | { k: 'opts'; opts: EngineOpts }
  | { k: 'more' }
  | { k: 'recorded' }
  | { k: 'view'; from: number; to: number; fp: boolean; p0: number; p1: number; w: number; h: number };
export type ConnState = 'connecting' | 'live' | 'stale' | 'offline';
export interface Status { trades: ConnState; book: ConnState; delay: number | null; age: number | null; note: string }
export type FromWorker =
  | { k: 'reset' }
  | { k: 'candles'; tf: Tf; list: Candle[]; more: boolean }
  | { k: 'candle'; tf: Tf; list: Candle[] }
  | { k: 'fp'; tf: Tf; fresh: boolean; group: number; bin: number; minVol: number; list: FpCandle[] }
  | { k: 'heat'; w: number; h: number; t0: number; t1: number; p0: number; p1: number; px: Uint8ClampedArray<ArrayBuffer> }
  | { k: 'levels'; bin: number; mid: number; list: Level[] }
  | { k: 'dom'; d: Ladder }
  | { k: 'profiles'; visible: Profile | null; sessions: SessionProfile[]; ranges: { id: string; p: Profile }[] }
  | { k: 'tape'; list: Print[] }
  | { k: 'big'; auto: number; min: number; list: Print[] }
  | { k: 'liq'; live: boolean; list: Print[] }
  | { k: 'oi'; points: [number, number][]; live: boolean }
  | { k: 'alert'; type: 'price' | 'large' | 'stacked'; text: string; ref?: string }
  | { k: 'progress'; p: Progress }
  | { k: 'mini'; list: [string, number, number][] }
  | { k: 'mark'; mark: number; rate: number; next: number }
  | { k: 'status'; s: Status }
  | { k: 'error'; msg: string };
