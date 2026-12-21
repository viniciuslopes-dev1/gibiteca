// Balões a partir das linhas de texto.
//
// O detector de texto (IA) diz onde há letras. Daqui para frente é geometria:
//  1. junta as linhas em blocos (parágrafos do mesmo balão);
//  2. descobre a cor de fundo do bloco (o "papel" do balão: branco, amarelo,
//     magenta de recordatório…);
//  3. pinta a partir do fundo do bloco, com tolerância de cor, até bater no
//     contorno: a mancha pintada é o balão;
//  4. blocos que caem na mesma mancha são o mesmo balão, a não ser que a mancha
//     tenha um "pescoço" (dois balões colados), aí separa;
//  5. texto sem fundo liso (onomatopeia, título no meio da arte) vira caixa só
//     em volta do texto, e onomatopeia grande e solta é descartada.
// Tudo puro (sem DOM), para rodar no worker e nos testes.
import { balloonPolygon } from './balloonOutline.js';

// ---------- pós-processamento do DB (mapa de probabilidade -> linhas) ----------
// prob: Float32Array w*h (0..1). Devolve caixas no espaço do mapa.
export function dbBoxes(prob, w, h, { thresh = 0.3, boxThresh = 0.5, unclip = 1.6, minSize = 3 } = {}) {
  const N = w * h;
  const bin = new Uint8Array(N);
  for (let i = 0; i < N; i++) bin[i] = prob[i] > thresh ? 1 : 0;
  // dilatação 2x2 (como o PaddleOCR com use_dilation)
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (bin[i] === 1) continue;
    if ((x > 0 && bin[i - 1] === 1) || (y > 0 && bin[i - w] === 1) || (x > 0 && y > 0 && bin[i - w - 1] === 1)) bin[i] = 2;
  }
  const lab = new Int32Array(N);
  const stack = new Int32Array(N);
  const out = [];
  let next = 1;
  for (let s = 0; s < N; s++) {
    if (!bin[s] || lab[s]) continue;
    let sp = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, sum = 0, n = 0;
    stack[sp++] = s; lab[s] = next;
    while (sp) {
      const i = stack[--sp];
      const x = i % w, y = (i / w) | 0;
      sum += prob[i]; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && bin[i - 1] && !lab[i - 1]) { lab[i - 1] = next; stack[sp++] = i - 1; }
      if (x < w - 1 && bin[i + 1] && !lab[i + 1]) { lab[i + 1] = next; stack[sp++] = i + 1; }
      if (y > 0 && bin[i - w] && !lab[i - w]) { lab[i - w] = next; stack[sp++] = i - w; }
      if (y < h - 1 && bin[i + w] && !lab[i + w]) { lab[i + w] = next; stack[sp++] = i + w; }
    }
    next++;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.min(bw, bh) < minSize) continue;
    const score = sum / n;
    if (score < boxThresh) continue;
    // "unclip": o DB encolhe o texto; devolve a margem
    const d = (bw * bh * unclip) / (2 * (bw + bh));
    out.push({ x0: Math.max(0, x0 - d), y0: Math.max(0, y0 - d), x1: Math.min(w, x1 + 1 + d), y1: Math.min(h, y1 + 1 + d), cy0: y0, cy1: y1 + 1, score });
  }
  return out;
}

