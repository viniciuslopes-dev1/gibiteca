import { useEffect, useRef, useState } from 'react';
import { uploadComic } from '../lib/library.js';
import { usage } from '../lib/account.js';
import { ACCEPT } from '../lib/formats.js';
import { formatBytes } from '../lib/meta.js';
import { IconClose, IconPlus, IconCheck } from './icons.jsx';

export default function UploadSheet({ onClose, onUploaded, extra }) {
  const input = useRef(null);
  const [items, setItems] = useState([]);
  const [running, setRunning] = useState(false);

  const [space, setSpace] = useState(null);
  useEffect(() => { if (!running) usage().then(setSpace).catch(() => {}); }, [running]);

  async function start(files) {
    const list = [...files].map((f) => ({ file: f, step: 'Na fila', progress: 0, status: 'queued' }));
    setItems((old) => [...old, ...list]);
    setRunning(true);
    for (const it of list) {
      const update = (patch) => setItems((old) => old.map((o) => (o.file === it.file ? { ...o, ...patch } : o)));
      update({ status: 'running', step: 'Lendo arquivo…' });
      try {
        const c = await uploadComic(it.file, ({ step, progress }) => update({ step, progress }), extra);
        update({ status: 'done', step: extra?.in_catalog ? 'No catálogo' : 'Na estante', progress: 1 });
        onUploaded(c);
      } catch (e) {
        update({ status: 'error', step: e.message || 'Falhou' });
      }
    }
    setRunning(false);
  }

  return (
    <div className="sheet-backdrop" onClick={() => !running && onClose()}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <h2>Adicionar HQs</h2>
          <button className="icon-btn" onClick={onClose} disabled={running} aria-label="Fechar"><IconClose /></button>
        </div>
        <button className="dropzone" onClick={() => input.current.click()}>
          <IconPlus size={30} />
          <strong>Escolher arquivos</strong>
          <span className="muted">CBZ, CBR, CB7, CBT ou PDF · vários de uma vez</span>
        </button>
        <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { if (e.target.files.length) start(e.target.files); e.target.value = ''; }} />
        {items.length > 0 && (
          <ul className="upload-list">
            {items.map((it, i) => (
              <li key={i} className={it.status}>
                <div className="up-name">{it.file.name}<span className="muted"> · {formatBytes(it.file.size)}</span></div>
                <div className="up-step">{it.status === 'done' && <IconCheck size={14} />} {it.step}</div>
                {it.status === 'running' && <div className="bar"><i style={{ width: Math.round(it.progress * 100) + '%' }} /></div>}
              </li>
            ))}
          </ul>
        )}
        {space && space.quota !== null && <p className="muted small">{formatBytes(Math.max(0, space.quota - space.used))} livres de {formatBytes(space.quota)}. Cada arquivo pode ter até {formatBytes(space.max_file)}.</p>}
      </div>
    </div>
  );
}
