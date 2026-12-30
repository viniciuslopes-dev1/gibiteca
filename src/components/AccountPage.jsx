import { useEffect, useState } from 'react';
import { authMessage, changePassword, confirmEmailChange, deleteAccount, exportData, requestEmailChange, signOut, usage, MIN_PASSWORD } from '../lib/account.js';
import { sb } from '../lib/supabase.js';
import { formatBytes } from '../lib/meta.js';
import { saveFile } from '../lib/saveFile.js';
import { go } from '../App.jsx';
import CodeField from './CodeField.jsx';
import { IS_COPY } from '../lib/appId.js';
import Paywall from './Paywall.jsx';
import PurchaseSection from './PurchaseSection.jsx';
import { IconBack } from './icons.jsx';

export default function AccountPage({ session }) {
  const { email } = session.user;
  return (
    <div className="library settings-page">
      <header className="topbar">
        <button className="icon-btn" onClick={() => go('/settings')} aria-label="Voltar"><IconBack /></button>
        <h2 className="topbar-title">Minha conta</h2>
      </header>
      <div className="settings-body">
        {!IS_COPY && <PurchaseSection uid={session.user.id} />}
        <Space />
        <EmailSection email={email} />
        <PasswordSection email={email} />
        <DataSection />
        <SessionsSection />
        <DeleteSection email={email} />
      </div>
      {!IS_COPY && <Paywall />}
    </div>
  );
}

// Estado comum dos formulários: enviando, mensagem de erro ou de sucesso
function useAction() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const run = async (fn, ok) => {
    setBusy(true); setMsg(null);
    try { await fn(); if (ok) setMsg({ ok: true, text: ok }); return true; }
    catch (e) { setMsg({ ok: false, text: e.fromServer ? e.message : authMessage(e) }); return false; }
    finally { setBusy(false); }
  };
  return { busy, run, note: msg && <p className={msg.ok ? 'ok' : 'err'} role="status">{msg.text}</p> };
}

function Password({ label, value, onChange, fresh }) {
  return (
    <input className="field" type="password" aria-label={label} placeholder={fresh ? `${label} (mínimo de ${MIN_PASSWORD} caracteres)` : label}
      autoComplete={fresh ? 'new-password' : 'current-password'} minLength={fresh ? MIN_PASSWORD : undefined}
      value={value} onChange={(e) => onChange(e.target.value)} required />
  );
}

function Space() {
  const [u, setU] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => { usage().then(setU).catch(() => setErr(true)); }, []);
  const pct = u?.quota ? Math.min(100, (u.used / u.quota) * 100) : 0;
  return (
    <section className="card-box">
      <h3>Espaço</h3>
      {err ? <p className="err">Não consegui ver o espaço usado agora.</p>
        : !u ? <p className="muted">Calculando…</p>
          : (
            <>
              <p className="muted">{u.quota === null ? `${formatBytes(u.used)} usados` : `${formatBytes(u.used)} de ${formatBytes(u.quota)}`} · {u.files} {u.files === 1 ? 'HQ' : 'HQs'}</p>
              {u.quota !== null && <div className="bar" role="progressbar" aria-label="Espaço usado" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: pct + '%' }} /></div>}
            </>
          )}
    </section>
  );
}

function EmailSection({ email }) {
  const [step, setStep] = useState('idle'); // idle | form | codes
  const [next, setNext] = useState('');
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState({ old: '', new: '' });
  const [oldDone, setOldDone] = useState(false);
  const { busy, run, note } = useAction();
  const target = next.trim().toLowerCase();

  const ask = async (e) => {
    e.preventDefault();
    if (await run(() => requestEmailChange(email, password, target))) { setPassword(''); setOldDone(false); setCodes({ old: '', new: '' }); setStep('codes'); }
  };
  const confirm = async (e) => {
    e.preventDefault();
    const ok = await run(async () => {
      if (!oldDone) { await confirmEmailChange(email, codes.old); setOldDone(true); }
      await confirmEmailChange(target, codes.new);
      await sb().auth.refreshSession();
    }, 'E-mail trocado.');
    if (ok) { setNext(''); setStep('idle'); }
  };

  return (
    <section className="card-box">
      <h3>E-mail</h3>
      <p className="muted">{email}</p>
      {step === 'idle' && <button className="btn block" onClick={() => setStep('form')}>Trocar e-mail</button>}
      {step === 'form' && (
        <form onSubmit={ask}>
          <input className="field" type="email" autoComplete="email" aria-label="E-mail novo" placeholder="E-mail novo" value={next} onChange={(e) => setNext(e.target.value)} required />
          <Password label="Sua senha" value={password} onChange={setPassword} />
          <Buttons busy={busy} label="Enviar códigos" onCancel={() => setStep('idle')} />
        </form>
      )}
      {step === 'codes' && (
        <form onSubmit={confirm}>
          <p className="muted small">Enviamos um código para {email} e outro para {target}.</p>
          {!oldDone && <CodeField label="Código do e-mail atual" value={codes.old} onChange={(v) => setCodes({ ...codes, old: v })} />}
          <CodeField label="Código do e-mail novo" value={codes.new} onChange={(v) => setCodes({ ...codes, new: v })} />
          <Buttons busy={busy} label="Confirmar troca" onCancel={() => setStep('idle')} />
        </form>
      )}
      {note}
    </section>
  );
}

