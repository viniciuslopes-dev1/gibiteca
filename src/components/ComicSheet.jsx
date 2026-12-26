import { useEffect, useState } from 'react';
import { updateComic, deleteComic, downloadComic, myUserId, isOwner } from '../lib/library.js';
import { removeCachedFile, getCachedFile } from '../lib/cache.js';
import { saveFile } from '../lib/saveFile.js';
import { formatBytes } from '../lib/meta.js';
import { go } from '../App.jsx';
import { IconClose, IconStar, IconTrash, IconCheck, IconBook, IconDownload, IconRefresh } from './icons.jsx';

export default function ComicSheet({ comic, cover, offline, onClose, onChanged, onOfflineChange }) {
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ title: comic.title, series: comic.series || '', issue: comic.issue || '', year: comic.year || '', collection: comic.collection || '', arc: comic.arc || '', reading_order: comic.reading_order ?? '' });
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [owner, setOwner] = useState(true);
  const [original, setOriginal] = useState(null); // baixa num toque e salva em outro: o iPhone exige um toque recente
  useEffect(() => { myUserId().then((uid) => setOwner(isOwner(comic, uid))); }, [comic]);

  const run = async (label, fn) => {
    setBusy(label); setErr(null);
    try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(null); }
  };
  const patch = (p) => run('save', async () => onChanged(await updateComic(comic.id, p, comic)));

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="detail">
          <div className="detail-cover">{cover ? <img src={cover} alt="" /> : null}</div>
          <div className="detail-info">
            <h2>{comic.title}</h2>
            {comic.collection && <div className="card-place">{comic.collection}{comic.arc ? ` › ${comic.arc}` : ''}{comic.reading_order ? ` · ${comic.reading_order}º` : ''}</div>}
            {comic.series && <div className="muted">{comic.series}{comic.issue ? ` · #${comic.issue}` : ''}{comic.year ? ` · ${comic.year}` : ''}</div>}
            <div className="muted small">{comic.format.toUpperCase()} · {comic.page_count} páginas · {formatBytes(comic.file_size)}</div>
            <div className="muted small">{comic.finished ? 'Lida' : comic.current_page > 0 ? `Parou na página ${comic.current_page + 1}` : 'Não lida'}</div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><IconClose /></button>
        </div>

        {edit ? (
          <form className="edit-form" onSubmit={(e) => { e.preventDefault(); patch({ title: form.title.trim() || comic.title, series: form.series.trim() || null, issue: form.issue.trim() || null, year: form.year ? Number(form.year) : null, collection: form.collection.trim() || null, arc: form.arc.trim() || null, reading_order: form.reading_order === '' ? null : Number(form.reading_order) }).then(() => setEdit(false)); }}>
            <label>Título<input className="field" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
            <div className="row2">
              <label>Série<input className="field" value={form.series} onChange={(e) => setForm({ ...form, series: e.target.value })} /></label>
              <label>Número<input className="field" value={form.issue} onChange={(e) => setForm({ ...form, issue: e.target.value })} /></label>
              <label>Ano<input className="field" inputMode="numeric" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></label>
            </div>
            <label>Coleção (pasta)<input className="field" placeholder="ex.: Guerras Secretas" value={form.collection} onChange={(e) => setForm({ ...form, collection: e.target.value })} /></label>
            <div className="row2">
              <label>Fase (subpasta)<input className="field" value={form.arc} onChange={(e) => setForm({ ...form, arc: e.target.value })} /></label>
              <label>Ordem<input className="field" inputMode="numeric" value={form.reading_order} onChange={(e) => setForm({ ...form, reading_order: e.target.value.replace(/\D/g, '') })} /></label>
              <span />
            </div>
            <div className="row-btns">
              <button type="button" className="btn" onClick={() => setEdit(false)}>Cancelar</button>
              <button className="btn primary" disabled={!!busy}>Salvar</button>
            </div>
          </form>
        ) : (
          <div className="actions">
            <button className="btn primary block" onClick={() => go('/read/' + comic.id)}><IconBook size={18} /> {comic.current_page > 0 && !comic.finished ? 'Continuar lendo' : 'Ler'}</button>
            <div className="action-grid">
              <button className="act" onClick={() => patch({ favorite: !comic.favorite })}><IconStar filled={comic.favorite} />{comic.favorite ? 'Tirar dos favoritos' : 'Favoritar'}</button>
              <button className="act" onClick={() => patch(comic.finished ? { finished: false } : { finished: true, current_page: Math.max(0, (comic.page_count || 1) - 1) })}><IconCheck />{comic.finished ? 'Marcar não lida' : 'Marcar lida'}</button>
              <button className="act" onClick={() => patch({ current_page: 0, finished: false, last_read_at: null })}><IconRefresh />Recomeçar</button>
              {owner && <button className="act" onClick={() => setEdit(true)}><IconBook />Editar dados</button>}
              {offline
                ? <button className="act" onClick={() => run('off', async () => { await removeCachedFile(comic.id); onOfflineChange(comic.id, false); })}><IconDownload />Tirar do aparelho</button>
                : <button className="act" onClick={() => run('dl', async () => { await downloadComic(comic); onOfflineChange(comic.id, true); })}><IconDownload />{busy === 'dl' ? 'Baixando…' : 'Baixar para ler offline'}</button>}
              {owner && (original
                ? <button className="act" onClick={() => run('save-file', () => saveFile(original, `${comic.title}.${comic.file_path.split('.').pop()}`))}><IconDownload />Salvar arquivo</button>
                : <button className="act" onClick={() => run('get-file', async () => { setOriginal((await getCachedFile(comic.id)) || (await downloadComic(comic))); onOfflineChange(comic.id, true); })}><IconDownload />{busy === 'get-file' ? 'Baixando…' : 'Pegar arquivo original'}</button>)}
              {owner && <button className="act danger" onClick={() => { if (confirm(`Excluir "${comic.title}"? A HQ sai da estante e o arquivo é apagado da nuvem. Não dá para desfazer.`)) run('del', async () => { await deleteComic(comic); onChanged(comic, true); }); }}><IconTrash />Excluir</button>}
            </div>
          </div>
        )}
        {err && <p className="err">{err}</p>}
      </div>
    </div>
  );
}