// ---------- linhas -> blocos ----------
// apart(A, B): opcional, true quando há contorno/cor diferente entre as linhas
export function groupLines(lines, apart = () => false) {
  const L = lines.map((l) => {
    const cy0 = l.cy0 ?? l.y0 + (l.y1 - l.y0) * 0.3, cy1 = l.cy1 ?? l.y1 - (l.y1 - l.y0) * 0.3;
    return { ...l, h: l.y1 - l.y0, w: l.x1 - l.x0, cx: (l.x0 + l.x1) / 2, cy0, cy1, ch: cy1 - cy0 };
  });
  const parent = L.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const order = L.map((_, i) => i).sort((a, b) => L[a].y0 - L[b].y0);
  for (let a = 0; a < order.length; a++) {
    const A = L[order[a]];
    for (let b = a + 1; b < order.length; b++) {
      const B = L[order[b]];
      if (B.y0 > A.y1 + Math.max(A.h, B.h)) break;
      const hr = A.h / B.h;
      if (hr > 2.8 || hr < 0.36) continue; // 2 linhas coladas viram 1 caixa no DB
      // o DB devolve a linha "inchada": compara os miolos (altura real das letras)
      const lh = (A.ch + B.ch) / 2;
      const gap = B.cy0 - A.cy1; // < 0 = se sobrepõem
      if (gap > lh * 1.25) continue;
      const ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
      const centered = Math.abs(A.cx - B.cx) < Math.max(A.w, B.w) * 0.35;
      if (gap < -lh * 0.5) {
        // na mesma altura: pedaços da mesma linha (detector quebrou a linha)
        const hgap = Math.max(A.x0, B.x0) - Math.min(A.x1, B.x1);
        if (hgap > lh * 2) continue;
      } else if (ox < Math.min(A.w, B.w) * 0.3 && !centered) continue;
      if (apart(A, B)) continue;
      parent[find(order[b])] = find(order[a]);
    }
  }
  const blocks = new Map();
  L.forEach((l, i) => {
    const r = find(i);
    if (!blocks.has(r)) blocks.set(r, { x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, lines: [] });
    const b = blocks.get(r);
    b.x0 = Math.min(b.x0, l.x0); b.y0 = Math.min(b.y0, l.y0); b.x1 = Math.max(b.x1, l.x1); b.y1 = Math.max(b.y1, l.y1);
    b.lines.push(l);
  });
  return [...blocks.values()].map((b) => {
    const hs = b.lines.map((l) => l.h).sort((p, q) => p - q);
    return { ...b, lh: hs[hs.length >> 1] };
  });
}

