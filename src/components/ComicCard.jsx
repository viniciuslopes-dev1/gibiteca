import { go } from '../App.jsx';
import { useDownload } from '../lib/downloads.js';
import { useLongPress } from '../lib/useLongPress.js';
import Cover from './Cover.jsx';
import { IconStar, IconMore, IconDownload, IconCheck } from './icons.jsx';

// "away": sem internet e não baixada, então não abre agora
export default function ComicCard({ comic, cover, offline, away, compact, onMenu, position, showPlace }) {
  const pct = comic.page_count ? Math.round(((comic.current_page + 1) / comic.page_count) * 100) : 0;
  const started = comic.current_page > 0 || comic.last_read_at;
  const press = useLongPress(onMenu, () => go('/read/' + comic.id));
  const dl = useDownload(comic.id);

  return (
    <div className={'card' + (compact ? ' compact' : '') + (away ? ' away' : '')}>
      <button className="cover" {...press} aria-label={`Ler ${comic.title}${away ? ', precisa de internet' : ''}`}>
        <Cover src={cover} title={comic.title} lazy />
        {position != null && <span className="badge pos">{position}º</span>}
        {!started && !comic.finished && <span className="badge new">Nova</span>}
        {comic.finished && <span className="badge done" aria-label="Lida"><IconCheck size={12} sw={3.5} /></span>}
        {comic.favorite && <span className="fav"><IconStar filled size={16} /></span>}
        {dl !== null
          ? <span className="offline loading">{dl === 'fila' ? 'Na fila' : dl + '%'}</span>
          : offline && <span className="offline" title="Baixada neste aparelho"><IconDownload size={13} /></span>}
        {started && !comic.finished && <span className="progress"><i style={{ width: pct + '%' }} /></span>}
      </button>
      <div className="card-meta">
        <div className="card-text">
          <div className="card-title">{comic.title}</div>
          {showPlace && comic.collection && <div className="card-place">{comic.arc || comic.collection}</div>}
          <div className="card-sub">
            {comic.finished ? 'Lida' : started ? `Pág. ${comic.current_page + 1} de ${comic.page_count}` : `${comic.page_count || '?'} páginas`}
          </div>
        </div>
        <button className="icon-btn tiny" onClick={onMenu} aria-label={`Opções de ${comic.title}`}><IconMore size={18} /></button>
      </div>
    </div>
  );
}
