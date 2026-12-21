import test from 'node:test';
import assert from 'node:assert/strict';
import { findPanelBoxes, orderPanels } from '../src/lib/panels.js';
import { panelZoom, nextPanel } from '../src/lib/panelView.js';
import { balloonPolygon } from '../src/lib/balloonOutline.js';

// página branca com quadros pretos em grade
function page(W, H, rects) {
  const px = new Uint8ClampedArray(W * H * 4).fill(255);
  for (const [x0, y0, x1, y1] of rects)
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const j = (y * W + x) * 4; px[j] = 60; px[j + 1] = 90; px[j + 2] = 120; }
  return px;
}

test('acha 4 quadros numa grade 2x2 e ordena em Z', () => {
  const W = 300, H = 400;
  const rects = [[10, 10, 145, 195], [155, 10, 290, 195], [10, 205, 145, 390], [155, 205, 290, 390]];
  const boxes = findPanelBoxes(page(W, H, rects), W, H);
  assert.equal(boxes.length, 4);
  const ord = orderPanels(boxes, false);
  assert.ok(ord[0].x < 0.1 && ord[0].y < 0.1);
  assert.ok(ord[1].x > 0.5 && ord[1].y < 0.1);
  assert.ok(ord[2].x < 0.1 && ord[2].y > 0.5);
  const rtl = orderPanels(boxes, true);
  assert.ok(rtl[0].x > 0.5 && rtl[0].y < 0.1);
});

test('página sem calha vira um quadro só', () => {
  const W = 200, H = 300;
  const boxes = findPanelBoxes(page(W, H, [[0, 0, W, H]]), W, H);
  assert.deepEqual(boxes, [{ x: 0, y: 0, w: 1, h: 1 }]);
});

test('panelZoom centraliza o quadro e cabe na tela', () => {
  const base = { left: 0, top: 100, width: 400, height: 600 };
  const z = panelZoom({ x: 0.5, y: 0.5, w: 0.5, h: 0.25 }, base, 400, 800, 0);
  assert.equal(z.s, 2);
  assert.ok(Math.abs(z.frame.left) < 1e-9 && Math.abs(z.frame.width - 400) < 1e-9);
  assert.ok(Math.abs(z.frame.top + z.frame.height / 2 - 400) < 1e-9);
});

test('nextPanel anda, volta e pede virar a página nas pontas', () => {
  assert.equal(nextPanel(-1, 3, 1, true), 0);
  assert.equal(nextPanel(2, 3, 1, true), null);
  assert.equal(nextPanel(0, 3, -1, true), -1);
  assert.equal(nextPanel(0, 3, -1, false), null);
});

test('contorno do balão: oval liso, sem o rabicho', () => {
  const W = 200, H = 200, cx = 100, cy = 90, rx = 60, ry = 35;
  const inside = (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 || (x >= 98 && x <= 102 && y >= 120 && y <= 170);
  const box = { x0: 40, y0: 55, x1: 160, y1: 170 };
  const text = { x0: 70, y0: 80, x1: 130, y1: 100 };
  const poly = balloonPolygon(inside, W, H, box, text, 10);
  assert.ok(poly.length >= 8);
  const ys = poly.map((p) => p[1]);
  assert.ok(Math.max(...ys) < 140, 'rabicho cortado');
  const xs = poly.map((p) => p[0]);
  assert.ok(Math.min(...xs) < 45 && Math.max(...xs) > 155, 'cobre o balão todo');
});