// ---------- blocos -> balões ----------
// rgba: Uint8ClampedArray W*H*4; lines em pixels da página.
export function balloonsFromLines(rgba, W, H, lines) {
  if (!lines.length) return [];
  for (const l of lines) {
    l.core = coreOf(l);
    l.bg = dominantColor(rgba, W, Math.max(0, l.x0 | 0), Math.max(0, l.y0 | 0), Math.min(W - 1, Math.ceil(l.x1)), Math.min(H - 1, Math.ceil(l.y1)), [l.core]);
  }
  const blocks = groupLines(lines, (A, B) => linesApart(rgba, W, H, A, B));
  const allH = lines.map((l) => l.y1 - l.y0).sort((a, b) => a - b);
  const medH = allH[allH.length >> 1];
  // altura real das letras: onomatopeia (KATHOOM!, THWAM) é bem maior que o texto
  const coreH = (l) => (l.cy1 ?? l.y1) - (l.cy0 ?? l.y0);
  const allC = lines.map(coreH).sort((a, b) => a - b);
  const sfxH = Math.min(Math.max(allC[Math.floor(allC.length * 0.25)] * 2.3, H * 0.025), H * 0.035); // quartil: com poucas linhas a mediana pode ser a própria onomatopeia

  const N = W * H;
  const owner = new Int32Array(N).fill(-1); // mancha (região pintada) de cada pixel
  const stack = new Int32Array(N);
  const regions = []; // {blocks:[], x0,y0,x1,y1, area, leaked, bg}

  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi];
    const bx0 = Math.max(0, Math.floor(b.x0)), by0 = Math.max(0, Math.floor(b.y0));
    const bx1 = Math.min(W - 1, Math.ceil(b.x1)), by1 = Math.min(H - 1, Math.ceil(b.y1));
    b.bg = dominantColor(rgba, W, bx0, by0, bx1, by1, b.lines.map((l) => l.core));
    // já pintado por outro bloco? então é o mesmo balão
    const shared = new Map();
    let seeds = 0;
    for (let y = by0; y <= by1; y += 2) for (let x = bx0; x <= bx1; x += 2) {
      const i = y * W + x;
      if (!near(rgba, i, b.bg, 34)) continue;
      seeds++;
      if (owner[i] >= 0) shared.set(owner[i], (shared.get(owner[i]) || 0) + 1);
    }
    if (shared.size) {
      const [rid, cnt] = [...shared.entries()].sort((p, q) => q[1] - p[1])[0];
      if (cnt > seeds * 0.3) { regions[rid].blocks.push(b); continue; }
    }
    if (b.bg.share < 0.3) { regions.push(openRegion(b)); continue; }
    // janela de busca: o balão abraça o texto com folga de algumas linhas
    const m = Math.max(b.lh * 3, (b.x1 - b.x0) * 0.8, (b.y1 - b.y0) * 1.1);
    const wx0 = Math.max(0, Math.floor(b.x0 - m)), wy0 = Math.max(0, Math.floor(b.y0 - m));
    const wx1 = Math.min(W - 1, Math.ceil(b.x1 + m)), wy1 = Math.min(H - 1, Math.ceil(b.y1 + m));
    const rid = regions.length;
    const perim = 2 * (wx1 - wx0 + wy1 - wy0);
    const touchesPageEdge = wx0 === 0 || wy0 === 0 || wx1 === W - 1 || wy1 === H - 1;
    const flood = (tol) => {
      let sp = 0, area = 0, x0 = W, y0 = H, x1 = 0, y1 = 0, edge = 0;
      for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
        const i = y * W + x;
        if (owner[i] < 0 && near(rgba, i, b.bg, tol)) { owner[i] = rid; stack[sp++] = i; }
      }
      while (sp) {
        const i = stack[--sp];
        const x = i % W, y = (i / W) | 0;
        area++;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x === wx0 || x === wx1 || y === wy0 || y === wy1) { edge++; continue; }
        if (owner[i - 1] < 0 && near(rgba, i - 1, b.bg, tol)) { owner[i - 1] = rid; stack[sp++] = i - 1; }
        if (owner[i + 1] < 0 && near(rgba, i + 1, b.bg, tol)) { owner[i + 1] = rid; stack[sp++] = i + 1; }
        if (owner[i - W] < 0 && near(rgba, i - W, b.bg, tol)) { owner[i - W] = rid; stack[sp++] = i - W; }
        if (owner[i + W] < 0 && near(rgba, i + W, b.bg, tol)) { owner[i + W] = rid; stack[sp++] = i + W; }
      }
      // vazou pela janela (texto solto na arte, balão aberto)?
      const leaked = edge > perim * (touchesPageEdge ? 0.25 : 0.06);
      // devolve os pixels para não grudar blocos vizinhos por engano
      if (leaked) clearRegion(owner, W, rid, x0, y0, x1, y1);
      return { leaked, area, x0, y0, x1, y1 };
    };
    // tolerância apertada: o fundo do quadro pode ser quase branco; se vazar
    // (brilho, degradê encostado no balão), tenta de novo mais apertado
    let f = flood(b.bg.flat ? 24 : 30);
    if (f.leaked) f = flood(12);
    if (f.leaked) { regions.push(openRegion(b)); continue; }
    const { area, x0, y0, x1, y1 } = f;
    regions.push({ blocks: [b], x0, y0, x1: x1 + 1, y1: y1 + 1, area, leaked: false, rid });
  }

  const out = [];
  for (const r of regions) {
    if (r.leaked) {
      for (const b of r.blocks) out.push(finalize(padBox(b), [b], true));
      continue;
    }
    // vários blocos na mesma mancha: um balão com parágrafos, ou balões colados?
    const parts = r.blocks.length === 1 ? [{ box: r, blocks: r.blocks }] : splitRegion(owner, W, r);
    for (const part of parts) {
      // com vários balões na mesma mancha, cada pixel pertence ao bloco mais perto
      const mine = parts.length > 1 ? nearestIn(r.blocks, part.blocks) : null;
      const box = grow(owner, W, r.rid, part.box, part.blocks, mine);
      // balão é cheio: a mancha ocupa boa parte da caixa (fora as letras).
      // Mancha rala = textura da arte que por acaso tem a cor do fundo.
      if (fillRatio(owner, W, r.rid, box, part.blocks) < 0.55) for (const b of part.blocks) out.push(finalize(padBox(b), [b], true));
      else out.push({ ...finalize(box, part.blocks, false), rid: r.rid, mine });
    }
  }

  // descarta onomatopeia: texto grande, solto na arte, curto
  const kept = out.filter((o) => {
    const ls0 = o.blocks.flatMap((b) => b.lines);
    if (ls0.length <= 2 && ls0.every((l) => coreH(l) > sfxH)) return false;
    if (!o.open) return true;
    // texto solto na arte precisa de mais certeza do detector
    const ls = o.blocks.flatMap((b) => b.lines);
    if (ls.reduce((t, l) => t + (l.score ?? 1), 0) / ls.length < 0.68) return false;
    const lh = Math.max(...o.blocks.map((b) => b.lh));
    if (lh > medH * 1.9) return false;
    const nLines = o.blocks.reduce((s, b) => s + b.lines.length, 0);
    const wTxt = o.x1 - o.x0;
    if (nLines === 1 && wTxt < lh * 2.2) return false; // 1 ou 2 letras soltas
    return true;
  });

  // texto solto em linhas que se encostam (título em duas linhas): uma caixa só
  for (let i = 0; i < kept.length; i++) {
    const a = kept[i];
    if (!a.open) continue;
    for (let j = i + 1; j < kept.length; j++) {
      const b = kept[j];
      if (!b.open) continue;
      const ix = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), iy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (ix <= 0 || iy <= 0 || ix * iy < Math.min(area(a), area(b)) * 0.2) continue;
      a.x0 = Math.min(a.x0, b.x0); a.y0 = Math.min(a.y0, b.y0); a.x1 = Math.max(a.x1, b.x1); a.y1 = Math.max(a.y1, b.y1);
      a.blocks = [...a.blocks, ...b.blocks];
      kept.splice(j, 1);
      j = i;
    }
  }

  // caixas contidas em outras (balão dentro de balão = mesmo balão)
  // (só para texto solto: cada balão fechado veio do seu próprio texto)
  const res = kept.filter((a, i) => !(a.open && kept.some((b, j) => j !== i && inside(a, b) && (area(b) > area(a) || j < i))));
  const groups = chainGroups(res);
  // contorno exato de cada balão fechado (o leitor recorta por ele)
  for (const o of res) {
    if (o.open || o.rid == null) continue;
    const ls = o.blocks.flatMap((b) => b.lines);
    const ch = ls.reduce((t, l) => t + (l.cy1 ?? l.y1) - (l.cy0 ?? l.y0), 0) / Math.max(1, ls.length);
    const text = { x0: Math.min(...o.blocks.map((b) => b.x0)), y0: Math.min(...o.blocks.map((b) => b.y0)), x1: Math.max(...o.blocks.map((b) => b.x1)), y1: Math.max(...o.blocks.map((b) => b.y1)) };
    const rid = o.rid, mine = o.mine;
    const cores = ls.map((l) => l.core).filter(Boolean);
    const poly = balloonPolygon((x, y) => owner[y * W + x] === rid && (!mine || mine(x, y)), W, H, o, text, ch, cores);
    if (!poly) continue;
    o.shape = poly;
    // a caixa passa a ser a do contorno (com o traço), sem perder o texto
    let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
    for (const [x, y] of poly) { px0 = Math.min(px0, x); py0 = Math.min(py0, y); px1 = Math.max(px1, x); py1 = Math.max(py1, y); }
    o.x0 = Math.max(0, Math.min(px0, text.x0)); o.y0 = Math.max(0, Math.min(py0, text.y0));
    o.x1 = Math.min(W, Math.max(px1, text.x1)); o.y1 = Math.min(H, Math.max(py1, text.y1));
  }
  const r5 = (v) => Math.round(v * 1e4) / 1e4;
  return res.map((o, i) => ({
    x: o.x0 / W, y: o.y0 / H, w: (o.x1 - o.x0) / W, h: (o.y1 - o.y0) / H,
    ...(o.open ? { open: true } : {}),
    ...(groups[i] != null ? { g: groups[i] } : {}),
    // contorno em coordenadas da página (0..1), [x, y, x, y, ...]
    ...(o.shape ? { s: o.shape.flatMap(([x, y]) => [r5(x / W), r5(y / H)]) } : {}),
  }));
}

