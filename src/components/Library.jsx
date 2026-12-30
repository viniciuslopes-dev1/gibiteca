import { useEffect, useMemo, useState, useCallback } from 'react';
import { listComics, localComics, coverUrls, canUpload } from '../lib/library.js';
import { refreshSaved, useSaved } from '../lib/downloads.js';
import { arcOf, seriesItems, seriesOf } from '../lib/groups.js';
import { byDay } from '../lib/history.js';
import { useOnline } from '../lib/online.js';
import { naturalCompare } from '../lib/natural.js';
import { byReadingOrder, comicPlace } from '../lib/order.js';
import { mustPay } from '../lib/pass.js';
import { go } from '../App.jsx';
import ComicCard from './ComicCard.jsx';
import UploadSheet from './UploadSheet.jsx';
import ComicSheet from './ComicSheet.jsx';
import Cover from './Cover.jsx';
import Home from './Home.jsx';
import TabBar, { TABS } from './TabBar.jsx';
import { ArtHeader, Backdrop, ReadCount, Stack } from './Shelf.jsx';
import { DownloadBar, DownloadRow, FolderSheet } from './Downloads.jsx';
import { IconPlus, IconSearch, IconGear, IconBack, IconBook } from './icons.jsx';

const FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'unread', label: 'Não lidas' },
  { id: 'reading', label: 'Lendo' },
  { id: 'done', label: 'Lidas' },
  { id: 'series', label: 'Séries' },
];
const EMPTY = {
  reading: 'Nenhuma HQ em andamento. Abra uma HQ e ela aparece aqui.',
  unread: 'Você já começou todas as HQs da estante.',
  done: 'Nenhuma HQ lida até o fim ainda.',
  all: 'Nenhuma HQ.',
};
const SORTS = { recent: 'Recentes', title: 'Título', series: 'Série e número', last: 'Lidas por último' };
const enc = encodeURIComponent;

