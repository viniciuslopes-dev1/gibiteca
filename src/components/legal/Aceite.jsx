import { useEffect, useState } from 'react';
import { sb } from '../../lib/supabase.js';
import { EM_VIGOR } from '../../legal/empresa.js';
import { aceitarTermos, situacaoDoAceite } from '../../lib/legal.js';
import './legal.css';

const Link = ({ to, children }) => <a href={`#${to}`} target="_blank" rel="noopener">{children}</a>;

// Caixas do cadastro. Nunca vêm marcadas; `required` impede enviar sem marcar.
export function AceiteCadastro() {
  return (
    <div className="aceite">
      <label><input type="checkbox" name="aceite-termos" required /><span>Li e aceito os <Link to="/termos">Termos de Uso</Link> e li a <Link to="/privacidade">Política de Privacidade</Link>.</span></label>
      <label><input type="checkbox" name="aceite-idade" required /><span>Tenho 18 anos ou mais.</span></label>
    </div>
  );
}

// Segura o app até a pessoa aceitar a versão em vigor (conta antiga ou texto novo).
// Sem internet não bloqueia. Quem já aceitou uma versão anterior pode adiar: não perde o acesso aos arquivos.
export function PortaoDoAceite({ userId, children }) {
  const [ok, setOk] = useState(EM_VIGOR ? undefined : true);
  const [antiga, setAntiga] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!EM_VIGOR) return;
    let live = true;
    situacaoDoAceite(userId).catch(() => null).then((r) => {
      if (!live) return;
      setAntiga(r === 'antiga');
      setOk(r === 'atual' || r === null);
    });
    return () => { live = false; };
  }, [userId]);

  if (ok === undefined) return <div className="splash"><div className="spinner" /></div>;
  if (ok) return children;

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await aceitarTermos(userId); setOk(true); }
    catch { setErr('Não deu para salvar o aceite. Confira a internet e tente de novo.'); }
    finally { setBusy(false); }
  }
  return (
    <div className="auth">
      <div className="auth-card">
        <h1><img src="logo.svg" alt="HQverso" className="auth-logo" /></h1>
        <p className="muted">{antiga ? 'Os termos ou a política de privacidade mudaram. Leia a nova versão.' : 'Antes de continuar, leia os termos e a política de privacidade.'}</p>
        <form onSubmit={submit}>
          <AceiteCadastro />
          <button className="btn primary block" disabled={busy}>{busy ? 'Aguarde…' : 'Aceitar e continuar'}</button>
        </form>
        {err && <p className="err" role="alert">{err}</p>}
        <p className="muted small">Não concorda? Você pode pedir a cópia ou a exclusão dos seus dados em <a href="#/seus-dados">Seus dados</a>.</p>
        {antiga && <button className="btn block" type="button" onClick={() => setOk(true)}>Agora não</button>}
        <button className="btn ghost block" type="button" onClick={() => sb().auth.signOut()}>Sair</button>
      </div>
    </div>
  );
}
