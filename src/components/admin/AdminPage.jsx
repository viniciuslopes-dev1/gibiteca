import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as api from '../../lib/admin.js';
import { signIn } from '../../lib/account.js';
import { IS_COPY } from '../../lib/appId.js';
import { formatBytes } from '../../lib/meta.js';
import { go } from '../../App.jsx';
import ComicSheet from '../ComicSheet.jsx';
import UploadSheet from '../UploadSheet.jsx';
import { IconBack } from '../icons.jsx';
import './admin.css';

const { fmtDay, fmtTime, fmtMoney } = api;
// Na cópia pessoal só há contas: catálogo, pedidos e cobrança são do app à venda
const TABS = [['/admin', 'Clientes'], ['/admin/catalogo', 'Catálogo'], ['/admin/pedidos', 'Pedidos'], ['/admin/registro', 'Registro']];

export default function AdminPage({ session, route }) {
  const [state, setState] = useState('loading'); // loading | yes | no | erro
  const look = useCallback(() => {
    setState('loading');
    api.isAdmin().then((v) => setState(v ? 'yes' : 'no')).catch(() => setState('erro'));
  }, []);
  useEffect(look, [look]);
  const id = route.match(/^\/admin\/cliente\/([\w-]+)$/)?.[1];
  return (
    <div className="library settings-page admin">
      <header className="topbar">
        <button className="icon-btn" onClick={() => go(id ? '/admin' : '/settings')} aria-label="Voltar"><IconBack /></button>
        <h1 className="topbar-title">{id ? (IS_COPY ? 'Conta' : 'Cliente') : 'Administração'}</h1>
      </header>
      <main className="settings-body">
        {state === 'loading' && <p className="muted">Carregando…</p>}
        {state === 'no' && <p className="card-box">Esta área é só para administradores.</p>}
        {state === 'erro' && <Failed onRetry={look} />}
        {state === 'yes' && (id ? <Client key={id} id={id} email={session.user.email} /> : IS_COPY ? <Clients email={session.user.email} /> : (
          <>
            <nav className="seg" aria-label="Áreas">
              {TABS.map(([to, label]) => <button key={to} className={route === to ? 'on' : ''} aria-current={route === to ? 'page' : undefined} onClick={() => go(to)}>{label}</button>)}
            </nav>
            {route === '/admin/pedidos' ? <Requests email={session.user.email} /> : route === '/admin/catalogo' ? <Catalog me={session.user.id} /> : route === '/admin/registro' ? <Log /> : <Clients email={session.user.email} />}
          </>
        ))}
      </main>
    </div>
  );
}

const Failed = ({ text, onRetry }) => (
  <div className="card-box" role="alert">
    <p className="err">{text || 'Não deu para carregar.'}</p>
    <button className="btn block" onClick={onRetry}>Tentar de novo</button>
  </div>
);