// Duas linhas são de balões diferentes se o fundo muda de cor ou se entre elas
// passa um contorno (uma faixa de pixels que não são o fundo, quase de lado a lado).
function linesApart(rgba, W, H, A, B) {
  const a = A.bg, b = B.bg;
  if (Math.max(a.share, b.share) > 0.3 && Math.min(a.share, b.share) > 0.12 && Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) > 48) return true;
  // pinta o fundo a partir da linha de cima, só na faixa das duas linhas:
  // se não chega na de baixo, tem um contorno no meio (balões colados)
  const top = A.y0 < B.y0 ? A : B, bot = top === A ? B : A;
  // linhas quase coladas não têm espaço para um contorno entre elas
  if (bot.cy0 - top.cy1 < Math.min(top.ch, bot.ch) * 1.0) return false;
  const bg = a.share >= b.share ? a : b;
  if (bg.share < 0.25) return false;
  const x0 = Math.max(0, Math.floor(Math.min(A.x0, B.x0))), x1 = Math.min(W - 1, Math.ceil(Math.max(A.x1, B.x1)));
  const y0 = Math.max(0, Math.floor(top.y0)), y1 = Math.min(H - 1, Math.ceil(bot.y1));
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (w * h > 400000) return false;
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const yMid = Math.min(top.y1 - top.h * 0.25, bot.y0) - y0;
  for (let y = Math.max(0, Math.round(top.y0 + top.h * 0.25 - y0)); y <= yMid; y++) for (let x = Math.max(0, Math.round(top.x0 - x0)); x <= Math.min(w - 1, Math.round(top.x1 - x0)); x++) {
    const k = y * w + x;
    if (near(rgba, (y + y0) * W + x + x0, bg, 50)) { seen[k] = 1; stack[sp++] = k; }
  }
  const goalY = Math.round(bot.y0 + bot.h * 0.4 - y0), gx0 = bot.x0 - x0, gx1 = bot.x1 - x0;
  while (sp) {
    const k = stack[--sp];
    const x = k % w, y = (k / w) | 0;
    if (y >= goalY && x >= gx0 && x <= gx1) return false;
    const tryp = (kk, xx, yy) => {
      if (xx < 0 || yy < 0 || xx >= w || yy >= h || seen[kk]) return;
      seen[kk] = 1;
      if (near(rgba, (yy + y0) * W + xx + x0, bg, 50)) stack[sp++] = kk;
    };
    tryp(k - 1, x - 1, y); tryp(k + 1, x + 1, y); tryp(k - w, x, y - 1); tryp(k + w, x, y + 1);
  }
  return true;
}

