// Contorno exato de um balão, a partir da mancha que o detector pintou.
//
// Passos (tudo numa janela em volta do balão):
//  1. máscara = pixels da mancha (o "papel" do balão);
//  2. preenche os furos (as letras);
//  3. "abertura" morfológica (encolhe e devolve): some com o rabicho e com
//     pontes finas para outros balões, deixando a borda lisa;
//  4. fica só o pedaço que contém o texto;
//  5. engorda pela espessura do traço, para o contorno preto aparecer;
//  6. segue a borda e simplifica num polígono (poucos pontos, guardado no banco).
// O polígono vira uma máscara SVG no leitor: vetor, nítido em qualquer zoom.

export function balloonPolygon(inside, W, H, box, text, ch, cores = [], ink = null, { stroke = true, same = null } = {}) {
  // janela: a caixa com folga para o traço
  const m = Math.ceil(Math.max(4, ch * 1.2));
  const x0 = Math.max(0, Math.floor(box.x0) - m), y0 = Math.max(0, Math.floor(box.y0) - m);
  const x1 = Math.min(W, Math.ceil(box.x1) + m), y1 = Math.min(H, Math.ceil(box.y1) + m);
  const w = x1 - x0, h = y1 - y0;
  if (w < 4 || h < 4 || w * h > 1.5e6) return null;
  let mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x + x0, y + y0)) mask[y * w + x] = 1;
  // a caixa (sem o rabicho) limita a mancha; o resto da janela é só para o traço
  const bx0 = Math.round(box.x0) - x0, by0 = Math.round(box.y0) - y0, bx1 = Math.round(box.x1) - x0, by1 = Math.round(box.y1) - y0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < bx0 || x >= bx1 || y < by0 || y >= by1) mask[y * w + x] = 0;
  // o texto sempre fica dentro (com uma folguinha), mesmo se a mancha falhou perto dele
  const pad = Math.max(1, Math.round(ch * 0.35));
  for (const c of cores) {
    for (let y = Math.max(0, Math.floor(c.y0 - pad) - y0); y < Math.min(h, Math.ceil(c.y1 + pad) - y0); y++)
      for (let x = Math.max(0, Math.floor(c.x0 - pad) - x0); x < Math.min(w, Math.ceil(c.x1 + pad) - x0); x++) mask[y * w + x] = 1;
  }
  fillHoles(mask, w, h);
  // abertura: raio ~ altura da letra (rabicho e pontes são mais finos que isso)
  const r = Math.max(2, Math.round(ch * 0.8));
  mask = dilate(erode(mask, w, h, r), w, h, r);
  // só o pedaço que tem o texto
  const tx = Math.round((text.x0 + text.x1) / 2) - x0, ty = Math.round((text.y0 + text.y1) / 2) - y0;
  mask = keepComponentNear(mask, w, h, tx, ty);
  if (!mask) return null;
  // traço do balão (o contorno preto fica do lado de fora da mancha)
  // Com a imagem: cresce só por cima da tinta escura (o traço) e mais 1 px de
  // antisserrilhado; assim não vem anel da cor do fundo em volta do balão.
  // Sem a imagem (testes): engorda por um raio fixo.
  // Espessura do traço medida no próprio balão: de cada ponto da borda, anda
  // para fora contando pixels escuros. A mediana dessas corridas é o traço.
  // Engorda por igual (contorno liso), com tudo do traço e sem anel de fundo.
  const tmax = Math.max(4, Math.round(ch * 0.7));
  // (máscara da IA já vem com o traço: não engorda)
  if (stroke) {
    const t = ink ? strokeWidth(mask, w, h, (x, y) => ink(x + x0, y + y0), tmax, same && ((a, b, c, d) => same(a + x0, b + y0, c + x0, d + y0))) : Math.max(2, Math.round(ch * 0.45));
    mask = dilateRound(mask, w, h, t);
  }
  const pts = traceOutline(mask, w, h);
  if (!pts || pts.length < 4) return null;
  let simple = simplifyClosed(pts, 0.8);
  // balão quase convexo (o oval comum): usa o contorno convexo, liso, sem as
  // mordidas do rabicho cortado nem dentes do traço. Nuvem, grito e balões
  // emendados não são convexos e ficam com o contorno seguido.
  const hull = convexHull(simple);
  if (polyArea(simple) / Math.max(1, polyArea(hull)) > 0.93) simple = hull;
  // legenda (caixa retangular): cantos retos, sem arredondar
  let bx = Infinity, by = Infinity, ex = -Infinity, ey = -Infinity;
  for (const [x, y] of simple) { bx = Math.min(bx, x); by = Math.min(by, y); ex = Math.max(ex, x); ey = Math.max(ey, y); }
  // (oval ocupa ~79% da caixa; balão pendurado na borda do quadro, ~90%;
  // legenda, quase 100%)
  if (polyArea(simple) / Math.max(1, (ex - bx) * (ey - by)) > 0.95) simple = [[bx, by], [ex, by], [ex, ey], [bx, ey]];
  else simple = chaikin(simple);
  return simple.map(([x, y]) => [x + x0, y + y0]);
}

