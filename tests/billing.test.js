import test from 'node:test';
import assert from 'node:assert/strict';
import { createBilling, deriveState, addMonth, brDate, validCpf } from '../supabase/functions/_shared/billing.js';
import { createAsaas, asaasEnvironment, AsaasError } from '../supabase/functions/_shared/asaas.js';
import { billingView, canRefund, maskCpf } from '../src/lib/billing.js';

const USER = { id: 'u1', email: 'cliente@example.com', email_confirmed_at: '2027-01-01' };
const INPUT = { metodo: 'PIX', nome: 'Maria da Silva', cpf: '529.982.247-25', aceite: true, preco_centavos: 2490 };
const DAY = 86400e3;

// Asaas e banco de mentira, com relógio próprio
function world({ mode = 'test', exempt = true } = {}) {
  const w = {
    clock: new Date('2027-01-10T15:00:00Z'),
    settings: { mode, price_cents: 2490, grace_days: 7, refund_days: 7 },
    subs: [], pays: [], events: new Map(), remoteSubs: new Map(), remotePays: new Map(), calls: [], fail: {}, n: 0,
  };
  const call = (name, ...a) => { w.calls.push([name, ...a]); if (w.fail[name]) throw w.fail[name]; };
  const missing = () => { throw new AsaasError(404, []); };
  w.charge = (subId, dueDate) => {
    const s = w.remoteSubs.get(subId);
    const p = { id: `pay_${++w.n}`, subscription: subId, value: s.value, status: 'PENDING', dueDate, invoiceUrl: `https://asaas/${w.n}` };
    w.remotePays.set(p.id, p);
    return p;
  };
  const asaas = {
    environment: mode === 'on' ? 'on' : 'test',
    createCustomer: async (c) => { call('createCustomer', c); return { id: 'cus_1' }; },
    updateCustomer: async (id, c) => { call('updateCustomer', id, c); return { id }; },
    createSubscription: async (s) => {
      call('createSubscription', s);
      const id = `sub_${++w.n}`;
      w.remoteSubs.set(id, { ...s, id, status: 'ACTIVE' });
      w.charge(id, s.nextDueDate);
      if (w.fail.afterCreate) throw w.fail.afterCreate;
      return { id };
    },
    getSubscription: async (id) => w.remoteSubs.get(id) || missing(),
    findSubscriptions: async (ref) => [...w.remoteSubs.values()].filter((s) => s.externalReference === ref),
    listPayments: async (id) => { call('listPayments', id); return [...w.remotePays.values()].filter((p) => p.subscription === id); },
    getPayment: async (id) => { call('getPayment', id); return w.remotePays.get(id) || missing(); },
    refundPayment: async (id) => { call('refundPayment', id); const p = w.remotePays.get(id); p.status = 'REFUNDED'; return { ...p }; },
    deleteSubscription: async (id) => {
      call('deleteSubscription', id);
      w.remoteSubs.delete(id);
      for (const p of w.remotePays.values()) if (p.subscription === id && ['PENDING', 'OVERDUE'].includes(p.status)) w.remotePays.delete(p.id);
    },
    listPixAuthorizations: async () => { call('listPixAuthorizations'); return [{ id: 'aut_1', status: 'ACTIVE' }, { id: 'aut_2', status: 'EXPIRED' }]; },
    cancelPixAuthorization: async (id) => call('cancelPixAuthorization', id),
  };
  const open = ['pending', 'active', 'past_due'];
  const repo = {
    settings: async () => w.settings,
    isExempt: async () => exempt,
    subscriptions: async (uid, env) => w.subs.filter((s) => s.user_id === uid && (!env || s.environment === env)).reverse().map((s) => ({ ...s })),
    byId: async (id) => { const s = w.subs.find((x) => x.id === id); return s ? { ...s } : null; },
    updateIfUnchanged: async (row, patch) => {
      await w.beforeSave?.();
      const s = w.subs.find((x) => x.id === row.id);
      return s.version === row.version ? { ...Object.assign(s, patch, { version: s.version + 1 }) } : null;
    },
    byProviderId: async (id) => w.subs.find((s) => s.provider_subscription_id === id) || null,
    insertSubscription: async (row) => {
      if (w.subs.some((s) => s.user_id === row.user_id && open.includes(s.status))) return null;
      const s = { id: crypto.randomUUID(), version: 0, status: 'pending', provider_subscription_id: null, provider_customer_id: null, first_paid_at: null, current_period_end: null, canceled_at: null, refund_requested_at: null, attention: null, synced_at: null, created_at: w.clock.toISOString(), ...row };
      w.subs.push(s);
      return { ...s };
    },
    updateSubscription: async (id, patch) => ({ ...Object.assign(w.subs.find((s) => s.id === id), patch) }),
    payments: async (id) => w.pays.filter((p) => p.subscription_id === id).map((p) => ({ ...p })),
    upsertPayments: async (rows) => {
      for (const r of rows) { w.pays = w.pays.filter((p) => p.provider_payment_id !== r.provider_payment_id); w.pays.push(r); }
    },
    eventDone: async (id) => { if (!w.events.has(id)) w.events.set(id, false); return w.events.get(id); },
    finishEvent: async (id, err) => { if (!err) w.events.set(id, true); },
  };
  w.billing = createBilling({ asaas, repo, now: () => new Date(w.clock) });
  w.go = (days) => { w.clock = new Date(+w.clock + days * DAY); };
  w.set = (pay, status) => { pay.status = status; if (['RECEIVED', 'CONFIRMED'].includes(status)) pay.clientPaymentDate = brDate(w.clock); };
  w.event = (pay, type, id = `evt_${++w.n}`) => w.billing.handleEvent({ id, event: type, payment: { id: pay.id, subscription: pay.subscription } });
  w.sub = () => w.subs.at(-1);
  w.lastPay = () => [...w.remotePays.values()].at(-1);
  w.count = (name) => w.calls.filter((c) => c[0] === name).length;
  w.subscribeAndPay = async (input = {}) => {
    await w.billing.subscribe(USER, { ...INPUT, ...input });
    const p = w.lastPay();
    w.set(p, 'RECEIVED');
    await w.event(p, 'PAYMENT_RECEIVED');
    return p;
  };
  return w;
}
const rejects = (p, status, re) => assert.rejects(p, (e) => { assert.equal(e.status, status, e.message); if (re) assert.match(e.message, re); return true; });

