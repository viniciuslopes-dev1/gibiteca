import { useEffect, useRef, useState } from 'react';
import { go } from '../App.jsx';
import { IconBack } from './icons.jsx';

// Barra de baixo do leitor: HQ anterior/próxima, página atual e uma régua
// que mostra a miniatura da página enquanto o dedo arrasta (só pula ao soltar).
export default function PageScrubber({ hidden, page, count, rtl, book, prev, next, onJump }) {
  const [scrub, setScrub] = useState(null); // página sob o dedo
  const [thumb, setThumb] = useState(null);
  const rangeRef = useRef(null);
  const shown = scrub ?? page;

  useEffect(() => {
    if (scrub == null) { setThumb(null); return; }
    // URL própria e temporária: não enche o cache de páginas do livro
    let alive = true, url = null;
    const t = setTimeout(() => {
      book.getPageBlob(scrub).then((b) => {
        if (!alive) return;
        url = URL.createObjectURL(b);
        setThumb({ i: scrub, u: url });
      }).catch(() => {});
    }, 90);
    return () => { alive = false; clearTimeout(t); if (url) URL.revokeObjectURL(url); };
  }, [scrub, book]);

  const commit = () => {
    if (scrub != null && scrub !== page) onJump(scrub);
    setScrub(null);
  };

  const frac = count > 1 ? shown / (count - 1) : 0;
  const pct = count ? Math.round(((page + 1) / count) * 100) : 0;
  // posição do polegar na régua (em mangá a régua corre ao contrário)
  const w = rangeRef.current?.clientWidth || 0;
  const x = (rtl ? 1 - frac : frac) * Math.max(0, w - 24) + 12;
  const [first, last] = rtl ? [next, prev] : [prev, next];

  return (
    <div className={'reader-bottom' + (hidden ? ' hidden' : '')}>
      {scrub != null && (
        <div className="scrub-preview" style={{ left: `calc(${x}px + var(--scrub-l))` }}>
          <div className="scrub-thumb">{thumb?.i === scrub ? <img src={thumb.u} alt="" /> : <div className="spinner" />}</div>
          <span>{scrub + 1}</span>
        </div>
      )}
      <div className="scrub-info">
        <span>Página {shown + 1} de {count}</span>
        <span className="muted">{pct}%</span>
      </div>
      <div className="scrub-row">
        <IssueButton comic={first} side="left" label={rtl ? 'Próxima HQ' : 'HQ anterior'} />
        <input
          ref={rangeRef}
          type="range"
          min={0}
          max={Math.max(0, count - 1)}
          value={shown}
          dir={rtl ? 'rtl' : 'ltr'}
          onChange={(e) => setScrub(Number(e.target.value))}
          onPointerUp={commit}
          onTouchEnd={commit}
          onKeyUp={commit}
          onBlur={commit}
          onPointerCancel={() => setScrub(null)}
          onTouchCancel={() => setScrub(null)}
          aria-label="Ir para a página"
        />
        <IssueButton comic={last} side="right" label={rtl ? 'HQ anterior' : 'Próxima HQ'} />
      </div>
    </div>
  );
}

function IssueButton({ comic, side, label }) {
  return (
    <button
      className={'icon-btn issue-btn ' + side}
      disabled={!comic}
      onClick={() => comic && go('/read/' + comic.id)}
      aria-label={comic ? `${label}: ${comic.title}` : label}
      title={comic?.title}
    >
      <IconBack size={20} />
      <IconBack size={20} />
    </button>
  );
}