// Lista em páginas; uma resposta atrasada de uma busca anterior é ignorada
function usePages(fetchPage, deps) {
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
function List({ pages, empty, children }) {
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

// ---------- clientes ----------
const FILTERS = IS_COPY ? { todos: 'Todas', bloqueados: 'Bloqueadas', admins: 'Administradores' }
  : { todos: 'Todos', em_dia: 'Em dia', atrasados: 'Atrasados', atencao: 'Precisa de atenção', bloqueados: 'Bloqueados', admins: 'Administradores' };

function Clients({ email }) {
  const [sum, setSum] = useState(null);
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('todos');
  useEffect(() => { api.summary().then(setSum).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(() => setSearch(text), 300); return () => clearTimeout(t); }, [text]);
  const pages = usePages(async (prev) => {
    const r = await api.clients(search, filter, prev.length);
    return { rows: r.rows, more: prev.length + r.rows.length < r.total };
  }, [search, filter]);
  return (
    <>
      {sum && IS_COPY && (
        <>
          <dl className="admin-stats">
            <div><dt>Contas</dt><dd>{sum.clients}</dd></div>
            <div><dt>Bloqueadas</dt><dd>{sum.blocked}</dd></div>
          </dl>
          {sum.pending.length > 0 && <p className="muted small">Liberadas que ainda não criaram a conta: {sum.pending.join(', ')}.</p>}
        </>
      )}
      {sum && !IS_COPY && (
        <dl className="admin-stats">
          <div><dt>Contas</dt><dd>{sum.clients}</dd></div>
          <div><dt>Assinaturas em dia</dt><dd>{sum.paying}</dd></div>
          <div><dt>Atrasadas</dt><dd>{sum.past_due}</dd></div>
          <div><dt>Espaço usado</dt><dd>{formatBytes(sum.used)}</dd></div>
        </dl>
      )}
      {!IS_COPY && sum && sum.billing !== 'on' && <p className="muted small">A cobrança está {sum.billing === 'test' ? 'em teste' : 'desligada'}: ninguém paga nem é barrado por falta de assinatura.</p>}
      {!IS_COPY && sum?.requests > 0 && <button className="btn block" onClick={() => go('/admin/pedidos')}>{sum.requests} {sum.requests === 1 ? 'pedido' : 'pedidos'} sem resposta{sum.late > 0 ? `, ${sum.late} fora do prazo` : ''}</button>}
      {!IS_COPY && <TestAccount email={email} onDone={() => { pages.reload(); api.summary().then(setSum).catch(() => {}); }} />}
      <input className="field" type="search" aria-label="Buscar por e-mail" placeholder="Buscar por e-mail" autoCapitalize="none" value={text} onChange={(e) => setText(e.target.value)} />
      <select className="field" aria-label="Mostrar" value={filter} onChange={(e) => setFilter(e.target.value)}>
        {Object.entries(FILTERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <List pages={pages} empty="Nenhuma conta encontrada.">
        {(c) => (
          <li key={c.user_id}>
            <button onClick={() => go('/admin/cliente/' + c.user_id)}>
              <strong>{c.email}</strong>
              <span className="muted small">{IS_COPY ? (c.last_sign_in_at ? `Último login em ${fmtTime(c.last_sign_in_at)}` : 'Nunca entrou')
                : `${api.subLabel(c)} · ${formatBytes(c.used)}${c.quota_bytes !== null ? ` de ${formatBytes(c.quota_bytes)}` : ''}`}</span>
              <Tags c={c} />
            </button>
          </li>
        )}
      </List>
    </>
  );
}
const Tags = ({ c }) => (
  <>
    {c.blocked_at && <span className="tag bad">Bloqueada</span>}
    {c.deleting_at && <span className="tag bad">Sendo apagada</span>}
    {c.sub?.attention && <span className="tag bad">Precisa de atenção</span>}
    {c.is_admin && <span className="tag">Administrador</span>}
  </>
);

// ---------- mudanças ----------
// Se a senha foi digitada há mais de 15 minutos, o servidor recusa e o formulário pede a senha
function useChange(email, onDone) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [ask, setAsk] = useState(false);
  const [password, setPassword] = useState('');
  const run = async (fn) => {
    setBusy(true); setErr(null);
    try {
      if (ask) {
        try { await signIn(email, password); }
        catch (e) { throw new Error(e.code === 'invalid_credentials' ? 'Senha incorreta.' : 'Não deu para conferir a senha. Tente de novo.'); }
      }
      await fn();
      setAsk(false); setPassword('');
      onDone();
    } catch (e) {
      if (e.code === 'login_antigo') setAsk(true);
      setErr(e.message);
    } finally { setBusy(false); }
  };
  const extra = (
    <>
      {ask && <input className="field" type="password" autoComplete="current-password" aria-label="Sua senha" placeholder="Sua senha" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />}
      <div role="status">{err && <p className="err">{err}</p>}</div>
    </>
  );
  return { busy, run, extra };
}
// Botão que abre um formulário de confirmação no lugar
function Change({ email, label, confirmLabel, danger, text, act, onDone, children }) {
  const [open, setOpen] = useState(false);
  const { busy, run, extra } = useChange(email, () => { setOpen(false); onDone(); });
  if (!open) return <button className={'btn block' + (danger ? ' danger' : '')} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(act); }}>
      {text && <p>{text}</p>}
      {children}
      {extra}
      <div className="row-btns">
        <button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)}>Cancelar</button>
        <button className={'btn ' + (danger ? 'danger' : 'primary')} disabled={busy}>{busy ? 'Aguarde…' : confirmLabel}</button>
      </div>
    </form>
  );
}