test('datas: mês seguinte respeita meses curtos e o dia é o de Brasília', () => {
  assert.equal(addMonth('2027-01-31'), '2027-02-28');
  assert.equal(addMonth('2028-01-31'), '2028-02-29');
  assert.equal(addMonth('2026-12-26'), '2027-01-26');
  assert.equal(brDate(new Date('2027-01-11T01:00:00Z')), '2027-01-10');
});

test('CPF: confere os dígitos', () => {
  assert.equal(validCpf('529.982.247-25'), '52998224725');
  for (const bad of ['529.982.247-24', '111.111.111-11', '123', '', null]) assert.equal(validCpf(bad), null);
  assert.equal(maskCpf('52998224725999'), '529.982.247-25');
  assert.equal(maskCpf('5299'), '529.9');
});

test('assinar cria a cobrança com o preço da tabela e devolve a página de pagamento', async () => {
  const w = world();
  const { url } = await w.billing.subscribe(USER, INPUT);
  assert.match(url, /^https:\/\/asaas\//);
  const sent = w.calls.find((c) => c[0] === 'createSubscription')[1];
  assert.equal(sent.value, 24.9);
  assert.equal(sent.nextDueDate, '2027-01-10');
  assert.equal(sent.externalReference, w.sub().id);
  assert.equal(w.sub().status, 'pending');
  assert.ok(!JSON.stringify([w.subs, w.pays]).includes('52998224725'), 'CPF não pode ficar no nosso banco');
});

test('assinar recusa preço desatualizado, falta de aceite, CPF errado e cobrança desligada', async () => {
  const w = world();
  await rejects(w.billing.subscribe(USER, { ...INPUT, preco_centavos: 1 }), 409, /preço mudou/);
  await rejects(w.billing.subscribe(USER, { ...INPUT, aceite: 'sim' }), 400);
  await rejects(w.billing.subscribe(USER, { ...INPUT, cpf: '1' }), 400);
  await rejects(w.billing.subscribe(USER, { ...INPUT, metodo: 'BOLETO' }), 400);
  await rejects(world({ mode: 'off' }).billing.subscribe(USER, INPUT), 403);
  await rejects(world({ exempt: false }).billing.subscribe(USER, INPUT), 403);
  assert.equal(w.subs.length, 0);
});

test('chave de teste com cobrança real ligada (e o contrário) não cobra ninguém', async () => {
  const w = world({ mode: 'on', exempt: false });
  w.settings = { ...w.settings, mode: 'test' };
  await rejects(w.billing.subscribe(USER, INPUT), 503);
  assert.equal(asaasEnvironment('$aact_prod_x'), 'on');
  assert.equal(asaasEnvironment('$aact_hmlg_x'), 'test');
  assert.equal(asaasEnvironment(undefined), null);
});

test('dois toques em Assinar não criam duas assinaturas', async () => {
  const w = world();
  const r = await Promise.allSettled([w.billing.subscribe(USER, INPUT), w.billing.subscribe(USER, INPUT)]);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  const again = await w.billing.subscribe(USER, INPUT); // voltou depois: mesma página
  assert.equal(again.url, r.find((x) => x.status === 'fulfilled').value.url);
  assert.equal(w.count('createSubscription'), 1);
});

test('trocar de Pix para cartão antes de pagar encerra a primeira', async () => {
  const w = world();
  await w.billing.subscribe(USER, INPUT);
  await w.billing.subscribe(USER, { ...INPUT, metodo: 'CREDIT_CARD' });
  assert.equal(w.remoteSubs.size, 1);
  assert.deepEqual(w.subs.map((s) => s.status), ['expired', 'pending']);
});

test('criação que falha no meio não deixa assinatura solta no Asaas', async () => {
  const w = world();
  w.fail.afterCreate = new Error('tempo esgotado');
  await assert.rejects(w.billing.subscribe(USER, INPUT));
  assert.equal(w.remoteSubs.size, 0);
  assert.equal(w.sub().status, 'expired');
  delete w.fail.afterCreate;
  await w.billing.subscribe(USER, INPUT);
  assert.equal(w.remoteSubs.size, 1);
});

test('pagamento confirmado libera um mês; aviso repetido ou fora de ordem não muda nada', async () => {
  const w = world();
  const p = await w.subscribeAndPay();
  assert.equal(w.sub().status, 'active');
  assert.equal(w.sub().current_period_end, '2027-02-11T02:59:59.000Z');
  const seen = () => { const { version, synced_at, ...s } = w.sub(); return JSON.stringify(s); };
  const before = seen();
  await w.event(p, 'PAYMENT_CREATED'); // chegou atrasado
  assert.equal(w.sub().status, 'active');
  await w.event(p, 'PAYMENT_RECEIVED', 'evt_x');
  assert.deepEqual(await w.event(p, 'PAYMENT_RECEIVED', 'evt_x'), { repetido: true });
  assert.equal(seen(), before);
});

test('aviso falso de pagamento não libera nada', async () => {
  const w = world();
  await w.billing.subscribe(USER, INPUT);
  await w.event(w.lastPay(), 'PAYMENT_RECEIVED'); // no Asaas continua PENDING
  assert.equal(w.sub().status, 'pending');
  await w.billing.handleEvent({ id: 'e1', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_nada', subscription: 'sub_nada' } });
  await rejects(w.billing.handleEvent({}), 400);
});

test('aviso que falha é processado de novo quando o Asaas repete', async () => {
  const w = world();
  await w.billing.subscribe(USER, INPUT);
  const p = w.lastPay();
  w.set(p, 'RECEIVED');
  w.fail.getPayment = new Error('fora do ar');
  await assert.rejects(w.event(p, 'PAYMENT_RECEIVED', 'evt_r'));
  delete w.fail.getPayment;
  await w.event(p, 'PAYMENT_RECEIVED', 'evt_r');
  assert.equal(w.sub().status, 'active');
});

test('renovação que falha: atraso, pagamento atrasado sem empurrar o vencimento, e volta ao normal', async () => {
  const w = world();
  await w.subscribeAndPay();
  w.go(32);
  const p2 = w.charge(w.sub().provider_subscription_id, '2027-02-10');
  w.set(p2, 'OVERDUE');
  await w.event(p2, 'PAYMENT_OVERDUE');
  assert.equal(w.sub().status, 'past_due');
  assert.equal(w.sub().pay_url, p2.invoiceUrl);
  w.set(p2, 'CONFIRMED');
  await w.event(p2, 'PAYMENT_CONFIRMED');
  assert.equal(w.sub().status, 'active');
  assert.equal(w.sub().current_period_end, '2027-03-11T02:59:59.000Z');
});

test('dois meses sem pagar encerra a recorrência', async () => {
  const w = world();
  await w.subscribeAndPay();
  for (const due of ['2027-02-10', '2027-03-10']) {
    w.go(31);
    const p = w.charge(w.sub().provider_subscription_id, due);
    w.set(p, 'OVERDUE');
    await w.event(p, 'PAYMENT_OVERDUE');
  }
  assert.equal(w.sub().status, 'canceled');
  assert.equal(w.remoteSubs.size, 0);
});

test('quem nunca pagou e deixou vencer sai sem acumular cobrança', async () => {
  const w = world();
  await w.billing.subscribe(USER, INPUT);
  w.set(w.lastPay(), 'OVERDUE');
  await w.event(w.lastPay(), 'PAYMENT_OVERDUE');
  assert.equal(w.sub().status, 'expired');
  assert.equal(w.remoteSubs.size, 0);
});

test('cancelar para a cobrança e o Pix Automático, e mantém o mês pago', async () => {
  const w = world();
  await w.subscribeAndPay();
  w.go(10);
  await w.billing.cancel(USER);
  assert.equal(w.sub().status, 'canceled');
  assert.equal(w.sub().current_period_end, '2027-02-11T02:59:59.000Z');
  assert.equal(w.remoteSubs.size, 0);
  assert.deepEqual(w.calls.filter((c) => c[0] === 'cancelPixAuthorization').map((c) => c[1]), ['aut_1']);
  assert.equal(w.count('refundPayment'), 0);
  await rejects(w.billing.cancel(USER), 404);
});

test('se o Asaas falhar, o cancelamento não é dado como feito', async () => {
  const w = world();
  await w.subscribeAndPay();
  w.fail.deleteSubscription = new Error('fora do ar');
  await assert.rejects(w.billing.cancel(USER));
  assert.equal(w.sub().status, 'active');
  delete w.fail.deleteSubscription;
  await w.billing.cancel(USER);
  assert.equal(w.sub().status, 'canceled');
});

test('voltar depois de cancelar só cobra quando o mês pago acabar', async () => {
  const w = world();
  await w.subscribeAndPay();
  w.go(5);
  await w.billing.cancel(USER);
  await w.billing.subscribe(USER, INPUT);
  assert.equal(w.calls.filter((c) => c[0] === 'createSubscription')[1][1].nextDueDate, '2027-02-10');
  assert.equal(w.count('createCustomer'), 1);
});

test('reembolso em 7 dias devolve tudo uma vez só e encerra', async () => {
  const w = world();
  await w.subscribeAndPay();
  w.go(6.9);
  assert.deepEqual(await w.billing.refund(USER), { ok: true, pendente: false });
  assert.equal(w.sub().status, 'refunded');
  assert.equal(w.remoteSubs.size, 0);
  await rejects(w.billing.refund(USER), 404);
  assert.equal(w.count('refundPayment'), 1);
});

test('reembolso depois do prazo é recusado e não cancela nada', async () => {
  const w = world();
  await w.subscribeAndPay();
  w.go(8);
  await rejects(w.billing.refund(USER), 403, /7 dias/);
  assert.equal(w.sub().status, 'active');
});

test('reembolso que falha (saldo insuficiente) fica registrado e pode ser repetido fora do prazo', async () => {
  const w = world();
  await w.subscribeAndPay();
  w.fail.refundPayment = new AsaasError(400, [{ description: 'Saldo insuficiente' }]);
  assert.deepEqual(await w.billing.refund(USER), { ok: true, pendente: true });
  assert.match(w.sub().attention, /Saldo insuficiente/);
  assert.ok(w.sub().refund_requested_at && w.sub().canceled_at);
  w.go(30);
  delete w.fail.refundPayment;
  assert.deepEqual(await w.billing.refund(USER), { ok: true, pendente: false });
  assert.equal(w.sub().status, 'refunded');
  assert.equal(w.sub().attention, null);
});

test('contestação no cartão derruba o acesso daquele mês', async () => {
  const w = world();
  const p = await w.subscribeAndPay({ metodo: 'CREDIT_CARD' });
  w.set(p, 'CHARGEBACK_REQUESTED');
  await w.event(p, 'PAYMENT_CHARGEBACK_REQUESTED');
  assert.equal(w.sub().current_period_end, null);
  assert.equal(w.sub().status, 'canceled');
  assert.equal(w.remoteSubs.size, 0, 'não cobra o mês seguinte');
});

test('pagamento que entra depois do cancelamento é sinalizado', async () => {
  const w = world();
  await w.subscribeAndPay();
  const p2 = w.charge(w.sub().provider_subscription_id, '2027-02-10');
  await w.billing.cancel(USER);
  w.remotePays.set(p2.id, p2);
  w.set(p2, 'RECEIVED');
  await w.event(p2, 'PAYMENT_RECEIVED');
  assert.match(w.sub().attention, /depois do cancelamento/);
  assert.equal(w.sub().status, 'canceled');
});

test('apagar a conta cancela a assinatura antes, e falha se não conseguir', async () => {
  const w = world();
  assert.deepEqual(await w.billing.closeAccount(USER), { ok: true });
  await w.subscribeAndPay();
  w.fail.deleteSubscription = new Error('fora do ar');
  await assert.rejects(w.billing.closeAccount(USER));
  delete w.fail.deleteSubscription;
  await w.billing.closeAccount(USER);
  assert.equal(w.remoteSubs.size, 0);
});

test('assinatura apagada no painel do Asaas encerra aqui', async () => {
  const w = world();
  await w.subscribeAndPay();
  const id = w.sub().provider_subscription_id;
  await w.billing.handleEvent({ id: 'e9', event: 'SUBSCRIPTION_DELETED', subscription: { id } });
  assert.equal(w.sub().status, 'active', 'aviso falso: no Asaas ela segue ativa');
  w.remoteSubs.delete(id);
  await w.billing.handleEvent({ id: 'e10', event: 'SUBSCRIPTION_DELETED', subscription: { id } });
  assert.equal(w.sub().status, 'canceled');
});

test('conferir ao voltar do pagamento funciona sem aviso nenhum', async () => {
  const w = world();
  await w.billing.subscribe(USER, INPUT);
  w.set(w.lastPay(), 'CONFIRMED');
  w.go(0.001);
  await w.billing.refresh(USER);
  assert.equal(w.sub().status, 'active');
});

test('o primeiro mês conta do pagamento, não do vencimento', () => {
  const s = deriveState({ status: 'pending' }, [{ status: 'RECEIVED', due_date: '2027-01-10', paid_on: '2027-01-13', paid_at: 'x' }]);
  assert.equal(s.current_period_end, '2027-02-14T02:59:59.000Z');
});

test('cliente do Asaas: ambiente pela chave, e apagar o que não existe é sucesso', async () => {
  const seen = [];
  const reply = (status, body) => new Response(JSON.stringify(body), { status });
  const fetch = async (url, init) => {
    seen.push([init.method, url, init.headers.access_token]);
    if (init.method === 'DELETE') return reply(404, {});
    return reply(400, { errors: [{ code: 'invalid', description: 'CPF inválido' }] });
  };
  const a = createAsaas({ key: '$aact_hmlg_abc', fetch });
  await a.deleteSubscription('sub_1');
  await assert.rejects(a.createCustomer({}), /CPF inválido/);
  assert.deepEqual(seen[0], ['DELETE', 'https://api-sandbox.asaas.com/v3/subscriptions/sub_1', '$aact_hmlg_abc']);
  await assert.rejects(createAsaas({ key: '', fetch }).getPayment('x'), /Chave/);
});

test('tela: a mensagem certa para cada situação', () => {
  const now = new Date('2027-02-01T12:00:00Z');
  const v = (subscription, extra) => billingView({ subscription, ...extra }, now);
  assert.equal(v(null), 'nenhuma');
  assert.equal(v(null, { exempt: true }), 'liberada');
  assert.equal(v({ status: 'past_due' }, { current: true }), 'atrasada');
  assert.equal(v({ status: 'past_due' }, { current: false }), 'bloqueada');
  assert.equal(v({ status: 'canceled', current_period_end: '2027-02-10T00:00:00Z' }), 'cancelada');
  assert.equal(v({ status: 'canceled', current_period_end: '2027-01-10T00:00:00Z' }), 'encerrada');
  assert.equal(v({ status: 'canceled', refund_requested_at: 'x' }), 'reembolso');
  assert.equal(canRefund({ subscription: { status: 'active', refund_until: '2027-02-02T00:00:00Z' } }, now), true);
  assert.equal(canRefund({ subscription: { status: 'active', refund_until: '2027-01-02T00:00:00Z' } }, now), false);
});

test('desistir logo depois de pagar não perde o pagamento', async () => {
  const w = world();
  await w.billing.subscribe(USER, INPUT);
  w.set(w.lastPay(), 'RECEIVED'); // o aviso ainda não chegou
  await rejects(w.billing.cancel(USER), 409, /acabou de cair/);
  assert.equal(w.sub().status, 'active');
  await w.billing.refund(USER);
  assert.equal(w.sub().status, 'refunded');
});

test('pagamento que entra depois de desistir libera o mês e pode ser devolvido', async () => {
  const w = world();
  await w.billing.subscribe(USER, INPUT);
  const p = w.lastPay();
  await w.billing.cancel(USER);
  assert.equal(w.sub().status, 'expired');
  w.remotePays.set(p.id, p);
  w.set(p, 'RECEIVED');
  await w.event(p, 'PAYMENT_RECEIVED');
  assert.equal(w.sub().status, 'canceled');
  assert.ok(w.sub().current_period_end && w.sub().attention);
  await w.billing.refund(USER);
  assert.equal(w.sub().status, 'refunded');
});

test('aviso que corre junto com o cancelamento não reativa a assinatura', async () => {
  const w = world();
  const p = await w.subscribeAndPay();
  let once = true;
  w.beforeSave = async () => { if (once) { once = false; await w.billing.cancel(USER); } };
  await w.event(p, 'PAYMENT_UPDATED'); // leu a linha antes do cancelamento e grava depois
  assert.equal(once, false);
  assert.equal(w.sub().status, 'canceled');
  assert.ok(w.sub().canceled_at);
});

test('reembolso feito com a recorrência ainda viva continua em aberto até encerrar', async () => {
  const w = world();
  const p = await w.subscribeAndPay();
  w.fail.deleteSubscription = new Error('fora do ar');
  assert.equal((await w.billing.refund(USER)).pendente, true);
  assert.equal(p.status, 'REFUNDED');
  assert.notEqual(w.sub().status, 'refunded');
  assert.match(w.sub().attention, /Reembolso pendente/);
  delete w.fail.deleteSubscription;
  assert.equal((await w.billing.refund(USER)).pendente, false);
  assert.equal(w.sub().status, 'refunded');
  assert.equal(w.remoteSubs.size, 0);
  assert.equal(w.count('refundPayment'), 1);
});

test('devolução feita no painel do Asaas encerra a recorrência', async () => {
  const w = world();
  const p = await w.subscribeAndPay();
  w.set(p, 'REFUNDED');
  await w.event(p, 'PAYMENT_REFUNDED');
  assert.equal(w.sub().status, 'canceled');
  assert.equal(w.remoteSubs.size, 0);
  assert.match(w.sub().attention, /fora do app/);
});

test('assinatura de outro negócio na mesma conta do Asaas é ignorada', async () => {
  const w = world();
  w.remoteSubs.set('sub_outro', { id: 'sub_outro', externalReference: 'pedido 12', status: 'ACTIVE' });
  assert.deepEqual(await w.billing.handleEvent({ id: 'e1', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', subscription: 'sub_outro' } }), { ok: true });
});

test('com a chave de teste, cancelar uma assinatura real avisa em vez de fingir que não existe', async () => {
  const w = world({ mode: 'on', exempt: false });
  await w.subscribeAndPay();
  w.sub().environment = 'test';
  await rejects(w.billing.cancel(USER), 503);
  await rejects(w.billing.subscribe({ ...USER, email_confirmed_at: null }, INPUT), 403, /e-mail/);
});

test('reembolso cujo encerramento falhou é concluído pelo próximo aviso, sem a pessoa tocar em nada', async () => {
  const w = world();
  const p = await w.subscribeAndPay({ metodo: 'CREDIT_CARD' });
  w.fail.deleteSubscription = new Error('fora do ar');
  await w.billing.refund(USER);
  await rejects(w.billing.subscribe(USER, INPUT), 409, /reembolso/i);
  delete w.fail.deleteSubscription;
  await w.event(p, 'PAYMENT_REFUNDED');
  assert.equal(w.remoteSubs.size, 0);
  assert.equal(w.sub().status, 'refunded');
});

test('contestação de um mês antigo também encerra', async () => {
  const w = world();
  const p1 = await w.subscribeAndPay({ metodo: 'CREDIT_CARD' });
  w.go(31);
  const p2 = w.charge(w.sub().provider_subscription_id, '2027-02-10');
  w.set(p2, 'CONFIRMED');
  await w.event(p2, 'PAYMENT_CONFIRMED');
  w.set(p1, 'CHARGEBACK_REQUESTED');
  await w.event(p1, 'PAYMENT_CHARGEBACK_REQUESTED');
  assert.equal(w.remoteSubs.size, 0);
  assert.match(w.sub().attention, /contestada/);
});

test('cartão em análise: nem desistir nem trocar de forma de pagamento', async () => {
  const w = world();
  await w.billing.subscribe(USER, { ...INPUT, metodo: 'CREDIT_CARD' });
  w.set(w.lastPay(), 'AWAITING_RISK_ANALYSIS');
  await rejects(w.billing.cancel(USER), 409, /análise/);
  await rejects(w.billing.subscribe(USER, INPUT), 409, /análise/);
  assert.equal(w.remoteSubs.size, 1);
});
