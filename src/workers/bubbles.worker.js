// Detecta balões de fala e recordatórios numa página de HQ, sem servidor.
//
// Caminho principal (v4): a IA de balões (src/lib/balloonSeg.js) dá o formato
// de cada balão e um detector de texto por IA (PP-OCRv3, 2,4 MB) acha as
// linhas de texto; depois src/lib/balloons.js junta as linhas em parágrafos e
// "pinta" o fundo em volta de cada um até o contorno, achando o balão inteiro.
// Funciona com balão branco, amarelado, recordatório colorido, texto com contorno
// e balões colados. O modelo e o WebAssembly ficam no cache do app depois da
// primeira vez (funciona offline).
//
// Reserva (v1, abaixo em detect()): se o modelo não carregar, usa a heurística
// antiga: região clara fechada com "furos" escuros (letras) dentro.
//
// Depois, nos dois casos, acha os quadros da página (cortes nas calhas) e ordena:
// quadro a quadro, e dentro de cada quadro de cima para baixo.
import { orderBoxes } from '../lib/readingOrder.js';
import { balloonsFromLines } from '../lib/balloons.js';
import { createTextDetector } from '../lib/textDetector.js';
import { createBalloonSegmenter } from '../lib/balloonSeg.js';
import { findPanelBoxes, orderPanels } from '../lib/panels.js';

export const ENGINE_VERSION = 4;

let detector = null; // Promise<{detect}> | null
async function getDetector(urls) {
  if (!detector) {
    detector = (async () => {
      const ort = await import('onnxruntime-web/wasm');
      ort.env.wasm.numThreads = 1; // GitHub Pages não tem isolamento para threads
      ort.env.wasm.proxy = false;
      if (urls?.wasm) ort.env.wasm.wasmPaths = { wasm: urls.wasm };
      const res = await fetch(urls.model);
      if (!res.ok) throw new Error('modelo ' + res.status);
      return createTextDetector(ort, new Uint8Array(await res.arrayBuffer()));
    })();
    // falhou (ex.: offline na primeira vez): tenta de novo na próxima página
    detector.catch(() => { detector = null; });
  }
  return detector;
}

// IA de balões (27 MB): dá o formato de cada balão. Opcional: sem ela (não
// baixou, aparelho sem memória) o recorte sai só pela imagem, como antes.
let segmenter = null; // Promise<{segment}|null> | null
async function getSegmenter(urls) {
  if (!urls?.seg) return null;
  if (!segmenter) {
    segmenter = (async () => {
      const ort = await import('onnxruntime-web/wasm');
      const res = await fetch(urls.seg);
      if (!res.ok) throw new Error('segmentador ' + res.status);
      return createBalloonSegmenter(ort, new Uint8Array(await res.arrayBuffer()));
    })();
    segmenter.catch((err) => { console.warn('[balões] segmentador indisponível', err); segmenter = null; });
  }
  return segmenter.catch(() => null);
}

