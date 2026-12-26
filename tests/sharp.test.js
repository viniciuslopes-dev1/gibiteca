import test from 'node:test';
import assert from 'node:assert/strict';
import { spans, cutTile, pasteTile, sameTone } from '../src/lib/tiles.js';
import { halfToFloat, MAX_SIDE } from '../src/lib/sharpGpu.js';
import { guard, crashedLastTime } from '../src/lib/crashGuard.js';
import { createQueue, STOPPED } from '../src/lib/sharpQueue.js';
import { bubbleArea, bubbleScale } from '../src/lib/bubbleView.js';

test('pedaços cobrem tudo sem buraco nem sobra', () => {
  for (const n of [8, 128, 129, 700]) {
    const s = spans(n);
    assert.equal(s[0].a, 0);
    assert.equal(s.at(-1).b, n);
    s.forEach((t, i) => { if (i) assert.equal(t.a, s[i - 1].b); assert.ok(t.b - t.a <= 128 && t.pa >= 0 && t.pb <= n); });
  }
});

for (const k of [2, 4]) test(`emenda dos pedaços é exata (${k}x)`, () => {
  const W = 300, H = 150, src = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) src.set([i % 251, (i / W) % 256, 90, 255], i * 4);
  const out = new Uint8ClampedArray(W * k * H * k * 4);
  for (const ty of spans(H)) for (const tx of spans(W)) {
    const t = cutTile(src, W, tx, ty), up = new Uint8Array(t.w * k * t.h * k * 4);
    for (let y = 0; y < t.h * k; y++) for (let x = 0; x < t.w * k; x++) for (let c = 0; c < 4; c++) up[(y * t.w * k + x) * 4 + c] = t.data[(((y / k) | 0) * t.w + ((x / k) | 0)) * 4 + c];
    pasteTile(up, out, W * k, tx, ty, k);
  }
  for (let y = 0; y < H * k; y++) for (let x = 0; x < W * k; x++) for (let c = 0; c < 4; c++) {
    const a = out[(y * W * k + x) * 4 + c], b = src[(((y / k) | 0) * W + ((x / k) | 0)) * 4 + c];
    if (a !== b) assert.fail(`${x},${y},${c}: ${a} != ${b}`);
  }
});

const tick = () => new Promise((r) => setTimeout(r));
function fake() {
  const log = [], live = [];
  const run = (job) => {
    let res, rej;
    const promise = new Promise((a, b) => { res = a; rej = b; });
    log.push(job.key);
    live.push({ key: job.key, ok: () => res(job.key + '!') });
    return { promise, stop: () => { log.push('para ' + job.key); rej(STOPPED); } };
  };
  return { log, live, run };
}
const jobs = (...k) => k.map((key) => ({ key }));

test('fila segue a ordem e avisa quem espera', async () => {
  const f = fake(), q = createQueue(f.run), got = [];
  q.subscribe((k) => got.push(k));
  q.plan(jobs('a', 'b'));
  f.live[0].ok(); await tick();
  f.live[1].ok(); await tick();
  assert.deepEqual(f.log, ['a', 'b']);
  assert.deepEqual(got, ['a', 'b']);
  assert.equal(q.get('a'), 'a!');
});

test('balão aberto na tela passa na frente; o interrompido volta depois', async () => {
  const f = fake(), q = createQueue(f.run);
  q.plan(jobs('a', 'b', 'c'));
  q.plan(jobs('c', 'a', 'b'), true); await tick();
  assert.deepEqual(f.log, ['a', 'para a', 'c']);
  f.live[1].ok(); await tick();
  assert.equal(f.log.at(-1), 'a');
});

test('virar a página larga o que ninguém quer mais; pré-carga não interrompe', async () => {
  const f = fake(), q = createQueue(f.run);
  q.plan(jobs('a', 'b'));
  q.plan(jobs('b', 'a')); await tick();
  assert.deepEqual(f.log, ['a']);
  q.plan(jobs('x')); await tick();
  assert.deepEqual(f.log, ['a', 'para a', 'x']);
});

test('limite de memória solta os antigos, nunca os da lista', async () => {
  const gone = [], q = createQueue((j) => ({ promise: Promise.resolve(j.key), stop() {} }), { max: 2, onEvict: (r) => gone.push(r) });
  q.plan(jobs('a', 'b')); await tick();
  q.plan(jobs('c', 'b')); await tick();
  assert.deepEqual(gone, ['a']);
  assert.equal(q.get('b'), 'b');
});

test('área do balão fica dentro da página e o zoom respeita a tela', () => {
  const a = bubbleArea([{ x: 0, y: 0.9, w: 0.3, h: 0.1 }]);
  assert.ok(a.x === 0 && a.x + a.w <= 1 && a.y + a.h <= 1 + 1e-9 && a.w > 0.3);
  assert.equal(bubbleScale(100, 100, 2.2, 393, 852), 2.2);
  assert.ok(bubbleScale(300, 100, 2.2, 393, 852) < 1.3);
});

test('sameTone recusa saída preta ou clara demais', () => {
  const inp = new Uint8Array(4 * 16).fill(128), out = (v) => new Uint8Array(4 * 64).fill(v);
  assert.ok(sameTone(inp, out(133)));
  assert.ok(!sameTone(inp, out(0)));
  assert.ok(!sameTone(inp, out(180)));
});

test('pesos de 16 bits voltam ao valor certo', () => {
  assert.deepEqual([...halfToFloat(new Uint16Array([0x3c00, 0xc000, 0, 0x3555, 0x0001]))], [1, -2, 0, 0.333251953125, 2 ** -24]);
});

test('pedaço com vizinhança cabe nos buffers da placa', () => {
  for (const n of [100, 129, 300, 671]) for (const t of spans(n)) assert.ok(t.pb - t.pa <= MAX_SIDE);
});

test('proteção: só acusa queda quando a página morre na tela', () => {
  const m = new Map(), store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' }), win = new EventTarget();
  guard(store, doc, win);
  assert.ok(crashedLastTime(store)); // morreu lendo
  assert.ok(!crashedLastTime(store)); // a marca vale uma vez
  const off = guard(store, doc, win);
  doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange'));
  assert.ok(!crashedLastTime(store)); // trocou de app
  doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange'));
  off();
  assert.ok(!crashedLastTime(store)); // saiu do leitor
});
