import test from 'node:test';
import assert from 'node:assert/strict';
import { decode, segHas } from '../src/lib/balloonSeg.js';
import { balloonsFromLines } from '../src/lib/balloons.js';

// saída falsa do YOLO-seg: N candidatos, protótipos P x P
function fakeOutput(size, dets) {
  const N = 8, C = 4 + 1 + 32, P = size / 4;
  const o0 = new Float32Array(C * N);
  dets.forEach((d, i) => {
    o0[i] = d.cx; o0[N + i] = d.cy; o0[2 * N + i] = d.w; o0[3 * N + i] = d.h; o0[4 * N + i] = d.score;
    o0[(5 + i) * N + i] = 1; // cada detecção usa o protótipo i
  });
  const proto = new Float32Array(32 * P * P).fill(-5);
  dets.forEach((d, i) => {
    for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
      const e = ((x * 4 - d.cx) / (d.w / 2)) ** 2 + ((y * 4 - d.cy) / (d.h / 2)) ** 2;
      if (e <= 1) proto[i * P * P + y * P + x] = 5;
    }
  });
  return [{ dims: [1, C, N], data: o0 }, { dims: [1, 32, P, P], data: proto }];
}

test('decode: NMS, caixa em pixels da página e máscara do formato', () => {
  const size = 64;
  const [o0, o1] = fakeOutput(size, [
    { cx: 20, cy: 20, w: 24, h: 16, score: 0.9 },
    { cx: 21, cy: 20, w: 24, h: 16, score: 0.6 }, // repetida: sai no NMS
    { cx: 44, cy: 44, w: 16, h: 16, score: 0.2 }, // pouca certeza: sai
  ]);
  // página 128x128 -> r = 0.5, sem sobra
  const out = decode(o0, o1, { W: 128, H: 128, r: 0.5, px: 0, py: 0, size });
  assert.equal(out.length, 1);
  const s = out[0];
  assert.ok(Math.abs(s.x0 - 16) <= 1 && Math.abs(s.x1 - 64) <= 1);
  assert.ok(segHas(s, 40, 40)); // centro
  assert.ok(!segHas(s, s.x0, s.y0)); // canto da caixa fica fora do oval
});

test('balão achado pela IA recebe o texto e um contorno', () => {
  const W = 200, H = 160, rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { rgba[i * 4] = 60; rgba[i * 4 + 1] = 90; rgba[i * 4 + 2] = 160; rgba[i * 4 + 3] = 255; }
  const mask = new Uint8Array(100 * 60);
  for (let y = 0; y < 60; y++) for (let x = 0; x < 100; x++) {
    const inside = ((x - 50) / 50) ** 2 + ((y - 30) / 30) ** 2 <= 1;
    if (inside) { mask[y * 100 + x] = 1; const j = ((y + 50) * W + x + 50) * 4; rgba[j] = rgba[j + 1] = rgba[j + 2] = 250; }
  }
  const lines = [];
  for (const y of [70, 82]) {
    for (let x = 75; x < 125; x += 7) for (let yy = y; yy < y + 8; yy++) for (let xx = x; xx < x + 5; xx++) { const j = (yy * W + xx) * 4; rgba[j] = rgba[j + 1] = rgba[j + 2] = 20; }
    lines.push({ x0: 69, y0: y - 6, x1: 131, y1: y + 14, cy0: y, cy1: y + 8, score: 0.9 });
  }
  const seg = [{ x0: 50, y0: 50, x1: 150, y1: 110, w: 100, h: 60, score: 0.95, mask, area: 4700 }];
  const res = balloonsFromLines(rgba, W, H, lines, seg);
  assert.equal(res.length, 1);
  assert.ok(res[0].s && res[0].s.length >= 8);
  assert.ok(!res[0].open);
  const b = res[0];
  assert.ok(b.x * W <= 55 && (b.x + b.w) * W >= 145, 'cobre o balão inteiro');
});