// Sem serviço de e-mail, a pessoa não receberia o código do cadastro: a conta já nasce confirmada
const newPassword = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
function TestAccount({ email, onDone }) {
  const [to, setTo] = useState('');
  const [pw, setPw] = useState(newPassword);
  const [made, setMade] = useState(null);
  return (
    <section className="card-box">
      <h3>Conta de teste</h3>
      <p className="muted">O cadastro está fechado ao público. Crie aqui a conta de quem vai testar. Ela já lê o catálogo.</p>
      {made && <p role="status">Conta criada. Mande para a pessoa:<br /><span className="admin-text">{made.email}{'\n'}{made.pw}</span></p>}
      <Change email={email} label="Criar conta de teste" confirmLabel="Criar conta" act={() => api.createTestAccount(to, pw)}
        onDone={() => { setMade({ email: to.trim().toLowerCase(), pw }); setTo(''); setPw(newPassword()); onDone(); }}>
        <label htmlFor="ct-email">E-mail da pessoa</label>
        <input id="ct-email" className="field" type="email" autoCapitalize="none" autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)} required />
        <label htmlFor="ct-senha">Senha provisória</label>
        <input id="ct-senha" className="field" autoCapitalize="none" autoComplete="off" minLength={10} value={pw} onChange={(e) => setPw(e.target.value)} required />
        <p className="muted small">Anote a senha: ela não aparece de novo. A pessoa troca em Minha conta.</p>
      </Change>
    </section>
  );
}