// Cresce a caixa a partir do texto enquanto a borda ainda é "balão" em boa parte
// da largura: rabichos e vazamentos (canais finos) ficam de fora.
function nearestIn(all, group) {
  const set = new Set(group);
  return (x, y) => {
    let best = null, bd = Infinity;
    for (const b of all) {
      const dx = Math.max(b.x0 - x, 0, x - b.x1), dy = Math.max(b.y0 - y, 0, y - b.y1);
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = b; }
    }
    return set.has(best);
  };
}

function grow(owner, W, rid, lim, blocks, mine) {
  const ok = mine ? (i) => owner[i] === rid && mine(i % W, (i / W) | 0) : (i) => owner[i] === rid;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of blocks) { x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
  x0 = Math.max(Math.round(x0), lim.x0); y0 = Math.max(Math.round(y0), lim.y0);
  x1 = Math.min(Math.round(x1), lim.x1 - 1); y1 = Math.min(Math.round(y1), lim.y1 - 1);
  if (x1 <= x0 || y1 <= y0) return lim;
  const tw = x1 - x0, th = y1 - y0;
  const row = (y, a, b) => { let n = 0; for (let x = a; x <= b; x++) if (ok(y * W + x)) n++; return n; };
  const col = (x, a, b) => { let n = 0; for (let y = a; y <= b; y++) if (ok(y * W + x)) n++; return n; };
  for (let moved = true; moved;) {
    moved = false;
    if (y0 > lim.y0 && row(y0 - 1, x0, x1) >= tw * 0.25) { y0--; moved = true; }
    if (y1 < lim.y1 - 1 && row(y1 + 1, x0, x1) >= tw * 0.25) { y1++; moved = true; }
    if (x0 > lim.x0 && col(x0 - 1, y0, y1) >= th * 0.25) { x0--; moved = true; }
    if (x1 < lim.x1 - 1 && col(x1 + 1, y0, y1) >= th * 0.25) { x1++; moved = true; }
  }
  return { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

function fillRatio(owner, W, rid, box, blocks) {
  const cores = blocks.flatMap((b) => b.lines.map((l) => l.core));
  let n = 0, tot = 0;
  for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) {
    if (cores.some((c) => x >= c.x0 && x < c.x1 && y >= c.y0 && y < c.y1)) continue;
    tot++;
    if (owner[y * W + x] === rid) n++;
  }
  return tot ? n / tot : 1;
}

// miolo da linha: a altura real das letras e a largura sem a margem do DB
function coreOf(l) {
  const cy0 = l.cy0 ?? l.y0 + (l.y1 - l.y0) * 0.3, cy1 = l.cy1 ?? l.y1 - (l.y1 - l.y0) * 0.3;
  const d = (cy0 - l.y0 + l.y1 - cy1) / 2;
  return { x0: l.x0 + d, y0: cy0, x1: l.x1 - d, y1: cy1 };
}

// Balões encadeados (a mesma fala em 2, 3 balões): os que saíram da mesma
// mancha (colados) ou que se encostam, com o mesmo papel. Devolve o número do
// grupo de cada caixa (só para grupos com mais de um balão).
function chainGroups(list) {
  const n = list.length;
  const parent = list.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const ch = list.map((o) => {
    const ls = o.blocks.flatMap((b) => b.lines);
    return ls.reduce((t, l) => t + (l.cy1 ?? l.y1) - (l.cy0 ?? l.y0), 0) / Math.max(1, ls.length);
  });
  const bg = (o) => o.blocks[0].bg;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const A = list[a], B = list[b];
    if (A.open || B.open) continue;
    let same = A.rid != null && A.rid === B.rid;
    if (!same) {
      const gx = Math.max(A.x0, B.x0) - Math.min(A.x1, B.x1), gy = Math.max(A.y0, B.y0) - Math.min(A.y1, B.y1);
      const lim = Math.max(3, Math.min(ch[a], ch[b]) * 0.6);
      const p = bg(A), q = bg(B);
      const sameColor = Math.max(Math.abs(p.r - q.r), Math.abs(p.g - q.g), Math.abs(p.b - q.b)) < 30;
      // encostam (as caixas se tocam ou quase) e um está mais ou menos em cima do outro
      same = sameColor && gx <= lim && gy <= lim && (gx < 0 || gy < 0);
    }
    if (same) parent[find(b)] = find(a);
  }
  const size = new Map();
  for (let i = 0; i < n; i++) size.set(find(i), (size.get(find(i)) || 0) + 1);
  const ids = new Map();
  return list.map((_, i) => {
    const r = find(i);
    if (size.get(r) < 2) return null;
    if (!ids.has(r)) ids.set(r, ids.size + 1);
    return ids.get(r);
  });
}