// mediana das corridas de pixels escuros para fora da mancha.
// Corrida que não termina até tmax é fundo escuro, não traço: não conta.
// same(x1,y1,x2,y2): mesma tinta? (traço preto seguido de fundo vermelho escuro
// não é um traço grosso: a corrida para quando a cor muda)
function strokeWidth(mask, w, h, dark, tmax, same = null) {
  const runs = [];
  let open = 0;
  for (let y = 1; y < h - 1; y += 1) for (let x = 1; x < w - 1; x += 1) {
    const i = y * w + x;
    if (!mask[i]) continue;
    let dx = 0, dy = 0;
    if (!mask[i - 1]) dx--; if (!mask[i + 1]) dx++; if (!mask[i - w]) dy--; if (!mask[i + w]) dy++;
    if (!dx && !dy) continue;
    if ((x + y) % 3) continue; // amostra
    let run = 0, gap = 0, ended = false, fx = -1, fy = -1;
    for (let k = 1; k <= tmax + 2; k++) {
      const xx = x + dx * k, yy = y + dy * k;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) break;
      if (dark(xx, yy) && (run === 0 || !same || same(fx, fy, xx, yy))) { if (!run) { fx = xx; fy = yy; } run++; gap = 0; }
      else if (run === 0 && gap < 1) gap++; // 1 px claro de serrilhado antes do traço
      else { ended = true; break; }
      if (run > tmax) break;
    }
    if (ended || run === 0) runs.push(run); else open++;
  }
  if (!runs.length) return 2;
  runs.sort((a, b) => a - b);
  const med = runs[runs.length >> 1];
  return Math.max(1, Math.min(tmax, med));
}

// cresce a máscara pelos pixels de tinta (traço), até r px
function growInk(mask, w, h, ink, r) {
  const res = mask.slice();
  let front = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!mask[i]) continue;
    if ((x > 0 && !mask[i - 1]) || (x < w - 1 && !mask[i + 1]) || (y > 0 && !mask[i - w]) || (y < h - 1 && !mask[i + w])) front.push(i);
  }
  for (let step = 0; step < r && front.length; step++) {
    const next = [];
    for (const i of front) {
      const x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (res[j] || !ink(xx, yy)) continue;
        res[j] = 1; next.push(j);
      }
    }
    front = next;
  }
  return res;
}

function fillHoles(mask, w, h) {
  const ext = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const push = (i) => { if (!mask[i] && !ext[i]) { ext[i] = 1; stack[sp++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (sp) {
    const i = stack[--sp];
    const x = i % w, y = (i / w) | 0;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
  for (let i = 0; i < w * h; i++) if (!ext[i]) mask[i] = 1;
}

// dilatação/erosão quadradas, separáveis (rápidas)
function dilate(m, w, h, r) {
  const tmp = new Uint8Array(w * h), res = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -1e9;
    for (let x = 0; x < w; x++) { if (m[y * w + x]) last = x; if (x - last <= r) tmp[y * w + x] = 1; }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) { if (m[y * w + x]) last = x; if (last - x <= r) tmp[y * w + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; if (y - last <= r) res[y * w + x] = 1; }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= r) res[y * w + x] = 1; }
  }
  return res;
}
function erode(m, w, h, r) {
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) inv[i] = m[i] ? 0 : 1;
  const d = dilate(inv, w, h, r);
  for (let i = 0; i < w * h; i++) d[i] = d[i] ? 0 : 1;
  return d;
}
// dilatação com disco (borda redonda, para o traço acompanhar a curva)
function dilateRound(m, w, h, r) {
  const res = new Uint8Array(w * h);
  const offs = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + r) offs.push([dx, dy]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!m[y * w + x]) continue;
    // só pixels de borda espalham (o miolo já está marcado)
    const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !m[y * w + x - 1] || !m[y * w + x + 1] || !m[(y - 1) * w + x] || !m[(y + 1) * w + x];
    res[y * w + x] = 1;
    if (!edge) continue;
    for (const [dx, dy] of offs) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) res[yy * w + xx] = 1;
    }
  }
  return res;
}

