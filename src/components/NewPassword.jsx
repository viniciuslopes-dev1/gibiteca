import { useState } from 'react';
import { authMessage, setPassword, MIN_PASSWORD } from '../lib/account.js';

// Depois do código de recuperação: a pessoa já está identificada e escolhe a senha nova
export default function NewPassword({ email, onDone }) {
  const [password, set] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await setPassword(password); onDone(); } catch (e2) { setErr(authMessage(e2)); setBusy(false); }
  };
  return (
    <div className="auth">
      <div className="auth-card">
        <h1><img src="logo.svg" alt="HQverso" className="auth-logo" /></h1>
        <h2>Escolha a senha nova</h2>
        <p className="muted">Ela vale para {email}. Os outros aparelhos vão pedir a senha de novo.</p>
        <form onSubmit={submit}>
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <input className="field" type="password" autoComplete="new-password" aria-label="Senha nova" placeholder={`Senha nova (mínimo de ${MIN_PASSWORD} caracteres)`} minLength={MIN_PASSWORD} value={password} onChange={(e) => set(e.target.value)} required />
          <button className="btn primary block" disabled={busy}>{busy ? 'Salvando…' : 'Salvar senha'}</button>
        </form>
        {err && <p className="err" role="status">{err}</p>}
      </div>
    </div>
  );
}
