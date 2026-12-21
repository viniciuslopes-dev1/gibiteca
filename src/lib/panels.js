// Quadros da página.
//
// Ideia (a mesma de leitores como o Kumiko): o "papel" da página (calha branca
// ou preta) é a cor que encosta na borda e se espalha por entre os quadros.
// Tudo que não é papel são quadros. Então:
//  1. descobre a cor do papel pela borda da página;
//  2. pinta o papel a partir da borda (passa pelas calhas, retas ou tortas);
//  3. o resto vira manchas; balões que cruzam a calha são tirados antes, para
//     não grudar dois quadros, e uma erosão leve corta pontes finas;
//  4. cada mancha grande é um quadro (caixa); caixas quase iguais se juntam.
// Página sem calha (splash) vira um quadro só. Puro, para worker e testes.

export function findPanelBoxes(rgba, W, H, balloons = []) {
  const N = W * H;
  // cor do papel: a da borda; se a arte sangra até a borda, branco ou preto,
  // o que tiver mais linhas/colunas inteiras (calhas retas) na página
  const paper = borderColor(rgba, W, H) || gutterColor(rgba, W, H);
  if (!paper) return [{ x: 0, y: 0, w: 1, h: 1 }];
  const near = (i) => {
    const j = i * 4;
    return Math.abs(rgba[j] - paper.r) <= 40 && Math.abs(rgba[j + 1] - paper.g) <= 40 && Math.abs(rgba[j + 2] - paper.b) <= 40;
  };
  const nearXY = (x, y) => near(y * W + x);
  // balões fora: tratados como papel (podem estar por cima da calha)
  const isBalloon = new Uint8Array(N);
  for (const b of balloons) {
    for (let y = Math.max(0, b.y0 | 0); y < Math.min(H, Math.ceil(b.y1)); y++)
      for (let x = Math.max(0, b.x0 | 0); x < Math.min(W, Math.ceil(b.x1)); x++) isBalloon[y * W + x] = 1;
  }
  const bg = new Uint8Array(N);
  const stack = new Int32Array(N);
  let sp = 0;
  const push = (i) => { if (!bg[i] && (near(i) || isBalloon[i])) { bg[i] = 1; stack[sp++] = i; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  // calhas retas no meio da página também são papel (quando a borda é arte)
  for (let y = 0; y < H; y++) if (lineClear(nearXY, 0, W, y, true, 0.97)) for (let x = 0; x < W; x++) push(y * W + x);
  for (let x = 0; x < W; x++) if (lineClear(nearXY, 0, H, x, false, 0.97)) for (let y = 0; y < H; y++) push(y * W + x);
  while (sp) {
    const i = stack[--sp];
    const x = i % W, y = (i / W) | 0;
    if (x > 0) push(i - 1);
    if (x < W - 1) push(i + 1);
    if (y > 0) push(i - W);
    if (y < H - 1) push(i + W);
  }
  // quase nada de papel: página sem calhas
  let paperCount = 0;
  for (let i = 0; i < N; i++) paperCount += bg[i];
  if (paperCount < N * 0.015) return [{ x: 0, y: 0, w: 1, h: 1 }];

  // erosão leve do que não é papel (corta pontes de 1-2 px entre quadros)
  const r = Math.max(1, Math.round(Math.min(W, H) * 0.003));
  const fg = erodeNot(bg, W, H, r);
  const comps = components(fg, W, H, stack);
  const minA = N * 0.012;
  let boxes = comps
    .filter((c) => c.area >= minA && (c.x1 - c.x0) > W * 0.06 && (c.y1 - c.y0) > H * 0.04)
    .map((c) => ({ x0: Math.max(0, c.x0 - r), y0: Math.max(0, c.y0 - r), x1: Math.min(W, c.x1 + 1 + r), y1: Math.min(H, c.y1 + 1 + r) }));
  // mancha que juntou quadros (arte encostada na calha): corta nas calhas retas
  boxes = boxes.flatMap((b) => splitStraight(nearXY, b, W, H, 0));
  // caixas que se sobrepõem muito são o mesmo quadro (arte clara vazou o papel
  // para dentro do quadro e partiu ele); inserção pequena dentro de outro fica
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < boxes.length && !merged; i++) for (let j = i + 1; j < boxes.length && !merged; j++) {
      const a = boxes[i], b = boxes[j];
      if (overlap(a, b) > 0.2 * Math.min(area(a), area(b))) {
        boxes[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
        boxes.splice(j, 1);
        merged = true;
      }
    }
  }
  boxes = boxes.filter((b) => area(b) >= minA);
  if (!boxes.length) return [{ x: 0, y: 0, w: 1, h: 1 }];
  return boxes.map((b) => ({ x: b.x0 / W, y: b.y0 / H, w: (b.x1 - b.x0) / W, h: (b.y1 - b.y0) / H }));
}

// linha (ou coluna) quase toda papel
function lineClear(nearXY, a, b, k, horizontal, frac) {
  let bad = 0;
  const lim = (b - a) * (1 - frac);
  for (let t = a; t < b; t++) if (!(horizontal ? nearXY(t, k) : nearXY(k, t)) && ++bad > lim) return false;
  return true;
}

// corte recursivo nas calhas retas dentro de uma caixa
function splitStraight(nearXY, b, W, H, depth) {
  if (depth > 5) return [b];
  for (const horizontal of [true, false]) {
    const [a0, a1] = horizontal ? [b.y0, b.y1] : [b.x0, b.x1];
    const [c0, c1] = horizontal ? [b.x0, b.x1] : [b.y0, b.y1];
    const segs = [];
    let start = -1;
    for (let k = a0; k < a1; k++) {
      const clear = lineClear(nearXY, c0, c1, k, horizontal, 0.98);
      if (!clear && start < 0) start = k;
      if (clear && start >= 0) { segs.push([start, k]); start = -1; }
    }
    if (start >= 0) segs.push([start, a1]);
    const min = (horizontal ? H : W) * 0.05;
    const big = segs.filter(([p, q]) => q - p >= min);
    // calha de verdade é fina; faixa branca larga é fundo claro da arte
    const maxGap = Math.max(8, (horizontal ? H : W) * 0.035);
    const thin = big.every((sg, i) => i === 0 || sg[0] - big[i - 1][1] <= maxGap);
    if (big.length > 1 && thin) {
      return big.flatMap(([p, q]) => splitStraight(nearXY, horizontal ? { ...b, y0: p, y1: q } : { ...b, x0: p, x1: q }, W, H, depth + 1));
    }
  }
  // calha parcial: uma fileira de quadros encostada num quadro grande sem
  // calha entre os dois (a arte do grande sangra até a fileira). As calhas
  // verticais da fileira dizem onde ela começa: corta ali.
  const cut = partialCut(nearXY, b, W, H);
  if (cut) {
    const [p0, p1] = cut.horizontal ? [{ ...b, y1: cut.at }, { ...b, y0: cut.at }] : [{ ...b, x1: cut.at }, { ...b, x0: cut.at }];
    return [...splitStraight(nearXY, p0, W, H, depth + 1), ...splitStraight(nearXY, p1, W, H, depth + 1)];
  }
  return [b];
}

// procura calhas que partem de uma borda da caixa e param no meio dela
function partialCut(nearXY, b, W, H) {
  const opts = [];
  for (const horizontal of [true, false]) {
    // horizontal = corte horizontal, achado por calhas verticais (colunas)
    const [l0, l1] = horizontal ? [b.x0, b.x1] : [b.y0, b.y1]; // onde ficam as calhas
    const [r0, r1] = horizontal ? [b.y0, b.y1] : [b.x0, b.x1]; // ao longo delas
    const span = r1 - r0, size = l1 - l0;
    const minRun = (horizontal ? H : W) * 0.12;
    const clear = (k, t) => (horizontal ? nearXY(k, t) : nearXY(t, k));
    for (const fromEnd of [true, false]) {
      const tops = [];
      let gutterStart = -1, gutterTop = 0;
      for (let k = l0 + Math.round(size * 0.08); k < l1 - Math.round(size * 0.08); k++) {
        let t = fromEnd ? r1 - 1 : r0;
        const stop = fromEnd ? r0 : r1 - 1;
        // tolera 2 px de arte (traço que encosta na calha)
        let miss = 0, last = t;
        while (t !== stop) {
          if (clear(k, t)) { miss = 0; last = t; } else if (++miss > 2) break;
          t += fromEnd ? -1 : 1;
        }
        const run = Math.abs(last - (fromEnd ? r1 - 1 : r0));
        const ok = run >= minRun && run <= span * 0.8;
        if (ok) {
          if (gutterStart < 0) { gutterStart = k; gutterTop = last; }
          else gutterTop = fromEnd ? Math.min(gutterTop, last) : Math.max(gutterTop, last);
        } else if (gutterStart >= 0) {
          // calha fina (balão branco ou fundo claro é largo)
          const gw = k - gutterStart;
          if (gw >= 2 && gw <= Math.max(8, size * 0.035)) tops.push(gutterTop);
          gutterStart = -1;
        }
      }
      if (!tops.length) continue;
      // calhas da fileira precisam concordar onde ela começa: a maioria
      let at = 0, agree = 0;
      for (const t of tops) {
        const n = tops.filter((v) => Math.abs(v - t) <= span * 0.03).length;
        if (n > agree) { agree = n; at = t; }
      }
      if (agree < Math.max(1, Math.ceil(tops.length * 0.6))) continue;
      const edge = fromEnd ? at - 1 : at + 1;
      const minPart = (horizontal ? H : W) * 0.08;
      if (edge - r0 < minPart || r1 - edge < minPart) continue;
      opts.push({ horizontal, at: edge, n: agree });
    }
  }
  if (!opts.length) return null;
  opts.sort((a, c) => c.n - a.n);
  return opts[0];
}

function gutterColor(rgba, W, H) {
  let best = null, bestN = 0;
  for (const c of [{ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 }]) {
    const nearXY = (x, y) => { const j = (y * W + x) * 4; return Math.abs(rgba[j] - c.r) <= 40 && Math.abs(rgba[j + 1] - c.g) <= 40 && Math.abs(rgba[j + 2] - c.b) <= 40; };
    let n = 0;
    for (let y = 0; y < H; y += 2) if (lineClear(nearXY, 0, W, y, true, 0.97)) n++;
    for (let x = 0; x < W; x += 2) if (lineClear(nearXY, 0, H, x, false, 0.97)) n++;
    if (n > bestN) { bestN = n; best = c; }
  }
  return bestN >= 2 ? best : null;
}

const area = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
function overlap(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
}

// cor da borda da página: precisa ser bem uniforme (calha), senão é arte sangrando
function borderColor(rgba, W, H) {
  const hist = new Map();
  let n = 0;
  const add = (x, y) => {
    const j = (y * W + x) * 4;
    const k = ((rgba[j] >> 5) << 6) | ((rgba[j + 1] >> 5) << 3) | (rgba[j + 2] >> 5);
    hist.set(k, (hist.get(k) || 0) + 1);
    n++;
  };
  for (let x = 0; x < W; x += 2) { add(x, 1); add(x, H - 2); }
  for (let y = 0; y < H; y += 2) { add(1, y); add(W - 2, y); }
  let best = 0, bk = 0;
  for (const [k, v] of hist) if (v > best) { best = v; bk = k; }
  if (best < n * 0.25) return null;
  return { r: (bk >> 6) * 32 + 16, g: ((bk >> 3) & 7) * 32 + 16, b: (bk & 7) * 32 + 16 };
}

function erodeNot(bg, W, H, r) {
  // fg = não papel, encolhido r (quadrado separável)
  const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    let last = -1e9;
    for (let x = 0; x < W; x++) { if (bg[y * W + x]) last = x; if (x - last <= r) tmp[y * W + x] = 1; }
    last = 1e9;
    for (let x = W - 1; x >= 0; x--) { if (bg[y * W + x]) last = x; if (last - x <= r) tmp[y * W + x] = 1; }
  }
  for (let x = 0; x < W; x++) {
    let last = -1e9;
    for (let y = 0; y < H; y++) { if (tmp[y * W + x]) last = y; if (y - last <= r) out[y * W + x] = 1; }
    last = 1e9;
    for (let y = H - 1; y >= 0; y--) { if (tmp[y * W + x]) last = y; if (last - y <= r) out[y * W + x] = 1; }
  }
  for (let i = 0; i < W * H; i++) out[i] = out[i] ? 0 : 1;
  return out;
}

