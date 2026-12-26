// Recorta o balão no formato dele (nuvem, oval, recordatório, com rabicho),
// em vez de um retângulo. Gera uma máscara PNG (alfa) do tamanho da área
// ampliada, usada como CSS mask-image.
//
// Como: dentro da caixa do balão (com folga), marca os pixels claros,
// separa as regiões claras, pega a maior que passa pelo miolo da caixa,
// preenche os furos (as letras) e engorda um pouco para incluir o contorno
// preto do balão. Se a região vazar para fora (balão aberto, fundo branco),
// devolve null e quem chama usa um retângulo arredondado.

const cache = new Map(); // `${src}|x,y,w,h` -> Promise<string|null>
const imgCache = new Map(); // src -> Promise<HTMLImageElement>

export function loadImage(src) {
  if (!imgCache.has(src)) {
    imgCache.set(src, new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = src;
    }));
    if (imgCache.size > 8) imgCache.delete(imgCache.keys().next().value);
  }
  return imgCache.get(src);
}

// area: {x,y,w,h} normalizada (a área ampliada); box: o balão detectado dentro
// dela, ou uma lista de balões (fala encadeada: a máscara junta todos)
export function bubbleMask(src, area, box) {
  const boxes = Array.isArray(box) ? box : [box];
  const key = `${src}|${area.x},${area.y},${area.w},${area.h}|${boxes.length}`;
  if (!cache.has(key)) {
    cache.set(key, loadImage(src).then((im) => buildMask(im, area, boxes)).catch(() => null));
    if (cache.size > 40) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

function buildMask(im, area, boxes) {
  const iw = im.naturalWidth, ih = im.naturalHeight;
  const sx = area.x * iw, sy = area.y * ih, sw = area.w * iw, sh = area.h * ih;
  const k = Math.min(1, 520 / Math.max(sw, sh));
  const W = Math.max(8, Math.round(sw * k)), H = Math.max(8, Math.round(sh * k));
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(im, sx, sy, sw, sh, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  let mask = null;
  for (const box of boxes) {
    const m = shapeFromPixels(px, W, H, {
      x: (box.x - area.x) / area.w, y: (box.y - area.y) / area.h, w: box.w / area.w, h: box.h / area.h,
    });
    if (!m) return null; // um deles sem formato: retângulo arredondado em volta de todos
    if (!mask) mask = m;
    else for (let i = 0; i < m.length; i++) if (m[i] > mask[i]) mask[i] = m[i];
  }
  if (!mask) return null;
  const out = ctx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) { out.data[i * 4 + 3] = mask[i]; }
  ctx.putImageData(out, 0, 0);
  return c.toDataURL('image/png');
}

// Puro (sem DOM): devolve Uint8Array alfa 0..255 ou null.
export function shapeFromPixels(px, W, H, inner) {
  const N = W * H;
  const lum = new Uint8Array(N);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    lum[i] = (px[j] * 299 + px[j + 1] * 587 + px[j + 2] * 114) / 1000;
    hist[lum[i]]++;
  }
  // limiar: o papel do balão é o tom claro dominante
  let acc = 0, p90 = 255;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= N * 0.1) { p90 = v; break; } }
  const T = Math.max(140, Math.min(225, Math.round(p90 * 0.82)));
  const light = new Uint8Array(N);
  for (let i = 0; i < N; i++) light[i] = lum[i] >= T ? 1 : 0;

  // erosão leve para cortar ligações finas com o fundo branco
  const er = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    er[i] = light[i] & light[i - 1] & light[i + 1] & light[i - W] & light[i + W];
  }

  // regiões claras; escolhe a maior com pixels no miolo do balão
  const lab = new Int32Array(N);
  const stack = new Int32Array(N);
  const ix0 = Math.floor((inner.x + inner.w * 0.2) * W), ix1 = Math.ceil((inner.x + inner.w * 0.8) * W);
  const iy0 = Math.floor((inner.y + inner.h * 0.2) * H), iy1 = Math.ceil((inner.y + inner.h * 0.8) * H);
  let best = 0, bestArea = 0, next = 1;
  const areas = [0];
  for (let s = 0; s < N; s++) {
    if (!er[s] || lab[s]) continue;
    let sp = 0, area = 0, core = 0;
    stack[sp++] = s; lab[s] = next;
    while (sp) {
      const i = stack[--sp];
      const x = i % W, y = (i / W) | 0;
      area++;
      if (x >= ix0 && x < ix1 && y >= iy0 && y < iy1) core++;
      if (x > 0 && er[i - 1] && !lab[i - 1]) { lab[i - 1] = next; stack[sp++] = i - 1; }
      if (x < W - 1 && er[i + 1] && !lab[i + 1]) { lab[i + 1] = next; stack[sp++] = i + 1; }
      if (y > 0 && er[i - W] && !lab[i - W]) { lab[i - W] = next; stack[sp++] = i - W; }
      if (y < H - 1 && er[i + W] && !lab[i + W]) { lab[i + W] = next; stack[sp++] = i + W; }
    }
    areas.push(area);
    if (core && area > bestArea) { bestArea = area; best = next; }
    next++;
  }
  if (!best || bestArea < N * 0.08) return null;

  // vazou? região encostada em muita borda da área = balão aberto ou fundo
  let edge = 0;
  for (let x = 0; x < W; x++) { if (lab[x] === best) edge++; if (lab[(H - 1) * W + x] === best) edge++; }
  for (let y = 0; y < H; y++) { if (lab[y * W] === best) edge++; if (lab[y * W + W - 1] === best) edge++; }
  if (edge > (W + H) * 2 * 0.12) return null;

  // preenche os furos: tudo que não alcança a borda sem passar pela região
  const m = new Uint8Array(N); // 1 = balão
  const out = new Uint8Array(N); // 1 = exterior
  let sp = 0;
  const push = (i) => { if (!out[i] && lab[i] !== best) { out[i] = 1; stack[sp++] = i; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (sp) {
    const i = stack[--sp];
    const x = i % W, y = (i / W) | 0;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (y > 0) push(i - W);
    if (y < H - 1) push(i + W);
  }
  let filled = 0;
  for (let i = 0; i < N; i++) if (!out[i]) { m[i] = 1; filled++; }
  if (filled > N * 0.97) return null;
  // nunca corta o texto: a caixa detectada entra inteira
  for (let y = Math.max(0, Math.floor(inner.y * H)); y < Math.min(H, Math.ceil((inner.y + inner.h) * H)); y++)
    for (let x = Math.max(0, Math.floor(inner.x * W)); x < Math.min(W, Math.ceil((inner.x + inner.w) * W)); x++) m[y * W + x] = 1;

  // engorda: devolve a erosão e inclui o traço do contorno
  // só cresce sobre pixels escuros (o traço), para não trazer junto a arte de fora
  const grow = Math.max(2, Math.round(Math.max(W, H) * 0.02));
  const near = dilate(m, W, H, grow);
  const ink = Math.min(80, Math.round(T * 0.4)); // traço do balão: quase preto
  const g = new Uint8Array(N);
  for (let i = 0; i < N; i++) g[i] = m[i] || (near[i] && lum[i] < ink) ? 1 : 0;
  const d = g;
  // borda suave (anti-serrilhado)
  return blurAlpha(d, W, H);
}

function dilate(m, W, H, r) {
  // distância Chebyshev aproximada em duas passadas separáveis
  const tmp = new Uint8Array(W * H), res = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    let last = -1e9;
    for (let x = 0; x < W; x++) { if (m[y * W + x]) last = x; if (x - last <= r) tmp[y * W + x] = 1; }
    last = 1e9;
    for (let x = W - 1; x >= 0; x--) { if (m[y * W + x]) last = x; if (last - x <= r) tmp[y * W + x] = 1; }
  }
  for (let x = 0; x < W; x++) {
    let last = -1e9;
    for (let y = 0; y < H; y++) { if (tmp[y * W + x]) last = y; if (y - last <= r) res[y * W + x] = 1; }
    last = 1e9;
    for (let y = H - 1; y >= 0; y--) { if (tmp[y * W + x]) last = y; if (last - y <= r) res[y * W + x] = 1; }
  }
  return res;
}

function blurAlpha(m, W, H) {
  const a = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      s += m[yy * W + xx]; n++;
    }
    a[y * W + x] = Math.round((s / n) * 255);
  }
  return a;
}
