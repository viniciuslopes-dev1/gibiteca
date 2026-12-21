// Detector de linhas de texto (PP-OCRv3 det, 2,4 MB, Apache-2.0) rodando com
// onnxruntime-web (WebAssembly) dentro do worker. Não envia nada para fora.
import { dbBoxes } from './balloons.js';

const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

// ort: módulo onnxruntime-web; model: ArrayBuffer/Uint8Array do .onnx
export async function createTextDetector(ort, model) {
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  const input = session.inputNames[0], output = session.outputNames[0];

  // devolve linhas {x0,y0,x1,y1,score} em pixels da imagem recebida
  async function detect(rgba, W, H) {
    // lado menor ~736..1024 (texto de HQ é pequeno; página dupla precisa de mais),
    // lado maior <= 1600; múltiplos de 32
    const mn = Math.min(W, H), mx = Math.max(W, H);
    let s = Math.min(Math.max(736, Math.min(mn, 1024)) / mn, 1600 / mx);
    const w = Math.max(32, Math.round((W * s) / 32) * 32), h = Math.max(32, Math.round((H * s) / 32) * 32);
    const plane = w * h;
    const data = new Float32Array(3 * plane);
    const sx = W / w, sy = H / h;
    // bilinear simples; ordem BGR como o PaddleOCR (média/desvio na mesma ordem dele)
    for (let y = 0; y < h; y++) {
      const fy = Math.min(H - 1, (y + 0.5) * sy - 0.5), y0 = Math.max(0, fy | 0), y1 = Math.min(H - 1, y0 + 1), ty = Math.max(0, fy - y0);
      for (let x = 0; x < w; x++) {
        const fx = Math.min(W - 1, (x + 0.5) * sx - 0.5), x0 = Math.max(0, fx | 0), x1 = Math.min(W - 1, x0 + 1), tx = Math.max(0, fx - x0);
        const a = (y0 * W + x0) * 4, b = (y0 * W + x1) * 4, c = (y1 * W + x0) * 4, d = (y1 * W + x1) * 4;
        const o = y * w + x;
        for (let ch = 0; ch < 3; ch++) {
          const src = 2 - ch; // B, G, R
          const v = (rgba[a + src] * (1 - tx) + rgba[b + src] * tx) * (1 - ty) + (rgba[c + src] * (1 - tx) + rgba[d + src] * tx) * ty;
          data[ch * plane + o] = (v / 255 - MEAN[ch]) / STD[ch];
        }
      }
    }
    const res = await session.run({ [input]: new ort.Tensor('float32', data, [1, 3, h, w]) });
    const prob = res[output].data;
    const kx = W / w, ky = H / h;
    return dbBoxes(prob, w, h).map((l) => ({ x0: l.x0 * kx, y0: l.y0 * ky, x1: l.x1 * kx, y1: l.y1 * ky, cy0: l.cy0 * ky, cy1: l.cy1 * ky, score: l.score }));
  }
  return { detect };
}
