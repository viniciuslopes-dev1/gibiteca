import test from 'node:test';
import assert from 'node:assert/strict';
import { dbBoxes, groupLines, balloonsFromLines } from '../src/lib/balloons.js';
import { bubbleSteps, keepChainsTogether } from '../src/lib/readingOrder.js';

// ---------- página sintética ----------
function page(W, H, bg = [90, 110, 140]) {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { px[i * 4] = bg[0]; px[i * 4 + 1] = bg[1]; px[i * 4 + 2] = bg[2]; px[i * 4 + 3] = 255; }
  return { W, H, px };
}
function set(p, x, y, c) {
  if (x < 0 || y < 0 || x >= p.W || y >= p.H) return;
  const j = (y * p.W + x) * 4;
  p.px[j] = c[0]; p.px[j + 1] = c[1]; p.px[j + 2] = c[2];
}
// elipse com contorno preto de 2 px e miolo branco
function ellipse(p, cx, cy, rx, ry, fill = [250, 250, 250]) {
  for (let y = cy - ry - 3; y <= cy + ry + 3; y++) for (let x = cx - rx - 3; x <= cx + rx + 3; x++) {
    const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    if (d <= 1) set(p, x, y, fill);
    else if (d <= 1 + 4 / Math.min(rx, ry) * 1.2) set(p, x, y, [10, 10, 10]);
  }
}
function rect(p, x0, y0, x1, y1, c) { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(p, x, y, c); }
// "texto": letras como bloquinhos; devolve as linhas no formato do detector
function text(p, x0, y0, nLines, width, { ch = 8, lead = 4, color = [20, 20, 20] } = {}) {
  const lines = [];
  for (let k = 0; k < nLines; k++) {
    const y = y0 + k * (ch + lead);
    for (let x = x0; x < x0 + width; x += 7) rect(p, x, y, x + 5, y + ch, color);
    const d = ch * 0.8; // o DB devolve a linha "inchada"
    lines.push({ x0: x0 - d, y0: y - d, x1: x0 + width + d, y1: y + ch + d, cy0: y, cy1: y + ch, score: 0.8 });
  }
  return lines;
}
const px = (b, p) => ({ x0: b.x * p.W, y0: b.y * p.H, x1: (b.x + b.w) * p.W, y1: (b.y + b.h) * p.H });

test('dbBoxes acha as manchas do mapa e devolve a margem do texto', () => {
  const w = 100, h = 60, prob = new Float32Array(w * h);
  for (let y = 10; y < 16; y++) for (let x = 10; x < 50; x++) prob[y * w + x] = 0.9;
  for (let y = 40; y < 46; y++) for (let x = 60; x < 90; x++) prob[y * w + x] = 0.9;
  const out = dbBoxes(prob, w, h);
  assert.equal(out.length, 2);
  assert.ok(out[0].x0 < 10 && out[0].x1 > 50 && out[0].y0 < 10 && out[0].y1 > 16);
  assert.equal(out[0].cy0, 10);
});

test('groupLines junta as linhas do mesmo parágrafo e separa parágrafos distantes', () => {
  const p = page(400, 300);
  const a = text(p, 50, 40, 3, 100);
  const b = text(p, 50, 160, 2, 100);
  const blocks = groupLines([...a, ...b]);
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks.map((x) => x.lines.length).sort(), [2, 3]);
});

test('balão oval: a caixa cobre o balão inteiro, não só o texto', () => {
  const p = page(400, 300);
  ellipse(p, 200, 150, 90, 50);
  const lines = text(p, 150, 128, 3, 100);
  const [b, ...rest] = balloonsFromLines(p.px, p.W, p.H, lines);
  assert.equal(rest.length, 0);
  const r = px(b, p);
  assert.ok(r.x0 < 130 && r.x1 > 270, `largura ${r.x0}-${r.x1}`);
  assert.ok(r.y0 < 115 && r.y1 > 185, `altura ${r.y0}-${r.y1}`);
  assert.ok(r.x0 > 100 && r.x1 < 300 && r.y0 > 90 && r.y1 < 210, 'não vaza para a arte');
});

test('dois balões colados viram dois', () => {
  const p = page(400, 400);
  ellipse(p, 200, 120, 90, 50);
  ellipse(p, 210, 215, 80, 48); // encosta no de cima
  const lines = [...text(p, 150, 100, 3, 100), ...text(p, 165, 198, 3, 90)];
  const out = balloonsFromLines(p.px, p.W, p.H, lines);
  assert.equal(out.length, 2);
  // ... mas são a mesma fala: mesmo grupo
  assert.ok(out[0].g != null && out[0].g === out[1].g);
});

