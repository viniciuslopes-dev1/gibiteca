import test from 'node:test';
import assert from 'node:assert/strict';
import { byDay } from '../src/lib/history.js';

const at = (...a) => new Date(...a).toISOString();
const now = new Date(2026, 11, 29, 0, 30);

test('agrupa por dia do calendário, não por 24 horas', () => {
  const g = byDay([
    { id: 'antes', last_read_at: at(2026, 10, 1) },
    { id: 'hoje', last_read_at: at(2026, 11, 29, 0, 10) },
    { id: 'ontem', last_read_at: at(2026, 11, 28, 23, 50) },
    { id: 'semana', last_read_at: at(2026, 11, 23, 12) },
    { id: 'nunca', last_read_at: null },
  ], now);
  assert.deepEqual(g.map((x) => [x.name, x.items.map((c) => c.id)]), [
    ['Hoje', ['hoje']], ['Ontem', ['ontem']], ['Últimos sete dias', ['semana']], ['Antes disso', ['antes']],
  ]);
});

test('sem leitura não há grupos', () => assert.deepEqual(byDay([{ id: 1, last_read_at: null }], now), []));