if (typeof self !== 'undefined' && typeof window === 'undefined') self.onmessage = async (e) => {
  const { id, width, height, data, rtl, urls } = e.data;
  try {
    const rgba = new Uint8ClampedArray(data);
    let result = null;
    if (urls?.model) {
      try {
        const det = await getDetector(urls);
        const seg = await getSegmenter(urls);
        result = await detectWithText(det, rgba, width, height, !!rtl, seg);
      } catch (err) {
        console.warn('[balões] IA indisponível, usando a heurística', err);
      }
    }
    if (!result) result = { ...detect(rgba, width, height, !!rtl), engine: 1 };
    self.postMessage({ id, ...result });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};

export async function detectWithText(det, rgba, W, H, rtl, segmenter = null) {
  const lines = await det.detect(rgba, W, H);
  // formato dos balões pela IA de balões (se carregou); sem ela, só pela imagem
  let seg = null;
  if (segmenter && lines.length) {
    try { seg = await segmenter.segment(rgba, W, H); } catch (err) { console.warn('[balões] segmentador falhou', err); }
  }
  const boxes = balloonsFromLines(rgba, W, H, lines, seg);
  // quadros: o papel da página espalhado pelas calhas (balões fora, para não grudar quadros)
  const px = boxes.filter((b) => !b.open).map((b) => ({ x0: b.x * W, y0: b.y * H, x1: (b.x + b.w) * W, y1: (b.y + b.h) * H }));
  const panels = orderPanels(findPanelBoxes(rgba, W, H, px), rtl);
  return { boxes: orderBoxes(boxes, panels, rtl).map(r4), panels: panels.map(r4), engine: ENGINE_VERSION };
}

const r4 = ({ x, y, w, h, open, g, s }) => ({ x: round(x), y: round(y), w: round(w), h: round(h), ...(open ? { open: true } : {}), ...(g != null ? { g } : {}), ...(s ? { s } : {}) });

export function detect(rgba, W, H, rtl) {
  const N = W * H;
  const lum = new Uint8Array(N);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    const l = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000;
    lum[i] = l;
    hist[lum[i]]++;
  }
  // limiar adaptativo: papel amarelado / scans escuros
  let acc = 0, p97 = 255;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= N * 0.03) { p97 = v; break; } }
  const T = Math.max(150, Math.min(225, Math.round(p97 * 0.84)));
  const DARK = Math.min(130, T - 50);

  const light = new Uint8Array(N);
  for (let i = 0; i < N; i++) light[i] = lum[i] >= T ? 1 : 0;

  // erosão 3x3: separa balões encostados no fundo branco por linhas finas
  const er = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      er[i] = light[i] & light[i - 1] & light[i + 1] & light[i - W] & light[i + W];
    }
  }

  const { labels, comps } = label(er, W, H);
  const minArea = N * 0.0012, maxArea = N * 0.28;
  const found = [];

  for (const c of comps) {
    if (c.area < minArea || c.area > maxArea) continue;
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    if (bw < 14 || bh < 10) continue;
    if (bw > W * 0.95 && bh > H * 0.5) continue; // fundo da página
    const ar = bw / bh;
    if (ar > 9 || ar < 0.12) continue; // calhas e faixas finas

    const r = analyzeHoles(labels, lum, light, W, c, DARK);
    if (!r) continue;
    const filled = c.area + r.holeArea;
    const solidity = filled / (bw * bh);
    if (solidity < 0.52) continue;
    const textRatio = r.darkHole / filled;
    if (textRatio < 0.015 || textRatio > 0.45) continue;
    if (r.glyphs < 3) continue;
    // texto fica no meio do balão, não espalhado pela borda
    if (r.glyphSpanX < bw * 0.15 && r.glyphSpanY < bh * 0.15) continue;

    const pad = 2; // devolve o que a erosão comeu
    const x0 = Math.max(0, c.x0 - pad), y0 = Math.max(0, c.y0 - pad);
    const x1 = Math.min(W - 1, c.x1 + pad), y1 = Math.min(H - 1, c.y1 + pad);
    found.push({ x: x0 / W, y: y0 / H, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / H, score: r.glyphs * solidity });
  }

  // tira caixas contidas em outras
  const boxes = found.filter((a, i) => !found.some((b, j) => j !== i && contains(b, a) && (b.w * b.h > a.w * a.h || j < i)));

  const panels = findPanels(lum, W, H, T);
  return { boxes: orderBoxes(boxes, panels, rtl).map(r4), panels: panels.map(r4) };
}

const round = (v) => Math.round(v * 10000) / 10000;
function contains(o, i) {
  const e = 0.004;
  return i.x >= o.x - e && i.y >= o.y - e && i.x + i.w <= o.x + o.w + e && i.y + i.h <= o.y + o.h + e;
}

// rotulagem de componentes conectados (4-vizinhança), sem recursão
function label(mask, W, H) {
  const labels = new Int32Array(W * H);
  const comps = [];
  const stack = new Int32Array(W * H);
  let next = 1;
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || labels[s]) continue;
    const c = { id: next, area: 0, x0: W, y0: H, x1: 0, y1: 0 };
    let sp = 0;
    stack[sp++] = s;
    labels[s] = next;
    while (sp) {
      const i = stack[--sp];
      const x = i % W, y = (i / W) | 0;
      c.area++;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      if (x > 0 && mask[i - 1] && !labels[i - 1]) { labels[i - 1] = next; stack[sp++] = i - 1; }
      if (x < W - 1 && mask[i + 1] && !labels[i + 1]) { labels[i + 1] = next; stack[sp++] = i + 1; }
      if (y > 0 && mask[i - W] && !labels[i - W]) { labels[i - W] = next; stack[sp++] = i - W; }
      if (y < H - 1 && mask[i + W] && !labels[i + W]) { labels[i + W] = next; stack[sp++] = i + W; }
    }
    comps.push(c);
    next++;
  }
  return { labels, comps };
}

