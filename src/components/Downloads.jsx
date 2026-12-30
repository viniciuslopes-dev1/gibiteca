import { useState } from 'react';
import { cancelDownloads, dismissDownloads, downloadAll, removeAll, resumeDownloads, useDownload, useQueue, useSaved } from '../lib/downloads.js';
import { formatBytes } from '../lib/meta.js';
import { go } from '../App.jsx';
import Cover from './Cover.jsx';
import Sheet from './Sheet.jsx';
import { IconCheck, IconClose, IconDownload } from './icons.jsx';

const hqs = (n) => `${n} ${n === 1 ? 'HQ' : 'HQs'}`;
const size = (items) => formatBytes(items.reduce((n, c) => n + (c.file_size || 0), 0));

// Uma linha de download: a HQ, a fase, a série ou a coleção inteira.
// "label" nomeia o conjunto ("a fase inteira") e "name" diz qual é.
export function DownloadRow({ label, name, items }) {
  const saved = useSaved();
  const q = useQueue();
  const [busy, setBusy] = useState(false);
  const busyIds = new Set([q.current, ...q.queue]);
  const have = items.filter((c) => saved.has(c.id)).length;
  const missing = items.filter((c) => !saved.has(c.id));
  const waiting = missing.filter((c) => busyIds.has(c.id));
  const one = items.length === 1;
  const detail = (text) => [name, text].filter(Boolean).join(' · ');

  if (!missing.length) {
    return (
      <div className="dl-row done">
        <IconCheck size={20} />
        <span className="dl-text"><strong>{one ? 'HQ baixada' : `Baixou ${label}`}</strong><small>{detail(one ? `${size(items)} · abre sem internet` : `${hqs(items.length)} · ${size(items)}`)}</small></span>
        <button className="btn small" disabled={busy} onClick={async () => {
          if (!one && !confirm(`Tirar ${hqs(items.length)} deste aparelho? Elas continuam na sua estante e podem ser baixadas de novo.`)) return;
          setBusy(true);
          try { await removeAll(items); } finally { setBusy(false); }
        }}>Tirar do aparelho</button>
      </div>
    );
  }
  if (waiting.length === missing.length) {
    const now = items.some((c) => c.id === q.current);
    return (
      <div className="dl-row">
        <IconDownload size={20} />
        <span className="dl-text"><strong>{q.paused ? 'Download em pausa' : one ? (now ? `Baixando ${Math.round(q.progress * 100)}%` : 'Na fila para baixar') : `Baixando ${label}`}</strong><small>{detail(one ? size(items) : `${have} de ${hqs(items.length)}`)}</small></span>
        <button className="btn small" onClick={() => cancelDownloads(waiting.map((c) => c.id))}>Cancelar</button>
      </div>
    );
  }
  return (
    <button className="dl-row" onClick={() => downloadAll(items)}>
      <IconDownload size={20} />
      <span className="dl-text">
        <strong>{one ? 'Baixar esta HQ' : have ? `Baixar o que falta d${label.replace(' inteira', '')}` : `Baixar ${label}`}</strong>
        <small>{detail(`${have && !one ? 'faltam ' : ''}${one ? '' : hqs(missing.length) + ' · '}${size(missing)}`)}</small>
      </span>
    </button>
  );
}

// Baixar uma HQ só, em forma de ícone
export function DownloadButton({ comic }) {
  const saved = useSaved().has(comic.id);
  const dl = useDownload(comic.id);
  if (dl !== null) return <button className="icon-btn boxed dl-now" aria-label={`${dl === 'fila' ? 'Na fila para baixar' : `Baixando, ${dl}%`}. Tocar para cancelar`} onClick={() => cancelDownloads([comic.id])}>{dl === 'fila' ? 'Na fila' : dl + '%'}</button>;
  return (
    <button className={'icon-btn boxed' + (saved ? ' active' : '')} aria-label={saved ? 'Baixada. Tocar para tirar do aparelho' : `Baixar, ${formatBytes(comic.file_size)}`}
      onClick={() => {
        if (!saved) downloadAll([comic]);
        else if (confirm('Tirar esta HQ do aparelho? Ela continua na sua estante e pode ser baixada de novo.')) removeAll([comic]);
      }}><IconDownload /></button>
  );
}

// Segurar numa pasta (coleção, fase ou série)
export function FolderSheet({ folder, covers, onClose }) {
  const { name, label, items, open } = folder;
  return (
    <Sheet onClose={onClose} label={name}>
      <div className="comic-top folder-top">
        <div className="comic-cover"><Cover src={covers[items[0]?.id]} /></div>
        <div><h1>{name}</h1><p>{hqs(items.length)}</p></div>
      </div>
      <div className="dl-list"><DownloadRow label={label} items={items} /></div>
      <button className="btn primary block" onClick={() => { onClose(); go(open); }}>Abrir</button>
    </Sheet>
  );
}

const PAUSED = {
  offline: 'Sem internet. Os downloads continuam quando ela voltar.',
  error: 'O download parou. Confira sua internet.',
  full: 'Acabou o espaço no aparelho. Tire algumas HQs e continue.',
};

// Andamento, fixo embaixo da estante
export function DownloadBar({ comics }) {
  const q = useQueue();
  const title = (id) => comics.find((c) => c.id === id)?.title || 'HQ';
  const left = q.queue.length + (q.current ? 1 : 0);
  if (!left && !q.failed.length) return null;
  const total = q.done + left;
  let main, sub;
  if (left && q.paused) { main = `${hqs(left)} para baixar`; sub = PAUSED[q.paused]; }
  else if (left) { main = total > 1 ? `Baixando ${Math.min(q.done + 1, total)} de ${total}` : 'Baixando'; sub = q.current ? title(q.current) : ''; }
  else { main = `Não consegui baixar ${hqs(q.failed.length)}`; sub = q.failed.length === 1 ? `${title(q.failed[0].id)}: ${q.failed[0].message}` : q.failed[0].message; }
  return (
    <div className="dl-bar" role="status">
      <div className="dl-text">
        <strong>{main}</strong><small>{sub}</small>
        {q.current && <div className="bar"><i style={{ width: Math.round(q.progress * 100) + '%' }} /></div>}
      </div>
      {left > 0 && q.paused && q.paused !== 'offline' && <button className="btn small primary" onClick={resumeDownloads}>Continuar</button>}
      {left > 0
        ? <button className="btn small" onClick={() => cancelDownloads()}>Cancelar</button>
        : <button className="icon-btn" onClick={dismissDownloads} aria-label="Fechar aviso"><IconClose /></button>}
    </div>
  );
}
