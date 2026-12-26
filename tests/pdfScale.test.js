import test from 'node:test';
import assert from 'node:assert/strict';
import { pdfRenderWidth, pageContent, MAX_PIXELS } from '../src/lib/pdfScale.js';

const screenW = 1748;

test('página simples sai no tamanho da foto', () => {
  assert.equal(pdfRenderWidth({ pageW: 1440, pageH: 2214, image: { w: 1440, h: 2214 }, screenW }), 1440);
});

test('página dupla não encolhe', () => {
  assert.equal(pdfRenderWidth({ pageW: 2880, pageH: 2214, image: { w: 2880, h: 2214 }, screenW }), 2880);
});

test('foto maior que a página em pontos usa os pixels da foto', () => {
  assert.equal(pdfRenderWidth({ pageW: 497, pageH: 764, image: { w: 1988, h: 3056 }, screenW }), 1988);
});

test('foto enorme respeita o limite de memória', () => {
  const w = pdfRenderWidth({ pageW: 3976, pageH: 3056, image: { w: 3976, h: 3056 }, screenW });
  assert.ok(w > 3000 && w * w * (3056 / 3976) <= MAX_PIXELS);
});

test('sem foto de página inteira usa a largura padrão', () => {
  assert.equal(pdfRenderWidth({ pageW: 600, pageH: 900, image: null, screenW }), screenW);
  assert.equal(pdfRenderWidth({ pageW: 600, pageH: 900, image: { w: 300, h: 100 }, screenW }), screenW);
});

test('texto por cima de foto pequena mantém pelo menos a largura padrão', () => {
  assert.equal(pdfRenderWidth({ pageW: 600, pageH: 900, image: { w: 600, h: 900 }, screenW, drawn: true }), screenW);
});

test('pageContent acha a maior foto e percebe texto', () => {
  const OPS = { paintImageXObject: 85, showText: 44, constructPath: 91 };
  const ops = { fnArray: [85, 85, 44], argsArray: [['a', 10, 10], ['b', 1440, 2214], [[]]] };
  assert.deepEqual(pageContent(ops, OPS), { image: { w: 1440, h: 2214 }, drawn: true });
  assert.deepEqual(pageContent({ fnArray: [], argsArray: [] }, OPS), { image: null, drawn: false });
});
