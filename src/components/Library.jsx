import { useEffect, useMemo, useState, useCallback } from 'react';
import { listComics, coverUrls } from '../lib/library.js';
import { cachedIds } from '../lib/cache.js';
import { naturalCompare } from '../lib/natural.js';
import { go } from '../App.jsx';
import ComicCard from './ComicCard.jsx';
import UploadSheet from './UploadSheet.jsx';
import ComicSheet from './ComicSheet.jsx';
import { IconPlus, IconSearch, IconGear, IconBack, IconBook } from './icons.jsx';

const FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'series', label: 'Séries' },
  { id: 'reading', label: 'Lendo' },
  { id: 'unread', label: 'Não lidas' },
  { id: 'done', label: 'Lidas' },
  { id: 'fav', label: 'Favoritas' },
];
const SORTS = { recent: 'Recentes', title: 'Título', series: 'Série e número', last: 'Lidas por último' };

export default function Library({ route }) {
  const [comics, setComics] = useState(null);
  const [covers, setCovers] = useState({});
  const [offline, setOffline] = useState(new Set());
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(() => sessionStorage.getItem('lib.filter') || 'all');
  const [sort, setSort] = useState(() => localStorage.getItem('lib.sort') || 'recent');
  const [showUpload, setShowUpload] = useState(false);
  const [sheet, setSheet] = useState(null);
  const seriesRoute = route.match(/^\/series\/(.+)$/);
  const openSeries = seriesRoute ? decodeURIComponent(seriesRoute[1]) : null;

  const load = useCallback(async () => {
    try {
      const list = await listComics();
      setComics(list);
      setError(null);
      coverUrls(list).then(setCovers).catch(() => {});
      cachedIds().then((ids) => setOffline(new Set(ids))).catch(() => {});
    } catch (e) { setError(e.message); setComics((c) => c || []); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { sessionStorage.setItem('lib.filter', filter); }, [filter]);
  useEffect(() => { localStorage.setItem('lib.sort', sort); }, [sort]);

  const onChanged = (c, removed) => {
    setComics((list) => removed ? list.filter((x) => x.id !== c.id) : list.map((x) => (x.id === c.id ? c : x)));
    if (removed) setSheet(null); else setSheet((s) => (s ? c : s));
  };

  const sorted = useMemo(() => {
    if (!comics) return [];
    const q = query.trim().toLowerCase();
    let l = comics.filter((c) => !q || [c.title, c.series].some((t) => t?.toLowerCase().includes(q)));
    if (openSeries) l = l.filter((c) => (c.series || c.title) === openSeries);
    else if (filter === 'reading') l = l.filter((c) => c.current_page > 0 && !c.finished);
    else if (filter === 'unread') l = l.filter((c) => !c.current_page && !c.finished);
    else if (filter === 'done') l = l.filter((c) => c.finished);
    else if (filter === 'fav') l = l.filter((c) => c.favorite);
    const by = {
      recent: (a, b) => b.created_at.localeCompare(a.created_at),
      title: (a, b) => naturalCompare(a.title, b.title),
      series: (a, b) => naturalCompare(a.series || a.title, b.series || b.title) || naturalCompare(a.issue || '', b.issue || ''),
      last: (a, b) => (b.last_read_at || '').localeCompare(a.last_read_at || ''),
    }[openSeries ? 'series' : sort];
    return [...l].sort(by);
  }, [comics, query, filter, sort, openSeries]);

  const continueReading = useMemo(() => (comics || [])
    .filter((c) => c.last_read_at && !c.finished)
    .sort((a, b) => b.last_read_at.localeCompare(a.last_read_at))
    .slice(0, 12), [comics]);

  const seriesGroups = useMemo(() => {
    const m = new Map();
    for (const c of sorted) {
      const k = c.series || c.title;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(c);
    }
    return [...m.entries()]
      .map(([name, items]) => ({ name, items: items.sort((a, b) => naturalCompare(a.issue || '', b.issue || '')) }))
      .sort((a, b) => naturalCompare(a.name, b.name));
  }, [sorted]);

  const showSeries = filter === 'series' && !openSeries;

  return (
    <div className="library">
      <header className="topbar">
        {openSeries ? (
          <button className="icon-btn" onClick={() => go('/')} aria-label="Voltar"><IconBack /></button>
        ) : <div className="brand"><img src="icons/icon-192.png" alt="" /><span>Gibiteca</span></div>}
        {openSeries && <h2 className="topbar-title">{openSeries}</h2>}
        <div className="spacer" />
        <button className="icon-btn" onClick={() => go('/settings')} aria-label="Configurações"><IconGear /></button>
        <button className="btn primary small" onClick={() => setShowUpload(true)}><IconPlus size={18} /> Adicionar</button>
      </header>

      {!openSeries && (
        <div className="lib-controls">
          <label className="search">
            <IconSearch size={18} />
            <input placeholder="Buscar título ou série" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="chips">
            {FILTERS.map((f) => (
              <button key={f.id} className={'chip' + (filter === f.id ? ' on' : '')} onClick={() => setFilter(f.id)}>{f.label}</button>
            ))}
          </div>
        </div>
      )}

      {error && <div className="banner err">Não consegui carregar a estante: {error}</div>}

      {comics === null ? (
        <div className="grid">{Array.from({ length: 8 }, (_, i) => <div key={i} className="card skeleton"><div className="cover" /></div>)}</div>
      ) : comics.length === 0 ? (
        <div className="empty">
          <IconBook size={56} />
          <h2>Sua estante está vazia</h2>
          <p className="muted">Adicione HQs em CBZ, CBR, CB7, CBT ou PDF. A capa e as páginas são lidas automaticamente.</p>
          <button className="btn primary" onClick={() => setShowUpload(true)}><IconPlus size={18} /> Adicionar HQs</button>
        </div>
      ) : (
        <>
          {!openSeries && filter === 'all' && !query && continueReading.length > 0 && (
            <section className="shelf">
              <h3>Continuar lendo</h3>
              <div className="shelf-row">
                {continueReading.map((c) => <ComicCard key={c.id} comic={c} cover={covers[c.id]} offline={offline.has(c.id)} compact onMenu={() => setSheet(c)} />)}
              </div>
            </section>
          )}

          {showSeries ? (
            <div className="grid">
              {seriesGroups.map((g) => (
                <button key={g.name} className="card series-card" onClick={() => go('/series/' + encodeURIComponent(g.name))}>
                  <div className="stack">
                    {g.items.slice(0, 3).reverse().map((c, i, arr) => (
                      <div key={c.id} className="cover" style={{ '--i': arr.length - 1 - i }}>
                        {covers[c.id] ? <img src={covers[c.id]} alt="" loading="lazy" /> : <span>{c.title}</span>}
                      </div>
                    ))}
                  </div>
                  <div className="card-meta">
                    <div className="card-title">{g.name}</div>
                    <div className="card-sub">{g.items.length} {g.items.length === 1 ? 'edição' : 'edições'} · {g.items.filter((c) => c.finished).length} lidas</div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <section>
              <div className="section-head">
                <h3>{openSeries ? `${sorted.length} edições` : filter === 'all' ? 'Todas as HQs' : FILTERS.find((f) => f.id === filter)?.label}</h3>
                {!openSeries && (
                  <select className="sort" value={sort} onChange={(e) => setSort(e.target.value)}>
                    {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                )}
              </div>
              {sorted.length === 0 ? <p className="muted pad">Nada por aqui.</p> : (
                <div className="grid">
                  {sorted.map((c) => <ComicCard key={c.id} comic={c} cover={covers[c.id]} offline={offline.has(c.id)} onMenu={() => setSheet(c)} />)}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {showUpload && <UploadSheet onClose={() => setShowUpload(false)} onUploaded={(c) => { setComics((l) => [c, ...(l || [])]); coverUrls([c]).then((u) => setCovers((o) => ({ ...o, ...u }))); setOffline((s) => new Set([...s, c.id])); }} />}
      {sheet && <ComicSheet comic={sheet} cover={covers[sheet.id]} offline={offline.has(sheet.id)} onClose={() => setSheet(null)} onChanged={onChanged} onOfflineChange={(id, on) => setOffline((s) => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n; })} />}
    </div>
  );
}
