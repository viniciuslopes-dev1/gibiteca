import test from 'node:test';
import assert from 'node:assert/strict';
import { groupsOf } from '../src/lib/groups.js';

const hq = (id, arc, series, issue) => ({ id, title: id, collection: arc && 'GS', arc, series, issue });

test('oferece a fase e a série da HQ', () => {
  const all = [hq('a', 'F1', 'Thor', '1'), hq('b', 'F1', 'Hulk', '1'), hq('c', 'F2', 'Thor', '2')];
  const [fase, serie] = groupsOf(all[0], all);
  assert.deepEqual([fase.kind, fase.items.map((c) => c.id)], ['fase', ['b', 'a']]);
  assert.deepEqual([serie.kind, serie.items.map((c) => c.id)], ['série', ['a', 'c']]);
});
test('fase e série iguais aparecem uma vez só; HQ sozinha, nenhuma', () => {
  const all = [hq('a', 'F1', 'Thor', '1'), hq('b', 'F1', 'Thor', '2'), hq('x', null, null)];
  assert.deepEqual(groupsOf(all[0], all).map((g) => g.kind), ['fase']);
  assert.deepEqual(groupsOf(all[2], all), []);
});
