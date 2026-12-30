// Peças das telas de administração, usadas na cópia (CopyAdmin.jsx) e no app à venda (AdminPage.jsx)
import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from '../../lib/admin.js';
import { mergeLog } from '../../lib/acervo.js';
import { signIn } from '../../lib/account.js';

const { fmtDay, fmtTime } = api;

export const Failed = ({ text, onRetry }) => (
  <div className="card-box" role="alert">
    <p className="err">{text || 'Não deu para carregar.'}</p>
    <button className="btn block" onClick={onRetry}>Tentar de novo</button>
  </div>
);

// Lista em páginas; uma resposta atrasada de uma busca anterior é ignorada
export function usePages(fetchPage, deps) {
  const [s, setS] = useState({ rows: null, more: false, error: null, busy: false });
  const turn = useRef(0);
  const load = useCallback(async (prev) => {
    const mine = ++turn.current;
    setS((o) => ({ ...o, busy: true, error: null, rows: prev ? o.rows : null }));
    try {
      const { rows, more } = await fetchPage(prev || []);
      if (mine === turn.current) setS({ rows: [...(prev || []), ...rows], more, error: null, busy: false });
    } catch (e) {
      if (mine === turn.current) setS((o) => ({ ...o, busy: false, error: e.message }));
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); return () => { turn.current++; }; }, [load]);
  return { ...s, reload: () => load(), next: () => load(s.rows) };
}
export function List({ pages, empty, children }) {
  const { rows, more, error, busy, reload, next } = pages;
  return (
    <>
      {rows && !rows.length && <p className="muted center pad">{empty}</p>}
      {rows?.length > 0 && <ul className="admin-list">{rows.map(children)}</ul>}
      {error ? <Failed text={error} onRetry={rows ? next : reload} />
        : !rows ? <p className="muted">Carregando…</p>
          : more && <button className="btn block" disabled={busy} onClick={next}>{busy ? 'Carregando…' : 'Mostrar mais'}</button>}
    </>
  );
}

export const Tags = ({ c }) => (
  <>
    {c.blocked_at && <span className="tag bad">Bloqueada</span>}
    {c.deleting_at && <span className="tag bad">Sendo apagada</span>}
    {c.sub?.attention && <span className="tag bad">Precisa de atenção</span>}
    {c.is_admin && <span className="tag">Administrador</span>}
  </>
);

// ---------- mudanças ----------
// Se a senha foi digitada há mais de 15 minutos, o servidor recusa e o formulário pede a senha
export function useChange(email, onDone) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [ask, setAsk] = useState(false);
  const [password, setPassword] = useState('');
  const run = async (fn) => {
    setBusy(true); setErr(null);
    try {
      if (ask) {
        try { await signIn(email, password); }
        catch (e) { throw new Error(e.code === 'invalid_credentials' ? 'Esta não é a senha da sua conta. Digite a senha que você usa para entrar no app.' : 'Não deu para conferir a senha. Tente de novo.'); }
      }
      await fn();
      setAsk(false); setPassword('');
      onDone();
    } catch (e) {
      if (e.code === 'login_antigo') setAsk(true); // o próprio formulário explica o que falta
      else setErr(e.message);
    } finally { setBusy(false); }
  };
  const extra = (
    <>
      {ask && (
        <>
          <strong>Confirme que é você</strong>
          <p>Digite a senha da <b>sua</b> conta, <span className="admin-email">{email}</span>. É a que você usa para entrar no app, não a da outra pessoa.</p>
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <input className="field" type="password" autoComplete="current-password" aria-label="Senha da sua conta" placeholder="Senha da sua conta" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
        </>
      )}
      <div role="status">{err && <p className="err">{err}</p>}</div>
    </>
  );
  return { busy, run, extra, ask, cancel: () => { setAsk(false); setPassword(''); setErr(null); } };
}
// Botão que abre um formulário de confirmação no lugar. disabled: não abre; blocked: falta preencher algo
export function Change({ email, label, confirmLabel, danger, text, act, onDone, children, disabled, blocked }) {
  const [open, setOpen] = useState(false);
  const { busy, run, extra, ask, cancel } = useChange(email, () => { setOpen(false); onDone(); });
  if (!open) return <button className={'btn block' + (danger ? ' danger' : '')} disabled={disabled} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(act); }}>
      {!ask && text && <p>{text}</p>}
      {!ask && children}
      {extra}
      <div className="row-btns">
        <button type="button" className="btn" disabled={busy} onClick={() => { cancel(); setOpen(false); }}>Cancelar</button>
        <button className={'btn ' + (danger ? 'danger' : 'primary')} disabled={busy || blocked}>{busy ? 'Aguarde…' : ask ? 'Confirmar' : confirmLabel}</button>
      </div>
    </form>
  );
}

// Sem serviço de e-mail, a pessoa não receberia o código do cadastro: a conta já nasce confirmada
export const newPassword = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

export const Rows = ({ items }) => <dl className="admin-rows">{items.filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;

// ---------- registro ----------
// byDay: um título para cada dia
export function Log({ target = null, byDay = false }) {
  const pages = usePages(async (prev) => {
    const rows = await api.log(prev.at(-1)?.id ?? null, target);
    return { rows, more: rows.length === 50 };
  }, [target]);
  return (
    <List pages={{ ...pages, rows: pages.rows && mergeLog(pages.rows) }} empty="Nada registrado ainda.">
      {(l, i, all) => (
        <li key={l.id} className="admin-log">
          {byDay && (!i || fmtDay(all[i - 1].created_at) !== fmtDay(l.created_at)) && <h2>{fmtDay(l.created_at)}</h2>}
          <span>{api.logText(l)}</span>
          {!target && l.target_id && <span className="small">Conta: {l.target_email || `apagada (${l.target_id.slice(0, 8)})`}</span>}
          <span className="muted small">{byDay ? fmtTime(l.created_at).split(' ').at(-1) : fmtTime(l.created_at)} · por {l.admin_email || 'conta apagada'}{l.ip ? ` · IP ${l.ip}` : ''}</span>
        </li>
      )}
    </List>
  );
}
