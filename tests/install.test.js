import test from 'node:test';
import assert from 'node:assert/strict';
import { browsersFor, detect, shouldShow } from '../src/lib/install.js';

const ios = (tail) => `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${tail}`;
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const chrome = (os, extra = '') => `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 ${extra}Safari/537.36`;

test('reconhece aparelho e navegador', () => {
  const is = (ua, want, maxTouchPoints = 5) => assert.deepEqual(detect({ userAgent: ua, maxTouchPoints }), want);
  is(ios('Version/27.0 Mobile/15E148 Safari/604.1'), { system: 'iphone', browser: 'safari', safari: 27 });
  is(ios('Version/17.5 Mobile/15E148 Safari/604.1'), { system: 'iphone', browser: 'safari', safari: 17 });
  is(ios('CriOS/143.0.0.0 Mobile/15E148 Safari/604.1'), { system: 'iphone', browser: 'chrome', safari: null });
  is(ios('Mobile/15E148 Instagram 400.0'), { system: 'iphone', browser: 'outro', safari: null });
  is(mac, { system: 'ipad', browser: 'safari', safari: 26 });
  is(mac, { system: 'mac', browser: 'safari', safari: 26 }, 0);
  is(chrome('Linux; Android 10; K', 'Mobile '), { system: 'android', browser: 'chrome', safari: null });
  is(chrome('Linux; Android 10; K', 'Mobile ').replace('Chrome', 'SamsungBrowser/29.0 Chrome'), { system: 'android', browser: 'outro', safari: null });
  is(chrome('Windows NT 10.0; Win64; x64'), { system: 'pc', browser: 'chrome', safari: null }, 0);
});

test('só oferece Safari onde ele existe', () => {
  assert.deepEqual(browsersFor('iphone'), ['safari', 'chrome']);
  assert.deepEqual(browsersFor('android'), ['chrome']);
});

test('fechada, a telinha volta em uma semana; já instalou, não volta', () => {
  const now = 1e12, day = 864e5;
  assert.equal(shouldShow(null, now), true);
  assert.equal(shouldShow({ at: now - day }, now), false);
  assert.equal(shouldShow({ at: now - 8 * day }, now), true);
  assert.equal(shouldShow({ done: true }, now), false);
});
