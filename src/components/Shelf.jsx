import { useEffect, useRef } from 'react';
import { useSaved } from '../lib/downloads.js';
import { useLongPress } from '../lib/useLongPress.js';
import Cover from './Cover.jsx';

export function Shelf({ title, action, onAction, children, className = '' }) {
  return (
    <section className={'shelf ' + className}>
      <div className="shelf-head">
        <h2>{title}</h2>
        {action && <button className="more" onClick={onAction}>{action}</button>}
      </div>
      <div className="shelf-row">{children}</div>
    </section>
  );
}

// Coleção: capa grande com o nome por cima
export function Poster({ name, items, cover, onOpen, onHold }) {
  const press = useLongPress(onHold, onOpen);
  return (
    <button className="poster" {...press}>
      <Cover src={cover} lazy />
      <span className="poster-text"><strong>{name}</strong><small>{items.length} HQs</small></span>
    </button>
  );
}

// Fase ou série: capas empilhadas, com a quantidade na de cima
export function Stack({ name, items, covers, onOpen, onHold, position }) {
  const press = useLongPress(onHold, onOpen);
  const saved = useSaved();
  const have = items.filter((c) => saved.has(c.id)).length;
  const read = items.filter((c) => c.finished).length;
  const status = [
    read === items.length ? 'Toda lida' : read ? `${read} de ${items.length} lidas` : `${items.length} ${items.length === 1 ? 'HQ' : 'HQs'}`,
    have === items.length ? 'baixada' : have ? `${have} no aparelho` : '',
  ].filter(Boolean).join(', ');
  return (
    <button className="stack" {...press}>
      <span className="stack-covers">
        {items.slice(0, 3).map((c, i) => <span key={c.id} className="cover" style={{ '--i': i }}><Cover src={covers[c.id]} title={i ? '' : name} lazy /></span>)}
        {read > 0 && <span className="progress"><i style={{ width: (read / items.length) * 100 + '%' }} /></span>}
      </span>
      {position != null && <span className="pos">{position}</span>}
      <span className="card-text"><span className="card-title">{name}</span><span className="card-sub">{status}</span></span>
    </button>
  );
}

// Arte que fica parada atrás da página: o conteúdo sobe por cima e ela só escurece
export function Backdrop({ cover }) {
  const shade = useRef(null);
  useEffect(() => {
    const on = () => { shade.current.style.opacity = Math.max(0, Math.min(1, window.scrollY / 260)); };
    on();
    addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, []);
  return <div className="backdrop" aria-hidden="true"><Cover src={cover} /><i ref={shade} /></div>;
}

// Topo de coleção, fase e série
export function ArtHeader({ title, place, children }) {
  return (
    <div className="art">
      <h1>{title}</h1>
      {place && <p className="art-place">{place}</p>}
      {children}
    </div>
  );
}

export function ReadCount({ items }) {
  const read = items.filter((c) => c.finished).length;
  return (
    <div className="read-count">
      <span>{read ? `${read} de ${items.length} lidas` : `${items.length} ${items.length === 1 ? 'HQ' : 'HQs'}`}</span>
      {read > 0 && <div className="bar"><i style={{ width: (read / items.length) * 100 + '%' }} /></div>}
    </div>
  );
}
