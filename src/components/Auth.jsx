import { useEffect, useState } from 'react';
import { authMessage, confirmRecovery, confirmSignup, requestRecovery, resendSignup, signIn, signUp, signupOpen, MIN_PASSWORD } from '../lib/account.js';
import CodeField from './CodeField.jsx';
import { dadosDoAceite, PEDE_ACEITE } from '../lib/legal.js';
import { AceiteCadastro } from './legal/Aceite.jsx';
import { RodapeLegal } from './legal/SecaoLegal.jsx';

// Telas de quem ainda não entrou: entrar, criar conta, confirmar o e-mail e recuperar a senha.
// Tudo funciona por código digitado no app: no iPhone, o link do e-mail abre o Safari,
// que não divide a sessão com o app instalado.
export default function Auth({ notice, start = 'login', onBack }) {
  const [mode, setMode] = useState(start); // login | signup | confirm | forgot | recover
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(notice ? { ok: false, text: notice } : null);
  const [open, setOpen] = useState(null);
  const [invited, setInvited] = useState(false);
  useEffect(() => { signupOpen().then(setOpen).catch(() => setOpen(false)); }, []);

  const to = (m) => { setMode(m); setMsg(null); setCode(''); };
  const mail = email.trim().toLowerCase();

  const run = async (fn) => {
    setBusy(true); setMsg(null);
    try { await fn(); } catch (e) { setMsg({ ok: false, text: authMessage(e) }); } finally { setBusy(false); }
  };
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (mode === 'login') {
        try { await signIn(mail, password); } catch (err) {
          if (err.code !== 'email_not_confirmed') throw err;
          await resendSignup(mail).catch(() => {});
          to('confirm');
        }
      } else if (mode === 'signup') {
        const aceite = dadosDoAceite();
        await signUp(mail, password, aceite ? { aceite } : undefined);
        to('confirm');
      } else if (mode === 'confirm') await confirmSignup(mail, code);
      else if (mode === 'forgot') { await requestRecovery(mail); to('recover'); }
      else await confirmRecovery(mail, code); // o App abre a tela da senha nova
    });
  };

  const tabs = mode === 'login' || mode === 'signup';
  const closed = mode === 'signup' && open === false && !invited;
  const codeStep = mode === 'confirm' || mode === 'recover';

  return (
    <div className="auth">
      <div className="auth-card">
        <h1><img src="logo.svg" alt="HQverso" className="auth-logo" /></h1>
        {tabs && <p className="muted">Sua estante de HQs, em qualquer lugar.</p>}
        {tabs && (
          <div className="seg">
            <button className={mode === 'login' ? 'on' : ''} onClick={() => to('login')} type="button">Entrar</button>
            <button className={mode === 'signup' ? 'on' : ''} onClick={() => to('signup')} type="button">Criar conta</button>
          </div>
        )}
        {mode === 'confirm' && <><h2>Confirme seu e-mail</h2><p className="muted">Se <b>{mail}</b> ainda não tem conta, enviamos um código para ele. Já tem? Volte e entre com sua senha.</p></>}
        {mode === 'forgot' && <><h2>Esqueceu a senha?</h2><p className="muted">Digite seu e-mail e enviaremos um código para você escolher outra.</p></>}
        {mode === 'recover' && <><h2>Digite o código</h2><p className="muted">Se <b>{mail}</b> tem conta, o código chega em instantes. Confira também o spam.</p></>}

        {closed ? (
          <div className="auth-closed">
            <p>O cadastro abre em breve.</p>
            <button className="btn block" type="button" onClick={() => setInvited(true)}>Já recebi um convite</button>
          </div>
        ) : (
          <form onSubmit={submit}>
            {!codeStep && <input className="field" type="email" autoComplete="email" aria-label="E-mail" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} required />}
            {mode === 'login' && <input className="field" type="password" autoComplete="current-password" aria-label="Senha" placeholder="Senha" value={password} onChange={(e) => setPassword(e.target.value)} required />}
            {mode === 'signup' && <input className="field" type="password" autoComplete="new-password" aria-label="Senha" placeholder={`Senha (mínimo de ${MIN_PASSWORD} caracteres)`} minLength={MIN_PASSWORD} value={password} onChange={(e) => setPassword(e.target.value)} required />}
            {mode === 'signup' && PEDE_ACEITE && <AceiteCadastro />}
            {codeStep && <CodeField value={code} onChange={setCode} />}
            <button className="btn primary block" disabled={busy}>
              {busy ? 'Aguarde…' : { login: 'Entrar', signup: 'Criar conta', confirm: 'Confirmar', forgot: 'Enviar código', recover: 'Continuar' }[mode]}
            </button>
          </form>
        )}
        {msg && <p className={msg.ok ? 'ok' : 'err'} role="status">{msg.text}</p>}
        {mode === 'login' && <button className="btn ghost block" type="button" onClick={() => to('forgot')}>Esqueci minha senha</button>}
        {codeStep && <ResendButton key={mode} onResend={() => run(async () => { await (mode === 'confirm' ? resendSignup(mail) : requestRecovery(mail)); setMsg({ ok: true, text: 'Enviamos um código novo.' }); })} />}
        {!tabs && <button className="btn ghost block" type="button" onClick={() => to('login')}>Voltar para a entrada</button>}
        {onBack && <button className="btn ghost block" type="button" onClick={onBack}>Voltar para as HQs</button>}
        <RodapeLegal />
      </div>
    </div>
  );
}

function ResendButton({ onResend }) {
  const [left, setLeft] = useState(60);
  useEffect(() => {
    if (!left) return;
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <button className="btn ghost block" type="button" disabled={left > 0} onClick={() => { setLeft(60); onResend(); }}>
      {left ? `Pedir outro código em ${left} s` : 'Pedir outro código'}
    </button>
  );
}