function openRegion(b) { return { blocks: [b], leaked: true }; }
function padBox(b) {
  const p = b.lh * 0.45;
  return { x0: b.x0 - p, y0: b.y0 - p, x1: b.x1 + p, y1: b.y1 + p };
}
function finalize(box, blocks, open) {
  // texto do balão
  let tx0 = Infinity, ty0 = Infinity, tx1 = -Infinity, ty1 = -Infinity, ch = 0, n = 0;
  for (const b of blocks) {
    tx0 = Math.min(tx0, b.x0); ty0 = Math.min(ty0, b.y0); tx1 = Math.max(tx1, b.x1); ty1 = Math.max(ty1, b.y1);
    for (const l of b.lines) { ch += (l.cy1 ?? l.y1) - (l.cy0 ?? l.y0); n++; }
  }
  ch /= Math.max(1, n);
  // o balão não passa muito do texto: texto num retângulo dentro de uma elipse
  // sobra ~21% de cada lado, mais a folga. Além disso é vazamento (ou rabicho).
  const mx = (tx1 - tx0) * 0.3 + ch * 2.5, my = (ty1 - ty0) * 0.35 + ch * 2.5;
  const x0 = Math.max(Math.min(box.x0, tx0), tx0 - mx), y0 = Math.max(Math.min(box.y0, ty0), ty0 - my);
  const x1 = Math.min(Math.max(box.x1, tx1), tx1 + mx), y1 = Math.min(Math.max(box.y1, ty1), ty1 + my);
  return { x0: Math.max(0, x0), y0: Math.max(0, y0), x1, y1, blocks, open };
}
const area = (o) => (o.x1 - o.x0) * (o.y1 - o.y0);
function inside(a, b) {
  const e = 2;
  return a.x0 >= b.x0 - e && a.y0 >= b.y0 - e && a.x1 <= b.x1 + e && a.y1 <= b.y1 + e;
}

