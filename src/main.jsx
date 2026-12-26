import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import '@fontsource/anton/400.css';
import './styles.css';

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);

// tira do aparelho o motor antigo da IA dos balões (30 MB), que o app não usa mais
globalThis.caches?.open('baloes-ia').then(async (c) => {
  for (const r of await c.keys()) if (/asyncify[^/]*\.wasm$|balloon-sharp[^/]*\.onnx$/.test(r.url)) c.delete(r);
}).catch(() => {});