function PasswordSection({ email }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const { busy, run, note } = useAction();
  const submit = async (e) => {
    e.preventDefault();
    if (await run(() => changePassword(email, current, next), 'Senha trocada. Os outros aparelhos vão pedir a senha nova.')) { setOpen(false); setCurrent(''); setNext(''); }
  };
  return (
    <section className="card-box">
      <h3>Senha</h3>
      {!open ? <button className="btn block" onClick={() => setOpen(true)}>Trocar senha</button> : (
        <form onSubmit={submit}>
          <Password label="Senha atual" value={current} onChange={setCurrent} />
          <Password label="Senha nova" value={next} onChange={setNext} fresh />
          <Buttons busy={busy} label="Salvar senha" onCancel={() => setOpen(false)} />
        </form>
      )}
      {note}
    </section>
  );
}

function DataSection() {
  const [file, setFile] = useState(null);
  const { busy, run, note } = useAction();
  const prepare = () => run(async () => {
    const data = await exportData();
    setFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  });
  return (
    <section className="card-box">
      <h3>Seus dados</h3>
      <p className="muted">Uma cópia de tudo o que guardamos sobre você: conta, lista de HQs, progresso e ajustes. Os arquivos das HQs você salva um a um, no menu de cada HQ da estante.</p>
      {/* dois toques: o iPhone só abre a folha de salvar logo depois de um toque */}
      {file ? <button className="btn primary block" onClick={() => run(() => saveFile(file, `hqverso-meus-dados-${new Date().toISOString().slice(0, 10)}.json`))}>Salvar arquivo ({formatBytes(file.size)})</button>
        : <button className="btn block" disabled={busy} onClick={prepare}>{busy ? 'Preparando…' : 'Baixar meus dados'}</button>}
      {note}
    </section>
  );
}

function SessionsSection() {
  const { busy, run, note } = useAction();
  const leave = (scope, text) => { if (confirm(text)) run(() => signOut(scope)); };
  return (
    <section className="card-box">
      <h3>Sair</h3>
      <p className="muted">Ao sair, as HQs baixadas são apagadas deste aparelho. Elas continuam na sua estante.</p>
      <button className="btn block" disabled={busy} onClick={() => leave('local', 'Sair da conta neste aparelho? As HQs baixadas aqui serão apagadas do aparelho.')}>Sair deste aparelho</button>
      <button className="btn ghost block" disabled={busy} onClick={() => leave('global', 'Sair da conta em todos os aparelhos?')}>Sair de todos os aparelhos</button>
      {note}
    </section>
  );
}

function DeleteSection({ email }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [sure, setSure] = useState(false);
  const { busy, run, note } = useAction();
  const submit = async (e) => {
    e.preventDefault();
    if (await run(() => deleteAccount(email, password))) { location.hash = ''; location.reload(); }
  };
  return (
    <section className="card-box danger-box">
      <h3>Apagar a conta</h3>
      {!open ? (
        <>
          <p className="muted">Apaga sua estante, seus arquivos e seu login.</p>
          <button className="btn danger block" onClick={() => setOpen(true)}>Apagar minha conta</button>
        </>
      ) : (
        <form onSubmit={submit}>
          <p>Apaga as HQs que você enviou, as capas, o progresso de leitura, os ajustes dos balões e o login. {IS_COPY ? '' : 'O acesso que você pagou acaba junto. '} <b>Não dá para desfazer.</b> Fica só o que a lei manda guardar.</p>
          <p className="muted small">Quer guardar algo? Baixe seus dados e salve seus arquivos antes.</p>
          <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} required /> Entendi que vou perder tudo</label>
          <Password label="Sua senha" value={password} onChange={setPassword} />
          <Buttons busy={busy} label="Apagar para sempre" busyLabel="Apagando…" danger onCancel={() => setOpen(false)} />
        </form>
      )}
      {note}
    </section>
  );
}

function Buttons({ busy, label, busyLabel = 'Aguarde…', danger, onCancel }) {
  return (
    <div className="row-btns">
      <button type="button" className="btn" disabled={busy} onClick={onCancel}>Cancelar</button>
      <button className={'btn ' + (danger ? 'danger' : 'primary')} disabled={busy}>{busy ? busyLabel : label}</button>
    </div>
  );
}
