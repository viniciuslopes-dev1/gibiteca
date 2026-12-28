import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEntry, createProgressLog } from '../src/lib/progressLog.js';

const T = (h) => `2026-12-28T${String(h).padStart(2, '0')}:00:00.000Z`;
const page = (n, at) => ({ current_page: n, last_read_at: at, finished: false });

// servidor de mentira: linhas por HQ, com queda de conexão
function setup(saved = null, server = {}) {
  const s = { down: false, refuse: false, disk: saved, server, sent: [], clock: T(10) };
  s.log = createProgressLog({
    load: async () => structuredClone(s.disk),
    save: async (e) => { s.disk = structuredClone(e); },
    fetchLastRead: async (id) => { if (s.down) throw new Error('rede'); return s.server[id]?.last_read_at || null; },
    send: async (id, patch) => {
      if (s.down) throw new Error('rede');
      if (s.refuse) throw Object.assign(new Error('não pode'), { refused: true });
      s.sent.push([id, patch]);
      s.server[id] = { ...s.server[id], ...patch };
    },
    now: () => s.clock,
  });
  return s;
}

test('lido offline: a estante já mostra e o envio acontece quando a internet volta', async () => {
  const s = setup();
  s.down = true;
  await s.log.record('a', page(7, T(10)));
  assert.equal(await s.log.flush(), false);
  assert.equal((await s.log.overlay([{ id: 'a', current_page: 0, last_read_at: null }]))[0].current_page, 7);
  s.down = false;
  assert.equal(await s.log.flush(), true);
  assert.equal(s.server.a.current_page, 7);
});

test('o que ficou de uma abertura anterior também é enviado', async () => {
  const before = setup();
  before.down = true;
  await before.log.record('a', page(3, T(10)));
  const s = setup(before.disk);
  await s.log.flush();
  assert.equal(s.server.a.current_page, 3);
});

test('outro aparelho leu depois: a página de lá fica, a favorita daqui vai', async () => {
  const s = setup(null, { a: page(20, T(12)) });
  s.down = true;
  await s.log.record('a', page(5, T(10)));
  await s.log.record('a', { favorite: true });
  await s.log.flush();
  s.down = false;
  await s.log.flush();
  assert.equal(s.server.a.current_page, 20);
  assert.equal(s.server.a.favorite, true);
});

test('favoritar depois não reenvia a página já enviada', async () => {
  const s = setup();
  await s.log.record('a', page(5, T(10)));
  await s.log.flush();
  s.server.a = page(20, T(12)); // outro aparelho
  await s.log.record('a', { favorite: true });
  await s.log.flush();
  assert.equal(s.server.a.current_page, 20);
  assert.deepEqual(s.sent.at(-1), ['a', { favorite: true }]);
});

test('mudou durante o envio: vai a mudança nova também', async () => {
  const s = setup();
  await s.log.record('a', page(1, T(10)));
  const sending = s.log.flush();
  await s.log.record('a', page(2, T(10)));
  await sending;
  await s.log.flush();
  assert.equal(s.server.a.current_page, 2);
});

test('recusa do banco não fica repetindo', async () => {
  const s = setup();
  s.refuse = true;
  await s.log.record('a', page(1, T(10)));
  assert.equal(await s.log.flush(), true);
  assert.deepEqual(s.disk, {});
});

test('a anotação enviada sai quando a estante nova chega; a de depois do pedido fica', async () => {
  const s = setup();
  await s.log.record('a', page(1, T(10)));
  await s.log.record('b', page(1, T(10)));
  await s.log.flush();
  const sent = await s.log.sentIds();
  await s.log.record('b', page(9, T(11)));
  await s.log.settle(sent);
  assert.deepEqual(Object.keys(s.disk), ['b']);
});

test('recomeçar (sem data de leitura) vale sobre a estante guardada', () => {
  const row = { id: 'a', current_page: 9, finished: true, last_read_at: T(9) };
  const out = applyEntry(row, { patch: { current_page: 0, finished: false, last_read_at: null }, readAt: T(10) });
  assert.equal(out.current_page, 0);
  assert.equal(out.last_read_at, null);
});
