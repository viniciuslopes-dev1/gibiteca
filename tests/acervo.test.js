import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectionsOf, editPlan, mergeLog, move, orderPlan, pending, phasesOf, toCsv } from '../src/lib/acervo.js';

let n = 0;
const hq = (o) => ({ id: 'h' + ++n, title: 'T', series: 'S', issue: String(n), year: 2015, cover_path: 'x', collection: 'A', arc: 'F1', arc_order: 1, reading_order: n, file_size: 10, ...o });

test('pendências: só aparece o que falta', () => {
  assert.deepEqual(pending([hq(), hq()]), []);
  const a = hq({ series: 'Homem-Aranha', issue: '1' }), b = hq({ series: 'homem aranha', issue: '1' }), c = hq({ year: null, reading_order: null }), d = hq({ collection: null, reading_order: null });
  const p = Object.fromEntries(pending([a, b, c, d]).map((x) => [x.id, x.items.map((i) => i.id)]));
  assert.deepEqual(p, { repetidas: [a.id, b.id], colecao: [d.id], ordem: [c.id], ano: [c.id] });
});
test('mesma série e número em anos diferentes não é repetida', () => {
  assert.deepEqual(pending([hq({ issue: '1', year: 2013 }), hq({ issue: '1', year: 2015 })]), []);
});
test('mover para uma fase que existe põe no fim dela', () => {
  const there = [hq({ collection: 'B', arc: 'X', arc_order: 3, reading_order: 7 })], a = hq({ reading_order: 2 }), b = hq({ reading_order: 1 });
  assert.deepEqual(editPlan([a, b], [a, b, ...there], { collection: 'B', arc: 'X' }), [
    { id: b.id, patch: { collection: 'B', arc: 'X', arc_order: 3, reading_order: 8 } },
    { id: a.id, patch: { collection: 'B', arc: 'X', arc_order: 3, reading_order: 9 } }]);
});
test('trocar só o nome da coleção mantém fases e ordem', () => {
  const a = hq({ reading_order: 1 }), b = hq({ arc: 'F2', arc_order: 2, reading_order: 1 });
  assert.deepEqual(editPlan([a, b], [a, b], { collection: 'Novo' }), [{ id: a.id, patch: { collection: 'Novo' } }, { id: b.id, patch: { collection: 'Novo' } }]);
});
test('fase nova vai para o fim da coleção', () => {
  const stay = hq({ arc_order: 4 }), a = hq({ reading_order: 5 });
  assert.deepEqual(editPlan([a], [stay, a], { arc: 'Nova' }), [{ id: a.id, patch: { arc: 'Nova', arc_order: 5 } }]);
});
test('juntar duas fases numa nova numera de novo', () => {
  const a = hq({ reading_order: 1 }), b = hq({ arc: 'F2', arc_order: 2, reading_order: 1 });
  assert.deepEqual(editPlan([a, b], [a, b], { arc: 'Junta' }).map((p) => p.patch.reading_order ?? 'igual'), ['igual', 2]);
});
test('ano e série não mexem na ordem, e o que já está certo fica de fora', () => {
  const a = hq({ year: null }), b = hq({ year: 2020 });
  assert.deepEqual(editPlan([a, b], [a, b], { year: 2020 }), [{ id: a.id, patch: { year: 2020 } }]);
});
test('ordem nova reaproveita os números da fase', () => {
  const l = [hq({ reading_order: 40 }), hq({ reading_order: 41 }), hq({ reading_order: 42 })];
  assert.deepEqual(orderPlan(move(l, 2, 0)).map((p) => [p.id, p.patch.reading_order]), [[l[2].id, 40], [l[0].id, 41], [l[1].id, 42]]);
  assert.deepEqual(orderPlan(l), []);
  const loose = [hq({ reading_order: 3 }), hq({ reading_order: null })];
  assert.deepEqual(orderPlan(loose).map((p) => p.patch.reading_order), [4]);
});
test('coleções e fases', () => {
  const l = [hq({ arc: 'F2', arc_order: 2 }), hq(), hq({ collection: 'B' })];
  assert.deepEqual(collectionsOf(l).map((c) => [c.name, c.items.length, c.bytes]), [['A', 2, 20], ['B', 1, 10]]);
  assert.deepEqual(phasesOf(l, 'A'), ['F1', 'F2']);
});
test('planilha escapa separador, aspas e fórmula', () => {
  const row = toCsv([hq({ title: 'A; "B"', series: '=1+1' })]).split('\r\n')[1];
  assert.ok(row.startsWith('"A; ""B""";\'=1+1;'));
});
test('registro: mudanças seguidas do mesmo tipo viram uma linha', () => {
  const l = (id, action, sec, t) => ({ id, action, admin_email: 'a', created_at: new Date(Date.UTC(2026, 11, 29, 0, 0, sec)).toISOString(), detail: { quantas: 1, titulos: [t] } });
  const out = mergeLog([l(4, 'copia_editar', 200, 'D'), l(3, 'copia_editar', 12, 'C'), l(2, 'copia_editar', 10, 'B'), l(1, 'copia_apagar', 9, 'A')]);
  assert.deepEqual(out.map((o) => [o.id, o.detail.quantas]), [[4, 1], [3, 2], [1, 1]]);
});
