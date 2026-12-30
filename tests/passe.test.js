// Regras do pagamento único com um Asaas e um banco de mentira
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPass } from '../supabase/functions/_shared/passe.js';
import { maskCpf, isMine } from '../src/lib/passRules.js';

const U = { id: 'u1', email: 'a@b.c' };
const DADOS = { nome: 'Pessoa de Teste', cpf: '249.715.637-92', aceite: true, preco_centavos: 2490 };
const PIX = { metodo: 'PIX', ...DADOS }, CARTAO = { metodo: 'CREDIT_CARD', ...DADOS };
function world({ mode = 'on', exempt = false } = {}) {
  const w = { rows: [], bills: new Map(), calls: [], clock: new Date('2027-01-10T15:00:00Z'), mode, fail: {} };
  let n = 0;
  const call = (k) => { w.calls.push(k); if (w.fail[k]) throw w.fail[k]; };
  const nf = () => { throw Object.assign(new Error('404'), { status: 404 }); };
  const asaas = {
    environment: mode === 'test' ? 'test' : 'on',
    createCustomer: async () => { call('createCustomer'); return { id: 'cus' }; },
    updateCustomer: async () => { call('updateCustomer'); return { id: 'cus' }; },
    createPayment: async (p) => { call('createPayment'); const b = { ...p, id: 'pay' + ++n, status: 'PENDING', invoiceUrl: 'https://x/' + n }; w.bills.set(b.id, b); return { ...b }; },
    getPayment: async (id) => { call('getPayment'); return { ...(w.bills.get(id) || nf()) }; },
    deletePayment: async (id) => { call('deletePayment'); w.bills.delete(id); },
    pixQrCode: async () => { call('pixQrCode'); return { encodedImage: 'aaa', payload: '000201' }; },
    confirmSandbox: async (id) => { w.bills.get(id).status = 'RECEIVED'; },
    refundPayment: async (id) => { call('refundPayment'); w.bills.get(id).status = 'REFUNDED'; return { ...w.bills.get(id) }; },
  };
  const repo = {
    settings: async () => ({ mode: w.mode, price_cents: 2490, refund_days: 7 }),
    isExempt: async () => exempt,
    isPaid: async (uid, env) => w.rows.some((r) => r.user_id === uid && r.environment === env && r.status === 'paid' && !r.refund_requested_at),
    list: async (uid, env) => w.rows.filter((r) => r.user_id === uid && (!env || r.environment === env)).reverse().map((r) => ({ ...r })),
    byId: async (id) => w.rows.find((r) => r.id === id) || null,
    byPayment: async (id) => w.rows.find((r) => r.payment_id === id) || null,
    insert: async (r) => {
      if (w.rows.some((x) => x.status === 'pending' && x.user_id === r.user_id)) return null;
      const row = { payment_id: null, customer_id: null, refund_requested_at: null, attention: null, ...r, id: crypto.randomUUID(), status: 'pending', created_at: w.clock.toISOString() };
      w.rows.push(row); return { ...row };
    },
    update: async (id, p) => ({ ...Object.assign(w.rows.find((r) => r.id === id), p) }),
  };
  w.pass = createPass({ asaas, repo, now: () => new Date(w.clock) });
  w.go = (days) => { w.clock = new Date(+w.clock + days * 86400e3); };
  w.pay = (id = 'pay' + n) => { w.bills.get(id).status = 'RECEIVED'; };
  w.count = (k) => w.calls.filter((c) => c === k).length;
  return w;
}

test('Pix: cria a cobrança de R$ 24,90 e libera quando o Asaas confirma', async () => {
  const w = world();
  const r = await w.pass.create(U, PIX);
  assert.equal(r.pix.payload, '000201');
  assert.equal(r.test, false);
  assert.equal(w.bills.get('pay1').value, 24.9);
  assert.equal(w.bills.get('pay1').dueDate, '2027-01-10');
  assert.equal((await w.pass.check(U)).status, 'pending');
  w.pay();
  assert.equal((await w.pass.check(U)).status, 'paid');
  await assert.rejects(w.pass.create(U, PIX), { code: 'ja_liberada' });
  assert.ok(!JSON.stringify(w.rows).includes('24971563792'), 'CPF não pode ficar no nosso banco');
});

test('o aviso do Asaas libera com o app fechado; repetido ou falso não muda nada', async () => {
  const w = world();
  await w.pass.create(U, PIX);
  await w.pass.notice('pay1');
  assert.equal(w.rows[0].status, 'pending', 'aviso sem pagamento de verdade não libera');
  w.pay();
  await w.pass.notice('pay1');
  await w.pass.notice('pay1');
  assert.equal(w.rows[0].status, 'paid');
  assert.deepEqual(await w.pass.notice('de-outro-negocio'), { ok: true, ignorado: true });
});

test('aviso que chega antes de gravarmos o id encontra o pedido pelo nosso código', async () => {
  const w = world();
  await w.pass.create(U, PIX);
  w.rows[0].payment_id = null;
  w.pay();
  await w.pass.notice('pay1');
  assert.equal(w.rows[0].status, 'paid');
});

test('Pix vencido é apagado no Asaas, e pagar um que já tínhamos cancelado ainda libera', async () => {
  const w = world();
  await w.pass.create(U, PIX);
  w.bills.get('pay1').status = 'OVERDUE';
  await assert.rejects(w.pass.create(U, { metodo: 'PIX', continuar: true }), { code: 'sem_cobranca' });
  assert.equal(w.bills.has('pay1'), false);
  const v = world();
  await v.pass.create(U, PIX);
  v.rows[0].status = 'canceled';
  v.pay();
  await v.pass.notice('pay1');
  assert.equal(v.rows[0].status, 'paid');
});

