import { useEffect, useRef, useState } from 'react';
import { saveEdited, redetect } from '../lib/bubbles.js';
import { orderBoxes } from '../lib/readingOrder.js';
import { IconClose, IconRefresh, IconTrash, IconCheck } from './icons.jsx';

// Ajuste manual: arraste para criar um balão, toque para selecionar e apagar.
export default function BubbleEditor({ comicId, page, src, data, rtl, getBlob, onClose }) {
  const [boxes, setBoxes] = useState(data.boxes);
  const [panels, setPanels] = useState(data.panels || []);
  const [sel, setSel] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const imgRef = useRef(null);
  const start = useRef(null);
  const [rect, setRect] = useState(null);

  useEffect(() => {
    const m = () => imgRef.current && setRect(imgRef.current.getBoundingClientRect());
    addEventListener('resize', m);
    return () => removeEventListener('resize', m);
  }, []);

  const norm = (e) => {
    const r = imgRef.current.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const down = (e) => { if (e.target.closest('.ed-box')) return; start.current = norm(e); setSel(null); e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e) => {
    if (!start.current) return;
    const p = norm(e), s = start.current;
    setDraft({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
  };
  const up = () => {
    if (draft && draft.w > 0.03 && draft.h > 0.015) setBoxes((b) => orderBoxes([...b, draft], panels, rtl));
    start.current = null; setDraft(null);
  };

  const ordered = boxes;
  return (
    <div className="editor">
      <div className="editor-top">
        <button className="icon-btn" onClick={() => onClose(null)} aria-label="Cancelar"><IconClose /></button>
        <div className="reader-title">Editar balões · {boxes.length}</div>
        <button className="icon-btn" disabled={busy} onClick={async () => { setBusy(true); try { const r = await redetect(comicId, page, getBlob, rtl); setBoxes(r.boxes); setPanels(r.panels); } finally { setBusy(false); } }} aria-label="Detectar de novo"><IconRefresh /></button>
        <button className="btn primary small" disabled={busy} onClick={async () => { setBusy(true); try { onClose(await saveEdited(comicId, page, { boxes, panels }, rtl)); } catch { setBusy(false); } }}><IconCheck size={16} /> Salvar</button>
      </div>
      <div className="editor-stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="editor-page">
          <img ref={imgRef} src={src} alt="" draggable={false} onLoad={(e) => setRect(e.currentTarget.getBoundingClientRect())} />
          {rect && ordered.map((b, i) => (
            <button
              key={i}
              className={'ed-box' + (sel === i ? ' sel' : '')}
              style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setSel(sel === i ? null : i)}
            >
              <span>{i + 1}</span>
              {sel === i && (
                <span className="ed-del" onClick={(e) => { e.stopPropagation(); setBoxes((bs) => bs.filter((_, j) => j !== i)); setSel(null); }}><IconTrash size={16} /></span>
              )}
            </button>
          ))}
          {draft && <div className="ed-box draft" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h * 100}%` }} />}
        </div>
      </div>
      <div className="editor-hint">Arraste para marcar um balão · toque num balão para apagar · os números são a ordem de leitura</div>
    </div>
  );
}
