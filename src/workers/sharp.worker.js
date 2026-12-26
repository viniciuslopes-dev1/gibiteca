// Deixa o recorte de um balão mais nítido: IA de ampliação 4x (balloon-sharp.onnx)
// em pedaços pequenos, para poder parar no meio se a pessoa pedir outro balão.
import { spans, toPlanes, pasteTile, sameTone } from '../lib/tiles.js';

// Placa de vídeo (WebGPU, iOS 26 ou mais novo) quando existe: muito mais rápida.
// Sem ela, ou se ela falhar, der imagem errada ou for lenta, usa o processador (WebAssembly).
let engine = null; // Promise<{upscale, gpu}>
let noGpu = false;
let model = null;

async function create(urls, gpu) {
  const ort = gpu ? await import('onnxruntime-web/webgpu') : await import('onnxruntime-web/wasm');
  ort.env.wasm.numThreads = 1; // GitHub Pages não tem isolamento para threads
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = { wasm: gpu ? urls.wasmGpu : urls.wasm };
  if (!model) {
    const res = await fetch(urls.model);
    if (!res.ok) throw new Error('modelo ' + res.status);
    model = new Uint8Array(await res.arrayBuffer());
  }
  const s = await ort.InferenceSession.create(model, { executionProviders: [gpu ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'all' });
  return {
    gpu, runs: 0,
    async upscale(t) {
      const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t.data, [1, 3, t.h, t.w]) });
      return r[s.outputNames[0]].data;
    },
  };
}

async function hasGpu() {
  if (noGpu || !self.navigator?.gpu) return false;
  const a = await navigator.gpu.requestAdapter().catch(() => null);
  return !!a && !(a.info?.isFallbackAdapter ?? a.isFallbackAdapter);
}

function getEngine(urls) {
  if (!engine) {
    engine = (async () => {
      if (await hasGpu()) {
        try { return await create(urls, true); } catch (err) { noGpu = true; console.warn('[balão nítido] sem placa de vídeo', err); }
      }
      return create(urls, false);
    })();
    engine.catch(() => { engine = null; }); // offline na primeira vez: tenta de novo depois
  }
  return engine;
}

const GPU_LIMIT = 8000; // ms: placa travada não pode segurar a fila
const limit = (p, ms) => new Promise((res, rej) => {
  const timer = setTimeout(() => rej(new Error('demorou demais')), ms);
  p.then(res, rej).finally(() => clearTimeout(timer));
});

async function upscale(t, urls) {
  const e = await getEngine(urls);
  if (!e.gpu) return e.upscale(t);
  try {
    const t0 = performance.now();
    const out = await limit(e.upscale(t), GPU_LIMIT);
    if (!sameTone(t.data, out)) throw new Error('imagem errada');
    // a primeira vez inclui preparar a placa; depois disso tem que ser rápida
    if (e.runs++ > 0 && performance.now() - t0 > 3000) { noGpu = true; engine = null; }
    return out;
  } catch (err) {
    console.warn('[balão nítido] placa de vídeo falhou, usando o processador', err);
    noGpu = true; engine = null;
    return (await getEngine(urls)).upscale(t);
  }
}

const stopped = new Set();
const breathe = () => new Promise((r) => setTimeout(r)); // deixa chegar o pedido de parar

self.onmessage = async (e) => {
  const m = e.data;
  if (m.stop) { stopped.add(m.stop); return; }
  const { id, width: W, height: H, k, urls } = m;
  try {
    const rgba = new Uint8ClampedArray(m.data);
    const out = new Uint8ClampedArray(W * k * H * k * 4);
    for (const ty of spans(H)) for (const tx of spans(W)) {
      await breathe();
      if (stopped.delete(id)) { self.postMessage({ id, stopped: true }); return; }
      const t = toPlanes(rgba, W, tx, ty);
      pasteTile(await upscale(t, urls), out, W * k, tx, ty, k);
    }
    self.postMessage({ id, width: W * k, height: H * k, data: out.buffer }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  } finally {
    stopped.delete(id);
  }
};
