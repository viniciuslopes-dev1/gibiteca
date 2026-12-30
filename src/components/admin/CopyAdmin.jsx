// Administração da cópia pessoal: painel, acervo, usuários e registro.
import { useCallback, useEffect, useMemo, useState } from 'react';
import * as api from '../../lib/admin.js';
import { collectionsOf, pending } from '../../lib/acervo.js';
import { coverUrls, listComics } from '../../lib/library.js';
import { formatBytes } from '../../lib/meta.js';
import { go } from '../../App.jsx';
import Cover from '../Cover.jsx';
import ComicSheet from '../ComicSheet.jsx';
import { Shelf } from '../Shelf.jsx';
import TabBar from '../TabBar.jsx';
import UploadSheet from '../UploadSheet.jsx';
import { IconBack, IconBook, IconHistory, IconHome, IconPeople, IconPlus } from '../icons.jsx';
import Collection from './Collection.jsx';
import { People, Person, accounts, ago } from './People.jsx';
import { Failed, Log } from './parts.jsx';

const TABS = [
  { id: 'painel', path: '/admin', label: 'Painel', Icon: IconHome },
  { id: 'acervo', path: '/admin/acervo', label: 'Acervo', Icon: IconBook },
  { id: 'usuarios', path: '/admin/usuarios', label: 'Usuários', Icon: IconPeople },
  { id: 'registro', path: '/admin/registro', label: 'Registro', Icon: IconHistory },
];
export const hqs = (n) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'HQ' : 'HQs'}`;

export default function CopyAdmin({ session, route }) {
  const [comics, setComics] = useState(null);
  const [covers, setCovers] = useState({});
  const [error, setError] = useState(null);
  const [reading, setReading] = useState(); // nulo: o banco ainda não tem as funções novas
  const [sheet, setSheet] = useState(null);
  const [upload, setUpload] = useState(null); // { extra, place }
  const [filter, setFilter] = useState({ collection: '', arc: '', issue: '' });

  const load = useCallback(async () => {
    setError(null);
    try {
      const list = await listComics();
      setComics(list);
      coverUrls(list).then(setCovers).catch(() => {});
    } catch (e) { setError(e.offline ? e.message : 'Não deu para carregar o acervo.'); }
  }, []);
  const loadReading = useCallback(() => { api.reading().then(setReading).catch(() => {}); }, []);
  useEffect(() => { load(); loadReading(); }, [load, loadReading]);

  const id = route.match(/^\/admin\/cliente\/([\w-]+)$/)?.[1];
  const view = id ? 'usuarios' : TABS.find((t) => t.path === route)?.id || 'painel';
  useEffect(() => { window.scrollTo(0, 0); setSheet(null); }, [route]);
  const openAcervo = (f) => { setFilter({ collection: '', arc: '', issue: '', ...f }); go('/admin/acervo'); };
  const email = session.user.email;

  const needsComics = view === 'painel' || view === 'acervo';
  let body;
  if (id) body = <Person key={id} id={id} email={email} reading={reading} />;
  else if (view === 'usuarios') body = <People email={email} reading={reading} />;
  else if (view === 'registro') body = <><h1>Registro</h1><p className="muted">O que os administradores mudaram, do mais recente para o mais antigo.</p><Log byDay /></>;
  else if (!comics) body = error ? <Failed text={error} onRetry={load} /> : <p className="muted">Carregando…</p>;
  else if (view === 'acervo') body = <Collection {...{ comics, covers, filter, setFilter }} onOpen={setSheet} onUpload={setUpload} onChanged={load} />;
  else body = <Dashboard {...{ comics, covers, reading, openAcervo }} onOpen={setSheet} onUpload={() => setUpload({})} />;

  return (
    <main className={'library admin copy-admin view-' + view}>
      <header className="topbar">
        <button className="icon-btn" onClick={() => go(id ? '/admin/usuarios' : '/settings')} aria-label="Voltar"><IconBack /></button>
        <span className="topbar-title">{id ? 'Conta' : 'Administração'}</span>
        <TabBar active={view} tabs={TABS} />
        <div className="spacer" />
        {view === 'painel' && <button className="icon-btn solid" onClick={() => setUpload({})} aria-label="Adicionar HQs"><IconPlus /></button>}
      </header>
      {needsComics && comics && error && <div className="banner err">{error}</div>}
      <div className="page">{body}</div>
      {upload && <UploadSheet extra={upload.extra} place={upload.place} onClose={() => setUpload(null)} onUploaded={load} />}
      {sheet && <ComicSheet manage comic={sheet} all={comics || []} covers={covers} onClose={() => setSheet(null)}
        onChanged={(c, gone) => { setSheet(gone ? null : c); load(); }} />}
    </main>
  );
}

function Dashboard({ comics, covers, reading, openAcervo, onOpen, onUpload }) {
  const collections = useMemo(() => collectionsOf(comics), [comics]);
  const todo = useMemo(() => pending(comics), [comics]);
  const latest = comics.slice(0, 12); // listComics já vem da mais nova para a mais antiga
  const bytes = comics.reduce((s, c) => s + (c.file_size || 0), 0);
  const [people, setPeople] = useState(null);
  useEffect(() => { api.clients('', 'todos').then((r) => setPeople(r.rows)).catch(() => {}); }, []);
  const biggest = Math.max(1, ...collections.map((c) => c.items.length));
  return (
    <>
      <section className="acervo-hero">
        <div>
          <h1>{hqs(comics.length)}</h1>
          <p>{formatBytes(bytes)}{collections.length > 0 && ` em ${collections.length} ${collections.length === 1 ? 'coleção' : 'coleções'}`}</p>
          <button className="btn primary" onClick={onUpload}><IconPlus size={18} /> Adicionar HQs</button>
        </div>
        <div className="fan" aria-hidden="true">{latest.slice(0, 3).map((c, i) => <span key={c.id} style={{ '--i': i }}><Cover src={covers[c.id]} title={c.title} /></span>)}</div>
      </section>

      {comics.length > 0 && (
        <section className="part">
          <h2>Para arrumar</h2>
          {todo.length ? (
            <ul className="todo">{todo.map((t) => (
              <li key={t.id}><button onClick={() => openAcervo({ issue: t.id })}><b>{t.items.length}</b><span>{t.items.length === 1 ? t.label.replace('parecem repetidas', 'parece repetida') : t.label}</span><i>Ver</i></button></li>
            ))}</ul>
          ) : <p className="ok">Nada faltando: todas as HQs têm capa, ano, coleção e ordem.</p>}
        </section>
      )}

      {collections.length > 0 && (
        <section className="part">
          <h2>Coleções</h2>
          <ul className="cols">{collections.map((c) => (
            <li key={c.name}><button onClick={() => openAcervo({ collection: c.name })}>
              <span className="cover"><Cover src={covers[c.items[0].id]} lazy /></span>
              <span className="cols-text">
                <strong>{c.name}</strong>
                <small>{hqs(c.items.length)}, {formatBytes(c.bytes)}</small>
                <span className="bar"><i style={{ width: (c.items.length / biggest) * 100 + '%' }} /></span>
              </span>
            </button></li>
          ))}</ul>
        </section>
      )}

      {people && (
        <section className="part">
          <div className="part-head"><h2>Usuários</h2><button className="more" onClick={() => go('/admin/usuarios')}>Ver todos</button></div>
          <p className="muted">{accounts(people)}</p>
          <ul className="admin-list">{people.slice(0, 4).map((p) => (
            <li key={p.user_id}><button onClick={() => go('/admin/cliente/' + p.user_id)}>
              <strong>{p.email}</strong>
              <span className="muted small">{reading?.[p.user_id]?.ultima ? `Leu ${ago(reading[p.user_id].ultima)}` : p.last_sign_in_at ? `Entrou ${ago(p.last_sign_in_at)}` : 'Nunca entrou'}</span>
            </button></li>
          ))}</ul>
        </section>
      )}

      {latest.length > 0 && (
        <Shelf title="Adicionadas por último" className="bleed">
          {latest.map((c) => (
            <button key={c.id} className="card" onClick={() => onOpen(c)}>
              <span className="cover"><Cover src={covers[c.id]} title={c.title} lazy /></span>
              <span className="card-text"><span className="card-title">{c.title}</span><span className="card-sub">{api.fmtDay(c.created_at)}</span></span>
            </button>
          ))}
        </Shelf>
      )}
    </>
  );
}
