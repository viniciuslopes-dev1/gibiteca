// Regras da mensalidade. Não conhece Deno nem Supabase: recebe `asaas` (asaas.js) e `repo` (repo.js),
// e por isso roda igual nos testes. Um aviso do Asaas nunca é aceito pelo conteúdo: ele só diz qual
// cobrança olhar, e a situação dela é buscada de novo na API. Assim a ordem dos avisos não importa.

export class BillingError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}

const PAID = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH', 'DUNNING_RECEIVED']);
const LOST = new Set(['REFUNDED', 'CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE', 'AWAITING_CHARGEBACK_REVERSAL']);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const OPEN = new Set(['pending', 'active', 'past_due']);
export const isPaid = (p) => PAID.has(p.status);
const refunding = (s) => !!s.refund_requested_at && s.status !== 'refunded';
export const isOpen = (s) => OPEN.has(s.status);

// ---------- datas (o Asaas usa o dia de Brasília, sem hora) ----------
export const brDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);
export function addMonth(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // último dia do mês seguinte
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}
const endOfDay = (ymd) => new Date(`${ymd}T23:59:59-03:00`);

export function validCpf(value) {
  const c = String(value || '').replace(/\D/g, '');
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return null;
  for (const n of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Number(c[i]) * (n + 1 - i);
    if (((sum * 10) % 11) % 10 !== Number(c[n])) return null;
  }
  return c;
}

// ---------- situação da assinatura a partir das cobranças ----------
export function deriveState(sub, payments) {
  const paid = payments.filter(isPaid);
  const overdue = payments.filter((p) => p.status === 'OVERDUE');
  // só o primeiro mês conta a partir do pagamento; nos seguintes, pagar atrasado não empurra o vencimento
  const first = [...paid].sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  const end = paid.map((p) => addMonth(p === first && p.paid_on > p.due_date ? p.paid_on : p.due_date)).sort().at(-1);
  const firstPaidAt = sub.first_paid_at || paid.map((p) => p.paid_at).filter(Boolean).sort()[0] || null;

  let status;
  // reembolso só termina com a recorrência encerrada; até lá segue em aberto, para poder repetir
  if (sub.refund_requested_at) status = !sub.canceled_at ? 'past_due' : paid.length ? 'canceled' : 'refunded';
  else if (sub.canceled_at) status = firstPaidAt ? 'canceled' : 'expired';
  else if (overdue.length) status = firstPaidAt ? 'past_due' : 'pending';
  else if (paid.length) status = 'active';
  else status = firstPaidAt ? 'past_due' : 'pending'; // pagou e depois foi estornado ou contestado

  const due = payments.filter((p) => p.status === 'OVERDUE' || p.status === 'PENDING')
    .sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  return {
    status,
    first_paid_at: firstPaidAt,
    current_period_end: end ? endOfDay(end).toISOString() : null,
    pay_url: OPEN.has(status) ? due?.invoice_url || null : null,
  };
}

