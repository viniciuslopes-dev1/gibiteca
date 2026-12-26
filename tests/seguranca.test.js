import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCsp } from '../src/lib/csp.js';
import { SUPABASE_URL } from '../src/lib/projeto.js';
import { checkEntries, UnsafeFileError } from '../src/lib/limits.js';

test('CSP: sem script embutido, sem eval e só os endereços do app', () => {
  const csp = buildCsp(SUPABASE_URL);
  const dir = Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));
  assert.deepEqual(dir['script-src'], ["'self'", "'wasm-unsafe-eval'"]);
  assert.ok(dir['connect-src'].includes(SUPABASE_URL));
  assert.ok(dir['connect-src'].includes(SUPABASE_URL.replace('.supabase.co', '.storage.supabase.co')));
  assert.ok(!/(^|\s)(https:|\*)(\s|;|$)/.test(csp), 'nenhum curinga geral');
  assert.deepEqual(dir['object-src'], ["'none'"]);
});

test('limites: HQ normal passa, bomba de descompactação não', () => {
  const MB = 1024 * 1024;
  checkEntries(Array(300).fill({ size: 5 * MB }));
  assert.throws(() => checkEntries([{ size: 4000 * MB }]), UnsafeFileError);
  assert.throws(() => checkEntries(Array(100).fill({ size: 100 * MB })), UnsafeFileError);
  assert.throws(() => checkEntries(Array(5001).fill({ size: 1 })), UnsafeFileError);
});
