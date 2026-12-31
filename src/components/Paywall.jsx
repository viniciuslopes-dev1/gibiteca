import { useEffect, useRef, useState } from 'react';
import { checkPayment, closePaywall, openPaywall, payAfterLogin, simulatePayment, startPayment, usePass } from '../lib/pass.js';
import { maskCpf, money } from '../lib/passRules.js';
import { coverUrls, localComics } from '../lib/library.js';
import { go } from '../App.jsx';
import Cover from './Cover.jsx';
import Sheet from './Sheet.jsx';
import ResumoContratacao from './legal/ResumoContratacao.jsx';
import { IconBack, IconClose } from './icons.jsx';
import './paywall.css';

const FIRST = 5_000;   // depois de abrir a estante
const AGAIN = 60_000;  // depois de fechar a tela
const CHECK = 8_000;   // confere o pagamento com a tela aberta
const SAMPLE = { nome: 'Pessoa de Teste', cpf: '249.715.637-92' }; // CPF fictício, só passa na conta dos dígitos

// Mora ao lado da estante. "nag": volta de tempos em tempos enquanto a pessoa navega.
export default function Paywall({ nag }) {
  const { locked, open } = usePass();
  const closedAt = useRef(0);
  useEffect(() => {
    if (!locked || open || !nag) return;
    let timer;
    const show = () => {
      // não atropela outra folha, quem está digitando, nem o app em segundo plano
      const busy = document.visibilityState !== 'visible' || document.querySelector('.sheet-backdrop') || document.activeElement?.matches('input, textarea, select');
      if (busy) timer = setTimeout(show, 5000); else openPaywall();
    };
    timer = setTimeout(show, closedAt.current ? AGAIN : FIRST);
    return () => clearTimeout(timer);
  }, [locked, open, nag]);
  if (!open) return null;
  return <Pay onClose={() => { closedAt.current = Date.now(); closePaywall(); }} />;
}

// A HQ que a pessoa tentou abrir ocupa a tela como capa de banca; sem ela, três da estante em quadros.
function useArt(want) {
  const [art, setArt] = useState({ comic: null, covers: null, catalog: false });
  useEffect(() => {
    let on = true;
    (async () => {
      const all = (await localComics()) || [];
      const comic = all.find((c) => c.id === want) || null;
      const withCover = all.filter((c) => c.cover_path);
      const picks = comic ? [comic] : [0, 1, 2].map((i) => withCover[Math.floor((i * withCover.length) / 3)]).filter((c, i, l) => c && l.indexOf(c) === i);
      const catalog = all.some((c) => c.in_catalog !== false); // a vitrine do visitante só traz o catálogo
      if (on) setArt((a) => ({ ...a, comic, catalog }));
      const urls = await coverUrls(picks);
      if (on) setArt({ comic, catalog, covers: picks.map((c) => urls[c.id]).filter(Boolean) });
    })().catch(() => {});
    return () => { on = false; };
  }, [want]);
  return art;
}

