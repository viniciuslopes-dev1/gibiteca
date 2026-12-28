import test from 'node:test';
import assert from 'node:assert/strict';
import { createDownloadQueue } from '../src/lib/downloadQueue.js';

function setup(download) {
  const s = { online: true, saved: null, got: [] };
  s.q = createDownloadQueue({
    download: async (id, p, signal) => { await download?.(id, s, signal, p); s.got.push(id); },
    save: (ids) => { s.saved = ids; },
    online: () => s.online,
    wait: async () => {},
  });
  return s;
}
const tick = () => new Promise((r) => setTimeout(r, 5));
// download que só anda quando mandam, e para se for cancelado
const held = (id, s, signal) => new Promise((res, rej) => { s.go = res; signal.addEventListener('abort', () => rej(new Error('cancelado'))); });

test('baixa em ordem, sem repetir pedido', async () => {
  const s = setup();
  await s.q.add(['a', 'b', 'a']);
  assert.deepEqual(s.got, ['a', 'b']);
  assert.equal(s.q.get().done, 2);
  assert.deepEqual(s.saved, []);
});

test('a internet cai no meio: espera com a HQ de volta na fila e continua depois', async () => {
  const s = setup(async (id, st) => { if (id === 'b' && !st.back) { st.online = false; throw new TypeError('Failed to fetch'); } });
  await s.q.add(['a', 'b', 'c']);
  assert.equal(s.q.get().paused, 'offline');
  assert.deepEqual(s.saved, ['b', 'c']);
  s.online = s.back = true;
  await s.q.resume();
  assert.deepEqual(s.got, ['a', 'b', 'c']);
  assert.equal(s.q.get().paused, null);
});

test('recusa do servidor pula só aquela HQ', async () => {
  const s = setup(async (id) => { if (id === 'a') throw Object.assign(new Error('Não está mais na estante.'), { fromServer: true }); });
  await s.q.add(['a', 'b']);
  assert.deepEqual(s.got, ['b']);
  assert.equal(s.q.get().failed[0].id, 'a');
});

test('aparelho cheio: para e guarda o que falta', async () => {
  const s = setup(async () => { throw Object.assign(new Error('x'), { name: 'QuotaExceededError' }); });
  await s.q.add(['a', 'b']);
  assert.equal(s.q.get().paused, 'full');
  assert.deepEqual(s.saved, ['a', 'b']);
});

test('falha passageira é tentada de novo', async () => {
  let n = 0;
  const s = setup(async () => { if (n++ < 2) throw new TypeError('rede'); });
  await s.q.add(['a']);
  assert.deepEqual(s.got, ['a']);
});

test('cancelar uma no meio segue com as outras', async () => {
  const s = setup((id, st, signal) => (id === 'a' ? held(id, st, signal) : null));
  const run = s.q.add(['a', 'b']);
  await tick();
  assert.equal(s.q.get().current, 'a');
  s.q.cancel(['a']);
  await run;
  assert.deepEqual(s.got, ['b']);
});

test('cancelar tudo esvazia e depois dá para pedir de novo', async () => {
  const s = setup((id, st, signal) => (st.free ? null : held(id, st, signal)));
  s.q.add(['a', 'b']);
  await tick();
  s.q.cancel();
  s.free = true;
  s.q.add(['c']);
  await tick();
  assert.deepEqual(s.got, ['c']);
  assert.equal(s.q.get().current, null);
});
