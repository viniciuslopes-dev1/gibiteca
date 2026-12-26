import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EM_VIGOR, EMPRESA, ROTULOS, VERSAO } from '../src/legal/empresa.js';
import { dadosFaltando, inline, parse } from '../src/lib/legalText.js';

const textos = ['privacidade', 'termos', 'cookies', 'direitos-autorais'];
const ler = (n) => readFileSync(new URL(`../src/legal/${n}.md`, import.meta.url), 'utf8');

test('os textos só entram em vigor com todos os dados do fornecedor', () => {
  if (EM_VIGOR) assert.deepEqual(dadosFaltando(), []);
  assert.match(VERSAO, /^\d{4}-\d{2}-\d{2}$/);
});

test('todo {{campo}} dos textos existe em empresa.js', () => {
  for (const n of textos) for (const [, campo] of ler(n).matchAll(/\{\{(\w+)\}\}/g)) assert.ok(campo in EMPRESA && campo in ROTULOS, `${n}: ${campo}`);
});

test('nenhuma marca de Markdown sobra na tela e as tabelas têm todas as colunas', () => {
  for (const n of textos) for (const b of parse(ler(n))) {
    const partes = b.type === 'table' ? [b.head, ...b.rows].flat() : b.items || [b.text];
    if (b.type === 'table') for (const r of b.rows) assert.equal(r.length, b.head.length, `${n}: ${r[0]}`);
    for (const p of partes) for (const i of inline(p)) assert.doesNotMatch(i.t || i.b || i.a || '', /\*\*|\]\(|\{\{|^#|^\|/, `${n}: ${p}`);
  }
});

test('links internos dos textos apontam para páginas que existem', () => {
  const rotas = [...textos.map((t) => `#/${t}`), '#/seus-dados'];
  for (const n of textos) for (const [, href] of ler(n).matchAll(/\]\((#[^)]+)\)/g)) assert.ok(rotas.includes(href), `${n}: ${href}`);
});

test('dado que falta aparece como pendência e dado preenchido aparece no texto', () => {
  assert.deepEqual(inline('Fale: {{email}}.', { email: null }), [{ t: 'Fale: ' }, { falta: 'e-mail de contato' }, { t: '.' }]);
  assert.deepEqual(inline('Fale: {{email}}.', { email: 'a@b.c' }).map((p) => p.t).join(''), 'Fale: a@b.c.');
});
