import { useEffect, useMemo, useState, useCallback } from 'react';
import { listComics, localComics, coverUrls, canUpload } from '../lib/library.js';
import { refreshSaved, useSaved } from '../lib/downloads.js';
import { arcOf, seriesItems, seriesOf } from '../lib/groups.js';
import { useOnline } from '../lib/online.js';
import { useLongPress } from '../lib/useLongPress.js';
import { naturalCompare } from '../lib/natural.js';
import { byReadingOrder, comicLabel, comicPlace } from '../lib/order.js';
import { go } from '../App.jsx';
import ComicCard from './ComicCard.jsx';
import UploadSheet from './UploadSheet.jsx';
import ComicSheet from './ComicSheet.jsx';
import Cover from './Cover.jsx';
import { DownloadBar, DownloadRow, FolderSheet } from './Downloads.jsx';
import { IconPlus, IconSearch, IconGear, IconBack, IconBook, IconMore } from './icons.jsx';

const FILTERS = [
  { id: 'all', label: 'Estante' },
  { id: 'reading', label: 'Lendo' },
  { id: 'unread', label: 'Não lidas' },
  { id: 'done', label: 'Lidas' },
  { id: 'fav', label: 'Favoritas' },
  { id: 'down', label: 'Baixadas' },
  { id: 'series', label: 'Por série' },
];
const EMPTY = {
  reading: 'Nenhuma HQ em andamento. Abra uma HQ e ela aparece aqui.',
  unread: 'Você já começou todas as HQs da estante.',
  done: 'Nenhuma HQ lida até o fim ainda.',
  fav: 'Nenhuma favorita. Segure uma capa e toque em Favoritar.',
  down: 'Nenhuma HQ baixada. Segure uma capa ou uma pasta para baixar e ler sem internet.',
  all: 'Nenhuma HQ.',
};
const SORTS = { recent: 'Recentes', title: 'Título', series: 'Série e número', last: 'Lidas por último' };
const enc = encodeURIComponent;