function clearRegion(owner, W, rid, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (owner[y * W + x] === rid) owner[y * W + x] = -1;
}

function near(rgba, i, c, tol) {
  const j = i * 4;
  return Math.abs(rgba[j] - c.r) <= tol && Math.abs(rgba[j + 1] - c.g) <= tol && Math.abs(rgba[j + 2] - c.b) <= tol;
}

// cor mais comum (quantizada) dentro do bloco = fundo do balão
// skip: retângulos a ignorar (o miolo das letras); o que sobra é a margem
// em volta do texto, que num balão é o papel e numa onomatopeia é a arte.
function dominantColor(rgba, W, x0, y0, x1, y1, skip = []) {
  const hist = new Map();
  let n = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (skip.length && skip.some((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1)) continue;
    const j = (y * W + x) * 4;
    const k = ((rgba[j] >> 4) << 8) | ((rgba[j + 1] >> 4) << 4) | (rgba[j + 2] >> 4);
    hist.set(k, (hist.get(k) || 0) + 1);
    n++;
  }
  // soma a vizinhança do pico (o papel varia um pouco de tom)
  let best = 0, bestK = 0;
  for (const [k, v] of hist) if (v > best) { best = v; bestK = k; }
  const br = bestK >> 8, bgc = (bestK >> 4) & 15, bb = bestK & 15;
  let sum = 0, sr = 0, sg = 0, sb = 0;
  for (const [k, v] of hist) {
    const r = k >> 8, g = (k >> 4) & 15, b = k & 15;
    if (Math.abs(r - br) <= 1 && Math.abs(g - bgc) <= 1 && Math.abs(b - bb) <= 1) {
      sum += v; sr += v * (r * 16 + 8); sg += v * (g * 16 + 8); sb += v * (b * 16 + 8);
    }
  }
  return { r: sr / sum, g: sg / sum, b: sb / sum, share: sum / Math.max(1, n), flat: best / Math.max(1, n) > 0.35 };
}

