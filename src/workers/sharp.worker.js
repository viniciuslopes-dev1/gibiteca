// Deixa o recorte de um balão mais nítido, em pedaços pequenos, para poder parar
// no meio se a pessoa pedir outro balão. O cálculo é feito em lib/sharpGpu.js.
import { spans, cutTile, pasteTile, sameTone } from '../lib/tiles.js';
import { gpuAdapter, createSharpGpu } from '../lib/sharpGpu.js';

const LIMIT = 10000; // ms: placa travada não pode segurar a fila
let engine = null; // Promise do motor
let failures = 0;

function getEngine(model) {
  if (!engine) {
    engine = (async () => {
      const adapter = await gpuAdapter();
      if (!adapter) { failures = 9; throw new Error('sem WebGPU'); }
      const res = await fetch(model);
      if (!res.ok) throw new Error('modelo ' + res.status);
      return createSharpGpu(adapter, await res.arrayBuffer());
    })();
    engine.catch(() => { engine = null; });
  }
  return engine;
}
const limit = (p) => new Promise((res, rej) => {
  const timer = setTimeout(() => rej(new Error('demorou demais')), LIMIT);
  p.then(res, rej).finally(() => clearTimeout(timer));
});

const stopped = new Set();
const breathe = () => new Promise((r) => setTimeout(r)); // deixa chegar o pedido de parar

self.onmessage = async (e) => {
  const m = e.data;
  if (m.stop) { stopped.add(m.stop); return; }
  const { id, width: W, height: H, k, model } = m;
  try {
    const gpu = await getEngine(model);
    const rgba = new Uint8Array(m.data);
    const out = new Uint8ClampedArray(W * k * H * k * 4);
    for (const ty of spans(H)) for (const tx of spans(W)) {
      await breathe();
      if (stopped.has(id)) { self.postMessage({ id, stopped: true }); return; }
      const t = cutTile(rgba, W, tx, ty);
      try {
        const up = await limit(gpu.run(t.data, t.w, t.h, k));
        if (!sameTone(t.data, up)) throw new Error('imagem errada');
        pasteTile(up, out, W * k, tx, ty, k);
      } catch (err) { // recomeça a placa do zero uma vez; na segunda falha, desiste
        failures++; engine = null; gpu.destroy();
        throw err;
      }
    }
    self.postMessage({ id, width: W * k, height: H * k, data: out.buffer }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err), dead: failures > 1 });
  } finally {
    stopped.delete(id);
  }
};