export default function Library({ route }) {
  const [comics, setComics] = useState(null);
  const [covers, setCovers] = useState({});
  const offline = useSaved();
  const online = useOnline();
  const [cut, setCut] = useState(false); // tem rede, mas o servidor não respondeu
  const away = !online || cut;
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(() => sessionStorage.getItem('lib.filter') || 'all');
  const [sort, setSort] = useState(() => localStorage.getItem('lib.sort') || 'recent');
  const [showUpload, setShowUpload] = useState(false);
  const [canAdd, setCanAdd] = useState(false);
  useEffect(() => { canUpload().then(setCanAdd); }, [online]);
  const [sheet, setSheet] = useState(null);
  const [folder, setFolder] = useState(null); // pasta segurada: {name, label, items, open}

  // rotas: /c/<coleção>, /c/<coleção>/<fase>, /series/<série>
  const parts = route.split('/').filter(Boolean).map(decodeURIComponent);
  const view = parts[0] === 'c' ? (parts.length >= 3 ? 'arc' : 'collection') : parts[0] === 'series' ? 'series' : 'home';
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
  useEffect(() => { window.scrollTo(0, 0); }, [route]);
  // título grande no topo da coleção; o título da barra só aparece depois de rolar
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 150);
    on();
    addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, [route]);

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

  const loose = useMemo(() => all.filter((c) => !c.collection), [all]);

  const continueReading = useMemo(() => all
    .filter((c) => c.last_read_at && !c.finished)
    .sort((a, b) => b.last_read_at.localeCompare(a.last_read_at))
    .slice(0, 12), [all]);

  // ---------- listas planas (filtros e busca) ----------
  const flat = useMemo(() => {
    const q = query.trim().toLowerCase();
    let l = all.filter((c) => !q || [c.title, c.series, c.collection, c.arc].some((t) => t?.toLowerCase().includes(q)));
    if (filter === 'reading') l = l.filter((c) => c.current_page > 0 && !c.finished);
    else if (filter === 'unread') l = l.filter((c) => !c.current_page && !c.finished);
    else if (filter === 'done') l = l.filter((c) => c.finished);
    else if (filter === 'fav') l = l.filter((c) => c.favorite);
    else if (filter === 'down') l = l.filter((c) => offline.has(c.id));
    const by = {
      recent: (a, b) => b.created_at.localeCompare(a.created_at),
      title: (a, b) => naturalCompare(a.title, b.title),
      series: (a, b) => naturalCompare(a.series || a.title, b.series || b.title) || naturalCompare(a.issue || '', b.issue || ''),
      last: (a, b) => (b.last_read_at || '').localeCompare(a.last_read_at || ''),
    }[sort];
    return [...l].sort(by);
  }, [all, query, filter, sort, filter === 'down' && offline]);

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
  const back = view === 'arc' ? '/c/' + enc(colName) : '/';
  const heading = view === 'arc' ? arcName : view === 'collection' ? colName : view === 'series' ? seriesName : null;

  const header = (
    <header className="topbar">
      {view !== 'home' ? (
        <button className="icon-btn" onClick={() => go(back)} aria-label="Voltar"><IconBack /></button>
      ) : <h1 className="brand"><img src="logo.svg" alt="HQverso" /></h1>}
      {heading && (
        <div className={'topbar-heading' + (view === 'collection' && !scrolled ? ' faded' : '')}>
          {view === 'arc' && <small>{colName}</small>}
          <h2 className="topbar-title">{heading}</h2>
        </div>
      )}
      <div className="spacer" />
      {view === 'home' && <button className="icon-btn" onClick={() => go('/settings')} aria-label="Configurações"><IconGear /></button>}
      {view === 'home' && canAdd && <button className="btn primary small" onClick={() => setShowUpload(true)}><IconPlus size={18} /> Adicionar</button>}
    </header>
  );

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
        {canAdd && <p className="muted">Adicione HQs em CBZ, CBR, CB7, CBT ou PDF. A capa e as páginas são lidas automaticamente.</p>}
        {canAdd && <button className="btn primary" onClick={() => setShowUpload(true)}><IconPlus size={18} /> Adicionar HQs</button>}
      </div>
    );
  } else if (view === 'collection') {
    const col = collections.find((c) => c.name === colName);
    const items = col?.items || [];
    const arcs = arcsOf(items);
    const next = items.find((c) => !c.finished);
    body = (
      <>
        <CollectionHero name={colName} items={items} arcs={arcs.length} covers={covers} next={next} />
        {items.length > 1 && <div className="dl-page"><DownloadRow label="a coleção inteira" items={items} /></div>}
        <section>
          <div className="section-head"><h3>Fases</h3><span className="muted small">{arcs.length} fases · {items.length} HQs</span></div>
          <div className="folder-list">
            {arcs.map((a, i) => (
              <FolderRow key={a.name} index={i + 1} name={a.name} items={a.items} covers={covers}
                onOpen={() => go('/c/' + enc(colName) + '/' + enc(a.name))}
                onHold={() => setFolder({ name: a.name, label: 'a fase inteira', items: a.items, open: '/c/' + enc(colName) + '/' + enc(a.name) })} />
            ))}
          </div>
        </section>
      </>
    );
  } else if (view === 'arc') {
    const items = (collections.find((c) => c.name === colName)?.items || []).filter((c) => arcOf(c) === arcName);
    const next = items.find((c) => !c.finished);
    body = (
      <section>
        <div className="section-head">
          <h3>{items.length} HQs na ordem de leitura</h3>
          {next && <button className="btn primary small" onClick={() => go('/read/' + next.id)}>{next.current_page > 0 ? 'Continuar' : 'Ler'}</button>}
        </div>
        {items.length > 1 && <div className="dl-page"><DownloadRow label="a fase inteira" items={items} /></div>}
        <div className="grid">
          {items.map((c, i) => <ComicCard key={c.id} {...cardProps(c, { position: i + 1 })} />)}
        </div>
      </section>
    );
  } else if (view === 'series') {
    const items = seriesItems(all, seriesName);
    body = (
      <section>
        <div className="section-head"><h3>{items.length} {items.length === 1 ? 'edição' : 'edições'}</h3></div>
        {items.length > 1 && <div className="dl-page"><DownloadRow label="a série inteira" items={items} /></div>}
        <div className="grid">{items.map((c) => <ComicCard key={c.id} {...cardProps(c)} />)}</div>
      </section>
    );
  } else {
    const showHome = filter === 'all' && !query.trim();
    body = (
      <>
        <div className="lib-controls">
          <label className="search">
            <IconSearch size={18} />
            <input placeholder="Buscar título, série ou coleção" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="chips">
            {FILTERS.map((f) => (
              <button key={f.id} className={'chip' + (filter === f.id ? ' on' : '')} onClick={() => setFilter(f.id)}>{f.label}</button>
            ))}
          </div>
        </div>

        {showHome ? (
          <>
            {continueReading.length > 0 && (
              <ContinueHero comic={continueReading[0]} cover={covers[continueReading[0].id]} onMenu={() => setSheet(continueReading[0])} />
            )}
            {continueReading.length > 1 && (
              <section className="shelf">
                <h3>Também em andamento</h3>
                <div className="shelf-row">
                  {continueReading.slice(1).map((c) => <ComicCard key={c.id} {...cardProps(c, { compact: true })} />)}
                </div>
              </section>
            )}
            {collections.length > 0 && (
              <section>
                <div className="section-head"><h3>Coleções</h3></div>
                <div className="folder-list">
                  {collections.map((col) => (
                    <FolderRow key={col.name} name={col.name} items={col.items} covers={covers} big
                      sub={`${arcsOf(col.items).length} fases · ${col.items.length} HQs`}
                      onOpen={() => go('/c/' + enc(col.name))}
                      onHold={() => setFolder({ name: col.name, label: 'a coleção inteira', items: col.items, open: '/c/' + enc(col.name) })} />
                  ))}
                </div>
              </section>
            )}
            {loose.length > 0 && (
              <section>
                <div className="section-head"><h3>{collections.length ? 'Outras HQs' : 'Todas as HQs'}</h3></div>
                <div className="grid">{[...loose].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((c) => <ComicCard key={c.id} {...cardProps(c)} />)}</div>
              </section>
            )}
          </>
        ) : filter === 'series' && !query.trim() ? (
          <div className="folder-list">
            {seriesGroups.map((g) => (
              <FolderRow key={g.name} name={g.name} items={g.items} covers={covers}
                sub={`${g.items.length} ${g.items.length === 1 ? 'edição' : 'edições'}`}
                onOpen={() => go('/series/' + enc(g.name))}
                onHold={() => setFolder({ name: g.name, label: 'a série inteira', items: g.items, open: '/series/' + enc(g.name) })} />
            ))}
          </div>
        ) : (
          <section>
            <div className="section-head">
              <h3>{query.trim() ? `${flat.length} ${flat.length === 1 ? 'resultado' : 'resultados'}` : FILTERS.find((f) => f.id === filter)?.label}</h3>
              <select className="sort" value={sort} onChange={(e) => setSort(e.target.value)}>
                {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            {flat.length === 0 ? <p className="muted pad">{query.trim() ? `Nenhuma HQ com "${query.trim()}" no título, série ou coleção.` : EMPTY[filter]}</p> : (
              <div className="grid">{flat.map((c) => <ComicCard key={c.id} {...cardProps(c, { showPlace: true })} />)}</div>
            )}
          </section>
        )}
      </>
    );
  }

  return (
    <main className="library">
      {header}
      {error && <div className="banner err">Não consegui atualizar a estante: {error}</div>}
      {away && all.length > 0 && <div className="banner info">Você está sem internet. {offline.size ? 'As HQs baixadas abrem normalmente.' : 'Nenhuma HQ foi baixada neste aparelho.'}</div>}
      {body}
      {showUpload && <UploadSheet onClose={() => setShowUpload(false)} onUploaded={(c) => { setComics((l) => [c, ...(l || [])]); coverUrls([c]).then((u) => setCovers((o) => ({ ...o, ...u }))); }} />}
      {sheet && <ComicSheet comic={sheet} all={all} cover={covers[sheet.id]} onClose={() => setSheet(null)} onChanged={onChanged} />}
      {folder && <FolderSheet folder={folder} onClose={() => setFolder(null)} />}
      <DownloadBar comics={all} />
    </main>
  );
}