// Divide uma mancha com vários blocos: cada pixel vai para o bloco mais perto;
// partes ligadas só por um pescoço estreito viram balões separados.
function splitRegion(owner, W, r) {
  const bl = r.blocks;
  const k = bl.length;
  const parts = bl.map(() => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, n: 0 }));
  const dist = (b, x, y) => {
    const dx = Math.max(b.x0 - x, 0, x - b.x1), dy = Math.max(b.y0 - y, 0, y - b.y1);
    return dx * dx + dy * dy;
  };
  for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) {
    if (owner[y * W + x] !== r.rid) continue;
    let bi = 0, bd = Infinity;
    for (let t = 0; t < k; t++) { const d = dist(bl[t], x, y); if (d < bd) { bd = d; bi = t; } }
    const p = parts[bi];
    if (x < p.x0) p.x0 = x; if (x > p.x1) p.x1 = x; if (y < p.y0) p.y0 = y; if (y > p.y1) p.y1 = y;
    p.n++;
  }
  // une pares cuja fronteira é larga (mesmo balão)
  const parent = bl.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  // pedacinhos (um "?" solto, um risco que o detector achou) não decidem nada:
  // vão para o bloco grande mais perto
  const tiny = bl.map((b) => b.lines.length === 1 && b.x1 - b.x0 < (b.y1 - b.y0) * 1.6);
  for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) {
    if (tiny[a] || tiny[b] || !sameBalloon(owner, W, r, bl[a], bl[b])) continue;
    parent[find(b)] = find(a);
  }
  const cx = (b) => (b.x0 + b.x1) / 2, cy = (b) => (b.y0 + b.y1) / 2;
  for (let a = 0; a < k; a++) {
    if (!tiny[a]) continue;
    let best = -1, bd = Infinity;
    for (let b = 0; b < k; b++) {
      if (tiny[b]) continue;
      const d = Math.hypot(cx(bl[a]) - cx(bl[b]), cy(bl[a]) - cy(bl[b]));
      if (d < bd) { bd = d; best = b; }
    }
    if (best >= 0) parent[find(a)] = find(best);
  }
  const groups = new Map();
  bl.forEach((b, i) => {
    const g = find(i);
    if (!groups.has(g)) groups.set(g, { blocks: [], box: { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity } });
    const G = groups.get(g), p = parts[i];
    G.blocks.push(b);
    if (p.n) { G.box.x0 = Math.min(G.box.x0, p.x0); G.box.y0 = Math.min(G.box.y0, p.y0); G.box.x1 = Math.max(G.box.x1, p.x1 + 1); G.box.y1 = Math.max(G.box.y1, p.y1 + 1); }
  });
  return [...groups.values()].map((G) => {
    if (!isFinite(G.box.x0)) G.box = { ...padBox(G.blocks[0]) };
    return G;
  });
}

// Mede a largura da mancha no meio do caminho entre os dois blocos,
// perpendicular à linha que os liga. Pescoço estreito = balões colados.
function sameBalloon(owner, W, r, A, B) {
  const ax = (A.x0 + A.x1) / 2, ay = (A.y0 + A.y1) / 2, bx = (B.x0 + B.x1) / 2, by = (B.y0 + B.y1) / 2;
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len, px = -uy, py = ux;
  const width = (t) => {
    const cx = ax + dx * t, cy = ay + dy * t;
    let n = 0;
    const lim = Math.max(r.x1 - r.x0, r.y1 - r.y0);
    for (const s of [1, -1]) {
      let miss = 0;
      for (let d = s > 0 ? 0 : 1; d < lim; d++) {
        const x = Math.round(cx + px * d * s), y = Math.round(cy + py * d * s);
        if (x < r.x0 || y < r.y0 || x >= r.x1 || y >= r.y1) break;
        const o = owner[y * W + x];
        // fora dos blocos quase não há letras: tolera só falhas de 1-2 px
        if (o === r.rid) { n += 1 + miss; miss = 0; } else if (++miss > 2) break;
      }
    }
    return n;
  };
  // fronteira fora dos blocos (no espaço entre eles)
  let neck = Infinity;
  for (let t = 0.2; t <= 0.8; t += 0.05) {
    const cx = ax + dx * t, cy = ay + dy * t;
    const inA = cx >= A.x0 && cx <= A.x1 && cy >= A.y0 && cy <= A.y1;
    const inB = cx >= B.x0 && cx <= B.x1 && cy >= B.y0 && cy <= B.y1;
    if (inA || inB) continue;
    neck = Math.min(neck, width(t));
  }
  if (!isFinite(neck)) return true; // blocos encostados: mesmo balão
  // largura típica dos blocos, medida na mesma direção
  const span = (b) => Math.abs(px) * (b.x1 - b.x0) + Math.abs(py) * (b.y1 - b.y0);
  const ref = Math.min(span(A), span(B));
  return neck >= ref * 0.75;
}