export default function Library({ route, guest }) {
  const [comics, setComics] = useState(null);
  const [covers, setCovers] = useState({});
  const offline = useSaved();
  const online = useOnline();
  const [cut, setCut] = useState(false); // tem rede, mas o servidor não respondeu
  const away = !online || cut;
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(() => { const f = sessionStorage.getItem('lib.filter'); return FILTERS.some((x) => x.id === f) ? f : 'all'; });
  const [sort, setSort] = useState(() => localStorage.getItem('lib.sort') || 'recent');
  const [showUpload, setShowUpload] = useState(false);
  const [canAdd, setCanAdd] = useState(false);
  useEffect(() => { canUpload().then(setCanAdd); }, [online]);
  const add = () => { if (!mustPay()) setShowUpload(true); };
  const [sheet, setSheet] = useState(null);
  const [showRead, setShowRead] = useState(false); // fase e série começam na próxima, com as lidas recolhidas
  const [folder, setFolder] = useState(null); // pasta segurada: {name, label, items, open}

  // rotas: /c/<coleção>, /c/<coleção>/<fase>, /series/<série> e as abas (TabBar.jsx)
  const parts = route.split('/').filter(Boolean).map(decodeURIComponent);
  const view = parts[0] === 'c' ? (parts.length >= 3 ? 'arc' : 'collection') : parts[0] === 'series' ? 'series' : TABS.some((t) => t.id === parts[0]) ? parts[0] : 'home';
  const inside = view === 'collection' || view === 'arc' || view === 'series';
  const colName = view === 'collection' || view === 'arc' ? parts[1] : null;
  const arcName = view === 'arc' ? parts[2] : null;
  const seriesName = view === 'series' ? parts[1] : null;

  const load = useCallback(async () => {
    refreshSaved();
    // primeiro a estante guardada no aparelho, depois a do servidor por cima
    const saved = await localComics().catch(() => null);
    if (saved) {
      setComics(saved);
      coverUrls(saved, { local: true }).then((u) => setCovers((o) => ({ ...u, ...o })));
    }
    try {
      const list = await listComics();
      setComics(list);
      setError(null);
      setCut(false);
      coverUrls(list).then(setCovers).catch(() => {});
    } catch (e) {
      const network = e.offline || /fetch|network|load failed/i.test(e.message || '');
      setCut(network);
      setError(network ? null : e.message);
      setComics((c) => c || []);
    }
  }, []);
  useEffect(() => { load(); }, [load, online]);
  // servidor sem resposta: tenta de novo ao voltar para o app
  useEffect(() => {
    if (!cut) return;
    const on = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', on);
    const t = setInterval(on, 30_000);
    return () => { document.removeEventListener('visibilitychange', on); clearInterval(t); };
  }, [cut, load]);
  useEffect(() => { sessionStorage.setItem('lib.filter', filter); }, [filter]);
  useEffect(() => { localStorage.setItem('lib.sort', sort); }, [sort]);
  useEffect(() => { window.scrollTo(0, 0); setSheet(null); setFolder(null); setShowRead(false); }, [route]);
  // o título da barra aparece quando o título grande chega nela
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => {
      const h1 = document.querySelector('.art h1');
      setScrolled(!!h1 && h1.getBoundingClientRect().top < document.querySelector('.topbar').offsetHeight);
    };
    on();
    addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, [route, comics === null]);

  const onChanged = (c, removed) => {
    setComics((list) => removed ? list.filter((x) => x.id !== c.id) : list.map((x) => (x.id === c.id ? c : x)));
    if (removed) setSheet(null); else setSheet((s) => (s ? c : s));
  };

  const all = comics || [];
  const cardProps = (c, extra = {}) => ({ comic: c, cover: covers[c.id], offline: offline.has(c.id), away: away && !offline.has(c.id), onMenu: () => setSheet(c), ...extra });

  // ---------- coleções e fases ----------
  const collections = useMemo(() => {
    const m = new Map();
    for (const c of all) {
      if (!c.collection) continue;
      if (!m.has(c.collection)) m.set(c.collection, []);
      m.get(c.collection).push(c);
    }
    return [...m.entries()].map(([name, items]) => ({ name, items: items.sort(byReadingOrder) })).sort((a, b) => naturalCompare(a.name, b.name));
  }, [all]);

  const arcsOf = (items) => {
    const m = new Map();
    for (const c of items) {
      const k = arcOf(c);
      if (!m.has(k)) m.set(k, { name: k, order: c.arc_order ?? 1e9, items: [] });
      m.get(k).items.push(c);
    }
    return [...m.values()].sort((a, b) => a.order - b.order || naturalCompare(a.name, b.name));
  };

  // ---------- listas planas (filtros e busca) ----------
  const flat = useMemo(() => {
    const q = query.trim().toLowerCase();
    let l = all.filter((c) => !q || [c.title, c.series, c.collection, c.arc].some((t) => t?.toLowerCase().includes(q)));
    if (filter === 'reading') l = l.filter((c) => c.current_page > 0 && !c.finished);
    else if (filter === 'unread') l = l.filter((c) => !c.current_page && !c.finished);
    else if (filter === 'done') l = l.filter((c) => c.finished);
    const by = {
      recent: (a, b) => b.created_at.localeCompare(a.created_at),
      title: (a, b) => naturalCompare(a.title, b.title),
      series: (a, b) => naturalCompare(a.series || a.title, b.series || b.title) || naturalCompare(a.issue || '', b.issue || ''),
      last: (a, b) => (b.last_read_at || '').localeCompare(a.last_read_at || ''),
    }[sort];
    return [...l].sort(by);
  }, [all, query, filter, sort]);

  const seriesGroups = useMemo(() => {
    const m = new Map();
    for (const c of all) {
      const k = seriesOf(c);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(c);
    }
    return [...m.entries()]
      .map(([name, items]) => ({ name, items: items.sort((a, b) => naturalCompare(a.issue || '', b.issue || '')) }))
      .sort((a, b) => naturalCompare(a.name, b.name));
  }, [all]);

  // ---------- cabeçalho ----------
  const back = view === 'arc' ? '/c/' + enc(colName) : view === 'series' ? '/busca' : '/';
  const heading = view === 'arc' ? arcName : view === 'collection' ? colName : view === 'series' ? seriesName : null;

  const header = (
    <header className={'topbar' + (inside && !scrolled ? ' clear' : '')}>
      {inside
        ? <button className="icon-btn" onClick={() => go(back)} aria-label="Voltar"><IconBack /></button>
        : <button className="brand" onClick={() => go('/')} aria-label="HQverso, ir para o início"><img src="logo.svg" alt="" /></button>}
      {inside && <span className="topbar-title" aria-hidden="true">{heading}</span>}
      <TabBar active={view === 'series' ? 'busca' : inside ? 'home' : view} />
      <div className="spacer" />
      {!inside && canAdd && <button className="icon-btn solid" onClick={add} aria-label="Adicionar HQs"><IconPlus /></button>}
      {!inside && (guest ? <button className="btn small" onClick={() => go('/entrar')}>Entrar</button>
        : <button className="icon-btn" onClick={() => go('/settings')} aria-label="Configurações"><IconGear /></button>)}
    </header>
  );
  const grid = (items, extra) => <div className="grid">{items.map((c, i) => <ComicCard key={c.id} {...cardProps(c, extra?.(i))} />)}</div>;
  const readButton = (next, items) => next && (
    <button className="btn primary" onClick={() => go('/read/' + next.id)}>
      {next.current_page > 0 ? 'Continuar' : items.some((c) => c.finished) ? 'Ler a próxima' : 'Começar a ler'}
    </button>
  );
  const page = (title, content) => <div className="page"><h1>{title}</h1>{content}</div>;
  const empty = (title, text) => <div className="empty"><h2>{title}</h2><p>{text}</p></div>;

  let body;
  if (comics === null) {
    body = <div className="grid">{Array.from({ length: 9 }, (_, i) => <div key={i} className="card skeleton"><div className="cover" /></div>)}</div>;
  } else if (comics.length === 0 && away) {
    body = (
      <div className="empty">
        <IconBook size={56} />
        <h2>Sem internet</h2>
        <p className="muted">Conecte-se uma vez para carregar a estante. Depois ela abre sem internet, com as HQs que você baixar.</p>
      </div>
    );
  } else if (comics.length === 0) {
    body = (
      <div className="empty">
        <IconBook size={56} />
        <h2>Sua estante está vazia</h2>
        <p className="muted">{canAdd ? 'Adicione HQs em CBZ, CBR, CB7, CBT ou PDF. A capa e as páginas são lidas automaticamente.' : 'As HQs aparecem aqui quando o administrador as adicionar.'}</p>
        {canAdd && <button className="btn primary" onClick={add}><IconPlus size={18} /> Adicionar HQs</button>}
      </div>
    );
  } else if (inside) {
    const items = view === 'series' ? seriesItems(all, seriesName)
      : (collections.find((c) => c.name === colName)?.items || []).filter((c) => view === 'collection' || arcOf(c) === arcName);
    const next = items.find((c) => !c.finished);
    const arcs = view === 'collection' ? arcsOf(items) : [];
    const before = view === 'collection' ? 0 : items.indexOf(next); // lidas antes da próxima
    const skip = before >= 3 && !showRead ? before : 0;
    body = (
      <>
        <Backdrop cover={covers[(next || items[0])?.id]} />
        <ArtHeader title={heading} place={view === 'arc' ? colName : null}>
          <ReadCount items={items} />
          {next && <p className="art-next">{next.current_page > 0 ? 'Você parou em' : 'A próxima é'} <b>{next.title}</b></p>}
          {readButton(next, items)}
        </ArtHeader>
        {items.length > 1 && <div className="dl-page"><DownloadRow label={{ collection: 'a coleção inteira', arc: 'a fase inteira', series: 'a série inteira' }[view]} items={items} /></div>}
        <section className="shelf">
          <div className="shelf-head">
            <h2>{view === 'collection' ? 'Fases' : view === 'arc' ? 'Na ordem de leitura' : 'Edições'}</h2>
            {before >= 3 && <button className="more" aria-expanded={showRead} onClick={() => setShowRead(!showRead)}>{showRead ? 'Esconder lidas' : `Ver ${before} lidas`}</button>}
          </div>
          {view === 'collection' ? (
            <div className="grid stacks-grid">
              {arcs.map((a, i) => {
                const open = '/c/' + enc(colName) + '/' + enc(a.name);
                return <Stack key={a.name} position={i + 1} name={a.name} items={a.items} covers={covers} onOpen={() => go(open)}
                  onHold={() => setFolder({ name: a.name, label: 'a fase inteira', items: a.items, open })} />;
              })}
            </div>
          ) : grid(items.slice(skip), view === 'arc' ? (i) => ({ position: skip + i + 1 }) : undefined)}
        </section>
      </>
    );
  } else if (view === 'busca') {
    const q = query.trim();
    body = page('Busca', (
      <>
        <label className="search">
          <IconSearch size={20} />
          <input type="search" enterKeyHint="search" placeholder="Título, série ou coleção" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="filters">
          {FILTERS.map((f) => <button key={f.id} className={filter === f.id ? 'on' : ''} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}</button>)}
        </div>
        {filter === 'series' && !q ? (
          <div className="grid stacks-grid">
            {seriesGroups.map((g) => {
              const open = '/series/' + enc(g.name);
              return <Stack key={g.name} name={g.name} items={g.items} covers={covers} onOpen={() => go(open)}
                onHold={() => setFolder({ name: g.name, label: 'a série inteira', items: g.items, open })} />;
            })}
          </div>
        ) : (
          <>
            <div className="list-head">
              <span>{flat.length} {flat.length === 1 ? 'HQ' : 'HQs'}</span>
              <select className="sort" aria-label="Ordenar por" value={sort} onChange={(e) => setSort(e.target.value)}>
                {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            {flat.length ? grid(flat, () => ({ showPlace: true })) : <p className="muted">{q ? `Nenhuma HQ com "${q}" no título, série ou coleção.` : EMPTY[filter]}</p>}
          </>
        )}
      </>
    ));
  } else if (view === 'historico') {
    const days = byDay(all);
    body = page('Histórico', days.length ? days.map((d) => (
      <section key={d.name} className="day">
        <h2>{d.name}</h2>
        {d.items.map((c) => <HistoryRow key={c.id} comic={c} cover={covers[c.id]} onOpen={() => setSheet(c)} />)}
      </section>
    )) : empty('Nada lido ainda', 'As HQs que você abrir ficam aqui, da mais recente para a mais antiga.'));
  } else if (view === 'baixadas') {
    const items = all.filter((c) => offline.has(c.id)).sort((a, b) => naturalCompare(a.title, b.title));
    body = page('Baixadas', items.length ? (
      <>
        <div className="dl-list"><DownloadRow label={items.length === 1 ? 'a HQ' : `${items.length} HQs`} items={items} /></div>
        {grid(items)}
      </>
    ) : empty('Nenhuma HQ neste aparelho', 'Abra uma HQ, fase ou coleção e toque em baixar para ler sem internet.'));
  } else if (view === 'favoritas') {
    const items = all.filter((c) => c.favorite).sort((a, b) => naturalCompare(a.title, b.title));
    body = page('Favoritas', items.length ? grid(items, () => ({ showPlace: true })) : empty('Nenhuma favorita', 'Abra os detalhes de uma HQ e toque na estrela.'));
  } else {
    body = <Home all={all} collections={collections} covers={covers} cardProps={cardProps} onMenu={setSheet} onHold={setFolder} />;
  }

  return (
    <main className={'library view-' + view}>
      {header}
      {error && <div className="banner err">Não consegui atualizar a estante: {error}</div>}
      {away && all.length > 0 && <div className="banner info">Você está sem internet. {offline.size ? 'As HQs baixadas abrem normalmente.' : 'Nenhuma HQ foi baixada neste aparelho.'}</div>}
      {body}
      {showUpload && <UploadSheet onClose={() => setShowUpload(false)} onUploaded={(c) => { setComics((l) => [c, ...(l || [])]); coverUrls([c]).then((u) => setCovers((o) => ({ ...o, ...u }))); }} />}
      {sheet && <ComicSheet comic={sheet} all={all} covers={covers} cardProps={cardProps} away={away && !offline.has(sheet.id)} onClose={() => setSheet(null)} onChanged={onChanged} />}
      {folder && <FolderSheet folder={folder} covers={covers} onClose={() => setFolder(null)} />}
      <DownloadBar comics={all} />
    </main>
  );
}

function HistoryRow({ comic, cover, onOpen }) {
  const place = comicPlace(comic);
  return (
    <div className="history">
      <button className="history-open" onClick={onOpen}>
        <span className="cover"><Cover src={cover} lazy /></span>
        <span className="card-text">
          <span className="card-title">{comic.title}</span>
          {place && <span className="card-sub">{place}</span>}
          <span className="card-sub">{comic.finished ? 'Lida' : `Página ${comic.current_page + 1} de ${comic.page_count || '?'}`}</span>
        </span>
      </button>
      {!comic.finished && <button className="btn small" onClick={() => go('/read/' + comic.id)}>Continuar</button>}
    </div>
  );
}