test('balões separados não viram grupo', () => {
  const p = page(500, 300);
  ellipse(p, 120, 150, 90, 50);
  ellipse(p, 380, 150, 90, 50);
  const out = balloonsFromLines(p.px, p.W, p.H, [...text(p, 70, 128, 3, 100), ...text(p, 330, 128, 3, 100)]);
  assert.equal(out.length, 2);
  assert.ok(out.every((b) => b.g == null));
});

test('fala encadeada: fica em sequência e vira um passo só', () => {
  const b = (id, g) => ({ id, g });
  const ordered = keepChainsTogether([b('a', 1), b('x'), b('c', 1), b('y')]);
  assert.deepEqual(ordered.map((o) => o.id), ['a', 'c', 'x', 'y']);
  assert.deepEqual(bubbleSteps(ordered), [[0, 1], [2], [3]]);
  assert.deepEqual(bubbleSteps(ordered, false), [[0], [1], [2], [3]]);
});

test('recordatório colorido (magenta, letra branca) é achado', () => {
  const p = page(400, 300, [230, 140, 40]);
  rect(p, 100, 100, 300, 160, [200, 20, 120]);
  const lines = text(p, 115, 112, 3, 170, { color: [255, 255, 255] });
  const out = balloonsFromLines(p.px, p.W, p.H, lines);
  assert.equal(out.length, 1);
  const r = px(out[0], p);
  assert.ok(Math.abs(r.x0 - 100) < 6 && Math.abs(r.x1 - 300) < 6 && Math.abs(r.y0 - 100) < 6 && Math.abs(r.y1 - 160) < 6, JSON.stringify(r));
});

test('onomatopeia grande solta na arte é ignorada; legenda na arte fica', () => {
  // fundo com textura (não é liso): nada de "papel" em volta do texto
  const p = page(500, 400);
  for (let y = 0; y < 400; y++) for (let x = 0; x < 500; x++) if ((x * 7 + y * 13) % 11 < 5) set(p, x, y, [200, 60, 30]);
  const small = text(p, 40, 40, 2, 120); // legenda normal
  const sfx = text(p, 300, 250, 1, 30, { ch: 40 }); // "POW!" enorme e curto
  const out = balloonsFromLines(p.px, p.W, p.H, [...small, ...sfx]);
  assert.equal(out.length, 1);
  assert.equal(out[0].open, true);
  assert.ok(px(out[0], p).y1 < 100);
});

// rabicho: triângulo branco com contorno preto saindo de baixo do balão
function tail(p, bx, by, tipX, tipY, half) {
  const inTri = (x, y, s) => {
    const t = (y - by) / (tipY - by);
    if (t < 0 || t > 1) return false;
    const cx = bx + (tipX - bx) * t, hw = half * (1 - t) + s;
    return Math.abs(x - cx) <= hw;
  };
  for (let y = by - 4; y <= tipY + 3; y++) for (let x = bx - half - 4; x <= Math.max(bx, tipX) + half + 4; x++) {
    if (inTri(x, y, 0)) set(p, x, y, [250, 250, 250]);
    else if (inTri(x, y, 2) || (y > tipY && y <= tipY + 2 && Math.abs(x - tipX) <= 2)) set(p, x, y, [10, 10, 10]);
  }
}
const inside = (s, W, H, x, y) => {
  let c = false;
  for (let i = 0, j = s.length - 2; i < s.length; j = i, i += 2) {
    const xi = s[i] * W, yi = s[i + 1] * H, xj = s[j] * W, yj = s[j + 1] * H;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

test('o contorno leva o rabicho junto', () => {
  const p = page(400, 320);
  ellipse(p, 200, 130, 90, 50);
  tail(p, 190, 172, 172, 215, 14);
  const [b] = balloonsFromLines(p.px, p.W, p.H, text(p, 150, 110, 3, 100));
  assert.ok(b.s, 'tem contorno');
  assert.ok(inside(b.s, p.W, p.H, 175, 205), 'perto da ponta do rabicho fica dentro');
  assert.ok(!inside(b.s, p.W, p.H, 215, 205), 'arte ao lado do rabicho fica fora');
});

test('linha comprida da arte encostada no balão não vira rabicho', () => {
  const p = page(400, 320);
  ellipse(p, 200, 130, 90, 50);
  // faixa branca fina, de largura igual, saindo do balão até longe
  for (let x = 285; x < 398; x++) for (let y = 126; y < 134; y++) set(p, x, y, (y === 126 || y === 127 || y === 132 || y === 133) ? [10, 10, 10] : [250, 250, 250]);
  const [b] = balloonsFromLines(p.px, p.W, p.H, text(p, 150, 110, 3, 100));
  assert.ok(!inside(b.s, p.W, p.H, 340, 130), 'a faixa fica fora');
});
