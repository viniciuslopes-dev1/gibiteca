import { useRef } from 'react';
import { go } from '../App.jsx';
import { IconStar, IconMore, IconDownload, IconCheck } from './icons.jsx';

export default function ComicCard({ comic, cover, offline, compact, onMenu, position, showPlace }) {
  const pct = comic.page_count ? Math.round(((comic.current_page + 1) / comic.page_count) * 100) : 0;
  const started = comic.current_page > 0 || comic.last_read_at;
  const pressTimer = useRef(null);
  const longPressed = useRef(false);

  const startPress = () => {
    longPressed.current = false;
    pressTimer.current = setTimeout(() => { longPressed.current = true; navigator.vibrate?.(10); onMenu(); }, 480);
  };
  const endPress = () => clearTimeout(pressTimer.current);

  return (
    <div className={'card' + (compact ? ' compact' : '')}>
      <button
        className="cover"
        onClick={() => { if (!longPressed.current) go('/read/' + comic.id); }}
        onPointerDown={startPress} onPointerUp={endPress} onPointerLeave={endPress} onPointerCancel={endPress}
        onContextMenu={(e) => { e.preventDefault(); onMenu(); }}
        aria-label={`Ler ${comic.title}`}
      >
        {cover ? <img src={cover} alt="" loading="lazy" draggable={false} /> : <span className="cover-fallback">{comic.title}</span>}
        {position != null && <span className="badge pos">{position}º</span>}
        {!started && !comic.finished && <span className="badge new">Nova</span>}
        {comic.finished && <span className="badge done" aria-label="Lida"><IconCheck size={12} sw={3.5} /></span>}
        {comic.favorite && <span className="fav"><IconStar filled size={16} /></span>}
        {offline && <span className="offline" title="Disponível offline"><IconDownload size={13} /></span>}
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
