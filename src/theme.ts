import { settings } from './store.ts';

/** Both buy/sell pairs are checked for colour-blind separation on their own background. */
const DARK = {
  bg: '#0d1217', panel: '#121920', line: '#1f2a34', text: '#d5dee6', dim: '#8494a3', faint: '#53626f', grid: '#141c23',
  buy: '#1fa7a0', sell: '#e8663d', up: '#3cc4bc', down: '#f07f5a', vwap: '#e9edf0', ema: ['#5b8def', '#d174b8', '#8a97a5'], accent: '#a48df5', picked: '#c9b8ff', warn: '#f0b429',
  strong: '#ffffff', cell: '#a9b7c3', row: '#1b2630',
  buyRgb: '31,167,160', sellRgb: '232,102,61', bgRgb: '13,18,23', textRgb: '213,222,230', greyRgb: '132,148,163', barRgb: '127,152,176', accentRgb: '164,141,245',
};
const LIGHT: typeof DARK = {
  bg: '#f8fafb', panel: '#ffffff', line: '#d3dce3', text: '#1b2630', dim: '#54636f', faint: '#8795a1', grid: '#e9eef2',
  buy: '#008f86', sell: '#d2491f', up: '#0a6f6a', down: '#b53a14', vwap: '#1b2630', ema: ['#2f62c9', '#b0408f', '#6b7884'], accent: '#6a4fd0', picked: '#43289f', warn: '#8f5a00',
  strong: '#0b1116', cell: '#33414d', row: '#e3eaef',
  buyRgb: '0,143,134', sellRgb: '210,73,31', bgRgb: '248,250,251', textRgb: '27,38,48', greyRgb: '96,113,128', barRgb: '84,112,138', accentRgb: '106,79,208',
};
/** The colours in use now. Canvas code reads these on every draw, so a theme change only needs a redraw. */
export const C = { ...DARK };
export const FONT = '"Segoe UI", system-ui, sans-serif';

function setTheme(t: string) { Object.assign(C, t === 'light' ? LIGHT : DARK); document.documentElement.dataset.theme = t; }
let now = settings.get().theme;
setTheme(now);
// Registered when this file loads, so colours are already right when the views hear about the change.
settings.on((s) => { if (s.theme !== now) setTheme((now = s.theme)); });