// Dentro da caixa da região: o que não é região e não alcança a borda da caixa é "furo".
// Conta os furos (letras) e quanto deles é escuro.
function analyzeHoles(labels, lum, light, W, c, DARK) {
  const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
  const n = bw * bh;
  if (n > 400000) return null;
  const state = new Uint8Array(n); // 0 = ?, 1 = região, 2 = externo, 3 = interior, 4 = letra contada
  for (let y = 0; y < bh; y++) {
    const row = (c.y0 + y) * W + c.x0;
    for (let x = 0; x < bw; x++) if (labels[row + x] === c.id) state[y * bw + x] = 1;
  }
  const stack = new Int32Array(n);
  let sp = 0;
  const push = (k) => { if (state[k] === 0) { state[k] = 2; stack[sp++] = k; } };
  for (let x = 0; x < bw; x++) { push(x); push((bh - 1) * bw + x); }
  for (let y = 0; y < bh; y++) { push(y * bw); push(y * bw + bw - 1); }
  while (sp) {
    const k = stack[--sp];
    const x = k % bw, y = (k / bw) | 0;
    if (x > 0) push(k - 1);
    if (x < bw - 1) push(k + 1);
    if (y > 0) push(k - bw);
    if (y < bh - 1) push(k + bw);
  }
  // interior = tudo que sobrou (não é região nem alcança a borda)
  let holeArea = 0, darkHole = 0, glyphs = 0;
  for (let k = 0; k < n; k++) {
    if (state[k] !== 0) continue;
    state[k] = 3;
    holeArea++;
    if (lum[(c.y0 + ((k / bw) | 0)) * W + c.x0 + (k % bw)] < DARK) darkHole++;
  }
  // letras = manchas não claras dentro do interior, na imagem original (sem erosão)
  const notLight = (k) => state[k] === 3 && light[(c.y0 + ((k / bw) | 0)) * W + c.x0 + (k % bw)] === 0;
  let gx0 = bw, gx1 = 0, gy0 = bh, gy1 = 0;
  const maxGlyph = n * 0.12;
  for (let s = 0; s < n; s++) {
    if (!notLight(s)) continue;
    let size = 0, dark = 0, hx0 = bw, hx1 = 0, hy0 = bh, hy1 = 0;
    sp = 0; stack[sp++] = s; state[s] = 4;
    while (sp) {
      const k = stack[--sp];
      const x = k % bw, y = (k / bw) | 0;
      size++;
      if (lum[(c.y0 + y) * W + c.x0 + x] < DARK) dark++;
      if (x < hx0) hx0 = x; if (x > hx1) hx1 = x;
      if (y < hy0) hy0 = y; if (y > hy1) hy1 = y;
      if (x > 0 && notLight(k - 1)) { state[k - 1] = 4; stack[sp++] = k - 1; }
      if (x < bw - 1 && notLight(k + 1)) { state[k + 1] = 4; stack[sp++] = k + 1; }
      if (y > 0 && notLight(k - bw)) { state[k - bw] = 4; stack[sp++] = k - bw; }
      if (y < bh - 1 && notLight(k + bw)) { state[k + bw] = 4; stack[sp++] = k + bw; }
    }
    if (size >= 3 && size <= maxGlyph && dark >= size * 0.25) {
      glyphs++;
      if (hx0 < gx0) gx0 = hx0; if (hx1 > gx1) gx1 = hx1;
      if (hy0 < gy0) gy0 = hy0; if (hy1 > gy1) gy1 = hy1;
    }
  }
  return { holeArea, darkHole, glyphs, glyphSpanX: Math.max(0, gx1 - gx0), glyphSpanY: Math.max(0, gy1 - gy0) };
}

// ---------- quadros (corte recursivo nas calhas) ----------
function findPanels(lum, W, H, T) {
  const out = [];
  const isGutter = (v) => v >= T || v < 40;
  function rowClear(y, x0, x1) {
    let bad = 0; const lim = (x1 - x0) * 0.02;
    for (let x = x0; x < x1; x++) if (!isGutter(lum[y * W + x]) && ++bad > lim) return false;
    return true;
  }
  function colClear(x, y0, y1) {
    let bad = 0; const lim = (y1 - y0) * 0.02;
    for (let y = y0; y < y1; y++) if (!isGutter(lum[y * W + x]) && ++bad > lim) return false;
    return true;
  }
  function cuts(n, clearFn, minGap) {
    const segs = [];
    let start = -1;
    for (let i = 0; i < n; i++) {
      const c = clearFn(i);
      if (!c && start < 0) start = i;
      if (c && start >= 0) { segs.push([start, i]); start = -1; }
    }
    if (start >= 0) segs.push([start, n]);
    return segs.filter(([a, b]) => b - a >= minGap);
  }
  function split(x0, y0, x1, y1, horizontal, depth) {
    const segs = horizontal
      ? cuts(y1 - y0, (i) => rowClear(y0 + i, x0, x1), H * 0.04).map(([a, b]) => [x0, y0 + a, x1, y0 + b])
      : cuts(x1 - x0, (i) => colClear(x0 + i, y0, y1), W * 0.04).map(([a, b]) => [x0 + a, y0, x0 + b, y1]);
    if (segs.length <= 1 || depth > 4) {
      if (segs.length === 1 && depth <= 4) {
        const [a, b, c, d] = segs[0];
        // tenta no outro eixo uma vez
        const other = horizontal
          ? cuts(c - a, (i) => colClear(a + i, b, d), W * 0.04)
          : cuts(d - b, (i) => rowClear(b + i, a, c), H * 0.04);
        if (other.length > 1) return split(a, b, c, d, !horizontal, depth + 1);
      }
      out.push(segs[0] || [x0, y0, x1, y1]);
      return;
    }
    for (const s of segs) split(s[0], s[1], s[2], s[3], !horizontal, depth + 1);
  }
  split(0, 0, W, H, true, 0);
  return out.map(([a, b, c, d]) => ({ x: a / W, y: b / H, w: (c - a) / W, h: (d - b) / H }));
}

