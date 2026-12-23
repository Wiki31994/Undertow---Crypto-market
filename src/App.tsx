import { TopBar } from './ui/TopBar.tsx';
import { Chart } from './ui/Chart.tsx';
import { StatusBar } from './ui/StatusBar.tsx';
import { Dom } from './ui/Dom.tsx';
import { Tools } from './ui/Tools.tsx';
import { Tape } from './ui/Tape.tsx';
import { Toasts } from './ui/Alerts.tsx';
import { settings } from './store.ts';
export function App() {
  const dom = settings.use((s) => s.layers.dom), tape = settings.use((s) => s.layers.tape);
  return <div className="app"><TopBar /><main><Tools /><section className="centre"><Chart /></section>{(dom || tape) && <aside>{dom && <Dom />}{tape && <Tape />}</aside>}</main><StatusBar /><Toasts /></div>;
}