const Rows = ({ items }) => <dl className="admin-rows">{items.filter(Boolean).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;

function Client({ id, email }) {
  const [c, setC] = useState(null);
  const [err, setErr] = useState(null);
  const [version, setVersion] = useState(0);
  const [reason, setReason] = useState('');
  const [quota, setQuota] = useState('');
  const [noLimit, setNoLimit] = useState(false);
  const load = useCallback(() => {
    setErr(null);
    api.client(id).then((r) => { setC(r); setNoLimit(r.quota_bytes === null); setQuota(r.quota_bytes === null ? '' : String(+(r.quota_bytes / 1024 ** 3).toFixed(1))); setVersion((v) => v + 1); }).catch((e) => setErr(e.message));
  }, [id]);
  useEffect(load, [load]);
  if (err) return <Failed text={err} onRetry={load} />;
  if (!c) return <p className="muted">Carregando…</p>;
  const { sub } = c;
  const charging = sub?.environment === 'on' && ['pending', 'active', 'past_due'].includes(sub.status);
  return (
    <>
      <section className="card-box">
        <h2 className="admin-email">{c.email}</h2>
        <Tags c={c} />
        {c.blocked_at && <p>Bloqueada em {fmtTime(c.blocked_at)}. Motivo: {c.blocked_reason}</p>}
        <Rows items={[
          ['Conta criada', fmtDay(c.created_at)],
          ['E-mail confirmado', c.confirmed_at ? fmtDay(c.confirmed_at) : 'Não'],
          ['Último login', fmtTime(c.last_sign_in_at)],
          !IS_COPY && ['Aceite dos termos', c.terms ? `versão ${fmtDay(c.terms.versao)}, em ${fmtDay(c.terms.aceito_em)}` : 'Não registrado'],
          !IS_COPY && ['Pedidos sobre dados', c.requests],
        ]} />
      </section>

      {!IS_COPY && <section className="card-box">
        <h3>Assinatura</h3>
        <p>{api.subLabel(c)}</p>
        {sub?.attention && <p className="err">{sub.attention}</p>}
        {sub && <Rows items={[
          ['Valor', `${fmtMoney(sub.price_cents)} por mês, ${sub.method === 'PIX' ? 'Pix' : 'cartão'}`],
          sub.current_period_end && ['Pago até', fmtDay(sub.current_period_end)],
          sub.canceled_at && ['Cancelada em', fmtDay(sub.canceled_at)],
          sub.refund_requested_at && ['Reembolso pedido em', fmtDay(sub.refund_requested_at)],
        ]} />}
        {c.payments.length > 0 && (
          <>
            <h4>Últimas cobranças</h4>
            <ul className="admin-list plain">{c.payments.map((p, i) => <li key={i}>{fmtDay(p.due_date)} · {fmtMoney(p.amount_cents)} · {api.payLabel(p.status)}</li>)}</ul>
          </>
        )}
      </section>}

      {!IS_COPY && <section className="card-box">
        <h3>Espaço</h3>
        <p className="muted">{formatBytes(c.used)} {c.quota_bytes === null ? 'usados, sem limite' : `de ${formatBytes(c.quota_bytes)}`} · {c.files} {c.files === 1 ? 'arquivo' : 'arquivos'}</p>
        <Change email={email} label="Mudar o limite" confirmLabel="Salvar limite" onDone={load}
          act={() => api.setQuota(id, noLimit ? null : Math.round(Number(quota) * 1024 ** 3))}>
          <label className="check"><input type="checkbox" checked={noLimit} onChange={(e) => setNoLimit(e.target.checked)} /> Sem limite</label>
          <label htmlFor="quota">Limite em GB</label>
          <input id="quota" className="field" type="number" inputMode="decimal" min="0" max="1024" step="any" value={noLimit ? '' : quota} disabled={noLimit} onChange={(e) => setQuota(e.target.value)} required />
          <p className="muted small">Baixar o limite não apaga nada: só impede novos envios.</p>
        </Change>
      </section>}

      {c.is_admin && IS_COPY && <p className="muted">Conta de administrador não pode ser bloqueada.</p>}
      {!c.is_admin && (
        <section className="card-box danger-box">
          <h3>Bloqueio</h3>
          {c.blocked_at ? (
            <Change email={email} label="Desbloquear a conta" confirmLabel="Desbloquear" text={IS_COPY ? 'A pessoa volta a abrir a estante e a ler.' : 'A pessoa volta a abrir a estante e a enviar HQs.'} act={() => api.setBlock(id, false)} onDone={load} />
          ) : (
            <Change email={email} danger label="Bloquear a conta" confirmLabel="Bloquear" act={() => api.setBlock(id, true, reason)} onDone={() => { setReason(''); load(); }}
              text={IS_COPY ? 'A pessoa deixa de abrir a estante, ler e baixar HQs. Nada é apagado. Ela ainda consegue baixar os próprios dados e apagar a conta.'
                : 'A pessoa deixa de abrir a estante, baixar e enviar HQs. Nada é apagado. Ela ainda consegue baixar os dados, cancelar a assinatura e apagar a conta.'}>
              {charging && <p className="err">A cobrança da assinatura continua até ela ser cancelada.</p>}
              <label htmlFor="reason">Motivo (a pessoa vai ler)</label>
              <textarea id="reason" className="field" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} required />
            </Change>
          )}
        </section>
      )}

      {!IS_COPY && <section className="card-box">
        <h3>Administrador</h3>
        {c.is_admin ? (
          <Change email={email} danger label="Tirar o acesso de administrador" confirmLabel="Tirar acesso" act={() => api.setAdmin(id, false)}
            text={c.is_me ? 'É a sua própria conta. Você perde esta área na hora.' : 'A pessoa volta a ser um cliente comum.'}
            onDone={() => (c.is_me ? go('/settings') : load())} />
        ) : (
          <Change email={email} label="Tornar administrador" confirmLabel="Tornar administrador" act={() => api.setAdmin(id, true)} onDone={load}
            text="A pessoa passa a ver todos os clientes, bloquear contas e definir outros administradores." />
        )}
      </section>}

      <section className="card-box">
        <h3>Registro desta conta</h3>
        <Log key={version} target={id} />
      </section>
    </>
  );
}