// Linha de pasta: capas empilhadas, nome completo, contagem e progresso
function FolderRow({ name, items, covers, onOpen, onHold, index, sub, big }) {
  const press = useLongPress(onHold, onOpen);
  const saved = useSaved();
  const have = items.filter((c) => saved.has(c.id)).length;
  const read = items.filter((c) => c.finished).length;
  const pct = items.length ? Math.round((read / items.length) * 100) : 0;
  const preview = items.slice(0, 3);
  return (
    <button className={'folder' + (big ? ' big' : '')} {...press}>
      <div className="folder-covers">
        {preview.map((c, i) => (
          <div key={c.id} className="fc" style={{ '--i': i }}>
            <Cover src={covers[c.id]} lazy />
          </div>
        ))}
      </div>
      <div className="folder-info">
        {index != null && <span className="folder-index">Fase {index}</span>}
        <div className="folder-name">{name}</div>
        <div className="muted small">{sub || `${items.length} HQs`}{read ? ` · ${read} lidas` : ''}{have ? ` · ${have === items.length ? 'baixada' : `${have} no aparelho`}` : ''}</div>
        <div className="folder-bar"><i style={{ width: pct + '%' }} /></div>
      </div>
      <span className="folder-chev">›</span>
    </button>
  );
}

function CollectionHero({ name, items, arcs, covers, next }) {
  const read = items.filter((c) => c.finished).length;
  const pct = items.length ? Math.round((read / items.length) * 100) : 0;
  const bg = covers[(next || items[0])?.id];
  return (
    <div className="hero">
      {bg && <div className="hero-bg" style={{ backgroundImage: `url(${bg})` }} />}
      <div className="hero-top">
        <div className="hero-covers">
          {items.slice(0, 4).map((c, i) => (
            <div key={c.id} className="hc" style={{ '--i': i }}><Cover src={covers[c.id]} /></div>
          ))}
        </div>
        <div className="hero-info">
          <h1>{name}</h1>
          <div className="stats">
            <div><b>{read}</b><span>lidas</span></div>
            <div><b>{items.length - read}</b><span>faltam</span></div>
            <div><b>{arcs}</b><span>fases</span></div>
          </div>
        </div>
      </div>
      <div className="hero-progress"><i style={{ width: pct + '%' }} /><span>{pct}% concluída</span></div>
      {next && (
        <button className="btn primary block hero-cta" onClick={() => go('/read/' + next.id)}>
          <span>{next.current_page > 0 ? 'Continuar' : read ? 'Ler a próxima' : 'Começar'}</span>
          <small>{comicLabel(next)}{next.arc ? ` · ${next.arc}` : ''}</small>
        </button>
      )}
    </div>
  );
}

