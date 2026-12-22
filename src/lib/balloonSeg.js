// Segmentador de balões (IA treinada só em balões de fala) rodando com
// onnxruntime-web dentro do worker. Não envia nada para fora.
//
// Modelo: YOLOv8m-seg "speech bubble" (kitsumed, Hugging Face), quantizado em
// int8 (27 MB). Ele devolve, para cada balão, a caixa e uma máscara com o
// formato inteiro (traço e rabicho incluídos), até em balão sem contorno.
// Ver src/assets/balloon-seg.NOTICE.md (licença).
//
// Saída: [{x0, y0, x1, y1, score, w, h, mask}] em pixels da página; mask é
// Uint8Array w*h (1 = balão) cobrindo a caixa.

export const SEG_SIZE = 640; // tamanho de treino do modelo (e 3x mais rápido que 1024)

export async function createBalloonSegmenter(ort, model, size = SEG_SIZE) {
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  const input = session.inputNames[0];
  const [out0, out1] = session.outputNames;

  async function segment(rgba, W, H, { conf = 0.35, iou = 0.5 } = {}) {
    // "letterbox": cabe a página num quadrado size x size, sobra em cinza 114
    const r = Math.min(size / W, size / H);
    const nw = Math.round(W * r), nh = Math.round(H * r);
    const px = (size - nw) >> 1, py = (size - nh) >> 1;
    const plane = size * size;
    const data = new Float32Array(3 * plane).fill(114 / 255);
    const sx = W / nw, sy = H / nh;
    for (let y = 0; y < nh; y++) {
      const fy = Math.min(H - 1, Math.max(0, (y + 0.5) * sy - 0.5)), y0 = fy | 0, y1 = Math.min(H - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < nw; x++) {
        const fx = Math.min(W - 1, Math.max(0, (x + 0.5) * sx - 0.5)), x0 = fx | 0, x1 = Math.min(W - 1, x0 + 1), tx = fx - x0;
        const a = (y0 * W + x0) * 4, b = (y0 * W + x1) * 4, c = (y1 * W + x0) * 4, d = (y1 * W + x1) * 4;
        const o = (y + py) * size + x + px;
        for (let ch = 0; ch < 3; ch++) {
          const v = (rgba[a + ch] * (1 - tx) + rgba[b + ch] * tx) * (1 - ty) + (rgba[c + ch] * (1 - tx) + rgba[d + ch] * tx) * ty;
          data[ch * plane + o] = v / 255;
        }
      }
    }
    const res = await session.run({ [input]: new ort.Tensor('float32', data, [1, 3, size, size]) });
    return decode(res[out0], res[out1], { W, H, r, px, py, size, conf, iou });
  }
  return { segment };
}

// output0: [1, 4+1+32, N] (cx, cy, w, h, score, coeficientes)
// output1: [1, 32, P, P] (protótipos das máscaras, P = size/4)
export function decode(o0, o1, { W, H, r, px, py, size, conf = 0.35, iou = 0.5 }) {
  const [, C, N] = o0.dims;
  const nc = C - 4 - 32; // classes (1: balão)
  const p = o0.data;
  const cand = [];
  for (let i = 0; i < N; i++) {
    let sc = 0;
    for (let k = 0; k < nc; k++) sc = Math.max(sc, p[(4 + k) * N + i]);
    if (sc < conf) continue;
    const cx = p[i], cy = p[N + i], w = p[2 * N + i], h = p[3 * N + i];
    cand.push({ i, sc, x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 });
  }
  cand.sort((a, b) => b.sc - a.sc);
  const keep = [];
  for (const c of cand) {
    if (keep.some((k) => boxIou(k, c) >= iou)) continue;
    keep.push(c);
  }
  const [, , P] = o1.dims;
  const proto = o1.data;
  const k = P / size; // letterbox -> protótipo
  const out = [];
  for (const c of keep) {
    const coef = new Float32Array(32);
    for (let j = 0; j < 32; j++) coef[j] = p[(4 + nc + j) * N + c.i];
    // caixa em pixels da página
    const X0 = Math.max(0, Math.floor((c.x0 - px) / r)), Y0 = Math.max(0, Math.floor((c.y0 - py) / r));
    const X1 = Math.min(W, Math.ceil((c.x1 - px) / r)), Y1 = Math.min(H, Math.ceil((c.y1 - py) / r));
    const w = X1 - X0, h = Y1 - Y0;
    if (w < 4 || h < 4) continue;
    // logits da máscara só na janela do protótipo que cobre a caixa (+1 de folga)
    const qx0 = Math.max(0, Math.floor((X0 * r + px) * k) - 1), qy0 = Math.max(0, Math.floor((Y0 * r + py) * k) - 1);
    const qx1 = Math.min(P - 1, Math.ceil((X1 * r + px) * k) + 1), qy1 = Math.min(P - 1, Math.ceil((Y1 * r + py) * k) + 1);
    const qw = qx1 - qx0 + 1, qh = qy1 - qy0 + 1;
    const lg = new Float32Array(qw * qh);
    for (let y = 0; y < qh; y++) for (let x = 0; x < qw; x++) {
      const o = (y + qy0) * P + x + qx0;
      let s = 0;
      for (let j = 0; j < 32; j++) s += coef[j] * proto[j * P * P + o];
      lg[y * qw + x] = s;
    }
    // amplia (bilinear) até os pixels da página; logit > 0 = sigmoide > 0,5
    const mask = new Uint8Array(w * h);
    let n = 0;
    for (let y = 0; y < h; y++) {
      const fy = Math.min(qh - 1, Math.max(0, ((Y0 + y + 0.5) * r + py) * k - 0.5 - qy0)), a0 = Math.min(qh - 2, fy | 0), ty = fy - a0;
      for (let x = 0; x < w; x++) {
        const fx = Math.min(qw - 1, Math.max(0, ((X0 + x + 0.5) * r + px) * k - 0.5 - qx0)), b0 = Math.min(qw - 2, fx | 0), tx = fx - b0;
        const i = a0 * qw + b0;
        const v = (lg[i] * (1 - tx) + lg[i + 1] * tx) * (1 - ty) + (lg[i + qw] * (1 - tx) + lg[i + qw + 1] * tx) * ty;
        if (v > 0) { mask[y * w + x] = 1; n++; }
      }
    }
    if (n < 50) continue;
    out.push({ x0: X0, y0: Y0, x1: X1, y1: Y1, w, h, score: c.sc, mask, area: n });
  }
  return out;
}

function boxIou(a, b) {
  const ix = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), iy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (ix <= 0 || iy <= 0) return 0;
  const i = ix * iy;
  return i / ((a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - i);
}

// o pixel (x, y) da página está no balão s?
export const segHas = (s, x, y) => x >= s.x0 && y >= s.y0 && x < s.x1 && y < s.y1 && s.mask[(y - s.y0) * s.w + x - s.x0] === 1;
