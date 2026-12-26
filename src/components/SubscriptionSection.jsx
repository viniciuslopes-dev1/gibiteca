import { useCallback, useEffect, useState } from 'react';
import { getBilling, billingAction, billingView, canRefund, money, day, maskCpf } from '../lib/billing.js';
import { IconClose } from './icons.jsx';

const METHOD = { PIX: 'Pix', CREDIT_CARD: 'cartão de crédito' };
const PAY_STATUS = {
  PENDING: 'Em aberto', OVERDUE: 'Vencida', RECEIVED: 'Paga', CONFIRMED: 'Paga', RECEIVED_IN_CASH: 'Paga',
  REFUNDED: 'Devolvida', REFUND_REQUESTED: 'Devolução em andamento', REFUND_IN_PROGRESS: 'Devolução em andamento',
  AWAITING_RISK_ANALYSIS: 'Em análise', DELETED: 'Cancelada',
};

// Seção "Assinatura" da conta. Some sozinha enquanto a cobrança está desligada, e não existe na cópia pessoal.
const IS_COPY = import.meta.env.VITE_APP === 'copia';
export default function SubscriptionSection() {
  return IS_COPY ? null : <Subscription />;
}

function Subscription() {
  const [b, setB] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [form, setForm] = useState(false);

  const load = useCallback(() => getBilling().then(setB).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const status = b?.visible ? b.subscription?.status : null;
  // ao voltar da página de pagamento, confere na hora se já foi pago
  useEffect(() => {
    // assinatura em dia: confere uma vez, para o caso de um aviso do Asaas ter se perdido
    if (status === 'active') { billingAction('atualizar').then(load).catch(() => {}); return; }
    if (status !== 'pending' && status !== 'past_due') return;
    const check = () => { if (!document.hidden) billingAction('atualizar').then(load).catch(() => {}); };
    check();
    document.addEventListener('visibilitychange', check);
    const t = setInterval(check, 15000);
    return () => { document.removeEventListener('visibilitychange', check); clearInterval(t); };
  }, [status, load]);

  if (!b?.visible) return null;
  const s = b.subscription;
  const view = billingView(b);

  const run = async (action, question, done) => {
    if (!confirm(question)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await billingAction(action);
      setMsg({ ok: true, text: done(r) });
    } catch (e) { setMsg({ ok: false, text: e.message }); }
    await load();
    setBusy(false);
  };
  const cancel = () => run('cancelar',
    view === 'aguardando' ? 'Desistir desta assinatura? Nada foi cobrado.'
      : s.current_period_end && new Date(s.current_period_end) > new Date()
        ? `Cancelar a assinatura? Não haverá novas cobranças, e você continua como assinante até ${day(s.current_period_end)}.`
        : 'Cancelar a assinatura? Não haverá novas cobranças.',
    () => 'Assinatura cancelada. Você não será mais cobrado.');
  const refund = () => run('reembolsar',
    'Cancelar e receber o dinheiro de volta? A assinatura termina agora, e o valor volta inteiro para a forma de pagamento que você usou.',
    (r) => (r.pendente ? 'Pedido registrado. A devolução ainda está sendo processada.'
      : 'Assinatura cancelada. O dinheiro está voltando para você. No cartão, pode levar até 10 dias úteis para aparecer na fatura.'));

  const payLink = s?.pay_url && <a className="btn primary block" href={s.pay_url} target="_blank" rel="noreferrer">{view === 'aguardando' ? 'Ir para o pagamento' : 'Pagar agora'}</a>;
  const subscribeBtn = b.can_subscribe && <button className="btn primary block" onClick={() => { setMsg(null); setForm(true); }}>Assinar por {money(b.price_cents)} por mês</button>;

  return (
    <section className="card-box billing">
      <h3>Assinatura</h3>
      {b.mode === 'test' && b.can_subscribe && <p className="billing-test">Modo de teste: nenhum dinheiro é cobrado.</p>}

      {view === 'liberada' && <p className="muted">Sua conta é liberada. Você usa o HQverso sem pagar.</p>}
      {view === 'nenhuma' && <><p className="muted">Assine para guardar suas HQs no HQverso e ler em qualquer aparelho.</p>{subscribeBtn}</>}
      {view === 'aguardando' && <><p className="muted">Falta pagar {money(s.price_cents)} por {METHOD[s.method]}. Assim que o pagamento cair, esta tela muda sozinha.</p>{payLink}</>}
      {view === 'ativa' && <p className="muted">Ativa: {money(s.price_cents)} por mês, por {METHOD[s.method]}. Renova em {day(s.current_period_end)}.</p>}
      {view === 'atrasada' && <><p className="err">O pagamento deste mês não caiu. Pague até {day(addDays(s.current_period_end, b.grace_days))} para continuar enviando HQs.</p>{payLink}</>}
      {view === 'bloqueada' && <><p className="err">Assinatura em atraso. Você continua lendo o que já está na estante, mas não pode enviar HQs novas até pagar.</p>{payLink}</>}
      {view === 'cancelada' && <><p className="muted">Cancelada. Você continua como assinante até {day(s.current_period_end)}, sem novas cobranças.</p>{subscribeBtn}</>}
      {view === 'encerrada' && <><p className="muted">Sua assinatura terminou. Você continua lendo o que já está na estante; para enviar HQs novas, assine de novo.</p>{subscribeBtn}</>}
      {view === 'reembolso' && <><p className="muted">Seu pedido de reembolso está registrado e em andamento.</p><button className="btn block" disabled={busy} onClick={refund}>Tentar de novo</button></>}
      {view === 'reembolsada' && <><p className="muted">Assinatura cancelada e pagamento devolvido.</p>{subscribeBtn}</>}

      {b.payments.length > 0 && (
        <ul className="billing-list">
          {b.payments.map((p, i) => (
            <li key={i}><span>{day(p.paid_on || p.due_date)}</span><span className="muted">{PAY_STATUS[p.status] || 'Em análise'}</span><strong>{money(p.amount_cents)}</strong></li>
          ))}
        </ul>
      )}

      {canRefund(b) && view !== 'reembolso' && (
        <button className="btn block" disabled={busy} onClick={refund}>Cancelar e receber o dinheiro de volta (até {day(s.refund_until)})</button>
      )}
      {['aguardando', 'ativa', 'atrasada', 'bloqueada'].includes(view) && (
        <button className="btn ghost block" disabled={busy} onClick={cancel}>{busy ? 'Aguarde…' : view === 'aguardando' ? 'Desistir' : 'Cancelar assinatura'}</button>
      )}
      {msg && <p className={msg.ok ? 'ok' : 'err'} role="status">{msg.text}</p>}
      {form && <SubscribeSheet billing={b} onClose={() => { setForm(false); load(); }} />}
    </section>
  );
}

const addDays = (iso, n) => new Date(new Date(iso).getTime() + n * 86400e3).toISOString();

function SubscribeSheet({ billing, onClose }) {
  const [price, setPrice] = useState(billing.price_cents);
  const [metodo, setMetodo] = useState('PIX');
  const [nome, setNome] = useState('');
  const [cpf, setCpf] = useState('');
  const [aceite, setAceite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [url, setUrl] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      setUrl((await billingAction('assinar', { metodo, nome, cpf, aceite, preco_centavos: price })).url);
    } catch (ex) {
      setErr(ex.message);
      if (ex.code === 'preco_mudou') { setAceite(false); getBilling().then((n) => setPrice(n.price_cents)).catch(() => {}); }
    } finally { setBusy(false); }
  }

  return (
    <div className="sheet-backdrop" onClick={() => !busy && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Assinar o HQverso" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <h2>Assinar o HQverso</h2>
          <button className="icon-btn" type="button" onClick={onClose} disabled={busy} aria-label="Fechar"><IconClose /></button>
        </div>
        {url ? (
          <>
            <p>Tudo pronto. Falta pagar na página do Asaas, que processa os pagamentos do HQverso.</p>
            {metodo === 'PIX' && <p className="muted">Se o app do seu banco oferecer o Pix Automático, autorize para não precisar pagar à mão todo mês.</p>}
            {/* link de verdade: o iPhone bloqueia janelas abertas depois de uma espera */}
            <a className="btn primary block" href={url} target="_blank" rel="noreferrer" onClick={onClose}>Ir para o pagamento</a>
          </>
        ) : (
          <form onSubmit={submit} className="billing-form">
            <div className="billing-price"><strong>{money(price)}</strong> por mês</div>
            <div className="seg" role="group" aria-label="Forma de pagamento">
              <button type="button" aria-pressed={metodo === 'PIX'} className={metodo === 'PIX' ? 'on' : ''} onClick={() => setMetodo('PIX')}>Pix</button>
              <button type="button" aria-pressed={metodo === 'CREDIT_CARD'} className={metodo === 'CREDIT_CARD' ? 'on' : ''} onClick={() => setMetodo('CREDIT_CARD')}>Cartão</button>
            </div>
            <label>Nome completo<input className="field" autoComplete="name" value={nome} onChange={(e) => setNome(e.target.value)} required /></label>
            <label>CPF<input className="field" inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" value={cpf} onChange={(e) => setCpf(maskCpf(e.target.value))} required /></label>
            <p className="muted small">Nome, CPF e e-mail vão para o Asaas fazer a cobrança. O HQverso não guarda seu CPF nem vê os dados do cartão.</p>
            <ul className="billing-terms">
              <li>Renova todo mês por {money(price)} até você cancelar.</li>
              <li>Cancele aqui no app quando quiser, sem multa. Você usa até o fim do mês pago.</li>
              <li>Arrependeu-se em até {billing.refund_days} dias do primeiro pagamento? O dinheiro volta inteiro.</li>
              <li>As HQs são suas: a assinatura não inclui nenhuma HQ.</li>
            </ul>
            <label className="billing-check"><input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} required /> Li e aceito as condições acima.</label>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn primary block" disabled={busy || !aceite}>{busy ? 'Preparando…' : 'Continuar para o pagamento'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