function Pay({ onClose }) {
  const { uid, mode, price, refundDays, pending, want, method: chosen } = usePass();
  const { comic, covers, catalog } = useArt(want);
  const [method, setMethod] = useState(chosen); // nulo = porta de entrada; escolhida = formulário
  const [form, setForm] = useState({ nome: '', cpf: '' });
  const [aceite, setAceite] = useState(false);
  const [bill, setBill] = useState(null); // cobrança em aberto
  const [paid, setPaid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const step = paid ? 'pago' : bill ? 'cobranca' : method ? 'dados' : 'porta';
  const top = useRef(null);
  useEffect(() => { const el = top.current?.closest('.sheet'); if (el) el.scrollTop = 0; }, [step]);

  const take = (r) => {
    if (r.status === 'paid') setPaid(true);
    else if (r.status !== 'pending') { setBill(null); setErr('Esta cobrança não vale mais. Gere outra.'); }
    else if (r.method) setBill(r);
  };
  const run = async (fn) => {
    setBusy(true); setErr(null);
    try { take(await fn()); } catch (e) {
      if (e.code === 'ja_liberada') checkPayment().then(take).catch(() => {}); else setErr(e.message);
    } finally { setBusy(false); }
  };

  // confere sozinho enquanto espera, e na hora em que a pessoa volta do banco ou da página do cartão
  const waiting = !!bill && !paid;
  useEffect(() => {
    if (!waiting) return;
    let on = true;
    const look = () => { if (document.visibilityState === 'visible') checkPayment().then((r) => on && take(r)).catch(() => {}); };
    const timer = setInterval(look, CHECK);
    document.addEventListener('visibilitychange', look);
    return () => { on = false; clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, [waiting]);

  const enter = (to, m) => { payAfterLogin(m); go(to); };
  const pick = (m) => {
    setErr(null);
    if (!uid) return enter('/criar-conta', m);
    if (pending === m) return run(() => startPayment({ metodo: m, continuar: true })).then(() => setMethod(m)); // já tinha gerado
    setMethod(m);
  };
  const back = () => { setErr(null); setBill(null); setMethod(null); };
  const value = price ? money(price) : '…';

  return (
    <Sheet onClose={onClose} label="Liberar o HQverso" className={'pay pay-' + step}>
      {(close) => (
        <>
          <div className="pay-art" ref={top} aria-hidden="true">
            {covers?.length > 0 && <div className={'pay-panels n' + covers.length}>{covers.map((s) => <span key={s}><Cover src={s} /></span>)}</div>}
            {covers?.length === 0 && <img className="pay-logo" src="logo.svg" alt="" />}
            {step === 'porta' && <span className="pay-tag"><small>{value.slice(0, 2)}</small>{value.slice(3)}</span>}
          </div>
          <button className="icon-btn pay-x" onClick={close} aria-label="Fechar"><IconClose /></button>
          {(step === 'dados' || step === 'cobranca') && <button className="icon-btn pay-back" onClick={back} aria-label="Voltar"><IconBack /></button>}

          <div className="pay-body">
            {step === 'porta' && (
              <>
                <h2>{comic ? <>Para ler {comic.title}, libere o HQverso</> : 'Libere o HQverso'}</h2>
                <p>{catalog ? `Você paga ${value} uma vez, lê o catálogo e ainda pode enviar as suas HQs.` : `Você paga ${value} uma vez, envia as suas HQs em CBZ, CBR ou PDF e lê em qualquer aparelho.`} Não tem mensalidade.</p>
                {mode === 'test' && <p className="pay-note">Modo de teste: nenhum dinheiro é cobrado.</p>}
                <button className="pay-go" disabled={busy || !price} onClick={() => pick('PIX')}>{busy ? 'Aguarde…' : pending === 'PIX' ? 'Voltar ao meu Pix' : 'Pagar com Pix'}</button>
                <button className="pay-alt" disabled={busy || !price} onClick={() => pick('CREDIT_CARD')}>Pagar com cartão</button>
                {!uid && <button className="pay-link" onClick={() => enter('/entrar', null)}>Já tenho conta</button>}
                <p className="pay-foot">Se não gostar, peça o dinheiro de volta em até {refundDays} dias.</p>
              </>
            )}

            {step === 'dados' && (
              <form onSubmit={(e) => { e.preventDefault(); run(() => startPayment({ metodo: method, ...form, aceite, preco_centavos: price })); }}>
                <h2>{value} {method === 'PIX' ? 'no Pix' : 'no cartão'}</h2>
                <p>O Asaas, que processa o pagamento, pede seu nome e CPF.</p>
                <label>Nome completo<input autoComplete="name" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} required /></label>
                <label>CPF<input inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" value={form.cpf} onChange={(e) => setForm({ ...form, cpf: maskCpf(e.target.value) })} required /></label>
                {mode === 'test' && <button type="button" className="pay-link" onClick={() => setForm(SAMPLE)}>Preencher com dados de teste</button>}
                <ResumoContratacao preco={value} arrependimento={refundDays} />
                <label className="pay-check"><input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} required /><span>Li o resumo e aceito os Termos de Uso</span></label>
                <button className="pay-go" disabled={busy || !price}>{busy ? 'Aguarde…' : method === 'PIX' ? 'Gerar o Pix' : 'Ir para o cartão'}</button>
              </form>
            )}

            {step === 'cobranca' && <Bill bill={bill} value={value} busy={busy} onRetry={() => run(() => startPayment({ metodo: 'PIX', continuar: true }))} onCheck={() => run(checkPayment)} onSimulate={() => run(simulatePayment)} />}

            {step === 'pago' && (
              <div role="status">
                <h2>Pago. Boa leitura!</h2>
                <p>O HQverso está liberado nesta conta, em qualquer aparelho em que você entrar.</p>
                <button className="pay-go" onClick={() => { if (!comic) return close(); onClose(); go('/read/' + comic.id); }}>{comic ? 'Ler agora' : 'Ir para a estante'}</button>
              </div>
            )}
            <div role="alert">{err && <p className="pay-err">{err}</p>}</div>
          </div>
        </>
      )}
    </Sheet>
  );
}

function Bill({ bill, value, busy, onRetry, onCheck, onSimulate }) {
  const [copied, setCopied] = useState(false);
  const code = useRef(null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(bill.pix.payload); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { code.current?.select(); }
  };
  // o Pix fica sempre aqui dentro: sem QR Code, a pessoa tenta de novo em vez de ir para a página do Asaas
  if (bill.method === 'PIX' && !bill.pix) {
    return (
      <>
        <h2>O QR Code não apareceu</h2>
        <p>{bill.test ? 'A conta de teste do Asaas precisa de uma chave Pix. Cadastre uma lá e toque em Tentar de novo.' : 'O pagamento já foi criado, só falta o código. Tente de novo em instantes ou volte e pague com cartão.'}</p>
        <button className="pay-go" disabled={busy} onClick={onRetry}>{busy ? 'Aguarde…' : 'Tentar de novo'}</button>
      </>
    );
  }
  const pix = bill.method === 'PIX' && bill.pix;
  return (
    <>
      <h2>{pix ? `Pague ${value} no app do seu banco` : 'Falta o cartão'}</h2>
      {pix ? (
        <>
          <p>{bill.test ? 'Este Pix é de teste e o seu banco não paga. Toque em Simular pagamento.' : 'Copie o código e cole em Pix copia e cola. De outro aparelho, aponte a câmera para o QR Code.'}</p>
          <button className="pay-go" onClick={copy}>{copied ? 'Código copiado' : 'Copiar código Pix'}</button>
          {pix.image && <img className="pay-qr" src={'data:image/png;base64,' + pix.image} alt="QR Code do Pix" />}
          <input ref={code} className="pay-code" readOnly value={pix.payload} aria-label="Código Pix copia e cola" onFocus={(e) => e.target.select()} />
        </>
      ) : (
        <>
          <p>Você digita o cartão na página do Asaas. O HQverso não vê nem guarda o número.</p>
          <a className="pay-go" href={bill.url} target="_blank" rel="noreferrer">Abrir a página do cartão</a>
        </>
      )}
      <p className="pay-wait" role="status">Esperando o pagamento. Pode deixar esta tela aberta: ela libera sozinha.</p>
      {bill.test && <button className="pay-alt" disabled={busy} onClick={onSimulate}>Simular pagamento</button>}
      <button className="pay-link" disabled={busy} onClick={onCheck}>Já paguei, conferir agora</button>
    </>
  );
}