// ---------- catálogo ----------
function Catalog({ me }) {
  const [all, setAll] = useState(null);
  const [err, setErr] = useState(null);
  const [text, setText] = useState('');
  const [license, setLicense] = useState('');
  const [picked, setPicked] = useState(new Set());
  const [limit, setLimit] = useState(100);
  const [mode, setMode] = useState(null); // direito | tirar | apagar
  const [form, setForm] = useState({ license: 'contrato', note: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => { setErr(null); return api.catalog().then(setAll).catch(() => setErr('Não deu para carregar o catálogo.')); }, []);
  useEffect(() => { load(); }, [load]);
  const shown = useMemo(() => {
    const q = text.trim().toLowerCase();
    return (all || []).filter((c) => (!license || c.license === license)
      && (!q || [c.title, c.series, c.collection, c.arc].some((v) => v?.toLowerCase().includes(q))));
  }, [all, text, license]);
  if (err) return <Failed text={err} onRetry={load} />;
  if (!all) return <p className="muted">Carregando…</p>;
  const chosen = shown.filter((c) => picked.has(c.id)); // só o que está à vista na busca
  const without = all.filter((c) => c.license === 'sem_licenca').length;
  const allOn = shown.length > 0 && chosen.length === shown.length;
  const flip = (id) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const act = async (fn, okText) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, text: okText }); setPicked(new Set()); setMode(null); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
    await load(); setBusy(false);
  };
  const mine = chosen.filter((c) => c.user_id === me);
  const hqs = (k) => `${k} ${k === 1 ? 'HQ' : 'HQs'}`;
  const n = chosen.length, count = `${n} ${n === 1 ? 'HQ' : 'HQs'}`;
  return (
    <>
      <p>{all.length} {all.length === 1 ? 'HQ' : 'HQs'} no catálogo. Todas as contas leem; só administradores mudam.</p>
      {without > 0 && <p className="card-box">{without} sem licença para distribuir. Apague ou regularize antes de abrir o cadastro ao público ou cobrar mensalidade.</p>}
      <button className="btn block" onClick={() => setAdding(true)}>Adicionar HQs ao catálogo</button>
      <input className="field" type="search" aria-label="Buscar no catálogo" placeholder="Buscar por título, série ou coleção" value={text} onChange={(e) => { setText(e.target.value); setLimit(100); }} />
      <select className="field" aria-label="Direito de distribuição" value={license} onChange={(e) => { setLicense(e.target.value); setLimit(100); }}>
        <option value="">Todos os direitos</option>
        {Object.entries(api.LICENSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      {shown.length > 0 && <label className="check"><input type="checkbox" checked={allOn} disabled={busy} onChange={() => setPicked(allOn ? new Set() : new Set(shown.map((c) => c.id)))} /> Selecionar {shown.length === all.length ? 'todas' : 'as encontradas'} ({shown.length})</label>}
      <div role="status">{msg && <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}</div>
      {n > 0 && (
        <section className="card-box admin-bulk">
          {!mode && (
            <>
              <strong>{count} {n === 1 ? 'selecionada' : 'selecionadas'}</strong>
              <div className="row-btns">
                <button className="btn" onClick={() => setMode('direito')}>Marcar direito</button>
                <button className="btn" onClick={() => setMode('tirar')}>Tirar</button>
                <button className="btn danger" onClick={() => setMode('apagar')}>Apagar</button>
              </div>
            </>
          )}
          {mode === 'direito' && (
            <form onSubmit={(e) => { e.preventDefault(); act(() => api.setLicense(chosen, form.license, form.note.trim()), `Direito marcado em ${count}.`); }}>
              <label htmlFor="lic">Direito de distribuição de {count}</label>
              <select id="lic" className="field" value={form.license} onChange={(e) => setForm({ ...form, license: e.target.value })}>
                {Object.entries(api.LICENSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <label htmlFor="lic-note">De onde vem o direito (contrato, autor, ano)</label>
              <input id="lic-note" className="field" maxLength={500} value={form.note} required={form.license !== 'sem_licenca'} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              <div className="row-btns">
                <button type="button" className="btn" disabled={busy} onClick={() => setMode(null)}>Cancelar</button>
                <button className="btn primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar'}</button>
              </div>
            </form>
          )}
          {mode === 'tirar' && (
            <>
              <p>{mine.length ? `Tirar ${hqs(mine.length)} do catálogo sem apagar? As outras contas deixam de ver. Elas voltam para a sua estante, e o direito marcado é limpo.` : 'Nenhuma das selecionadas foi enviada por você.'}</p>
              {mine.length > 0 && mine.length < n && <p className="muted small">{hqs(n - mine.length)} de outro administrador ficam: só quem enviou pode tirar.</p>}
              <div className="row-btns">
                <button className="btn" disabled={busy} onClick={() => setMode(null)}>Cancelar</button>
                {mine.length > 0 && <button className="btn primary" disabled={busy} onClick={() => act(() => api.takeOutOfCatalog(mine), `${hqs(mine.length)} fora do catálogo.`)}>{busy ? 'Tirando…' : `Tirar ${hqs(mine.length)}`}</button>}
              </div>
            </>
          )}
          {mode === 'apagar' && (
            <>
              <p>Apagar {count} do catálogo? Os arquivos, as capas e o progresso de leitura de todas as contas vão junto. <b>Não dá para desfazer.</b></p>
              <div className="row-btns">
                <button className="btn" disabled={busy} onClick={() => setMode(null)}>Cancelar</button>
                <button className="btn danger" disabled={busy} onClick={() => act(() => api.deleteFromCatalog(chosen), `${count} ${n === 1 ? 'apagada' : 'apagadas'}.`)}>{busy ? 'Apagando…' : `Apagar ${count}`}</button>
              </div>
            </>
          )}
        </section>
      )}
      {!shown.length && <p className="muted center pad">{all.length ? 'Nenhuma HQ encontrada.' : 'O catálogo está vazio.'}</p>}
      <ul className="admin-list">
        {shown.slice(0, limit).map((c) => (
          <li key={c.id} className="admin-pick">
            <label className="check"><input type="checkbox" checked={picked.has(c.id)} disabled={busy} onChange={() => flip(c.id)} aria-label={'Selecionar ' + c.title} /></label>
            <button onClick={() => setSheet(c)}>
              <strong>{c.title}</strong>
              <span className="muted small">{[c.collection, c.arc, formatBytes(c.file_size)].filter(Boolean).join(' · ')}</span>
              <span className={'tag' + (c.license === 'sem_licenca' ? ' bad' : '')}>{api.LICENSES[c.license] || c.license}</span>
              {c.license_note && <span className="muted small">{c.license_note}</span>}
            </button>
          </li>
        ))}
      </ul>
      {shown.length > limit && <button className="btn block" onClick={() => setLimit(limit + 100)}>Mostrar mais</button>}
      {adding && <UploadSheet extra={{ in_catalog: true }} onClose={() => setAdding(false)} onUploaded={load} />}
      {sheet && <ComicSheet comic={sheet} offline={false} onClose={() => setSheet(null)} onOfflineChange={() => {}} onChanged={(c, gone) => { if (gone) setSheet(null); else setSheet(c); load(); }} />}
    </>
  );
}

// ---------- pedidos ----------
function Requests({ email }) {
  const [answered, setAnswered] = useState(false);
  const pages = usePages(async (prev) => {
    const r = await api.requests(answered, prev.length);
    return { rows: r.rows, more: prev.length + r.rows.length < r.total };
  }, [answered]);
  return (
    <>
      <select className="field" aria-label="Mostrar" value={answered ? '1' : '0'} onChange={(e) => setAnswered(e.target.value === '1')}>
        <option value="0">Sem resposta</option><option value="1">Respondidos</option>
      </select>
      <List pages={pages} empty={answered ? 'Nenhum pedido respondido.' : 'Nenhum pedido esperando resposta.'}>
        {(r) => <Request key={r.id} r={r} email={email} onDone={pages.reload} />}
      </List>
    </>
  );
}
const mailTo = (r, body) => `mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent('HQverso: resposta ao pedido ' + r.protocolo)}&body=${encodeURIComponent(body)}`;
function Request({ r, email, onDone }) {
  const [text, setText] = useState('');
  return (
    <li className="card-box">
      <h3>{api.REQUEST_TYPES[r.tipo] || r.tipo}</h3>
      <p className={r.atrasado ? 'err' : 'muted'}>{r.respondido_em ? `Respondido em ${fmtDay(r.respondido_em)}` : `${r.atrasado ? 'Fora do prazo: era' : 'Responder'} até ${fmtDay(r.prazo)}`}</p>
      <p className="muted small">{r.email} · protocolo {r.protocolo} · {fmtTime(r.criado_em)}</p>
      {r.mensagem && <p className="admin-text">{r.mensagem}</p>}
      {r.resposta && <><h4>Resposta</h4><p className="admin-text">{r.resposta}</p><p><a href={mailTo(r, r.resposta)}>Mandar por e-mail</a></p></>}
      {r.conta_existe ? <button className="btn ghost block" onClick={() => go('/admin/cliente/' + r.user_id)}>Ver a conta</button> : <p className="muted small">A conta já foi apagada.</p>}
      {!r.respondido_em && (
        <Change email={email} label="Responder" confirmLabel="Registrar resposta" act={() => api.answerRequest(r.id, text)} onDone={onDone}>
          <label htmlFor={'resp-' + r.id}>Resposta</label>
          <textarea id={'resp-' + r.id} className="field" rows={5} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} required />
          <p className="muted small">{r.conta_existe ? 'A pessoa lê a resposta no app, em Seus dados. O app não envia e-mail: ' : 'Sem a conta, a pessoa não vê a resposta no app: '}
            <a href={mailTo(r, text)}>mande também por e-mail</a>. Depois de registrada, a resposta não muda.</p>
        </Change>
      )}
    </li>
  );
}

// ---------- registro ----------
function Log({ target = null }) {
  const pages = usePages(async (prev) => {
    const rows = await api.log(prev.at(-1)?.id ?? null, target);
    return { rows, more: rows.length === 50 };
  }, [target]);
  return (
    <List pages={pages} empty="Nada registrado ainda.">
      {(l) => (
        <li key={l.id} className="admin-log">
          <span>{api.logText(l)}</span>
          {!target && l.target_id && <span className="small">Conta: {l.target_email || `apagada (${l.target_id.slice(0, 8)})`}</span>}
          <span className="muted small">{fmtTime(l.created_at)} · por {l.admin_email || `conta apagada (${l.admin_id.slice(0, 8)})`}{l.ip ? ` · IP ${l.ip}` : ''}</span>
        </li>
      )}
    </List>
  );
}
