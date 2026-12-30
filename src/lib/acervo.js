// Arrumação do acervo na área de administrador: o que falta e o que muda em cada HQ.
// Só contas, sem rede; quem grava é applyPlan (admin.js).
import { naturalCompare } from './natural.js';
import { byReadingOrder } from './order.js';

const norm = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function repeated(all) {
  const groups = new Map();
  for (const c of all) {
    const key = [norm(c.series || c.title), norm(c.issue), c.year || '', c.issue ? '' : norm(c.title)].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  return [...groups.values()].filter((g) => g.length > 1).flat();
}

// O que vale a pena arrumar. Lista vazia não aparece.
export function pending(all) {
  return [
    { id: 'repetidas', label: 'que parecem repetidas', items: repeated(all) },
    { id: 'colecao', label: 'fora de uma coleção', items: all.filter((c) => !c.collection) },
    { id: 'ordem', label: 'sem lugar na ordem de leitura', items: all.filter((c) => c.collection && c.reading_order == null) },
    { id: 'capa', label: 'sem capa', items: all.filter((c) => !c.cover_path) },
    { id: 'ano', label: 'sem ano', items: all.filter((c) => !c.year) },
  ].filter((p) => p.items.length);
}

export function collectionsOf(all) {
  const m = new Map();
  for (const c of all) {
    if (!c.collection) continue;
    if (!m.has(c.collection)) m.set(c.collection, { name: c.collection, items: [], bytes: 0 });
    const g = m.get(c.collection);
    g.items.push(c);
    g.bytes += c.file_size || 0;
  }
  return [...m.values()].map((g) => ({ ...g, items: g.items.sort(byReadingOrder) })).sort((a, b) => b.items.length - a.items.length || naturalCompare(a.name, b.name));
}
export const phasesOf = (all, collection) => [...new Set(all.filter((c) => c.collection === collection).sort(byReadingOrder).map((c) => c.arc).filter(Boolean))];

const max = (list, key) => list.reduce((m, c) => (c[key] == null ? m : Math.max(m, Number(c[key]))), -Infinity);
// Só o que muda de verdade entra no plano
const changes = (c, patch) => Object.fromEntries(Object.entries(patch).filter(([k, v]) => (c[k] ?? null) !== (v ?? null)));

// "set" traz só os campos preenchidos: { collection, arc, series, year }.
// Quem muda de pasta vai para o fim da fase de destino; quem só troca o nome da pasta mantém a ordem.
export function editPlan(chosen, all, set) {
  const ids = new Set(chosen.map((c) => c.id));
  const rest = all.filter((c) => !ids.has(c.id));
  const next = new Map(); // fase de destino -> próxima posição
  const newArc = new Map(); // fase nova -> posição dela na coleção
  return [...chosen].sort(byReadingOrder).map((c) => {
    const patch = {};
    if (set.series) patch.series = set.series;
    if (set.year) patch.year = set.year;
    const collection = set.collection || c.collection, arc = set.arc || c.arc;
    if (collection !== c.collection || arc !== c.arc) {
      Object.assign(patch, { collection, arc });
      const inCollection = rest.filter((o) => o.collection === collection), there = inCollection.filter((o) => o.arc === arc);
      const key = collection + '\n' + arc;
      const sources = new Set(chosen.filter((o) => (set.collection || o.collection) === collection && (set.arc || o.arc) === arc).map((o) => o.collection + '\n' + o.arc));
      if (there.length) {
        patch.arc_order = there[0].arc_order;
        if (!next.has(key)) next.set(key, Math.max(0, max(there, 'reading_order')) + 1);
        patch.reading_order = next.get(key);
        next.set(key, next.get(key) + 1);
      } else {
        if (inCollection.length) {
          if (!newArc.has(key)) newArc.set(key, Math.max(max(inCollection, 'arc_order'), ...newArc.values()) + 1);
          patch.arc_order = Number.isFinite(newArc.get(key)) ? newArc.get(key) : null;
        }
        if (sources.size > 1) { // fases juntadas numa nova: numera de novo
          if (!next.has(key)) next.set(key, 1);
          patch.reading_order = next.get(key);
          next.set(key, next.get(key) + 1);
        }
      }
    }
    return { id: c.id, patch: changes(c, patch) };
  }).filter((p) => Object.keys(p.patch).length);
}

// Nova ordem de uma fase. Reaproveita os números que ela já usa, porque em algumas coleções a
// contagem continua de uma fase para a outra.
export function orderPlan(items) {
  const used = items.map((c) => c.reading_order).filter((n) => n != null).sort((a, b) => a - b);
  const keep = used.length === items.length && new Set(used).size === used.length;
  const start = used.length ? used[0] : 1;
  return items.map((c, i) => ({ id: c.id, patch: changes(c, { reading_order: keep ? used[i] : start + i }) })).filter((p) => 'reading_order' in p.patch);
}

export function move(list, from, to) {
  const out = [...list], at = Math.max(0, Math.min(list.length - 1, to));
  out.splice(at, 0, ...out.splice(from, 1));
  return out;
}

const COLUMNS = [['Título', 'title'], ['Série', 'series'], ['Número', 'issue'], ['Ano', 'year'], ['Coleção', 'collection'], ['Fase', 'arc'], ['Ordem', 'reading_order'], ['Páginas', 'page_count'], ['Formato', 'format'], ['Tamanho (bytes)', 'file_size']];
// Ponto e vírgula e BOM: é assim que o Excel em português abre certo. Texto que começa com
// sinal de fórmula leva um apóstrofo, para a planilha não o executar.
const cell = (v) => {
  let s = String(v ?? '');
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (list) => '\ufeff' + [COLUMNS.map(([h]) => h), ...list.map((c) => COLUMNS.map(([, k]) => c[k]))].map((r) => r.map(cell).join(';')).join('\r\n');

// Uma arrumação grava várias linhas no registro; as seguidas, da mesma pessoa e do mesmo tipo, viram uma.
export function mergeLog(rows) {
  const out = [];
  for (const l of rows) {
    const last = out.at(-1);
    if (last && /^copia_/.test(l.action) && last.action === l.action && last.admin_email === l.admin_email && new Date(last.first) - new Date(l.created_at) < 60_000) {
      last.first = l.created_at;
      last.detail = { ...last.detail, quantas: last.detail.quantas + l.detail.quantas, titulos: [...(last.detail.titulos || []), ...(l.detail.titulos || [])] };
    } else out.push({ ...l, first: l.created_at });
  }
  return out;
}
