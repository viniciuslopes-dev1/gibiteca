import { useEffect, useState } from 'react';
import { loadPass, openPaywall, refundPurchase, usePass } from '../lib/pass.js';
import { money } from '../lib/passRules.js';

const day = (d) => new Date(d).toLocaleDateString('pt-BR');

// Minha conta: situação do pagamento único e devolução em 7 dias
export default function PurchaseSection({ uid }) {
  const { mode, locked, price, purchase: p, refundDays } = usePass();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => { loadPass(uid); }, [uid]);
  if (mode === 'off') return null;

  const refund = async () => {
    if (!confirm('Devolver o valor pago? O acesso ao catálogo e o envio de HQs param na hora. As HQs que você enviou continuam na sua estante.')) return;
    setBusy(true); setMsg(null);
    try {
      const r = await refundPurchase();
      setMsg({ ok: true, text: r.pendente ? 'Pedido registrado. A devolução ainda não foi confirmada e estamos cuidando dela.' : 'Devolução feita. O prazo para o valor aparecer depende do banco ou do cartão.' });
    } catch (e) { setMsg({ ok: false, text: e.message }); } finally { setBusy(false); }
  };
  const asked = p?.status === 'paid' && p.refund_requested_at;
  const canRefund = p?.status === 'paid' && (asked || Date.now() < Date.parse(p.refund_until));
  return (
    <section className="card-box">
      <h3>Pagamento</h3>
      {mode === 'test' && <p className="test-note">Modo de teste: nenhum dinheiro é cobrado.</p>}
      {asked ? <p>Devolução de {money(p.price_cents)} em andamento.</p>
        : p?.status === 'paid' ? <p>{money(p.price_cents)} no {p.method === 'PIX' ? 'Pix' : 'cartão'}, pago em {day(p.paid_at)}. Pagamento único, sem renovação.</p>
          : p?.status === 'refunded' ? <p>Pagamento de {money(p.price_cents)} devolvido.</p>
            : !locked && <p>Sua conta está liberada.</p>}
      {locked && !asked && (
        <>
          <p className="muted">{price ? `${money(price)} uma vez só, sem mensalidade.` : 'Pagamento único, sem mensalidade.'}</p>
          <button className="btn primary block" onClick={() => openPaywall()}>Liberar o app</button>
        </>
      )}
      {canRefund && (
        <>
          <p className="muted small">{asked ? 'Se demorar, peça de novo: o valor não é devolvido duas vezes.' : `Você tem ${refundDays} dias para desistir, até ${day(p.refund_until)}.`}</p>
          <button className="btn block" disabled={busy} onClick={refund}>{busy ? 'Aguarde…' : asked ? 'Tentar a devolução de novo' : 'Desistir e receber de volta'}</button>
        </>
      )}
      <div role="status">{msg && <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}</div>
    </section>
  );
}
