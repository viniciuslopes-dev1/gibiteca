import { useDownload } from '../lib/downloads.js';
import { useLongPress } from '../lib/useLongPress.js';
import Cover from './Cover.jsx';
import { IconStar, IconDownload, IconCheck } from './icons.jsx';

export const pagePct = (c) => (c.page_count ? Math.round(((c.current_page + 1) / c.page_count) * 100) : 0);

// Tocar ou segurar abre os detalhes da HQ.
// "caption": nome em cima da capa, para as fileiras ("number" mostra só o número). Sem ele, o título vem embaixo.
// "away": sem internet e não baixada, então não abre agora
export default function ComicCard({ comic, cover, offline, away, caption, fresh, onMenu, position, showPlace }) {
  const started = comic.current_page > 0 || comic.last_read_at;
  const press = useLongPress(onMenu, onMenu);
  const dl = useDownload(comic.id);
  const state = comic.finished ? 'Lida' : started ? `Página ${comic.current_page + 1} de ${comic.page_count}` : `${comic.page_count || '?'} páginas`;

  return (
    <button className={'card' + (away ? ' away' : '')} {...press} aria-label={`Abrir ${comic.title}. ${state}${away ? '. Precisa de internet' : ''}`}>
      <span className="cover">
        <Cover src={cover} title={comic.title} lazy />
        <span className="marks">
          {comic.finished && <span className="mark done"><IconCheck size={13} sw={3.5} /></span>}
          {comic.favorite && <span className="mark star"><IconStar filled size={13} /></span>}
          {dl !== null
            ? <span className="mark wide">{dl === 'fila' ? 'Na fila' : dl + '%'}</span>
            : offline && <span className="mark"><IconDownload size={13} sw={2.6} /></span>}
        </span>
        {fresh && <span className="stamp">Nova</span>}
        {caption && <span className="caption">{comic.issue && <b>#{comic.issue}</b>}{(caption !== 'number' || !comic.issue) && <span>{comic.series || comic.title}</span>}</span>}
        {started && !comic.finished && <span className="progress"><i style={{ width: pagePct(comic) + '%' }} /></span>}
      </span>
      {position != null && <span className="pos">{position}</span>}
      {!caption && (
        <span className="card-text">
          <span className="card-title">{comic.title}</span>
          {showPlace && comic.collection && <span className="card-sub">{comic.arc || comic.collection}</span>}
          <span className="card-sub">{state}</span>
        </span>
      )}
    </button>
  );
}
