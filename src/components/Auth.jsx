import { useState } from 'react';
import { sb } from '../lib/supabase.js';
import { dadosDoAceite } from '../lib/legal.js';
import { EM_VIGOR } from '../legal/empresa.js';
import { AceiteCadastro } from './legal/Aceite.jsx';
import { RodapeLegal } from './legal/SecaoLegal.jsx';

export default function Auth() {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      if (mode === 'login') {
        const { error } = await sb().auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await sb().auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname, data: { aceite: dadosDoAceite() } } });
        if (error) throw error;
        if (!data.session) setMsg({ ok: true, text: 'Conta criada! Abra o e-mail de confirmação que o Supabase enviou e depois entre aqui.' });
      }
    } catch (err) {
      setMsg({ ok: false, text: traduz(err.message) });
    } finally { setBusy(false); }
  }

  return (
    <div className="auth">
      <div className="auth-card">
        <h1><img src="logo.svg" alt="HQverso" className="auth-logo" /></h1>
        <p className="muted">Sua estante de HQs, em qualquer lugar.</p>
        <div className="seg">
          <button className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')} type="button">Entrar</button>
          <button className={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')} type="button">Criar conta</button>
        </div>
        <form onSubmit={submit}>
          <input className="field" type="email" autoComplete="email" placeholder="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input className="field" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="Senha (mín. 6 caracteres)" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required />
          {mode === 'signup' && EM_VIGOR && <AceiteCadastro />}
          <button className="btn primary block" disabled={busy}>{busy ? 'Aguarde…' : mode === 'login' ? 'Entrar' : 'Criar conta'}</button>
        </form>
        {msg && <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}
        <RodapeLegal />
      </div>
    </div>
  );
}

function traduz(m = '') {
  if (/Invalid login/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail antes de entrar (veja sua caixa de entrada).';
  if (/already registered/i.test(m)) return 'Este e-mail já tem conta. Use "Entrar".';
  if (/rate limit/i.test(m)) return 'Muitas tentativas. Espere um pouco e tente de novo.';
  return m;
}