function components(mask, W, H, stack) {
  const lab = new Int32Array(W * H);
  const comps = [];
  let next = 1;
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || lab[s]) continue;
    const c = { area: 0, x0: W, y0: H, x1: 0, y1: 0 };
    let sp = 0;
    stack[sp++] = s; lab[s] = next;
    while (sp) {
      const i = stack[--sp];
      const x = i % W, y = (i / W) | 0;
      c.area++;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      if (x > 0 && mask[i - 1] && !lab[i - 1]) { lab[i - 1] = next; stack[sp++] = i - 1; }
      if (x < W - 1 && mask[i + 1] && !lab[i + 1]) { lab[i + 1] = next; stack[sp++] = i + 1; }
      if (y > 0 && mask[i - W] && !lab[i - W]) { lab[i - W] = next; stack[sp++] = i - W; }
      if (y < H - 1 && mask[i + W] && !lab[i + W]) { lab[i + W] = next; stack[sp++] = i + W; }
    }
    comps.push(c);
    next++;
  }
  return comps;
}

// Ordem de leitura dos quadros: corte recursivo (XY-cut). Procura uma linha
// horizontal que não corta nenhum quadro (de cima para baixo); se não houver,
// uma vertical (esquerda->direita, ou o contrário em mangá).
export function orderPanels(panels, rtl) {
  const items = panels.map((p, i) => ({ ...p, i }));
  const out = [];
  (function cut(list) {
    if (list.length <= 1) { out.push(...list); return; }
    for (const axis of ['y', 'x']) {
      const size = axis === 'y' ? 'h' : 'w';
      const sorted = [...list].sort((a, b) => a[axis] - b[axis]);
      const groups = [];
      let cur = [], end = -Infinity;
      for (const p of sorted) {
        // tolera 3% de sobreposição (calhas tortas)
        if (cur.length && p[axis] >= end - 0.03) { groups.push(cur); cur = []; end = -Infinity; }
        cur.push(p);
        end = Math.max(end, p[axis] + p[size]);
      }
      groups.push(cur);
      if (groups.length > 1) {
        if (axis === 'x' && rtl) groups.reverse();
        groups.forEach(cut);
        return;
      }
    }
    // sem corte limpo: de cima para baixo, depois na direção de leitura
    list.sort((a, b) => (Math.abs(a.y - b.y) > 0.05 ? a.y - b.y : rtl ? b.x - a.x : a.x - b.x));
    out.push(...list);
  })(items);
  return out;
}
