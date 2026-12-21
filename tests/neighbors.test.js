import test from 'node:test';
import assert from 'node:assert/strict';
import { neighbors } from '../src/lib/neighbors.js';

const col = (id, arc_order, reading_order) => ({ id, title: id, collection: 'GS', arc: 'A' + arc_order, arc_order, reading_order });

test('na coleção, a do meio tem anterior e próxima (atravessando fases)', () => {
  const all = [col('c', 1, 1), col('a', 0, 1), col('b', 0, 2), { id: 'x', title: 'Solta' }];
  const r = neighbors(all, all[2]);
  assert.equal(r.prev.id, 'a');
  assert.equal(r.next.id, 'c');
});

test('a primeira da coleção não tem anterior', () => {
  const all = [col('a', 0, 1), col('b', 0, 2)];
  const r = neighbors(all, all[0]);
  assert.equal(r.prev, null);
  assert.equal(r.next.id, 'b');
});

test('HQ solta sem série não tem vizinhas', () => {
  const all = [{ id: 'x', title: 'Solta' }, { id: 'y', title: 'Outra' }];
  assert.deepEqual(neighbors(all, all[0]), { prev: null, next: null });
});

test('série solta ordena o número 2 antes do 10', () => {
  const s = (id, issue) => ({ id, title: 'Saga #' + issue, series: 'Saga', issue });
  const all = [s('d', '10'), s('b', '2'), s('a', '1'), { id: 'z', title: 'Saga #3', series: 'Saga', issue: '3', collection: 'Outra' }];
  const r = neighbors(all, all[1]);
  assert.equal(r.prev.id, 'a');
  assert.equal(r.next.id, 'd');
});