export function createBilling({ asaas, repo, now = () => new Date() }) {
  const env = asaas.environment;

  const toRow = (p, subId, before) => {
    const status = p.deleted ? 'DELETED' : p.status;
    return {
      provider_payment_id: p.id,
      subscription_id: subId,
      amount_cents: Math.round(p.value * 100),
      status,
      due_date: p.dueDate,
      paid_on: p.clientPaymentDate || p.confirmedDate || p.paymentDate || null,
      paid_at: before?.paid_at || (PAID.has(status) ? now().toISOString() : null),
      invoice_url: p.invoiceUrl || null,
      updated_at: now().toISOString(),
    };
  };

  // Toda mudança relê a linha e só grava se ninguém mexeu nela no meio: um aviso do Asaas que
  // começou antes de um cancelamento não desfaz o cancelamento.
  async function mutate(id, patchOf = () => ({})) {
    for (let i = 0; i < 6; i++) {
      const row = await repo.byId(id);
      const patch = patchOf(row);
      const saved = await repo.updateIfUnchanged(row, { ...patch, ...deriveState({ ...row, ...patch }, await repo.payments(id)) });
      if (saved) return saved;
    }
    throw new Error('Assinatura ocupada, tente de novo');
  }

  async function recompute(sub) {
    sub = await mutate(sub.id, () => ({ synced_at: now().toISOString() }));
    const payments = await repo.payments(sub.id);
    // estorno negado ou ainda não feito: alguém precisa olhar
    if (sub.refund_requested_at) {
      sub = await mutate(sub.id, (s) => ({ attention: s.status === 'refunded' ? null : s.attention || 'Reembolso pendente' }));
      if (!sub.canceled_at) return close(sub); // o encerramento falhou no pedido: tenta de novo a cada aviso
    }
    // devolvido pelo painel do Asaas ou contestado no banco: não cobra o mês seguinte
    const lost = payments.find((p) => LOST.has(p.status));
    if (isOpen(sub) && lost) {
      await mutate(sub.id, () => ({ attention: `Cobrança ${lost.provider_payment_id} devolvida ou contestada fora do app: assinatura encerrada` }));
      return close(sub);
    }
    // Ninguém fica acumulando cobrança: quem nunca pagou e venceu, ou deve dois meses, sai da recorrência.
    const overdue = payments.filter((p) => p.status === 'OVERDUE').length;
    if (isOpen(sub) && overdue && (!sub.first_paid_at || overdue > 1)) return close(sub);
    return sub;
  }

  async function savePayments(sub, remote) {
    const before = new Map((await repo.payments(sub.id)).map((p) => [p.provider_payment_id, p]));
    await repo.upsertPayments(remote.map((p) => toRow(p, sub.id, before.get(p.id)))
      // resposta antiga que chegou depois: cobrança paga não volta a ficar em aberto
      .filter((r) => !(r.status === 'PENDING' && PAID.has(before.get(r.provider_payment_id)?.status))));
  }

  async function sync(sub) {
    if (!sub.provider_subscription_id) return sub;
    let remote;
    try { remote = await asaas.listPayments(sub.provider_subscription_id); } catch (e) {
      if (e.status !== 404) throw e;
      remote = [];
    }
    if (remote.length) await savePayments(sub, remote);
    return recompute(sub);
  }

  // Encerra a recorrência no Asaas e só depois marca aqui. Pode ser repetida.
  async function close(sub) {
    let attention;
    if (sub.provider_subscription_id) {
      await asaas.deleteSubscription(sub.provider_subscription_id);
      if (sub.method === 'PIX') {
        try {
          for (const a of await asaas.listPixAuthorizations(sub.provider_subscription_id)) {
            if (a.status === 'CREATED' || a.status === 'ACTIVE') await asaas.cancelPixAuthorization(a.id);
          }
        } catch (e) {
          // sem assinatura não nasce cobrança nova; a autorização que sobrou no banco é só limpeza
          attention = `Cancelar a autorização do Pix Automático no Asaas: ${e.message}`;
        }
      }
    }
    return mutate(sub.id, (s) => ({ canceled_at: s.canceled_at || now().toISOString(), ...(attention ? { attention } : {}) }));
  }

  // Tentativa que morreu no meio: procura no Asaas pelo nosso código, apaga e libera a pessoa para tentar de novo.
  async function discard(sub) {
    if (!sub.provider_subscription_id) {
      for (const r of await asaas.findSubscriptions(sub.id)) await asaas.deleteSubscription(r.id);
    }
    return close(sub);
  }

  // cartão em análise ainda pode ser aprovado: desistir agora deixaria um pagamento solto
  async function refuseIfAnalyzing(sub) {
    if ((await repo.payments(sub.id)).some((p) => p.status === 'AWAITING_RISK_ANALYSIS')) {
      throw new BillingError(409, 'Seu pagamento está em análise. Espere o resultado e tente de novo.');
    }
  }

  async function subscribe(user, input) {
    if (!user.email_confirmed_at) throw new BillingError(403, 'Confirme seu e-mail antes de assinar.');
    const settings = await repo.settings();
    if (settings.mode === 'off') throw new BillingError(403, 'As assinaturas ainda não abriram.');
    if (settings.mode !== env) throw new BillingError(503, 'O pagamento está em manutenção. Tente mais tarde.');
    const exempt = await repo.isExempt(user.id);
    if (settings.mode === 'test' && !exempt) throw new BillingError(403, 'As assinaturas ainda não abriram.');
    if (settings.mode === 'on' && exempt) throw new BillingError(409, 'Sua conta já é liberada, não precisa assinar.');

    const method = input.metodo;
    if (method !== 'PIX' && method !== 'CREDIT_CARD') throw new BillingError(400, 'Escolha Pix ou cartão.');
    const name = String(input.nome || '').trim().replace(/\s+/g, ' ');
    if (name.length < 5 || name.length > 100 || !name.includes(' ')) throw new BillingError(400, 'Escreva seu nome completo.');
    const cpf = validCpf(input.cpf);
    if (!cpf) throw new BillingError(400, 'Confira o CPF.');
    if (input.aceite !== true) throw new BillingError(400, 'É preciso aceitar os termos da assinatura.');
    if (input.preco_centavos !== settings.price_cents) {
      throw new BillingError(409, 'O preço mudou. Confira o valor novo antes de assinar.', 'preco_mudou');
    }

    const history = await repo.subscriptions(user.id, env);
    if (history.filter((s) => now() - new Date(s.created_at) < 3600e3).length >= 6) {
      throw new BillingError(429, 'Muitas tentativas. Espere uma hora e tente de novo.');
    }
    if (history.some(refunding)) throw new BillingError(409, 'Seu reembolso ainda está em andamento. Espere ele terminar para assinar de novo.');
    let open = history.find(isOpen);
    if (open?.provider_subscription_id) open = await sync(open);
    if (open && isOpen(open)) {
      if (open.status !== 'pending') throw new BillingError(409, 'Você já tem uma assinatura.');
      if (!open.provider_subscription_id && now() - new Date(open.created_at) < 120e3) {
        throw new BillingError(409, 'Sua assinatura já está sendo criada. Espere um instante.');
      }
      await refuseIfAnalyzing(open);
      if (open.pay_url && open.method === method && open.price_cents === settings.price_cents) return { url: open.pay_url };
      await discard(open);
    }

    const sub = await repo.insertSubscription({
      user_id: user.id, environment: env, method, price_cents: settings.price_cents, accepted_at: now().toISOString(),
    });
    if (!sub) throw new BillingError(409, 'Sua assinatura já está sendo criada. Espere um instante.');

    try {
      // notificationDisabled: o Asaas cobra por e-mail e SMS enviados; os avisos ficam no app
      const customer = { name, cpfCnpj: cpf, email: user.email, externalReference: user.id, notificationDisabled: true };
      const known = history.find((s) => s.provider_customer_id)?.provider_customer_id;
      const { id: customerId } = known ? await asaas.updateCustomer(known, customer) : await asaas.createCustomer(customer);
      await repo.updateSubscription(sub.id, { provider_customer_id: customerId });

      // quem cancelou e volta antes do fim do mês pago só paga quando ele acabar
      const today = brDate(now());
      const paidUntil = history
        .filter((s) => s.status === 'canceled' && !s.refund_requested_at && s.current_period_end)
        .map((s) => brDate(new Date(s.current_period_end))).sort().at(-1);
      const remote = await asaas.createSubscription({
        customer: customerId,
        billingType: method, // com PIX, o Asaas oferece o Pix Automático no primeiro QR Code se a conta puder usar
        value: settings.price_cents / 100,
        cycle: 'MONTHLY',
        nextDueDate: paidUntil > today ? paidUntil : today,
        description: 'HQverso, assinatura mensal',
        externalReference: sub.id,
      });
      const saved = await repo.updateSubscription(sub.id, { provider_subscription_id: remote.id });
      const { pay_url: url } = await sync(saved);
      if (!url) throw new Error('O Asaas não devolveu a página de pagamento');
      return { url };
    } catch (e) {
      const current = (await repo.subscriptions(user.id, env)).find((s) => s.id === sub.id) || sub;
      // se a limpeza também falhar, a próxima tentativa recomeça por discard()
      await discard(current).catch(() => {});
      if (e.status === 400) throw new BillingError(400, `O Asaas recusou os dados: ${e.message}`);
      throw e;
    }
  }

  async function cancel(user) {
    const all = await repo.subscriptions(user.id);
    let open = all.find((s) => s.environment === env && isOpen(s));
    if (!open && all.some(isOpen)) throw new BillingError(503, 'Não foi possível cancelar agora. Tente mais tarde.');
    if (!open) throw new BillingError(404, 'Você não tem assinatura ativa.');
    if (open.status === 'pending') {
      open = await sync(open);
      if (open.first_paid_at) {
        throw new BillingError(409, 'Seu pagamento acabou de cair. Se quiser, você ainda pode cancelar e receber o dinheiro de volta.');
      }
    }
    await refuseIfAnalyzing(open);
    if (isOpen(open)) await discard(open);
    return { ok: true };
  }

  async function refund(user) {
    const settings = await repo.settings();
    let list = await repo.subscriptions(user.id, env);
    const paying = list.find((s) => s.status === 'pending');
    if (paying) { await sync(paying); list = await repo.subscriptions(user.id, env); }
    let sub = list.find(refunding)
      || list.find((s) => s.first_paid_at && !s.refund_requested_at);
    if (!sub) throw new BillingError(404, 'Não há pagamento para devolver.');
    if (!sub.refund_requested_at) {
      if (now() - new Date(sub.first_paid_at) > settings.refund_days * 86400e3) {
        throw new BillingError(403, `O prazo de ${settings.refund_days} dias para reembolso já passou. Você ainda pode cancelar.`);
      }
      // o pedido fica registrado antes de qualquer chamada: o direito vale mesmo se o Asaas falhar agora
      sub = await mutate(sub.id, () => ({ refund_requested_at: now().toISOString() }));
    }
    let failure = null;
    // antes de encerrar, busca as cobranças: uma que acabou de ser paga também volta
    try { await savePayments(sub, await asaas.listPayments(sub.provider_subscription_id)); } catch (e) { if (e.status !== 404) failure = e; }
    try { sub = await close(sub); } catch (e) { failure = e; }
    for (const p of await repo.payments(sub.id)) {
      try {
        // olhar a situação antes faz com que repetir o pedido não devolva duas vezes
        const remote = await asaas.getPayment(p.provider_payment_id).catch((e) => { if (e.status === 404) return null; throw e; });
        if (!remote) { if (!isPaid(p)) await repo.upsertPayments([{ ...p, status: 'DELETED' }]); continue; }
        let after = remote;
        if (PAID.has(remote.status) && !remote.deleted) after = await asaas.refundPayment(remote.id);
        await savePayments(sub, [after]);
        if (PAID.has(after.status)) failure = failure || new Error('estorno ainda não confirmado');
      } catch (e) { failure = failure || e; }
    }
    await mutate(sub.id, () => ({ attention: failure ? `Reembolso pendente: ${failure.message}` : null }));
    return { ok: true, pendente: !!failure };
  }

  async function refresh(user) {
    const sub = (await repo.subscriptions(user.id, env)).find((s) => isOpen(s) || s.status === 'canceled');
    if (sub && !(sub.synced_at && now() - new Date(sub.synced_at) < 5000)) await sync(sub);
    return { ok: true };
  }

  async function closeAccount(user) {
    for (const s of await repo.subscriptions(user.id)) {
      if (!isOpen(s) && !(s.refund_requested_at && !s.canceled_at)) continue;
      if (s.environment !== env) {
        if (s.environment === 'test') continue; // sobra de teste: não há dinheiro de verdade
        throw new BillingError(503, 'Não foi possível cancelar a assinatura agora. Tente mais tarde.');
      }
      await discard(s);
    }
    return { ok: true };
  }

  async function findSub(providerId) {
    const sub = await repo.byProviderId(providerId);
    if (sub) return sub;
    // o aviso chegou antes de gravarmos o id: o código que mandamos ao Asaas aponta a linha certa
    const remote = await asaas.getSubscription(providerId).catch((e) => { if (e.status === 404) return null; throw e; });
    // a conta do Asaas pode ter assinaturas de outros negócios: só o nosso código interessa
    const row = UUID.test(remote?.externalReference || '') ? await repo.byId(remote.externalReference) : null;
    if (!row || row.provider_subscription_id || row.canceled_at) return null;
    return repo.updateSubscription(row.id, { provider_subscription_id: providerId });
  }

  async function handleEvent(event) {
    if (typeof event?.id !== 'string' || typeof event?.event !== 'string') throw new BillingError(400, 'Aviso inválido');
    const objectId = event.payment?.id || event.subscription?.id || null;
    if (await repo.eventDone(event.id, event.event, objectId)) return { repetido: true };
    try {
      if (event.payment?.id && event.payment.subscription) {
        const sub = await findSub(event.payment.subscription);
        if (sub) {
          const p = await asaas.getPayment(event.payment.id).catch((e) => { if (e.status === 404) return null; throw e; });
          if (p && p.subscription === sub.provider_subscription_id) {
            const late = isPaid(p) && !p.deleted && !!sub.canceled_at
              && !(await repo.payments(sub.id)).some((x) => x.provider_payment_id === p.id && isPaid(x));
            // o alerta vem primeiro: se algo falhar depois, a repetição do aviso não o perde
            if (late) await mutate(sub.id, () => ({ attention: `Pagamento ${p.id} entrou depois do cancelamento: avaliar devolução` }));
            await savePayments(sub, [p]);
            await recompute(sub);
          }
        }
      } else if (event.subscription?.id && /^SUBSCRIPTION_(DELETED|INACTIVATED)$/.test(event.event)) {
        // assinatura encerrada direto no painel do Asaas
        const sub = await repo.byProviderId(event.subscription.id);
        if (sub && isOpen(sub)) {
          const r = await asaas.getSubscription(event.subscription.id).catch((e) => { if (e.status === 404) return { deleted: true }; throw e; });
          if (r.deleted || r.status !== 'ACTIVE') await close(sub);
        }
      }
      await repo.finishEvent(event.id, null);
      return { ok: true };
    } catch (e) {
      await repo.finishEvent(event.id, String(e.message || e).slice(0, 300));
      throw e;
    }
  }

  return { subscribe, cancel, refund, refresh, closeAccount, handleEvent };
}