function keepComponentNear(mask, w, h, tx, ty) {
  const lab = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let best = 0, bestScore = -1, next = 1;
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || lab[s]) continue;
    let sp = 0, area = 0, hit = 0;
    stack[sp++] = s; lab[s] = next;
    while (sp) {
      const i = stack[--sp];
      const x = i % w, y = (i / w) | 0;
      area++;
      if (Math.abs(x - tx) <= 2 && Math.abs(y - ty) <= 2) hit = 1;
      if (x > 0 && mask[i - 1] && !lab[i - 1]) { lab[i - 1] = next; stack[sp++] = i - 1; }
      if (x < w - 1 && mask[i + 1] && !lab[i + 1]) { lab[i + 1] = next; stack[sp++] = i + 1; }
      if (y > 0 && mask[i - w] && !lab[i - w]) { lab[i - w] = next; stack[sp++] = i - w; }
      if (y < h - 1 && mask[i + w] && !lab[i + w]) { lab[i + w] = next; stack[sp++] = i + w; }
    }
    const score = area + hit * 1e9;
    if (score > bestScore) { bestScore = score; best = next; }
    next++;
  }
  if (!best) return null;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (lab[i] === best) out[i] = 1;
  return out;
}

// Segue a borda: arestas entre pixel dentro e fora, orientadas com o dentro à
// direita, encadeadas num laço. Os pontos ficam nos cantos dos pixels, então o
// polígono cobre a máscara inteira. Devolve o laço mais longo (a borda externa).
function traceOutline(mask, w, h) {
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  const W1 = w + 1;
  const next = new Map(); // vértice -> [vértices seguintes]
  const add = (ax, ay, bx, by) => {
    const k = ay * W1 + ax, v = by * W1 + bx;
    const l = next.get(k);
    if (l) l.push(v); else next.set(k, [v]);
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!at(x, y)) continue;
    if (!at(x, y - 1)) add(x, y, x + 1, y);
    if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!at(x - 1, y)) add(x, y + 1, x, y);
  }
  let best = null;
  for (const start of next.keys()) {
    if (!next.get(start)?.length) continue;
    const loop = [];
    let k = start, guard = 0;
    while (guard++ < 1e6) {
      const l = next.get(k);
      if (!l || !l.length) break;
      const v = l.pop();
      loop.push([k % W1, (k / W1) | 0]);
      k = v;
      if (k === start) break;
    }
    if (!best || loop.length > best.length) best = loop;
  }
  if (!best) return null;
  // tira pontos do meio de trechos retos (sobram os cantos)
  const out = [];
  for (let i = 0; i < best.length; i++) {
    const p = best[(i + best.length - 1) % best.length], c = best[i], n = best[(i + 1) % best.length];
    if ((p[0] === c[0] && c[0] === n[0]) || (p[1] === c[1] && c[1] === n[1])) continue;
    out.push(c);
  }
  return out;
}

// Douglas-Peucker num polígono fechado
function simplifyClosed(pts, eps) {
  if (pts.length < 8) return pts;
  // corta no ponto mais distante do primeiro, simplifica as duas metades
  let far = 0, fd = -1;
  for (let i = 1; i < pts.length; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const a = dp(pts.slice(0, far + 1), eps), b = dp([...pts.slice(far), pts[0]], eps);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}
function dp(pts, eps) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  let idx = 0, md = -1;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
    if (d > md) { md = d; idx = i; }
  }
  if (md <= eps) return [pts[0], pts[pts.length - 1]];
  const l = dp(pts.slice(0, idx + 1), eps), r = dp(pts.slice(idx), eps);
  return [...l.slice(0, -1), ...r];
}

// uma passada de Chaikin: arredonda os degraus que sobraram
function chaikin(pts) {
  if (pts.length < 3) return pts;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  return out;
}

function polyArea(p) {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]);
  return Math.abs(a / 2);
}
function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
