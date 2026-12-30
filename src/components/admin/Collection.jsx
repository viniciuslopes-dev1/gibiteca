// Acervo da cópia: achar, corrigir várias HQs de uma vez, arrumar a ordem de leitura e apagar.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as api from '../../lib/admin.js';
import { collectionsOf, editPlan, move, orderPlan, pending, phasesOf, toCsv } from '../../lib/acervo.js';
import { formatBytes } from '../../lib/meta.js';
import { naturalCompare } from '../../lib/natural.js';
import { byReadingOrder, comicPlace } from '../../lib/order.js';
import { saveFile } from '../../lib/saveFile.js';
import Cover from '../Cover.jsx';
import Sheet from '../Sheet.jsx';
import { IconCheck, IconClose, IconDown, IconEdit, IconPlus, IconSearch, IconTrash, IconUp } from '../icons.jsx';
import { hqs } from './CopyAdmin.jsx';

const PAGE = 60;
const cap = (label) => { const l = label.replace(/^que /, ''); return l[0].toUpperCase() + l.slice(1); };

export default function Collection({ comics, covers, filter, setFilter, onOpen, onUpload, onChanged }) {
  const [text, setText] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState(null); // nulo: não está selecionando
  const [order, setOrder] = useState(null); // lista em arrumação
  const [form, setForm] = useState(null); // editar | apagar
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const { collection, arc, issue } = filter;
  const tabs = useRef(null);
  // a coleção escolhida no painel pode estar fora da vista
  useEffect(() => { const on = tabs.current?.querySelector('.on'); if (on) tabs.current.scrollLeft = on.offsetLeft - 60; }, [collection]);
  const collections = useMemo(() => collectionsOf(comics), [comics]);
  const todo = useMemo(() => pending(comics), [comics]);
  const phases = useMemo(() => (collection ? phasesOf(comics, collection) : []), [comics, collection]);
  const problem = todo.find((t) => t.id === issue);

  const shown = useMemo(() => {
    const q = text.trim().toLowerCase();
    const base = issue ? problem?.items || [] : comics;
    const list = base.filter((c) => (!collection || c.collection === collection) && (!arc || c.arc === arc)
      && (!q || [c.title, c.series, c.collection, c.arc].some((v) => v?.toLowerCase().includes(q))));
    if (collection) return list.sort(byReadingOrder);
    return issue === 'repetidas' ? list : [...list].sort((a, b) => naturalCompare(a.title, b.title));
  }, [comics, text, collection, arc, issue, problem]);
  useEffect(() => { setLimit(PAGE); setPicked((p) => p && new Set()); }, [text, collection, arc, issue]);

  const chosen = picked ? shown.filter((c) => picked.has(c.id)) : [];
  const flip = (id) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const save = async (fn, done) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, text: done }); setPicked(null); setOrder(null); }
    catch (e) { setMsg({ ok: false, text: e.message }); }
    setForm(null);
    await onChanged();
    setBusy(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (order) {
    const plan = orderPlan(order);
    return (
      <>
        <h1>Ordem de leitura</h1>
        <p className="muted">{arc}. Use as setas, ou toque no número e digite a posição.</p>
        <ol className="rows">
          {order.map((c, i) => (
            <li key={c.id} className="row">
              <Position value={i + 1} max={order.length} disabled={busy} label={c.title} onChange={(to) => setOrder(move(order, i, to - 1))} />
              <span className="cover"><Cover src={covers[c.id]} lazy /></span>
              <span className="row-text"><strong>{c.title}</strong></span>
              <button className="icon-btn" disabled={busy || i === 0} aria-label={`Subir ${c.title}`} onClick={() => setOrder(move(order, i, i - 1))}><IconUp /></button>
              <button className="icon-btn" disabled={busy || i === order.length - 1} aria-label={`Descer ${c.title}`} onClick={() => setOrder(move(order, i, i + 1))}><IconDown /></button>
            </li>
          ))}
        </ol>
        <div className="pickbar">
          <button className="btn" disabled={busy} onClick={() => setOrder(null)}>Cancelar</button>
          <button className="btn primary" disabled={busy || !plan.length} onClick={() => save(() => api.applyPlan(plan), 'Ordem salva.')}>{busy ? 'Salvando…' : 'Salvar ordem'}</button>
        </div>
      </>
    );
  }

  const place = [collection, arc].filter(Boolean).join(' › ');
  const sendHere = () => {
    const near = arc && comics.find((c) => c.collection === collection && c.arc === arc);
    onUpload(collection ? { place, extra: { collection, ...(arc && { arc, arc_order: near?.arc_order ?? null }) } } : {});
  };
  const canOrder = arc && !issue && !text.trim() && shown.length > 1;
  const allOn = chosen.length > 0 && chosen.length === shown.length;
  return (
    <>
      <h1>Acervo</h1>
      <label className="search">
        <IconSearch size={20} />
        <input type="search" enterKeyHint="search" aria-label="Buscar no acervo" placeholder="Título, série ou coleção" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="filters" ref={tabs}>
        <button className={!collection ? 'on' : ''} aria-pressed={!collection} onClick={() => setFilter({ collection: '', arc: '', issue })}>Todas</button>
        {collections.map((c) => <button key={c.name} className={collection === c.name ? 'on' : ''} aria-pressed={collection === c.name} onClick={() => setFilter({ collection: c.name, arc: '', issue })}>{c.name}</button>)}
      </div>
      <div className="selects">
        {phases.length > 0 && (
          <select className="sort" aria-label="Fase" value={arc} onChange={(e) => setFilter({ ...filter, arc: e.target.value })}>
            <option value="">Todas as fases</option>
            {phases.map((p) => <option key={p}>{p}</option>)}
          </select>
        )}
        {(todo.length > 0 || issue) && (
          <select className="sort" aria-label="Para arrumar" value={issue} onChange={(e) => setFilter({ ...filter, issue: e.target.value })}>
            <option value="">Tudo</option>
            {todo.map((t) => <option key={t.id} value={t.id}>{cap(t.label)}</option>)}
            {issue && !problem && <option value={issue}>Nenhuma pendente</option>}
          </select>
        )}
      </div>
      <div role="status">{msg && <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}</div>

      <div className="acervo-acts">
        <button className="btn small" onClick={sendHere}><IconPlus size={16} /> {collection ? 'Adicionar aqui' : 'Adicionar HQs'}</button>
        {canOrder && <button className="btn small" onClick={() => setOrder(shown)}>Mudar a ordem</button>}
        <button className="btn small" disabled={!shown.length} onClick={() => saveFile(new Blob([toCsv(shown)], { type: 'text/csv' }), `HQverso ${place || 'acervo'}.csv`)}>Baixar planilha</button>
      </div>
      <div className="list-head">
        <span>{picked ? `${chosen.length} de ${hqs(shown.length)}` : `${hqs(shown.length)}, ${formatBytes(shown.reduce((s, c) => s + (c.file_size || 0), 0))}`}</span>
        {shown.length > 0 && (picked
          ? <button className="more" onClick={() => setPicked(allOn ? new Set() : new Set(shown.map((c) => c.id)))}>{allOn ? 'Limpar' : 'Selecionar todas'}</button>
          : <button className="more" onClick={() => { setMsg(null); setPicked(new Set()); }}>Selecionar</button>)}
      </div>
      {!shown.length && <p className="muted pad center">{issue && !problem ? 'Tudo arrumado por aqui.' : comics.length ? 'Nenhuma HQ encontrada.' : 'O acervo está vazio.'}</p>}
      <ul className="rows">
        {shown.slice(0, limit).map((c) => {
          const on = picked?.has(c.id);
          return (
            <li key={c.id}>
              <button className={'row' + (on ? ' on' : '')} role={picked ? 'checkbox' : undefined} aria-checked={picked ? !!on : undefined} disabled={busy} onClick={() => (picked ? flip(c.id) : onOpen(c))}>
                {picked && <span className="tick">{on && <IconCheck size={16} sw={3} />}</span>}
                <span className="cover"><Cover src={covers[c.id]} title="" lazy /></span>
                <span className="row-text">
                  <strong>{c.title}</strong>
                  <small>{comicPlace(c) || 'Sem coleção'}</small>
                  <small>{[c.year || 'Sem ano', formatBytes(c.file_size)].join(', ')}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length > limit && <button className="btn block" onClick={() => setLimit(limit + PAGE)}>Mostrar mais</button>}

      {picked && (
        <div className="pickbar">
          <button className="icon-btn" onClick={() => setPicked(null)} disabled={busy} aria-label="Parar de selecionar"><IconClose /></button>
          <button className="btn" disabled={busy || !chosen.length} onClick={() => setForm('editar')}><IconEdit size={18} /> Editar</button>
          <button className="btn danger" disabled={busy || !chosen.length} onClick={() => setForm('apagar')}><IconTrash size={18} /> Apagar</button>
        </div>
      )}
      {form === 'editar' && <EditMany chosen={chosen} comics={comics} busy={busy} onClose={() => setForm(null)}
        onSave={(plan) => save(() => api.applyPlan(plan), `${hqs(plan.length)} ${plan.length === 1 ? 'alterada' : 'alteradas'}.`)} />}
      {form === 'apagar' && <DeleteMany chosen={chosen} busy={busy} onClose={() => setForm(null)}
        onDelete={() => save(() => api.deleteComics(chosen), `${hqs(chosen.length)} ${chosen.length === 1 ? 'apagada' : 'apagadas'}.`)} />}
    </>
  );
}

function Position({ value, max, onChange, label, disabled }) {
  const [draft, setDraft] = useState(null);
  const done = () => { const n = parseInt(draft, 10); setDraft(null); if (n >= 1 && n !== value) onChange(Math.min(n, max)); };
  return <input className="position" inputMode="numeric" aria-label={`Posição de ${label}`} disabled={disabled} value={draft ?? value}
    onFocus={(e) => { setDraft(String(value)); e.target.select(); }} onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
    onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }} />;
}

function EditMany({ chosen, comics, busy, onClose, onSave }) {
  const [f, setF] = useState({ collection: '', arc: '', series: '', year: '' });
  const field = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  const set = { collection: f.collection.trim(), arc: f.arc.trim(), series: f.series.trim(), year: Number(f.year) || null };
  const plan = editPlan(chosen, comics, set);
  const target = set.collection || (new Set(chosen.map((c) => c.collection)).size === 1 ? chosen[0].collection : '');
  return (
    <Sheet onClose={onClose} label="Editar várias HQs" locked={busy}>
      <div className="sheet-head"><h2>Editar {hqs(chosen.length)}</h2><button className="icon-btn" onClick={onClose} disabled={busy} aria-label="Fechar"><IconClose /></button></div>
      <p className="muted">Preencha só o que quer mudar. O resto fica como está.</p>
      <form className="edit-form" onSubmit={(e) => { e.preventDefault(); onSave(plan); }}>
        <label>Coleção<input className="field" list="lista-colecoes" autoComplete="off" {...field('collection')} /></label>
        <datalist id="lista-colecoes">{collectionsOf(comics).map((c) => <option key={c.name} value={c.name} />)}</datalist>
        <label>Fase<input className="field" list="lista-fases" autoComplete="off" {...field('arc')} /></label>
        <datalist id="lista-fases">{phasesOf(comics, target).map((p) => <option key={p} value={p} />)}</datalist>
        <label>Série<input className="field" autoComplete="off" {...field('series')} /></label>
        <label>Ano<input className="field" inputMode="numeric" {...field('year')} onChange={(e) => setF({ ...f, year: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></label>
        <p className="muted small">Quem muda para uma fase que já existe vai para o fim dela.</p>
        <button className="btn primary block" disabled={busy || !plan.length || (f.year && f.year.length < 4)}>{busy ? 'Salvando…' : plan.length ? `Salvar em ${hqs(plan.length)}` : 'Salvar'}</button>
      </form>
    </Sheet>
  );
}

function DeleteMany({ chosen, busy, onClose, onDelete }) {
  const [word, setWord] = useState('');
  return (
    <Sheet onClose={onClose} label="Apagar HQs" locked={busy}>
      <div className="sheet-head"><h2>Apagar {hqs(chosen.length)}?</h2><button className="icon-btn" onClick={onClose} disabled={busy} aria-label="Fechar"><IconClose /></button></div>
      <p>{chosen.slice(0, 3).map((c) => c.title).join(', ')}{chosen.length > 3 && ` e mais ${chosen.length - 3}`}</p>
      <p className="muted">Saem os arquivos, as capas e o progresso de leitura de todas as pessoas. <b className="err">Não dá para desfazer.</b></p>
      <form className="edit-form" onSubmit={(e) => { e.preventDefault(); onDelete(); }}>
        <label>Para confirmar, escreva apagar<input className="field" autoCapitalize="none" autoCorrect="off" autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} /></label>
        <button className="btn danger block" disabled={busy || word.trim().toLowerCase() !== 'apagar'}>{busy ? 'Apagando…' : `Apagar ${hqs(chosen.length)}`}</button>
      </form>
    </Sheet>
  );
}
