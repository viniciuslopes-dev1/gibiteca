// Regras do pagamento único. Não conhece Deno nem Supabase: recebe `asaas` (asaas.js) e `repo` (passeRepo.js),
// e por isso roda igual nos testes. A situação vem sempre da API do Asaas, nunca do navegador nem do aviso recebido.
import { brDate, validCpf } from './br.js';

export class PassError extends Error {
  constructor(status, message, code = 'recusado') { super(message); this.status = status; this.code = code; }
}

const PAID = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH']);
// REFUND_REQUESTED fica de fora: o Asaas ainda pode negar
const LOST = new Set(['REFUNDED', 'REFUND_IN_PROGRESS', 'CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE', 'AWAITING_CHARGEBACK_REVERSAL']);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function createPass({ asaas, repo, now = () => new Date() }) {
  const env = asaas.environment;
  const missing = (e) => { if (e.status === 404) return null; throw e; };

  // O que a tela precisa para mostrar a cobrança. Sem QR Code, a página do Asaas ainda serve.
  async function view(p) {
    if (p.status !== 'pending') return { status: p.status, method: p.method };
    let pix = null;
    if (p.method === 'PIX') {
      try {
        const q = await asaas.pixQrCode(p.payment_id);
        if (q.payload) pix = { image: q.encodedImage || null, payload: q.payload };
      } catch (e) { console.error('pixQrCode', e.message); }
    }
    return { status: 'pending', method: p.method, price_cents: p.price_cents, url: p.pay_url, pix, test: env === 'test' };
  }

  // Confere no Asaas. Vale para qualquer situação nossa: um Pix pago depois de a pessoa desistir também libera.
  async function sync(p) {
    if (!p.payment_id || p.status === 'refunded') return p;
    const remote = await asaas.getPayment(p.payment_id).catch(missing);
    if (remote && !remote.deleted && PAID.has(remote.status)) {
      if (p.status === 'paid') return p;
      if (remote.externalReference !== p.id || Math.round(remote.value * 100) < p.price_cents) throw new Error(`Cobrança ${p.payment_id} não confere com o pedido`);
      const twice = p.user_id && await repo.isPaid(p.user_id, p.environment);
      const attention = twice ? 'Pagou duas vezes: devolver esta cobrança no Asaas' : p.user_id ? null : 'Pagou depois de apagar a conta: avaliar devolução';
      return repo.update(p.id, { status: 'paid', paid_at: now().toISOString(), attention });
    }
    if (p.status === 'paid') {
      if (!remote || !LOST.has(remote.status)) return p; // sem certeza, não tira o acesso de quem pagou
      return repo.update(p.id, { status: 'refunded', attention: p.refund_requested_at || !remote.status.includes('CHARGEBACK') ? null : 'Pagamento contestado no cartão' });
    }
    if (p.status !== 'pending') return p;
    if (!remote || remote.deleted) return repo.update(p.id, { status: 'canceled' });
    // vencida: no Asaas ela ainda poderia ser paga por meses, então é apagada lá também
    if (remote.status === 'OVERDUE' || LOST.has(remote.status)) return discard(p);
    return p;
  }

  async function discard(p) {
    if (p.payment_id) await asaas.deletePayment(p.payment_id);
    return repo.update(p.id, { status: 'canceled' });
  }

  async function create(user, input) {
    const settings = await repo.settings();
    const exempt = await repo.isExempt(user.id);
    if (settings.mode === 'off' || (settings.mode === 'test' && !exempt)) throw new PassError(403, 'As vendas ainda não abriram.');
    if (settings.mode !== env) throw new PassError(503, 'O pagamento está em manutenção. Tente mais tarde.');
    if ((settings.mode === 'on' && exempt) || await repo.isPaid(user.id, env)) throw new PassError(409, 'Sua conta já está liberada.', 'ja_liberada');
    const method = input.metodo;
    if (method !== 'PIX' && method !== 'CREDIT_CARD') throw new PassError(400, 'Escolha Pix ou cartão.');

    const history = await repo.list(user.id, env);
    if (history.some((p) => p.status === 'paid' && p.refund_requested_at)) throw new PassError(409, 'Sua devolução ainda está em andamento. Espere ela terminar para pagar de novo.');
    let open = history.find((p) => p.status === 'pending');
    if (open?.payment_id) open = await sync(open);
    if (open?.status === 'paid') return view(open);
    const reuse = open?.status === 'pending' && open.payment_id && open.method === method && open.price_cents === settings.price_cents;
    if (input.continuar === true) {
      if (reuse) return view(open);
      throw new PassError(409, 'Esta cobrança não vale mais. Preencha os dados para gerar outra.', 'sem_cobranca');
    }

    const name = String(input.nome || '').trim().replace(/\s+/g, ' ');
    if (name.length < 5 || name.length > 100 || !name.includes(' ')) throw new PassError(400, 'Escreva seu nome completo.');
    const cpf = validCpf(input.cpf);
    if (!cpf) throw new PassError(400, 'Confira o CPF.');
    if (input.aceite !== true) throw new PassError(400, 'É preciso aceitar os termos.');
    if (input.preco_centavos !== settings.price_cents) throw new PassError(409, 'O preço mudou. Confira o valor novo antes de pagar.', 'preco_mudou');
    if (reuse) return view(open);
    if (open?.status === 'pending') {
      if (!open.payment_id && now() - new Date(open.created_at) < 60e3) throw new PassError(409, 'Seu pagamento já está sendo criado. Espere um instante.');
      await discard(open);
    }

    const row = await repo.insert({ user_id: user.id, environment: env, method, price_cents: settings.price_cents });
    if (!row) throw new PassError(409, 'Seu pagamento já está sendo criado. Espere um instante.');
    let payment;
    try {
      // notificationDisabled: o Asaas cobra por e-mail e SMS enviados
      const customer = { name, cpfCnpj: cpf, email: user.email, externalReference: user.id, notificationDisabled: true };
      const known = history.find((p) => p.customer_id)?.customer_id;
      const { id: customerId } = known ? await asaas.updateCustomer(known, customer) : await asaas.createCustomer(customer);
      payment = await asaas.createPayment({
        customer: customerId, billingType: method, value: settings.price_cents / 100, dueDate: brDate(now()),
        description: 'HQverso, pagamento único', externalReference: row.id,
      });
      return await view(await repo.update(row.id, { customer_id: customerId, payment_id: payment.id, pay_url: payment.invoiceUrl }));
    } catch (e) {
      await discard({ ...row, payment_id: payment?.id }).catch((x) => console.error('discard', x));
      if (e.status === 400) throw new PassError(400, `O Asaas recusou os dados: ${e.message}`);
      throw e;
    }
  }

  async function check(user) {
    if (await repo.isPaid(user.id, env)) return { status: 'paid' };
    const open = (await repo.list(user.id, env)).find((p) => p.status === 'pending');
    return { status: open?.payment_id ? (await sync(open)).status : 'none' };
  }

  // Faz o papel de quem paga. Só existe no ambiente de testes.
  async function simulate(user) {
    if (env !== 'test') throw new PassError(403, 'Só existe no modo de teste.');
    const open = (await repo.list(user.id, env)).find((p) => p.status === 'pending');
    if (!open?.payment_id) throw new PassError(404, 'Não há pagamento em aberto.');
    try { await asaas.confirmSandbox(open.payment_id); } catch (e) {
      if (e.status === 400) throw new PassError(400, `O Asaas recusou: ${e.message}`);
      throw e;
    }
    return { status: (await sync(open)).status };
  }

  // Arrependimento (CDC, art. 49). O pedido fica registrado antes de falar com o Asaas: o direito vale mesmo se ele falhar.
  async function refund(user) {
    const settings = await repo.settings();
    const paid = (await repo.list(user.id, env)).filter((p) => p.status === 'paid');
    let p = paid.find((x) => x.refund_requested_at) || paid[0];
    if (!p) throw new PassError(404, 'Não há pagamento para devolver.');
    if (!p.refund_requested_at) {
      if (now() - new Date(p.paid_at) > settings.refund_days * 86400e3) throw new PassError(403, `O prazo de ${settings.refund_days} dias para devolução já passou.`);
      p = await repo.update(p.id, { refund_requested_at: now().toISOString() });
    }
    try {
      // olhar antes faz com que repetir o pedido não devolva duas vezes
      let remote = await asaas.getPayment(p.payment_id);
      if (PAID.has(remote.status)) remote = await asaas.refundPayment(p.payment_id);
      if (!LOST.has(remote.status)) throw new Error('estorno ainda não confirmado');
      await repo.update(p.id, { status: 'refunded', attention: null });
      return { ok: true, pendente: false };
    } catch (e) {
      await repo.update(p.id, { attention: `Devolução pendente: ${String(e.message).slice(0, 200)}` });
      return { ok: true, pendente: true };
    }
  }

  // Aviso do Asaas: só diz qual cobrança olhar. Libera mesmo com o app da pessoa fechado.
  async function notice(paymentId) {
    let p = await repo.byPayment(paymentId);
    if (!p) {
      // o aviso chegou antes de gravarmos o id, ou a cobrança é de outro negócio na mesma conta do Asaas
      const remote = await asaas.getPayment(paymentId).catch(missing);
      const row = UUID.test(remote?.externalReference || '') ? await repo.byId(remote.externalReference) : null;
      if (!row || row.payment_id) return { ok: true, ignorado: true };
      p = await repo.update(row.id, { payment_id: paymentId, pay_url: remote.invoiceUrl || null });
    }
    if (p.environment !== env) return { ok: true, ignorado: true };
    return { ok: true, status: (await sync(p)).status };
  }

  // Antes de apagar a conta: a cobrança em aberto some do Asaas. O registro do que foi pago fica.
  async function closeAccount(user) {
    for (let p of await repo.list(user.id)) {
      if (p.status !== 'pending') continue;
      if (p.environment !== env) { if (p.environment === 'test') continue; throw new Error('Chave do Asaas de outro ambiente'); }
      if (p.payment_id) p = await sync(p);
      if (p.status === 'pending') await discard(p);
    }
  }

  return { create, check, simulate, refund, notice, closeAccount };
}
