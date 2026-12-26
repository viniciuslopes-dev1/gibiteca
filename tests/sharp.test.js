import test from 'node:test';
import assert from 'node:assert/strict';
import { spans, toPlanes, pasteTile, sameTone } from '../src/lib/tiles.js';
import { createQueue, STOPPED } from '../src/lib/sharpQueue.js';
import { bubbleArea, bubbleScale } from '../src/lib/bubbleView.js';

test('pedaços cobrem tudo sem buraco nem sobra', () => {
  for (const n of [8, 224, 225, 700]) {
    const s = spans(n);
    assert.equal(s[0].a, 0);
    assert.equal(s.at(-1).b, n);
    s.forEach((t, i) => { if (i) assert.equal(t.a, s[i - 1].b); assert.ok(t.b - t.a <= 224 && t.pa >= 0 && t.pb <= n); });
  }
});

for (const k of [2, 4]) test(`emenda dos pedaços é exata (${k}x)`, () => {
  const W = 300, H = 250, src = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) { src[i * 4] = i % 251; src[i * 4 + 1] = (i / W) % 256; src[i * 4 + 2] = 90; src[i * 4 + 3] = 255; }
  const out = new Uint8ClampedArray(W * k * H * k * 4);
  for (const ty of spans(H)) for (const tx of spans(W)) {
    const t = toPlanes(src, W, tx, ty), pw = t.w * 4, up = new Float32Array(3 * pw * t.h * 4);
    for (let c = 0; c < 3; c++) for (let y = 0; y < t.h * 4; y++) for (let x = 0; x < pw; x++) up[c * pw * t.h * 4 + y * pw + x] = t.data[c * t.w * t.h + (y >> 2) * t.w + (x >> 2)];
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

test('sameTone recusa saída preta, clara demais ou NaN', () => {
  const inp = new Float32Array(3 * 16).fill(0.5), out = (v) => new Float32Array(3 * 256).fill(v);
  assert.ok(sameTone(inp, out(0.52)));
  assert.ok(!sameTone(inp, out(0)));
  assert.ok(!sameTone(inp, out(0.7)));
  assert.ok(!sameTone(inp, out(NaN)));
});
