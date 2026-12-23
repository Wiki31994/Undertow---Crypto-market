import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { boot } from './client.ts';
import './style.css';
createRoot(document.getElementById('root')!).render(<App />);
void boot();