test('repetir usa a mesma cobrança; trocar a forma apaga a anterior; pagar duas vezes é sinalizado', async () => {
  const w = world();
  await w.pass.create(U, PIX);
  await w.pass.create(U, { metodo: 'PIX', continuar: true });
  assert.equal(w.count('createPayment'), 1);
  const old = { ...w.bills.get('pay1') };
  assert.equal((await w.pass.create(U, CARTAO)).url, 'https://x/2');
  assert.deepEqual(w.rows.map((r) => r.status), ['canceled', 'pending']);
  w.pay('pay2'); await w.pass.notice('pay2');
  w.bills.set('pay1', { ...old, status: 'RECEIVED' }); await w.pass.notice('pay1');
  assert.match(w.rows[0].attention, /duas vezes/);
});

test('devolução em 7 dias: tira o acesso e devolve uma vez só', async () => {
  const w = world();
  await w.pass.create(U, PIX); w.pay(); await w.pass.notice('pay1');
  w.go(6);
  assert.deepEqual(await w.pass.refund(U), { ok: true, pendente: false });
  assert.equal(w.rows[0].status, 'refunded');
  await assert.rejects(w.pass.refund(U), { status: 404 });
  assert.equal(w.count('refundPayment'), 1);
  assert.equal((await w.pass.create(U, PIX)).status, 'pending', 'pode comprar de novo');
});

test('devolução fora do prazo é recusada; a que falha fica registrada e pode ser repetida', async () => {
  const w = world();
  await w.pass.create(U, PIX); w.pay(); await w.pass.notice('pay1');
  w.fail.refundPayment = new Error('saldo insuficiente');
  assert.equal((await w.pass.refund(U)).pendente, true);
  assert.match(w.rows[0].attention, /saldo/);
  await assert.rejects(w.pass.create(U, PIX), /devolução/);
  delete w.fail.refundPayment; w.go(30);
  assert.equal((await w.pass.refund(U)).pendente, false);
  const v = world();
  await v.pass.create(U, PIX); v.pay(); await v.pass.notice('pay1'); v.go(8);
  await assert.rejects(v.pass.refund(U), { status: 403 });
  assert.equal(v.rows[0].refund_requested_at, null);
});

test('contestação no cartão tira o acesso', async () => {
  const w = world();
  await w.pass.create(U, CARTAO); w.pay(); await w.pass.notice('pay1');
  w.bills.get('pay1').status = 'CHARGEBACK_REQUESTED';
  await w.pass.notice('pay1');
  assert.equal(w.rows[0].status, 'refunded');
  assert.match(w.rows[0].attention, /contestado/);
});

test('recusa venda fechada, chave do ambiente errado, dados errados e preço antigo sem criar cobrança', async () => {
  await assert.rejects(world({ mode: 'off' }).pass.create(U, PIX), { status: 403 });
  await assert.rejects(world({ mode: 'test' }).pass.create(U, PIX), { status: 403 });
  const x = world(); x.mode = 'test';
  await assert.rejects(world({ exempt: true }).pass.create(U, PIX), { code: 'ja_liberada' });
  const w = world();
  for (const bad of [{ metodo: 'BOLETO' }, { nome: 'Ana' }, { cpf: '111.111.111-11' }, { aceite: false }]) await assert.rejects(w.pass.create(U, { ...PIX, ...bad }), { status: 400 });
  await assert.rejects(w.pass.create(U, { ...PIX, preco_centavos: 1 }), { code: 'preco_mudou' });
  w.mode = 'test';
  const t = world({ exempt: true }); t.mode = 'test';
  await assert.rejects(t.pass.create(U, PIX), { status: 503 });
  assert.equal(w.rows.length + t.rows.length, 0);
});

test('cobrança de outro pedido ou de valor menor não libera', async () => {
  const w = world();
  await w.pass.create(U, PIX);
  Object.assign(w.bills.get('pay1'), { status: 'RECEIVED', value: 1 });
  await assert.rejects(w.pass.check(U), /não confere/);
  assert.equal(w.rows[0].status, 'pending');
});

test('falha no Asaas não prende a pessoa numa cobrança pela metade; sem QR Code sobra a página', async () => {
  const w = world();
  w.fail.createPayment = Object.assign(new Error('CPF recusado'), { status: 400 });
  await assert.rejects(w.pass.create(U, PIX), /CPF recusado/);
  delete w.fail.createPayment;
  w.fail.pixQrCode = new Error('sem chave Pix');
  const r = await w.pass.create(U, PIX);
  assert.equal(r.pix, null);
  assert.ok(r.url);
});

test('simular só existe no teste, e apagar a conta cancela o Pix em aberto', async () => {
  const w = world();
  await w.pass.create(U, PIX);
  await assert.rejects(w.pass.simulate(U), { status: 403 });
  await w.pass.closeAccount(U);
  assert.equal(w.bills.size, 0);
  assert.equal(w.rows[0].status, 'canceled');
  const t = world({ mode: 'test', exempt: true });
  assert.equal((await t.pass.create(U, PIX)).test, true);
  assert.equal((await t.pass.simulate(U)).status, 'paid');
});

test('tela: máscara do CPF e o que é da própria pessoa', () => {
  assert.equal(maskCpf('52998224725999'), '529.982.247-25');
  assert.equal(maskCpf('5299'), '529.9');
  assert.equal(isMine({ user_id: 'u1', in_catalog: false }, 'u1'), true);
  assert.equal(isMine({ user_id: 'u1', in_catalog: true }, 'u1'), false);
  assert.equal(isMine({ user_id: 'u2' }, 'u1'), false);
  assert.equal(isMine({}, null), false);
});
