import { useEffect, useState } from 'react';
import { EMPRESA } from '../../legal/empresa.js';
import { criarPedido, meusPedidos } from '../../lib/legal.js';
import { IconBack } from '../icons.jsx';
import { Texto, dataBr, voltar } from './LegalPage.jsx';
import './legal.css';

const TIPOS = {
  acesso: 'Saber quais dados vocês têm',
  correcao: 'Corrigir um dado',
  copia: 'Receber uma cópia dos dados',
  exclusao: 'Apagar dados',
  oposicao: 'Parar um uso dos meus dados',
  compartilhamento: 'Saber com quem compartilham',
  outro: 'Outro assunto',
};

export default function SeusDados({ session }) {
  const [tipo, setTipo] = useState('acesso');
  const [mensagem, setMensagem] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [lista, setLista] = useState([]);
  const userId = session?.user.id;
  const carregar = () => meusPedidos().then(setLista).catch(() => {});
  useEffect(() => { if (userId) carregar(); }, [userId]);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await criarPedido(tipo, mensagem);
      setMsg({ ok: true, text: `Pedido recebido. Protocolo ${r.protocolo}. Respondemos até ${dataBr(r.prazo)} em ${session.user.email}.` });
      setMensagem('');
      carregar();
    } catch (err) {
      setMsg({ ok: false, text: /5 pedidos/.test(err.message) ? err.message : 'Não deu para enviar. Confira a internet e tente de novo.' });
    } finally { setBusy(false); }
  }

  return (
    <div className="library settings-page">
      <header className="topbar">
        <button className="icon-btn" onClick={voltar} aria-label="Voltar"><IconBack /></button>
        <h1 className="topbar-title">Seus dados</h1>
      </header>
      <main className="settings-body legal">
        <p>Peça para ver, corrigir, receber ou apagar seus dados pessoais. É gratuito e a resposta chega em até 15 dias. Veja seus direitos na <a href="#/privacidade">Política de Privacidade</a>.</p>
        {session ? (
          <form className="card-box" onSubmit={submit}>
            <label htmlFor="pedido-tipo">O que você precisa?</label>
            <select id="pedido-tipo" className="field" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <label htmlFor="pedido-msg">Detalhes (opcional)</label>
            <textarea id="pedido-msg" className="field" rows={5} maxLength={2000} value={mensagem} onChange={(e) => setMensagem(e.target.value)} aria-describedby="pedido-aviso" />
            <p id="pedido-aviso" className="muted small">Não escreva senhas nem dados de cartão.</p>
            <button className="btn primary block" disabled={busy}>{busy ? 'Enviando…' : 'Enviar pedido'}</button>
            <div role="status">{msg && <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}</div>
          </form>
        ) : (
          <p className="card-box"><a href="#/">Entre na sua conta</a> para enviar o pedido por aqui, ou escreva para <Texto>{'{{email}}'}</Texto>. Quem está na lista de espera também pode sair dela por esse e-mail.</p>
        )}
        {session && EMPRESA.email && <p className="muted small">Se preferir, escreva para {EMPRESA.email}.</p>}
        {lista.length > 0 && (
          <section className="card-box">
            <h2>Pedidos enviados</h2>
            <ul className="pedidos">
              {lista.map((p) => (
                <li key={p.protocolo}>
                  <strong>{TIPOS[p.tipo]}</strong>
                  <span className="muted small">Protocolo {p.protocolo} · {p.respondido_em ? `respondido em ${dataBr(p.respondido_em)}` : `resposta até ${dataBr(p.prazo)}`}</span>
                  {p.resposta && <p>{p.resposta}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
