import { go } from '../App.jsx';
import { comicPlace } from '../lib/order.js';
import { pagePct } from './ComicCard.jsx';
import Cover from './Cover.jsx';

// Destaques do início: a HQ em andamento e a próxima de cada coleção.
// A ponta do cartão seguinte aparece na borda; tocar nela traz o cartão.
export default function Hero({ slides, covers, onMenu }) {
  return (
    <section className="hero" aria-label="Destaques">
      {slides.map((s) => (s.kind === 'resume'
        ? <Resume key="resume" comic={s.comic} cover={covers[s.comic.id]} onMenu={() => onMenu(s.comic)} />
        : <Next key={s.name} {...s} cover={covers[s.comic.id]} />))}
    </section>
  );
}

const bring = (e) => e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' });

function Resume({ comic, cover, onMenu }) {
  const place = comicPlace(comic);
  return (
    <article className="slide resume" onClick={bring}>
      <div className="slide-text">
        <span className="balloon">Continue lendo</span>
        <h2>{comic.title}</h2>
        {place && <p>{place}</p>}
        <div className="slide-page"><div className="bar"><i style={{ width: pagePct(comic) + '%' }} /></div>Página {comic.current_page + 1} de {comic.page_count || '?'}</div>
        <button className="btn primary" onClick={() => go('/read/' + comic.id)}>Continuar</button>
      </div>
      <button className="slide-cover" onClick={onMenu} aria-label={`Detalhes de ${comic.title}`}><Cover src={cover} title={comic.title} /></button>
    </article>
  );
}

function Next({ name, comic, read, cover }) {
  return (
    <article className="slide" onClick={bring}>
      <div className="slide-art"><Cover src={cover} /></div>
      <div className="slide-text">
        <span className="balloon">{read ? 'Próxima da coleção' : 'Comece por aqui'}</span>
        <h2>{name}</h2>
        <p>{comic.title}</p>
        <div className="slide-btns">
          <button className="btn primary" onClick={() => go('/read/' + comic.id)}>{read ? 'Ler a próxima' : 'Começar a ler'}</button>
          <button className="btn" onClick={() => go('/c/' + encodeURIComponent(name))}>Ver coleção</button>
        </div>
      </div>
    </article>
  );
}