// Destaque do início: a HQ lida por último, com um botão grande para voltar a ela
function ContinueHero({ comic, cover, onMenu }) {
  const pct = comic.page_count ? Math.round(((comic.current_page + 1) / comic.page_count) * 100) : 0;
  const place = comicPlace(comic);
  return (
    <section className="continue">
      {cover && <div className="hero-bg" style={{ backgroundImage: `url(${cover})` }} />}
      <button className="continue-cover" onClick={() => go('/read/' + comic.id)} onContextMenu={(e) => { e.preventDefault(); onMenu(); }} aria-label={`Continuar ${comic.title}`}>
        <Cover src={cover} title={comic.title} />
      </button>
      <div className="continue-info">
        <span className="hero-kicker">Continuar lendo</span>
        <h2>{comic.title}</h2>
        {place && <div className="continue-place">{place}</div>}
        <div className="continue-bar"><i style={{ width: pct + '%' }} /></div>
        <div className="muted small">Página {comic.current_page + 1} de {comic.page_count || '?'} · {pct}%</div>
        <div className="continue-actions">
          <button className="btn primary small continue-btn" onClick={() => go('/read/' + comic.id)}>Continuar</button>
          <button className="icon-btn" onClick={onMenu} aria-label="Opções"><IconMore /></button>
        </div>
      </div>
    </section>
  );
}
